/**
 * @file sockets/whiteboard/facilitationHandlers.js
 * @description Extracted ephemeral whiteboard facilitation Socket.IO handlers (F-04-3):
 *   - Phase 6B: Laser pointer
 *   - Phase 6C: Server-authoritative collaborative timer
 *   - Phase 6F-1: Emoji reactions & raised hands
 *   - Phase 6G-1 + F-06: Live presentation spotlight & active-frame deletion cleanup
 *
 * Pure behavior-preserving extraction from backend/sockets/whiteboardSocket.js.
 * Does NOT import whiteboardSocket.js (zero circular dependencies).
 * All state Maps remain module-scoped so every socket registration shares the same process state.
 */

const crypto = require('crypto');
const { MAX_NAME_LEN } = require('../../config/db');

// ─── Phase 6B: Ephemeral Laser Pointer (Memory Only) ─────────────────────────
const LASER_MIN_INTERVAL_MS = 40;
const LASER_MAX_COORD = 1_000_000;
const lastLaserEmitTime = new Map(); // socket.id -> timestamp (ephemeral rate limit)

// ─── Phase 6F-1: Ephemeral Emoji Reactions & Hand Raise (Memory Only) ────────
const VALID_WB_REACTIONS = new Set(['👍', '❤️', '👏', '🎉', '❓']);
const roomRaisedHands = new Map(); // roomName -> Map<socketId, { userId, username, color, raisedAt }>

function getRaisedHandsList(roomName) {
    const map = roomRaisedHands.get(roomName);
    if (!map || map.size === 0) return [];
    return Array.from(map.values());
}

function clearUserRaisedHand(roomName, socketId, emitSocket) {
    const map = roomRaisedHands.get(roomName);
    if (!map || !map.has(socketId)) return;
    const prev = map.get(socketId);
    map.delete(socketId);
    if (map.size === 0) roomRaisedHands.delete(roomName);
    emitSocket.to(roomName).emit('whiteboard-remote-hand-raise', {
        roomName,
        userId: socketId,
        username: prev.username,
        color: prev.color,
        raised: false,
        raisedAt: null
    });
}

// ─── Phase 6G-1: Ephemeral Presentation Spotlight (Memory Only) ──────────────
const roomPresenters = new Map(); // roomName -> { presenterId, username, color, frameId, frameIndex, frameName, startedAt, updatedAt }
const MAX_FRAME_ID_LEN = 100;
const MAX_FRAME_NAME_LEN = 120;

function toPublicPresentation(roomName, state) {
    if (!state) return null;
    return {
        roomName,
        active: true,
        presenterId: state.presenterId,
        username: state.username,
        color: state.color,
        frameId: state.frameId,
        frameIndex: state.frameIndex,
        frameName: state.frameName,
        startedAt: state.startedAt,
        updatedAt: state.updatedAt
    };
}

function validatePresentationFramePayload(data) {
    if (!data || typeof data !== 'object') return null;
    if (typeof data.frameId !== 'string') return null;
    const frameId = data.frameId.trim();
    if (!frameId || frameId.length > MAX_FRAME_ID_LEN) return null;
    if (typeof data.frameIndex !== 'number' || !Number.isInteger(data.frameIndex) || data.frameIndex < 0 || data.frameIndex > 10_000) {
        return null;
    }
    if (typeof data.frameName !== 'string' || data.frameName.length > MAX_FRAME_NAME_LEN) {
        return null;
    }
    return {
        frameId,
        frameIndex: data.frameIndex,
        frameName: data.frameName.trim()
    };
}

function clearRoomPresenter(roomName, socketId, emitSocket) {
    const existing = roomPresenters.get(roomName);
    if (!existing || existing.presenterId !== socketId) return;
    roomPresenters.delete(roomName);
    emitSocket.to(roomName).emit('whiteboard-remote-presentation', {
        roomName,
        active: false,
        presenterId: socketId
    });
}

function stopPresenterForFrameRemoval(io, roomName, changes, snapshotStr) {
    const active = roomPresenters.get(roomName);
    if (!active) return;
    const targetId = active.frameId;
    if (!targetId) return;

    let removed = false;
    if (changes?.type === 'delta' && changes?.action === 'remove' && changes?.id === targetId) {
        removed = true;
    } else if (changes?.type === 'batch' && Array.isArray(changes?.ops)) {
        removed = changes.ops.some((op) => op?.action === 'remove' && op?.id === targetId);
    } else if (changes?.type === 'full' && snapshotStr) {
        try {
            const parsed = JSON.parse(snapshotStr);
            if (Array.isArray(parsed?.objects)) {
                const exists = parsed.objects.some((o) => o?._wbId === targetId);
                if (!exists) removed = true;
            }
        } catch (_) {
            // Ignore malformed snapshot; do not spuriously terminate presentation
        }
    }

    if (!removed) return;
    roomPresenters.delete(roomName);
    io.to(roomName).emit('whiteboard-remote-presentation', {
        roomName,
        active: false,
        presenterId: active.presenterId
    });
}

function clearPresenterOnBoardClear(io, roomName) {
    const clearedPresenter = roomPresenters.get(roomName);
    if (!clearedPresenter) return;
    roomPresenters.delete(roomName);
    io.to(roomName).emit('whiteboard-remote-presentation', {
        roomName,
        active: false,
        presenterId: clearedPresenter.presenterId
    });
}

// ─── Phase 6C: Server-Authoritative Collaborative Timer (In-Memory Only) ─────
const TIMER_DEFAULT_MS = 300_000;     // 5 minutes
const TIMER_MIN_MS = 5_000;           // 5 seconds
const TIMER_MAX_MS = 7_200_000;       // 120 minutes
const roomTimers = new Map();         // roomName -> TimerState
const roomTimerHandles = new Map();   // roomName -> Timeout handle

function makeTimerInstanceId() {
    return `tmr_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function createDefaultTimerState() {
    return {
        status: 'idle',
        durationMs: TIMER_DEFAULT_MS,
        remainingMs: TIMER_DEFAULT_MS,
        endAtMs: null,
        generation: 0,
        timerInstanceId: makeTimerInstanceId(),
        updatedBy: null,
        updatedAtMs: Date.now()
    };
}

function toPublicTimerState(state) {
    return {
        status: state.status,
        durationMs: state.durationMs,
        remainingMs: state.remainingMs,
        endAtMs: state.endAtMs,
        updatedBy: state.updatedBy,
        updatedAtMs: state.updatedAtMs
    };
}

function clearRoomTimerHandle(roomName) {
    const h = roomTimerHandles.get(roomName);
    if (h) {
        clearTimeout(h);
        roomTimerHandles.delete(roomName);
    }
}

function clearAllWhiteboardTimers() {
    for (const h of roomTimerHandles.values()) {
        clearTimeout(h);
    }
    roomTimerHandles.clear();
    roomTimers.clear();
}

function isValidTimerDuration(val) {
    return typeof val === 'number' && Number.isInteger(val) && val >= TIMER_MIN_MS && val <= TIMER_MAX_MS;
}

function emitTimerState(io, roomName, state) {
    io.to(roomName).emit('whiteboard-timer-state', {
        roomName,
        timer: toPublicTimerState(state),
        serverNow: Date.now()
    });
}

function completeRoomTimer(io, roomName, expectedInstanceId, expectedGeneration, expectedEndAtMs, isRoomEmptyFn) {
    const current = roomTimers.get(roomName);
    if (!current) return false;
    if (current.timerInstanceId !== expectedInstanceId) return false;
    if (current.generation !== expectedGeneration) return false;
    if (current.status !== 'running') return false;
    if (current.endAtMs !== expectedEndAtMs) return false;

    clearRoomTimerHandle(roomName);
    const now = Date.now();
    current.status = 'done';
    current.remainingMs = 0;
    current.endAtMs = null;
    current.generation += 1;
    current.updatedAtMs = now;

    emitTimerState(io, roomName, current);
    io.to(roomName).emit('whiteboard-timer-done', {
        roomName,
        durationMs: current.durationMs,
        completedAtMs: now
    });

    if (typeof isRoomEmptyFn === 'function' && isRoomEmptyFn(roomName)) {
        roomTimers.delete(roomName);
    }
    return true;
}

function scheduleRoomTimerCompletion(io, roomName, state, delayMs, isRoomEmptyFn) {
    clearRoomTimerHandle(roomName);
    const instanceId = state.timerInstanceId;
    const gen = state.generation;
    const deadline = state.endAtMs;
    const handle = setTimeout(() => {
        roomTimerHandles.delete(roomName);
        completeRoomTimer(io, roomName, instanceId, gen, deadline, isRoomEmptyFn);
    }, Math.max(0, delayMs));
    roomTimerHandles.set(roomName, handle);
}

// ─── Lifecycle Helpers Used by whiteboardSocket.js ───────────────────────────
function getInitialFacilitationState(roomName) {
    const existingTimer = roomTimers.get(roomName);
    const existingPresenter = roomPresenters.get(roomName);
    return {
        timer: existingTimer ? toPublicTimerState(existingTimer) : toPublicTimerState(createDefaultTimerState()),
        raisedHands: getRaisedHandsList(roomName),
        presentation: existingPresenter ? toPublicPresentation(roomName, existingPresenter) : null
    };
}

function cleanupFacilitationOnLeave(roomName, socket, userData, roomIsEmpty) {
    lastLaserEmitTime.delete(socket.id);
    if (userData) {
        socket.to(roomName).emit('whiteboard-remote-laser', {
            userId: socket.id,
            username: userData.username,
            color: userData.color || '#2563EB',
            active: false
        });
        clearUserRaisedHand(roomName, socket.id, socket);
        clearRoomPresenter(roomName, socket.id, socket);
    }
    if (roomIsEmpty) {
        const tState = roomTimers.get(roomName);
        if (tState && tState.status !== 'running') {
            clearRoomTimerHandle(roomName);
            roomTimers.delete(roomName);
        }
    }
}

function cleanupFacilitationOnDisconnect(socket, userData) {
    lastLaserEmitTime.delete(socket.id);
    if (!userData) return;
    for (const roomName of userData.rooms) {
        socket.to(roomName).emit('whiteboard-remote-laser', {
            userId: socket.id,
            username: userData.username,
            color: userData.color || '#2563EB',
            active: false
        });
        clearUserRaisedHand(roomName, socket.id, socket);
        clearRoomPresenter(roomName, socket.id, socket);
    }
}

/**
 * Registers all ephemeral facilitation Socket.IO handlers (6B, 6C, 6F-1, 6G-1) on `socket`.
 */
function registerFacilitationHandlers(socket, { io, activeUsers, checkSocketRateLimit, isRoomEmpty }) {
    // ─── Phase 6B: Ephemeral Collaborative Laser Pointer ──────────────────────
    socket.on('whiteboard-laser', (data) => {
        if (!data || typeof data !== 'object' || !data.roomName) return;
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        if (data.active === false) {
            socket.to(roomName).emit('whiteboard-remote-laser', {
                userId: socket.id,
                username: userData.username,
                color: userData.color || '#2563EB',
                active: false
            });
            return;
        }

        if (data.active !== true) return;
        const x = Number(data.x);
        const y = Number(data.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        if (Math.abs(x) > LASER_MAX_COORD || Math.abs(y) > LASER_MAX_COORD) return;

        const now = Date.now();
        const prev = lastLaserEmitTime.get(socket.id) || 0;
        if (now - prev < LASER_MIN_INTERVAL_MS) return;
        lastLaserEmitTime.set(socket.id, now);

        socket.to(roomName).emit('whiteboard-remote-laser', {
            userId: socket.id,
            username: userData.username,
            color: userData.color || '#2563EB',
            x,
            y,
            active: true
        });
    });

    // ─── Phase 6C: Server-Authoritative Collaborative Timer Events ────────────
    const getValidatedTimerContext = (data) => {
        if (!data || typeof data !== 'object' || typeof data.roomName !== 'string') return null;
        const roomName = data.roomName.trim().slice(0, MAX_NAME_LEN);
        if (!roomName) return null;
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) {
            socket.emit('whiteboard-timer-error', { code: 'FORBIDDEN', message: 'Join this room to control the timer.' });
            return null;
        }
        return { roomName, userData };
    };

    socket.on('whiteboard-timer-get', (data) => {
        const ctx = getValidatedTimerContext(data);
        if (!ctx) return;
        const current = roomTimers.get(ctx.roomName);
        socket.emit('whiteboard-timer-state', {
            roomName: ctx.roomName,
            timer: current ? toPublicTimerState(current) : toPublicTimerState(createDefaultTimerState()),
            serverNow: Date.now()
        });
    });

    socket.on('whiteboard-timer-set', (data) => {
        const ctx = getValidatedTimerContext(data);
        if (!ctx) return;
        if (!checkSocketRateLimit(socket.id, 'wb-timer', 10, 5_000)) {
            socket.emit('whiteboard-timer-error', { code: 'RATE_LIMITED', message: 'Too many timer actions. Please wait.' });
            return;
        }
        const durationMs = data.durationMs;
        if (!isValidTimerDuration(durationMs)) {
            socket.emit('whiteboard-timer-error', { code: 'INVALID_DURATION', message: 'Duration must be between 5 seconds and 120 minutes.' });
            return;
        }
        clearRoomTimerHandle(ctx.roomName);
        const state = roomTimers.get(ctx.roomName) || createDefaultTimerState();
        state.status = 'idle';
        state.durationMs = durationMs;
        state.remainingMs = durationMs;
        state.endAtMs = null;
        state.generation += 1;
        state.updatedBy = ctx.userData.username || 'Anonymous';
        state.updatedAtMs = Date.now();
        roomTimers.set(ctx.roomName, state);
        emitTimerState(io, ctx.roomName, state);
    });

    socket.on('whiteboard-timer-start', (data) => {
        const ctx = getValidatedTimerContext(data);
        if (!ctx) return;
        if (!checkSocketRateLimit(socket.id, 'wb-timer', 10, 5_000)) {
            socket.emit('whiteboard-timer-error', { code: 'RATE_LIMITED', message: 'Too many timer actions. Please wait.' });
            return;
        }
        const state = roomTimers.get(ctx.roomName) || createDefaultTimerState();
        let startMs;
        if (data.durationMs !== undefined) {
            if (!isValidTimerDuration(data.durationMs)) {
                socket.emit('whiteboard-timer-error', { code: 'INVALID_DURATION', message: 'Duration must be between 5 seconds and 120 minutes.' });
                return;
            }
            state.durationMs = data.durationMs;
            startMs = data.durationMs;
        } else {
            startMs = state.status === 'done' || state.remainingMs <= 0 ? state.durationMs : state.remainingMs;
        }
        if (!isValidTimerDuration(startMs) && !(startMs > 0 && startMs <= TIMER_MAX_MS)) {
            socket.emit('whiteboard-timer-error', { code: 'INVALID_DURATION', message: 'Cannot start timer with invalid duration.' });
            return;
        }
        const now = Date.now();
        clearRoomTimerHandle(ctx.roomName);
        state.status = 'running';
        state.remainingMs = startMs;
        state.endAtMs = now + startMs;
        state.generation += 1;
        state.updatedBy = ctx.userData.username || 'Anonymous';
        state.updatedAtMs = now;
        roomTimers.set(ctx.roomName, state);
        scheduleRoomTimerCompletion(io, ctx.roomName, state, startMs, isRoomEmpty);
        emitTimerState(io, ctx.roomName, state);
    });

    socket.on('whiteboard-timer-pause', (data) => {
        const ctx = getValidatedTimerContext(data);
        if (!ctx) return;
        if (!checkSocketRateLimit(socket.id, 'wb-timer', 10, 5_000)) {
            socket.emit('whiteboard-timer-error', { code: 'RATE_LIMITED', message: 'Too many timer actions. Please wait.' });
            return;
        }
        const state = roomTimers.get(ctx.roomName);
        if (!state || state.status !== 'running') {
            socket.emit('whiteboard-timer-error', { code: 'INVALID_STATE', message: 'Timer is not currently running.' });
            return;
        }
        const now = Date.now();
        const remaining = Math.max(0, state.endAtMs - now);
        if (remaining === 0) {
            completeRoomTimer(io, ctx.roomName, state.timerInstanceId, state.generation, state.endAtMs, isRoomEmpty);
            return;
        }
        clearRoomTimerHandle(ctx.roomName);
        state.status = 'paused';
        state.remainingMs = remaining;
        state.endAtMs = null;
        state.generation += 1;
        state.updatedBy = ctx.userData.username || 'Anonymous';
        state.updatedAtMs = now;
        emitTimerState(io, ctx.roomName, state);
    });

    socket.on('whiteboard-timer-resume', (data) => {
        const ctx = getValidatedTimerContext(data);
        if (!ctx) return;
        if (!checkSocketRateLimit(socket.id, 'wb-timer', 10, 5_000)) {
            socket.emit('whiteboard-timer-error', { code: 'RATE_LIMITED', message: 'Too many timer actions. Please wait.' });
            return;
        }
        const state = roomTimers.get(ctx.roomName);
        if (!state || state.status !== 'paused' || state.remainingMs <= 0) {
            socket.emit('whiteboard-timer-error', { code: 'INVALID_STATE', message: 'Timer is not paused or has no time remaining.' });
            return;
        }
        const now = Date.now();
        clearRoomTimerHandle(ctx.roomName);
        state.status = 'running';
        state.endAtMs = now + state.remainingMs;
        state.generation += 1;
        state.updatedBy = ctx.userData.username || 'Anonymous';
        state.updatedAtMs = now;
        scheduleRoomTimerCompletion(io, ctx.roomName, state, state.remainingMs, isRoomEmpty);
        emitTimerState(io, ctx.roomName, state);
    });

    socket.on('whiteboard-timer-reset', (data) => {
        const ctx = getValidatedTimerContext(data);
        if (!ctx) return;
        if (!checkSocketRateLimit(socket.id, 'wb-timer', 10, 5_000)) {
            socket.emit('whiteboard-timer-error', { code: 'RATE_LIMITED', message: 'Too many timer actions. Please wait.' });
            return;
        }
        clearRoomTimerHandle(ctx.roomName);
        const state = roomTimers.get(ctx.roomName) || createDefaultTimerState();
        state.status = 'idle';
        state.remainingMs = state.durationMs;
        state.endAtMs = null;
        state.generation += 1;
        state.updatedBy = ctx.userData.username || 'Anonymous';
        state.updatedAtMs = Date.now();
        roomTimers.set(ctx.roomName, state);
        emitTimerState(io, ctx.roomName, state);
    });

    // ─── Phase 6F-1: Ephemeral Emoji Reactions & Hand Raise ───────────────────
    socket.on('whiteboard-reaction', (data) => {
        if (!checkSocketRateLimit(socket.id, 'wb-reaction', 5, 3_000)) return;
        if (!data || typeof data !== 'object') return;
        const roomName = typeof data.roomName === 'string' ? data.roomName.trim().slice(0, MAX_NAME_LEN) : '';
        if (!roomName) return;
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;
        if (typeof data.reaction !== 'string' || !VALID_WB_REACTIONS.has(data.reaction)) return;

        socket.to(roomName).emit('whiteboard-remote-reaction', {
            id: `rxn_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
            roomName,
            reaction: data.reaction,
            username: String(userData.username || 'Anonymous').slice(0, 50),
            color: userData.color || '#2563EB',
            timestamp: Date.now()
        });
    });

    socket.on('whiteboard-hand-raise', (data) => {
        if (!checkSocketRateLimit(socket.id, 'wb-hand-raise', 5, 3_000)) return;
        if (!data || typeof data !== 'object') return;
        const roomName = typeof data.roomName === 'string' ? data.roomName.trim().slice(0, MAX_NAME_LEN) : '';
        if (!roomName) return;
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;
        if (typeof data.raised !== 'boolean') return;

        const username = String(userData.username || 'Anonymous').slice(0, 50);
        const color = userData.color || '#2563EB';
        let map = roomRaisedHands.get(roomName);
        const currentlyRaised = Boolean(map && map.has(socket.id));
        if (data.raised === currentlyRaised) return;

        if (data.raised) {
            if (!map) {
                map = new Map();
                roomRaisedHands.set(roomName, map);
            }
            const raisedAt = Date.now();
            map.set(socket.id, { userId: socket.id, username, color, raisedAt });
            io.to(roomName).emit('whiteboard-remote-hand-raise', {
                roomName,
                userId: socket.id,
                username,
                color,
                raised: true,
                raisedAt
            });
        } else {
            map.delete(socket.id);
            if (map.size === 0) roomRaisedHands.delete(roomName);
            io.to(roomName).emit('whiteboard-remote-hand-raise', {
                roomName,
                userId: socket.id,
                username,
                color,
                raised: false,
                raisedAt: null
            });
        }
    });

    // ─── Phase 6G-1: Live Presentation Spotlight ──────────────────────────────
    socket.on('whiteboard-presentation-start', (data) => {
        if (!checkSocketRateLimit(socket.id, 'wb-present-start', 5, 5_000)) {
            return socket.emit('whiteboard-presentation-error', { code: 'RATE_LIMITED', message: 'Too many presentation start requests.' });
        }
        if (!data || typeof data !== 'object') return;
        const roomName = typeof data.roomName === 'string' ? data.roomName.trim().slice(0, MAX_NAME_LEN) : '';
        if (!roomName) return;
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        const frame = validatePresentationFramePayload(data);
        if (!frame) {
            return socket.emit('whiteboard-presentation-error', { code: 'INVALID_FRAME', message: 'Invalid presentation frame payload.' });
        }

        const existing = roomPresenters.get(roomName);
        if (existing) {
            if (existing.presenterId === socket.id) return;
            return socket.emit('whiteboard-presentation-error', {
                code: 'PRESENTATION_IN_PROGRESS',
                message: 'Another participant is already presenting.'
            });
        }

        const now = Date.now();
        const state = {
            presenterId: socket.id,
            username: String(userData.username || 'Anonymous').slice(0, 50),
            color: userData.color || '#2563EB',
            frameId: frame.frameId,
            frameIndex: frame.frameIndex,
            frameName: frame.frameName,
            startedAt: now,
            updatedAt: now
        };
        roomPresenters.set(roomName, state);
        io.to(roomName).emit('whiteboard-remote-presentation', toPublicPresentation(roomName, state));
    });

    socket.on('whiteboard-presentation-update', (data) => {
        if (!checkSocketRateLimit(socket.id, 'wb-present-update', 10, 2_000)) return;
        if (!data || typeof data !== 'object') return;
        const roomName = typeof data.roomName === 'string' ? data.roomName.trim().slice(0, MAX_NAME_LEN) : '';
        if (!roomName) return;
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        const existing = roomPresenters.get(roomName);
        if (!existing || existing.presenterId !== socket.id) return;

        const frame = validatePresentationFramePayload(data);
        if (!frame) return;

        if (
            existing.frameId === frame.frameId &&
            existing.frameIndex === frame.frameIndex &&
            existing.frameName === frame.frameName
        ) {
            return;
        }

        existing.frameId = frame.frameId;
        existing.frameIndex = frame.frameIndex;
        existing.frameName = frame.frameName;
        existing.updatedAt = Date.now();
        io.to(roomName).emit('whiteboard-remote-presentation', toPublicPresentation(roomName, existing));
    });

    socket.on('whiteboard-presentation-stop', (data) => {
        if (!checkSocketRateLimit(socket.id, 'wb-present-stop', 5, 5_000)) return;
        if (!data || typeof data !== 'object') return;
        const roomName = typeof data.roomName === 'string' ? data.roomName.trim().slice(0, MAX_NAME_LEN) : '';
        if (!roomName) return;
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        const existing = roomPresenters.get(roomName);
        if (!existing || existing.presenterId !== socket.id) return;

        roomPresenters.delete(roomName);
        io.to(roomName).emit('whiteboard-remote-presentation', {
            roomName,
            active: false,
            presenterId: socket.id
        });
    });
}

module.exports = {
    registerFacilitationHandlers,
    getInitialFacilitationState,
    cleanupFacilitationOnLeave,
    cleanupFacilitationOnDisconnect,
    stopPresenterForFrameRemoval,
    clearPresenterOnBoardClear,
    clearAllWhiteboardTimers
};
