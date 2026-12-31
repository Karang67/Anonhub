/**
 * @file VersionHistoryPanel.jsx
 * @description Slide-in version history drawer for document and code boards.
 * Shows the last 10 auto-saved and manual snapshots with timestamps and descriptions.
 * Allows copy-to-clipboard for all users and version restoration.
 */
import React, { useState, useEffect, useCallback } from 'react';
import { X, RotateCcw, Clock, FileText, Code2, Copy, Check, Trash2 } from 'lucide-react';
import { getApiUrl } from '../config';

function formatRelativeTime(dateStr) {
  const date = new Date(dateStr);
  const diff = Date.now() - date.getTime();
  const mins = Math.floor(diff / 60000);
  const hrs = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  if (hrs < 24) return `${hrs}h ago`;
  return `${days}d ago`;
}

function formatAbsoluteTime(dateStr) {
  return new Date(dateStr).toLocaleString(undefined, {
    month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

export default function VersionHistoryPanel({ projectName, type, socket, isOwner, ownerToken, onClose }) {
  const [versions, setVersions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [restoring, setRestoring] = useState(null);
  const [message, setMessage] = useState('');
  const [copiedId, setCopiedId] = useState(null);

  const fetchVersions = useCallback(() => {
    if (!projectName || !type) return;
    setIsLoading(true);
    fetch(getApiUrl(`/api/versions/${encodeURIComponent(projectName)}?type=${type}`))
      .then(r => r.json())
      .then(data => {
        if (Array.isArray(data)) setVersions(data);
        else setVersions([]);
      })
      .catch(() => setVersions([]))
      .finally(() => setIsLoading(false));
  }, [projectName, type]);

  useEffect(() => {
    fetchVersions();
  }, [fetchVersions]);

  // Listen for socket notifications to refresh or alert
  useEffect(() => {
    if (!socket) return;

    const handleRestored = ({ type: t, savedAt }) => {
      setRestoring(null);
      setMessage(`✅ ${t === 'code' ? 'Code' : 'Document'} restored to version from ${formatAbsoluteTime(savedAt)}`);
      setTimeout(() => setMessage(''), 4000);
      fetchVersions();
    };

    const handleUpdated = ({ type: t }) => {
      if (t === type) {
        fetchVersions();
      }
    };

    socket.on('version restored', handleRestored);
    socket.on('version list updated', handleUpdated);
    socket.on('version saved', handleUpdated);

    return () => {
      socket.off('version restored', handleRestored);
      socket.off('version list updated', handleUpdated);
      socket.off('version saved', handleUpdated);
    };
  }, [socket, type, fetchVersions]);

  const handleRestore = (versionId) => {
    if (!socket) return;
    if (type === 'document' && !isOwner) {
      alert('Only the project owner can restore document versions.');
      return;
    }
    if (!window.confirm('Restore this version? Current content will be overwritten for all collaborators.')) return;
    setRestoring(versionId);
    socket.emit('restore version', { projectName, versionId });
  };

  const handleCopy = async (versionId) => {
    try {
      const res = await fetch(getApiUrl(`/api/versions/${versionId}/content`));
      if (!res.ok) throw new Error();
      const data = await res.json();
      await navigator.clipboard.writeText(data.content);
      setCopiedId(versionId);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      alert('Failed to copy version content.');
    }
  };

  const handleDelete = async (versionId) => {
    if (!isOwner) {
      alert('Only the project owner can delete version snapshots.');
      return;
    }
    if (!ownerToken) {
      alert('Owner token not found. Please rejoin the room as the owner.');
      return;
    }
    if (!window.confirm('Permanently delete this version snapshot?')) return;
    try {
      const res = await fetch(getApiUrl(`/api/versions/${versionId}`), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ownerToken })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert(err.error || 'Failed to delete version.');
        return;
      }
      setMessage('✅ Version deleted successfully.');
      setTimeout(() => setMessage(''), 3000);
      fetchVersions();
    } catch {
      alert('Failed to delete version.');
    }
  };

  const canRestore = type === 'code' || isOwner;

  return (
    <div className="fixed top-0 right-0 z-[1050] flex h-[100dvh] w-[min(320px,90vw)] flex-col border-l border-border bg-surface shadow-[-8px_0_24px_rgba(0,0,0,0.12)]">
      <div className="flex shrink-0 items-center justify-between border-b border-border bg-canvas px-4 py-3.5">
        <div className="flex items-center gap-1.5 text-[0.88rem] font-bold text-foreground">
          {type === 'code' ? <Code2 size={16} /> : <FileText size={16} />}
          <span>Version History</span>
          <span className="text-[0.75rem] font-normal text-muted capitalize">({type === 'code' ? 'Code' : 'Document'})</span>
        </div>
        <button
          className="flex cursor-pointer items-center rounded-md border-none bg-transparent p-1 text-muted transition-colors hover:bg-border hover:text-foreground"
          onClick={onClose}
          title="Close"
        >
          <X size={16} />
        </button>
      </div>

      {message && (
        <div className="shrink-0 border-b border-emerald-500/20 bg-emerald-500/10 px-4 py-2 text-[0.8rem] font-semibold text-emerald-500">{message}</div>
      )}

      <div className="flex-1 overflow-y-auto py-3">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center gap-3 px-5 py-10 text-[0.85rem] text-muted">
            <div className="h-[22px] w-[22px] animate-spin rounded-full border-[2.5px] border-border border-t-primary" />
            <span>Loading versions...</span>
          </div>
        ) : versions.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-5 py-10 text-center text-[0.85rem] text-muted">
            <Clock size={28} opacity={0.3} />
            <p>No versions saved yet.</p>
            <p className="text-[0.75rem] text-muted opacity-70">Versions are saved automatically every 5 edits, or explicitly by using "Save Code".</p>
          </div>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1 px-2">
            {versions.map((v, i) => (
              <li
                key={v._id}
                className="flex items-center gap-2.5 rounded-lg border border-border bg-surface px-3 py-2.5 transition-all hover:border-primary hover:bg-canvas"
              >
                <div className="flex shrink-0 items-center text-primary">
                  {v.type === 'code' ? <Code2 size={14} /> : <FileText size={14} />}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-[0.82rem] font-bold text-foreground">
                    {i === 0 ? '🟢 Current Version' : `Version ${versions.length - i}`}
                  </span>
                  {v.comment && (
                    <span className="truncate text-[0.74rem] text-muted italic">"{v.comment}"</span>
                  )}
                  <span className="flex items-center gap-[3px] text-[0.72rem] text-muted" title={formatAbsoluteTime(v.savedAt)}>
                    <Clock size={10} /> {formatRelativeTime(v.savedAt)}
                  </span>
                  {v.language && v.type === 'code' && (
                    <span className="inline-block w-fit rounded bg-[var(--accent-glow)] px-[5px] py-px text-[0.65rem] font-semibold text-primary lowercase">{v.language}</span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    className="inline-flex cursor-pointer items-center justify-center rounded-md border border-transparent bg-transparent p-[5px] text-muted hover:border-border hover:text-foreground"
                    onClick={() => handleCopy(v._id)}
                    title="Copy this version's content"
                  >
                    {copiedId === v._id ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                  </button>
                  {canRestore && i !== 0 && (
                    <button
                      className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-primary px-2.5 py-1 text-[0.72rem] font-bold whitespace-nowrap transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
                        restoring === v._id
                          ? 'bg-canvas text-muted'
                          : 'bg-transparent text-primary hover:bg-primary hover:text-white'
                      }`}
                      onClick={() => handleRestore(v._id)}
                      disabled={restoring !== null}
                      title="Restore this version"
                    >
                      {restoring === v._id ? '...' : <RotateCcw size={12} />}
                    </button>
                  )}
                  {isOwner && (
                    <button
                      className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent bg-transparent p-[5px] text-muted transition-all hover:border-red-500/20 hover:bg-red-500/8 hover:text-red-500"
                      onClick={() => handleDelete(v._id)}
                      title="Delete this version snapshot (owner only)"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {!canRestore && (
        <div className="shrink-0 border-t border-border bg-canvas px-4 py-2.5">
          <span className="text-[0.75rem] text-muted opacity-70">Only the project owner can restore document versions.</span>
        </div>
      )}
    </div>
  );
}
