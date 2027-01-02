/**
 * @file WhiteboardVersionPreviewModal.jsx
 * @description Read-only historical snapshot preview rendered in an isolated Fabric StaticCanvas,
 * paired with O(N) diff comparison and individual deleted-object recovery (Phase 5D).
 */

import React, { useEffect, useRef, useState } from 'react';
import { StaticCanvas } from 'fabric';
import { Eye, RotateCcw, X, PlusCircle, AlertTriangle } from 'lucide-react';
import { computeVersionDiff } from './whiteboardVersionDiff';
import { getBoardBounds } from './whiteboardHelpers';

export default function WhiteboardVersionPreviewModal({
  isOpen,
  version,
  snapshotData,
  liveSnapshot,
  onRestoreVersion,
  onRecoverObject,
  onClose,
  isDark
}) {
  const canvasElRef = useRef(null);
  const [parseError, setParseError] = useState('');
  const [diff, setDiff] = useState({ added: [], modified: [], deleted: [], counts: { added: 0, modified: 0, deleted: 0 } });
  const [recoveredIds, setRecoveredIds] = useState(() => new Set());

  useEffect(() => {
    if (!isOpen || !snapshotData || !canvasElRef.current) return;
    setParseError('');
    setRecoveredIds(new Set());

    let parsed;
    try {
      parsed = typeof snapshotData === 'string' ? JSON.parse(snapshotData) : snapshotData;
      if (!parsed || !Array.isArray(parsed.objects)) throw new Error('Invalid snapshot structure');
    } catch (_) {
      setParseError('Unable to parse this historical snapshot.');
      return;
    }

    try {
      const liveParsed = typeof liveSnapshot === 'string' ? JSON.parse(liveSnapshot) : liveSnapshot;
      setDiff(computeVersionDiff(parsed, liveParsed));
    } catch (_) {
      setDiff({ added: [], modified: [], deleted: [], counts: { added: 0, modified: 0, deleted: 0 } });
    }

    const staticCanvas = new StaticCanvas(canvasElRef.current, {
      width: 560,
      height: 360,
      backgroundColor: isDark ? '#0f172a' : '#ffffff'
    });

    staticCanvas.loadFromJSON(parsed).then(() => {
      const bounds = getBoardBounds(staticCanvas.getObjects());
      if (bounds) {
        const pad = 32;
        const z = Math.min(2, Math.max(0.08, Math.min((560 - pad) / bounds.width, (360 - pad) / bounds.height)));
        const cx = bounds.left + bounds.width / 2;
        const cy = bounds.top + bounds.height / 2;
        staticCanvas.setViewportTransform([z, 0, 0, z, 280 - cx * z, 180 - cy * z]);
      }
      staticCanvas.renderAll();
    }).catch(() => {
      setParseError('Failed to render preview canvas.');
    });

    return () => {
      try { staticCanvas.dispose(); } catch (_) {}
    };
  }, [isOpen, snapshotData, liveSnapshot, isDark]);

  if (!isOpen || !version) return null;

  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/98 text-slate-100'
    : 'border-border bg-surface text-foreground';

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1560] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[90dvh] w-full max-w-[900px] flex-col overflow-hidden rounded-2xl border shadow-2xl ${surfaceCls}`}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Eye size={16} className="shrink-0 text-primary" />
            <div className="min-w-0">
              <div className="truncate text-sm font-bold">
                Preview: {version.label || `Version #${version.sequenceNumber}`}
              </div>
              <div className="text-[11px] text-muted">
                {version.versionType.toUpperCase()} &bull; {version.createdBy} &bull; {version.objectCount} objects &bull;{' '}
                {version.createdAt ? new Date(version.createdAt).toLocaleString() : ''}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border-none bg-transparent text-muted hover:bg-foreground/10"
          >
            <X size={16} />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-[1fr_280px]">
          <div className="flex flex-col items-center justify-center overflow-hidden rounded-xl border border-border bg-canvas p-2">
            {parseError ? (
              <div className="flex flex-col items-center gap-2 py-12 text-center text-rose-500">
                <AlertTriangle size={24} />
                <span className="text-xs font-semibold">{parseError}</span>
              </div>
            ) : (
              <canvas ref={canvasElRef} className="max-w-full rounded-lg border border-border/60 shadow-inner" />
            )}
            <span className="mt-2 text-[10px] text-muted">
              Read-only preview — your live board is not modified until you restore.
            </span>
          </div>

          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-3 gap-1.5 text-center">
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2">
                <div className="text-sm font-bold text-emerald-500">{diff.counts.added}</div>
                <div className="text-[9px] font-bold uppercase text-muted">Added</div>
              </div>
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2">
                <div className="text-sm font-bold text-amber-500">{diff.counts.modified}</div>
                <div className="text-[9px] font-bold uppercase text-muted">Changed</div>
              </div>
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2">
                <div className="text-sm font-bold text-rose-500">{diff.counts.deleted}</div>
                <div className="text-[9px] font-bold uppercase text-muted">Deleted</div>
              </div>
            </div>

            <div className="flex max-h-[260px] flex-col gap-1.5 overflow-y-auto pr-1">
              <span className="text-[10px] font-bold tracking-wide text-muted uppercase">
                Recover Deleted Objects ({diff.deleted.length})
              </span>
              {diff.deleted.length === 0 ? (
                <p className="m-0 py-3 text-[11px] text-muted">No deleted objects to recover.</p>
              ) : (
                diff.deleted.map((item) => {
                  const done = recoveredIds.has(item.id);
                  return (
                    <div key={item.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-canvas/75 px-2.5 py-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] font-bold">{item.type}</div>
                        {item.preview && <div className="truncate text-[10px] text-muted">{item.preview}</div>}
                      </div>
                      <button
                        type="button"
                        disabled={done}
                        onClick={() => {
                          onRecoverObject(item);
                          setRecoveredIds((prev) => new Set([...prev, item.id]));
                        }}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-primary/40 bg-primary/15 px-2 py-1 text-[10px] font-semibold text-primary hover:bg-primary/25 disabled:opacity-45"
                      >
                        <PlusCircle size={11} /> {done ? 'Restored' : 'Restore'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-3">
          <span className="text-[11px] text-muted">
            Restoring creates an automatic &ldquo;Before Restore&rdquo; safety snapshot first.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-lg border border-border bg-canvas px-3.5 py-1.5 text-xs font-semibold text-foreground"
            >
              Close
            </button>
            <button
              type="button"
              disabled={Boolean(parseError)}
              onClick={() => { onRestoreVersion(version); onClose(); }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border-none bg-primary px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
            >
              <RotateCcw size={13} /> Restore Full Version
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
