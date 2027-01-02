/**
 * @file WhiteboardSearchModal.jsx
 * @description Client-side Smart Board Search popover/panel (Phase 5C).
 * Searches text, sticky notes, frames, object labels, comments, and replies.
 * Uses theme tokens across all 6 themes and supports keyboard navigation.
 */

import React, { useEffect, useRef } from 'react';
import {
  Search, X, ChevronUp, ChevronDown,
  Type, StickyNote, Frame, Tag, MessageSquare, CornerDownRight
} from 'lucide-react';
import { SEARCH_FILTER_TYPES } from './whiteboardSearch';

const TYPE_ICONS = {
  text: Type,
  sticky: StickyNote,
  frame: Frame,
  label: Tag,
  comment: MessageSquare,
  reply: CornerDownRight
};

export default function WhiteboardSearchModal({
  isOpen,
  query,
  onQueryChange,
  typeFilter,
  onTypeFilterChange,
  results,
  activeIndex,
  statusMessage,
  onSelectResult,
  onPrev,
  onNext,
  onClose,
  isDark
}) {
  const inputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      const t = setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
      return () => clearTimeout(t);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/95 text-slate-100'
    : 'border-border bg-surface/98 text-foreground';

  const trimmed = (query || '').trim();

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'Enter' && results.length > 0) {
      e.preventDefault();
      if (e.shiftKey) onPrev();
      else onNext();
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Search whiteboard"
      className={`absolute top-14 left-1/2 z-40 flex w-[min(390px,calc(100%-24px))] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-xl ${surfaceCls}`}
    >
      {/* Search Input Row */}
      <div className="flex items-center gap-2 border-b border-border/70 px-3 py-2">
        <Search size={15} className="shrink-0 text-primary" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Search text, notes, frames, comments…"
          aria-label="Search query"
          className="min-w-0 flex-1 border-none bg-transparent text-xs text-foreground outline-none placeholder:text-muted"
        />
        {trimmed && (
          <span className="shrink-0 text-[10px] font-bold text-muted">
            {results.length > 0 ? `${Math.min(activeIndex + 1, results.length)}/${results.length}` : '0'}
          </span>
        )}
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onPrev}
            disabled={results.length === 0}
            title="Previous result (Shift+Enter)"
            aria-label="Previous result"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-none bg-transparent text-muted hover:bg-foreground/10 hover:text-foreground disabled:opacity-30"
          >
            <ChevronUp size={14} />
          </button>
          <button
            type="button"
            onClick={onNext}
            disabled={results.length === 0}
            title="Next result (Enter)"
            aria-label="Next result"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-none bg-transparent text-muted hover:bg-foreground/10 hover:text-foreground disabled:opacity-30"
          >
            <ChevronDown size={14} />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close search (Esc)"
            aria-label="Close search"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-none bg-transparent text-muted hover:bg-foreground/10 hover:text-foreground"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Type Filter Chips */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-border/50 px-2.5 py-1.5 [scrollbar-width:none]">
        {SEARCH_FILTER_TYPES.map((f) => {
          const active = typeFilter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => onTypeFilterChange(f.id)}
              className={`shrink-0 cursor-pointer rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
                active
                  ? 'border-primary bg-primary text-white'
                  : 'border-border bg-canvas text-muted hover:border-primary/40 hover:text-foreground'
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {statusMessage && (
        <div className="border-b border-amber-500/30 bg-amber-500/12 px-3 py-1.5 text-[11px] font-medium text-amber-600 dark:text-amber-300">
          {statusMessage}
        </div>
      )}

      {/* Results List */}
      <div className="max-h-[260px] overflow-y-auto p-1.5">
        {!trimmed ? (
          <p className="py-5 text-center text-[11px] text-muted">
            Type to search text, sticky notes, frames, labels, comments, and replies.
          </p>
        ) : results.length === 0 ? (
          <p className="py-5 text-center text-[11px] text-muted">
            No matching results for &ldquo;{trimmed}&rdquo;.
          </p>
        ) : (
          <div className="flex flex-col gap-0.5">
            {results.map((item, idx) => {
              const Icon = TYPE_ICONS[item.type] || Type;
              const isActive = idx === activeIndex;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onSelectResult(item, idx)}
                  className={`flex w-full cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                    isActive
                      ? 'border-primary/60 bg-primary/15 text-foreground'
                      : 'border-transparent bg-transparent text-foreground hover:bg-foreground/6'
                  }`}
                >
                  <Icon size={13} className={`mt-0.5 shrink-0 ${isActive ? 'text-primary' : 'text-muted'}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[10px] font-bold text-muted uppercase">{item.label}</span>
                      {item.frameName && (
                        <span className="max-w-[110px] truncate rounded bg-foreground/8 px-1.5 py-0.5 text-[9px] font-medium text-muted">
                          {item.frameName}
                        </span>
                      )}
                    </div>
                    <p className="m-0 mt-0.5 truncate text-xs leading-snug">{item.preview}</p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
