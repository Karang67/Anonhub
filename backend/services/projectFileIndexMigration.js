/**
 * @file services/projectFileIndexMigration.js
 * @description Controlled, idempotent MongoDB index migration for ProjectFile (C-03B-2).
 *
 * Migrates legacy unique index `{ projectName: 1, path: 1 }` to generation-aware
 * unique index `{ projectName: 1, generation: 1, path: 1 }` so generation staging
 * never collides with `E11000` on existing deployments.
 *
 * Safe on repeated startups and concurrent instances:
 * - Inspects actual indexes first (never assumes index names)
 * - Checks for duplicate `(projectName, generation, path)` records before creating new unique index
 * - Creates/verifies the new index BEFORE dropping the legacy index
 * - Re-reads indexes to confirm final state
 */

const ProjectFile = require('../models/ProjectFile');
const { log } = require('../utils/logger');

function isExactKeySpec(keyObj, expectedKeys) {
    if (!keyObj || typeof keyObj !== 'object') return false;
    const entries = Object.entries(keyObj);
    if (entries.length !== expectedKeys.length) return false;
    return expectedKeys.every(([k, v], i) => entries[i][0] === k && entries[i][1] === v);
}

function classifyIndexes(indexes) {
    const legacyUnique = [];
    let hasGenerationUnique = false;

    for (const idx of indexes || []) {
        const isUnique = Boolean(idx.unique);
        if (isUnique && isExactKeySpec(idx.key, [['projectName', 1], ['path', 1]])) {
            legacyUnique.push(idx);
        }
        if (isUnique && isExactKeySpec(idx.key, [['projectName', 1], ['generation', 1], ['path', 1]])) {
            hasGenerationUnique = true;
        }
    }
    return { legacyUnique, hasGenerationUnique };
}

/**
 * Ensures ProjectFile has the unique `{ projectName: 1, generation: 1, path: 1 }` index
 * and removes any legacy unique `{ projectName: 1, path: 1 }` index safely.
 */
async function ensureProjectFileIndexes({ collection } = {}) {
    const col = collection || ProjectFile.collection;
    if (!col || typeof col.indexes !== 'function') {
        return { ok: false, code: 'COLLECTION_UNAVAILABLE', error: 'ProjectFile collection unavailable.' };
    }

    try {
        const initialIndexes = await col.indexes().catch((err) => {
            // NamespaceNotFound (code 26) means fresh empty collection — create index directly
            if (err && err.code === 26) return [];
            throw err;
        });

        const initial = classifyIndexes(initialIndexes);
        if (initial.hasGenerationUnique && initial.legacyUnique.length === 0) {
            return { ok: true, status: 'already_migrated', dropped: [] };
        }

        // Validate no existing duplicate (projectName, generation, path) records
        if (!initial.hasGenerationUnique && typeof col.aggregate === 'function') {
            const dupCursor = col.aggregate([
                {
                    $group: {
                        _id: {
                            projectName: '$projectName',
                            generation: { $ifNull: ['$generation', 0] },
                            path: '$path'
                        },
                        count: { $sum: 1 }
                    }
                },
                { $match: { count: { $gt: 1 } } },
                { $limit: 5 }
            ]);
            const duplicates = typeof dupCursor.toArray === 'function' ? await dupCursor.toArray() : await dupCursor;
            if (Array.isArray(duplicates) && duplicates.length > 0) {
                log('error', `[INDEX-MIGRATION] Aborting ProjectFile index migration: found ${duplicates.length} duplicate key group(s).`);
                return {
                    ok: false,
                    code: 'DUPLICATE_RECORDS_DETECTED',
                    error: 'Duplicate (projectName, generation, path) records exist; resolve before migrating.',
                    duplicates: duplicates.map(d => d._id)
                };
            }
        }

        // Create/ensure the generation-aware unique index FIRST (coexists safely while legacy index exists)
        if (!initial.hasGenerationUnique) {
            try {
                await col.createIndex(
                    { projectName: 1, generation: 1, path: 1 },
                    { unique: true, name: 'projectName_1_generation_1_path_1' }
                );
            } catch (err) {
                // Ignore benign concurrent creation races (IndexOptionsConflict/already exists with same spec)
                if (!(err && (err.code === 85 || err.code === 86 || err.code === 68))) {
                    throw err;
                }
            }
        }

        // Verify the new index exists before dropping the legacy index
        const afterCreate = classifyIndexes(await col.indexes());
        if (!afterCreate.hasGenerationUnique) {
            return {
                ok: false,
                code: 'NEW_INDEX_MISSING',
                error: 'Could not verify generation-aware unique index; legacy index was NOT dropped.'
            };
        }

        // Drop legacy unique `{ projectName: 1, path: 1 }` index(es)
        const dropped = [];
        for (const legacyIdx of afterCreate.legacyUnique) {
            try {
                await col.dropIndex(legacyIdx.name);
                dropped.push(legacyIdx.name);
            } catch (err) {
                // Ignore IndexNotFound (code 27) if another instance dropped it concurrently
                if (!(err && err.code === 27)) {
                    throw err;
                }
            }
        }

        // Final verification re-read
        const finalState = classifyIndexes(await col.indexes());
        if (!finalState.hasGenerationUnique || finalState.legacyUnique.length > 0) {
            return {
                ok: false,
                code: 'VERIFICATION_FAILED',
                error: 'Final ProjectFile index state did not match expected generation-aware schema.'
            };
        }

        log('info', `[INDEX-MIGRATION] ProjectFile indexes verified (generation-aware unique index active${dropped.length ? `, dropped legacy: ${dropped.join(', ')}` : ''}).`);
        return { ok: true, status: dropped.length ? 'migrated' : 'verified', dropped };
    } catch (err) {
        log('error', `[INDEX-MIGRATION] ProjectFile index migration error: ${err.message}`);
        return { ok: false, code: 'INDEX_MIGRATION_ERROR', error: err.message };
    }
}

module.exports = { ensureProjectFileIndexes, classifyIndexes };
