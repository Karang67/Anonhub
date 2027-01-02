/**
 * @file sockets/coding/yjsHandlers.js
 * @description Socket.IO handlers for real-time binary Yjs document synchronization (C-04-2).
 *
 * Events (Client -> Server):
 * - coding-document-join   { projectName, path }
 * - coding-document-leave  { projectName, path }
 * - coding-yjs-sync-step1  { projectName, path, stateVector }
 * - coding-yjs-update      { projectName, path, update }
 *
 * Events (Server -> Client):
 * - coding-yjs-sync-step1      { projectName, path, fileId, generation, stateVector }
 * - coding-yjs-sync-step2      { projectName, path, fileId, generation, update }
 * - coding-yjs-update          { projectName, path, fileId, generation, update }
 * - coding-document-persisted  { projectName, path, fileId, generation, revision, size, savedAt }
 * - coding-document-error      { projectName, path, code, message }
 */

const Project = require('../../models/Project');
const ProjectFile = require('../../models/ProjectFile');
const { MAX_NAME_LEN } = require('../../config/db');
const { codingYjsManager } = require('./yjsDocumentManager');

const PRESENCE_COLORS = ['#ef4444', '#f97316', '#f59e0b', '#10b981', '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', '#d946ef', '#ec4899'];
const MAX_AWARENESS_PAYLOAD_BYTES = 4 * 1024;
const MAX_CURSOR_COORD = 1_000_000;

function docRoomName(docKey) {
    return `coding-yjs:${docKey}`;
}

function stableColorForUser(seed) {
    const str = String(seed || 'anon');
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash += str.charCodeAt(i);
    }
    return PRESENCE_COLORS[Math.abs(hash) % PRESENCE_COLORS.length];
}

function isValidCoord(n) {
    return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_CURSOR_COORD;
}

function sanitizeSelection(raw) {
    if (raw === null || raw === undefined) return null;
    if (typeof raw !== 'object') return false;
    const { startLineNumber, startColumn, endLineNumber, endColumn } = raw;
    if (!isValidCoord(startLineNumber) || !isValidCoord(startColumn) ||
        !isValidCoord(endLineNumber) || !isValidCoord(endColumn)) {
        return false;
    }
    return { startLineNumber, startColumn, endLineNumber, endColumn };
}

function registerCodingYjsHandlers(socket, io, activeUsers, checkSocketRateLimit, manager = codingYjsManager) {
    const joinedDocKeys = new Set();

    // Wire persistence & error broadcast callbacks once per io instance
    if (!io._codingYjsCallbacksBound) {
        io._codingYjsCallbacksBound = true;
        manager.setCallbacks({
            onPersisted: (meta) => {
                io.to(docRoomName(`${meta.projectName}:${meta.generation}:${meta.fileId}`)).emit(
                    'coding-document-persisted',
                    meta
                );
            },
            onError: (errMeta) => {
                const entry = manager.getDocByPath(errMeta.projectName, errMeta.path);
                if (entry) {
                    io.to(docRoomName(entry.docKey)).emit('coding-document-error', errMeta);
                }
            }
        });
    }

    function emitDocError(projectName, filePath, code, message) {
        socket.emit('coding-document-error', { projectName, path: filePath, code, message });
    }

    function verifyMembership(rawProjectName) {
        const name = String(rawProjectName || '').trim().slice(0, MAX_NAME_LEN);
        if (!name) return { ok: false, code: 'INVALID_PROJECT', error: 'Invalid project name.' };
        const ud = activeUsers.get(socket.id);
        if (!ud || !ud.rooms.has(name)) {
            return { ok: false, code: 'UNAUTHORIZED', error: 'You must join the project room first.' };
        }
        return { ok: true, name };
    }

    async function verifyWritePermission(projectName) {
        const isOwner = socket.ownedRooms && socket.ownedRooms.has(projectName);
        if (isOwner) return { ok: true };
        const project = await Project.findOne({ name: projectName })
            .select('permissions status')
            .lean();
        if (project?.status === 'inactive') {
            return { ok: false, code: 'ROOM_EXPIRED', error: 'This room has expired.' };
        }
        if (project?.permissions?.allowCodeWrite === false) {
            return { ok: false, code: 'READ_ONLY', error: 'Code editing is disabled by the project owner.' };
        }
        return { ok: true };
    }

    socket.on('coding-document-join', async (payload, callback) => {
        const ack = typeof callback === 'function' ? callback : () => {};
        if (!checkSocketRateLimit(socket.id, 'coding-document-join', 30, 10_000)) {
            const err = { ok: false, code: 'RATE_LIMITED', error: 'Too many document join requests.' };
            emitDocError(payload?.projectName, payload?.path, err.code, err.error);
            return ack(err);
        }
        const member = verifyMembership(payload?.projectName);
        if (!member.ok) {
            emitDocError(payload?.projectName, payload?.path, member.code, member.error);
            return ack({ ok: false, code: member.code, error: member.error });
        }
        const safePath = ProjectFile.normalizeFilePath(payload?.path);
        if (!safePath) {
            const err = { ok: false, code: 'INVALID_PATH', error: 'Invalid or unsafe file path.' };
            emitDocError(member.name, payload?.path, err.code, err.error);
            return ack(err);
        }

        const loaded = await manager.getOrLoadDoc(member.name, safePath);
        if (!loaded.ok) {
            emitDocError(member.name, safePath, loaded.code, loaded.error);
            return ack(loaded);
        }

        const { entry } = loaded;
        const room = docRoomName(entry.docKey);
        socket.join(room);
        joinedDocKeys.add(entry.docKey);
        manager.addSubscriber(entry, socket.id);

        // Register server-authoritative presence state for this participant (C-04-4)
        const ud = activeUsers.get(socket.id);
        const authUsername = String(ud?.username || 'Collaborator').trim().slice(0, 50);
        const authColor = stableColorForUser(authUsername || socket.id);
        manager.setAwarenessState(entry, socket.id, {
            clientId: null,
            username: authUsername,
            color: authColor,
            selection: null,
            typing: false
        });

        // Send server state vector so client can send its missing delta (sync-step1)
        const stateVector = manager.getStateVector(entry);
        const fullUpdate = manager.encodeMissingUpdate(entry, null);
        socket.emit('coding-yjs-sync-step1', {
            projectName: entry.projectName,
            path: entry.path,
            fileId: entry.fileId,
            generation: entry.generation,
            stateVector
        });
        socket.emit('coding-yjs-sync-step2', {
            projectName: entry.projectName,
            path: entry.path,
            fileId: entry.fileId,
            generation: entry.generation,
            update: fullUpdate
        });

        // Broadcast document-scoped presence update to subscribers
        const users = manager.getPresenceList(entry);
        io.to(room).emit('coding-presence-update', {
            projectName: entry.projectName,
            path: entry.path,
            fileId: entry.fileId,
            generation: entry.generation,
            users
        });

        return ack({
            ok: true,
            projectName: entry.projectName,
            path: entry.path,
            fileId: entry.fileId,
            generation: entry.generation,
            revision: entry.revision,
            persistedRevision: entry.lastPersistedRevision,
            self: { username: authUsername, color: authColor },
            users
        });
    });

    socket.on('coding-document-leave', (payload) => {
        if (!checkSocketRateLimit(socket.id, 'coding-document-leave', 30, 10_000)) return;
        const member = verifyMembership(payload?.projectName);
        if (!member.ok) return;
        const safePath = ProjectFile.normalizeFilePath(payload?.path);
        if (!safePath) return;

        const entry = manager.getDocByPath(member.name, safePath);
        if (!entry) return;
        const room = docRoomName(entry.docKey);
        const removed = manager.removeAwarenessState(entry, socket.id);
        socket.leave(room);
        joinedDocKeys.delete(entry.docKey);
        manager.removeSubscriber(entry, socket.id);

        if (removed) {
            socket.to(room).emit('coding-awareness-remove', {
                projectName: entry.projectName,
                path: entry.path,
                fileId: entry.fileId,
                generation: entry.generation,
                socketId: socket.id
            });
            io.to(room).emit('coding-presence-update', {
                projectName: entry.projectName,
                path: entry.path,
                fileId: entry.fileId,
                generation: entry.generation,
                users: manager.getPresenceList(entry)
            });
        }
    });

    // ─── Ephemeral Awareness & Presence Handlers (C-04-4) ────────────────────
    // Note: Read-only users ARE allowed to publish cursor/selection presence;
    // Awareness never grants document write permission.

    socket.on('coding-awareness-update', (payload, callback) => {
        const ack = typeof callback === 'function' ? callback : () => {};
        if (!checkSocketRateLimit(socket.id, 'coding-awareness-update', 30, 2_000)) {
            return ack({ ok: false, code: 'RATE_LIMITED', error: 'Too many awareness updates.' });
        }
        if (!payload || typeof payload !== 'object') {
            return ack({ ok: false, code: 'INVALID_PAYLOAD', error: 'Invalid awareness payload.' });
        }
        try {
            if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > MAX_AWARENESS_PAYLOAD_BYTES) {
                return ack({ ok: false, code: 'PAYLOAD_TOO_LARGE', error: 'Awareness payload exceeds 4 KB.' });
            }
        } catch (_) {
            return ack({ ok: false, code: 'INVALID_PAYLOAD', error: 'Unserializable awareness payload.' });
        }

        const member = verifyMembership(payload.projectName);
        if (!member.ok) {
            return ack({ ok: false, code: member.code, error: member.error });
        }
        const safePath = ProjectFile.normalizeFilePath(payload.path);
        if (!safePath) {
            return ack({ ok: false, code: 'INVALID_PATH', error: 'Invalid file path.' });
        }
        const entry = manager.getDocByPath(member.name, safePath);
        if (!entry || !joinedDocKeys.has(entry.docKey)) {
            return ack({ ok: false, code: 'NOT_JOINED', error: 'Join the document before sending awareness.' });
        }
        if (typeof payload.generation === 'number' && payload.generation !== entry.generation) {
            return ack({ ok: false, code: 'STALE_GENERATION', error: 'Awareness targets an obsolete generation.' });
        }

        const safeSelection = sanitizeSelection(payload.selection);
        if (safeSelection === false) {
            return ack({ ok: false, code: 'INVALID_SELECTION', error: 'Invalid cursor/selection coordinates.' });
        }

        // Authoritative server-derived identity (ignores any client-supplied username/color/role!)
        const ud = activeUsers.get(socket.id);
        const authUsername = String(ud?.username || 'Collaborator').trim().slice(0, 50);
        const authColor = stableColorForUser(authUsername || socket.id);

        const stored = manager.setAwarenessState(entry, socket.id, {
            clientId: payload.clientId,
            username: authUsername,
            color: authColor,
            selection: safeSelection,
            typing: Boolean(payload.typing)
        });
        if (!stored.ok) {
            return ack(stored);
        }

        const room = docRoomName(entry.docKey);
        socket.to(room).emit('coding-awareness-update', {
            projectName: entry.projectName,
            path: entry.path,
            fileId: entry.fileId,
            generation: entry.generation,
            ...stored.state
        });
        return ack({ ok: true, state: stored.state });
    });

    socket.on('coding-awareness-remove', (payload) => {
        if (!checkSocketRateLimit(socket.id, 'coding-awareness-remove', 30, 10_000)) return;
        const member = verifyMembership(payload?.projectName);
        if (!member.ok) return;
        const safePath = ProjectFile.normalizeFilePath(payload?.path);
        if (!safePath) return;
        const entry = manager.getDocByPath(member.name, safePath);
        if (!entry || !joinedDocKeys.has(entry.docKey)) return;

        const removed = manager.removeAwarenessState(entry, socket.id);
        if (removed) {
            const room = docRoomName(entry.docKey);
            socket.to(room).emit('coding-awareness-remove', {
                projectName: entry.projectName,
                path: entry.path,
                fileId: entry.fileId,
                generation: entry.generation,
                socketId: socket.id
            });
            io.to(room).emit('coding-presence-update', {
                projectName: entry.projectName,
                path: entry.path,
                fileId: entry.fileId,
                generation: entry.generation,
                users: manager.getPresenceList(entry)
            });
        }
    });

    socket.on('coding-yjs-sync-step1', async (payload) => {
        if (!checkSocketRateLimit(socket.id, 'coding-yjs-sync-step1', 30, 10_000)) return;
        const member = verifyMembership(payload?.projectName);
        if (!member.ok) {
            emitDocError(payload?.projectName, payload?.path, member.code, member.error);
            return;
        }
        const safePath = ProjectFile.normalizeFilePath(payload?.path);
        if (!safePath) {
            emitDocError(member.name, payload?.path, 'INVALID_PATH', 'Invalid file path.');
            return;
        }
        const entry = manager.getDocByPath(member.name, safePath);
        if (!entry || !joinedDocKeys.has(entry.docKey)) {
            emitDocError(member.name, safePath, 'NOT_JOINED', 'Join the document before syncing.');
            return;
        }
        const missing = manager.encodeMissingUpdate(entry, payload?.stateVector);
        if (!missing) {
            emitDocError(member.name, safePath, 'INVALID_STATE_VECTOR', 'Invalid Yjs state vector.');
            return;
        }
        socket.emit('coding-yjs-sync-step2', {
            projectName: entry.projectName,
            path: entry.path,
            fileId: entry.fileId,
            generation: entry.generation,
            update: missing
        });
    });

    socket.on('coding-yjs-update', async (payload, callback) => {
        const ack = typeof callback === 'function' ? callback : () => {};
        if (!checkSocketRateLimit(socket.id, 'coding-yjs-update', 60, 5_000)) {
            const err = { ok: false, code: 'RATE_LIMITED', error: 'Too many document updates.' };
            emitDocError(payload?.projectName, payload?.path, err.code, err.error);
            return ack(err);
        }
        const member = verifyMembership(payload?.projectName);
        if (!member.ok) {
            emitDocError(payload?.projectName, payload?.path, member.code, member.error);
            return ack({ ok: false, code: member.code, error: member.error });
        }
        const safePath = ProjectFile.normalizeFilePath(payload?.path);
        if (!safePath) {
            const err = { ok: false, code: 'INVALID_PATH', error: 'Invalid or unsafe file path.' };
            emitDocError(member.name, payload?.path, err.code, err.error);
            return ack(err);
        }

        const writeAuth = await verifyWritePermission(member.name);
        if (!writeAuth.ok) {
            emitDocError(member.name, safePath, writeAuth.code, writeAuth.error);
            return ack({ ok: false, code: writeAuth.code, error: writeAuth.error });
        }

        const entry = manager.getDocByPath(member.name, safePath);
        if (!entry) {
            const err = { ok: false, code: 'NOT_JOINED', error: 'Document is not active or not joined.' };
            emitDocError(member.name, safePath, err.code, err.error);
            return ack(err);
        }

        if (typeof payload?.generation === 'number' && payload.generation !== entry.generation) {
            const err = { ok: false, code: 'STALE_GENERATION', error: 'Update targets an obsolete generation.' };
            emitDocError(member.name, safePath, err.code, err.error);
            return ack(err);
        }

        const applied = manager.applyValidatedUpdate(entry, payload?.update, socket.id);
        if (!applied.ok) {
            emitDocError(member.name, safePath, applied.code, applied.error);
            return ack(applied);
        }

        // Broadcast accepted binary delta to peers in the same document room (excluding sender)
        socket.to(docRoomName(entry.docKey)).emit('coding-yjs-update', {
            projectName: entry.projectName,
            path: entry.path,
            fileId: entry.fileId,
            generation: entry.generation,
            update: applied.update
        });

        // Explicitly distinguish "applied in memory" from "persisted to MongoDB"
        return ack({
            ok: true,
            status: 'applied',
            fileId: entry.fileId,
            generation: entry.generation,
            revision: applied.revision
        });
    });

    socket.on('disconnect', () => {
        const affected = manager.removeSocketFromAllDocs(socket.id) || [];
        for (const info of affected) {
            const room = docRoomName(info.docKey);
            io.to(room).emit('coding-awareness-remove', {
                projectName: info.projectName,
                path: info.path,
                fileId: info.fileId,
                generation: info.generation,
                socketId: socket.id
            });
            const entry = manager.getDocByPath(info.projectName, info.path);
            if (entry) {
                io.to(room).emit('coding-presence-update', {
                    projectName: info.projectName,
                    path: info.path,
                    fileId: info.fileId,
                    generation: info.generation,
                    users: manager.getPresenceList(entry)
                });
            }
        }
        joinedDocKeys.clear();
    });
}

module.exports = { registerCodingYjsHandlers, docRoomName };
