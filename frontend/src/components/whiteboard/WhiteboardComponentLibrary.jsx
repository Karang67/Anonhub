/**
 * @file WhiteboardComponentLibrary.jsx
 * @description Floating right-side drawer for managing and inserting local reusable
 * whiteboard components (Phase 5F). Strictly localStorage-backed; zero backend/cloud sharing.
 * Renders lightweight read-only SVG previews without touching the live Fabric canvas.
 */

import React, { useMemo, useState } from 'react';
import { Boxes, X, Search, Plus, Pencil, Trash2, Check, PackagePlus } from 'lucide-react';
import { DEFAULT_CATEGORIES } from './whiteboardComponentStore';

function ComponentMiniPreview({ boxes, isDark }) {
  const view = useMemo(() => {
    if (!Array.isArray(boxes) || boxes.length === 0) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    boxes.forEach((b) => {
      minX = Math.min(minX, b.left);
      minY = Math.min(minY, b.top);
      maxX = Math.max(maxX, b.left + b.width);
      maxY = Math.max(maxY, b.top + b.height);
    });
    const pad = 16;
    const w = Math.max(40, maxX - minX + pad * 2);
    const h = Math.max(30, maxY - minY + pad * 2);
    return { minX: minX - pad, minY: minY - pad, w, h };
  }, [boxes]);

  if (!view) {
    return (
      <div className="flex h-16 items-center justify-center rounded-lg border border-border bg-canvas/80 text-[10px] text-muted">
        Preview
      </div>
    );
  }

  return (
    <svg
      viewBox={`${view.minX} ${view.minY} ${view.w} ${view.h}`}
      className={`h-16 w-full rounded-lg border border-border ${isDark ? 'bg-slate-950/80' : 'bg-white'}`}
      aria-hidden="true"
    >
      {boxes.map((b, i) => (
        b.type === 'circle' || b.type === 'ellipse' ? (
          <ellipse
            key={i}
            cx={b.left + b.width / 2}
            cy={b.top + b.height / 2}
            rx={Math.max(4, b.width / 2)}
            ry={Math.max(4, b.height / 2)}
            fill={b.color}
            opacity={0.78}
          />
        ) : (
          <rect
            key={i}
            x={b.left}
            y={b.top}
            width={Math.max(6, b.width)}
            height={Math.max(6, b.height)}
            rx={4}
            fill={b.color}
            opacity={0.78}
          />
        )
      ))}
    </svg>
  );
}

export default function WhiteboardComponentLibrary({
  items,
  storageError,
  hasSelection,
  onSaveSelection,
  onInsert,
  onUpdate,
  onDelete,
  onClose,
  isDark
}) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCat, setEditCat] = useState('General');
  const [editErr, setEditErr] = useState('');

  const categories = useMemo(() => {
    const set = new Set(['All', ...DEFAULT_CATEGORIES]);
    items.forEach((it) => { if (it.category) set.add(it.category); });
    return Array.from(set);
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (category !== 'All' && it.category !== category) return false;
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) ||
        (it.description || '').toLowerCase().includes(q)
      );
    });
  }, [items, search, category]);

  const startEdit = (item) => {
    setEditingId(item.id);
    setEditName(item.name);
    setEditDesc(item.description || '');
    setEditCat(item.category || 'General');
    setEditErr('');
  };

  const commitEdit = (id) => {
    const res = onUpdate(id, { name: editName, description: editDesc, category: editCat });
    if (res && !res.ok) {
      setEditErr(res.error || 'Update failed.');
      return;
    }
    setEditingId(null);
    setEditErr('');
  };

  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/95 text-slate-100'
    : 'border-border bg-surface/98 text-foreground';

  return (
    <div
      role="region"
      aria-label="Component library"
      className={`absolute top-14 right-3 z-30 flex max-h-[calc(100%-130px)] w-[290px] max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-xl border shadow-xl backdrop-blur-xl ${surfaceCls}`}
    >
      <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide uppercase">
          <Boxes size={13} className="text-primary" />
          Components ({items.length})
        </span>
        <button
          type="button"
          onClick={onClose}
          title="Close component library"
          aria-label="Close component library"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10"
        >
          <X size={13} />
        </button>
      </div>

      <div className="flex flex-col gap-2 border-b border-border/60 p-2.5">
        <button
          type="button"
          disabled={!hasSelection}
          onClick={onSaveSelection}
          title={hasSelection ? 'Save selected objects locally' : 'Select one or more objects first'}
          className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-primary/50 bg-primary/10 px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <PackagePlus size={13} /> Save Selection as Component
        </button>

        <div className="flex items-center gap-1.5 rounded-lg border border-border bg-canvas px-2 py-1">
          <Search size={12} className="shrink-0 text-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search saved components…"
            aria-label="Search saved components"
            className="min-w-0 flex-1 border-none bg-transparent text-[11px] text-foreground outline-none placeholder:text-muted"
          />
          {search && (
            <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="cursor-pointer border-none bg-transparent p-0 text-muted hover:text-foreground">
              <X size={10} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none]">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`shrink-0 cursor-pointer rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
                category === cat
                  ? 'border-primary bg-primary text-white'
                  : 'border-border bg-canvas text-muted hover:text-foreground'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {storageError && (
        <div className="border-b border-amber-500/30 bg-amber-500/12 px-3 py-1.5 text-[11px] font-medium text-amber-600 dark:text-amber-300">
          {storageError}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2.5">
        {items.length === 0 ? (
          <p className="py-5 text-center text-[11px] text-muted">
            Your private local library is empty. Select objects on the board and click &ldquo;Save Selection as Component&rdquo;.
          </p>
        ) : filtered.length === 0 ? (
          <p className="py-5 text-center text-[11px] text-muted">
            No components match your search or category filter.
          </p>
        ) : (
          filtered.map((item) => {
            const isEditing = editingId === item.id;
            return (
              <div key={item.id} className="flex flex-col gap-1.5 rounded-lg border border-border bg-canvas/75 p-2.5">
                <ComponentMiniPreview boxes={item.previewBoxes} isDark={isDark} />

                {isEditing ? (
                  <div className="flex flex-col gap-1.5 pt-0.5">
                    <input
                      type="text"
                      maxLength={60}
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="rounded border border-border bg-surface px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
                    />
                    <input
                      type="text"
                      maxLength={160}
                      value={editDesc}
                      onChange={(e) => setEditDesc(e.target.value)}
                      placeholder="Description (optional)"
                      className="rounded border border-border bg-surface px-2 py-1 text-[11px] text-foreground outline-none focus:border-primary"
                    />
                    <select
                      value={editCat}
                      onChange={(e) => setEditCat(e.target.value)}
                      className="rounded border border-border bg-surface px-2 py-1 text-[11px] text-foreground outline-none"
                    >
                      {DEFAULT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    {editErr && <span className="text-[10px] text-rose-500">{editErr}</span>}
                    <div className="flex justify-end gap-1">
                      <button type="button" onClick={() => setEditingId(null)} className="cursor-pointer rounded border border-border bg-surface px-2 py-0.5 text-[10px] font-semibold">Cancel</button>
                      <button type="button" onClick={() => commitEdit(item.id)} className="inline-flex cursor-pointer items-center gap-1 rounded border-none bg-primary px-2 py-0.5 text-[10px] font-semibold text-white">
                        <Check size={10} /> Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold">{item.name}</div>
                        <span className="text-[9px] font-bold tracking-wide text-muted uppercase">
                          {item.category || 'General'} &bull; {item.objects.length} obj
                        </span>
                        {item.description && (
                          <p className="m-0 mt-0.5 line-clamp-2 text-[10px] text-muted">{item.description}</p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => startEdit(item)}
                          title="Rename or edit"
                          aria-label="Edit component"
                          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10 hover:text-foreground"
                        >
                          <Pencil size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Delete "${item.name}" from your local library? Objects already on the board will not be affected.`)) {
                              onDelete(item.id);
                            }
                          }}
                          title="Delete from local library"
                          aria-label="Delete component"
                          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-rose-500 hover:bg-rose-500/15"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onInsert(item)}
                      className="inline-flex w-full cursor-pointer items-center justify-center gap-1 rounded-md border border-primary/40 bg-primary/15 py-1 text-[11px] font-semibold text-primary hover:bg-primary/25"
                    >
                      <Plus size={12} /> Insert into Board
                    </button>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-border/60 px-3 py-1.5 text-center text-[9px] text-muted">
        Stored privately in this browser only.
      </div>
    </div>
  );
}
