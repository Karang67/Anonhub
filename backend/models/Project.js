/**
 * @file models/Project.js
 * @description Mongoose schema for collaborative project rooms.
 * Access key is stored as a bcrypt hash.
 * Includes lifecycle fields: createdAt, lastActivityAt, status, storageUsed.
 */

const mongoose = require('mongoose');
const { MAX_NAME_LEN } = require('../config/db');

const projectSchema = new mongoose.Schema({
    name: { type: String, required: true, unique: true, trim: true, maxlength: MAX_NAME_LEN },
    accessKey: { type: String, required: true },   // bcrypt hash
    ownerKey: { type: String },                    // bcrypt hash for dedicated owner key
    ownerToken: { type: String },
    content: { type: String, default: '' },
    whiteboard: { type: String, default: '{}' },
    code: { type: String, default: '// Start coding in VS Code style here...\n' },
    codeLanguage: { type: String, default: 'javascript' },
    // ─── Normalized ProjectFile migration & stats metadata (C-03 / C-03B) ─────
    filesMigratedAt:      { type: Date, default: null },
    migrationStatus:      { type: String, enum: ['pending', 'in_progress', 'complete'], default: 'pending' },
    migrationLockToken:   { type: String, default: null },
    migrationLockUntil:   { type: Date, default: null },
    activeFileGeneration:       { type: Number, default: 0, min: 0 },
    lastFileGeneration:         { type: Number, default: 0, min: 0 },
    pendingFileGeneration:      { type: Number, default: null },
    pendingFileGenerationToken: { type: String, default: null },
    pendingFileGenerationUntil: { type: Date, default: null },
    fileOpLockToken:            { type: String, default: null },
    fileOpLockUntil:            { type: Date, default: null },
    fileOpFencingVersion:       { type: Number, default: 0, min: 0 },
    codeFileCount:              { type: Number, default: 0, min: 0 },
    codeStorageUsed:            { type: Number, default: 0, min: 0 },
    attachments: { type: String, default: '[]' },
    notes: { type: String, default: '[]' },
    polls: { type: String, default: '[]' },
    snippets: { type: String, default: '[]' },
    permissions: {
        allowDraw:      { type: Boolean, default: true },
        allowDocWrite:  { type: Boolean, default: true },
        allowCodeWrite: { type: Boolean, default: true }
    },
    // ─── Lifecycle fields ─────────────────────────────────────────────────────
    status:         { type: String, enum: ['active', 'inactive'], default: 'active', index: true },
    createdAt:      { type: Date, default: Date.now },
    lastActivityAt: { type: Date, default: Date.now, index: true },
    storageUsed:    { type: Number, default: 0 }   // bytes
});

projectSchema.index({ status: 1, lastActivityAt: 1 });

module.exports = mongoose.model('Project', projectSchema);
