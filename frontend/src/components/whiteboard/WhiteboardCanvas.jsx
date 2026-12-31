/**
 * @file WhiteboardCanvas.jsx
 * @description Real-time collaborative Whiteboard component powered by Fabric.js v7.
 * Zero license key required — works seamlessly on localhost and all production domains.
 * Supports freehand pen, shapes (rect/circle/line), text, sticky notes, undo/redo,
 * PNG export, clear, live multiplayer sync via Socket.IO, and remote peer cursors.
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Canvas, PencilBrush, Rect, Circle, Line, IText } from 'fabric';
import {
  MousePointer2,
  Pen,
  Minus,
  Square,
  Circle as CircleIcon,
  Type,
  StickyNote,
  Eraser,
  Undo2,
  Redo2,
  Trash2,
  Download
} from 'lucide-react';
import { initSocket } from '../../services/socket';
import './WhiteboardCanvas.css';

const PRESET_COLORS = [
  '#e11d48',
  '#2563eb',
  '#10b981',
  '#f59e0b',
  '#8b5cf6',
  '#0f172a',
  '#ffffff'
];

const DARK_THEMES = new Set(['dark', 'dracula', 'cyberpunk', 'ocean', 'midnight']);

function isDarkThemeActive() {
  const t = document.documentElement.getAttribute('data-theme') || 'modern';
  return DARK_THEMES.has(t);
}

function isValidFabricSnapshot(parsed) {
  return Boolean(parsed && typeof parsed === 'object' && Array.isArray(parsed.objects));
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
  const socketInstanceRef = useRef(null);

  if (!socketInstanceRef.current) {
    socketInstanceRef.current = socket && socket.connected ? socket : initSocket();
  }
  const activeSocket = socketInstanceRef.current;

  const [isConnected, setIsConnected] = useState(false);
  const [saveIndicator, setSaveIndicator] = useState('Saved');
  const [activeTool, setActiveTool] = useState('pen'); // select | pen | line | rect | circle | text | note | eraser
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
  const activeToolRef = useRef(activeTool);
  const strokeColorRef = useRef(strokeColor);
  const brushSizeRef = useRef(brushSize);
  const readOnlyRef = useRef(readOnly);
  const isDarkRef = useRef(isDark);

  useEffect(() => { activeToolRef.current = activeTool; }, [activeTool]);
  useEffect(() => { strokeColorRef.current = strokeColor; }, [strokeColor]);
  useEffect(() => { brushSizeRef.current = brushSize; }, [brushSize]);
  useEffect(() => { readOnlyRef.current = readOnly; }, [readOnly]);
  useEffect(() => { isDarkRef.current = isDark; }, [isDark]);

  // Listen for global theme changes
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
    if (next.length > 40) next.shift();
    historyRef.current = next;
    historyIdxRef.current = next.length - 1;
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(false);
  }, []);

  const broadcastSnapshot = useCallback((canvas) => {
    if (!canvas || isRestoringRef.current) return;
    try {
      const jsonObj = canvas.toJSON();
      const jsonStr = JSON.stringify(jsonObj);
      pushHistory(jsonStr);
      try {
        localStorage.setItem(`wb_fabric_${roomName}`, jsonStr);
      } catch (_) {}

      if (activeSocket && activeSocket.connected) {
        setSaveIndicator('Saving...');
        activeSocket.emit('whiteboard-changes', {
          roomName,
          changes: { type: 'full' },
          snapshot: jsonStr
        });
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => setSaveIndicator('Saved'), 500);
      }
    } catch (err) {
      console.warn('[WHITEBOARD] Snapshot error:', err);
    }
  }, [activeSocket, roomName, pushHistory]);

  const loadSnapshotData = useCallback((canvas, rawSnapshot, saveToHistory = true) => {
    if (!canvas || !rawSnapshot || rawSnapshot === '{}') return;
    try {
      const parsed = typeof rawSnapshot === 'string' ? JSON.parse(rawSnapshot) : rawSnapshot;
      if (!isValidFabricSnapshot(parsed)) return;
      isRestoringRef.current = true;
      canvas.loadFromJSON(parsed).then(() => {
        canvas.backgroundColor = isDarkRef.current ? '#0f172a' : '#ffffff';
        canvas.requestRenderAll();
        isRestoringRef.current = false;
        if (saveToHistory) {
          pushHistory(JSON.stringify(parsed));
        }
      }).catch((err) => {
        isRestoringRef.current = false;
        console.warn('[WHITEBOARD] loadFromJSON warning:', err);
      });
    } catch (err) {
      isRestoringRef.current = false;
      console.warn('[WHITEBOARD] Snapshot parse warning:', err);
    }
  }, [pushHistory]);

  // Apply tool settings to Fabric canvas
  const applyToolToCanvas = useCallback((canvas, tool, color, width, isRO) => {
    if (!canvas) return;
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
      canvas.freeDrawingBrush = brush;
    } else if (tool === 'eraser') {
      canvas.isDrawingMode = true;
      canvas.selection = false;
      const brush = new PencilBrush(canvas);
      brush.color = isDarkRef.current ? '#0f172a' : '#ffffff';
      brush.width = Math.max(width * 4, 16);
      canvas.freeDrawingBrush = brush;
    } else if (tool === 'select') {
      canvas.isDrawingMode = false;
      canvas.selection = true;
    } else {
      canvas.isDrawingMode = false;
      canvas.selection = false;
    }
  }, []);

  // Initialize Fabric.js Canvas
  useEffect(() => {
    if (!canvasElRef.current || !containerRef.current) return;

    const rect = containerRef.current.getBoundingClientRect();
    const initW = Math.max(Math.floor(rect.width), 300);
    const initH = Math.max(Math.floor(rect.height), 300);

    const canvas = new Canvas(canvasElRef.current, {
      width: initW,
      height: initH,
      backgroundColor: isDarkRef.current ? '#0f172a' : '#ffffff',
      preserveObjectStacking: true
    });

    fabricRef.current = canvas;
    applyToolToCanvas(canvas, activeToolRef.current, strokeColorRef.current, brushSizeRef.current, readOnlyRef.current);

    // Seed empty state into history
    pushHistory(JSON.stringify(canvas.toJSON()));

    // Restore local cache if present
    try {
      const cached = localStorage.getItem(`wb_fabric_${roomName}`);
      if (cached) {
        loadSnapshotData(canvas, cached, true);
      }
    } catch (_) {}

    if (onEditorMount) {
      onEditorMount(canvas);
    }

    // Shape / Text placement handler
    const onMouseDown = (opt) => {
      if (readOnlyRef.current) return;
      const tool = activeToolRef.current;
      if (tool === 'pen' || tool === 'select' || tool === 'eraser') return;

      // Ignore click on existing object when editing text
      if (opt.target && tool === 'text') return;

      const pointer = canvas.getScenePoint ? canvas.getScenePoint(opt.e) : canvas.getPointer(opt.e);
      const color = strokeColorRef.current;
      const size = brushSizeRef.current;
      let created = null;

      if (tool === 'rect') {
        created = new Rect({
          left: pointer.x - 50,
          top: pointer.y - 35,
          width: 100,
          height: 70,
          fill: 'transparent',
          stroke: color,
          strokeWidth: size,
          rx: 6,
          ry: 6
        });
      } else if (tool === 'circle') {
        created = new Circle({
          left: pointer.x - 40,
          top: pointer.y - 40,
          radius: 40,
          fill: 'transparent',
          stroke: color,
          strokeWidth: size
        });
      } else if (tool === 'line') {
        created = new Line([pointer.x - 50, pointer.y, pointer.x + 50, pointer.y], {
          stroke: color,
          strokeWidth: size
        });
      } else if (tool === 'text') {
        created = new IText('Type here', {
          left: pointer.x,
          top: pointer.y,
          fill: color,
          fontSize: 20,
          fontFamily: 'Inter, system-ui, sans-serif'
        });
      } else if (tool === 'note') {
        created = new IText('Sticky note', {
          left: pointer.x - 60,
          top: pointer.y - 40,
          fill: '#1e293b',
          backgroundColor: '#fef08a',
          fontSize: 16,
          padding: 12,
          fontFamily: 'Inter, system-ui, sans-serif'
        });
      }

      if (created) {
        canvas.add(created);
        canvas.setActiveObject(created);
        if ((tool === 'text' || tool === 'note') && typeof created.enterEditing === 'function') {
          created.enterEditing();
          created.selectAll?.();
        }
        canvas.requestRenderAll();
        setActiveTool('select');
        broadcastSnapshot(canvas);
      }
    };

    let lastPresenceEmit = 0;

    const onMouseMove = (opt) => {
      if (!activeSocket || !activeSocket.connected || !roomName) return;
      const now = Date.now();
      if (now - lastPresenceEmit < 50) return;
      lastPresenceEmit = now;
      try {
        const pointer = canvas.getScenePoint ? canvas.getScenePoint(opt.e) : canvas.getPointer(opt.e);
        if (pointer) {
          activeSocket.emit('whiteboard-presence', {
            roomName,
            presence: { x: pointer.x, y: pointer.y }
          });
        }
      } catch (_) {}
    };

    const onPathOrObjectChange = () => {
      if (!isRestoringRef.current && !readOnlyRef.current) {
        broadcastSnapshot(canvas);
      }
    };

    canvas.on('mouse:down', onMouseDown);
    canvas.on('mouse:move', onMouseMove);
    canvas.on('path:created', onPathOrObjectChange);
    canvas.on('object:modified', onPathOrObjectChange);
    canvas.on('object:removed', onPathOrObjectChange);

    // Responsive auto-resize via ResizeObserver
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.floor(entry.contentRect.width), 200);
        const h = Math.max(Math.floor(entry.contentRect.height), 200);
        canvas.setDimensions({ width: w, height: h });
        canvas.requestRenderAll();
      }
    });
    resizeObserver.observe(containerRef.current);

    // Delete selected object with Backspace/Delete key
    const handleKeyDown = (e) => {
      if (readOnlyRef.current) return;
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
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
      canvas.dispose();
      fabricRef.current = null;
    };
  }, [roomName, applyToolToCanvas, broadcastSnapshot, loadSnapshotData, onEditorMount, pushHistory, activeSocket]);

  // Update brush/tool whenever settings change
  useEffect(() => {
    applyToolToCanvas(fabricRef.current, activeTool, strokeColor, brushSize, readOnly);
  }, [activeTool, strokeColor, brushSize, readOnly, isDark, applyToolToCanvas]);

  // Socket.IO multiplayer sync
  useEffect(() => {
    if (!activeSocket || !roomName) return;

    setIsConnected(activeSocket.connected);

    const onConnect = () => {
      setIsConnected(true);
      activeSocket.emit('join whiteboard', {
        roomName,
        username: currentUser?.username,
        color: currentUser?.color
      });
    };

    const onDisconnect = () => {
      setIsConnected(false);
    };

    const onInit = (data) => {
      if (data && data.snapshot && data.snapshot !== '{}' && fabricRef.current) {
        loadSnapshotData(fabricRef.current, data.snapshot, true);
      }
    };

    const onRemoteChanges = ({ snapshot, senderId }) => {
      if (senderId === activeSocket.id || !fabricRef.current || !snapshot) return;
      loadSnapshotData(fabricRef.current, snapshot, false);
    };

    const onRemotePresence = (data) => {
      if (!data || data.userId === activeSocket.id || !data.presence) return;
      const { userId, username, color, presence } = data;
      setRemoteCursors((prev) => ({
        ...prev,
        [userId]: { x: presence.x, y: presence.y, username: username || 'Guest', color: color || '#2563eb' }
      }));

      if (cursorTimersRef.current.has(userId)) {
        clearTimeout(cursorTimersRef.current.get(userId));
      }
      const timer = setTimeout(() => {
        setRemoteCursors((prev) => {
          const next = { ...prev };
          delete next[userId];
          return next;
        });
      }, 4000);
      cursorTimersRef.current.set(userId, timer);
    };

    const onUsers = (userList) => {
      if (onRosterUpdate) onRosterUpdate(userList || []);
    };

    const onUserLeft = ({ userId }) => {
      setRemoteCursors((prev) => {
        const next = { ...prev };
        delete next[userId];
        return next;
      });
    };

    const onCleared = ({ senderId }) => {
      if (senderId === activeSocket.id || !fabricRef.current) return;
      isRestoringRef.current = true;
      fabricRef.current.clear();
      fabricRef.current.backgroundColor = isDarkRef.current ? '#0f172a' : '#ffffff';
      fabricRef.current.requestRenderAll();
      isRestoringRef.current = false;
      try {
        localStorage.removeItem(`wb_fabric_${roomName}`);
      } catch (_) {}
    };

    activeSocket.on('connect', onConnect);
    activeSocket.on('disconnect', onDisconnect);
    activeSocket.on('whiteboard-init', onInit);
    activeSocket.on('whiteboard-remote-changes', onRemoteChanges);
    activeSocket.on('whiteboard-remote-presence', onRemotePresence);
    activeSocket.on('whiteboard-users', onUsers);
    activeSocket.on('whiteboard-user-left', onUserLeft);
    activeSocket.on('whiteboard-cleared', onCleared);

    if (activeSocket.connected) {
      onConnect();
    } else {
      activeSocket.connect();
    }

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
  }, [activeSocket, roomName, currentUser, onRosterUpdate, loadSnapshotData]);

  const handleUndo = () => {
    if (!fabricRef.current || historyIdxRef.current <= 0) return;
    historyIdxRef.current -= 1;
    const snap = historyRef.current[historyIdxRef.current];
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(historyIdxRef.current < historyRef.current.length - 1);
    loadSnapshotData(fabricRef.current, snap, false);
    if (activeSocket && activeSocket.connected) {
      activeSocket.emit('whiteboard-changes', { roomName, changes: { type: 'full' }, snapshot: snap });
    }
  };

  const handleRedo = () => {
    if (!fabricRef.current || historyIdxRef.current >= historyRef.current.length - 1) return;
    historyIdxRef.current += 1;
    const snap = historyRef.current[historyIdxRef.current];
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(historyIdxRef.current < historyRef.current.length - 1);
    loadSnapshotData(fabricRef.current, snap, false);
    if (activeSocket && activeSocket.connected) {
      activeSocket.emit('whiteboard-changes', { roomName, changes: { type: 'full' }, snapshot: snap });
    }
  };

  const handleClear = () => {
    if (!fabricRef.current || readOnly) return;
    if (!window.confirm('Clear the entire whiteboard for everyone?')) return;
    isRestoringRef.current = true;
    fabricRef.current.clear();
    fabricRef.current.backgroundColor = isDarkRef.current ? '#0f172a' : '#ffffff';
    fabricRef.current.requestRenderAll();
    isRestoringRef.current = false;
    pushHistory(JSON.stringify(fabricRef.current.toJSON()));
    try {
      localStorage.removeItem(`wb_fabric_${roomName}`);
    } catch (_) {}
    if (activeSocket && activeSocket.connected) {
      activeSocket.emit('whiteboard-clear', { roomName });
    }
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
    { id: 'select', label: 'Select', icon: MousePointer2 },
    { id: 'pen', label: 'Pen', icon: Pen },
    { id: 'line', label: 'Line', icon: Minus },
    { id: 'rect', label: 'Rectangle', icon: Square },
    { id: 'circle', label: 'Circle', icon: CircleIcon },
    { id: 'text', label: 'Text', icon: Type },
    { id: 'note', label: 'Note', icon: StickyNote },
    { id: 'eraser', label: 'Eraser', icon: Eraser }
  ];

  return (
    <div
      ref={containerRef}
      className={`whiteboard-canvas-container ${isDark ? 'wb-dark' : 'wb-light'}`}
      style={{ height, position: 'relative', width: '100%', overflow: 'hidden' }}
    >
      {/* Real-time Status Badge */}
      <div className="whiteboard-status-badge">
        <div className={`status-dot ${isConnected ? 'connected' : 'connecting'}`} />
        <span>{isConnected ? 'Live Sync' : 'Connecting...'}</span>
        <span className="save-indicator">&bull; {saveIndicator}</span>
      </div>

      {/* Fabric.js Canvas */}
      <canvas ref={canvasElRef} className="wb-fabric-el" />

      {/* Remote Peer Cursors */}
      <div className="remote-cursors-layer" aria-hidden="true">
        {Object.entries(remoteCursors).map(([userId, cursor]) => (
          <div
            key={userId}
            className="remote-cursor-item"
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
            <span className="remote-cursor-label" style={{ backgroundColor: cursor.color || '#2563eb' }}>
              {cursor.username}
            </span>
          </div>
        ))}
      </div>

      {/* Floating Bottom Toolbar */}
      <div className="wb-toolbar" role="toolbar" aria-label="Whiteboard tools">
        {!readOnly && (
          <>
            <div className="wb-tool-group">
              {tools.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  className={`wb-tool-btn ${activeTool === id ? 'active' : ''}`}
                  onClick={() => setActiveTool(id)}
                  title={label}
                  aria-label={label}
                >
                  <Icon size={16} />
                </button>
              ))}
            </div>

            <div className="wb-divider" />

            <div className="wb-color-group">
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`wb-color-dot ${strokeColor === c ? 'active' : ''}`}
                  style={{ backgroundColor: c }}
                  onClick={() => {
                    setStrokeColor(c);
                    if (activeTool === 'eraser') setActiveTool('pen');
                  }}
                  title={`Color ${c}`}
                  aria-label={`Color ${c}`}
                />
              ))}
              <input
                type="color"
                className="wb-color-picker"
                value={strokeColor}
                onChange={(e) => {
                  setStrokeColor(e.target.value);
                  if (activeTool === 'eraser') setActiveTool('pen');
                }}
                title="Custom color"
                aria-label="Custom color"
              />
            </div>

            <div className="wb-divider" />

            <input
              type="range"
              className="wb-size-slider"
              min={1}
              max={18}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              title={`Stroke width: ${brushSize}px`}
              aria-label="Stroke width"
            />

            <div className="wb-divider" />

            <div className="wb-tool-group">
              <button type="button" className="wb-tool-btn" onClick={handleUndo} disabled={!canUndo} title="Undo" aria-label="Undo">
                <Undo2 size={16} />
              </button>
              <button type="button" className="wb-tool-btn" onClick={handleRedo} disabled={!canRedo} title="Redo" aria-label="Redo">
                <Redo2 size={16} />
              </button>
              <button type="button" className="wb-tool-btn wb-danger-btn" onClick={handleClear} title="Clear board" aria-label="Clear board">
                <Trash2 size={16} />
              </button>
            </div>

            <div className="wb-divider" />
          </>
        )}

        <button type="button" className="wb-tool-btn" onClick={handleExportPng} title="Export as PNG" aria-label="Export as PNG">
          <Download size={16} />
        </button>
      </div>
    </div>
  );
}
