/**
 * @file sockets/whiteboardActivity.js
 * @description Server-side Activity History recorder, bounded batch persistence buffer,
 * and compound-cursor pagination query handler for AnonHub Whiteboard (Phase 5E).
 *
 * Security & Delivery Guarantees:
 * - Zero client-to-server activity creation events (100% server-authoritative).
 * - Derives actorName & actorColor exclusively from server-side activeUsers context.
 * - Never persists socket.id, IP addresses, authorToken, creatorToken, or raw snapshots.
 * - Broadcasts `whiteboard-activity-added` ONLY AFTER MongoDB confirms persistence.
 * - Uses bounded buffers, insertMany({ ordered: false }), duplicate-key tolerance,
 *   and bounded retries (max 2) so MongoDB hiccups never block whiteboard editing.
 */

const crypto = require('crypto');
const WhiteboardActivity = require('../models/WhiteboardActivity');
const { MAX_NAME_LEN } = require('../config/db');
const { log } = require('../utils/logger');

const FLUSH_INTERVAL_MS = 1200;
const MAX_BATCH_SIZE = 50;
const MAX_BUFFER_SIZE = 200;
const MAX_RETRIES = 2;
const MODIFY_COALESCE_MS = 2500;
const MAX_COALESCE_KEYS = 500;

const CATEGORY_ACTIONS = {
    room: ['user_joined', 'user_left'],
    objects: [
        'object_created', 'object_modified', 'object_deleted',
        'object_reordered', 'objects_grouped', 'objects_ungrouped',
        'object_locked', 'object_unlocked', 'batch_operation'
    ],
    frames: ['frame_created', 'frame_updated', 'frame_deleted'],
    comments: ['comment_added', 'comment_replied', 'comment_deleted', 'reaction_toggled'],
    versions: ['version_checkpoint', 'version_restored', 'board_cleared', 'board_updated']
};

const activityBuffers = new Map();     // roomName -> Array<{ doc, retries }>
const flushTimers = new Map();         // roomName -> timeout handle
const flushingRooms = new Set();       // roomName currently executing insertMany
const modifyCoalesce = new Map();      // `${room}|${actor}|${targetId}` -> { doc, ts }
let isShuttingDown = false;

function beginActivityShutdown() {
    isShuttingDown = true;
    for (const timer of flushTimers.values()) {
        clearTimeout(timer);
    }
    flushTimers.clear();
}

function resetActivityShutdownState() {
    isShuttingDown = false;
}

function makeActivityId() {
    return `wba_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function escapeRegex(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizeMetadata(meta) {
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return {};
    const safe = {};
    const ALLOWED_KEYS = ['count', 'label', 'revision', 'order', 'reaction', 'objectType'];
    for (const k of ALLOWED_KEYS) {
        const v = meta[k];
        if (typeof v === 'number' && Number.isFinite(v)) safe[k] = v;
        else if (typeof v === 'string') safe[k] = v.slice(0, 80);
    }
    return safe;
}

function toPublicActivity(doc) {
    return {
        activityId: doc.activityId,
        actorName: doc.actorName,
        actorColor: doc.actorColor,
        actionType: doc.actionType,
        targetId: doc.targetId || null,
        targetType: doc.targetType || 'object',
        description: doc.description,
        metadata: doc.metadata || {},
        createdAt: doc.createdAt
    };
}

function enforceBufferCap(roomName, buf) {
    while (buf.length >= MAX_BUFFER_SIZE) {
        // Prefer evicting oldest low-priority object_modified entry
        const modIdx = buf.findIndex((item) => item.doc.actionType === 'object_modified');
        if (modIdx >= 0) {
            buf.splice(modIdx, 1);
            log('warn', `[WB-ACTIVITY] Buffer full for "${roomName}" — evicted oldest object_modified entry.`);
        } else {
            buf.shift();
            log('warn', `[WB-ACTIVITY] Buffer full for "${roomName}" — evicted oldest activity entry.`);
        }
    }
}

async function flushRoomBuffer(io, roomName) {
    if (flushingRooms.has(roomName)) return;
    const buf = activityBuffers.get(roomName);
    if (!buf || buf.length === 0) return;

    const timer = flushTimers.get(roomName);
    if (timer) {
        clearTimeout(timer);
        flushTimers.delete(roomName);
    }

    const batch = buf.splice(0, MAX_BATCH_SIZE);
    flushingRooms.add(roomName);
    try {
        const docs = batch.map((b) => b.doc);
        let insertedDocs = docs;
        try {
            await WhiteboardActivity.insertMany(docs, { ordered: false });
        } catch (err) {
            if (Array.isArray(err?.writeErrors) && err.writeErrors.length > 0) {
                const dupIndexes = new Set();
                const retryIndexes = new Set();
                for (const we of err.writeErrors) {
                    if (we.code === 11000) dupIndexes.add(we.index);
                    else retryIndexes.add(we.index);
                }
                // Broadcast genuinely succeeded records ONCE, never re-insert them
                insertedDocs = docs.filter((_, idx) => !dupIndexes.has(idx) && !retryIndexes.has(idx));
                const retryable = batch
                    .filter((_, idx) => retryIndexes.has(idx))
                    .map((item) => ({ ...item, retries: item.retries + 1 }))
                    .filter((item) => item.retries <= MAX_RETRIES);
                if (retryable.length > 0) {
                    const currentBuf = activityBuffers.get(roomName) || [];
                    activityBuffers.set(roomName, [...retryable, ...currentBuf].slice(0, MAX_BUFFER_SIZE));
                } else if (retryIndexes.size > 0) {
                    log('error', `[WB-ACTIVITY] Dropped ${retryIndexes.size} activity entries after max retries for "${roomName}":`, err.message);
                }
            } else if (err?.code === 11000) {
                insertedDocs = [];
            } else {
                // Entire batch transient failure — bounded retry
                const retryable = batch
                    .map((item) => ({ ...item, retries: item.retries + 1 }))
                    .filter((item) => item.retries <= MAX_RETRIES);
                if (retryable.length > 0) {
                    const currentBuf = activityBuffers.get(roomName) || [];
                    activityBuffers.set(roomName, [...retryable, ...currentBuf].slice(0, MAX_BUFFER_SIZE));
                } else {
                    log('error', `[WB-ACTIVITY] Dropped ${batch.length} activity entries after max retries for "${roomName}":`, err.message);
                }
                insertedDocs = [];
            }
        }

        // Broadcast ONLY after MongoDB confirmed persistence
        if (io && insertedDocs.length > 0) {
            for (const doc of insertedDocs) {
                io.to(roomName).emit('whiteboard-activity-added', {
                    roomName,
                    activity: toPublicActivity(doc)
                });
            }
        }
    } finally {
        flushingRooms.delete(roomName);
        const remaining = activityBuffers.get(roomName);
        if (remaining && remaining.length > 0) {
            scheduleFlush(io, roomName);
        } else if (remaining && remaining.length === 0) {
            activityBuffers.delete(roomName);
        }
    }
}

function scheduleFlush(io, roomName) {
    if (flushTimers.has(roomName)) return;
    const t = setTimeout(() => {
        flushTimers.delete(roomName);
        flushRoomBuffer(io, roomName);
    }, FLUSH_INTERVAL_MS);
    flushTimers.set(roomName, t);
}

/**
 * Trusted server-only activity recorder.
 * Derives actorName & actorColor strictly from server-side userData.
 */
function recordActivity(io, roomName, userData, entry) {
    if (isShuttingDown) return null;
    if (!roomName || !entry || !WhiteboardActivity.VALID_ACTION_TYPES.includes(entry.actionType)) return null;
    const cleanRoom = String(roomName).trim().slice(0, MAX_NAME_LEN);
    const actorName = String(userData?.username || 'Anonymous').trim().slice(0, 50) || 'Anonymous';
    const actorColor = String(userData?.color || '#2563EB').trim().slice(0, 20) || '#2563EB';
    const targetId = entry.targetId ? String(entry.targetId).slice(0, 100) : null;
    const targetType = WhiteboardActivity.VALID_TARGET_TYPES.includes(entry.targetType) ? entry.targetType : 'object';
    const description = String(entry.description || entry.actionType).trim().slice(0, 200);
    if (!description) return null;

    // Coalesce rapid repeated object_modified bursts for same actor+target (preserve latest description)
    if (entry.actionType === 'object_modified' && targetId) {
        const key = `${cleanRoom}|${actorName}|${targetId}`;
        const prev = modifyCoalesce.get(key);
        const now = Date.now();
        if (prev && (now - prev.ts) < MODIFY_COALESCE_MS) {
            prev.doc.description = description;
            prev.doc.metadata = sanitizeMetadata(entry.metadata);
            prev.ts = now;
            return prev.doc;
        }
        if (modifyCoalesce.size >= MAX_COALESCE_KEYS) {
            const cutoff = now - MODIFY_COALESCE_MS;
            for (const [k, v] of modifyCoalesce.entries()) {
                if (v.ts < cutoff) modifyCoalesce.delete(k);
            }
            if (modifyCoalesce.size >= MAX_COALESCE_KEYS) {
                const firstKey = modifyCoalesce.keys().next().value;
                modifyCoalesce.delete(firstKey);
            }
        }
    }

    const doc = {
        roomName: cleanRoom,
        activityId: makeActivityId(),
        actorName,
        actorColor,
        actionType: entry.actionType,
        targetId,
        targetType,
        description,
        metadata: sanitizeMetadata(entry.metadata),
        createdAt: new Date()
    };

    if (entry.actionType === 'object_modified' && targetId) {
        modifyCoalesce.set(`${cleanRoom}|${actorName}|${targetId}`, { doc, ts: Date.now() });
    }

    let buf = activityBuffers.get(cleanRoom);
    if (!buf) {
        buf = [];
        activityBuffers.set(cleanRoom, buf);
    }
    enforceBufferCap(cleanRoom, buf);
    buf.push({ doc, retries: 0 });

    if (buf.length >= MAX_BATCH_SIZE) {
        flushRoomBuffer(io, cleanRoom);
    } else {
        scheduleFlush(io, cleanRoom);
    }
    return doc;
}

/**
 * Classifies a whiteboard-changes delta payload into a single accurate activity entry.
 * Returns null for snapshot-only or ambiguous/unrecognized changes.
 */
function classifyDeltaActivity(changes) {
    if (!changes || changes.type !== 'delta') return null;
    const { action, id, object, order, ops } = changes;

    if (action === 'add' && object) {
        const isFrame = object._wbType === 'frame';
        const isGroup = object.type === 'group' || object._wbType === 'group';
        const label = object._wbFrameName || object._wbType || object.type || 'object';
        return {
            actionType: isFrame ? 'frame_created' : 'object_created',
            targetId: id || object._wbId || null,
            targetType: isFrame ? 'frame' : 'object',
            description: isFrame ? `Created frame "${label}"` : isGroup ? 'Added a group' : `Added ${label}`,
            metadata: { objectType: String(label).slice(0, 40) }
        };
    }

    if (action === 'modify' && object) {
        const isFrame = object._wbType === 'frame';
        const label = object._wbFrameName || object._wbType || object.type || 'object';
        return {
            actionType: isFrame ? 'frame_updated' : 'object_modified',
            targetId: id || object._wbId || null,
            targetType: isFrame ? 'frame' : 'object',
            description: isFrame ? `Updated frame "${label}"` : `Updated ${label}`,
            metadata: { objectType: String(label).slice(0, 40) }
        };
    }

    if (action === 'remove') {
        return {
            actionType: 'object_deleted',
            targetId: id || null,
            targetType: 'object',
            description: 'Deleted an object'
        };
    }

    if (action === 'reorder') {
        return {
            actionType: 'object_reordered',
            targetId: id || null,
            targetType: 'object',
            description: `Reordered object (${order || 'layer'})`,
            metadata: order ? { order: String(order).slice(0, 20) } : {}
        };
    }

    if (action === 'batch' && Array.isArray(ops) && ops.length > 0) {
        const adds = ops.filter((o) => o?.action === 'add');
        const removes = ops.filter((o) => o?.action === 'remove');
        const modifies = ops.filter((o) => o?.action === 'modify');

        // Reliable group detection: 2+ removes + 1 group add
        if (removes.length >= 2 && adds.length === 1 && (adds[0].object?.type === 'group' || adds[0].object?._wbType === 'group')) {
            return {
                actionType: 'objects_grouped',
                targetId: adds[0].id || adds[0].object?._wbId || null,
                targetType: 'object',
                description: `Grouped ${removes.length} objects`,
                metadata: { count: removes.length }
            };
        }
        // Reliable ungroup detection: 1 remove + 2+ adds
        if (removes.length === 1 && adds.length >= 2) {
            return {
                actionType: 'objects_ungrouped',
                targetId: null,
                targetType: 'object',
                description: `Ungrouped into ${adds.length} objects`,
                metadata: { count: adds.length }
            };
        }
        // Pure lock/unlock batch? Only classify if every modified op shares explicit _wbLocked
        if (modifies.length === ops.length && modifies.length > 0) {
            const allLocked = modifies.every((m) => m.object?._wbLocked === true);
            const allUnlocked = modifies.every((m) => m.object?._wbLocked === false);
            if (allLocked && modifies.length === 1) {
                return {
                    actionType: 'object_locked',
                    targetId: modifies[0].id || null,
                    targetType: 'object',
                    description: 'Locked an object'
                };
            }
            if (allUnlocked && modifies.length === 1) {
                return {
                    actionType: 'object_unlocked',
                    targetId: modifies[0].id || null,
                    targetType: 'object',
                    description: 'Unlocked an object'
                };
            }
        }
        return {
            actionType: 'batch_operation',
            targetId: null,
            targetType: 'object',
            description: `Updated ${ops.length} items`,
            metadata: { count: ops.length }
        };
    }

    return null;
}

/**
 * Registers the read-only `whiteboard-activity-list` Socket.IO handler.
 * Compound cursor pagination: { createdAt, activityId } sorted DESC.
 */
function registerActivityListHandler(socket, activeUsers, checkSocketRateLimit) {
    socket.on('whiteboard-activity-list', async (data) => {
        if (!data || !data.roomName) {
            socket.emit('whiteboard-activity-error', { code: 'INVALID_REQUEST', message: 'Room name is required.' });
            return;
        }
        if (!checkSocketRateLimit(socket.id, 'wb-activity-list', 15, 10_000)) {
            socket.emit('whiteboard-activity-error', { code: 'RATE_LIMITED', message: 'Too many activity requests.' });
            return;
        }
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) {
            socket.emit('whiteboard-activity-error', { code: 'FORBIDDEN', message: 'Join this whiteboard room to view activity.' });
            return;
        }

        const limit = Math.min(50, Math.max(1, Number(data.limit) || 30));
        const query = { roomName };

        // Optional category or exact actionType filter
        if (data.category && CATEGORY_ACTIONS[data.category]) {
            query.actionType = { $in: CATEGORY_ACTIONS[data.category] };
        } else if (data.actionType && WhiteboardActivity.VALID_ACTION_TYPES.includes(data.actionType)) {
            query.actionType = data.actionType;
        }

        if (typeof data.actorName === 'string' && data.actorName.trim()) {
            query.actorName = data.actorName.trim().slice(0, 50);
        }

        if (typeof data.search === 'string' && data.search.trim()) {
            const safeTerm = escapeRegex(data.search.trim().slice(0, 80));
            const re = new RegExp(safeTerm, 'i');
            query.$or = [{ description: re }, { actorName: re }];
        }

        // Compound cursor: { createdAt, activityId } to prevent skips/dups on equal timestamps
        if (data.cursor && typeof data.cursor === 'object') {
            const cDate = new Date(data.cursor.createdAt);
            const cId = typeof data.cursor.activityId === 'string' ? data.cursor.activityId.trim().slice(0, 80) : '';
            if (Number.isNaN(cDate.getTime()) || !cId) {
                socket.emit('whiteboard-activity-error', { code: 'INVALID_REQUEST', message: 'Invalid pagination cursor.' });
                return;
            }
            const cursorFilter = {
                $or: [
                    { createdAt: { $lt: cDate } },
                    { createdAt: cDate, activityId: { $lt: cId } }
                ]
            };
            if (query.$or) {
                query.$and = [{ $or: query.$or }, cursorFilter];
                delete query.$or;
            } else {
                query.$or = cursorFilter.$or;
            }
        }

        try {
            const docs = await WhiteboardActivity.find(query)
                .sort({ createdAt: -1, activityId: -1 })
                .limit(limit + 1)
                .lean();

            const hasMore = docs.length > limit;
            const page = hasMore ? docs.slice(0, limit) : docs;
            const last = page[page.length - 1];
            const nextCursor = hasMore && last
                ? { createdAt: last.createdAt, activityId: last.activityId }
                : null;

            socket.emit('whiteboard-activity-items', {
                roomName,
                items: page.map(toPublicActivity),
                hasMore,
                nextCursor
            });
        } catch (err) {
            log('error', `[WB-ACTIVITY] Failed listing activity for "${roomName}":`, err.message);
            socket.emit('whiteboard-activity-error', { code: 'STORAGE_ERROR', message: 'Failed to load activity history.' });
        }
    });
}

async function flushAllPendingActivities(io) {
    beginActivityShutdown();
    const rooms = Array.from(activityBuffers.keys());
    for (const r of rooms) {
        let guard = 0;
        while ((activityBuffers.get(r)?.length || 0) > 0 && guard < 10) {
            guard++;
            await flushRoomBuffer(io, r);
        }
    }
}

module.exports = {
    recordActivity,
    classifyDeltaActivity,
    registerActivityListHandler,
    flushRoomBuffer,
    flushAllPendingActivities,
    beginActivityShutdown,
    resetActivityShutdownState,
    escapeRegex,
    CATEGORY_ACTIONS
};
