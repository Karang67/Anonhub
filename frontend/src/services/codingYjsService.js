/**
 * @file services/codingYjsService.js
 * @description Thin Socket.IO transport adapter for the C-04-2 binary Yjs protocol (C-04-3).
 *
 * Update-loop prevention strategy:
 * - All inbound server updates are applied with transaction origin `YJS_REMOTE_ORIGIN`.
 * - The local Y.Doc `'update'` listener strictly ignores any transaction whose origin
 *   equals `YJS_REMOTE_ORIGIN` (or `'yjs-sync'`), guaranteeing remote changes are never
 *   re-emitted as local edits.
 */

import * as Y from 'yjs';
import { makeDocKey } from '../utils/codingDocumentRegistry.js';

export const YJS_REMOTE_ORIGIN = 'yjs-remote';
export const YJS_SYNC_ORIGIN = 'yjs-sync';

function toUint8Array(payload) {
  if (payload instanceof Uint8Array) return payload;
  if (payload instanceof ArrayBuffer) return new Uint8Array(payload);
  if (ArrayBuffer.isView(payload)) {
    return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  return null;
}

export function createCodingYjsService({
  socket,
  registry,
  onSyncComplete = () => {},
  onPersisted = () => {},
  onError = () => {},
  onDocumentInvalidated = () => {},
  onAwarenessUpdate = () => {},
  onAwarenessRemove = () => {},
  onPresenceUpdate = () => {},
  canWrite = () => true
}) {
  if (!socket || !registry) {
    throw new Error('createCodingYjsService requires socket and registry.');
  }

  let disposed = false;
  let activeProjectName = null;
  let activePath = null;
  let boundListeners = false;
  let awarenessTimer = null;
  let lastAwarenessSentAt = 0;
  let pendingAwarenessPayload = null;
  const AWARENESS_THROTTLE_MS = 80;
  const pendingUpdatesByKey = new Map(); // docKey -> Uint8Array[]

  function attachLocalObserver(entry) {
    if (entry.updateListener) {
      entry.doc.off('update', entry.updateListener);
    }
    const listener = (update, origin) => {
      if (disposed || entry.status !== 'active') return;
      // Critical loop prevention: NEVER re-emit remote/sync transactions as local edits
      if (origin === YJS_REMOTE_ORIGIN || origin === YJS_SYNC_ORIGIN) return;
      if (!canWrite()) return;

      socket.emit('coding-yjs-update', {
        projectName: entry.projectName,
        path: entry.path,
        generation: entry.generation,
        update
      }, (ack) => {
        if (ack && !ack.ok) {
          onError({
            projectName: entry.projectName,
            path: entry.path,
            code: ack.code || 'UPDATE_REJECTED',
            message: ack.error || 'Update rejected by server.'
          });
          if (ack.code === 'STALE_GENERATION' || ack.code === 'DOCUMENT_INVALIDATED') {
            registry.invalidateByKey(entry.docKey);
            onDocumentInvalidated({ projectName: entry.projectName, path: entry.path, code: ack.code });
          }
        }
      });
    };
    entry.updateListener = listener;
    entry.doc.on('update', listener);
  }

  function applyRemoteBinary(entry, rawUpdate, origin = YJS_REMOTE_ORIGIN) {
    const bin = toUint8Array(rawUpdate);
    if (!bin || bin.byteLength === 0) return false;
    try {
      Y.applyUpdate(entry.doc, bin, origin);
      return true;
    } catch (err) {
      onError({
        projectName: entry.projectName,
        path: entry.path,
        code: 'MALFORMED_REMOTE_UPDATE',
        message: 'Failed to apply remote Yjs update.'
      });
      return false;
    }
  }

  function onSyncStep1(payload) {
    if (disposed || !payload) return;
    const { projectName, path, fileId, generation, stateVector } = payload;
    if (!projectName || !path || !fileId || typeof generation !== 'number') return;

    const { entry } = registry.getOrCreate({ projectName, generation, fileId, path });
    attachLocalObserver(entry);

    // Reply with client delta if we have local state the server hasn't seen (and write is allowed)
    if (canWrite() && stateVector) {
      const sv = toUint8Array(stateVector);
      if (sv) {
        const missing = Y.encodeStateAsUpdate(entry.doc, sv);
        if (missing && missing.byteLength > 2) {
          socket.emit('coding-yjs-update', {
            projectName: entry.projectName,
            path: entry.path,
            generation: entry.generation,
            update: missing
          });
        }
      }
    }
  }

  function onSyncStep2(payload) {
    if (disposed || !payload) return;
    const { projectName, path, fileId, generation, update } = payload;
    if (!projectName || !path || !fileId || typeof generation !== 'number') return;

    const { entry } = registry.getOrCreate({ projectName, generation, fileId, path });
    attachLocalObserver(entry);
    applyRemoteBinary(entry, update, YJS_SYNC_ORIGIN);
    entry.synced = true;

    // Drain any updates that arrived while initial sync was in flight
    const queued = pendingUpdatesByKey.get(entry.docKey);
    if (queued && queued.length > 0) {
      pendingUpdatesByKey.delete(entry.docKey);
      for (const qUpdate of queued) {
        applyRemoteBinary(entry, qUpdate, YJS_REMOTE_ORIGIN);
      }
    }

    onSyncComplete({ projectName, path, fileId, generation, entry });
  }

  function onRemoteUpdate(payload) {
    if (disposed || !payload) return;
    const { projectName, path, fileId, generation, update } = payload;
    if (!projectName || !path || !fileId || typeof generation !== 'number') return;

    const docKey = makeDocKey(projectName, generation, fileId);
    const entry = registry.getByKey(docKey);
    if (!entry || !entry.synced) {
      // Queue until sync-step2 hydrates this immutable document identity
      const bin = toUint8Array(update);
      if (bin && bin.byteLength > 0) {
        const list = pendingUpdatesByKey.get(docKey) || [];
        if (list.length < 200) list.push(bin);
        pendingUpdatesByKey.set(docKey, list);
      }
      return;
    }

    applyRemoteBinary(entry, update, YJS_REMOTE_ORIGIN);
  }

  function onDocPersisted(payload) {
    if (disposed || !payload) return;
    onPersisted(payload);
  }

  function onDocError(payload) {
    if (disposed || !payload) return;
    if (payload.code === 'STALE_GENERATION' || payload.code === 'DOCUMENT_INVALIDATED') {
      if (payload.projectName && payload.path) {
        registry.invalidateByPath(payload.projectName, payload.path);
      }
      onDocumentInvalidated(payload);
    }
    onError(payload);
  }

  function onRemoteAwarenessUpdate(payload) {
    if (disposed || !payload) return;
    onAwarenessUpdate(payload);
  }

  function onRemoteAwarenessRemove(payload) {
    if (disposed || !payload) return;
    onAwarenessRemove(payload);
  }

  function onRemotePresenceUpdate(payload) {
    if (disposed || !payload) return;
    onPresenceUpdate(payload);
  }

  function onReconnect() {
    if (disposed || !activeProjectName || !activePath) return;
    joinDocument(activeProjectName, activePath);
  }

  function bindSocketListeners() {
    if (boundListeners) return;
    boundListeners = true;
    socket.on('coding-yjs-sync-step1', onSyncStep1);
    socket.on('coding-yjs-sync-step2', onSyncStep2);
    socket.on('coding-yjs-update', onRemoteUpdate);
    socket.on('coding-document-persisted', onDocPersisted);
    socket.on('coding-document-error', onDocError);
    socket.on('coding-awareness-update', onRemoteAwarenessUpdate);
    socket.on('coding-awareness-remove', onRemoteAwarenessRemove);
    socket.on('coding-presence-update', onRemotePresenceUpdate);
    socket.on('connect', onReconnect);
  }

  function unbindSocketListeners() {
    if (!boundListeners) return;
    boundListeners = false;
    socket.off('coding-yjs-sync-step1', onSyncStep1);
    socket.off('coding-yjs-sync-step2', onSyncStep2);
    socket.off('coding-yjs-update', onRemoteUpdate);
    socket.off('coding-document-persisted', onDocPersisted);
    socket.off('coding-document-error', onDocError);
    socket.off('coding-awareness-update', onRemoteAwarenessUpdate);
    socket.off('coding-awareness-remove', onRemoteAwarenessRemove);
    socket.off('coding-presence-update', onRemotePresenceUpdate);
    socket.off('connect', onReconnect);
  }

  function flushPendingAwareness() {
    if (awarenessTimer) {
      clearTimeout(awarenessTimer);
      awarenessTimer = null;
    }
    if (disposed || !pendingAwarenessPayload) return;
    const p = pendingAwarenessPayload;
    pendingAwarenessPayload = null;
    lastAwarenessSentAt = Date.now();
    socket.emit('coding-awareness-update', p);
  }

  /**
   * Publishes throttled ephemeral cursor/selection/typing awareness (80ms).
   * Server derives authoritative username/color and ignores spoofed identity fields.
   */
  function publishAwareness({ projectName, path, generation, clientId, selection, typing = false }) {
    if (disposed || !projectName || !path) return;
    pendingAwarenessPayload = { projectName, path, generation, clientId, selection, typing: Boolean(typing) };
    const elapsed = Date.now() - lastAwarenessSentAt;
    if (elapsed >= AWARENESS_THROTTLE_MS) {
      flushPendingAwareness();
    } else if (!awarenessTimer) {
      awarenessTimer = setTimeout(flushPendingAwareness, AWARENESS_THROTTLE_MS - elapsed);
    }
  }

  function removeAwareness(projectName, filePath) {
    if (awarenessTimer) {
      clearTimeout(awarenessTimer);
      awarenessTimer = null;
    }
    pendingAwarenessPayload = null;
    if (!projectName || !filePath) return;
    socket.emit('coding-awareness-remove', { projectName, path: filePath });
  }

  function joinDocument(projectName, filePath) {
    if (disposed || !projectName || !filePath) return Promise.resolve({ ok: false, code: 'DISPOSED' });
    bindSocketListeners();
    activeProjectName = projectName;
    activePath = filePath;

    return new Promise((resolve) => {
      socket.emit('coding-document-join', { projectName, path: filePath }, (ack) => {
        if (disposed) return resolve({ ok: false, code: 'DISPOSED' });
        if (!ack || !ack.ok) {
          onError({
            projectName,
            path: filePath,
            code: ack?.code || 'JOIN_FAILED',
            message: ack?.error || 'Failed to join collaborative document.'
          });
          return resolve(ack || { ok: false, code: 'JOIN_FAILED' });
        }

        const { entry } = registry.getOrCreate({
          projectName: ack.projectName,
          generation: ack.generation,
          fileId: ack.fileId,
          path: ack.path
        });
        attachLocalObserver(entry);
        return resolve({ ok: true, entry, ack });
      });
    });
  }

  function leaveDocument(projectName, filePath) {
    if (!projectName || !filePath) return;
    if (activeProjectName === projectName && activePath === filePath) {
      activeProjectName = null;
      activePath = null;
    }
    socket.emit('coding-document-leave', { projectName, path: filePath });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (awarenessTimer) {
      clearTimeout(awarenessTimer);
      awarenessTimer = null;
    }
    pendingAwarenessPayload = null;
    if (activeProjectName && activePath) {
      try { socket.emit('coding-document-leave', { projectName: activeProjectName, path: activePath }); } catch (_) {}
    }
    unbindSocketListeners();
    pendingUpdatesByKey.clear();
  }

  return {
    joinDocument,
    leaveDocument,
    publishAwareness,
    removeAwareness,
    dispose,
    bindSocketListeners,
    unbindSocketListeners
  };
}
