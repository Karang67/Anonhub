/**
 * @file services/projectFileService.js
 * @description Hardened persistence service for normalized ProjectFile documents (C-03B).
 *
 * Implements PF-01 through PF-07:
 * - PF-01 & PF-02: Exact path + language + SHA-256 content verification in migration;
 *                  never short-circuits on count alone; preserves conflicting existing files.
 * - PF-03: Atomic quota reservations on Project (`codeFileCount`, `codeStorageUsed`)
 *          with CAS size guards on update, rollback on failure, and reconciliation helper.
 * - PF-04: ProjectFile is authoritative once `filesMigratedAt` is set; legacy Project.code
 *          mirror is best-effort only and strictly skips payloads > MAX_CODE_LEN (no truncation).
 * - PF-05: DB-backed migration lease (`migrationStatus`, `migrationLockToken`, `migrationLockUntil`)
 *          with owner-verified release and expired-lease recovery.
 * - PF-06: Generation-based staging & atomic pointer flip for standalone MongoDB replacement
 *          (readers only see `activeFileGeneration`; obsolete rows cleaned after flip).
 * - PF-07: Consistent UTF-8 byte accounting (`Buffer.byteLength(str, 'utf8')`) everywhere.
 */

const crypto = require('crypto');
const Project = require('../models/Project');
const ProjectFile = require('../models/ProjectFile');
const { MAX_NAME_LEN, MAX_CODE_LEN } = require('../config/db');
const { log } = require('../utils/logger');

const {
    MAX_FILE_SIZE_BYTES,
    MAX_FILES_PER_PROJECT,
    MAX_PROJECT_CODE_STORAGE_BYTES,
    normalizeFilePath,
    normalizeCodeLanguage,
    inferLanguageFromPath,
    getDefaultFilenameForLanguage
} = ProjectFile;

const MIGRATION_LEASE_MS = 30_000;
const MIGRATION_RENEW_INTERVAL_MS = 10_000;
const FILE_OP_LEASE_MS = 15_000;
const FILE_OP_RENEW_INTERVAL_MS = 5_000;
const REPLACEMENT_LEASE_MS = 30_000;
const REPLACEMENT_RENEW_INTERVAL_MS = 10_000;

// In-process optimization only; DB-level lease provides actual cross-instance safety (PF-05)
const inFlightMigrations = new Map();

function newToken() {
    return crypto.randomBytes(16).toString('hex');
}

/**
 * Acquires the project-level CRUD/maintenance lease atomically with a monotonic
 * fencing version (`fileOpFencingVersion`) so stale workers cannot commit writes
 * or rollbacks after ownership moves to a newer worker (C-03B-4).
 */
async function acquireFileOpLock(name, token, leaseMs = FILE_OP_LEASE_MS) {
    const now = new Date();
    return Project.findOneAndUpdate(
        {
            name,
            $and: [
                { $or: [{ fileOpLockUntil: null }, { fileOpLockUntil: { $lt: now } }] },
                { $or: [{ pendingFileGenerationUntil: null }, { pendingFileGenerationUntil: { $lt: now } }] }
            ]
        },
        {
            $set: {
                fileOpLockToken: token,
                fileOpLockUntil: new Date(now.getTime() + leaseMs)
            },
            $inc: {
                fileOpFencingVersion: 1
            }
        },
        { new: true }
    ).lean();
}

/**
 * Starts a tracked heartbeat timer to renew an active CRUD lease.
 * Call `stop()` in a `finally` block.
 */
function startFileOpHeartbeat(name, token, fencingVersion, leaseMs = FILE_OP_LEASE_MS) {
    const state = { lost: false };
    const timer = setInterval(() => {
        Project.findOneAndUpdate(
            {
                name,
                fileOpLockToken: token,
                fileOpFencingVersion: fencingVersion
            },
            {
                $set: { fileOpLockUntil: new Date(Date.now() + leaseMs) }
            },
            { new: true }
        ).lean().then((renewed) => {
            if (!renewed) state.lost = true;
        }).catch(() => {
            state.lost = true;
        });
    }, FILE_OP_RENEW_INTERVAL_MS);
    if (typeof timer.unref === 'function') timer.unref();
    return {
        isLost: () => state.lost,
        stop: () => clearInterval(timer)
    };
}

/**
 * Verifies the caller still holds the exact CRUD lease token AND fencing version.
 */
async function hasActiveFileOpFence(name, token, fencingVersion) {
    const doc = await Project.findOne({
        name,
        fileOpLockToken: token,
        fileOpFencingVersion: fencingVersion
    }).select('_id').lean();
    return Boolean(doc);
}

/**
 * Releases the project-level CRUD/maintenance lease strictly if owned by `token`.
 */
async function releaseFileOpLock(name, token) {
    await Project.updateOne(
        { name, fileOpLockToken: token },
        { $set: { fileOpLockToken: null, fileOpLockUntil: null } }
    ).catch(() => {});
}

/**
 * Idempotent crash recovery for expired/abandoned replacement operations (C-03B-2 / C-03B-4).
 * - Never touches active generation data.
 * - Never touches live (non-expired) replacement leases.
 * - Scopes unactivated staging cleanup strictly by `stagedByToken`.
 */
async function recoverAbandonedReplacement(name) {
    const now = new Date();
    const proj = await Project.findOne({ name })
        .select('activeFileGeneration pendingFileGeneration pendingFileGenerationToken pendingFileGenerationUntil')
        .lean();
    if (!proj || proj.pendingFileGeneration === null || proj.pendingFileGeneration === undefined) {
        return { recovered: false, reason: 'NO_PENDING_REPLACEMENT' };
    }
    if (proj.pendingFileGenerationUntil && new Date(proj.pendingFileGenerationUntil) >= now) {
        return { recovered: false, reason: 'LEASE_ACTIVE' };
    }

    const activeGen = typeof proj.activeFileGeneration === 'number' ? proj.activeFileGeneration : 0;
    const pendingGen = proj.pendingFileGeneration;
    const expiredToken = proj.pendingFileGenerationToken;

    if (pendingGen === activeGen) {
        // Activation already happened before crash: clean obsolete generations
        await ProjectFile.deleteMany({ projectName: name, generation: { $ne: activeGen } }).catch(() => {});
    } else {
        // Activation did NOT happen: remove ONLY staging rows owned by this expired token
        const cleanFilter = expiredToken
            ? { projectName: name, generation: pendingGen, stagedByToken: expiredToken }
            : { projectName: name, generation: pendingGen };
        await ProjectFile.deleteMany(cleanFilter).catch(() => {});
    }

    // Release strictly the matching expired lease
    const cleared = await Project.updateOne(
        {
            name,
            pendingFileGeneration: pendingGen,
            pendingFileGenerationToken: expiredToken,
            $or: [{ pendingFileGenerationUntil: null }, { pendingFileGenerationUntil: { $lt: now } }]
        },
        {
            $set: {
                pendingFileGeneration: null,
                pendingFileGenerationToken: null,
                pendingFileGenerationUntil: null
            }
        }
    );

    return {
        recovered: (cleared?.modifiedCount || 0) > 0 || (cleared?.matchedCount || 0) > 0,
        activated: pendingGen === activeGen,
        pendingGen,
        activeGen
    };
}

function normalizeProjectName(projectName) {
    if (typeof projectName !== 'string') return '';
    return projectName.trim().slice(0, MAX_NAME_LEN);
}

function byteSize(str) {
    return Buffer.byteLength(typeof str === 'string' ? str : '', 'utf8');
}

function sha256Hex(str) {
    return crypto.createHash('sha256').update(typeof str === 'string' ? str : '', 'utf8').digest('hex');
}

function toPublicFileDTO(doc) {
    if (!doc) return null;
    return {
        path: doc.path,
        name: doc.path.split('/').pop(),
        language: doc.language,
        content: typeof doc.content === 'string' ? doc.content : '',
        size: typeof doc.size === 'number' ? doc.size : byteSize(doc.content),
        updatedAt: doc.updatedAt || null
    };
}

/**
 * Serializes normalized ProjectFile records into the legacy JSON format.
 * Never includes `yjsState`.
 */
function serializeFilesForLegacyClient(fileDocs = []) {
    const filesMap = {};
    for (const doc of fileDocs) {
        const dto = toPublicFileDTO(doc);
        if (!dto) continue;
        filesMap[dto.path] = {
            name: dto.name,
            path: dto.path,
            content: dto.content,
            language: dto.language
        };
    }
    return {
        code: JSON.stringify({ files: filesMap }),
        language: 'json'
    };
}

async function getActiveGeneration(projectName) {
    const p = await Project.findOne({ name: projectName })
        .select('activeFileGeneration')
        .lean();
    return (p && typeof p.activeFileGeneration === 'number') ? p.activeFileGeneration : 0;
}

/**
 * Reconciles `codeFileCount` and `codeStorageUsed` counters on Project
 * from the actual active-generation ProjectFile records (PF-03 crash recovery).
 */
async function reconcileProjectCodeStats(projectName) {
    const name = normalizeProjectName(projectName);
    if (!name) return null;
    const opToken = newToken();
    const locked = await acquireFileOpLock(name, opToken);
    if (!locked) {
        return { ok: false, code: 'LOCK_BUSY', error: 'Cannot reconcile counters while file operations or replacement are active.' };
    }
    try {
        const activeGen = typeof locked.activeFileGeneration === 'number' ? locked.activeFileGeneration : 0;
        const rows = await ProjectFile.find({ projectName: name, generation: activeGen })
            .select('size content')
            .lean();
        let totalBytes = 0;
        for (const r of rows) {
            totalBytes += typeof r.size === 'number' ? r.size : byteSize(r.content);
        }
        await Project.updateOne(
            { name, fileOpLockToken: opToken, activeFileGeneration: activeGen },
            { $set: { codeFileCount: rows.length, codeStorageUsed: totalBytes } }
        );
        return { ok: true, count: rows.length, totalBytes, generation: activeGen };
    } catch (err) {
        log('warn', `[PROJECT-FILES] Could not reconcile stats for "${name}": ${err.message}`);
        return null;
    } finally {
        await releaseFileOpLock(name, opToken);
    }
}

const syncProjectCodeStats = reconcileProjectCodeStats;

/**
 * Best-effort compatibility mirror of normalized files into legacy `Project.code` (PF-04).
 * Never truncates, never writes payloads > MAX_CODE_LEN (UTF-8 bytes), and never fails
 * the authoritative normalized write if mirroring fails.
 */
async function syncLegacyMirror(projectName, fileDocs) {
    const name = normalizeProjectName(projectName);
    if (!name) return { mirrored: false, reason: 'INVALID_PROJECT' };
    try {
        const files = Array.isArray(fileDocs) ? fileDocs : await getProjectFiles(name);
        const legacy = serializeFilesForLegacyClient(files);
        if (byteSize(legacy.code) > MAX_CODE_LEN) {
            return { mirrored: false, reason: 'EXCEEDS_LEGACY_LIMIT' };
        }
        await Project.updateOne(
            { name },
            { $set: { code: legacy.code, codeLanguage: 'json' } }
        );
        return { mirrored: true, legacy };
    } catch (err) {
        log('warn', `[PROJECT-FILES] Legacy mirror failed for "${name}": ${err.message}`);
        return { mirrored: false, reason: 'MIRROR_WRITE_ERROR' };
    }
}

/**
 * Retrieves all active-generation normalized files for a project (excludes yjsState).
 */
async function getProjectFiles(projectName, generationOverride) {
    const name = normalizeProjectName(projectName);
    if (!name) return [];
    const gen = typeof generationOverride === 'number'
        ? generationOverride
        : await getActiveGeneration(name);
    const docs = await ProjectFile.find({ projectName: name, generation: gen })
        .select('-yjsState')
        .sort({ path: 1 })
        .lean();
    return docs.map(toPublicFileDTO);
}

/**
 * Retrieves a single active-generation project file by project-relative path.
 */
async function getProjectFile(projectName, rawPath) {
    const name = normalizeProjectName(projectName);
    const safePath = normalizeFilePath(rawPath);
    if (!name || !safePath) return null;
    const gen = await getActiveGeneration(name);
    const doc = await ProjectFile.findOne({ projectName: name, generation: gen, path: safePath })
        .select('-yjsState')
        .lean();
    return doc ? toPublicFileDTO(doc) : null;
}

/**
 * Creates a new ProjectFile with atomic counter reservation on Project (PF-03).
 * Rolls back reservation on duplicate key or write failure.
 */
async function createProjectFile(projectName, rawPath, content = '', language) {
    const name = normalizeProjectName(projectName);
    if (!name) return { ok: false, code: 'INVALID_PROJECT', error: 'Invalid project name.' };

    const safePath = normalizeFilePath(rawPath);
    if (!safePath) return { ok: false, code: 'INVALID_PATH', error: 'Invalid or unsafe file path.' };

    if (typeof content !== 'string') {
        return { ok: false, code: 'INVALID_CONTENT', error: 'File content must be a string.' };
    }

    const size = byteSize(content);
    if (size > MAX_FILE_SIZE_BYTES) {
        return {
            ok: false,
            code: 'FILE_TOO_LARGE',
            error: `File exceeds maximum size of ${MAX_FILE_SIZE_BYTES} bytes.`
        };
    }

    const safeLang = language !== undefined && language !== null && language !== ''
        ? normalizeCodeLanguage(language)
        : inferLanguageFromPath(safePath);
    if (!safeLang) {
        return { ok: false, code: 'INVALID_LANGUAGE', error: 'Unsupported or invalid language.' };
    }

    const opToken = newToken();
    const opLock = await acquireFileOpLock(name, opToken);
    if (!opLock) {
        return { ok: false, code: 'LOCK_BUSY', error: 'Another file operation or workspace replacement is in progress. Please retry.' };
    }
    const fencingVersion = typeof opLock.fileOpFencingVersion === 'number' ? opLock.fileOpFencingVersion : 0;
    const heartbeat = startFileOpHeartbeat(name, opToken, fencingVersion);

    try {
        // Atomic quota reservation fenced by opToken + fencingVersion
        const reservedProject = await Project.findOneAndUpdate(
            {
                name,
                fileOpLockToken: opToken,
                fileOpFencingVersion: fencingVersion,
                codeFileCount: { $lt: MAX_FILES_PER_PROJECT },
                codeStorageUsed: { $lte: MAX_PROJECT_CODE_STORAGE_BYTES - size }
            },
            {
                $inc: { codeFileCount: 1, codeStorageUsed: size }
            },
            { new: true }
        ).lean();

        if (!reservedProject) {
            if (heartbeat.isLost() || !(await hasActiveFileOpFence(name, opToken, fencingVersion))) {
                return { ok: false, code: 'LOCK_LOST', error: 'File operation lease expired before reservation. Please retry.' };
            }
            const current = await Project.findOne({ name })
                .select('codeFileCount codeStorageUsed')
                .lean();
            if (!current) {
                return { ok: false, code: 'PROJECT_NOT_FOUND', error: 'Project not found.' };
            }
            if ((current.codeFileCount || 0) >= MAX_FILES_PER_PROJECT) {
                return {
                    ok: false,
                    code: 'FILE_COUNT_LIMIT',
                    error: `Project has reached the maximum of ${MAX_FILES_PER_PROJECT} files.`
                };
            }
            return {
                ok: false,
                code: 'STORAGE_QUOTA_EXCEEDED',
                error: `Project code storage quota (${MAX_PROJECT_CODE_STORAGE_BYTES} bytes) exceeded.`
            };
        }

        if (heartbeat.isLost() || !(await hasActiveFileOpFence(name, opToken, fencingVersion))) {
            return { ok: false, code: 'LOCK_LOST', error: 'File operation lease expired before create. Please retry.' };
        }

        const activeGen = typeof reservedProject.activeFileGeneration === 'number'
            ? reservedProject.activeFileGeneration
            : 0;

        try {
            const doc = await ProjectFile.create({
                projectName: name,
                generation: activeGen,
                path: safePath,
                language: safeLang,
                content,
                size,
                fencingVersion
            });
            return { ok: true, file: toPublicFileDTO(doc) };
        } catch (err) {
            // Fenced rollback: only roll back counters if we still own the exact lease & fencing version
            await Project.updateOne(
                { name, fileOpLockToken: opToken, fileOpFencingVersion: fencingVersion },
                { $inc: { codeFileCount: -1, codeStorageUsed: -size } }
            ).catch(() => {});
            if (err && err.code === 11000) {
                return { ok: false, code: 'DUPLICATE_FILE', error: `File "${safePath}" already exists.` };
            }
            throw err;
        }
    } finally {
        heartbeat.stop();
        await releaseFileOpLock(name, opToken);
    }
}

/**
 * Updates an existing ProjectFile with atomic byte-delta reservation and CAS guard (PF-03).
 * Positive delta is reserved before write; negative delta is released ONLY after write succeeds.
 * Does not touch `yjsState`.
 */
async function updateProjectFile(projectName, rawPath, content, language) {
    const name = normalizeProjectName(projectName);
    if (!name) return { ok: false, code: 'INVALID_PROJECT', error: 'Invalid project name.' };

    const safePath = normalizeFilePath(rawPath);
    if (!safePath) return { ok: false, code: 'INVALID_PATH', error: 'Invalid or unsafe file path.' };

    if (typeof content !== 'string') {
        return { ok: false, code: 'INVALID_CONTENT', error: 'File content must be a string.' };
    }

    const newSize = byteSize(content);
    if (newSize > MAX_FILE_SIZE_BYTES) {
        return {
            ok: false,
            code: 'FILE_TOO_LARGE',
            error: `File exceeds maximum size of ${MAX_FILE_SIZE_BYTES} bytes.`
        };
    }

    let safeLang = null;
    if (language !== undefined && language !== null && language !== '') {
        safeLang = normalizeCodeLanguage(language);
        if (!safeLang) {
            return { ok: false, code: 'INVALID_LANGUAGE', error: 'Unsupported or invalid language.' };
        }
    }

    const opToken = newToken();
    const opLock = await acquireFileOpLock(name, opToken);
    if (!opLock) {
        return { ok: false, code: 'LOCK_BUSY', error: 'Another file operation or workspace replacement is in progress. Please retry.' };
    }
    const fencingVersion = typeof opLock.fileOpFencingVersion === 'number' ? opLock.fileOpFencingVersion : 0;
    const heartbeat = startFileOpHeartbeat(name, opToken, fencingVersion);

    try {
        const activeGen = typeof opLock.activeFileGeneration === 'number' ? opLock.activeFileGeneration : 0;
        const existing = await ProjectFile.findOne({ projectName: name, generation: activeGen, path: safePath })
            .select('size')
            .lean();
        if (!existing) {
            return { ok: false, code: 'FILE_NOT_FOUND', error: `File "${safePath}" not found.` };
        }

        const oldSize = typeof existing.size === 'number' ? existing.size : 0;
        const delta = newSize - oldSize;

        // Reserve positive growth atomically fenced by opToken + fencingVersion
        if (delta > 0) {
            const reserved = await Project.findOneAndUpdate(
                {
                    name,
                    fileOpLockToken: opToken,
                    fileOpFencingVersion: fencingVersion,
                    codeStorageUsed: { $lte: MAX_PROJECT_CODE_STORAGE_BYTES - delta }
                },
                { $inc: { codeStorageUsed: delta } },
                { new: true }
            ).lean();
            if (!reserved) {
                if (heartbeat.isLost() || !(await hasActiveFileOpFence(name, opToken, fencingVersion))) {
                    return { ok: false, code: 'LOCK_LOST', error: 'File operation lease expired before reservation. Please retry.' };
                }
                return {
                    ok: false,
                    code: 'STORAGE_QUOTA_EXCEEDED',
                    error: `Project code storage quota (${MAX_PROJECT_CODE_STORAGE_BYTES} bytes) exceeded.`
                };
            }
        }

        if (heartbeat.isLost() || !(await hasActiveFileOpFence(name, opToken, fencingVersion))) {
            if (delta > 0) {
                await Project.updateOne(
                    { name, fileOpLockToken: opToken, fileOpFencingVersion: fencingVersion },
                    { $inc: { codeStorageUsed: -delta } }
                ).catch(() => {});
            }
            return { ok: false, code: 'LOCK_LOST', error: 'File operation lease expired before update. Please retry.' };
        }

        const updateDoc = { content, size: newSize, fencingVersion };
        if (safeLang) updateDoc.language = safeLang;

        let updated;
        try {
            // Document-level fencing (`fencingVersion <= current`) + CAS `size: oldSize`
            updated = await ProjectFile.findOneAndUpdate(
                {
                    projectName: name,
                    generation: activeGen,
                    path: safePath,
                    size: oldSize,
                    $or: [
                        { fencingVersion: { $lte: fencingVersion } },
                        { fencingVersion: { $exists: false } },
                        { fencingVersion: null }
                    ]
                },
                { $set: updateDoc },
                { new: true, projection: '-yjsState' }
            ).lean();
        } catch (err) {
            if (delta > 0) {
                await Project.updateOne(
                    { name, fileOpLockToken: opToken, fileOpFencingVersion: fencingVersion },
                    { $inc: { codeStorageUsed: -delta } }
                ).catch(() => {});
            }
            throw err;
        }

        if (!updated) {
            if (delta > 0) {
                await Project.updateOne(
                    { name, fileOpLockToken: opToken, fileOpFencingVersion: fencingVersion },
                    { $inc: { codeStorageUsed: -delta } }
                ).catch(() => {});
            }
            const stillExists = await ProjectFile.exists({ projectName: name, generation: activeGen, path: safePath });
            if (!stillExists) {
                return { ok: false, code: 'FILE_NOT_FOUND', error: `File "${safePath}" not found.` };
            }
            return { ok: false, code: 'CONFLICT', error: `File "${safePath}" was modified concurrently. Please retry.` };
        }

        // Release negative delta strictly fenced by opToken + fencingVersion
        if (delta < 0) {
            await Project.updateOne(
                { name, fileOpLockToken: opToken, fileOpFencingVersion: fencingVersion },
                { $inc: { codeStorageUsed: delta } }
            ).catch(() => {});
        }

        return { ok: true, file: toPublicFileDTO(updated) };
    } finally {
        heartbeat.stop();
        await releaseFileOpLock(name, opToken);
    }
}

/**
 * Renames a ProjectFile within the same project & active generation.
 * Does not modify file count or storage counters.
 */
async function renameProjectFile(projectName, rawOldPath, rawNewPath) {
    const name = normalizeProjectName(projectName);
    if (!name) return { ok: false, code: 'INVALID_PROJECT', error: 'Invalid project name.' };

    const oldPath = normalizeFilePath(rawOldPath);
    const newPath = normalizeFilePath(rawNewPath);
    if (!oldPath || !newPath) {
        return { ok: false, code: 'INVALID_PATH', error: 'Invalid or unsafe file path.' };
    }

    const opToken = newToken();
    const opLock = await acquireFileOpLock(name, opToken);
    if (!opLock) {
        return { ok: false, code: 'LOCK_BUSY', error: 'Another file operation or workspace replacement is in progress. Please retry.' };
    }
    const fencingVersion = typeof opLock.fileOpFencingVersion === 'number' ? opLock.fileOpFencingVersion : 0;
    const heartbeat = startFileOpHeartbeat(name, opToken, fencingVersion);

    try {
        const activeGen = typeof opLock.activeFileGeneration === 'number' ? opLock.activeFileGeneration : 0;

        if (heartbeat.isLost() || !(await hasActiveFileOpFence(name, opToken, fencingVersion))) {
            return { ok: false, code: 'LOCK_LOST', error: 'File operation lease expired before rename. Please retry.' };
        }

        if (oldPath === newPath) {
            const doc = await ProjectFile.findOne({ projectName: name, generation: activeGen, path: oldPath })
                .select('-yjsState')
                .lean();
            if (!doc) return { ok: false, code: 'FILE_NOT_FOUND', error: `File "${oldPath}" not found.` };
            return { ok: true, file: toPublicFileDTO(doc), oldPath, newPath };
        }

        const targetExists = await ProjectFile.exists({ projectName: name, generation: activeGen, path: newPath });
        if (targetExists) {
            return { ok: false, code: 'DUPLICATE_FILE', error: `Target file "${newPath}" already exists.` };
        }

        try {
            const updated = await ProjectFile.findOneAndUpdate(
                {
                    projectName: name,
                    generation: activeGen,
                    path: oldPath,
                    $or: [
                        { fencingVersion: { $lte: fencingVersion } },
                        { fencingVersion: { $exists: false } },
                        { fencingVersion: null }
                    ]
                },
                { $set: { path: newPath, language: inferLanguageFromPath(newPath), fencingVersion } },
                { new: true, projection: '-yjsState' }
            ).lean();
            if (!updated) {
                return { ok: false, code: 'FILE_NOT_FOUND', error: `File "${oldPath}" not found.` };
            }
            return { ok: true, file: toPublicFileDTO(updated), oldPath, newPath };
        } catch (err) {
            if (err && err.code === 11000) {
                return { ok: false, code: 'DUPLICATE_FILE', error: `Target file "${newPath}" already exists.` };
            }
            throw err;
        }
    } finally {
        heartbeat.stop();
        await releaseFileOpLock(name, opToken);
    }
}

/**
 * Deletes a single ProjectFile atomically and decrements counters only if deleted.
 * Prevents double-delete double-decrement races (PF-03).
 */
async function deleteProjectFile(projectName, rawPath) {
    const name = normalizeProjectName(projectName);
    if (!name) return { ok: false, code: 'INVALID_PROJECT', error: 'Invalid project name.' };

    const safePath = normalizeFilePath(rawPath);
    if (!safePath) return { ok: false, code: 'INVALID_PATH', error: 'Invalid or unsafe file path.' };

    const opToken = newToken();
    const opLock = await acquireFileOpLock(name, opToken);
    if (!opLock) {
        return { ok: false, code: 'LOCK_BUSY', error: 'Another file operation or workspace replacement is in progress. Please retry.' };
    }
    const fencingVersion = typeof opLock.fileOpFencingVersion === 'number' ? opLock.fileOpFencingVersion : 0;
    const heartbeat = startFileOpHeartbeat(name, opToken, fencingVersion);

    try {
        const activeGen = typeof opLock.activeFileGeneration === 'number' ? opLock.activeFileGeneration : 0;

        if (heartbeat.isLost() || !(await hasActiveFileOpFence(name, opToken, fencingVersion))) {
            return { ok: false, code: 'LOCK_LOST', error: 'File operation lease expired before delete. Please retry.' };
        }

        const deleted = await ProjectFile.findOneAndDelete({
            projectName: name,
            generation: activeGen,
            path: safePath,
            $or: [
                { fencingVersion: { $lte: fencingVersion } },
                { fencingVersion: { $exists: false } },
                { fencingVersion: null }
            ]
        }).lean();

        if (!deleted) {
            return { ok: false, code: 'FILE_NOT_FOUND', error: `File "${safePath}" not found.` };
        }

        const decSize = typeof deleted.size === 'number' ? deleted.size : byteSize(deleted.content);
        const updatedProj = await Project.findOneAndUpdate(
            { name, fileOpLockToken: opToken, fileOpFencingVersion: fencingVersion },
            { $inc: { codeFileCount: -1, codeStorageUsed: -decSize } },
            { new: true }
        ).lean();

        // Guard against negative drift using inline fenced clamp (avoids nested lock)
        if (updatedProj && (updatedProj.codeFileCount < 0 || updatedProj.codeStorageUsed < 0)) {
            await Project.updateOne(
                { name, fileOpLockToken: opToken, fileOpFencingVersion: fencingVersion },
                {
                    $set: {
                        codeFileCount: Math.max(0, updatedProj.codeFileCount || 0),
                        codeStorageUsed: Math.max(0, updatedProj.codeStorageUsed || 0)
                    }
                }
            ).catch(() => {});
        }

        return { ok: true, path: safePath };
    } finally {
        heartbeat.stop();
        await releaseFileOpLock(name, opToken);
    }
}

/**
 * Parses and strictly validates a legacy code blob (multi-file JSON or plain text)
 * into normalized candidate file objects WITHOUT writing to MongoDB.
 */
function parseAndValidateLegacyCode(rawCode, rawLanguage = 'javascript') {
    const candidates = [];
    const text = typeof rawCode === 'string' ? rawCode : '';
    const trimmed = text.trim();

    if (!trimmed) {
        return { ok: true, candidates: [] };
    }

    let isMultiFile = false;
    if (trimmed.startsWith('{') && trimmed.includes('"files"')) {
        let parsed;
        try {
            parsed = JSON.parse(text);
        } catch (_) {
            return {
                ok: false,
                code: 'MALFORMED_LEGACY_JSON',
                error: 'Legacy multi-file JSON is malformed and cannot be migrated safely.'
            };
        }
        if (parsed && typeof parsed === 'object' && 'files' in parsed) {
            if (!parsed.files || typeof parsed.files !== 'object' || Array.isArray(parsed.files)) {
                return {
                    ok: false,
                    code: 'MALFORMED_LEGACY_JSON',
                    error: 'Legacy multi-file JSON "files" field must be an object.'
                };
            }
            isMultiFile = true;
            const entries = Object.entries(parsed.files);
            if (entries.length > MAX_FILES_PER_PROJECT) {
                return {
                    ok: false,
                    code: 'FILE_COUNT_LIMIT',
                    error: `Legacy project contains ${entries.length} files, exceeding limit of ${MAX_FILES_PER_PROJECT}.`
                };
            }
            let totalBytes = 0;
            const seen = new Set();
            for (const [entryPath, entryVal] of entries) {
                const safePath = normalizeFilePath(entryPath);
                if (!safePath) {
                    return { ok: false, code: 'INVALID_PATH', error: `Invalid legacy file path: "${entryPath}".` };
                }
                if (seen.has(safePath)) {
                    return { ok: false, code: 'DUPLICATE_FILE', error: `Duplicate normalized path in legacy project: "${safePath}".` };
                }
                seen.add(safePath);

                const fileContent = typeof entryVal === 'string'
                    ? entryVal
                    : (entryVal && typeof entryVal.content === 'string' ? entryVal.content : null);
                if (fileContent === null) {
                    return { ok: false, code: 'INVALID_CONTENT', error: `Invalid content for legacy file "${safePath}".` };
                }
                const size = byteSize(fileContent);
                if (size > MAX_FILE_SIZE_BYTES) {
                    return { ok: false, code: 'FILE_TOO_LARGE', error: `Legacy file "${safePath}" exceeds ${MAX_FILE_SIZE_BYTES} bytes.` };
                }
                totalBytes += size;
                if (totalBytes > MAX_PROJECT_CODE_STORAGE_BYTES) {
                    return {
                        ok: false,
                        code: 'STORAGE_QUOTA_EXCEEDED',
                        error: `Legacy project exceeds ${MAX_PROJECT_CODE_STORAGE_BYTES} bytes total code quota.`
                    };
                }
                const rawEntryLang = (entryVal && typeof entryVal === 'object') ? entryVal.language : undefined;
                const safeLang = rawEntryLang
                    ? (normalizeCodeLanguage(rawEntryLang) || inferLanguageFromPath(safePath))
                    : inferLanguageFromPath(safePath);
                candidates.push({
                    path: safePath,
                    language: safeLang,
                    content: fileContent,
                    size,
                    hash: sha256Hex(fileContent)
                });
            }
        }
    }

    if (!isMultiFile) {
        const size = byteSize(text);
        if (size > MAX_FILE_SIZE_BYTES) {
            return {
                ok: false,
                code: 'FILE_TOO_LARGE',
                error: `Legacy code blob exceeds ${MAX_FILE_SIZE_BYTES} bytes.`
            };
        }
        const safeLang = normalizeCodeLanguage(rawLanguage) || 'javascript';
        const defaultPath = getDefaultFilenameForLanguage(safeLang);
        candidates.push({
            path: defaultPath,
            language: safeLang,
            content: text,
            size,
            hash: sha256Hex(text)
        });
    }

    return { ok: true, candidates };
}

/**
 * Verifies every expected candidate path, language, and SHA-256 content hash
 * against the persisted documents (PF-01 / PF-02).
 */
function verifyCandidatesMatchPersisted(candidates, persistedDocs) {
    const persistedByPath = new Map();
    for (const d of persistedDocs) {
        persistedByPath.set(d.path, d);
    }

    const missing = [];
    const conflicts = [];
    const matched = [];

    for (const c of candidates) {
        const existing = persistedByPath.get(c.path);
        if (!existing) {
            missing.push(c);
            continue;
        }
        const existingHash = sha256Hex(existing.content);
        if (existing.language !== c.language || existingHash !== c.hash) {
            conflicts.push({
                path: c.path,
                expectedLanguage: c.language,
                actualLanguage: existing.language,
                expectedHash: c.hash,
                actualHash: existingHash
            });
        } else {
            matched.push(c);
        }
    }

    return {
        exactMatch: missing.length === 0 && conflicts.length === 0,
        missing,
        conflicts,
        matched
    };
}

/**
 * Standalone-safe recoverable replacement using generation staging & atomic pointer flip (PF-06).
 * Readers ONLY see `activeFileGeneration`, so a partially staged generation is never exposed.
 */
async function replaceProjectFilesValidated(projectName, candidates) {
    const name = normalizeProjectName(projectName);
    if (!name) return { ok: false, code: 'INVALID_PROJECT', error: 'Invalid project name.' };
    if (!Array.isArray(candidates)) return { ok: false, code: 'INVALID_CONTENT', error: 'Candidates must be an array.' };

    if (candidates.length > MAX_FILES_PER_PROJECT) {
        return { ok: false, code: 'FILE_COUNT_LIMIT', error: `Maximum of ${MAX_FILES_PER_PROJECT} files exceeded.` };
    }

    let totalBytes = 0;
    const seen = new Set();
    const normalized = [];

    for (const item of candidates) {
        const safePath = normalizeFilePath(item?.path);
        if (!safePath) return { ok: false, code: 'INVALID_PATH', error: `Invalid file path: "${item?.path}".` };
        if (seen.has(safePath)) return { ok: false, code: 'DUPLICATE_FILE', error: `Duplicate file path: "${safePath}".` };
        seen.add(safePath);

        if (typeof item.content !== 'string') {
            return { ok: false, code: 'INVALID_CONTENT', error: `Content for "${safePath}" must be a string.` };
        }
        const size = byteSize(item.content);
        if (size > MAX_FILE_SIZE_BYTES) {
            return { ok: false, code: 'FILE_TOO_LARGE', error: `File "${safePath}" exceeds ${MAX_FILE_SIZE_BYTES} bytes.` };
        }
        totalBytes += size;
        if (totalBytes > MAX_PROJECT_CODE_STORAGE_BYTES) {
            return { ok: false, code: 'STORAGE_QUOTA_EXCEEDED', error: `Project storage quota (${MAX_PROJECT_CODE_STORAGE_BYTES} bytes) exceeded.` };
        }
        const safeLang = item.language
            ? (normalizeCodeLanguage(item.language) || inferLanguageFromPath(safePath))
            : inferLanguageFromPath(safePath);
        normalized.push({
            path: safePath,
            language: safeLang,
            content: item.content,
            size,
            hash: sha256Hex(item.content)
        });
    }

    // Attempt recovery of any expired replacement lease first (C-03B-2)
    await recoverAbandonedReplacement(name).catch(() => {});

    const project = await Project.findOne({ name })
        .select('activeFileGeneration pendingFileGeneration pendingFileGenerationUntil fileOpLockUntil')
        .lean();
    if (!project) {
        return { ok: false, code: 'PROJECT_NOT_FOUND', error: 'Project not found.' };
    }

    const currentGen = typeof project.activeFileGeneration === 'number' ? project.activeFileGeneration : 0;
    const opToken = newToken();
    const now = new Date();

    // Ensure lastFileGeneration >= activeFileGeneration before atomic allocation (C-03B-4 Fix B)
    // Atomically acquire replacement slot AND allocate a strictly monotonic generation
    const claimed = await Project.findOneAndUpdate(
        {
            name,
            activeFileGeneration: currentGen,
            $and: [
                { $or: [{ pendingFileGenerationUntil: null }, { pendingFileGenerationUntil: { $lt: now } }] },
                { $or: [{ fileOpLockUntil: null }, { fileOpLockUntil: { $lt: now } }] }
            ]
        },
        {
            $set: {
                pendingFileGenerationToken: opToken,
                pendingFileGenerationUntil: new Date(now.getTime() + REPLACEMENT_LEASE_MS)
            },
            $inc: {
                lastFileGeneration: 1
            }
        },
        { new: true }
    ).lean();

    if (!claimed) {
        return {
            ok: false,
            code: 'REPLACE_IN_PROGRESS',
            error: 'Another workspace operation or replacement is in progress. Please retry.'
        };
    }

    // Guarantee nextGen is strictly greater than activeFileGeneration and never reused
    const nextGen = Math.max(claimed.lastFileGeneration || 1, currentGen + 1);
    if (claimed.lastFileGeneration < nextGen) {
        await Project.updateOne(
            { name, pendingFileGenerationToken: opToken },
            { $set: { lastFileGeneration: nextGen, pendingFileGeneration: nextGen } }
        );
    } else {
        await Project.updateOne(
            { name, pendingFileGenerationToken: opToken },
            { $set: { pendingFileGeneration: nextGen } }
        );
    }

    // Start tracked replacement lease-renewal heartbeat (C-03B-4 Fix D)
    let replLeaseLost = false;
    const replTimer = setInterval(() => {
        Project.findOneAndUpdate(
            { name, pendingFileGeneration: nextGen, pendingFileGenerationToken: opToken },
            { $set: { pendingFileGenerationUntil: new Date(Date.now() + REPLACEMENT_LEASE_MS) } },
            { new: true }
        ).lean().then((renewed) => {
            if (!renewed) replLeaseLost = true;
        }).catch(() => {
            replLeaseLost = true;
        });
    }, REPLACEMENT_RENEW_INTERVAL_MS);
    if (typeof replTimer.unref === 'function') replTimer.unref();

    let switched = false;
    try {
        if (replLeaseLost) {
            throw new Error('Replacement lease lost before staging.');
        }

        // 1. Stage all candidate files into isolated `nextGen` tagged with `stagedByToken` (Fix C)
        if (normalized.length > 0) {
            const ops = normalized.map((f) => ({
                updateOne: {
                    filter: { projectName: name, generation: nextGen, path: f.path },
                    update: {
                        $set: {
                            projectName: name,
                            generation: nextGen,
                            path: f.path,
                            language: f.language,
                            content: f.content,
                            size: f.size,
                            stagedByToken: opToken
                        }
                    },
                    upsert: true
                }
            }));
            await ProjectFile.bulkWrite(ops, { ordered: true });
        }

        if (replLeaseLost) {
            throw new Error('Replacement lease lost during staging.');
        }

        // 2. Verify every single staged file matches expected path, language & SHA-256 hash
        const stagedDocs = await ProjectFile.find({
            projectName: name,
            generation: nextGen,
            ...(normalized.length > 0 ? { stagedByToken: opToken } : {})
        })
            .select('-yjsState')
            .lean();
        const verification = verifyCandidatesMatchPersisted(normalized, stagedDocs);
        if (!verification.exactMatch) {
            throw new Error(`Staging verification failed (missing=${verification.missing.length}, conflicts=${verification.conflicts.length}).`);
        }

        if (replLeaseLost) {
            throw new Error('Replacement lease lost before activation.');
        }

        // 3. Atomic pointer flip verifying lease ownership, expiration, AND expected active generation
        const flipped = await Project.findOneAndUpdate(
            {
                name,
                activeFileGeneration: currentGen,
                pendingFileGeneration: nextGen,
                pendingFileGenerationToken: opToken,
                $or: [
                    { pendingFileGenerationUntil: null },
                    { pendingFileGenerationUntil: { $gte: new Date() } }
                ]
            },
            {
                $set: {
                    activeFileGeneration: nextGen,
                    pendingFileGeneration: null,
                    pendingFileGenerationToken: null,
                    pendingFileGenerationUntil: null,
                    codeFileCount: normalized.length,
                    codeStorageUsed: totalBytes
                }
            },
            { new: true }
        ).lean();

        if (!flipped) {
            throw new Error('Could not activate staged generation due to concurrent modification or expired lease.');
        }
        switched = true;

        // 4. Clean up obsolete generations strictly AFTER atomic switch succeeded
        await ProjectFile.deleteMany({
            projectName: name,
            generation: { $ne: nextGen }
        }).catch((cleanErr) => {
            log('warn', `[PROJECT-FILES] Obsolete generation cleanup warning for "${name}": ${cleanErr.message}`);
        });

        const files = await getProjectFiles(name, nextGen);
        return { ok: true, files, generation: nextGen };
    } catch (err) {
        if (!switched) {
            // Roll back ONLY staged rows owned by THIS opToken and release strictly our own lease (Fix C)
            await ProjectFile.deleteMany({
                projectName: name,
                generation: nextGen,
                stagedByToken: opToken
            }).catch(() => {});
            await Project.updateOne(
                { name, pendingFileGeneration: nextGen, pendingFileGenerationToken: opToken },
                {
                    $set: {
                        pendingFileGeneration: null,
                        pendingFileGenerationToken: null,
                        pendingFileGenerationUntil: null
                    }
                }
            ).catch(() => {});
        }
        log('error', `[PROJECT-FILES] Replacement failed for "${name}": ${err.message}`);
        return { ok: false, code: 'REPLACE_FAILED', error: err.message || 'Workspace replacement failed.' };
    } finally {
        clearInterval(replTimer);
    }
}

/**
 * Releases a migration lease ONLY if owned by `lockToken` (PF-05).
 */
async function releaseMigrationLease(name, lockToken, markPending = true) {
    const update = {
        migrationLockToken: null,
        migrationLockUntil: null
    };
    if (markPending) update.migrationStatus = 'pending';
    await Project.updateOne(
        { name, migrationLockToken: lockToken, filesMigratedAt: null },
        { $set: update }
    ).catch(() => {});
}

/**
 * Database-coordinated, idempotent, exact-verified legacy migration (PF-01, PF-02, PF-05).
 * - Acquires a DB-backed lease with expiration so two independent processes never collide.
 * - Never trusts record count alone: verifies exact path + language + SHA-256 hash.
 * - Never overwrites conflicting pre-existing ProjectFile records.
 * - Releases lease strictly verifying `lockToken`.
 */
async function migrateLegacyProject(projectName) {
    const name = normalizeProjectName(projectName);
    if (!name) return { ok: false, code: 'INVALID_PROJECT', error: 'Invalid project name.' };

    if (inFlightMigrations.has(name)) {
        return inFlightMigrations.get(name);
    }

    const migrationPromise = (async () => {
        const lockToken = crypto.randomBytes(16).toString('hex');
        let leaseAcquired = false;

        try {
            const existingProj = await Project.findOne({ name })
                .select('name code codeLanguage filesMigratedAt migrationStatus migrationLockUntil activeFileGeneration')
                .lean();
            if (!existingProj) {
                return { ok: false, code: 'PROJECT_NOT_FOUND', error: 'Project not found.' };
            }
            if (existingProj.filesMigratedAt) {
                const files = await getProjectFiles(name, existingProj.activeFileGeneration || 0);
                return { ok: true, migrated: false, alreadyMigrated: true, files };
            }

            // Acquire DB-backed migration lease atomically (PF-05)
            const now = new Date();
            const lease = await Project.findOneAndUpdate(
                {
                    name,
                    filesMigratedAt: null,
                    $or: [
                        { migrationLockUntil: null },
                        { migrationLockUntil: { $lt: now } }
                    ]
                },
                {
                    $set: {
                        migrationStatus: 'in_progress',
                        migrationLockToken: lockToken,
                        migrationLockUntil: new Date(now.getTime() + MIGRATION_LEASE_MS)
                    }
                },
                { new: true }
            ).lean();

            if (!lease) {
                // Re-check if another process just finished migration
                const recheck = await Project.findOne({ name })
                    .select('filesMigratedAt activeFileGeneration')
                    .lean();
                if (recheck && recheck.filesMigratedAt) {
                    const files = await getProjectFiles(name, recheck.activeFileGeneration || 0);
                    return { ok: true, migrated: false, alreadyMigrated: true, files };
                }
                return {
                    ok: false,
                    migrated: false,
                    code: 'MIGRATION_IN_PROGRESS',
                    error: 'Project migration is currently in progress on another worker.'
                };
            }
            leaseAcquired = true;

            // Start tracked lease-renewal heartbeat (C-03B-2 Warning 3)
            let leaseLost = false;
            const renewTimer = setInterval(() => {
                Project.findOneAndUpdate(
                    { name, migrationLockToken: lockToken, filesMigratedAt: null },
                    { $set: { migrationLockUntil: new Date(Date.now() + MIGRATION_LEASE_MS) } },
                    { new: true }
                ).lean().then((renewed) => {
                    if (!renewed) leaseLost = true;
                }).catch(() => {
                    leaseLost = true;
                });
            }, MIGRATION_RENEW_INTERVAL_MS);
            if (typeof renewTimer.unref === 'function') renewTimer.unref();

            try {
                const activeGen = typeof lease.activeFileGeneration === 'number' ? lease.activeFileGeneration : 0;
                const validation = parseAndValidateLegacyCode(lease.code, lease.codeLanguage);
                if (!validation.ok) {
                    await releaseMigrationLease(name, lockToken, true);
                    leaseAcquired = false;
                    return { ok: false, migrated: false, code: validation.code, error: validation.error };
                }

                const { candidates } = validation;
                const currentDocs = await ProjectFile.find({ projectName: name, generation: activeGen })
                    .select('-yjsState')
                    .lean();

                // Check pre-existing records strictly — NEVER overwrite conflicts (PF-01)
                const preCheck = verifyCandidatesMatchPersisted(candidates, currentDocs);
                if (preCheck.conflicts.length > 0) {
                    await releaseMigrationLease(name, lockToken, true);
                    leaseAcquired = false;
                    return {
                        ok: false,
                        migrated: false,
                        code: 'MIGRATION_CONFLICT',
                        error: `Migration stopped: ${preCheck.conflicts.length} existing file(s) differ from legacy Project.code.`,
                        conflicts: preCheck.conflicts.map(c => c.path)
                    };
                }

                if (leaseLost) {
                    return { ok: false, migrated: false, code: 'MIGRATION_LEASE_LOST', error: 'Migration lease lost before write.' };
                }

                // Write ONLY missing legacy candidates using $setOnInsert
                if (preCheck.missing.length > 0) {
                    const ops = preCheck.missing.map((c) => ({
                        updateOne: {
                            filter: { projectName: name, generation: activeGen, path: c.path },
                            update: {
                                $setOnInsert: {
                                    projectName: name,
                                    generation: activeGen,
                                    path: c.path,
                                    language: c.language,
                                    content: c.content,
                                    size: c.size
                                }
                            },
                            upsert: true
                        }
                    }));
                    await ProjectFile.bulkWrite(ops, { ordered: true });
                }

                if (leaseLost) {
                    return { ok: false, migrated: false, code: 'MIGRATION_LEASE_LOST', error: 'Migration lease lost before verification.' };
                }

                // Exact post-write verification: path + language + SHA-256 content (PF-02)
                const afterDocs = await ProjectFile.find({ projectName: name, generation: activeGen })
                    .select('-yjsState')
                    .lean();
                const postCheck = verifyCandidatesMatchPersisted(candidates, afterDocs);
                if (!postCheck.exactMatch) {
                    await releaseMigrationLease(name, lockToken, true);
                    leaseAcquired = false;
                    return {
                        ok: false,
                        migrated: false,
                        code: 'MIGRATION_VERIFICATION_FAILED',
                        error: `Migration verification failed (missing=${postCheck.missing.length}, conflicts=${postCheck.conflicts.length}).`
                    };
                }

                const totalBytes = afterDocs.reduce((sum, d) => sum + (typeof d.size === 'number' ? d.size : byteSize(d.content)), 0);
                const stamped = await Project.findOneAndUpdate(
                    { name, migrationLockToken: lockToken, filesMigratedAt: null },
                    {
                        $set: {
                            filesMigratedAt: new Date(),
                            migrationStatus: 'complete',
                            migrationLockToken: null,
                            migrationLockUntil: null,
                            codeFileCount: afterDocs.length,
                            codeStorageUsed: totalBytes
                        }
                    },
                    { new: true }
                ).lean();
                leaseAcquired = false;

                if (!stamped) {
                    return {
                        ok: false,
                        migrated: false,
                        code: 'MIGRATION_LEASE_LOST',
                        error: 'Migration lease was lost before completion could be stamped.'
                    };
                }

                const files = afterDocs.map(toPublicFileDTO).sort((a, b) => a.path.localeCompare(b.path));
                return { ok: true, migrated: true, fileCount: files.length, files };
            } finally {
                clearInterval(renewTimer);
            }
        } catch (err) {
            log('error', `[PROJECT-FILES] Migration failed for "${name}":`, err);
            if (leaseAcquired) {
                await releaseMigrationLease(name, lockToken, true);
            }
            return { ok: false, migrated: false, code: 'MIGRATION_ERROR', error: err.message || 'Migration failed.' };
        } finally {
            inFlightMigrations.delete(name);
        }
    })();

    inFlightMigrations.set(name, migrationPromise);
    return migrationPromise;
}

/**
 * Loads a single active-generation ProjectFile including hidden `yjsState` & `fencingVersion`
 * for authoritative Yjs document hydration (C-04-2).
 */
async function loadProjectFileForYjs(projectName, rawPath) {
    const name = normalizeProjectName(projectName);
    const safePath = normalizeFilePath(rawPath);
    if (!name || !safePath) {
        return { ok: false, code: 'INVALID_PATH', error: 'Invalid project name or file path.' };
    }
    const activeGen = await getActiveGeneration(name);
    const doc = await ProjectFile.findOne({ projectName: name, generation: activeGen, path: safePath })
        .select('+yjsState +fencingVersion')
        .lean();
    if (!doc) {
        return { ok: false, code: 'FILE_NOT_FOUND', error: `File "${safePath}" not found.` };
    }
    return {
        ok: true,
        file: {
            _id: String(doc._id),
            projectName: doc.projectName,
            generation: typeof doc.generation === 'number' ? doc.generation : activeGen,
            path: doc.path,
            language: doc.language,
            content: typeof doc.content === 'string' ? doc.content : '',
            yjsState: doc.yjsState || null,
            size: typeof doc.size === 'number' ? doc.size : byteSize(doc.content),
            fencingVersion: typeof doc.fencingVersion === 'number' ? doc.fencingVersion : 0
        }
    };
}

/**
 * Atomically persists a Yjs snapshot (`yjsState`) alongside derived plain-text `content`
 * and UTF-8 `size` on the exact immutable ProjectFile document (C-04-2).
 * Respects active generation, file-op lease fencing, and project storage quotas.
 */
async function persistYjsSnapshot({ projectName, fileId, generation, yjsStateBuffer, content }) {
    const name = normalizeProjectName(projectName);
    if (!name || !fileId) {
        return { ok: false, code: 'INVALID_INPUT', error: 'projectName and fileId are required.' };
    }
    if (!Buffer.isBuffer(yjsStateBuffer) && !(yjsStateBuffer instanceof Uint8Array)) {
        return { ok: false, code: 'INVALID_YJS_STATE', error: 'yjsState must be a Buffer or Uint8Array.' };
    }
    if (typeof content !== 'string') {
        return { ok: false, code: 'INVALID_CONTENT', error: 'Derived content must be a string.' };
    }
    const newSize = byteSize(content);
    if (newSize > MAX_FILE_SIZE_BYTES) {
        return { ok: false, code: 'FILE_TOO_LARGE', error: `Document exceeds ${MAX_FILE_SIZE_BYTES} UTF-8 bytes.` };
    }
    const stateBuf = Buffer.isBuffer(yjsStateBuffer) ? yjsStateBuffer : Buffer.from(yjsStateBuffer);

    const opToken = newToken();
    const opLock = await acquireFileOpLock(name, opToken);
    if (!opLock) {
        return { ok: false, code: 'LOCK_BUSY', error: 'File operation or replacement in progress.' };
    }
    const fencingVersion = typeof opLock.fileOpFencingVersion === 'number' ? opLock.fileOpFencingVersion : 0;
    const heartbeat = startFileOpHeartbeat(name, opToken, fencingVersion);

    try {
        const activeGen = typeof opLock.activeFileGeneration === 'number' ? opLock.activeFileGeneration : 0;
        if (generation !== activeGen) {
            return { ok: false, code: 'STALE_GENERATION', error: 'Document belongs to an obsolete generation.' };
        }

        const existing = await ProjectFile.findOne({ _id: fileId, projectName: name, generation: activeGen })
            .select('size')
            .lean();
        if (!existing) {
            return { ok: false, code: 'FILE_DELETED', error: 'File no longer exists in active generation.' };
        }

        const oldSize = typeof existing.size === 'number' ? existing.size : 0;
        const delta = newSize - oldSize;

        if (delta > 0) {
            const reserved = await Project.findOneAndUpdate(
                {
                    name,
                    fileOpLockToken: opToken,
                    fileOpFencingVersion: fencingVersion,
                    codeStorageUsed: { $lte: MAX_PROJECT_CODE_STORAGE_BYTES - delta }
                },
                { $inc: { codeStorageUsed: delta } },
                { new: true }
            ).lean();
            if (!reserved) {
                if (heartbeat.isLost() || !(await hasActiveFileOpFence(name, opToken, fencingVersion))) {
                    return { ok: false, code: 'LOCK_LOST', error: 'Lease expired before quota reservation.' };
                }
                return { ok: false, code: 'STORAGE_QUOTA_EXCEEDED', error: `Project quota (${MAX_PROJECT_CODE_STORAGE_BYTES} bytes) exceeded.` };
            }
        }

        if (heartbeat.isLost() || !(await hasActiveFileOpFence(name, opToken, fencingVersion))) {
            if (delta > 0) {
                await Project.updateOne(
                    { name, fileOpLockToken: opToken, fileOpFencingVersion: fencingVersion },
                    { $inc: { codeStorageUsed: -delta } }
                ).catch(() => {});
            }
            return { ok: false, code: 'LOCK_LOST', error: 'Lease expired before snapshot write.' };
        }

        let updated;
        try {
            updated = await ProjectFile.findOneAndUpdate(
                {
                    _id: fileId,
                    projectName: name,
                    generation: activeGen,
                    size: oldSize,
                    $or: [
                        { fencingVersion: { $lte: fencingVersion } },
                        { fencingVersion: { $exists: false } },
                        { fencingVersion: null }
                    ]
                },
                {
                    $set: {
                        yjsState: stateBuf,
                        content,
                        size: newSize,
                        fencingVersion
                    }
                },
                { new: true, projection: '_id path size updatedAt' }
            ).lean();
        } catch (err) {
            if (delta > 0) {
                await Project.updateOne(
                    { name, fileOpLockToken: opToken, fileOpFencingVersion: fencingVersion },
                    { $inc: { codeStorageUsed: -delta } }
                ).catch(() => {});
            }
            throw err;
        }

        if (!updated) {
            if (delta > 0) {
                await Project.updateOne(
                    { name, fileOpLockToken: opToken, fileOpFencingVersion: fencingVersion },
                    { $inc: { codeStorageUsed: -delta } }
                ).catch(() => {});
            }
            const exists = await ProjectFile.exists({ _id: fileId, projectName: name, generation: activeGen });
            return exists
                ? { ok: false, code: 'CONFLICT', error: 'File changed concurrently; retry snapshot.' }
                : { ok: false, code: 'FILE_DELETED', error: 'File was deleted before snapshot write.' };
        }

        if (delta < 0) {
            await Project.updateOne(
                { name, fileOpLockToken: opToken, fileOpFencingVersion: fencingVersion },
                { $inc: { codeStorageUsed: delta } }
            ).catch(() => {});
        }

        return {
            ok: true,
            fileId: String(updated._id),
            path: updated.path,
            size: updated.size,
            savedAt: updated.updatedAt || new Date()
        };
    } finally {
        heartbeat.stop();
        await releaseFileOpLock(name, opToken);
    }
}

module.exports = {
    getProjectFiles,
    getProjectFile,
    createProjectFile,
    updateProjectFile,
    renameProjectFile,
    deleteProjectFile,
    loadProjectFileForYjs,
    persistYjsSnapshot,
    migrateLegacyProject,
    parseAndValidateLegacyCode,
    verifyCandidatesMatchPersisted,
    replaceProjectFilesValidated,
    serializeFilesForLegacyClient,
    syncLegacyMirror,
    reconcileProjectCodeStats,
    syncProjectCodeStats,
    acquireFileOpLock,
    releaseFileOpLock,
    recoverAbandonedReplacement,
    toPublicFileDTO,
    sha256Hex,
    byteSize,
    MIGRATION_LEASE_MS,
    MIGRATION_RENEW_INTERVAL_MS,
    FILE_OP_LEASE_MS,
    REPLACEMENT_LEASE_MS
};
