/**
 * @file WhiteboardCommentsPanel.jsx
 * @description Lightweight comments, replies, and reactions panel stored separately
 * from Fabric.js objects. Supports anonymous author-only deletion.
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { MessageSquare, X, Send, Trash2, ThumbsUp, Heart, CheckCircle2, Crosshair, Pencil, Check, RotateCcw } from 'lucide-react';

const REACTION_META = [
  { key: 'thumbsUp', icon: ThumbsUp, label: 'Thumbs up' },
  { key: 'heart', icon: Heart, label: 'Heart' },
  { key: 'check', icon: CheckCircle2, label: 'Check' }
];

export default function WhiteboardCommentsPanel({
  comments,
  ownCommentIds,
  ownReplyIds,
  actorKey,
  onReply,
  onReact,
  onDelete,
  onEditComment,
  onEditReply,
  onDeleteReply,
  onResolveComment,
  onFocusComment,
  onClose,
  highlightedCommentId = null,
  highlightedReplyId = null,
  error = '',
  onDismissError,
  isDark
}) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [replyDrafts, setReplyDrafts] = useState({});
  const [editingCommentId, setEditingCommentId] = useState(null);
  const [commentEditDraft, setCommentEditDraft] = useState('');
  const [editingReplyKey, setEditingReplyKey] = useState(null);
  const [replyEditDraft, setReplyEditDraft] = useState('');
  const itemRefs = useRef(new Map());

  const { openCount, resolvedCount, visibleComments } = useMemo(() => {
    let open = 0;
    let resolved = 0;
    for (const c of comments) {
      if (c.resolved === true) resolved += 1;
      else open += 1;
    }
    const filtered = statusFilter === 'open'
      ? comments.filter((c) => c.resolved !== true)
      : statusFilter === 'resolved'
        ? comments.filter((c) => c.resolved === true)
        : comments;
    return { openCount: open, resolvedCount: resolved, visibleComments: filtered };
  }, [comments, statusFilter]);

  useEffect(() => {
    if (!highlightedCommentId) return;
    const target = comments.find((c) => c.id === highlightedCommentId);
    if (!target) return;
    const targetIsResolved = target.resolved === true;
    if (statusFilter === 'open' && targetIsResolved) {
      setStatusFilter('resolved');
    } else if (statusFilter === 'resolved' && !targetIsResolved) {
      setStatusFilter('open');
    }
  }, [highlightedCommentId, comments, statusFilter]);

  useEffect(() => {
    const key = highlightedReplyId ? `reply:${highlightedReplyId}` : highlightedCommentId ? `comment:${highlightedCommentId}` : null;
    if (!key) return;
    const timer = requestAnimationFrame(() => {
      const el = itemRefs.current.get(key);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
    return () => cancelAnimationFrame(timer);
  }, [highlightedCommentId, highlightedReplyId, statusFilter, visibleComments.length]);
  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/92 text-slate-100'
    : 'border-border bg-surface/95 text-foreground';

  const submitReply = (commentId) => {
    const text = (replyDrafts[commentId] || '').trim();
    if (!text) return;
    onReply(commentId, text);
    setReplyDrafts((prev) => ({ ...prev, [commentId]: '' }));
  };

  const startEditComment = (c) => {
    setEditingCommentId(c.id);
    setCommentEditDraft(c.text || '');
  };

  const cancelEditComment = () => {
    setEditingCommentId(null);
    setCommentEditDraft('');
  };

  const submitEditComment = (commentId) => {
    const text = commentEditDraft.trim();
    if (!text || text.length > 1000 || !onEditComment) return;
    onEditComment(commentId, text);
    setEditingCommentId(null);
    setCommentEditDraft('');
  };

  const startEditReply = (commentId, r) => {
    setEditingReplyKey(`${commentId}:${r.id}`);
    setReplyEditDraft(r.text || '');
  };

  const cancelEditReply = () => {
    setEditingReplyKey(null);
    setReplyEditDraft('');
  };

  const submitEditReply = (commentId, replyId) => {
    const text = replyEditDraft.trim();
    if (!text || text.length > 500 || !onEditReply) return;
    onEditReply(commentId, replyId, text);
    setEditingReplyKey(null);
    setReplyEditDraft('');
  };

  const confirmDeleteReply = (commentId, replyId) => {
    if (!onDeleteReply) return;
    if (window.confirm('Delete this reply?')) {
      onDeleteReply(commentId, replyId);
    }
  };

  return (
    <div
      role="region"
      aria-label="Board comments"
      className={`absolute top-14 right-3 z-30 flex max-h-[calc(100%-130px)] w-[276px] flex-col overflow-hidden rounded-xl border shadow-xl backdrop-blur-xl ${surfaceCls}`}
    >
      <div className="flex items-center justify-between border-b border-border/70 px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide uppercase">
          <MessageSquare size={13} className="text-primary" />
          Comments ({comments.length})
        </span>
        <button
          type="button"
          onClick={onClose}
          title="Close comments"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10"
        >
          <X size={13} />
        </button>
      </div>

      <div
        role="tablist"
        aria-label="Filter comments"
        className="flex items-center gap-1 border-b border-border/60 bg-canvas/40 px-2 py-1.5"
      >
        {[
          { key: 'all', label: `All (${comments.length})` },
          { key: 'open', label: `Open (${openCount})` },
          { key: 'resolved', label: `Resolved (${resolvedCount})` }
        ].map(({ key, label }) => {
          const active = statusFilter === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStatusFilter(key)}
              className={`min-w-0 flex-1 cursor-pointer truncate rounded-md border px-1.5 py-1 text-[10px] font-semibold transition focus:outline-none focus:ring-1 focus:ring-primary/50 ${
                active
                  ? 'border-primary/40 bg-primary/15 text-primary'
                  : 'border-transparent bg-transparent text-muted hover:bg-foreground/5 hover:text-foreground'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="mx-3 mt-2 flex items-start justify-between gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] leading-snug text-red-500"
        >
          <span className="min-w-0 flex-1">{error}</span>
          {onDismissError && (
            <button
              type="button"
              onClick={onDismissError}
              aria-label="Dismiss error"
              className="flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border-none bg-transparent text-red-500 hover:bg-red-500/15 focus:outline-none focus:ring-1 focus:ring-red-500"
            >
              <X size={10} />
            </button>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3">
        {visibleComments.length === 0 ? (
          <p className="py-4 text-center text-[11px] text-muted">
            {comments.length === 0
              ? 'No comments yet. Pick the Comment Pin tool and click the canvas or an object to leave feedback.'
              : statusFilter === 'open'
                ? 'No open comments.'
                : 'No resolved comments.'}
          </p>
        ) : (
          visibleComments.map((c) => {
            const isOwner = ownCommentIds?.has(c.id);
            const isResolved = c.resolved === true;
            const isCmtHighlighted = highlightedCommentId === c.id && !highlightedReplyId;
            return (
              <div
                key={c.id}
                ref={(el) => { if (el) itemRefs.current.set(`comment:${c.id}`, el); else itemRefs.current.delete(`comment:${c.id}`); }}
                className={`flex flex-col gap-1.5 rounded-lg border bg-canvas/75 p-2.5 transition ${
                  isResolved ? 'opacity-75' : ''
                } ${
                  isCmtHighlighted ? 'border-primary ring-2 ring-primary/40' : 'border-border'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: c.color || '#2563EB' }} />
                    <span className="truncate text-[11px] font-bold">{c.author || 'Anonymous'}</span>
                  </div>
                  <div className="flex items-center gap-0.5">
                    {onResolveComment && (
                      <button
                        type="button"
                        onClick={() => onResolveComment(c.id, !isResolved)}
                        title={isResolved ? 'Reopen comment' : 'Resolve comment'}
                        aria-label={isResolved ? 'Reopen comment' : 'Resolve comment'}
                        className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:text-primary focus:outline-none focus:ring-1 focus:ring-primary/50"
                      >
                        {isResolved ? <RotateCcw size={11} /> : <Check size={12} />}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onFocusComment(c)}
                      title="Jump to comment"
                      className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:text-primary"
                    >
                      <Crosshair size={11} />
                    </button>
                    {isOwner && onEditComment && (
                      <button
                        type="button"
                        onClick={() => startEditComment(c)}
                        title="Edit comment"
                        className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:text-primary"
                      >
                        <Pencil size={11} />
                      </button>
                    )}
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => onDelete(c.id)}
                        title="Delete comment"
                        className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border-none bg-transparent text-red-500 hover:bg-red-500/15"
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                </div>

                {editingCommentId === c.id ? (
                  <div className="flex flex-col gap-1">
                    <textarea
                      rows={2}
                      maxLength={1000}
                      value={commentEditDraft}
                      onChange={(e) => setCommentEditDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') cancelEditComment();
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submitEditComment(c.id);
                      }}
                      className="w-full resize-none rounded-md border border-primary bg-surface px-2 py-1 text-xs text-foreground outline-none"
                    />
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={cancelEditComment}
                        className="cursor-pointer rounded border border-border bg-transparent px-1.5 py-0.5 text-[10px] text-muted hover:text-foreground"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => submitEditComment(c.id)}
                        disabled={!commentEditDraft.trim()}
                        className="inline-flex cursor-pointer items-center gap-0.5 rounded border-none bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-white disabled:opacity-50"
                      >
                        <Check size={10} />
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="m-0 text-xs leading-relaxed text-foreground">{c.text}</p>
                )}

                {isResolved && (
                  <p className="m-0 text-[9px] font-medium text-muted">
                    Resolved by {c.resolvedBy || 'Anonymous'}
                    {c.resolvedAt ? ` · ${new Date(c.resolvedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                  </p>
                )}

                <div className="flex items-center justify-between gap-1 pt-0.5">
                  <div className="flex items-center gap-1">
                    {REACTION_META.map(({ key, icon: Icon, label }) => {
                      const list = c.reactions?.[key] || [];
                      const active = list.includes(actorKey);
                      return (
                        <button
                          key={key}
                          type="button"
                          title={label}
                          onClick={() => onReact(c.id, key)}
                          className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold transition ${
                            active
                              ? 'border-primary bg-primary/15 text-primary'
                              : 'border-border bg-surface text-muted hover:text-foreground'
                          }`}
                        >
                          <Icon size={10} />
                          {list.length > 0 && <span>{list.length}</span>}
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-[9px] text-muted">
                    {c.createdAt ? new Date(c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                    {c.editedAt ? ' (edited)' : ''}
                  </span>
                </div>

                {Array.isArray(c.replies) && c.replies.length > 0 && (
                  <div className="mt-1 flex flex-col gap-1 border-l-2 border-border pl-2">
                    {c.replies.map((r) => {
                      const isRepHighlighted = highlightedReplyId && r.id === highlightedReplyId;
                      const isReplyOwner = ownReplyIds?.has(r.id);
                      const repKey = `${c.id}:${r.id}`;
                      const isEditingThisReply = editingReplyKey === repKey;
                      return (
                        <div
                          key={r.id}
                          ref={(el) => { if (el) itemRefs.current.set(`reply:${r.id}`, el); else itemRefs.current.delete(`reply:${r.id}`); }}
                          className={`rounded px-1 py-0.5 text-[11px] transition ${
                            isRepHighlighted ? 'bg-primary/20 ring-1 ring-primary/50' : ''
                          }`}
                        >
                          {isEditingThisReply ? (
                            <div className="flex flex-col gap-1">
                              <input
                                type="text"
                                maxLength={500}
                                value={replyEditDraft}
                                onChange={(e) => setReplyEditDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') cancelEditReply();
                                  if (e.key === 'Enter') submitEditReply(c.id, r.id);
                                }}
                                className="w-full rounded border border-primary bg-surface px-1.5 py-0.5 text-[11px] text-foreground outline-none"
                              />
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={cancelEditReply}
                                  className="cursor-pointer rounded border border-border bg-transparent px-1 py-0.5 text-[9px] text-muted hover:text-foreground"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => submitEditReply(c.id, r.id)}
                                  disabled={!replyEditDraft.trim()}
                                  className="inline-flex cursor-pointer items-center gap-0.5 rounded border-none bg-primary px-1 py-0.5 text-[9px] font-semibold text-white disabled:opacity-50"
                                >
                                  <Check size={9} />
                                  Save
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between gap-1">
                              <div className="min-w-0 flex-1">
                                <span className="font-bold" style={{ color: r.color || undefined }}>{r.author}: </span>
                                <span className="text-foreground/90">{r.text}</span>
                                {r.editedAt && <span className="ml-1 text-[9px] text-muted">(edited)</span>}
                              </div>
                              {isReplyOwner && (onEditReply || onDeleteReply) && (
                                <div className="flex shrink-0 items-center gap-0.5">
                                  {onEditReply && (
                                    <button
                                      type="button"
                                      onClick={() => startEditReply(c.id, r)}
                                      title="Edit reply"
                                      className="flex h-4 w-4 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:text-primary"
                                    >
                                      <Pencil size={9} />
                                    </button>
                                  )}
                                  {onDeleteReply && (
                                    <button
                                      type="button"
                                      onClick={() => confirmDeleteReply(c.id, r.id)}
                                      title="Delete reply"
                                      className="flex h-4 w-4 cursor-pointer items-center justify-center rounded border-none bg-transparent text-red-500 hover:bg-red-500/15"
                                    >
                                      <Trash2 size={9} />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-1 flex items-center gap-1">
                  <input
                    type="text"
                    placeholder="Reply..."
                    value={replyDrafts[c.id] || ''}
                    onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))}
                    onKeyDown={(e) => { if (e.key === 'Enter') submitReply(c.id); }}
                    className="min-w-0 flex-1 rounded-md border border-border bg-surface px-2 py-1 text-[11px] text-foreground outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    onClick={() => submitReply(c.id)}
                    aria-label="Send reply"
                    className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border-none bg-primary text-white hover:opacity-90"
                  >
                    <Send size={10} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
