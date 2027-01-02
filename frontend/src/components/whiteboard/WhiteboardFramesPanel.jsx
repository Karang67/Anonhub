/**
 * @file WhiteboardFramesPanel.jsx
 * @description Panel for managing named frames/sections (create, rename, recolor,
 * reorder, delete, zoom-to-frame, and enter presentation mode).
 */

import React from 'react';
import { Frame, Plus, Trash2, Play, X, Crosshair, ArrowUp, ArrowDown } from 'lucide-react';
import { FRAME_BG_PRESETS } from './whiteboardHelpers';

export default function WhiteboardFramesPanel({
  frames,
  onCreateFrame,
  onRenameFrame,
  onRecolorFrame,
  onReorderFrame,
  onDeleteFrame,
  onFocusFrame,
  onStartPresentation,
  onClose,
  isDark
}) {
  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/92 text-slate-100'
    : 'border-border bg-surface/95 text-foreground';

  return (
    <div
      role="region"
      aria-label="Frames and sections"
      className={`absolute top-14 right-3 z-30 flex max-h-[calc(100%-130px)] w-[256px] flex-col gap-2 overflow-hidden rounded-xl border shadow-xl backdrop-blur-xl ${surfaceCls}`}
    >
      <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide uppercase">
          <Frame size={13} className="text-primary" />
          Frames ({frames.length})
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onStartPresentation}
            title="Start Presentation Mode"
            disabled={!frames.length}
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-primary/40 bg-primary/15 px-2 text-[10px] font-bold text-primary hover:bg-primary/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Play size={10} /> Present
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close frames panel"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="px-3">
        <button
          type="button"
          onClick={onCreateFrame}
          className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-primary/50 bg-primary/10 px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20"
        >
          <Plus size={13} /> New Frame
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 pb-3">
        {frames.length === 0 ? (
          <p className="py-4 text-center text-[11px] text-muted">
            No frames yet. Create a frame to organize sections or present slides.
          </p>
        ) : (
          frames.map((frame, idx) => (
            <div key={frame.id} className="flex flex-col gap-1.5 rounded-lg border border-border bg-canvas/70 p-2">
              <div className="flex items-center gap-1">
                <span className="shrink-0 rounded bg-foreground/10 px-1.5 py-0.5 text-[10px] font-bold text-muted">
                  {idx + 1}
                </span>
                <input
                  type="text"
                  value={frame.name}
                  onChange={(e) => onRenameFrame(frame.id, e.target.value)}
                  aria-label={`Frame ${idx + 1} name`}
                  className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-xs font-semibold text-foreground outline-none focus:border-primary focus:bg-surface"
                />
                <button
                  type="button"
                  onClick={() => onFocusFrame(frame.id)}
                  title="Zoom to frame"
                  className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10 hover:text-primary"
                >
                  <Crosshair size={12} />
                </button>
              </div>

              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1">
                  {FRAME_BG_PRESETS.map((p) => {
                    const bg = isDark ? p.dark : p.light;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        title={p.label}
                        onClick={() => onRecolorFrame(frame.id, bg)}
                        style={{ backgroundColor: bg }}
                        className={`h-4 w-4 cursor-pointer rounded-full border p-0 ${
                          frame.bg === bg ? 'scale-110 border-primary' : 'border-black/20'
                        }`}
                      />
                    );
                  })}
                </div>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => onReorderFrame(frame.id, -1)}
                    title="Move earlier"
                    className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10 disabled:opacity-30"
                  >
                    <ArrowUp size={11} />
                  </button>
                  <button
                    type="button"
                    disabled={idx === frames.length - 1}
                    onClick={() => onReorderFrame(frame.id, 1)}
                    title="Move later"
                    className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10 disabled:opacity-30"
                  >
                    <ArrowDown size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteFrame(frame.id)}
                    title="Delete frame"
                    className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border-none bg-transparent text-red-500 hover:bg-red-500/15"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
