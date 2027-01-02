/**
 * @file sockets/coding/yjsDocumentManager.js
 * @description Manages authoritative per-file Yjs Y.Doc instances for AnonHub Coding Board (C-04-2).
 *
 * Immutable Document Identity:
 *   `${projectName}:${generation}:${fileId}` (where `fileId` is `ProjectFile._id`).
 * Path is tracked as mutable metadata so renames preserve identity and deletions
 * invalidate the document permanently (recreating the same path gets a new `_id`).
 *
 * Key Guarantees:
 * - Pre-acceptance validation on an isolated candidate Y.Doc before mutating authoritative state
 * - Strict UTF-8 byte limit (MAX_FILE_SIZE_BYTES = 50,000) and binary update size cap (64 KB)
 * - Debounced persistence (1,500ms idle / 10,000ms max) with bounded exponential backoff
 * - No overlapping flushes; concurrent updates arriving during flush remain dirty
 * - Safe idle eviction (never evicts subscribed, dirty, or flushing docs)
 * - Bounded graceful shutdown flush
 */

const Y = require('yjs');
const ProjectFile = require('../../models/ProjectFile');
const { loadProjectFileForYjs, persistYjsSnapshot } = require('../../services/projectFileService');
const { log } = require('../../utils/logger');

const { MAX_FILE_SIZE_BYTES } = ProjectFile;

const MAX_YJS_UPDATE_BYTES = 64 * 1024;
const PERSIST_DEBOUNCE_MS = 1_500;
const PERSIST_MAX_WAIT_MS = 10_000;
const IDLE_EVICTION_MS = 10 * 60 * 1000;
const MAX_ACTIVE_DOCS = 500;
const MAX_PERSIST_RETRIES = 5;
const BASE_RETRY_DELAY_MS = 2_000;
const MAX_AWARENESS_STATES = 64;
const AWARENESS_TTL_MS = 60_000;

function makeDocKey(projectName, generation, fileId) {
    return `${projectName}:${generation}:${fileId}`;
}

function makePathKey(projectName, path) {
    return `${projectName}::${path}`;
}

function toUint8Array(payload) {
    if (payload instanceof Uint8Array && !Buffer.isBuffer(payload)) return payload;
    if (Buffer.isBuffer(payload)) {
        return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
    }
    if (payload instanceof ArrayBuffer) return new Uint8Array(payload);
    if (ArrayBuffer.isView(payload)) {
        return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
    }
    return null;
}

class YjsDocumentManager {
    constructor({
        loadFile = loadProjectFileForYjs,
        saveSnapshot = persistYjsSnapshot,
        onPersisted = () => {},
        onError = () => {},
        debounceMs = PERSIST_DEBOUNCE_MS,
        maxWaitMs = PERSIST_MAX_WAIT_MS,
        idleEvictionMs = IDLE_EVICTION_MS
    } = {}) {
        this._loadFile = loadFile;
        this._saveSnapshot = saveSnapshot;
        this._onPersisted = onPersisted;
        this._onError = onError;
        this._debounceMs = debounceMs;
        this._maxWaitMs = maxWaitMs;
        this._idleEvictionMs = idleEvictionMs;

        this.docs = new Map();        // docKey -> entry
        this.loading = new Map();     // pathKey -> Promise<entry|error>
        this.pathToKey = new Map();   // pathKey -> docKey
        this.shuttingDown = false;
    }

    setCallbacks({ onPersisted, onError } = {}) {
        if (typeof onPersisted === 'function') this._onPersisted = onPersisted;
        if (typeof onError === 'function') this._onError = onError;
    }

    getDocByPath(projectName, filePath) {
        const docKey = this.pathToKey.get(makePathKey(projectName, filePath));
        if (!docKey) return null;
        const entry = this.docs.get(docKey);
        return entry && entry.status === 'active' ? entry : null;
    }

    /**
     * Loads/hydrates (or reuses) the single authoritative Y.Doc for `(projectName, filePath)`.
     * Concurrent calls for the same file share the same loading promise.
     */
    async getOrLoadDoc(projectName, filePath) {
        if (this.shuttingDown) {
            return { ok: false, code: 'SHUTTING_DOWN', error: 'Server is shutting down.' };
        }
        const safePath = ProjectFile.normalizeFilePath(filePath);
        if (!safePath) {
            return { ok: false, code: 'INVALID_PATH', error: 'Invalid or unsafe file path.' };
        }

        const pKey = makePathKey(projectName, safePath);
        const existingKey = this.pathToKey.get(pKey);
        if (existingKey && this.docs.has(existingKey)) {
            const existing = this.docs.get(existingKey);
            if (existing.status === 'active') {
                return { ok: true, entry: existing };
            }
        }

        if (this.loading.has(pKey)) {
            return this.loading.get(pKey);
        }

        const loadPromise = (async () => {
            try {
                const loaded = await this._loadFile(projectName, safePath);
                if (!loaded || !loaded.ok) {
                    return { ok: false, code: loaded?.code || 'FILE_NOT_FOUND', error: loaded?.error || 'File not found.' };
                }

                const { file } = loaded;
                const docKey = makeDocKey(file.projectName, file.generation, file._id);

                // Reuse existing active entry if rename/race already registered it under this immutable ID
                if (this.docs.has(docKey)) {
                    const existing = this.docs.get(docKey);
                    if (existing.status === 'active') {
                        this.pathToKey.set(pKey, docKey);
                        return { ok: true, entry: existing };
                    }
                }

                // Soft-cap cleanup: evict oldest clean idle docs if above MAX_ACTIVE_DOCS
                if (this.docs.size >= MAX_ACTIVE_DOCS) {
                    this.evictIdleDocs();
                }

                const doc = new Y.Doc();
                const yText = doc.getText('content');
                let needsInitialPersist = false;

                if (file.yjsState && file.yjsState.length > 0) {
                    const bin = toUint8Array(file.yjsState);
                    if (bin && bin.byteLength > 0) {
                        Y.applyUpdate(doc, bin, 'hydrate');
                    }
                } else {
                    if (file.content && file.content.length > 0) {
                        yText.insert(0, file.content);
                    }
                    needsInitialPersist = true;
                }

                const entry = {
                    docKey,
                    projectName: file.projectName,
                    generation: file.generation,
                    fileId: file._id,
                    path: file.path,
                    doc,
                    yText,
                    subscribers: new Set(),
                    revision: needsInitialPersist ? 1 : 0,
                    lastPersistedRevision: 0,
                    dirty: needsInitialPersist,
                    firstDirtyAt: needsInitialPersist ? Date.now() : null,
                    flushTimer: null,
                    maxWaitTimer: null,
                    idleTimer: null,
                    flushing: null,
                    retryCount: 0,
                    retryTimer: null,
                    awareness: new Map(), // socketId -> sanitized ephemeral presence state (C-04-4)
                    status: 'active' // 'active' | 'invalidated' | 'destroyed'
                };

                this.docs.set(docKey, entry);
                this.pathToKey.set(pKey, docKey);

                if (needsInitialPersist) {
                    this._scheduleFlush(entry);
                }

                return { ok: true, entry };
            } catch (err) {
                log('error', `[YJS] Failed to hydrate "${projectName}:${safePath}":`, err);
                return { ok: false, code: 'HYDRATION_FAILED', error: err.message || 'Failed to load document.' };
            } finally {
                this.loading.delete(pKey);
            }
        })();

        this.loading.set(pKey, loadPromise);
        return loadPromise;
    }

    addSubscriber(entry, socketId) {
        if (!entry || entry.status !== 'active') return;
        entry.subscribers.add(socketId);
        if (entry.idleTimer) {
            clearTimeout(entry.idleTimer);
            entry.idleTimer = null;
        }
    }

    removeSubscriber(entry, socketId) {
        if (!entry) return;
        entry.subscribers.delete(socketId);
        if (entry.subscribers.size === 0 && entry.status === 'active') {
            this._scheduleIdleEviction(entry);
        }
    }

    removeSocketFromAllDocs(socketId) {
        const affected = [];
        for (const entry of this.docs.values()) {
            const hadSub = entry.subscribers.has(socketId);
            const hadAware = entry.awareness && entry.awareness.delete(socketId);
            if (hadSub) {
                this.removeSubscriber(entry, socketId);
            }
            if (hadAware && entry.status === 'active') {
                affected.push({
                    docKey: entry.docKey,
                    projectName: entry.projectName,
                    path: entry.path,
                    fileId: entry.fileId,
                    generation: entry.generation,
                    socketId
                });
            }
        }
        return affected;
    }

    /**
     * Stores/updates an ephemeral Awareness entry for a socket on an active document (C-04-4).
     * Never modifies Y.Text, never increments `revision`, never sets `dirty = true`.
     */
    setAwarenessState(entry, socketId, state) {
        if (!entry || entry.status !== 'active' || !socketId) {
            return { ok: false, code: 'DOCUMENT_INVALIDATED' };
        }
        this.pruneStaleAwareness(entry);
        if (!entry.awareness.has(socketId) && entry.awareness.size >= MAX_AWARENESS_STATES) {
            return { ok: false, code: 'AWARENESS_LIMIT_REACHED' };
        }
        const sanitized = {
            socketId,
            clientId: typeof state.clientId === 'number' && Number.isFinite(state.clientId) ? state.clientId : null,
            username: state.username,
            color: state.color,
            selection: state.selection || null,
            typing: Boolean(state.typing),
            updatedAt: Date.now()
        };
        entry.awareness.set(socketId, sanitized);
        return { ok: true, state: sanitized };
    }

    removeAwarenessState(entry, socketId) {
        if (!entry || !entry.awareness) return false;
        return entry.awareness.delete(socketId);
    }

    pruneStaleAwareness(entry, ttlMs = AWARENESS_TTL_MS) {
        if (!entry || !entry.awareness) return 0;
        const cutoff = Date.now() - ttlMs;
        let removed = 0;
        for (const [sid, st] of entry.awareness.entries()) {
            if (!entry.subscribers.has(sid) || st.updatedAt < cutoff) {
                entry.awareness.delete(sid);
                removed++;
            }
        }
        return removed;
    }

    getPresenceList(entry) {
        if (!entry || !entry.awareness || entry.status !== 'active') return [];
        this.pruneStaleAwareness(entry);
        return [...entry.awareness.values()];
    }

    getStateVector(entry) {
        return Y.encodeStateVector(entry.doc);
    }

    encodeMissingUpdate(entry, remoteStateVector) {
        if (!remoteStateVector) {
            return Y.encodeStateAsUpdate(entry.doc);
        }
        const sv = toUint8Array(remoteStateVector);
        if (!sv) return null;
        return Y.encodeStateAsUpdate(entry.doc, sv);
    }

    /**
     * Validates an incoming binary Yjs update against an ISOLATED candidate Y.Doc
     * before mutating the authoritative document. Enforces MAX_YJS_UPDATE_BYTES and
     * MAX_FILE_SIZE_BYTES (UTF-8).
     */
    applyValidatedUpdate(entry, rawUpdate, origin = 'remote') {
        if (this.shuttingDown) {
            return { ok: false, code: 'SHUTTING_DOWN', error: 'Server is shutting down.' };
        }
        if (!entry || entry.status !== 'active') {
            return { ok: false, code: 'DOCUMENT_INVALIDATED', error: 'Document is no longer active.' };
        }

        const update = toUint8Array(rawUpdate);
        if (!update || update.byteLength === 0) {
            return { ok: false, code: 'INVALID_UPDATE', error: 'Yjs update must be a non-empty binary payload.' };
        }
        if (update.byteLength > MAX_YJS_UPDATE_BYTES) {
            return { ok: false, code: 'UPDATE_TOO_LARGE', error: `Yjs update exceeds ${MAX_YJS_UPDATE_BYTES} bytes.` };
        }

        // Validate against an isolated candidate Y.Doc (never mutates authoritative doc on failure)
        const candidate = new Y.Doc();
        try {
            const currentSnapshot = Y.encodeStateAsUpdate(entry.doc);
            Y.applyUpdate(candidate, currentSnapshot, 'candidate-init');
            Y.applyUpdate(candidate, update, 'candidate-check');
            const candidateText = candidate.getText('content').toString();
            const candidateBytes = Buffer.byteLength(candidateText, 'utf8');
            if (candidateBytes > MAX_FILE_SIZE_BYTES) {
                return {
                    ok: false,
                    code: 'FILE_TOO_LARGE',
                    error: `Document would exceed maximum size of ${MAX_FILE_SIZE_BYTES} UTF-8 bytes.`
                };
            }
        } catch (err) {
            return {
                ok: false,
                code: 'MALFORMED_UPDATE',
                error: 'Malformed or unsupported Yjs binary update.'
            };
        } finally {
            candidate.destroy();
        }

        // Update passed validation: apply to authoritative Y.Doc
        Y.applyUpdate(entry.doc, update, origin);
        entry.revision += 1;
        entry.dirty = true;
        if (!entry.firstDirtyAt) entry.firstDirtyAt = Date.now();
        this._scheduleFlush(entry);

        return { ok: true, revision: entry.revision, update };
    }

    _scheduleFlush(entry) {
        if (this.shuttingDown || entry.status !== 'active') return;
        if (entry.flushTimer) clearTimeout(entry.flushTimer);

        entry.flushTimer = setTimeout(() => {
            entry.flushTimer = null;
            this.flushDoc(entry).catch(() => {});
        }, this._debounceMs);
        if (typeof entry.flushTimer.unref === 'function') entry.flushTimer.unref();

        if (!entry.maxWaitTimer) {
            entry.maxWaitTimer = setTimeout(() => {
                entry.maxWaitTimer = null;
                this.flushDoc(entry).catch(() => {});
            }, this._maxWaitMs);
            if (typeof entry.maxWaitTimer.unref === 'function') entry.maxWaitTimer.unref();
        }
    }

    /**
     * Flushes a single document snapshot to MongoDB without overlapping flushes.
     * If new edits arrive during flush, `dirty` stays `true` and another flush is scheduled.
     */
    async flushDoc(entry) {
        if (!entry || entry.status !== 'active') return { ok: false, skipped: true };
        if (entry.flushing) return entry.flushing;
        if (!entry.dirty) return { ok: true, skipped: true, revision: entry.lastPersistedRevision };

        if (entry.flushTimer) { clearTimeout(entry.flushTimer); entry.flushTimer = null; }
        if (entry.maxWaitTimer) { clearTimeout(entry.maxWaitTimer); entry.maxWaitTimer = null; }
        if (entry.retryTimer) { clearTimeout(entry.retryTimer); entry.retryTimer = null; }

        const snapshotRevision = entry.revision;
        const yjsStateBuffer = Buffer.from(Y.encodeStateAsUpdate(entry.doc));
        const content = entry.yText.toString();

        entry.flushing = (async () => {
            try {
                const res = await this._saveSnapshot({
                    projectName: entry.projectName,
                    fileId: entry.fileId,
                    generation: entry.generation,
                    yjsStateBuffer,
                    content
                });

                if (!res || !res.ok) {
                    // Terminal invalidation (deleted or superseded generation)
                    if (res && (res.code === 'FILE_DELETED' || res.code === 'STALE_GENERATION')) {
                        this._invalidateEntry(entry);
                        return res;
                    }
                    this._scheduleRetry(entry);
                    this._onError({
                        projectName: entry.projectName,
                        path: entry.path,
                        fileId: entry.fileId,
                        code: res?.code || 'PERSIST_FAILED',
                        message: res?.error || 'Failed to persist collaborative document.'
                    });
                    return res || { ok: false, code: 'PERSIST_FAILED' };
                }

                // Skip notifications/rescheduling if document was invalidated or destroyed mid-flush (YJS-04)
                if (entry.status !== 'active') {
                    return { ok: true, invalidated: true, revision: snapshotRevision, size: res.size, savedAt: res.savedAt };
                }

                entry.lastPersistedRevision = Math.max(entry.lastPersistedRevision, snapshotRevision);
                entry.retryCount = 0;

                if (entry.revision === snapshotRevision) {
                    entry.dirty = false;
                    entry.firstDirtyAt = null;
                } else {
                    // Newer edits arrived while flushing: stay dirty & schedule follow-up flush
                    entry.dirty = true;
                    if (!this.shuttingDown) this._scheduleFlush(entry);
                }

                this._onPersisted({
                    projectName: entry.projectName,
                    generation: entry.generation,
                    fileId: entry.fileId,
                    path: entry.path,
                    revision: snapshotRevision,
                    size: res.size,
                    savedAt: res.savedAt
                });

                return { ok: true, revision: snapshotRevision, size: res.size, savedAt: res.savedAt };
            } catch (err) {
                log('error', `[YJS] Flush exception for "${entry.docKey}":`, err.message || err);
                this._scheduleRetry(entry);
                return { ok: false, code: 'PERSIST_ERROR', error: err.message };
            } finally {
                entry.flushing = null;
                if (entry.subscribers.size === 0 && !entry.dirty && entry.status === 'active') {
                    this._scheduleIdleEviction(entry);
                }
            }
        })();

        return entry.flushing;
    }

    _scheduleRetry(entry) {
        if (this.shuttingDown || entry.status !== 'active') return;
        if (entry.retryCount >= MAX_PERSIST_RETRIES) {
            log('error', `[YJS] Max persistence retries reached for "${entry.docKey}" — awaiting next edit or shutdown.`);
            return;
        }
        entry.retryCount += 1;
        const delay = Math.min(BASE_RETRY_DELAY_MS * Math.pow(2, entry.retryCount - 1), 30_000);
        if (entry.retryTimer) clearTimeout(entry.retryTimer);
        entry.retryTimer = setTimeout(() => {
            entry.retryTimer = null;
            this.flushDoc(entry).catch(() => {});
        }, delay);
        if (typeof entry.retryTimer.unref === 'function') entry.retryTimer.unref();
    }

    _scheduleIdleEviction(entry) {
        if (this.shuttingDown || entry.idleTimer || entry.status !== 'active') return;
        entry.idleTimer = setTimeout(() => {
            entry.idleTimer = null;
            if (entry.subscribers.size === 0 && !entry.dirty && !entry.flushing) {
                this._destroyEntry(entry);
            }
        }, this._idleEvictionMs);
        if (typeof entry.idleTimer.unref === 'function') entry.idleTimer.unref();
    }

    evictIdleDocs() {
        let evicted = 0;
        for (const entry of [...this.docs.values()]) {
            if (entry.subscribers.size === 0 && !entry.dirty && !entry.flushing) {
                this._destroyEntry(entry);
                evicted++;
            }
        }
        return evicted;
    }

    _clearTimers(entry) {
        if (entry.flushTimer) { clearTimeout(entry.flushTimer); entry.flushTimer = null; }
        if (entry.maxWaitTimer) { clearTimeout(entry.maxWaitTimer); entry.maxWaitTimer = null; }
        if (entry.retryTimer) { clearTimeout(entry.retryTimer); entry.retryTimer = null; }
        if (entry.idleTimer) { clearTimeout(entry.idleTimer); entry.idleTimer = null; }
    }

    _invalidateEntry(entry) {
        entry.status = 'invalidated';
        entry.dirty = false;
        if (entry.awareness) entry.awareness.clear();
        this._clearTimers(entry);
        const pKey = makePathKey(entry.projectName, entry.path);
        if (this.pathToKey.get(pKey) === entry.docKey) {
            this.pathToKey.delete(pKey);
        }
        this.docs.delete(entry.docKey);
        entry.doc.destroy();
    }

    _destroyEntry(entry) {
        entry.status = 'destroyed';
        if (entry.awareness) entry.awareness.clear();
        this._clearTimers(entry);
        const pKey = makePathKey(entry.projectName, entry.path);
        if (this.pathToKey.get(pKey) === entry.docKey) {
            this.pathToKey.delete(pKey);
        }
        this.docs.delete(entry.docKey);
        entry.doc.destroy();
    }

    /**
     * Preserves immutable Y.Doc identity across file rename.
     */
    handleFileRenamed(projectName, oldPath, newPath) {
        const oldKey = makePathKey(projectName, oldPath);
        const docKey = this.pathToKey.get(oldKey);
        if (!docKey) return null;
        const entry = this.docs.get(docKey);
        if (!entry || entry.status !== 'active') return null;

        this.pathToKey.delete(oldKey);
        entry.path = newPath;
        this.pathToKey.set(makePathKey(projectName, newPath), docKey);
        return entry;
    }

    /**
     * Invalidates a deleted file's document so no further updates or flushes can occur.
     */
    handleFileDeleted(projectName, filePath) {
        const pKey = makePathKey(projectName, filePath);
        const docKey = this.pathToKey.get(pKey);
        if (!docKey) return false;
        const entry = this.docs.get(docKey);
        if (entry) {
            this._invalidateEntry(entry);
            return true;
        }
        this.pathToKey.delete(pKey);
        return false;
    }

    /**
     * Invalidates all cached documents for a project (e.g. after version restore / generation flip).
     */
    invalidateProject(projectName) {
        let count = 0;
        for (const entry of [...this.docs.values()]) {
            if (entry.projectName === projectName) {
                this._invalidateEntry(entry);
                count++;
            }
        }
        return count;
    }

    beginShutdown() {
        this.shuttingDown = true;
        for (const entry of this.docs.values()) {
            this._clearTimers(entry);
        }
    }

    /**
     * Flushes all dirty and in-flight documents with a bounded timeout.
     */
    async flushAllDirty(timeoutMs = 5_000) {
        const entries = [...this.docs.values()].filter(e => e.status === 'active' && (e.dirty || e.flushing));
        if (entries.length === 0) return { flushed: 0, failed: 0, timedOut: false };

        let timedOut = false;
        const tasks = entries.map(e => (e.flushing ? e.flushing : this.flushDoc(e)));
        const timeoutPromise = new Promise((resolve) => {
            const t = setTimeout(() => {
                timedOut = true;
                resolve('TIMEOUT');
            }, timeoutMs);
            if (typeof t.unref === 'function') t.unref();
        });

        await Promise.race([Promise.allSettled(tasks), timeoutPromise]);

        let flushed = 0;
        let failed = 0;
        for (const e of entries) {
            if (!e.dirty && !e.flushing) flushed++;
            else failed++;
        }
        return { flushed, failed, timedOut };
    }
}

const codingYjsManager = new YjsDocumentManager();

module.exports = {
    YjsDocumentManager,
    codingYjsManager,
    MAX_YJS_UPDATE_BYTES,
    PERSIST_DEBOUNCE_MS,
    PERSIST_MAX_WAIT_MS,
    IDLE_EVICTION_MS,
    MAX_ACTIVE_DOCS,
    MAX_AWARENESS_STATES,
    AWARENESS_TTL_MS
};
