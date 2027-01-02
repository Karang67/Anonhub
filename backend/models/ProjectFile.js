/**
 * @file models/ProjectFile.js
 * @description Normalized per-file MongoDB schema for AnonHub Coding Board (C-03).
 * Replaces single-blob Project.code storage while keeping Project.code intact for
 * legacy compatibility and rollback safety. Reserves `yjsState` (hidden from default
 * queries via `select: false`) for future C-04 Yjs CRDT persistence.
 */

const mongoose = require('mongoose');
const { MAX_NAME_LEN, MAX_CODE_LEN } = require('../config/db');

// ─── Authoritative Coding Board Quotas (Single Source of Truth) ───────────────
const MAX_FILE_SIZE_BYTES = MAX_CODE_LEN || 50_000;          // 50 KB per file
const MAX_FILES_PER_PROJECT = 50;                            // max 50 files per project
const MAX_PROJECT_CODE_STORAGE_BYTES = 500_000;              // 500 KB total code storage per project
const MAX_PATH_LENGTH = 200;
const MAX_FILENAME_LENGTH = 100;

const ALLOWED_CODE_LANGUAGES = Object.freeze([
    'javascript', 'typescript', 'python', 'cpp', 'c', 'java',
    'html', 'css', 'json', 'markdown', 'sql', 'php', 'go', 'rust'
]);
const ALLOWED_CODE_LANGUAGE_SET = new Set(ALLOWED_CODE_LANGUAGES);

const CODE_LANGUAGE_ALIASES = Object.freeze({
    js: 'javascript', jsx: 'javascript', node: 'javascript',
    ts: 'typescript', tsx: 'typescript',
    py: 'python', python3: 'python',
    'c++': 'cpp',
    md: 'markdown',
    rs: 'rust',
    golang: 'go'
});

const EXT_TO_LANGUAGE = Object.freeze({
    js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
    ts: 'typescript', tsx: 'typescript',
    py: 'python',
    cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp',
    c: 'c', h: 'c',
    java: 'java',
    html: 'html', htm: 'html',
    css: 'css',
    json: 'json',
    md: 'markdown', markdown: 'markdown',
    sql: 'sql',
    php: 'php',
    go: 'go',
    rs: 'rust'
});

const DEFAULT_FILENAMES_BY_LANG = Object.freeze({
    javascript: 'index.js',
    typescript: 'index.ts',
    python: 'main.py',
    cpp: 'main.cpp',
    c: 'main.c',
    java: 'Main.java',
    html: 'index.html',
    css: 'styles.css',
    json: 'data.json',
    markdown: 'README.md',
    sql: 'query.sql',
    php: 'index.php',
    go: 'main.go',
    rust: 'main.rs'
});

/**
 * Validates and normalizes a project-relative file path.
 * Returns normalized POSIX-style relative path, or `null` if invalid.
 */
function normalizeFilePath(rawPath) {
    if (typeof rawPath !== 'string') return null;
    if (rawPath.includes('\0')) return null;

    const trimmed = rawPath.trim();
    if (!trimmed || trimmed.length > MAX_PATH_LENGTH) return null;

    // Reject absolute paths, leading/trailing slashes, backslashes, and drive letters
    if (trimmed.startsWith('/') || trimmed.startsWith('\\') || trimmed.endsWith('/') || trimmed.endsWith('\\')) {
        return null;
    }
    if (trimmed.includes('\\')) return null;
    if (/^[A-Za-z]:/.test(trimmed)) return null;

    const segments = trimmed.split('/');
    for (const seg of segments) {
        if (!seg || seg === '.' || seg === '..') return null;
        if (seg.length > MAX_FILENAME_LENGTH) return null;
        // Reject control characters and illegal filename symbols
        if (/[\x00-\x1F\x7F<>:"|?*]/.test(seg)) return null;
    }

    const normalized = segments.join('/');
    if (normalized.length > MAX_PATH_LENGTH) return null;
    return normalized;
}

/**
 * Validates and normalizes a programming language string.
 * Returns canonical language name, or `null` if invalid/unsupported.
 */
function normalizeCodeLanguage(raw) {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed || trimmed.length > 32) return null;
    const resolved = CODE_LANGUAGE_ALIASES[trimmed] || trimmed;
    return ALLOWED_CODE_LANGUAGE_SET.has(resolved) ? resolved : null;
}

/**
 * Infers a supported language from a validated file path extension.
 */
function inferLanguageFromPath(filePath, fallback = 'javascript') {
    if (typeof filePath === 'string') {
        const base = filePath.split('/').pop() || '';
        const dotIdx = base.lastIndexOf('.');
        if (dotIdx > 0 && dotIdx < base.length - 1) {
            const ext = base.slice(dotIdx + 1).toLowerCase();
            if (EXT_TO_LANGUAGE[ext]) return EXT_TO_LANGUAGE[ext];
        }
    }
    return normalizeCodeLanguage(fallback) || 'javascript';
}

function getDefaultFilenameForLanguage(lang) {
    const normalized = normalizeCodeLanguage(lang) || 'javascript';
    return DEFAULT_FILENAMES_BY_LANG[normalized] || 'index.js';
}

const projectFileSchema = new mongoose.Schema({
    projectName: {
        type: String,
        required: true,
        trim: true,
        maxlength: MAX_NAME_LEN,
        index: true
    },
    path: {
        type: String,
        required: true,
        trim: true,
        maxlength: MAX_PATH_LENGTH,
        validate: {
            validator: (v) => normalizeFilePath(v) === v,
            message: 'Invalid or unsafe project file path.'
        }
    },
    language: {
        type: String,
        required: true,
        enum: ALLOWED_CODE_LANGUAGES,
        default: 'javascript'
    },
    content: {
        type: String,
        default: ''
    },
    // Reserved for future C-04 Yjs CRDT persistence; never included in default reads
    yjsState: {
        type: Buffer,
        default: null,
        select: false
    },
    size: {
        type: Number,
        required: true,
        min: 0,
        max: MAX_FILE_SIZE_BYTES
    },
    // Generation pointer & staging ownership for recoverable replacement (C-03B / C-03B-4)
    generation: {
        type: Number,
        default: 0,
        min: 0,
        index: true
    },
    stagedByToken: {
        type: String,
        default: null,
        select: false
    },
    fencingVersion: {
        type: Number,
        default: 0,
        min: 0,
        select: false
    }
}, {
    timestamps: true
});

projectFileSchema.index({ projectName: 1, generation: 1, path: 1 }, { unique: true });
projectFileSchema.index({ projectName: 1, generation: 1, updatedAt: -1 });

const ProjectFile = mongoose.model('ProjectFile', projectFileSchema);

// Export constants and pure validators alongside the model
ProjectFile.MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_BYTES;
ProjectFile.MAX_FILES_PER_PROJECT = MAX_FILES_PER_PROJECT;
ProjectFile.MAX_PROJECT_CODE_STORAGE_BYTES = MAX_PROJECT_CODE_STORAGE_BYTES;
ProjectFile.MAX_PATH_LENGTH = MAX_PATH_LENGTH;
ProjectFile.MAX_FILENAME_LENGTH = MAX_FILENAME_LENGTH;
ProjectFile.ALLOWED_CODE_LANGUAGES = ALLOWED_CODE_LANGUAGES;
ProjectFile.normalizeFilePath = normalizeFilePath;
ProjectFile.normalizeCodeLanguage = normalizeCodeLanguage;
ProjectFile.inferLanguageFromPath = inferLanguageFromPath;
ProjectFile.getDefaultFilenameForLanguage = getDefaultFilenameForLanguage;

module.exports = ProjectFile;
