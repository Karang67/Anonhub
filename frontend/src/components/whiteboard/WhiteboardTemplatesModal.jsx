/**
 * @file WhiteboardTemplatesModal.jsx
 * @description Gallery modal for starting or appending predefined whiteboard layouts (Phase 4).
 */

import React, { useState } from 'react';
import { LayoutTemplate, X, Plus, Replace } from 'lucide-react';
import { WHITEBOARD_TEMPLATES } from './whiteboardTemplates';

export default function WhiteboardTemplatesModal({
  isOpen,
  hasExistingObjects,
  onApply,
  onClose,
  isDark
}) {
  const [selectedId, setSelectedId] = useState('brainstorming');
  if (!isOpen) return null;

  const selected = WHITEBOARD_TEMPLATES.find((t) => t.id === selectedId) || WHITEBOARD_TEMPLATES[0];
  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/98 text-slate-100'
    : 'border-border bg-surface text-foreground';

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1500] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[86dvh] w-full max-w-[720px] flex-col overflow-hidden rounded-2xl border shadow-2xl ${surfaceCls}`}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-bold">
            <LayoutTemplate size={17} className="text-primary" />
            <span>Whiteboard Templates</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close templates"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border-none bg-transparent text-muted hover:bg-foreground/10 hover:text-foreground"
          >
            <X size={16} />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-4 sm:grid-cols-2 md:grid-cols-3">
          {WHITEBOARD_TEMPLATES.map((tpl) => {
            const active = tpl.id === selectedId;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setSelectedId(tpl.id)}
                className={`flex cursor-pointer flex-col items-start gap-2 rounded-xl border p-3 text-left transition ${
                  active
                    ? 'border-primary bg-primary/10 ring-1 ring-primary/40'
                    : 'border-border bg-canvas/60 hover:border-primary/40'
                }`}
              >
                <div
                  className="flex h-16 w-full items-center justify-center rounded-lg border border-dashed"
                  style={{ borderColor: tpl.accent, backgroundColor: `${tpl.accent}18` }}
                >
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: tpl.accent }} />
                  <span className="ml-2 h-2 w-12 rounded-full opacity-50" style={{ backgroundColor: tpl.accent }} />
                </div>
                <div>
                  <div className="text-xs font-bold text-foreground">{tpl.name}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-muted">{tpl.description}</div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-3">
          <span className="text-[11px] text-muted">
            Selected: <strong className="text-foreground">{selected.name}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-lg border border-border bg-canvas px-3 py-1.5 text-xs font-semibold text-foreground hover:opacity-90"
            >
              Cancel
            </button>
            {hasExistingObjects && selected.id !== 'blank' && (
              <button
                type="button"
                onClick={() => { onApply(selected, 'append'); onClose(); }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-primary/40 bg-primary/15 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/25"
              >
                <Plus size={13} /> Add to Board
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (hasExistingObjects && !window.confirm(`Replace existing board objects with "${selected.name}"?`)) return;
                onApply(selected, 'replace');
                onClose();
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border-none bg-primary px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90"
            >
              <Replace size={13} /> {hasExistingObjects ? 'Replace Board' : 'Use Template'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
