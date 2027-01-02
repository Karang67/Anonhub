/**
 * @file WhiteboardPollsPanel.jsx
 * @description Collaborative Polls right-side drawer for AnonHub Whiteboard (Phase 6E).
 * Aggregate-only server broadcasts; local tab tracks its own latest selected optionIds.
 */

import React, { useState } from 'react';
import { BarChart2, X, Plus, Lock, RotateCcw, Trash2, Clock } from 'lucide-react';

function StatusBadge({ status }) {
  if (status === 'open') {
    return (
      <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-emerald-500 uppercase">
        Open
      </span>
    );
  }
  if (status === 'expired') {
    return (
      <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-amber-500 uppercase">
        Expired
      </span>
    );
  }
  return (
    <span className="rounded-full bg-slate-500/15 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-muted uppercase">
      Closed
    </span>
  );
}

export default function WhiteboardPollsPanel({
  polls,
  loading = false,
  error = '',
  myPollVotes,
  ownPollIds,
  onOpenCreate,
  onVote,
  onSetStatus,
  onDelete,
  onClose,
  isDark
}) {
  const [drafts, setDrafts] = useState({});

  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/92 text-slate-100'
    : 'border-border bg-surface/95 text-foreground';

  const getSelected = (poll) => {
    if (Array.isArray(drafts[poll.pollId])) return drafts[poll.pollId];
    return myPollVotes?.get(poll.pollId) || [];
  };

  const toggleOption = (poll, optionId) => {
    if (poll.status !== 'open') return;
    if (!poll.allowMultiple) {
      setDrafts((prev) => ({ ...prev, [poll.pollId]: [optionId] }));
      onVote(poll.pollId, [optionId]);
      return;
    }
    const current = getSelected(poll);
    const next = current.includes(optionId)
      ? current.filter((id) => id !== optionId)
      : [...current, optionId];
    setDrafts((prev) => ({ ...prev, [poll.pollId]: next }));
  };

  const submitMultiVote = (poll) => {
    const selected = getSelected(poll);
    if (!selected.length) return;
    onVote(poll.pollId, selected);
  };

  const confirmDelete = (pollId) => {
    if (window.confirm('Delete this poll?')) {
      onDelete(pollId);
    }
  };

  return (
    <div
      role="region"
      aria-label="Board polls"
      className={`absolute top-14 right-3 z-30 flex max-h-[calc(100%-130px)] w-[276px] flex-col overflow-hidden rounded-xl border shadow-xl backdrop-blur-xl ${surfaceCls}`}
    >
      <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide uppercase">
          <BarChart2 size={13} className="text-primary" />
          Polls ({polls.length})
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenCreate}
            title="New Poll"
            aria-label="New Poll"
            className="inline-flex cursor-pointer items-center gap-0.5 rounded-md border-none bg-primary px-1.5 py-1 text-[10px] font-semibold text-white hover:opacity-90"
          >
            <Plus size={10} />
            New
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close polls"
            aria-label="Close polls"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="mx-3 mt-2 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-1 text-[10px] text-red-500">
          {error}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3">
        {loading && polls.length === 0 ? (
          <p className="py-4 text-center text-[11px] text-muted">Loading polls...</p>
        ) : polls.length === 0 ? (
          <p className="py-4 text-center text-[11px] text-muted">
            No polls yet. Click New to gather quick feedback from the room.
          </p>
        ) : (
          polls.map((poll) => {
            const isOpen = poll.status === 'open';
            const isExpired = poll.status === 'expired';
            const isCreator = ownPollIds?.has(poll.pollId);
            const selected = getSelected(poll);
            const totalVotesSum = poll.options.reduce((sum, o) => sum + (o.count || 0), 0);
            const denom = poll.allowMultiple ? Math.max(1, poll.totalVoters || 0) : Math.max(1, totalVotesSum);

            return (
              <fieldset
                key={poll.pollId}
                className="m-0 flex flex-col gap-2 rounded-lg border border-border bg-canvas/75 p-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <legend className="m-0 min-w-0 flex-1 break-words p-0 text-xs leading-snug font-bold text-foreground">
                    {poll.question}
                  </legend>
                  <StatusBadge status={poll.status} />
                </div>

                <div className="flex flex-col gap-1.5">
                  {poll.options.map((opt) => {
                    const count = opt.count || 0;
                    const pct = poll.totalVoters > 0 ? Math.round((count / denom) * 100) : 0;
                    const checked = selected.includes(opt.id);
                    return (
                      <label
                        key={opt.id}
                        className={`relative flex flex-col gap-1 overflow-hidden rounded-md border px-2 py-1.5 text-[11px] transition ${
                          isOpen ? 'cursor-pointer hover:border-primary/50' : 'cursor-default opacity-85'
                        } ${checked ? 'border-primary bg-primary/10' : 'border-border bg-surface/80'}`}
                      >
                        <div
                          aria-hidden="true"
                          style={{ width: `${pct}%` }}
                          className="pointer-events-none absolute inset-y-0 left-0 bg-primary/12 transition-all duration-200"
                        />
                        <div className="relative z-10 flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <input
                              type={poll.allowMultiple ? 'checkbox' : 'radio'}
                              name={`poll-${poll.pollId}`}
                              checked={checked}
                              disabled={!isOpen}
                              onChange={() => toggleOption(poll, opt.id)}
                              className="shrink-0 accent-primary"
                            />
                            <span className="break-words text-foreground">{opt.text}</span>
                          </span>
                          <span className="shrink-0 text-[10px] font-semibold text-muted">
                            {count} ({pct}%)
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>

                {poll.allowMultiple && isOpen && (
                  <button
                    type="button"
                    disabled={selected.length === 0}
                    onClick={() => submitMultiVote(poll)}
                    className="w-full cursor-pointer rounded-md border-none bg-primary px-2 py-1 text-[10px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {myPollVotes?.has(poll.pollId) ? 'Update Vote' : 'Submit Vote'}
                  </button>
                )}

                <div className="flex items-center justify-between gap-1 pt-0.5 text-[9px] text-muted">
                  <span className="truncate">
                    {poll.totalVoters} {poll.totalVoters === 1 ? 'voter' : 'voters'} · by {poll.createdBy || 'Anonymous'}
                  </span>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {!isExpired && (
                      <button
                        type="button"
                        onClick={() => onSetStatus(poll.pollId, isOpen ? 'closed' : 'open')}
                        title={isOpen ? 'Close poll' : 'Reopen poll'}
                        aria-label={isOpen ? 'Close poll' : 'Reopen poll'}
                        className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:text-primary"
                      >
                        {isOpen ? <Lock size={10} /> : <RotateCcw size={10} />}
                      </button>
                    )}
                    {isCreator && (
                      <button
                        type="button"
                        onClick={() => confirmDelete(poll.pollId)}
                        title="Delete poll"
                        aria-label="Delete poll"
                        className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border-none bg-transparent text-red-500 hover:bg-red-500/15"
                      >
                        <Trash2 size={10} />
                      </button>
                    )}
                  </div>
                </div>

                {poll.expiresAt && (
                  <p className="m-0 inline-flex items-center gap-1 text-[9px] text-muted">
                    <Clock size={9} />
                    {isExpired ? 'Expired ' : 'Expires '}
                    {new Date(poll.expiresAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </p>
                )}
              </fieldset>
            );
          })
        )}
      </div>
    </div>
  );
}
