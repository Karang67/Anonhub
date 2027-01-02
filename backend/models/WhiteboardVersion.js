/**
 * @file models/WhiteboardVersion.js
 * @description Separate capped MongoDB collection for whiteboard version snapshots (Phase 5D).
 * Supports automatic (max 10), manual named checkpoints (max 10), and safety snapshots (max 3).
 * List queries MUST exclude snapshotData to keep timeline retrieval lightweight.
 */

const mongoose = require('mongoose');
const { MAX_NAME_LEN } = require('../config/db');

const whiteboardVersionSchema = new mongoose.Schema({
    roomName: { type: String, required: true, trim: true, maxlength: MAX_NAME_LEN, index: true },
    versionId: { type: String, required: true, unique: true, maxlength: 80 },
    sequenceNumber: { type: Number, required: true, min: 1 },
    versionType: { type: String, enum: ['auto', 'manual', 'safety'], required: true },
    snapshotData: { type: String, required: true },
    snapshotHash: { type: String, required: true, maxlength: 64 },
    description: { type: String, default: '', maxlength: 160 },
    label: { type: String, default: '', maxlength: 60 },
    createdBy: { type: String, default: 'Anonymous', maxlength: 50 },
    snapshotSize: { type: Number, required: true, min: 0 },
    objectCount: { type: Number, default: 0, min: 0 },
    parentVersionId: { type: String, default: null },
    createdAt: { type: Date, default: Date.now, index: true }
});

whiteboardVersionSchema.index({ roomName: 1, sequenceNumber: -1 }, { unique: true });
whiteboardVersionSchema.index({ roomName: 1, versionType: 1, createdAt: -1 });

module.exports = mongoose.model('WhiteboardVersion', whiteboardVersionSchema);
