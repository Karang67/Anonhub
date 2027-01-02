/**
 * @file WhiteboardVersionHistoryPanel.jsx
 * @description Timeline panel for browsing whiteboard version history (Phase 5D).
 * Supports All / Auto / Manual / Safety filters, pagination, preview, and restore.
 * Manual checkpoint deletion is intentionally disabled in v1.
 */

import React from 'react';
import { History, X, BookmarkPlus, Eye, RotateCcw, RefreshCw } from 'lucide-react';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'manual', label: 'Manual' },
  { id: 'auto', label: 'Auto' },
  { id: 'safety', label: 'Safety' }
];

const TYPE_BADGES = {
  manual: 'bg-primary/15 text-primary border-primary/30',
  auto: 'bg-sky-500/15 text-sky-500 border-sky-500/30',
  safety: 'bg-amber-500/15 text-amber-500 border-amber-500/30'
};

export default function WhiteboardVersionHistoryPanel({
  versions,
  total,
  filterType,
  onFilterChange,
  loading,
  error,
  revision,
  onRefresh,
  onLoadMore,
  onOpenCheckpoint,
  onPreviewVersion,
  onRestoreVersion,
  onClose,
  isDark
}) {
  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/95 text-slate-100'
    : 'border-border bg-surface/98 text-foreground';

  const hasMore = versions.length < total;

  return (
    <div
      role="region"
      aria-label="Version history"
      className={`absolute top-14 right-3 z-30 flex max-h-[calc(100%-130px)] w-[290px] flex-col overflow-hidden rounded-xl border shadow-xl backdrop-blur-xl ${surfaceCls}`}
    >
      <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide uppercase">
          <History size={13} className="text-primary" />
          History
          <span className="rounded bg-foreground/10 px-1 py-0.5 text-[9px] font-semibold text-muted">
            rev {revision}
          </span>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onRefresh}
            title="Refresh history"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close history"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2 border-b border-border/60 p-2.5">
        <button
          type="button"
          onClick={onOpenCheckpoint}
          className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-primary/50 bg-primary/10 px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20"
        >
          <BookmarkPlus size={13} /> Save Named Checkpoint
        </button>

        <div className="grid grid-cols-4 gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => onFilterChange(f.id)}
              className={`cursor-pointer rounded-md border py-1 text-[10px] font-semibold transition ${
                filterType === f.id
                  ? 'border-primary bg-primary text-white'
                  : 'border-border bg-canvas text-muted hover:text-foreground'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="border-b border-rose-500/30 bg-rose-500/12 px-3 py-1.5 text-[11px] font-medium text-rose-500">
          {error}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2.5">
        {loading && versions.length === 0 ? (
          <p className="py-5 text-center text-[11px] text-muted">Loading versions…</p>
        ) : versions.length === 0 ? (
          <p className="py-5 text-center text-[11px] text-muted">
            No saved versions yet. Create a checkpoint or keep drawing — automatic snapshots run every 2 minutes.
          </p>
        ) : (
          versions.map((v) => (
            <div key={v.versionId} className="flex flex-col gap-1.5 rounded-lg border border-border bg-canvas/75 p-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className={`rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase ${TYPE_BADGES[v.versionType] || TYPE_BADGES.auto}`}>
                      {v.versionType}
                    </span>
                    <span className="truncate text-xs font-bold">
                      {v.label || `Version #${v.sequenceNumber}`}
                    </span>
                  </div>
                  {v.description && (
                    <p className="m-0 mt-0.5 line-clamp-2 text-[11px] text-muted">{v.description}</p>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between text-[10px] text-muted">
                <span className="truncate">{v.createdBy} &bull; {v.objectCount} obj</span>
                <span>{v.createdAt ? new Date(v.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</span>
              </div>

              <div className="grid grid-cols-2 gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => onPreviewVersion(v)}
                  className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-md border border-border bg-surface py-1 text-[10px] font-semibold text-foreground hover:border-primary/50"
                >
                  <Eye size={11} /> Preview & Diff
                </button>
                <button
                  type="button"
                  onClick={() => onRestoreVersion(v)}
                  className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-md border border-primary/40 bg-primary/15 py-1 text-[10px] font-semibold text-primary hover:bg-primary/25"
                >
                  <RotateCcw size={11} /> Restore
                </button>
              </div>
            </div>
          ))
        )}

        {hasMore && (
          <button
            type="button"
            disabled={loading}
            onClick={onLoadMore}
            className="cursor-pointer rounded-lg border border-border bg-canvas py-1.5 text-[11px] font-semibold text-foreground hover:border-primary/40 disabled:opacity-40"
          >
            Load more ({total - versions.length} left)
          </button>
        )}
      </div>
    </div>
  );
}
