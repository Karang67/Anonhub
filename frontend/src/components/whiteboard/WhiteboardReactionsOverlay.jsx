/**
 * @file WhiteboardReactionsOverlay.jsx
 * @description Ephemeral floating emoji reactions & raised-hand indicator overlay (Phase 6F-2).
 * Strictly pointer-events-none so canvas drawing, panning, and selection are never intercepted.
 * Respects prefers-reduced-motion via Tailwind motion-safe utilities.
 */

import React from 'react';
import { Hand } from 'lucide-react';

export const WB_REACTIONS = ['👍', '❤️', '👏', '🎉', '❓'];
export const REACTION_TTL_MS = 3000;
export const MAX_VISIBLE_REACTIONS = 12;

export default function WhiteboardReactionsOverlay({
  reactions = [],
  raisedHands = [],
  isDark = false
}) {
  const pillCls = isDark
    ? 'border-white/15 bg-slate-900/90 text-slate-100'
    : 'border-border bg-surface/95 text-foreground';

  return (
    <>
      {/* Active Raised-Hand Indicator (ARIA live region) */}
      <div
        role="status"
        aria-live="polite"
        aria-label="Raised hands"
        className="pointer-events-none absolute top-14 left-3 z-20 flex max-w-[260px] flex-wrap gap-1.5"
      >
        {raisedHands.map((entry) => (
          <div
            key={entry.userId}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold shadow-md backdrop-blur-md ${pillCls}`}
          >
            <Hand size={12} className="shrink-0 text-amber-500" aria-hidden="true" />
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: entry.color || '#2563EB' }}
              aria-hidden="true"
            />
            <span className="max-w-[140px] truncate">{entry.username || 'Anonymous'}</span>
          </div>
        ))}
      </div>

      {/* Ephemeral Floating Emoji Reactions */}
      <div
        aria-live="polite"
        aria-label="Live reactions"
        className="pointer-events-none absolute bottom-24 left-4 z-20 flex flex-col-reverse items-start gap-1.5 overflow-hidden"
      >
        {reactions.map((rxn) => (
          <div
            key={rxn.id}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 shadow-lg backdrop-blur-md motion-safe:animate-bounce ${pillCls}`}
          >
            <span className="text-base leading-none" role="img" aria-label={`Reaction ${rxn.reaction}`}>
              {rxn.reaction}
            </span>
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: rxn.color || '#2563EB' }}
              aria-hidden="true"
            />
            <span className="max-w-[120px] truncate text-[10px] font-semibold text-muted">
              {rxn.username || 'Anonymous'}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}
