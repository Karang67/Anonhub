/**
 * @file WhiteboardSaveComponentModal.jsx
 * @description Compact dialog for saving selected Fabric objects into the local
 * browser Reusable Component Library (Phase 5F). Emits zero Socket.IO events.
 */

import React, { useState, useEffect } from 'react';
import { PackagePlus, X } from 'lucide-react';
import { DEFAULT_CATEGORIES } from './whiteboardComponentStore';

export default function WhiteboardSaveComponentModal({
  isOpen,
  objectCount = 0,
  error = '',
  onSave,
  onClose,
  isDark
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('General');
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setName('');
      setDescription('');
      setCategory('General');
      setLocalError('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/98 text-slate-100'
    : 'border-border bg-surface text-foreground';

  const handleSubmit = (e) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName || cleanName.length > 60) {
      setLocalError('Component name must be 1–60 characters.');
      return;
    }
    if (description.trim().length > 160) {
      setLocalError('Description must be 160 characters or fewer.');
      return;
    }
    setLocalError('');
    onSave({ name: cleanName, description: description.trim(), category: category.trim() || 'General' });
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[1550] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className={`flex w-full max-w-[380px] flex-col gap-3.5 rounded-2xl border p-5 shadow-2xl ${surfaceCls}`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold">
            <PackagePlus size={16} className="text-primary" />
            <span>Save as Component</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close save component dialog"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-none bg-transparent text-muted hover:bg-foreground/10"
          >
            <X size={15} />
          </button>
        </div>

        <p className="m-0 text-[11px] text-muted">
          Saves <strong className="text-foreground">{objectCount}</strong> selected object{objectCount === 1 ? '' : 's'} to your private browser library. Not shared until inserted on a board.
        </p>

        <div className="flex flex-col gap-1">
          <label className="text-[10px] font-bold tracking-wide text-muted uppercase">Name *</label>
          <input
            type="text"
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Auth Flow Card"
            autoFocus
            className="rounded-lg border border-border bg-canvas px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[10px] font-bold tracking-wide text-muted uppercase">Category</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-border bg-canvas px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
          >
            {DEFAULT_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[10px] font-bold tracking-wide text-muted uppercase">Description (optional)</label>
          <textarea
            rows={2}
            maxLength={160}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short note about this component…"
            className="resize-none rounded-lg border border-border bg-canvas px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
          />
        </div>

        {(localError || error) && (
          <p className="m-0 rounded-lg border border-rose-500/35 bg-rose-500/12 px-2.5 py-1.5 text-[11px] font-medium text-rose-500">
            {localError || error}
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
            type="submit"
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border-none bg-primary px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            <PackagePlus size={13} /> Save Locally
          </button>
        </div>
      </form>
    </div>
  );
}
