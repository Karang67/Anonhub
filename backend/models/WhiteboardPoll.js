/**
 * @file models/WhiteboardPoll.js
 * @description Separate MongoDB collection for Collaborative Whiteboard Polls (Phase 6E).
 * Completely independent from ProjectRoom polls. Stores server-hashed room-scoped
 * voterKey and creatorTokenHash only — never raw tokens, socket IDs, or IP addresses.
 */

const mongoose = require('mongoose');
const { MAX_NAME_LEN } = require('../config/db');

const whiteboardPollOptionSchema = new mongoose.Schema({
    id: { type: String, required: true, maxlength: 40 },
    text: { type: String, required: true, trim: true, maxlength: 100 }
}, { _id: false });

const whiteboardPollVoteSchema = new mongoose.Schema({
    voterKey: { type: String, required: true, maxlength: 80 },
    optionIds: { type: [String], default: [] },
    votedAt: { type: Date, default: Date.now }
}, { _id: false });

const whiteboardPollSchema = new mongoose.Schema({
    pollId: { type: String, required: true, unique: true, maxlength: 80 },
    roomName: { type: String, required: true, trim: true, maxlength: MAX_NAME_LEN },
    question: { type: String, required: true, trim: true, minlength: 1, maxlength: 240 },
    options: {
        type: [whiteboardPollOptionSchema],
        required: true,
        validate: {
            validator(arr) {
                if (!Array.isArray(arr) || arr.length < 2 || arr.length > 8) return false;
                const ids = new Set(arr.map((o) => o && o.id));
                return ids.size === arr.length;
            },
            message: 'Poll must have between 2 and 8 options with unique IDs.'
        }
    },
    allowMultiple: { type: Boolean, default: false },
    status: { type: String, enum: ['open', 'closed'], default: 'open' },
    createdBy: { type: String, default: 'Anonymous', trim: true, maxlength: 50 },
    creatorTokenHash: { type: String, required: true, maxlength: 80 },
    votes: { type: [whiteboardPollVoteSchema], default: [] },
    expiresAt: { type: Date, default: null }
}, {
    timestamps: true
});

whiteboardPollSchema.index({ roomName: 1, createdAt: -1 });

module.exports = mongoose.model('WhiteboardPoll', whiteboardPollSchema);
