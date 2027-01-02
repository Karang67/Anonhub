/**
 * @file WhiteboardExportModal.jsx
 * @description Export dialog supporting PNG, JPEG, SVG, and zero-dependency native Print-to-PDF.
 */

import React, { useState } from 'react';
import { Download, X } from 'lucide-react';

export default function WhiteboardExportModal({
  isOpen,
  onExport,
  onClose,
  isDark
}) {
  const [format, setFormat] = useState('png');
  const [scope, setScope] = useState('full');
  const [scale, setScale] = useState(2);
  const [transparent, setTransparent] = useState(false);

  if (!isOpen) return null;

  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/98 text-slate-100'
    : 'border-border bg-surface text-foreground';

  const pillCls = (active) =>
    `cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
      active
        ? 'border-primary bg-primary text-white'
        : 'border-border bg-canvas text-foreground hover:border-primary/40'
    }`;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1500] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`flex w-full max-w-[380px] flex-col gap-4 rounded-2xl border p-5 shadow-2xl ${surfaceCls}`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Download size={16} className="text-primary" />
            <span>Export Whiteboard</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-none bg-transparent text-muted hover:bg-foreground/10"
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] font-bold tracking-wide text-muted uppercase">Format</span>
          <div className="grid grid-cols-4 gap-1.5">
            {['png', 'jpeg', 'svg', 'pdf'].map((f) => (
              <button key={f} type="button" onClick={() => setFormat(f)} className={pillCls(format === f)}>
                {f.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] font-bold tracking-wide text-muted uppercase">Area</span>
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" onClick={() => setScope('full')} className={pillCls(scope === 'full')}>Full Board</button>
            <button type="button" onClick={() => setScope('viewport')} className={pillCls(scope === 'viewport')}>Visible Viewport</button>
          </div>
        </div>

        {(format === 'png' || format === 'jpeg' || format === 'pdf') && (
          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold tracking-wide text-muted uppercase">Resolution</span>
            <div className="grid grid-cols-3 gap-1.5">
              {[1, 2, 3].map((s) => (
                <button key={s} type="button" onClick={() => setScale(s)} className={pillCls(scale === s)}>
                  {s}x
                </button>
              ))}
            </div>
          </div>
        )}

        {(format === 'png' || format === 'svg') && (
          <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={transparent}
              onChange={(e) => setTransparent(e.target.checked)}
              className="accent-primary"
            />
            Transparent background
          </label>
        )}

        {format === 'pdf' && (
          <p className="m-0 rounded-lg border border-border bg-canvas/70 px-2.5 py-2 text-[11px] text-muted">
            Opens a clean print-to-PDF preview preserving board aspect ratio without toolbars or cursors.
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg border border-border bg-canvas px-3.5 py-1.5 text-xs font-semibold text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => { onExport({ format, scope, scale, transparent }); onClose(); }}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border-none bg-primary px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            <Download size={13} /> Export {format.toUpperCase()}
          </button>
        </div>
      </div>
    </div>
  );
}
