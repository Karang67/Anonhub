/**
 * @file WhiteboardActivityPanel.jsx
 * @description Shared chronological Activity History drawer for AnonHub Whiteboard (Phase 5E).
 * Supports category filters, participant filter, debounced search, compound-cursor pagination,
 * live updates (deduplicated by activityId), and safe click-to-jump for live objects.
 * Supports all six AnonHub themes and desktop/tablet/mobile viewports.
 */

import React from 'react';
import { Activity, X, RefreshCw, Search, Crosshair } from 'lucide-react';

const CATEGORY_CHIPS = [
  { id: 'all', label: 'All' },
  { id: 'objects', label: 'Objects' },
  { id: 'frames', label: 'Frames' },
  { id: 'comments', label: 'Comments' },
  { id: 'versions', label: 'Versions' },
  { id: 'room', label: 'Room' }
];

function formatRelative(dateStr) {
  if (!dateStr) return '';
  const diff = Math.max(0, Date.now() - new Date(dateStr).getTime());
  const sec = Math.floor(diff / 1000);
  if (sec < 10) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return new Date(dateStr).toLocaleDateString();
}

export default function WhiteboardActivityPanel({
  items,
  hasMore,
  loading,
  error,
  category,
  onCategoryChange,
  actorFilter,
  onActorFilterChange,
  actors,
  search,
  onSearchChange,
  onRefresh,
  onLoadMore,
  onJumpToTarget,
  onClose,
  isDark
}) {
  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/95 text-slate-100'
    : 'border-border bg-surface/98 text-foreground';

  const hasFilters = category !== 'all' || Boolean(actorFilter) || Boolean(search.trim());

  return (
    <div
      role="region"
      aria-label="Activity history"
      className={`absolute top-14 right-3 z-30 flex max-h-[calc(100%-130px)] w-[290px] max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-xl border shadow-xl backdrop-blur-xl ${surfaceCls}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide uppercase">
          <Activity size={13} className="text-primary" />
          Activity
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onRefresh}
            title="Refresh activity"
            aria-label="Refresh activity"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close activity"
            aria-label="Close activity"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col gap-2 border-b border-border/60 p-2.5">
        <div className="flex items-center gap-1.5 rounded-lg border border-border bg-canvas px-2 py-1">
          <Search size={12} className="shrink-0 text-muted" />
          <input
            type="text"
            value={search}
            maxLength={80}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search activity…"
            aria-label="Search activity"
            className="min-w-0 flex-1 border-none bg-transparent text-[11px] text-foreground outline-none placeholder:text-muted"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear activity search"
              className="flex h-4 w-4 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:text-foreground"
            >
              <X size={10} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none]">
          {CATEGORY_CHIPS.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onCategoryChange(c.id)}
              className={`shrink-0 cursor-pointer rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
                category === c.id
                  ? 'border-primary bg-primary text-white'
                  : 'border-border bg-canvas text-muted hover:text-foreground'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        {actors.length > 0 && (
          <select
            value={actorFilter}
            onChange={(e) => onActorFilterChange(e.target.value)}
            aria-label="Filter by participant"
            className="rounded-md border border-border bg-canvas px-2 py-1 text-[11px] text-foreground outline-none focus:border-primary"
          >
            <option value="">All participants</option>
            {actors.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
        )}
      </div>

      {error && (
        <div className="border-b border-rose-500/30 bg-rose-500/12 px-3 py-1.5 text-[11px] font-medium text-rose-500">
          {error}
        </div>
      )}

      {/* Timeline */}
      <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-2.5">
        {loading && items.length === 0 ? (
          <p className="py-5 text-center text-[11px] text-muted">Loading activity…</p>
        ) : items.length === 0 ? (
          <p className="py-5 text-center text-[11px] text-muted">
            {hasFilters ? 'No activity matches the current filters.' : 'No activity recorded yet.'}
          </p>
        ) : (
          items.map((a) => {
            const canJump = Boolean(a.targetId && (a.targetType === 'object' || a.targetType === 'frame'));
            return (
              <div
                key={a.activityId}
                className="flex items-start justify-between gap-2 rounded-lg border border-border/80 bg-canvas/70 px-2.5 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: a.actorColor || '#2563EB' }}
                    />
                    <span className="truncate text-[11px] font-bold">{a.actorName}</span>
                    <span className="ml-auto shrink-0 text-[9px] text-muted">{formatRelative(a.createdAt)}</span>
                  </div>
                  <p className="m-0 mt-0.5 text-[11px] leading-snug text-foreground/90">{a.description}</p>
                </div>
                {canJump && onJumpToTarget && (
                  <button
                    type="button"
                    onClick={() => onJumpToTarget(a.targetId)}
                    title="Jump to live object"
                    aria-label="Jump to live object"
                    className="mt-0.5 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10 hover:text-primary"
                  >
                    <Crosshair size={11} />
                  </button>
                )}
              </div>
            );
          })
        )}

        {hasMore && (
          <button
            type="button"
            disabled={loading}
            onClick={onLoadMore}
            className="cursor-pointer rounded-lg border border-border bg-canvas py-1.5 text-[11px] font-semibold text-foreground hover:border-primary/40 disabled:opacity-40"
          >
            {loading ? 'Loading…' : 'Load older'}
          </button>
        )}
      </div>
    </div>
  );
}
