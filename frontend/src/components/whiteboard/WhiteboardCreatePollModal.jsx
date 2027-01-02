/**
 * @file WhiteboardCreatePollModal.jsx
 * @description Lightweight modal for creating collaborative whiteboard polls (Phase 6E).
 * Supports 2–8 options, single/multiple choice, and server-enforced expiration presets.
 */

import React, { useState } from 'react';
import { X, Plus, Trash2, BarChart2 } from 'lucide-react';

const EXPIRATION_PRESETS = [
  { label: 'No expiration', value: null },
  { label: '5 minutes', value: 5 * 60_000 },
  { label: '15 minutes', value: 15 * 60_000 },
  { label: '1 hour', value: 60 * 60_000 },
  { label: '24 hours', value: 24 * 60 * 60_000 }
];

export default function WhiteboardCreatePollModal({
  onCreate,
  onClose,
  isDark
}) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [expiresInMs, setExpiresInMs] = useState(null);
  const [error, setError] = useState('');

  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900 text-slate-100'
    : 'border-border bg-surface text-foreground';

  const handleOptionChange = (idx, value) => {
    setOptions((prev) => prev.map((o, i) => (i === idx ? value : o)));
    if (error) setError('');
  };

  const addOption = () => {
    if (options.length >= 8) return;
    setOptions((prev) => [...prev, '']);
  };

  const removeOption = (idx) => {
    if (options.length <= 2) return;
    setOptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmedQ = question.trim();
    if (!trimmedQ || trimmedQ.length > 240) {
      setError('Question must be between 1 and 240 characters.');
      return;
    }
    const cleanOpts = options.map((o) => o.trim()).filter(Boolean);
    if (cleanOpts.length < 2 || cleanOpts.length > 8) {
      setError('Please provide between 2 and 8 non-empty options.');
      return;
    }
    if (cleanOpts.some((o) => o.length > 100)) {
      setError('Each option must be 100 characters or fewer.');
      return;
    }
    onCreate({
      question: trimmedQ,
      options: cleanOpts,
      allowMultiple,
      expiresInMs
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create poll"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <form
        onSubmit={handleSubmit}
        className={`flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-xl border shadow-2xl ${surfaceCls}`}
      >
        <div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
          <span className="inline-flex items-center gap-2 text-xs font-bold tracking-wide uppercase">
            <BarChart2 size={14} className="text-primary" />
            Create Poll
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create poll modal"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10"
          >
            <X size={14} />
          </button>
        </div>

        <div className="flex flex-col gap-3 overflow-y-auto p-4">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-foreground">Question</span>
            <textarea
              rows={2}
              maxLength={240}
              required
              autoFocus
              placeholder="Ask the room something..."
              value={question}
              onChange={(e) => { setQuestion(e.target.value); if (error) setError(''); }}
              className="w-full resize-none rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-foreground">Options ({options.length}/8)</span>
              {options.length < 8 && (
                <button
                  type="button"
                  onClick={addOption}
                  className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-transparent px-1.5 py-0.5 text-[10px] font-semibold text-primary hover:bg-primary/10"
                >
                  <Plus size={10} />
                  Add option
                </button>
              )}
            </div>
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <input
                  type="text"
                  maxLength={100}
                  required={idx < 2}
                  placeholder={`Option ${idx + 1}`}
                  value={opt}
                  onChange={(e) => handleOptionChange(idx, e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    onClick={() => removeOption(idx)}
                    aria-label={`Remove option ${idx + 1}`}
                    className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded border-none bg-transparent text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            ))}
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={allowMultiple}
              onChange={(e) => setAllowMultiple(e.target.checked)}
              className="accent-primary"
            />
            Allow multiple selections
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-foreground">Expiration</span>
            <select
              value={expiresInMs === null ? '' : String(expiresInMs)}
              onChange={(e) => setExpiresInMs(e.target.value === '' ? null : Number(e.target.value))}
              className="rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-xs text-foreground outline-none focus:border-primary"
            >
              {EXPIRATION_PRESETS.map((p) => (
                <option key={p.label} value={p.value === null ? '' : String(p.value)}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          {error && (
            <p role="alert" className="m-0 rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-500">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border/70 px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg border border-border bg-transparent px-3 py-1.5 text-xs font-medium text-muted hover:text-foreground"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="cursor-pointer rounded-lg border-none bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            Create Poll
          </button>
        </div>
      </form>
    </div>
  );
}
