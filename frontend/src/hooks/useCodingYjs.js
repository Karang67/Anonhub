/**
 * @file hooks/useCodingYjs.js
 * @description React hook connecting AnonHub's Monaco Editor to the Yjs Socket.IO backend.
 *
 * Responsibilities:
 * - Binds the active Monaco editor model to a Yjs Y.Text document via `y-monaco`
 *   for real-time multi-user text synchronization.
 * - Tracks ephemeral remote awareness state, participant presence, typing indicators,
 *   and renders remote cursor/selection decorations with sanitized CSS username labels.
 * - Syncs live `readOnly` editor permissions and handles authoritative `coding-document-reset`
 *   invalidations (version restore / legacy generation replacement).
 * - Cleans up Monaco listeners, typing timers, remote decorations, injected `<style>` tags,
 *   and `MonacoBinding` instances on file switch, reset, disconnect, or unmount.
 */

import { useEffect, useRef, useState } from 'react';
import { MonacoBinding } from 'y-monaco';
import { createCodingDocumentRegistry } from '../utils/codingDocumentRegistry';
import { createCodingYjsService } from '../services/codingYjsService';

/**
 * Sanitizes a display username for safe embedding inside a double-quoted CSS `content` string.
 * Strips C0/C1 control characters (including CR, LF, null bytes, and DEL), double quotes,
 * and backslashes while preserving legitimate Unicode characters. Falls back to 'Peer'.
 */
export function sanitizeCssLabel(username) {
  const cleaned = String(username ?? '')
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
    .replace(/["\\]/g, '')
    .trim()
    .slice(0, 32);
  return cleaned || 'Peer';
}

export function useCodingYjs({
  socket,
  projectName,
  activeFilePath,
  editorRef,
  enabled = true,
  canWrite = true,
  onStatusChange,
  onError
}) {
  const registryRef = useRef(null);
  const serviceRef = useRef(null);
  const bindingRef = useRef(null);
  const cursorListenerRef = useRef(null);
  const typingTimerRef = useRef(null);
  const remoteStatesRef = useRef(new Map()); // socketId -> sanitized awareness state
  const decorationIdsRef = useRef([]);
  const styleNodesRef = useRef(new Map()); // socketId -> <style> element
  const canWriteRef = useRef(canWrite);
  const activeFilePathRef = useRef(activeFilePath);
  const onStatusRef = useRef(onStatusChange);
  const onErrorRef = useRef(onError);
  const [yjsSynced, setYjsSynced] = useState(false);
  const [lastPersistedMeta, setLastPersistedMeta] = useState(null);
  const [presenceUsers, setPresenceUsers] = useState([]);

  function sanitizeCssId(id) {
    return String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  }

  function ensureCursorStyle(socketId, color, username) {
    if (typeof document === 'undefined') return;
    const safeId = sanitizeCssId(socketId);
    const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : '#3b82f6';
    const safeLabel = sanitizeCssLabel(username);
    const styleId = `yjs-cursor-style-${safeId}`;
    let el = document.getElementById(styleId);
    if (!el) {
      el = document.createElement('style');
      el.id = styleId;
      document.head.appendChild(el);
      styleNodesRef.current.set(socketId, el);
    }
    el.textContent = `
      .yjs-remote-sel-${safeId} { background-color: ${safeColor}33; }
      .yjs-remote-caret-${safeId} { border-left: 2px solid ${safeColor}; margin-left: -1px; position: relative; }
      .yjs-remote-caret-${safeId}::after {
        content: "${safeLabel}";
        position: absolute;
        top: -16px;
        left: -1px;
        background: ${safeColor};
        color: #ffffff;
        font-size: 10px;
        font-weight: 600;
        line-height: 1;
        padding: 2px 5px;
        border-radius: 3px;
        white-space: nowrap;
        pointer-events: none;
        z-index: 20;
      }
    `;
  }

  function clearRemoteDecorations() {
    const editor = editorRef?.current;
    if (editor && decorationIdsRef.current.length > 0) {
      try {
        decorationIdsRef.current = editor.deltaDecorations(decorationIdsRef.current, []);
      } catch (_) {
        decorationIdsRef.current = [];
      }
    }
    for (const el of styleNodesRef.current.values()) {
      try { el?.remove?.(); } catch (_) {}
    }
    styleNodesRef.current.clear();
  }

  function renderRemoteDecorations() {
    const editor = editorRef?.current;
    if (!editor || !editor.getModel?.()) return;
    const next = [];
    for (const [sid, st] of remoteStatesRef.current.entries()) {
      if (!st || !st.selection) continue;
      if (sid === socket?.id) continue;
      const safeId = sanitizeCssId(sid);
      ensureCursorStyle(sid, st.color, st.username);
      const { startLineNumber, startColumn, endLineNumber, endColumn } = st.selection;
      const isCollapsed = startLineNumber === endLineNumber && startColumn === endColumn;
      if (!isCollapsed) {
        next.push({
          range: { startLineNumber, startColumn, endLineNumber, endColumn },
          options: { className: `yjs-remote-sel-${safeId}`, hoverMessage: { value: `**${st.username || 'Peer'}**` } }
        });
      }
      next.push({
        range: {
          startLineNumber: endLineNumber,
          startColumn: endColumn,
          endLineNumber: endLineNumber,
          endColumn: endColumn
        },
        options: {
          beforeContentClassName: `yjs-remote-caret-${safeId}`,
          hoverMessage: { value: `**${st.username || 'Peer'}**${st.typing ? ' (typing...)' : ''}` }
        }
      });
    }
    try {
      decorationIdsRef.current = editor.deltaDecorations(decorationIdsRef.current, next);
    } catch (_) {}
  }

  function clearRemoteAwarenessState() {
    remoteStatesRef.current.clear();
    clearRemoteDecorations();
    setPresenceUsers([]);
  }

  useEffect(() => {
    canWriteRef.current = canWrite;
    try {
      editorRef?.current?.updateOptions?.({ readOnly: !canWrite });
    } catch (_) {}
  }, [canWrite, editorRef, activeFilePath]);
  useEffect(() => { activeFilePathRef.current = activeFilePath; }, [activeFilePath]);
  useEffect(() => { onStatusRef.current = onStatusChange; }, [onStatusChange]);
  useEffect(() => { onErrorRef.current = onError; }, [onError]);

  function disposeBinding() {
    if (cursorListenerRef.current) {
      try { cursorListenerRef.current.dispose?.(); } catch (_) {}
      cursorListenerRef.current = null;
    }
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    clearRemoteDecorations();
    if (bindingRef.current) {
      try { bindingRef.current.destroy(); } catch (_) {}
      bindingRef.current = null;
    }
  }

  function bindEntryToEditor(entry) {
    const editor = editorRef?.current;
    if (!editor || !entry || entry.status !== 'active') return false;
    const model = editor.getModel?.();
    if (!model) return false;

    disposeBinding();
    try {
      // C-04-4: Pass document-scoped Awareness instance to MonacoBinding
      bindingRef.current = new MonacoBinding(
        entry.yText,
        model,
        new Set([editor]),
        entry.awareness || null
      );
      // C43-02b: Keep Monaco read-only state synchronized with live write permissions
      try { editor.updateOptions?.({ readOnly: !canWriteRef.current }); } catch (_) {}

      // Emit throttled cursor/selection awareness (allowed for read-only users too!)
      if (typeof editor.onDidChangeCursorSelection === 'function') {
        cursorListenerRef.current = editor.onDidChangeCursorSelection((e) => {
          const sel = e?.selection;
          if (!sel || !serviceRef.current) return;
          const isTyping = canWriteRef.current && e.source === 'keyboard';
          serviceRef.current.publishAwareness({
            projectName: entry.projectName,
            path: entry.path,
            generation: entry.generation,
            clientId: entry.awareness?.clientID ?? null,
            selection: {
              startLineNumber: sel.startLineNumber,
              startColumn: sel.startColumn,
              endLineNumber: sel.endLineNumber,
              endColumn: sel.endColumn
            },
            typing: isTyping
          });
          if (isTyping) {
            if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
            typingTimerRef.current = setTimeout(() => {
              serviceRef.current?.publishAwareness({
                projectName: entry.projectName,
                path: entry.path,
                generation: entry.generation,
                clientId: entry.awareness?.clientID ?? null,
                selection: {
                  startLineNumber: sel.startLineNumber,
                  startColumn: sel.startColumn,
                  endLineNumber: sel.endLineNumber,
                  endColumn: sel.endColumn
                },
                typing: false
              });
            }, 1800);
          }
        });
      }
      renderRemoteDecorations();
      return true;
    } catch (err) {
      onErrorRef.current?.({
        projectName: entry.projectName,
        path: entry.path,
        code: 'BINDING_ERROR',
        message: err?.message || 'Failed to bind collaborative editor.'
      });
      return false;
    }
  }

  // Initialize registry, service, and file lifecycle listeners once per socket + project
  useEffect(() => {
    if (!enabled || !socket || !projectName) return;

    const registry = createCodingDocumentRegistry();
    registryRef.current = registry;

    const service = createCodingYjsService({
      socket,
      registry,
      canWrite: () => Boolean(canWriteRef.current),
      onSyncComplete: ({ entry, path }) => {
        if (path === activeFilePathRef.current) {
          bindEntryToEditor(entry);
          setYjsSynced(true);
          onStatusRef.current?.('Synced');
        }
      },
      onPersisted: (meta) => {
        if (meta?.projectName === projectName) {
          setLastPersistedMeta(meta);
          onStatusRef.current?.('Saved');
        }
      },
      onDocumentInvalidated: ({ path }) => {
        if (path === activeFilePathRef.current) {
          disposeBinding();
          clearRemoteAwarenessState();
          setYjsSynced(false);
        }
      },
      onAwarenessUpdate: (payload) => {
        if (payload?.projectName !== projectName || payload?.path !== activeFilePathRef.current) return;
        if (payload.socketId === socket?.id) return;
        remoteStatesRef.current.set(payload.socketId, payload);
        renderRemoteDecorations();
        setPresenceUsers((prev) => {
          const filtered = prev.filter(u => u.socketId !== payload.socketId);
          return [...filtered, { socketId: payload.socketId, username: payload.username, color: payload.color, typing: payload.typing }];
        });
      },
      onAwarenessRemove: (payload) => {
        if (payload?.projectName !== projectName || payload?.path !== activeFilePathRef.current) return;
        remoteStatesRef.current.delete(payload.socketId);
        const el = styleNodesRef.current.get(payload.socketId);
        if (el) { try { el.remove(); } catch (_) {} styleNodesRef.current.delete(payload.socketId); }
        renderRemoteDecorations();
        setPresenceUsers((prev) => prev.filter(u => u.socketId !== payload.socketId));
      },
      onPresenceUpdate: (payload) => {
        if (payload?.projectName !== projectName || payload?.path !== activeFilePathRef.current) return;
        const users = Array.isArray(payload.users) ? payload.users : [];
        const activeIds = new Set(users.map(u => u.socketId));
        for (const sid of [...remoteStatesRef.current.keys()]) {
          if (!activeIds.has(sid)) {
            remoteStatesRef.current.delete(sid);
            const el = styleNodesRef.current.get(sid);
            if (el) { try { el.remove(); } catch (_) {} styleNodesRef.current.delete(sid); }
          }
        }
        renderRemoteDecorations();
        setPresenceUsers(users.map(u => ({
          socketId: u.socketId,
          username: u.username,
          color: u.color,
          typing: Boolean(u.typing),
          isSelf: u.socketId === socket?.id
        })));
      },
      onError: (err) => {
        onErrorRef.current?.(err);
      }
    });
    serviceRef.current = service;
    service.bindSocketListeners();

    const handleFileRenamed = ({ projectName: pName, oldPath, newPath }) => {
      if (pName === projectName) registry.renamePath(projectName, oldPath, newPath);
    };
    const handleFileDeleted = ({ projectName: pName, path }) => {
      if (pName === projectName) {
        if (path === activeFilePathRef.current && bindingRef.current) {
          disposeBinding();
          setYjsSynced(false);
        }
        registry.invalidateByPath(projectName, path);
      }
    };
    const handleDocumentReset = (payload) => {
      if (!payload || payload.projectName !== projectName || payload.type !== 'code') return;
      disposeBinding();
      clearRemoteAwarenessState();
      registry.invalidateProject(projectName);
      setYjsSynced(false);

      const currentPath = activeFilePathRef.current;
      const nextFiles = Array.isArray(payload.files) ? payload.files : [];
      const targetPath = currentPath && (nextFiles.length === 0 || nextFiles.some(f => f.path === currentPath))
        ? currentPath
        : nextFiles[0]?.path || null;

      if (targetPath && serviceRef.current) {
        serviceRef.current.joinDocument(projectName, targetPath).then((res) => {
          if (res?.ok && res.entry && targetPath === activeFilePathRef.current) {
            bindEntryToEditor(res.entry);
          }
        });
      }
    };

    socket.on('project file renamed', handleFileRenamed);
    socket.on('project file deleted', handleFileDeleted);
    socket.on('coding-document-reset', handleDocumentReset);

    return () => {
      socket.off('project file renamed', handleFileRenamed);
      socket.off('project file deleted', handleFileDeleted);
      socket.off('coding-document-reset', handleDocumentReset);
      disposeBinding();
      clearRemoteAwarenessState();
      service.dispose();
      registry.destroyAll();
      serviceRef.current = null;
      registryRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, projectName, enabled]);

  // Join & bind active file whenever activeFilePath changes (reusing cached Y.Doc!)
  useEffect(() => {
    if (!enabled || !serviceRef.current || !registryRef.current || !projectName || !activeFilePath) {
      return;
    }

    let cancelled = false;
    setYjsSynced(false);
    clearRemoteAwarenessState();
    const service = serviceRef.current;
    const registry = registryRef.current;

    const cached = registry.getByPath(projectName, activeFilePath);
    if (cached && cached.synced) {
      bindEntryToEditor(cached);
      setYjsSynced(true);
    }

    service.joinDocument(projectName, activeFilePath).then((res) => {
      if (cancelled) return;
      if (res?.ok && res.entry) {
        bindEntryToEditor(res.entry);
        if (Array.isArray(res.ack?.users)) {
          setPresenceUsers(res.ack.users.map(u => ({
            socketId: u.socketId,
            username: u.username,
            color: u.color,
            typing: Boolean(u.typing),
            isSelf: u.socketId === socket?.id
          })));
        }
      }
    });

    return () => {
      cancelled = true;
      service.removeAwareness(projectName, activeFilePath);
      disposeBinding();
      clearRemoteAwarenessState();
      service.leaveDocument(projectName, activeFilePath);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFilePath, projectName, enabled]);

  return {
    yjsSynced,
    lastPersistedMeta,
    presenceUsers,
    bindActiveEditor: () => {
      const entry = registryRef.current?.getByPath(projectName, activeFilePath);
      if (entry) return bindEntryToEditor(entry);
      return false;
    }
  };
}
