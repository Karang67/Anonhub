/**
 * @file WhiteboardCheckpointModal.jsx
 * @description Modal for creating a named manual whiteboard checkpoint (Phase 5D).
 * Manual checkpoint deletion is disabled in v1.
 */

import React, { useState } from 'react';
import { BookmarkPlus, X } from 'lucide-react';

export default function WhiteboardCheckpointModal({
  isOpen,
  saving,
  error,
  onSave,
  onClose,
  isDark
}) {
  const [label, setLabel] = useState('');
  const [description, setDescription] = useState('');
  const [localError, setLocalError] = useState('');

  if (!isOpen) return null;

  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/98 text-slate-100'
    : 'border-border bg-surface text-foreground';

  const handleSubmit = (e) => {
    e.preventDefault();
    const cleanLabel = label.trim();
    const cleanDesc = description.trim();
    if (!cleanLabel || cleanLabel.length > 60) {
      setLocalError('Checkpoint name must be 1–60 characters.');
      return;
    }
    if (cleanDesc.length > 160) {
      setLocalError('Description must be 160 characters or fewer.');
      return;
    }
    setLocalError('');
    onSave({ label: cleanLabel, description: cleanDesc });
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
            <BookmarkPlus size={16} className="text-primary" />
            <span>Create Checkpoint</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkpoint dialog"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-none bg-transparent text-muted hover:bg-foreground/10"
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[10px] font-bold tracking-wide text-muted uppercase">
            Checkpoint Name *
          </label>
          <input
            type="text"
            maxLength={60}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g., Before layout redesign"
            autoFocus
            className="rounded-lg border border-border bg-canvas px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
          />
          <span className="text-right text-[10px] text-muted">{label.length}/60</span>
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-[10px] font-bold tracking-wide text-muted uppercase">
            Description (optional)
          </label>
          <textarea
            rows={2}
            maxLength={160}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Brief note about what changed…"
            className="resize-none rounded-lg border border-border bg-canvas px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
          />
          <span className="text-right text-[10px] text-muted">{description.length}/160</span>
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
            disabled={saving}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border-none bg-primary px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
          >
            <BookmarkPlus size={13} />
            {saving ? 'Saving…' : 'Save Checkpoint'}
          </button>
        </div>
      </form>
    </div>
  );
}
