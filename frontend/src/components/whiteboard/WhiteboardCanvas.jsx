/**
 * @file WhiteboardCanvas.jsx
 * @description Real-time collaborative Whiteboard component powered by Fabric.js v7.
 * Styled with Tailwind CSS v4. Zero license key required.
 *
 * FAST MULTIPLAYER SYNC:
 * - Assigns a stable `_wbId` to every object
 * - Broadcasts tiny incremental deltas (`add` / `modify` / `remove`) immediately over Socket.IO
 * - Decimates freehand brush paths (`decimate = 2.5`) so strokes stay crisp and tiny on mobile
 * - Debounces full snapshot saves to MongoDB (600ms) for persistence & late joiners
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Canvas, PencilBrush, Rect, Circle, Line, IText, util } from 'fabric';
import {
  MousePointer2, Pen, Minus, Square, Circle as CircleIcon,
  Type, StickyNote, Eraser, Undo2, Redo2, Trash2, Download
} from 'lucide-react';
import { initSocket } from '../../services/socket';

const PRESET_COLORS = ['#e11d48', '#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#0f172a', '#ffffff'];
const DARK_THEMES = new Set(['dark', 'dracula', 'cyberpunk', 'ocean', 'midnight']);

function isDarkThemeActive() {
  return DARK_THEMES.has(document.documentElement.getAttribute('data-theme') || 'modern');
}

function makeObjectId() {
  return `wb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function isValidFabricSnapshot(parsed) {
  return Boolean(parsed && typeof parsed === 'object' && Array.isArray(parsed.objects));
}

function ensureObjId(obj) {
  if (!obj) return null;
  if (!obj._wbId) obj._wbId = makeObjectId();
  return obj._wbId;
}

function serializeObject(obj) {
  ensureObjId(obj);
  const data = obj.toObject(['_wbId']);
  data._wbId = obj._wbId;
  return data;
}

export default function WhiteboardCanvas({
  roomName,
  socket,
  currentUser,
  onRosterUpdate,
  onEditorMount,
  readOnly = false,
  height = '100%'
}) {
  const containerRef = useRef(null);
  const canvasElRef = useRef(null);
  const fabricRef = useRef(null);
  const fallbackSocketRef = useRef(null);

  const activeSocket = socket || fallbackSocketRef.current || (fallbackSocketRef.current = initSocket());

  const [isConnected, setIsConnected] = useState(false);
  const [saveIndicator, setSaveIndicator] = useState('Saved');
  const [activeTool, setActiveTool] = useState('pen');
  const [strokeColor, setStrokeColor] = useState(() => (isDarkThemeActive() ? '#ffffff' : '#0f172a'));
  const [brushSize, setBrushSize] = useState(3);
  const [isDark, setIsDark] = useState(() => isDarkThemeActive());
  const [remoteCursors, setRemoteCursors] = useState({});
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const historyRef = useRef([]);
  const historyIdxRef = useRef(-1);
  const isRestoringRef = useRef(false);
  const cursorTimersRef = useRef(new Map());
  const saveTimerRef = useRef(null);
  const snapshotDebounceRef = useRef(null);
  const activeToolRef = useRef(activeTool);
  const strokeColorRef = useRef(strokeColor);
  const brushSizeRef = useRef(brushSize);
  const readOnlyRef = useRef(readOnly);
  const isDarkRef = useRef(isDark);
  const socketRef = useRef(activeSocket);

  useEffect(() => { activeToolRef.current = activeTool; }, [activeTool]);
  useEffect(() => { strokeColorRef.current = strokeColor; }, [strokeColor]);
  useEffect(() => { brushSizeRef.current = brushSize; }, [brushSize]);
  useEffect(() => { readOnlyRef.current = readOnly; }, [readOnly]);
  useEffect(() => { isDarkRef.current = isDark; }, [isDark]);
  useEffect(() => { socketRef.current = activeSocket; }, [activeSocket]);

  useEffect(() => {
    const syncTheme = () => {
      const dark = isDarkThemeActive();
      setIsDark(dark);
      if (fabricRef.current) {
        fabricRef.current.backgroundColor = dark ? '#0f172a' : '#ffffff';
        fabricRef.current.requestRenderAll();
      }
    };
    syncTheme();
    window.addEventListener('themeChanged', syncTheme);
    return () => window.removeEventListener('themeChanged', syncTheme);
  }, []);

  const pushHistory = useCallback((jsonStr) => {
    const next = historyRef.current.slice(0, historyIdxRef.current + 1);
    if (next[next.length - 1] === jsonStr) return;
    next.push(jsonStr);
    if (next.length > 35) next.shift();
    historyRef.current = next;
    historyIdxRef.current = next.length - 1;
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(false);
  }, []);

  const scheduleFullSnapshotSave = useCallback((canvas) => {
    if (!canvas || isRestoringRef.current) return;
    if (snapshotDebounceRef.current) clearTimeout(snapshotDebounceRef.current);
    snapshotDebounceRef.current = setTimeout(() => {
      try {
        const jsonObj = canvas.toJSON(['_wbId']);
        const jsonStr = JSON.stringify(jsonObj);
        pushHistory(jsonStr);
        try { localStorage.setItem(`wb_fabric_${roomName}`, jsonStr); } catch (_) {}
        const sock = socketRef.current;
        if (sock && sock.connected) {
          sock.emit('whiteboard-changes', { roomName, changes: { type: 'snapshot-only' }, snapshot: jsonStr });
        }
        setSaveIndicator('Saved');
      } catch (err) {
        console.warn('[WHITEBOARD] Snapshot save warning:', err);
      }
    }, 600);
  }, [roomName, pushHistory]);

  const emitDelta = useCallback((action, obj, canvas) => {
    if (isRestoringRef.current || readOnlyRef.current) return;
    const sock = socketRef.current;
    if (sock && sock.connected) {
      setSaveIndicator('Syncing...');
      const payload = action === 'remove'
        ? { type: 'delta', action: 'remove', id: ensureObjId(obj) }
        : { type: 'delta', action, id: ensureObjId(obj), object: serializeObject(obj) };
      sock.emit('whiteboard-changes', { roomName, changes: payload });
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => setSaveIndicator('Saved'), 450);
    }
    scheduleFullSnapshotSave(canvas);
  }, [roomName, scheduleFullSnapshotSave]);

  const loadSnapshotData = useCallback((canvas, rawSnapshot, saveToHistory = true) => {
    if (!canvas || !rawSnapshot || rawSnapshot === '{}') return;
    try {
      const parsed = typeof rawSnapshot === 'string' ? JSON.parse(rawSnapshot) : rawSnapshot;
      if (!isValidFabricSnapshot(parsed)) return;
      isRestoringRef.current = true;
      canvas.loadFromJSON(parsed).then(() => {
        canvas.getObjects().forEach((o) => ensureObjId(o));
        canvas.backgroundColor = isDarkRef.current ? '#0f172a' : '#ffffff';
        canvas.requestRenderAll();
        isRestoringRef.current = false;
        if (saveToHistory) pushHistory(JSON.stringify(parsed));
      }).catch((err) => {
        isRestoringRef.current = false;
        console.warn('[WHITEBOARD] loadFromJSON warning:', err);
      });
    } catch (err) {
      isRestoringRef.current = false;
      console.warn('[WHITEBOARD] Snapshot parse warning:', err);
    }
  }, [pushHistory]);

  const applyRemoteDelta = useCallback(async (canvas, changes) => {
    if (!canvas || !changes || changes.type !== 'delta') return;
    const { action, id, object } = changes;
    if (!id) return;

    isRestoringRef.current = true;
    try {
      const existing = canvas.getObjects().find((o) => o._wbId === id);
      if (action === 'remove') {
        if (existing) {
          canvas.remove(existing);
          canvas.requestRenderAll();
        }
      } else if (action === 'add' && object) {
        if (!existing) {
          const enlivened = await util.enlivenObjects([object]);
          enlivened.forEach((obj) => { obj._wbId = id; canvas.add(obj); });
          canvas.requestRenderAll();
        }
      } else if (action === 'modify' && object) {
        if (existing) canvas.remove(existing);
        const enlivened = await util.enlivenObjects([object]);
        enlivened.forEach((obj) => { obj._wbId = id; canvas.add(obj); });
        canvas.requestRenderAll();
      }
    } catch (err) {
      console.warn('[WHITEBOARD] Remote delta error:', err);
    } finally {
      isRestoringRef.current = false;
    }
  }, []);

  const applyToolToCanvas = useCallback((canvas, tool, color, width, isRO) => {
    if (!canvas) return;
    if (canvas.upperCanvasEl) {
      canvas.upperCanvasEl.style.touchAction = (isRO || tool === 'select') ? 'pan-y' : 'none';
    }
    if (canvas.wrapperEl) {
      canvas.wrapperEl.style.touchAction = (isRO || tool === 'select') ? 'pan-y' : 'none';
    }
    if (isRO) {
      canvas.isDrawingMode = false;
      canvas.selection = false;
      canvas.skipTargetFind = true;
      return;
    }
    canvas.skipTargetFind = false;
    if (tool === 'pen') {
      canvas.isDrawingMode = true;
      canvas.selection = false;
      const brush = new PencilBrush(canvas);
      brush.color = color;
      brush.width = width;
      brush.decimate = 2.5;
      canvas.freeDrawingBrush = brush;
    } else if (tool === 'eraser') {
      canvas.isDrawingMode = true;
      canvas.selection = false;
      const brush = new PencilBrush(canvas);
      brush.color = isDarkRef.current ? '#0f172a' : '#ffffff';
      brush.width = Math.max(width * 4, 16);
      brush.decimate = 3;
      canvas.freeDrawingBrush = brush;
    } else if (tool === 'select') {
      canvas.isDrawingMode = false;
      canvas.selection = true;
    } else {
      canvas.isDrawingMode = false;
      canvas.selection = false;
    }
  }, []);

  useEffect(() => {
    if (!canvasElRef.current || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const canvas = new Canvas(canvasElRef.current, {
      width: Math.max(Math.floor(rect.width), 300),
      height: Math.max(Math.floor(rect.height), 300),
      backgroundColor: isDarkRef.current ? '#0f172a' : '#ffffff',
      preserveObjectStacking: true
    });

    fabricRef.current = canvas;
    applyToolToCanvas(canvas, activeToolRef.current, strokeColorRef.current, brushSizeRef.current, readOnlyRef.current);
    pushHistory(JSON.stringify(canvas.toJSON(['_wbId'])));

    try {
      const cached = localStorage.getItem(`wb_fabric_${roomName}`);
      if (cached) loadSnapshotData(canvas, cached, true);
    } catch (_) {}

    if (onEditorMount) onEditorMount(canvas);

    const onMouseDown = (opt) => {
      if (readOnlyRef.current) return;
      const tool = activeToolRef.current;
      if (tool === 'pen' || tool === 'select' || tool === 'eraser') return;
      if (opt.target && tool === 'text') return;

      const pointer = canvas.getScenePoint ? canvas.getScenePoint(opt.e) : canvas.getPointer(opt.e);
      const color = strokeColorRef.current;
      const size = brushSizeRef.current;
      let created = null;

      if (tool === 'rect') {
        created = new Rect({ left: pointer.x - 50, top: pointer.y - 35, width: 100, height: 70, fill: 'transparent', stroke: color, strokeWidth: size, rx: 6, ry: 6 });
      } else if (tool === 'circle') {
        created = new Circle({ left: pointer.x - 40, top: pointer.y - 40, radius: 40, fill: 'transparent', stroke: color, strokeWidth: size });
      } else if (tool === 'line') {
        created = new Line([pointer.x - 50, pointer.y, pointer.x + 50, pointer.y], { stroke: color, strokeWidth: size });
      } else if (tool === 'text') {
        created = new IText('Type here', { left: pointer.x, top: pointer.y, fill: color, fontSize: 20, fontFamily: 'Inter, system-ui, sans-serif' });
      } else if (tool === 'note') {
        created = new IText('Sticky note', { left: pointer.x - 60, top: pointer.y - 40, fill: '#1e293b', backgroundColor: '#fef08a', fontSize: 16, padding: 12, fontFamily: 'Inter, system-ui, sans-serif' });
      }

      if (created) {
        ensureObjId(created);
        canvas.add(created);
        canvas.setActiveObject(created);
        if ((tool === 'text' || tool === 'note') && typeof created.enterEditing === 'function') {
          created.enterEditing();
          created.selectAll?.();
        }
        canvas.requestRenderAll();
        setActiveTool('select');
        emitDelta('add', created, canvas);
      }
    };

    let lastPresenceEmit = 0;
    const onMouseMove = (opt) => {
      const sock = socketRef.current;
      if (!sock || !sock.connected || !roomName) return;
      const now = Date.now();
      if (now - lastPresenceEmit < 50) return;
      lastPresenceEmit = now;
      try {
        const pointer = canvas.getScenePoint ? canvas.getScenePoint(opt.e) : canvas.getPointer(opt.e);
        if (pointer) sock.emit('whiteboard-presence', { roomName, presence: { x: pointer.x, y: pointer.y } });
      } catch (_) {}
    };

    const onPathCreated = (opt) => {
      if (isRestoringRef.current || readOnlyRef.current) return;
      if (opt?.path) { ensureObjId(opt.path); emitDelta('add', opt.path, canvas); }
    };
    const onObjectModified = (opt) => {
      if (!isRestoringRef.current && !readOnlyRef.current && opt?.target) emitDelta('modify', opt.target, canvas);
    };
    const onObjectRemoved = (opt) => {
      if (!isRestoringRef.current && !readOnlyRef.current && opt?.target) emitDelta('remove', opt.target, canvas);
    };

    canvas.on('mouse:down', onMouseDown);
    canvas.on('mouse:move', onMouseMove);
    canvas.on('path:created', onPathCreated);
    canvas.on('object:modified', onObjectModified);
    canvas.on('object:removed', onObjectRemoved);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        const h = Math.floor(entry.contentRect.height);
        if (w < 10 || h < 10) continue; // Ignore hidden tab (display: none)
        canvas.setDimensions({ width: w, height: h });
        canvas.calcOffset();
        canvas.requestRenderAll();
      }
    });
    resizeObserver.observe(containerRef.current);

    const handleKeyDown = (e) => {
      if (readOnlyRef.current || (e.key !== 'Delete' && e.key !== 'Backspace')) return;
      const activeObj = canvas.getActiveObject();
      if (!activeObj || activeObj.isEditing) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      canvas.remove(activeObj);
      canvas.discardActiveObject();
      canvas.requestRenderAll();
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      resizeObserver.disconnect();
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (snapshotDebounceRef.current) clearTimeout(snapshotDebounceRef.current);
      canvas.dispose();
      fabricRef.current = null;
    };
  }, [roomName, applyToolToCanvas, emitDelta, loadSnapshotData, onEditorMount, pushHistory]);

  useEffect(() => {
    applyToolToCanvas(fabricRef.current, activeTool, strokeColor, brushSize, readOnly);
  }, [activeTool, strokeColor, brushSize, readOnly, isDark, applyToolToCanvas]);

  useEffect(() => {
    if (!activeSocket || !roomName) return;
    setIsConnected(activeSocket.connected);

    const onConnect = () => {
      setIsConnected(true);
      activeSocket.emit('join whiteboard', { roomName, username: currentUser?.username, color: currentUser?.color });
    };
    const onDisconnect = () => setIsConnected(false);
    const onInit = (data) => {
      if (data?.snapshot && data.snapshot !== '{}' && fabricRef.current) loadSnapshotData(fabricRef.current, data.snapshot, true);
    };
    const onRemoteChanges = ({ changes, snapshot, senderId }) => {
      if (senderId === activeSocket.id || !fabricRef.current) return;
      if (changes?.type === 'delta') applyRemoteDelta(fabricRef.current, changes);
      else if (changes?.type === 'snapshot-only') return;
      else if (snapshot) loadSnapshotData(fabricRef.current, snapshot, false);
    };
    const onRemotePresence = (data) => {
      if (!data || data.userId === activeSocket.id || !data.presence) return;
      const { userId, username, color, presence } = data;
      setRemoteCursors((prev) => ({
        ...prev,
        [userId]: { x: presence.x, y: presence.y, username: username || 'Guest', color: color || '#2563eb' }
      }));
      if (cursorTimersRef.current.has(userId)) clearTimeout(cursorTimersRef.current.get(userId));
      const timer = setTimeout(() => {
        setRemoteCursors((prev) => { const next = { ...prev }; delete next[userId]; return next; });
      }, 4000);
      cursorTimersRef.current.set(userId, timer);
    };
    const onUsers = (userList) => { if (onRosterUpdate) onRosterUpdate(userList || []); };
    const onUserLeft = ({ userId }) => {
      setRemoteCursors((prev) => { const next = { ...prev }; delete next[userId]; return next; });
    };
    const onCleared = ({ senderId }) => {
      if (senderId === activeSocket.id || !fabricRef.current) return;
      isRestoringRef.current = true;
      fabricRef.current.clear();
      fabricRef.current.backgroundColor = isDarkRef.current ? '#0f172a' : '#ffffff';
      fabricRef.current.requestRenderAll();
      isRestoringRef.current = false;
      try { localStorage.removeItem(`wb_fabric_${roomName}`); } catch (_) {}
    };

    activeSocket.on('connect', onConnect);
    activeSocket.on('disconnect', onDisconnect);
    activeSocket.on('whiteboard-init', onInit);
    activeSocket.on('whiteboard-remote-changes', onRemoteChanges);
    activeSocket.on('whiteboard-remote-presence', onRemotePresence);
    activeSocket.on('whiteboard-users', onUsers);
    activeSocket.on('whiteboard-user-left', onUserLeft);
    activeSocket.on('whiteboard-cleared', onCleared);

    if (activeSocket.connected) onConnect();
    else activeSocket.connect();

    return () => {
      activeSocket.off('connect', onConnect);
      activeSocket.off('disconnect', onDisconnect);
      activeSocket.off('whiteboard-init', onInit);
      activeSocket.off('whiteboard-remote-changes', onRemoteChanges);
      activeSocket.off('whiteboard-remote-presence', onRemotePresence);
      activeSocket.off('whiteboard-users', onUsers);
      activeSocket.off('whiteboard-user-left', onUserLeft);
      activeSocket.off('whiteboard-cleared', onCleared);
      activeSocket.emit('leave whiteboard', { roomName });
      cursorTimersRef.current.forEach((t) => clearTimeout(t));
      cursorTimersRef.current.clear();
    };
  }, [activeSocket, roomName, currentUser, onRosterUpdate, loadSnapshotData, applyRemoteDelta]);

  const handleUndo = () => {
    if (!fabricRef.current || historyIdxRef.current <= 0) return;
    historyIdxRef.current -= 1;
    const snap = historyRef.current[historyIdxRef.current];
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(historyIdxRef.current < historyRef.current.length - 1);
    loadSnapshotData(fabricRef.current, snap, false);
    if (socketRef.current?.connected) socketRef.current.emit('whiteboard-changes', { roomName, changes: { type: 'full' }, snapshot: snap });
  };

  const handleRedo = () => {
    if (!fabricRef.current || historyIdxRef.current >= historyRef.current.length - 1) return;
    historyIdxRef.current += 1;
    const snap = historyRef.current[historyIdxRef.current];
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(historyIdxRef.current < historyRef.current.length - 1);
    loadSnapshotData(fabricRef.current, snap, false);
    if (socketRef.current?.connected) socketRef.current.emit('whiteboard-changes', { roomName, changes: { type: 'full' }, snapshot: snap });
  };

  const handleClear = () => {
    if (!fabricRef.current || readOnly) return;
    if (!window.confirm('Clear the entire whiteboard for everyone?')) return;
    isRestoringRef.current = true;
    fabricRef.current.clear();
    fabricRef.current.backgroundColor = isDarkRef.current ? '#0f172a' : '#ffffff';
    fabricRef.current.requestRenderAll();
    isRestoringRef.current = false;
    pushHistory(JSON.stringify(fabricRef.current.toJSON(['_wbId'])));
    try { localStorage.removeItem(`wb_fabric_${roomName}`); } catch (_) {}
    if (socketRef.current?.connected) socketRef.current.emit('whiteboard-clear', { roomName });
  };

  const handleExportPng = () => {
    if (!fabricRef.current) return;
    try {
      const dataUrl = fabricRef.current.toDataURL({ format: 'png', multiplier: 2 });
      const link = document.createElement('a');
      link.download = `whiteboard-${roomName || 'sketch'}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.warn('[WHITEBOARD] Export error:', err);
    }
  };

  const tools = [
    { id: 'select', label: 'Select / Scroll', icon: MousePointer2 },
    { id: 'pen', label: 'Pen', icon: Pen },
    { id: 'line', label: 'Line', icon: Minus },
    { id: 'rect', label: 'Rectangle', icon: Square },
    { id: 'circle', label: 'Circle', icon: CircleIcon },
    { id: 'text', label: 'Text', icon: Type },
    { id: 'note', label: 'Note', icon: StickyNote },
    { id: 'eraser', label: 'Eraser', icon: Eraser }
  ];

  const allowScroll = readOnly || activeTool === 'select';

  return (
    <div
      ref={containerRef}
      style={{ height }}
      className={`whiteboard-canvas-container relative w-full min-h-[320px] overflow-hidden rounded-xl border ${
        isDark ? 'border-white/10 bg-[#0f172a]' : 'border-border bg-white'
      } ${allowScroll ? 'touch-pan-y' : 'touch-none overscroll-none'}`}
    >
      {/* Status Badge */}
      <div
        className={`pointer-events-none absolute top-3 right-3.5 z-20 inline-flex select-none items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold shadow-md backdrop-blur-md ${
          isDark
            ? 'border-white/15 bg-slate-900/80 text-slate-100'
            : 'border-slate-900/10 bg-white/90 text-slate-900'
        }`}
      >
        <span className={`h-2 w-2 rounded-full ${isConnected ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.7)]' : 'bg-amber-500'}`} />
        <span>{isConnected ? 'Live Sync' : 'Connecting...'}</span>
        <span className="text-[10px] font-medium opacity-70">&bull; {saveIndicator}</span>
      </div>

      {/* Fabric.js Canvas */}
      <canvas ref={canvasElRef} className="block" />

      {/* Remote Peer Cursors */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
        {Object.entries(remoteCursors).map(([userId, cursor]) => (
          <div
            key={userId}
            className="pointer-events-none absolute flex flex-col items-start transition-[left,top] duration-75 ease-out"
            style={{ left: `${cursor.x}px`, top: `${cursor.y}px` }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <path
                d="M5.65376 12.3673H5.46026L5.31717 12.4976L0.500002 16.8829L0.500002 1.19841L11.7841 12.3673H5.65376Z"
                fill={cursor.color || '#2563eb'}
                stroke="#ffffff"
                strokeWidth="1.5"
              />
            </svg>
            <span
              className="-mt-1 ml-3 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold text-white shadow"
              style={{ backgroundColor: cursor.color || '#2563eb' }}
            >
              {cursor.username}
            </span>
          </div>
        ))}
      </div>

      {/* Floating Bottom Glass Toolbar */}
      <div
        role="toolbar"
        aria-label="Whiteboard tools"
        className={`absolute bottom-[max(12px,env(safe-area-inset-bottom,12px))] left-1/2 z-30 flex max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-2 overflow-x-auto rounded-2xl border px-3 py-1.5 shadow-xl backdrop-blur-xl [scrollbar-width:none] ${
          isDark
            ? 'border-white/15 bg-slate-900/85'
            : 'border-slate-900/10 bg-white/90'
        }`}
      >
        {!readOnly && (
          <>
            <div className="inline-flex items-center gap-1">
              {tools.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTool(id)}
                  title={label}
                  aria-label={label}
                  className={`inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border-none transition ${
                    activeTool === id
                      ? 'bg-primary text-white shadow-sm'
                      : isDark
                        ? 'bg-transparent text-slate-300 hover:bg-white/10 hover:text-white'
                        : 'bg-transparent text-slate-700 hover:bg-slate-900/5 hover:text-slate-900'
                  }`}
                >
                  <Icon size={16} />
                </button>
              ))}
            </div>

            <span className={`h-5 w-px shrink-0 ${isDark ? 'bg-white/15' : 'bg-slate-900/10'}`} />

            <div className="inline-flex shrink-0 items-center gap-1.5">
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => { setStrokeColor(c); if (activeTool === 'eraser') setActiveTool('pen'); }}
                  title={`Color ${c}`}
                  aria-label={`Color ${c}`}
                  style={{ backgroundColor: c }}
                  className={`h-5 w-5 cursor-pointer rounded-full border-2 p-0 transition-transform ${
                    strokeColor === c
                      ? 'scale-125 border-primary'
                      : isDark ? 'border-white/25' : 'border-slate-900/20'
                  }`}
                />
              ))}
              <input
                type="color"
                value={strokeColor}
                onChange={(e) => { setStrokeColor(e.target.value); if (activeTool === 'eraser') setActiveTool('pen'); }}
                title="Custom color"
                aria-label="Custom color"
                className="h-6 w-6 cursor-pointer overflow-hidden rounded-full border-none bg-transparent p-0"
              />
            </div>

            <span className={`h-5 w-px shrink-0 ${isDark ? 'bg-white/15' : 'bg-slate-900/10'}`} />

            <input
              type="range"
              min={1}
              max={18}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              title={`Stroke width: ${brushSize}px`}
              aria-label="Stroke width"
              className="w-16 shrink-0 cursor-pointer accent-primary"
            />

            <span className={`h-5 w-px shrink-0 ${isDark ? 'bg-white/15' : 'bg-slate-900/10'}`} />

            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                title="Undo"
                aria-label="Undo"
                className={`inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border-none bg-transparent transition disabled:cursor-not-allowed disabled:opacity-35 ${
                  isDark ? 'text-slate-300 hover:bg-white/10' : 'text-slate-700 hover:bg-slate-900/5'
                }`}
              >
                <Undo2 size={16} />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!canRedo}
                title="Redo"
                aria-label="Redo"
                className={`inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border-none bg-transparent transition disabled:cursor-not-allowed disabled:opacity-35 ${
                  isDark ? 'text-slate-300 hover:bg-white/10' : 'text-slate-700 hover:bg-slate-900/5'
                }`}
              >
                <Redo2 size={16} />
              </button>
              <button
                type="button"
                onClick={handleClear}
                title="Clear board"
                aria-label="Clear board"
                className={`inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border-none bg-transparent transition ${
                  isDark ? 'text-slate-300 hover:bg-rose-500/20 hover:text-rose-400' : 'text-slate-700 hover:bg-rose-500/10 hover:text-rose-600'
                }`}
              >
                <Trash2 size={16} />
              </button>
            </div>

            <span className={`h-5 w-px shrink-0 ${isDark ? 'bg-white/15' : 'bg-slate-900/10'}`} />
          </>
        )}

        <button
          type="button"
          onClick={handleExportPng}
          title="Export as PNG"
          aria-label="Export as PNG"
          className={`inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border-none bg-transparent transition ${
            isDark ? 'text-slate-300 hover:bg-white/10' : 'text-slate-700 hover:bg-slate-900/5'
          }`}
        >
          <Download size={16} />
        </button>
      </div>
    </div>
  );
}
