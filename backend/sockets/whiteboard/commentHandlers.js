/**
 * @file sockets/whiteboard/commentHandlers.js
 * @description Extracted whiteboard comment & reply Socket.IO handlers (F-04-2).
 * Pure behavior-preserving extraction from backend/sockets/whiteboardSocket.js.
 * Preserves Phase 6D-1/6D-2/6D-3, Phase 6I-1 atomic storage limits, Phase 6I-2 error events,
 * and F-05 per-comment resolve/reopen serialization.
 * Does NOT import whiteboardSocket.js (zero circular dependencies).
 */

const WhiteboardRoom = require('../../models/WhiteboardRoom');
const { recordActivity } = require('../whiteboardActivity');
const { MAX_NAME_LEN } = require('../../config/db');
const { log } = require('../../utils/logger');

const MAX_COMMENTS_PER_ROOM = WhiteboardRoom.MAX_COMMENTS_PER_ROOM || 500;
const MAX_REPLIES_PER_COMMENT = WhiteboardRoom.MAX_REPLIES_PER_COMMENT || 100;
const VALID_REACTIONS = new Set(['thumbsUp', 'heart', 'check']);

// Module-scoped so ALL socket registrations share the exact same per-comment serialization queue.
// Single-process guarantee only; multi-instance scaling would require a schema sequence or distributed lock.
const commentResolveLocks = new Map(); // `${roomName}:${commentId}` -> Promise (F-05 per-comment broadcast ordering)

async function withCommentResolveLock(roomName, commentId, fn) {
    const key = `${roomName}:${commentId}`;
    const prev = commentResolveLocks.get(key) || Promise.resolve();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const tail = prev.then(() => gate);
    commentResolveLocks.set(key, tail);
    await prev;
    try {
        return await fn();
    } finally {
        release();
        if (commentResolveLocks.get(key) === tail) {
            commentResolveLocks.delete(key);
        }
    }
}

function sanitizeReply(r) {
    if (!r) return null;
    const obj = typeof r.toObject === 'function' ? r.toObject() : r;
    return {
        id: obj.id || '',
        text: obj.text || '',
        author: obj.author || 'Anonymous',
        color: obj.color || '#2563EB',
        createdAt: obj.createdAt || null,
        editedAt: obj.editedAt || null
    };
}

function sanitizeComment(c) {
    if (!c) return null;
    const obj = typeof c.toObject === 'function' ? c.toObject() : { ...c };
    const safeReplies = Array.isArray(obj.replies) ? obj.replies.map(sanitizeReply).filter(Boolean) : [];
    return {
        id: obj.id,
        targetId: obj.targetId || null,
        x: obj.x,
        y: obj.y,
        text: obj.text,
        author: obj.author || 'Anonymous',
        color: obj.color || '#2563EB',
        createdAt: obj.createdAt || null,
        editedAt: obj.editedAt || null,
        resolved: Boolean(obj.resolved),
        resolvedBy: obj.resolved ? (obj.resolvedBy || null) : null,
        resolvedAt: obj.resolved ? (obj.resolvedAt || null) : null,
        replies: safeReplies,
        reactions: {
            thumbsUp: Array.isArray(obj.reactions?.thumbsUp) ? [...new Set(obj.reactions.thumbsUp)] : [],
            heart: Array.isArray(obj.reactions?.heart) ? [...new Set(obj.reactions.heart)] : [],
            check: Array.isArray(obj.reactions?.check) ? [...new Set(obj.reactions.check)] : []
        }
    };
}

/**
 * Registers all whiteboard comment & reply Socket.IO handlers on `socket`.
 * @param {import('socket.io').Socket} socket
 * @param {{ io: import('socket.io').Server, activeUsers: Map, checkSocketRateLimit: Function }} deps
 */
function registerCommentHandlers(socket, { io, activeUsers, checkSocketRateLimit }) {
    // ─── Comments & Reactions (Persisted Separately from Canvas Snapshot) ─────
    socket.on('whiteboard-comment-add', async (data) => {
        if (!data || !data.roomName || !data.comment) return;
        if (!checkSocketRateLimit(socket.id, 'whiteboard-comment', 20, 5_000)) return;
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        if (typeof data.comment.text !== 'string') return;
        const rawText = data.comment.text.trim();
        if (!rawText || rawText.length > 1000) return;
        const text = rawText;
        const id = typeof data.comment.id === 'string' && data.comment.id.trim()
            ? data.comment.id.trim().slice(0, 80)
            : `cmt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        const x = Number(data.comment.x);
        const y = Number(data.comment.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;

        const commentDoc = {
            id,
            targetId: data.comment.targetId ? String(data.comment.targetId).slice(0, 100) : null,
            x,
            y,
            text,
            author: userData.username || 'Anonymous',
            authorToken: String(data.authorToken || socket.id).slice(0, 120),
            color: userData.color || '#2563EB',
            createdAt: new Date(),
            replies: [],
            reactions: { thumbsUp: [], heart: [], check: [] }
        };

        try {
            // Ensure room document exists safely without modifying snapshot/revision
            try {
                await WhiteboardRoom.updateOne(
                    { name: roomName },
                    { $setOnInsert: { name: roomName, snapshot: '{}', revision: 0, comments: [] } },
                    { upsert: true }
                );
            } catch (upsertErr) {
                if (upsertErr?.code !== 11000) throw upsertErr;
            }

            // Atomic duplicate-comment-ID & room comment-cap guard (prevents concurrent race insertions)
            const res = await WhiteboardRoom.updateOne(
                {
                    name: roomName,
                    'comments.id': { $ne: id },
                    [`comments.${MAX_COMMENTS_PER_ROOM - 1}`]: { $exists: false }
                },
                { $push: { comments: commentDoc }, $set: { lastActivityAt: new Date() } }
            );
            if (!res.modifiedCount) {
                const roomCheck = await WhiteboardRoom.findOne({
                    name: roomName,
                    [`comments.${MAX_COMMENTS_PER_ROOM - 1}`]: { $exists: true }
                }).select('_id').lean();
                if (roomCheck) {
                    socket.emit('whiteboard-comment-error', {
                        code: 'COMMENT_LIMIT_REACHED',
                        message: `This room has reached the maximum of ${MAX_COMMENTS_PER_ROOM} comments.`
                    });
                }
                return;
            }

            io.to(roomName).emit('whiteboard-comment-added', {
                roomName,
                comment: sanitizeComment(commentDoc),
                senderId: socket.id
            });
            recordActivity(io, roomName, userData, {
                actionType: 'comment_added',
                targetId: id,
                targetType: 'comment',
                description: `Added comment: "${text.slice(0, 60)}"`
            });
        } catch (err) {
            log('error', `[WHITEBOARD] Failed adding comment in "${roomName}":`, err);
        }
    });

    socket.on('whiteboard-comment-edit', async (data) => {
        if (!data || !data.roomName || !data.commentId) return;
        if (!checkSocketRateLimit(socket.id, 'whiteboard-comment', 20, 5_000)) return;
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        const authorToken = typeof data.authorToken === 'string' ? data.authorToken.trim().slice(0, 120) : '';
        if (!authorToken) return;
        if (typeof data.text !== 'string') return;
        const text = data.text.trim();
        if (!text || text.length > 1000) return;

        const commentId = String(data.commentId).slice(0, 80);
        const editedAt = new Date();
        try {
            const updated = await WhiteboardRoom.findOneAndUpdate(
                {
                    name: roomName,
                    comments: { $elemMatch: { id: commentId, authorToken } }
                },
                {
                    $set: {
                        'comments.$.text': text,
                        'comments.$.editedAt': editedAt,
                        lastActivityAt: editedAt
                    }
                },
                { new: true, projection: { comments: 1 } }
            ).lean();
            if (!updated) return;
            const cmt = (updated.comments || []).find((c) => c.id === commentId);
            if (!cmt) return;

            io.to(roomName).emit('whiteboard-comment-edited', {
                roomName,
                comment: sanitizeComment(cmt)
            });
            recordActivity(io, roomName, userData, {
                actionType: 'comment_edited',
                targetId: commentId,
                targetType: 'comment',
                description: 'Edited a comment'
            });
        } catch (err) {
            log('error', `[WHITEBOARD] Failed editing comment in "${roomName}":`, err);
        }
    });

    socket.on('whiteboard-comment-reply', async (data) => {
        if (!data || !data.roomName || !data.commentId || !data.reply) return;
        if (!checkSocketRateLimit(socket.id, 'whiteboard-comment', 20, 5_000)) return;
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        if (typeof data.reply.text !== 'string') return;
        const text = data.reply.text.trim();
        if (!text || text.length > 500) return;
        const authorToken = typeof data.authorToken === 'string' && data.authorToken.trim()
            ? data.authorToken.trim().slice(0, 120)
            : '';
        const replyDoc = {
            id: typeof data.reply.id === 'string' && data.reply.id.trim()
                ? data.reply.id.trim().slice(0, 80)
                : `rep_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            text,
            author: userData.username || 'Anonymous',
            authorToken,
            color: userData.color || '#2563EB',
            createdAt: new Date(),
            editedAt: null
        };

        try {
            // Atomic parent existence & per-comment reply-cap guard
            const commentId = String(data.commentId).slice(0, 80);
            const res = await WhiteboardRoom.updateOne(
                {
                    name: roomName,
                    comments: {
                        $elemMatch: {
                            id: commentId,
                            [`replies.${MAX_REPLIES_PER_COMMENT - 1}`]: { $exists: false }
                        }
                    }
                },
                { $push: { 'comments.$.replies': replyDoc }, $set: { lastActivityAt: new Date() } }
            );
            if (!res.matchedCount) {
                const parentFull = await WhiteboardRoom.findOne({
                    name: roomName,
                    comments: {
                        $elemMatch: {
                            id: commentId,
                            [`replies.${MAX_REPLIES_PER_COMMENT - 1}`]: { $exists: true }
                        }
                    }
                }).select('_id').lean();
                if (parentFull) {
                    socket.emit('whiteboard-comment-error', {
                        code: 'REPLY_LIMIT_REACHED',
                        message: `This comment has reached the maximum of ${MAX_REPLIES_PER_COMMENT} replies.`
                    });
                }
                return;
            }
            io.to(roomName).emit('whiteboard-comment-replied', {
                roomName,
                commentId: String(data.commentId),
                reply: sanitizeReply(replyDoc)
            });
            recordActivity(io, roomName, userData, {
                actionType: 'comment_replied',
                targetId: String(data.commentId),
                targetType: 'comment',
                description: 'Replied to a comment'
            });
        } catch (err) {
            log('error', `[WHITEBOARD] Failed replying to comment in "${roomName}":`, err);
        }
    });

    socket.on('whiteboard-reply-edit', async (data) => {
        if (!data || !data.roomName || !data.commentId || !data.replyId) return;
        if (!checkSocketRateLimit(socket.id, 'whiteboard-comment', 20, 5_000)) return;
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        const authorToken = typeof data.authorToken === 'string' ? data.authorToken.trim().slice(0, 120) : '';
        if (!authorToken) return;
        if (typeof data.text !== 'string') return;
        const text = data.text.trim();
        if (!text || text.length > 500) return;

        const commentId = String(data.commentId).slice(0, 80);
        const replyId = String(data.replyId).slice(0, 80);
        const editedAt = new Date();
        try {
            // Atomic ownership check directly in the query filter (never relies on arrayFilters alone)
            const updated = await WhiteboardRoom.findOneAndUpdate(
                {
                    name: roomName,
                    comments: {
                        $elemMatch: {
                            id: commentId,
                            replies: { $elemMatch: { id: replyId, authorToken } }
                        }
                    }
                },
                {
                    $set: {
                        'comments.$[c].replies.$[r].text': text,
                        'comments.$[c].replies.$[r].editedAt': editedAt,
                        lastActivityAt: editedAt
                    }
                },
                {
                    arrayFilters: [
                        { 'c.id': commentId },
                        { 'r.id': replyId, 'r.authorToken': authorToken }
                    ],
                    new: true,
                    projection: { comments: 1 }
                }
            ).lean();
            if (!updated) return;
            const cmt = (updated.comments || []).find((c) => c.id === commentId);
            const rep = cmt?.replies?.find((r) => r.id === replyId);
            if (!rep) return;

            io.to(roomName).emit('whiteboard-reply-edited', {
                roomName,
                commentId,
                reply: sanitizeReply(rep)
            });
            recordActivity(io, roomName, userData, {
                actionType: 'reply_edited',
                targetId: commentId,
                targetType: 'comment',
                description: 'Edited a reply'
            });
        } catch (err) {
            log('error', `[WHITEBOARD] Failed editing reply in "${roomName}":`, err);
        }
    });

    socket.on('whiteboard-reply-delete', async (data) => {
        if (!data || !data.roomName || !data.commentId || !data.replyId) return;
        if (!checkSocketRateLimit(socket.id, 'whiteboard-comment', 20, 5_000)) return;
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        const authorToken = typeof data.authorToken === 'string' ? data.authorToken.trim().slice(0, 120) : '';
        if (!authorToken) return;

        const commentId = String(data.commentId).slice(0, 80);
        const replyId = String(data.replyId).slice(0, 80);
        try {
            const res = await WhiteboardRoom.updateOne(
                {
                    name: roomName,
                    comments: {
                        $elemMatch: {
                            id: commentId,
                            replies: { $elemMatch: { id: replyId, authorToken } }
                        }
                    }
                },
                {
                    $pull: { 'comments.$.replies': { id: replyId, authorToken } },
                    $set: { lastActivityAt: new Date() }
                }
            );
            if (!res.modifiedCount) return;

            io.to(roomName).emit('whiteboard-reply-deleted', {
                roomName,
                commentId,
                replyId
            });
            recordActivity(io, roomName, userData, {
                actionType: 'reply_deleted',
                targetId: commentId,
                targetType: 'comment',
                description: 'Deleted a reply'
            });
        } catch (err) {
            log('error', `[WHITEBOARD] Failed deleting reply in "${roomName}":`, err);
        }
    });

    socket.on('whiteboard-comment-react', async (data) => {
        if (!data || !data.roomName || !data.commentId || !VALID_REACTIONS.has(data.reaction)) return;
        if (!checkSocketRateLimit(socket.id, 'whiteboard-comment', 30, 5_000)) return;
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        // Server-derived actorKey prevents spoofing other participants' reactions
        const actorKey = String(userData.username || socket.id).slice(0, 60);
        const reaction = data.reaction;

        try {
            const roomDoc = await WhiteboardRoom.findOne({ name: roomName, 'comments.id': String(data.commentId) });
            if (!roomDoc) return;
            const cmt = roomDoc.comments.find((c) => c.id === String(data.commentId));
            if (!cmt) return;
            if (!cmt.reactions) cmt.reactions = { thumbsUp: [], heart: [], check: [] };
            const list = Array.isArray(cmt.reactions[reaction]) ? [...new Set(cmt.reactions[reaction])] : [];
            const idx = list.indexOf(actorKey);
            if (idx >= 0) list.splice(idx, 1);
            else list.push(actorKey);
            cmt.reactions[reaction] = list;
            roomDoc.lastActivityAt = new Date();
            await roomDoc.save();

            io.to(roomName).emit('whiteboard-comment-reacted', {
                roomName,
                commentId: String(data.commentId),
                reactions: {
                    thumbsUp: [...new Set(cmt.reactions.thumbsUp || [])],
                    heart: [...new Set(cmt.reactions.heart || [])],
                    check: [...new Set(cmt.reactions.check || [])]
                }
            });
            recordActivity(io, roomName, userData, {
                actionType: 'reaction_toggled',
                targetId: String(data.commentId),
                targetType: 'comment',
                description: `Reacted (${reaction}) to a comment`,
                metadata: { reaction }
            });
        } catch (err) {
            log('error', `[WHITEBOARD] Failed reacting to comment in "${roomName}":`, err);
        }
    });

    socket.on('whiteboard-comment-resolve', async (data) => {
        if (!data || !data.roomName || typeof data.commentId !== 'string') return;
        if (typeof data.resolved !== 'boolean') return;
        if (!checkSocketRateLimit(socket.id, 'whiteboard-comment', 20, 5_000)) return;
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        const commentId = data.commentId.trim().slice(0, 80);
        if (!commentId) return;

        const nextResolved = data.resolved;
        const actorName = String(userData.username || 'Anonymous').slice(0, 50);

        const filter = nextResolved
            ? {
                name: roomName,
                comments: { $elemMatch: { id: commentId, resolved: { $ne: true } } }
            }
            : {
                name: roomName,
                comments: { $elemMatch: { id: commentId, resolved: true } }
            };

        try {
            // F-05: Serialize resolve/reopen per (roomName, commentId) so DB commit order === broadcast order
            await withCommentResolveLock(roomName, commentId, async () => {
                const now = new Date();
                const update = nextResolved
                    ? {
                        $set: {
                            'comments.$.resolved': true,
                            'comments.$.resolvedBy': actorName,
                            'comments.$.resolvedAt': now,
                            lastActivityAt: now
                        }
                    }
                    : {
                        $set: {
                            'comments.$.resolved': false,
                            'comments.$.resolvedBy': null,
                            'comments.$.resolvedAt': null,
                            lastActivityAt: now
                        }
                    };

                const updated = await WhiteboardRoom.findOneAndUpdate(
                    filter,
                    update,
                    { new: true, projection: { comments: 1 } }
                ).lean();
                if (!updated) return;
                const cmt = (updated.comments || []).find((c) => c.id === commentId);
                if (!cmt) return;

                io.to(roomName).emit('whiteboard-comment-resolved', {
                    roomName,
                    comment: sanitizeComment(cmt)
                });
                recordActivity(io, roomName, userData, {
                    actionType: nextResolved ? 'comment_resolved' : 'comment_reopened',
                    targetId: commentId,
                    targetType: 'comment',
                    description: nextResolved ? 'Resolved a comment' : 'Reopened a comment'
                });
            });
        } catch (err) {
            log('error', `[WHITEBOARD] Failed resolving comment in "${roomName}":`, err);
        }
    });

    socket.on('whiteboard-comment-delete', async (data) => {
        if (!data || !data.roomName || !data.commentId) return;
        if (!checkSocketRateLimit(socket.id, 'whiteboard-comment', 20, 5_000)) return;
        const roomName = String(data.roomName).trim().slice(0, MAX_NAME_LEN);
        const userData = activeUsers.get(socket.id);
        if (!userData || !userData.rooms.has(roomName)) return;

        const authorToken = typeof data.authorToken === 'string' ? data.authorToken.slice(0, 120) : '';
        if (!authorToken) return;

        try {
            const res = await WhiteboardRoom.updateOne(
                {
                    name: roomName,
                    comments: { $elemMatch: { id: String(data.commentId), authorToken } }
                },
                {
                    $pull: { comments: { id: String(data.commentId), authorToken } },
                    lastActivityAt: new Date()
                }
            );
            if (res.modifiedCount > 0) {
                io.to(roomName).emit('whiteboard-comment-deleted', {
                    roomName,
                    commentId: String(data.commentId)
                });
                recordActivity(io, roomName, userData, {
                    actionType: 'comment_deleted',
                    targetId: String(data.commentId),
                    targetType: 'comment',
                    description: 'Deleted a comment'
                });
            }
        } catch (err) {
            log('error', `[WHITEBOARD] Failed deleting comment in "${roomName}":`, err);
        }
    });
}

module.exports = {
    registerCommentHandlers,
    sanitizeComment,
    sanitizeReply,
    withCommentResolveLock,
    MAX_COMMENTS_PER_ROOM,
    MAX_REPLIES_PER_COMMENT,
    VALID_REACTIONS
};
