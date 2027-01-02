/**
 * @file sockets/whiteboardSocket.js
 * @description Socket.IO handlers for real-time multiplayer Whiteboard collaboration.
 * Manages anonymous guest presence, differential change broadcasting,
 * live multi-user cursors, and throttled database snapshot persistence.
 */

const crypto = require('crypto');
const WhiteboardRoom = require('../models/WhiteboardRoom');
const WhiteboardVersion = require('../models/WhiteboardVersion');
const { registerPollHandlers } = require('./whiteboard/pollHandlers');
const { registerCommentHandlers, sanitizeComment } = require('./whiteboard/commentHandlers');
const {
    registerFacilitationHandlers,
    getInitialFacilitationState,
    cleanupFacilitationOnLeave,
    cleanupFacilitationOnDisconnect,
    stopPresenterForFrameRemoval,
    clearPresenterOnBoardClear,
    clearAllWhiteboardTimers
} = require('./whiteboard/facilitationHandlers');
const {
    recordActivity,
    classifyDeltaActivity,
    registerActivityListHandler
} = require('./whiteboardActivity');
const { MAX_NAME_LEN, WHITEBOARD_MAX_PAYLOAD_BYTES, WHITEBOARD_MAX_OBJECTS } = require('../config/db');
const { log } = require('../utils/logger');

// ─── Phase 5D Constants ──────────────────────────────────────────────────────
const AUTO_SNAPSHOT_INTERVAL_MS = 120_000; // 2 min minimum between auto snapshots
const MAX_AUTO_VERSIONS = 10;
const MAX_MANUAL_VERSIONS = 10;
const MAX_SAFETY_VERSIONS = 3;
const MANUAL_DEDUP_WINDOW_MS = 30_000;
const LASER_MAX_COORD = 1_000_000;

// In-memory snapshot cache, revisions, serialized room locks, & timers
const latestRoomSnapshots = new Map();
const latestRoomRevisions = new Map();
const latestRoomHashes = new Map();
const pendingSaves = new Map();
const pendingTimers = new Map();
const lastDbSaveTime = new Map();
const lastAutoSnapshotTime = new Map();
const lastAutoSnapshotHash = new Map();
const autoSnapshotTimers = new Map();
const roomLocks = new Map();
const roomWriteEpoch = new Map(); // bumped on restore/clear to supersede stale pending writes

/**
 * Serializes all async persistence and restore operations for a given room.
 * The lock is held strictly until fn() settles.
 */
function withRoomLock(roomName, fn) {
    const prev = roomLocks.get(roomName) || Promise.resolve();
    const run = prev.then(() => fn(), () => fn());
    const tracked = run.finally(() => {
        if (roomLocks.get(roomName) === tracked) {
            roomLocks.delete(roomName);
        }
    });
    roomLocks.set(roomName, tracked);
    return run;
}

function sha256(str) {
    return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

function makeVersionId() {
    return `wbv_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function validateSnapshot(raw) {
    if (raw === undefined || raw === null) {
        return { valid: false, reason: 'Snapshot is empty.' };
    }
    const snapshotStr = typeof raw === 'string' ? raw : JSON.stringify(raw);
    const byteSize = Buffer.byteLength(snapshotStr, 'utf8');
    if (byteSize > WHITEBOARD_MAX_PAYLOAD_BYTES) {
        return { valid: false, reason: `Snapshot exceeds ${Math.round(WHITEBOARD_MAX_PAYLOAD_BYTES / 1024)} KB limit.` };
    }
    let parsed;
    try {
        parsed = JSON.parse(snapshotStr);
    } catch (_) {
        return { valid: false, reason: 'Snapshot is malformed JSON.' };
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.objects)) {
        return { valid: false, reason: 'Snapshot must contain an objects array.' };
    }
    if (parsed.objects.length > WHITEBOARD_MAX_OBJECTS) {
        return { valid: false, reason: `Snapshot exceeds ${WHITEBOARD_MAX_OBJECTS} objects limit.` };
    }
    return {
        valid: true,
        parsed,
        snapshotStr,
        byteSize,
        objectCount: parsed.objects.length,
        hash: sha256(snapshotStr)
    };
}

function sanitizeVersionMeta(doc) {
    if (!doc) return null;
    const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
    return {
        versionId: obj.versionId,
        sequenceNumber: obj.sequenceNumber,
        versionType: obj.versionType,
        label: obj.label || '',
        description: obj.description || '',
        createdBy: obj.createdBy || 'Anonymous',
        snapshotSize: obj.snapshotSize || 0,
        objectCount: obj.objectCount || 0,
        parentVersionId: obj.parentVersionId || null,
        createdAt: obj.createdAt
    };
}

async function getNextVersionSeq(roomName) {
    const latest = await WhiteboardVersion.findOne({ roomName })
        .sort({ sequenceNumber: -1 })
        .select('sequenceNumber')
        .lean();
    return (latest?.sequenceNumber || 0) + 1;
}

async function pruneVersionsForType(roomName, versionType) {
    const cap = versionType === 'auto'
        ? MAX_AUTO_VERSIONS
        : versionType === 'safety'
            ? MAX_SAFETY_VERSIONS
            : null; // Manual checkpoints are NEVER auto-pruned
    if (cap === null) return;
    const oldDocs = await WhiteboardVersion.find({ roomName, versionType })
        .sort({ sequenceNumber: -1 })
        .skip(cap)
        .select('_id')
        .lean();
    if (oldDocs.length > 0) {
        await WhiteboardVersion.deleteMany({ _id: { $in: oldDocs.map((d) => d._id) } });
    }
}

async function createVersionRecord({ roomName, versionType, validated, label = '', description = '', createdBy = 'Anonymous', parentVersionId = null }) {
    const sequenceNumber = await getNextVersionSeq(roomName);
    const doc = await WhiteboardVersion.create({
        roomName,
        versionId: makeVersionId(),
        sequenceNumber,
        versionType,
        snapshotData: validated.snapshotStr,
        snapshotHash: validated.hash,
        label: String(label || '').trim().slice(0, 60),
        description: String(description || '').trim().slice(0, 160),
        createdBy: String(createdBy || 'Anonymous').trim().slice(0, 50),
        snapshotSize: validated.byteSize,
        objectCount: validated.objectCount,
        parentVersionId,
        createdAt: new Date()
    });
    await pruneVersionsForType(roomName, versionType);
    return doc;
}

function clearPendingTimer(roomName) {
    const t = pendingTimers.get(roomName);
    if (t) {
        clearTimeout(t);
        pendingTimers.delete(roomName);
    }
}

function clearAutoSnapshotTimer(roomName) {
    const t = autoSnapshotTimers.get(roomName);
    if (t) {
        clearTimeout(t);
        autoSnapshotTimers.delete(roomName);
    }
}

/**
 * Quiet-board automatic snapshot scheduler.
 * Guarantees an eligible dirty state is captured once AUTO_SNAPSHOT_INTERVAL_MS elapses
 * even if no additional edits arrive afterward.
 */
function scheduleAutoSnapshot(roomName) {
    const currentHash = latestRoomHashes.get(roomName);
    if (!currentHash || currentHash === lastAutoSnapshotHash.get(roomName)) return;

    const now = Date.now();
    const last = lastAutoSnapshotTime.get(roomName) || 0;
    const elapsed = now - last;

    const runAuto = () => {
        autoSnapshotTimers.delete(roomName);
        withRoomLock(roomName, async () => {
            try {
                const snap = latestRoomSnapshots.get(roomName);
                if (!snap || snap === '{}') return;
                const validated = validateSnapshot(snap);
                if (!validated.valid || validated.objectCount === 0) return;
                if (validated.hash === lastAutoSnapshotHash.get(roomName)) return;

                const latestAuto = await WhiteboardVersion.findOne({ roomName, versionType: 'auto' })
                    .sort({ sequenceNumber: -1 })
                    .select('snapshotHash createdAt')
                    .lean();
                if (latestAuto && latestAuto.snapshotHash === validated.hash) {
                    lastAutoSnapshotHash.set(roomName, validated.hash);
                    lastAutoSnapshotTime.set(roomName, Date.now());
                    return;
                }

                await createVersionRecord({
                    roomName,
                    versionType: 'auto',
                    validated,
                    label: 'Auto Snapshot',
                    description: `Automatic snapshot (${validated.objectCount} objects)`,
                    createdBy: 'System'
                });
                lastAutoSnapshotHash.set(roomName, validated.hash);
                lastAutoSnapshotTime.set(roomName, Date.now());
                log('debug', `[WHITEBOARD] Auto snapshot created for room "${roomName}"`);
            } catch (err) {
                log('warn', `[WHITEBOARD] Auto snapshot error for "${roomName}":`, err.message);
            }
        });
    };

    if (elapsed >= AUTO_SNAPSHOT_INTERVAL_MS) {
        clearAutoSnapshotTimer(roomName);
        runAuto();
    } else if (!autoSnapshotTimers.has(roomName)) {
        const delay = Math.max(1000, AUTO_SNAPSHOT_INTERVAL_MS - elapsed);
        const timer = setTimeout(runAuto, delay);
        autoSnapshotTimers.set(roomName, timer);
    }
}

function scheduleSnapshotSave(roomName, snapshotStr, io) {
    const validated = validateSnapshot(snapshotStr);
    if (!validated.valid) return;

    latestRoomSnapshots.set(roomName, validated.snapshotStr);
    latestRoomHashes.set(roomName, validated.hash);
    const epoch = roomWriteEpoch.get(roomName) || 0;
    pendingSaves.set(roomName, { validated, epoch });

    const now = Date.now();
    const last = lastDbSaveTime.get(roomName) || 0;

    if (now - last > 2000) {
        flushSnapshotSave(roomName, io);
    } else if (!pendingTimers.has(roomName)) {
        const timer = setTimeout(() => {
            pendingTimers.delete(roomName);
            flushSnapshotSave(roomName, io);
        }, 2000);
        pendingTimers.set(roomName, timer);
    }
}

async function flushSnapshotSave(roomName, io) {
    const entry = pendingSaves.get(roomName);
    if (!entry) return;
    pendingSaves.delete(roomName);

    return withRoomLock(roomName, async () => {
        // Drop stale pending write superseded by restore or clear
        const currentEpoch = roomWriteEpoch.get(roomName) || 0;
        if (entry.epoch !== currentEpoch) return;

        const { validated } = entry;
        lastDbSaveTime.set(roomName, Date.now());

        try {
            let roomDoc = await WhiteboardRoom.findOne({ name: roomName }).select('revision snapshot').lean();
            if (!roomDoc) {
                const created = await WhiteboardRoom.create({
                    name: roomName,
                    snapshot: validated.snapshotStr,
                    revision: 1,
                    lastActivityAt: new Date(),
                    storageUsed: validated.byteSize
                });
                latestRoomRevisions.set(roomName, created.revision);
                if (io) io.to(roomName).emit('whiteboard-revision', { roomName, revision: created.revision });
                scheduleAutoSnapshot(roomName);
                return;
            }

            const expectedRev = typeof roomDoc.revision === 'number' ? roomDoc.revision : 0;
            const revFilter = expectedRev === 0
                ? { $or: [{ revision: 0 }, { revision: { $exists: false } }] }
                : { revision: expectedRev };

            const updated = await WhiteboardRoom.findOneAndUpdate(
                { name: roomName, ...revFilter },
                {
                    $set: {
                        snapshot: validated.snapshotStr,
                        lastActivityAt: new Date(),
                        storageUsed: validated.byteSize
                    },
                    $inc: { revision: 1 }
                },
                { new: true, projection: { revision: 1 } }
            ).lean();

            if (!updated) {
                // Multi-instance conflict: reconcile cache from DB, do NOT blindly overwrite
                const fresh = await WhiteboardRoom.findOne({ name: roomName }).select('snapshot revision').lean();
                if (fresh) {
                    latestRoomSnapshots.set(roomName, fresh.snapshot || '{}');
                    latestRoomRevisions.set(roomName, typeof fresh.revision === 'number' ? fresh.revision : 0);
                }
                log('warn', `[WHITEBOARD] Revision conflict while saving room "${roomName}"`);
                return;
            }

            latestRoomRevisions.set(roomName, updated.revision);
            if (io) io.to(roomName).emit('whiteboard-revision', { roomName, revision: updated.revision });
            scheduleAutoSnapshot(roomName);
            log('debug', `[WHITEBOARD] Snapshot saved for room "${roomName}" (rev ${updated.revision})`);
        } catch (err) {
            log('error', `[WHITEBOARD] Failed saving snapshot for room "${roomName}":`, err);
        }
    });
}

// Vibrant curated colors for anonymous collaborators
const GUEST_COLORS = [
    '#E11D48', '#2563EB', '#059669', '#D97706', '#7C3AED', 
    '#DB2777', '#0284C7', '#0D9488', '#EA580C', '#4F46E5',
    '#10B981', '#F43F5E', '#8B5CF6', '#06B6D4', '#84CC16'
];

// Strip private authorToken & project safe fields recursively before sending comments to clients
const IDLE_THRESHOLD_MS = 15_000;

module.exports = function registerWhiteboardSocketHandlers(socket, io, activeUsers, checkSocketRateLimit, joinRoom) {
    
    // Helper to get room roster (deduplicated by socket id with active/idle state)
    const getWhiteboardRoster = (roomName) => {
        const now = Date.now();
        const roster = [];
        for (const [id, userData] of activeUsers.entries()) {
            if (userData.rooms.has(roomName)) {
                const lastActive = userData.lastWbActive || now;
                roster.push({
                    id,
                    username: userData.username,
                    color: userData.color || '#2563EB',
                    status: now - lastActive > IDLE_THRESHOLD_MS ? 'idle' : 'active',
                    lastActive,
                    isSelf: id === socket.id
                });
            }
        }
        return roster;
    };

    const broadcastWhiteboardUsers = (roomName) => {
        const roster = getWhiteboardRoster(roomName);
        io.to(roomName).emit('whiteboard-users', roster);
    };

    // ─── Join Whiteboard ──────────────────────────────────────────────────────
    socket.on('join whiteboard', async (data) => {
        let roomName = '';
        let clientUsername = '';
        let clientColor = '';
        let clientAuthToken = '';

        if (typeof data === 'string') {
            roomName = data;
        } else if (data && typeof data === 'object') {
            roomName = String(data.roomName || data.name || '').trim().slice(0, MAX_NAME_LEN);
            clientUsername = String(data.username || '').trim().slice(0, 50);
            clientColor = String(data.color || '').trim().slice(0, 20);
            if (typeof data.authorToken === 'string') {
                clientAuthToken = data.authorToken.trim().slice(0, 120);
            }
        }

        if (!roomName) return;

        // Bind anonymous session token once to server-side socket state (never overwritable by poll payloads)
        if (!socket.data) socket.data = {};
        if (clientAuthToken && clientAuthToken.length >= 8 && !socket.data.wbSessionToken) {
            socket.data.wbSessionToken = clientAuthToken;
        }

        try {
            // Assign anonymous guest name if needed
            let userData = activeUsers.get(socket.id);
            if (!userData) {
                const randomNum = Math.floor(100 + Math.random() * 900);
                const guestName = clientUsername || `Guest-${randomNum}`;
                const guestColor = clientColor || GUEST_COLORS[Math.floor(Math.random() * GUEST_COLORS.length)];
                userData = { username: guestName, color: guestColor, rooms: new Set() };
                activeUsers.set(socket.id, userData);
            } else {
                if (clientUsername && (!userData.username || userData.username.startsWith('Guest-') || clientUsername !== userData.username)) {
                    userData.username = clientUsername;
                }
                if (!userData.color) {
                    userData.color = clientColor || GUEST_COLORS[Math.floor(Math.random() * GUEST_COLORS.length)];
                }
            }

            socket.join(roomName);
            userData.rooms.add(roomName);
            userData.lastWbActive = Date.now();

            let currentSnapshot = latestRoomSnapshots.get(roomName);
            let currentRevision = latestRoomRevisions.get(roomName);
            let roomDoc = null;
            if (!currentSnapshot || currentRevision === undefined) {
                roomDoc = await WhiteboardRoom.findOne({ name: roomName }).select('snapshot revision comments').lean();
                if (roomDoc) {
                    if (!currentSnapshot && roomDoc.snapshot) {
                        currentSnapshot = roomDoc.snapshot;
                        latestRoomSnapshots.set(roomName, currentSnapshot);
                    }
                    currentRevision = typeof roomDoc.revision === 'number' ? roomDoc.revision : 0;
                    latestRoomRevisions.set(roomName, currentRevision);
                }
            } else {
                roomDoc = await WhiteboardRoom.findOne({ name: roomName }).select('comments revision').lean();
                if (roomDoc && typeof roomDoc.revision === 'number') {
                    currentRevision = roomDoc.revision;
                    latestRoomRevisions.set(roomName, currentRevision);
                }
            }
            if (!currentSnapshot) currentSnapshot = '{}';
            if (currentRevision === undefined) currentRevision = 0;
            const comments = Array.isArray(roomDoc?.comments) ? roomDoc.comments.map(sanitizeComment) : [];

            // Send initial state to the joining user
            const facilitationInit = getInitialFacilitationState(roomName);
            socket.emit('whiteboard-init', {
                roomName,
                snapshot: currentSnapshot,
                revision: currentRevision,
                comments,
                timer: facilitationInit.timer,
                raisedHands: facilitationInit.raisedHands,
                presentation: facilitationInit.presentation,
                serverNow: Date.now(),
                user: {
                    id: socket.id,
                    username: userData.username,
                    color: userData.color
                }
            });

            // Notify everyone in the room of updated roster
            broadcastWhiteboardUsers(roomName);
            recordActivity(io, roomName, userData, {
                actionType: 'user_joined',
                targetType: 'room',
                description: `${userData.username} joined the board`
            });

            log('info', `[WHITEBOARD] "${userData.username}" (${socket.id}) joined room "${roomName}"`);
        } catch (err) {
            log('error', `[WHITEBOARD] Error joining room "${roomName}":`, err);
            socket.emit('whiteboard-error', 'Failed to join whiteboard room.');
        }
    });

    // ─── Real-time Differential Changes ───────────────────────────────────────
    socket.on('whiteboard-changes', (data) => {
        if (!data || !data.roomName) return;
        if (!checkSocketRateLimit(socket.id, 'whiteboard-changes', 60, 5_000)) return;
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        // Broadcast changes immediately to all other peers in the room
        // Forward snapshot only for full syncs (e.g. undo/redo) so late/peer state stays exact
        const payload = {
            changes: data.changes,
            senderId: socket.id
        };
        if (data.changes?.type === 'full' && data.snapshot) {
            payload.snapshot = data.snapshot;
        }
        socket.to(roomName).emit('whiteboard-remote-changes', payload);

        // If a full snapshot is provided, validate size and schedule serialized persistence
        let normalizedSnapshotStr = null;
        if (data.snapshot) {
            normalizedSnapshotStr = typeof data.snapshot === 'string' ? data.snapshot : JSON.stringify(data.snapshot);
            if (Buffer.byteLength(normalizedSnapshotStr, 'utf8') <= WHITEBOARD_MAX_PAYLOAD_BYTES) {
                scheduleSnapshotSave(roomName, normalizedSnapshotStr, io);
            }
        }

        // F-06: Stop active presentation spotlight if its spotlighted frame was removed
        stopPresenterForFrameRemoval(io, roomName, data.changes, normalizedSnapshotStr);

        // Record meaningful delta activity (skips snapshot-only & ambiguous events)
        const act = classifyDeltaActivity(data.changes);
        if (act) recordActivity(io, roomName, userData, act);
    });

    // ─── Real-time Cursor & Presence ──────────────────────────────────────────
    socket.on('whiteboard-presence', (data) => {
        if (!data || !data.roomName) return;
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        // High speed broadcast to peers; mark active state
        userData.lastWbActive = Date.now();
        socket.to(roomName).emit('whiteboard-remote-presence', {
            userId: socket.id,
            username: userData.username,
            color: userData.color || '#2563EB',
            presence: data.presence
        });
    });

    // ─── Follow Collaborator Viewport (Ephemeral, Never Persisted) ────────────
    socket.on('whiteboard-viewport', (data) => {
        if (!data || !data.roomName) return;
        if (!checkSocketRateLimit(socket.id, 'whiteboard-viewport', 40, 2_000)) return;
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        const centerX = Number(data.centerX);
        const centerY = Number(data.centerY);
        const zoom = Number(data.zoom);
        if (!Number.isFinite(centerX) || !Number.isFinite(centerY) || !Number.isFinite(zoom)) return;

        socket.to(roomName).emit('whiteboard-remote-viewport', {
            userId: socket.id,
            username: userData.username,
            centerX,
            centerY,
            zoom: Math.min(5, Math.max(0.1, zoom))
        });
    });

    // ─── Comments & Reactions (Extracted to whiteboard/commentHandlers.js) ───
    registerCommentHandlers(socket, { io, activeUsers, checkSocketRateLimit });

    // ─── Phase 5D: Version History, Checkpoints & Safe Restoration ────────────
    // Note: Manual checkpoint deletion is intentionally disabled in v1.

    socket.on('whiteboard-version-list', async (data) => {
        if (!data || !data.roomName) return;
        if (!checkSocketRateLimit(socket.id, 'wb-version-list', 15, 10_000)) {
            socket.emit('whiteboard-version-error', { code: 'RATE_LIMITED', message: 'Too many history requests. Please wait a moment.' });
            return;
        }
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) {
            socket.emit('whiteboard-version-error', { code: 'FORBIDDEN', message: 'Join this whiteboard room to view version history.' });
            return;
        }

        const filter = { roomName };
        if (data.versionType && ['auto', 'manual', 'safety'].includes(data.versionType)) {
            filter.versionType = data.versionType;
        }
        const limit = Math.min(25, Math.max(1, Number(data.limit) || 20));
        const skip = Math.max(0, Number(data.skip) || 0);

        try {
            const [items, total, roomDoc] = await Promise.all([
                WhiteboardVersion.find(filter)
                    .sort({ sequenceNumber: -1 })
                    .skip(skip)
                    .limit(limit)
                    .select('-snapshotData')
                    .lean(),
                WhiteboardVersion.countDocuments(filter),
                WhiteboardRoom.findOne({ name: roomName }).select('revision').lean()
            ]);
            socket.emit('whiteboard-version-items', {
                roomName,
                items: items.map(sanitizeVersionMeta),
                total,
                revision: typeof roomDoc?.revision === 'number' ? roomDoc.revision : 0
            });
        } catch (err) {
            log('error', `[WHITEBOARD] Failed listing versions for "${roomName}":`, err);
            socket.emit('whiteboard-version-error', { code: 'STORAGE_ERROR', message: 'Failed to load version history.' });
        }
    });

    socket.on('whiteboard-version-get', async (data) => {
        if (!data || !data.roomName || !data.versionId) return;
        if (!checkSocketRateLimit(socket.id, 'wb-version-get', 20, 10_000)) {
            socket.emit('whiteboard-version-error', { code: 'RATE_LIMITED', message: 'Too many preview requests.' });
            return;
        }
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) {
            socket.emit('whiteboard-version-error', { code: 'FORBIDDEN', message: 'Not authorized to access this room.' });
            return;
        }

        try {
            const doc = await WhiteboardVersion.findOne({ roomName, versionId: String(data.versionId) }).lean();
            if (!doc) {
                socket.emit('whiteboard-version-error', { code: 'NOT_FOUND', message: 'Version not found in this room.' });
                return;
            }
            socket.emit('whiteboard-version-data', {
                roomName,
                version: sanitizeVersionMeta(doc),
                snapshotData: doc.snapshotData
            });
        } catch (err) {
            log('error', `[WHITEBOARD] Failed fetching version "${data.versionId}":`, err);
            socket.emit('whiteboard-version-error', { code: 'STORAGE_ERROR', message: 'Failed to load version data.' });
        }
    });

    socket.on('whiteboard-version-save', async (data) => {
        if (!data || !data.roomName) return;
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) {
            socket.emit('whiteboard-version-error', { code: 'FORBIDDEN', message: 'Join this whiteboard room to create checkpoints.' });
            return;
        }

        const label = typeof data.label === 'string' ? data.label.trim() : '';
        const description = typeof data.description === 'string' ? data.description.trim() : '';
        if (!label || label.length > 60) {
            socket.emit('whiteboard-version-error', { code: 'INVALID_SNAPSHOT', message: 'Checkpoint name must be 1–60 characters.' });
            return;
        }
        if (description.length > 160) {
            socket.emit('whiteboard-version-error', { code: 'INVALID_SNAPSHOT', message: 'Description must be 160 characters or fewer.' });
            return;
        }

        if (!checkSocketRateLimit(socket.id, 'wb-version-save', 1, 5_000)) {
            socket.emit('whiteboard-version-error', { code: 'RATE_LIMITED', message: 'Please wait 5 seconds between checkpoints.' });
            return;
        }

        await withRoomLock(roomName, async () => {
            try {
                const manualCount = await WhiteboardVersion.countDocuments({ roomName, versionType: 'manual' });
                if (manualCount >= MAX_MANUAL_VERSIONS) {
                    socket.emit('whiteboard-version-error', {
                        code: 'LIMIT_REACHED',
                        message: `Manual checkpoint limit (${MAX_MANUAL_VERSIONS}) reached for this room.`
                    });
                    return;
                }

                const rawSnap = data.snapshot || latestRoomSnapshots.get(roomName) || (await WhiteboardRoom.findOne({ name: roomName }).select('snapshot').lean())?.snapshot;
                const validated = validateSnapshot(rawSnap);
                if (!validated.valid) {
                    socket.emit('whiteboard-version-error', { code: 'INVALID_SNAPSHOT', message: validated.reason });
                    return;
                }

                // Prevent duplicate manual checkpoint with identical hash within 30s
                const recentManual = await WhiteboardVersion.findOne({ roomName, versionType: 'manual' })
                    .sort({ sequenceNumber: -1 })
                    .select('snapshotHash createdAt')
                    .lean();
                if (recentManual && recentManual.snapshotHash === validated.hash && (Date.now() - new Date(recentManual.createdAt).getTime()) < MANUAL_DEDUP_WINDOW_MS) {
                    socket.emit('whiteboard-version-error', { code: 'INVALID_SNAPSHOT', message: 'Identical checkpoint was just created.' });
                    return;
                }

                // Server-derived creator identity (never trust client payload)
                const doc = await createVersionRecord({
                    roomName,
                    versionType: 'manual',
                    validated,
                    label,
                    description,
                    createdBy: userData.username || 'Anonymous'
                });

                io.to(roomName).emit('whiteboard-version-saved', {
                    roomName,
                    version: sanitizeVersionMeta(doc)
                });
                recordActivity(io, roomName, userData, {
                    actionType: 'version_checkpoint',
                    targetId: doc.versionId,
                    targetType: 'version',
                    description: `Saved checkpoint "${label}"`,
                    metadata: { label }
                });
            } catch (err) {
                log('error', `[WHITEBOARD] Failed saving manual checkpoint for "${roomName}":`, err);
                socket.emit('whiteboard-version-error', { code: 'STORAGE_ERROR', message: 'Failed to create checkpoint.' });
            }
        });
    });

    socket.on('whiteboard-version-restore', async (data) => {
        if (!data || !data.roomName || !data.versionId) return;
        if (!checkSocketRateLimit(socket.id, 'wb-version-restore', 2, 10_000)) {
            socket.emit('whiteboard-version-error', { code: 'RATE_LIMITED', message: 'Too many restore attempts. Please wait.' });
            return;
        }
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) {
            socket.emit('whiteboard-version-error', { code: 'FORBIDDEN', message: 'Not authorized to restore this room.' });
            return;
        }
        const expectedRevision = typeof data.expectedRevision === 'number' ? data.expectedRevision : null;

        await withRoomLock(roomName, async () => {
            try {
                const targetVersion = await WhiteboardVersion.findOne({ roomName, versionId: String(data.versionId) }).lean();
                if (!targetVersion) {
                    socket.emit('whiteboard-version-error', { code: 'NOT_FOUND', message: 'Target version not found in this room.' });
                    return;
                }

                const validatedTarget = validateSnapshot(targetVersion.snapshotData);
                if (!validatedTarget.valid) {
                    socket.emit('whiteboard-version-error', { code: 'INVALID_SNAPSHOT', message: 'Historical snapshot is corrupted or invalid.' });
                    return;
                }

                const roomDoc = await WhiteboardRoom.findOne({ name: roomName }).select('snapshot revision').lean();
                const currentRev = typeof roomDoc?.revision === 'number' ? roomDoc.revision : 0;

                if (expectedRevision !== null && expectedRevision !== currentRev) {
                    socket.emit('whiteboard-version-error', {
                        code: 'CONFLICT',
                        message: 'Board was updated by another collaborator. Refresh version history and try again.',
                        currentRevision: currentRev
                    });
                    return;
                }

                // Mandatory safety snapshot before restore; abort if it cannot be persisted
                const currentSnap = roomDoc?.snapshot || latestRoomSnapshots.get(roomName) || '{"objects":[]}';
                const validatedCurrent = validateSnapshot(currentSnap);
                const safetyValidated = validatedCurrent.valid ? validatedCurrent : validateSnapshot('{"objects":[]}');
                await createVersionRecord({
                    roomName,
                    versionType: 'safety',
                    validated: safetyValidated,
                    label: 'Before Restore',
                    description: `Auto-saved before restoring "${targetVersion.label || `v${targetVersion.sequenceNumber}`}"`,
                    createdBy: userData.username || 'Anonymous',
                    parentVersionId: targetVersion.versionId
                });

                const revFilter = currentRev === 0
                    ? { $or: [{ revision: 0 }, { revision: { $exists: false } }] }
                    : { revision: currentRev };

                const updated = await WhiteboardRoom.findOneAndUpdate(
                    { name: roomName, ...revFilter },
                    {
                        $set: {
                            snapshot: validatedTarget.snapshotStr,
                            lastActivityAt: new Date(),
                            storageUsed: validatedTarget.byteSize
                        },
                        $inc: { revision: 1 }
                    },
                    { new: true, projection: { revision: 1 } }
                ).lean();

                if (!updated) {
                    socket.emit('whiteboard-version-error', {
                        code: 'CONFLICT',
                        message: 'Concurrent update detected during restore. Please refresh and retry.'
                    });
                    return;
                }

                // Supersede any pending normal snapshot saves
                roomWriteEpoch.set(roomName, (roomWriteEpoch.get(roomName) || 0) + 1);
                pendingSaves.delete(roomName);
                clearPendingTimer(roomName);
                latestRoomSnapshots.set(roomName, validatedTarget.snapshotStr);
                latestRoomHashes.set(roomName, validatedTarget.hash);
                latestRoomRevisions.set(roomName, updated.revision);

                io.to(roomName).emit('whiteboard-remote-changes', {
                    changes: { type: 'full' },
                    snapshot: validatedTarget.snapshotStr,
                    revision: updated.revision,
                    senderId: null // broadcast to ALL room participants including requester
                });
                io.to(roomName).emit('whiteboard-version-restored', {
                    roomName,
                    versionId: targetVersion.versionId,
                    revision: updated.revision,
                    restoredBy: userData.username || 'Anonymous'
                });
                recordActivity(io, roomName, userData, {
                    actionType: 'version_restored',
                    targetId: targetVersion.versionId,
                    targetType: 'version',
                    description: `Restored "${targetVersion.label || `Version #${targetVersion.sequenceNumber}`}"`,
                    metadata: { revision: updated.revision, label: targetVersion.label || '' }
                });
            } catch (err) {
                log('error', `[WHITEBOARD] Restore failed for "${roomName}":`, err);
                socket.emit('whiteboard-version-error', { code: 'STORAGE_ERROR', message: 'Failed to restore version.' });
            }
        });
    });

    // ─── Clear Canvas ─────────────────────────────────────────────────────────
    socket.on('whiteboard-clear', async (data) => {
        if (!data || !data.roomName) return;
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        await withRoomLock(roomName, async () => {
            roomWriteEpoch.set(roomName, (roomWriteEpoch.get(roomName) || 0) + 1);
            pendingSaves.delete(roomName);
            clearPendingTimer(roomName);
            latestRoomSnapshots.set(roomName, '{}');
            latestRoomHashes.set(roomName, sha256('{}'));
            try {
                const updated = await WhiteboardRoom.findOneAndUpdate(
                    { name: roomName },
                    { $set: { snapshot: '{}', lastActivityAt: new Date(), storageUsed: 2 }, $inc: { revision: 1 } },
                    { upsert: true, new: true, projection: { revision: 1 } }
                ).lean();
                if (updated) {
                    latestRoomRevisions.set(roomName, updated.revision);
                    io.to(roomName).emit('whiteboard-revision', { roomName, revision: updated.revision });
                }
            } catch (err) {}
        });

        io.to(roomName).emit('whiteboard-cleared', { senderId: socket.id });
        clearPresenterOnBoardClear(io, roomName);
        recordActivity(io, roomName, userData, {
            actionType: 'board_cleared',
            targetType: 'board',
            description: 'Cleared the whiteboard'
        });
    });

    // ─── Phase 5E: Read-only Activity History Query API ───────────────────────
    registerActivityListHandler(socket, activeUsers, checkSocketRateLimit);

    // ─── Facilitation Handlers (Extracted to whiteboard/facilitationHandlers.js) ──
    const isRoomEmpty = (rn) => getWhiteboardRoster(rn).length === 0;
    registerFacilitationHandlers(socket, { io, activeUsers, checkSocketRateLimit, isRoomEmpty });

    // ─── Leave / Disconnect Whiteboard ────────────────────────────────────────
    socket.on('leave whiteboard', (data) => {
        const roomName = typeof data === 'string' ? data : data?.roomName;
        if (!roomName) return;
        socket.leave(roomName);
        const userData = activeUsers.get(socket.id);
        const roomIsEmpty = getWhiteboardRoster(roomName).length === 0;
        if (userData) {
            userData.rooms.delete(roomName);
            broadcastWhiteboardUsers(roomName);
            socket.to(roomName).emit('whiteboard-user-left', { userId: socket.id });
            recordActivity(io, roomName, userData, {
                actionType: 'user_left',
                targetType: 'room',
                description: `${userData.username} left the board`
            });
        }
        cleanupFacilitationOnLeave(roomName, socket, userData, getWhiteboardRoster(roomName).length === 0);
        // When room becomes empty: flush pending save immediately, clean up idle auto timer
        if (roomIsEmpty || getWhiteboardRoster(roomName).length === 0) {
            clearPendingTimer(roomName);
            if (pendingSaves.has(roomName)) {
                flushSnapshotSave(roomName, io);
            }
            const curHash = latestRoomHashes.get(roomName);
            if (!curHash || curHash === lastAutoSnapshotHash.get(roomName)) {
                clearAutoSnapshotTimer(roomName);
            }
        }
    });

    // ─── Phase 6E Collaborative Polls (Extracted to whiteboard/pollHandlers.js) ──
    registerPollHandlers(socket, { io, activeUsers, checkSocketRateLimit });

    // Clear ephemeral laser pointers, raised hands & presenter spotlight on socket disconnect
    socket.on('disconnecting', () => {
        cleanupFacilitationOnDisconnect(socket, activeUsers.get(socket.id));
    });
};

module.exports.clearAllWhiteboardTimers = clearAllWhiteboardTimers;
