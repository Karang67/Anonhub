/**
 * @file models/WhiteboardRoom.js
 * @description Mongoose schema for persistent multiplayer Whiteboard rooms.
 * Supports anonymous access with full real-time canvas state persistence.
 */

const mongoose = require('mongoose');
const { MAX_NAME_LEN } = require('../config/db');

const whiteboardCommentReplySchema = new mongoose.Schema({
    id: { type: String, required: true },
    text: { type: String, required: true, maxlength: 500 },
    author: { type: String, default: 'Anonymous', maxlength: 50 },
    authorToken: { type: String, default: '', maxlength: 120 },
    color: { type: String, default: '#2563EB', maxlength: 20 },
    createdAt: { type: Date, default: Date.now },
    editedAt: { type: Date, default: null }
}, { _id: false });

const whiteboardCommentSchema = new mongoose.Schema({
    id: { type: String, required: true },
    targetId: { type: String, default: null },
    x: { type: Number, required: true },
    y: { type: Number, required: true },
    text: { type: String, required: true, maxlength: 1000 },
    author: { type: String, default: 'Anonymous', maxlength: 50 },
    authorToken: { type: String, default: '', maxlength: 120 },
    color: { type: String, default: '#2563EB', maxlength: 20 },
    createdAt: { type: Date, default: Date.now },
    editedAt: { type: Date, default: null },
    resolved: { type: Boolean, default: false },
    resolvedBy: { type: String, default: null, maxlength: 50 },
    resolvedAt: { type: Date, default: null },
    replies: { type: [whiteboardCommentReplySchema], default: [] },
    reactions: {
        thumbsUp: { type: [String], default: [] },
        heart: { type: [String], default: [] },
        check: { type: [String], default: [] }
    }
}, { _id: false });

const whiteboardRoomSchema = new mongoose.Schema({
    name: { type: String, required: true, unique: true, trim: true, maxlength: MAX_NAME_LEN },
    snapshot: { type: String, default: '{}' },
    revision: { type: Number, default: 0 },
    comments: { type: [whiteboardCommentSchema], default: [] },
    status: { type: String, enum: ['active', 'inactive'], default: 'active', index: true },
    createdAt: { type: Date, default: Date.now },
    lastActivityAt: { type: Date, default: Date.now, index: true },
    storageUsed: { type: Number, default: 0 },
    pollCount: { type: Number, default: 0, min: 0 }
});

const MAX_COMMENTS_PER_ROOM = 500;
const MAX_REPLIES_PER_COMMENT = 100;

whiteboardRoomSchema.index({ status: 1, lastActivityAt: 1 });

const WhiteboardRoom = mongoose.model('WhiteboardRoom', whiteboardRoomSchema);
WhiteboardRoom.MAX_COMMENTS_PER_ROOM = MAX_COMMENTS_PER_ROOM;
WhiteboardRoom.MAX_REPLIES_PER_COMMENT = MAX_REPLIES_PER_COMMENT;

module.exports = WhiteboardRoom;
