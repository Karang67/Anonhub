/**
 * @file sockets/whiteboard/pollHandlers.js
 * @description Extracted Phase 6E Collaborative Poll Socket.IO handlers (F-04-1).
 * Pure behavior-preserving extraction from backend/sockets/whiteboardSocket.js.
 * Does NOT import whiteboardSocket.js (zero circular dependencies).
 */

const crypto = require('crypto');
const WhiteboardRoom = require('../../models/WhiteboardRoom');
const WhiteboardPoll = require('../../models/WhiteboardPoll');
const { recordActivity } = require('../whiteboardActivity');
const { MAX_NAME_LEN } = require('../../config/db');
const { log } = require('../../utils/logger');

// ─── Phase 6E Collaborative Poll Constants & Shared Process State ────────────
const MAX_POLLS_PER_ROOM = 20;
// Module-scoped so ALL socket registrations share the exact same in-flight reservation counter
const inFlightPollCreates = new Map(); // roomName -> count of active reservations in this process

const VALID_POLL_EXPIRATIONS_MS = new Set([
    5 * 60_000,       // 5 minutes
    15 * 60_000,      // 15 minutes
    60 * 60_000,      // 1 hour
    24 * 60 * 60_000  // 24 hours
]);

function hashPollIdentity(roomName, sessionToken) {
    return crypto.createHash('sha256').update(`${roomName}:${sessionToken}`).digest('hex');
}

function getPollEffectiveStatus(poll, now = Date.now()) {
    if (!poll) return 'closed';
    if (poll.status === 'closed') return 'closed';
    if (poll.expiresAt && new Date(poll.expiresAt).getTime() <= now) return 'expired';
    return 'open';
}

function sanitizePoll(doc, now = Date.now()) {
    if (!doc) return null;
    const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
    const votes = Array.isArray(obj.votes) ? obj.votes : [];
    const counts = new Map();
    for (const v of votes) {
        if (!v || !Array.isArray(v.optionIds)) continue;
        const unique = new Set(v.optionIds);
        for (const oid of unique) {
            counts.set(oid, (counts.get(oid) || 0) + 1);
        }
    }
    const options = Array.isArray(obj.options)
        ? obj.options.map((o) => ({
            id: o.id,
            text: o.text,
            count: counts.get(o.id) || 0
        }))
        : [];
    return {
        pollId: obj.pollId,
        roomName: obj.roomName,
        question: obj.question,
        options,
        totalVoters: votes.length,
        allowMultiple: Boolean(obj.allowMultiple),
        status: getPollEffectiveStatus(obj, now),
        createdBy: obj.createdBy || 'Anonymous',
        createdAt: obj.createdAt || null,
        updatedAt: obj.updatedAt || null,
        expiresAt: obj.expiresAt || null
    };
}

async function reservePollCapacity(roomName) {
    const tryReserve = () => WhiteboardRoom.findOneAndUpdate(
        {
            name: roomName,
            $or: [{ pollCount: { $lt: MAX_POLLS_PER_ROOM } }, { pollCount: { $exists: false } }]
        },
        { $inc: { pollCount: 1 }, $set: { lastActivityAt: new Date() } },
        { new: true }
    ).lean();

    let reservation = await tryReserve();
    if (reservation) return true;

    // Crash-consistency reconciliation: ONLY reconcile when zero other creates are in-flight in this process,
    // so concurrent reservations waiting on WhiteboardPoll.create() can never cause a premature reset.
    if ((inFlightPollCreates.get(roomName) || 0) > 1) return false;
    const actualCount = await WhiteboardPoll.countDocuments({ roomName });
    if (actualCount >= MAX_POLLS_PER_ROOM) return false;

    await WhiteboardRoom.updateOne(
        { name: roomName, pollCount: { $gte: MAX_POLLS_PER_ROOM } },
        { $set: { pollCount: actualCount, lastActivityAt: new Date() } }
    );
    reservation = await tryReserve();
    return Boolean(reservation);
}

/**
 * Registers all Phase 6E collaborative poll Socket.IO handlers on `socket`.
 * @param {import('socket.io').Socket} socket
 * @param {{ io: import('socket.io').Server, activeUsers: Map, checkSocketRateLimit: Function }} deps
 */
function registerPollHandlers(socket, { io, activeUsers, checkSocketRateLimit }) {
    const emitPollError = (code, message) => {
        socket.emit('whiteboard-poll-error', { code, message });
    };

    const getBoundSessionToken = () => {
        const tok = socket.data && typeof socket.data.wbSessionToken === 'string'
            ? socket.data.wbSessionToken.trim()
            : '';
        return tok.length >= 8 && tok.length <= 120 ? tok : null;
    };

    socket.on('whiteboard-poll-get', async (data) => {
        if (!checkSocketRateLimit(socket.id, 'wb-poll-get', 15, 10_000)) {
            return emitPollError('RATE_LIMITED', 'Too many poll requests. Please wait a moment.');
        }
        const roomName = typeof data?.roomName === 'string' ? data.roomName.trim().slice(0, MAX_NAME_LEN) : '';
        if (!roomName) return emitPollError('INVALID_ROOM', 'Invalid room name.');
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) {
            return emitPollError('NOT_IN_ROOM', 'You must join this whiteboard room first.');
        }
        try {
            const now = Date.now();
            const docs = await WhiteboardPoll.find({ roomName })
                .sort({ createdAt: -1 })
                .limit(MAX_POLLS_PER_ROOM)
                .lean();
            socket.emit('whiteboard-poll-list', {
                roomName,
                polls: docs.map((d) => sanitizePoll(d, now)).filter(Boolean)
            });
        } catch (err) {
            log('error', `[WHITEBOARD-POLL] Failed listing polls in "${roomName}":`, err);
            emitPollError('INTERNAL_ERROR', 'Unable to load polls.');
        }
    });

    socket.on('whiteboard-poll-create', async (data) => {
        // Rate-limit first so malformed request floods cannot bypass protection
        if (!checkSocketRateLimit(socket.id, 'wb-poll-create', 5, 30_000)) {
            return emitPollError('RATE_LIMITED', 'Too many polls created. Please wait before creating another.');
        }
        const sessionToken = getBoundSessionToken();
        if (!sessionToken) {
            return emitPollError('UNAUTHORIZED', 'Valid anonymous session token is required for poll operations.');
        }
        const roomName = typeof data?.roomName === 'string' ? data.roomName.trim().slice(0, MAX_NAME_LEN) : '';
        if (!roomName) return emitPollError('INVALID_ROOM', 'Invalid room name.');
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) {
            return emitPollError('NOT_IN_ROOM', 'You must join this whiteboard room first.');
        }

        if (typeof data?.question !== 'string') {
            return emitPollError('INVALID_QUESTION', 'Poll question must be text.');
        }
        const question = data.question.trim();
        if (!question || question.length > 240) {
            return emitPollError('INVALID_QUESTION', 'Poll question must be 1 to 240 characters.');
        }

        if (!Array.isArray(data?.options) || data.options.length < 2 || data.options.length > 8) {
            return emitPollError('INVALID_OPTIONS', 'Poll must have between 2 and 8 options.');
        }
        const options = [];
        const seenOptionIds = new Set();
        for (let i = 0; i < data.options.length; i++) {
            const rawOpt = data.options[i];
            const text = typeof rawOpt === 'string'
                ? rawOpt.trim()
                : (typeof rawOpt?.text === 'string' ? rawOpt.text.trim() : '');
            if (!text || text.length > 100) {
                return emitPollError('INVALID_OPTIONS', 'Each option must be 1 to 100 characters.');
            }
            const optId = (rawOpt && typeof rawOpt === 'object' && typeof rawOpt.id === 'string' && rawOpt.id.trim())
                ? rawOpt.id.trim().slice(0, 40)
                : `opt_${crypto.randomBytes(4).toString('hex')}`;
            if (seenOptionIds.has(optId)) {
                return emitPollError('INVALID_OPTIONS', 'Option IDs must be unique.');
            }
            seenOptionIds.add(optId);
            options.push({ id: optId, text });
        }

        if (typeof data?.allowMultiple !== 'boolean') {
            return emitPollError('INVALID_POLL', 'allowMultiple must be a boolean.');
        }
        const allowMultiple = data.allowMultiple;

        let expiresAt = null;
        if (data?.expiresInMs !== null && data?.expiresInMs !== undefined) {
            if (typeof data.expiresInMs !== 'number' || !VALID_POLL_EXPIRATIONS_MS.has(data.expiresInMs)) {
                return emitPollError('INVALID_POLL', 'Unsupported poll expiration duration.');
            }
            expiresAt = new Date(Date.now() + data.expiresInMs);
        }

        // Ensure room exists without touching snapshot/revision, then atomically reserve poll capacity
        let reserved = false;
        try {
            try {
                await WhiteboardRoom.updateOne(
                    { name: roomName },
                    { $setOnInsert: { name: roomName, snapshot: '{}', revision: 0, comments: [], pollCount: 0 } },
                    { upsert: true }
                );
            } catch (upsertErr) {
                if (upsertErr?.code !== 11000) throw upsertErr;
            }

            inFlightPollCreates.set(roomName, (inFlightPollCreates.get(roomName) || 0) + 1);
            reserved = await reservePollCapacity(roomName);
            if (!reserved) {
                return emitPollError('POLL_LIMIT_REACHED', `This room already has the maximum of ${MAX_POLLS_PER_ROOM} polls.`);
            }

            const pollId = `wbp_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
            const creatorTokenHash = hashPollIdentity(roomName, sessionToken);
            const doc = await WhiteboardPoll.create({
                pollId,
                roomName,
                question,
                options,
                allowMultiple,
                status: 'open',
                createdBy: String(userData.username || 'Anonymous').slice(0, 50),
                creatorTokenHash,
                votes: [],
                expiresAt
            });

            io.to(roomName).emit('whiteboard-poll-created', {
                roomName,
                poll: sanitizePoll(doc)
            });
            recordActivity(io, roomName, userData, {
                actionType: 'poll_created',
                targetId: pollId,
                targetType: 'poll',
                description: `Created poll: "${question.slice(0, 60)}"`
            });
        } catch (err) {
            if (reserved) {
                try {
                    await WhiteboardRoom.updateOne(
                        { name: roomName, pollCount: { $gt: 0 } },
                        { $inc: { pollCount: -1 } }
                    );
                } catch (_) {}
            }
            log('error', `[WHITEBOARD-POLL] Failed creating poll in "${roomName}":`, err);
            emitPollError('INTERNAL_ERROR', 'Unable to create poll.');
        } finally {
            const left = (inFlightPollCreates.get(roomName) || 1) - 1;
            if (left <= 0) inFlightPollCreates.delete(roomName);
            else inFlightPollCreates.set(roomName, left);
        }
    });

    socket.on('whiteboard-poll-vote', async (data) => {
        if (!checkSocketRateLimit(socket.id, 'wb-poll-vote', 20, 5_000)) {
            return emitPollError('RATE_LIMITED', 'Too many vote requests. Please wait a moment.');
        }
        const roomName = typeof data?.roomName === 'string' ? data.roomName.trim().slice(0, MAX_NAME_LEN) : '';
        if (!roomName) return emitPollError('INVALID_ROOM', 'Invalid room name.');
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) {
            return emitPollError('NOT_IN_ROOM', 'You must join this whiteboard room first.');
        }
        const pollId = typeof data?.pollId === 'string' ? data.pollId.trim().slice(0, 80) : '';
        if (!pollId) return emitPollError('INVALID_POLL', 'Invalid poll ID.');

        if (!Array.isArray(data?.optionIds) || data.optionIds.length === 0) {
            return emitPollError('INVALID_VOTE', 'Please select at least one option.');
        }
        const seen = new Set();
        const optionIds = [];
        for (const oid of data.optionIds) {
            if (typeof oid !== 'string' || !oid.trim()) {
                return emitPollError('INVALID_VOTE', 'Invalid option ID.');
            }
            const clean = oid.trim().slice(0, 40);
            if (seen.has(clean)) {
                return emitPollError('INVALID_VOTE', 'Duplicate options are not allowed.');
            }
            seen.add(clean);
            optionIds.push(clean);
        }

        const sessionToken = getBoundSessionToken();
        if (!sessionToken) {
            return emitPollError('UNAUTHORIZED', 'Valid anonymous session token is required for voting.');
        }
        const voterKey = hashPollIdentity(roomName, sessionToken);
        const now = new Date();
        const nowMs = now.getTime();

        try {
            // Single-choice vs multi-choice enforcement is validated in the atomic query filter
            const filter = {
                pollId,
                roomName,
                status: 'open',
                $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
                'options.id': { $all: optionIds }
            };
            if (optionIds.length > 1) {
                filter.allowMultiple = true;
            }

            // Atomic update pipeline: replaces this voterKey's vote or appends if absent (zero duplicate votes)
            const updated = await WhiteboardPoll.findOneAndUpdate(
                filter,
                [
                    {
                        $set: {
                            votes: {
                                $concatArrays: [
                                    {
                                        $filter: {
                                            input: { $ifNull: ['$votes', []] },
                                            as: 'v',
                                            cond: { $ne: ['$$v.voterKey', voterKey] }
                                        }
                                    },
                                    [{ voterKey, optionIds, votedAt: now }]
                                ]
                            },
                            updatedAt: now
                        }
                    }
                ],
                { new: true }
            ).lean();

            if (!updated) {
                const existing = await WhiteboardPoll.findOne({ pollId, roomName }).select('status expiresAt allowMultiple options').lean();
                if (!existing) return emitPollError('POLL_NOT_FOUND', 'Poll not found.');
                const eff = getPollEffectiveStatus(existing, nowMs);
                if (eff === 'closed') return emitPollError('POLL_CLOSED', 'This poll is closed.');
                if (eff === 'expired') return emitPollError('POLL_EXPIRED', 'This poll has expired.');
                if (!existing.allowMultiple && optionIds.length > 1) {
                    return emitPollError('INVALID_VOTE', 'Only one option may be selected for this poll.');
                }
                return emitPollError('INVALID_VOTE', 'Selected option is not valid for this poll.');
            }

            io.to(roomName).emit('whiteboard-poll-updated', {
                roomName,
                poll: sanitizePoll(updated, nowMs)
            });
        } catch (err) {
            log('error', `[WHITEBOARD-POLL] Failed voting in "${roomName}":`, err);
            emitPollError('INTERNAL_ERROR', 'Unable to record vote.');
        }
    });

    socket.on('whiteboard-poll-set-status', async (data) => {
        if (!checkSocketRateLimit(socket.id, 'wb-poll-status', 10, 5_000)) {
            return emitPollError('RATE_LIMITED', 'Too many poll status updates.');
        }
        const roomName = typeof data?.roomName === 'string' ? data.roomName.trim().slice(0, MAX_NAME_LEN) : '';
        if (!roomName) return emitPollError('INVALID_ROOM', 'Invalid room name.');
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) {
            return emitPollError('NOT_IN_ROOM', 'You must join this whiteboard room first.');
        }
        const pollId = typeof data?.pollId === 'string' ? data.pollId.trim().slice(0, 80) : '';
        if (!pollId) return emitPollError('INVALID_POLL', 'Invalid poll ID.');
        const nextStatus = data?.status;
        if (nextStatus !== 'open' && nextStatus !== 'closed') {
            return emitPollError('INVALID_POLL', 'Status must be "open" or "closed".');
        }

        const now = new Date();
        const nowMs = now.getTime();
        try {
            const filter = nextStatus === 'closed'
                ? { pollId, roomName, status: 'open' }
                : {
                    pollId,
                    roomName,
                    status: 'closed',
                    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }]
                };
            const updated = await WhiteboardPoll.findOneAndUpdate(
                filter,
                { $set: { status: nextStatus, updatedAt: now } },
                { new: true }
            ).lean();

            if (!updated) {
                const existing = await WhiteboardPoll.findOne({ pollId, roomName }).select('status expiresAt').lean();
                if (!existing) return emitPollError('POLL_NOT_FOUND', 'Poll not found.');
                if (nextStatus === 'open' && existing.expiresAt && new Date(existing.expiresAt).getTime() <= nowMs) {
                    return emitPollError('POLL_EXPIRED', 'Expired polls cannot be reopened.');
                }
                return; // Idempotent no-op if already in target status
            }

            io.to(roomName).emit('whiteboard-poll-updated', {
                roomName,
                poll: sanitizePoll(updated, nowMs)
            });
            recordActivity(io, roomName, userData, {
                actionType: nextStatus === 'closed' ? 'poll_closed' : 'poll_reopened',
                targetId: pollId,
                targetType: 'poll',
                description: nextStatus === 'closed' ? 'Closed a poll' : 'Reopened a poll'
            });
        } catch (err) {
            log('error', `[WHITEBOARD-POLL] Failed updating poll status in "${roomName}":`, err);
            emitPollError('INTERNAL_ERROR', 'Unable to update poll status.');
        }
    });

    socket.on('whiteboard-poll-delete', async (data) => {
        if (!checkSocketRateLimit(socket.id, 'wb-poll-delete', 10, 10_000)) {
            return emitPollError('RATE_LIMITED', 'Too many poll delete requests.');
        }
        const roomName = typeof data?.roomName === 'string' ? data.roomName.trim().slice(0, MAX_NAME_LEN) : '';
        if (!roomName) return emitPollError('INVALID_ROOM', 'Invalid room name.');
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) {
            return emitPollError('NOT_IN_ROOM', 'You must join this whiteboard room first.');
        }
        const pollId = typeof data?.pollId === 'string' ? data.pollId.trim().slice(0, 80) : '';
        if (!pollId) return emitPollError('INVALID_POLL', 'Invalid poll ID.');

        const sessionToken = getBoundSessionToken();
        if (!sessionToken) {
            return emitPollError('UNAUTHORIZED', 'Valid anonymous session token is required to delete a poll.');
        }
        const creatorTokenHash = hashPollIdentity(roomName, sessionToken);
        try {
            const deleted = await WhiteboardPoll.findOneAndDelete({ pollId, roomName, creatorTokenHash }).lean();
            if (!deleted) {
                const exists = await WhiteboardPoll.exists({ pollId, roomName });
                if (!exists) return emitPollError('POLL_NOT_FOUND', 'Poll not found.');
                return emitPollError('NOT_POLL_CREATOR', 'Only the poll creator can delete this poll.');
            }

            await WhiteboardRoom.updateOne(
                { name: roomName, pollCount: { $gt: 0 } },
                { $inc: { pollCount: -1 }, $set: { lastActivityAt: new Date() } }
            );

            io.to(roomName).emit('whiteboard-poll-deleted', { roomName, pollId });
            recordActivity(io, roomName, userData, {
                actionType: 'poll_deleted',
                targetId: pollId,
                targetType: 'poll',
                description: 'Deleted a poll'
            });
        } catch (err) {
            log('error', `[WHITEBOARD-POLL] Failed deleting poll in "${roomName}":`, err);
            emitPollError('INTERNAL_ERROR', 'Unable to delete poll.');
        }
    });
}

module.exports = {
    registerPollHandlers,
    sanitizePoll,
    getPollEffectiveStatus,
    hashPollIdentity,
    reservePollCapacity,
    MAX_POLLS_PER_ROOM,
    VALID_POLL_EXPIRATIONS_MS
};
