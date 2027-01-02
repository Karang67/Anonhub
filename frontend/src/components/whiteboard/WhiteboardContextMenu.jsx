/**
 * @file WhiteboardContextMenu.jsx
 * @description Right-click / contextual action menu for AnonHub Whiteboard objects (Phase 3).
 * Adapts to single, multi-selection, group, and locked states.
 */

import React, { useEffect, useRef } from 'react';
import {
  Copy, Scissors, CopyPlus, Trash2, Lock, Unlock,
  Group, Ungroup, ArrowUpToLine, ArrowDownToLine,
  ArrowUp, ArrowDown, SlidersHorizontal, PackagePlus
} from 'lucide-react';

export default function WhiteboardContextMenu({
  position,
  canGroup,
  canUngroup,
  isLocked,
  hasSelection,
  onAction,
  onClose,
  isDark
}) {
  const menuRef = useRef(null);

  useEffect(() => {
    if (!position) return;
    const handleOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) onClose();
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [position, onClose]);

  if (!position) return null;

  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/95 text-slate-100'
    : 'border-border bg-surface/98 text-foreground';

  const itemCls = (danger = false) =>
    `flex w-full cursor-pointer items-center justify-between gap-4 rounded-lg border-none bg-transparent px-2.5 py-2 text-left text-xs font-medium transition ${
      danger
        ? 'text-red-500 hover:bg-red-500/15'
        : 'text-foreground hover:bg-primary/12 hover:text-primary'
    }`;

  const run = (action) => {
    onAction(action);
    onClose();
  };

  // Clamp position inside viewport
  const left = Math.min(position.x, window.innerWidth - 220);
  const top = Math.min(position.y, window.innerHeight - 360);

  return (
    <div
      ref={menuRef}
      role="menu"
      style={{ left: `${Math.max(8, left)}px`, top: `${Math.max(8, top)}px` }}
      className={`fixed z-[1000] flex min-w-[205px] flex-col gap-0.5 rounded-xl border p-1.5 shadow-2xl backdrop-blur-xl ${surfaceCls}`}
      onContextMenu={(e) => e.preventDefault()}
    >
      {hasSelection && (
        <>
          <button type="button" role="menuitem" className={itemCls()} onClick={() => run('copy')}>
            <span className="inline-flex items-center gap-2"><Copy size={13} /> Copy</span>
            <span className="text-[10px] text-muted">Ctrl+C</span>
          </button>
          <button type="button" role="menuitem" className={itemCls()} onClick={() => run('cut')}>
            <span className="inline-flex items-center gap-2"><Scissors size={13} /> Cut</span>
            <span className="text-[10px] text-muted">Ctrl+X</span>
          </button>
          <button type="button" role="menuitem" className={itemCls()} onClick={() => run('duplicate')}>
            <span className="inline-flex items-center gap-2"><CopyPlus size={13} /> Duplicate</span>
            <span className="text-[10px] text-muted">Ctrl+D</span>
          </button>
          <button type="button" role="menuitem" className={itemCls()} onClick={() => run('save-component')}>
            <span className="inline-flex items-center gap-2"><PackagePlus size={13} /> Save as Component</span>
          </button>

          <div className="my-1 h-px bg-border" />

          <button type="button" role="menuitem" className={itemCls()} onClick={() => run(isLocked ? 'unlock' : 'lock')}>
            <span className="inline-flex items-center gap-2">
              {isLocked ? <Unlock size={13} /> : <Lock size={13} />}
              {isLocked ? 'Unlock' : 'Lock'}
            </span>
          </button>

          {canGroup && (
            <button type="button" role="menuitem" className={itemCls()} onClick={() => run('group')}>
              <span className="inline-flex items-center gap-2"><Group size={13} /> Group</span>
              <span className="text-[10px] text-muted">Ctrl+G</span>
            </button>
          )}
          {canUngroup && (
            <button type="button" role="menuitem" className={itemCls()} onClick={() => run('ungroup')}>
              <span className="inline-flex items-center gap-2"><Ungroup size={13} /> Ungroup</span>
              <span className="text-[10px] text-muted">Ctrl+⇧+G</span>
            </button>
          )}

          <div className="my-1 h-px bg-border" />

          <button type="button" role="menuitem" className={itemCls()} onClick={() => run('front')}>
            <span className="inline-flex items-center gap-2"><ArrowUpToLine size={13} /> Bring to Front</span>
          </button>
          <button type="button" role="menuitem" className={itemCls()} onClick={() => run('forward')}>
            <span className="inline-flex items-center gap-2"><ArrowUp size={13} /> Bring Forward</span>
          </button>
          <button type="button" role="menuitem" className={itemCls()} onClick={() => run('backward')}>
            <span className="inline-flex items-center gap-2"><ArrowDown size={13} /> Send Backward</span>
          </button>
          <button type="button" role="menuitem" className={itemCls()} onClick={() => run('back')}>
            <span className="inline-flex items-center gap-2"><ArrowDownToLine size={13} /> Send to Back</span>
          </button>

          <div className="my-1 h-px bg-border" />

          <button type="button" role="menuitem" className={itemCls()} onClick={() => run('properties')}>
            <span className="inline-flex items-center gap-2"><SlidersHorizontal size={13} /> Properties</span>
          </button>
          <button type="button" role="menuitem" className={itemCls(true)} onClick={() => run('delete')}>
            <span className="inline-flex items-center gap-2"><Trash2 size={13} /> Delete</span>
            <span className="text-[10px] opacity-70">Del</span>
          </button>
        </>
      )}

      {!hasSelection && (
        <button type="button" role="menuitem" className={itemCls()} onClick={() => run('paste')}>
          <span className="inline-flex items-center gap-2"><Copy size={13} /> Paste Here</span>
          <span className="text-[10px] text-muted">Ctrl+V</span>
        </button>
      )}
    </div>
  );
}
