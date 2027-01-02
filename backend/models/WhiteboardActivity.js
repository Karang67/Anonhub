/**
 * @file models/WhiteboardActivity.js
 * @description Separate MongoDB collection for whiteboard Activity History & Audit Trail (Phase 5E).
 * Stores ONLY safe, bounded, anonymous summaries — never socket.id, IP addresses,
 * authorToken, creatorToken, authentication secrets, or raw canvas snapshots.
 *
 * TTL Retention: 30 days (expireAfterSeconds: 2592000).
 * Note: MongoDB TTL cleanup runs asynchronously in the background and is not an exact
 * deletion deadline or a strict per-room document count cap.
 */

const mongoose = require('mongoose');
const { MAX_NAME_LEN } = require('../config/db');

const VALID_ACTION_TYPES = [
    // Room
    'user_joined',
    'user_left',
    // Objects
    'object_created',
    'object_modified',
    'object_deleted',
    'object_reordered',
    'objects_grouped',
    'objects_ungrouped',
    'object_locked',
    'object_unlocked',
    'batch_operation',
    // Frames
    'frame_created',
    'frame_updated',
    'frame_deleted',
    // Comments
    'comment_added',
    'comment_edited',
    'comment_replied',
    'reply_edited',
    'reply_deleted',
    'comment_deleted',
    'comment_resolved',
    'comment_reopened',
    'reaction_toggled',
    // Board & Version History
    'board_cleared',
    'board_updated',
    'version_checkpoint',
    'version_restored',
    // Polls (Phase 6E — never log individual votes)
    'poll_created',
    'poll_closed',
    'poll_reopened',
    'poll_deleted'
];

const VALID_TARGET_TYPES = [
    'room',
    'object',
    'frame',
    'comment',
    'version',
    'board',
    'poll'
];

const whiteboardActivitySchema = new mongoose.Schema({
    roomName: { type: String, required: true, trim: true, maxlength: MAX_NAME_LEN },
    activityId: { type: String, required: true, unique: true, maxlength: 80 },
    actorName: { type: String, required: true, default: 'Anonymous', trim: true, maxlength: 50 },
    actorColor: { type: String, default: '#2563EB', maxlength: 20 },
    actionType: { type: String, required: true, enum: VALID_ACTION_TYPES },
    targetId: { type: String, default: null, maxlength: 100 },
    targetType: { type: String, enum: VALID_TARGET_TYPES, default: 'object' },
    description: { type: String, required: true, maxlength: 200 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, default: Date.now }
});

// Compound indexes for newest-first cursor pagination & filtered queries
whiteboardActivitySchema.index({ roomName: 1, createdAt: -1, activityId: -1 });
whiteboardActivitySchema.index({ roomName: 1, actionType: 1, createdAt: -1, activityId: -1 });
whiteboardActivitySchema.index({ roomName: 1, actorName: 1, createdAt: -1, activityId: -1 });

// 30-day asynchronous TTL retention index
whiteboardActivitySchema.index({ createdAt: 1 }, { expireAfterSeconds: 2592000 });

const WhiteboardActivity = mongoose.model('WhiteboardActivity', whiteboardActivitySchema);
WhiteboardActivity.VALID_ACTION_TYPES = VALID_ACTION_TYPES;
WhiteboardActivity.VALID_TARGET_TYPES = VALID_TARGET_TYPES;

module.exports = WhiteboardActivity;
