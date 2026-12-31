/**
 * @file OmniRoomSearchModal.jsx
 * @description Universal fast room search & join modal (Ctrl+K).
 * Automatically detects room type (Whiteboard, Chat, Project, OfficeBoard, Video Call)
 * and keeps a history of recently visited collaborative workspaces.
 */

import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Search, X, MessageSquare, FolderKanban, Palette, Monitor, 
  Video, ArrowRight, Clock, Trash2, Zap, Sparkles 
} from 'lucide-react';

const ROOM_TYPES = [
  { id: 'auto', label: 'Auto Detect', icon: <Zap size={14} /> },
  { id: 'whiteboard', label: 'Whiteboard', icon: <Palette size={14} /> },
  { id: 'chat', label: 'Chat', icon: <MessageSquare size={14} /> },
  { id: 'project', label: 'Project', icon: <FolderKanban size={14} /> },
  { id: 'office', label: 'Office Board', icon: <Monitor size={14} /> },
  { id: 'call', label: 'Video Call', icon: <Video size={14} /> },
];

export default function OmniRoomSearchModal({ isOpen, onClose }) {
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const [query, setQuery] = useState('');
  const [selectedType, setSelectedType] = useState('auto');
  const [recentRooms, setRecentRooms] = useState([]);

  // Load recent rooms from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem('anonhub-recent-rooms');
      if (saved) {
        setRecentRooms(JSON.parse(saved));
      }
    } catch (e) {}
  }, [isOpen]);

  // Focus input on open
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
    } else {
      setQuery('');
    }
  }, [isOpen]);

  // Listen for Ctrl+K / Cmd+K global hotkey
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isOpen) {
          onClose();
        } else {
          // Open triggered by parent state or custom event
          const event = new CustomEvent('openOmniSearch');
          window.dispatchEvent(event);
        }
      }
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Save room to recent history
  const saveToRecent = (type, roomName, url) => {
    try {
      const existing = recentRooms.filter(r => r.url !== url);
      const updated = [{ type, roomName, url, timestamp: Date.now() }, ...existing].slice(0, 8);
      setRecentRooms(updated);
      localStorage.setItem('anonhub-recent-rooms', JSON.stringify(updated));
    } catch (e) {}
  };

  // Clear recent history
  const handleClearHistory = (e) => {
    e.stopPropagation();
    setRecentRooms([]);
    localStorage.removeItem('anonhub-recent-rooms');
  };

  // Detect target URL based on query and type
  const resolveTargetUrl = (input, typeChoice) => {
    let clean = input.trim();
    if (!clean) return null;

    // Handle full URL pasted
    if (clean.includes('/whiteboard/')) return clean.slice(clean.indexOf('/whiteboard/'));
    if (clean.includes('/chat/')) return clean.slice(clean.indexOf('/chat/'));
    if (clean.includes('/projects/')) return clean.slice(clean.indexOf('/projects/'));
    if (clean.includes('/office/')) return clean.slice(clean.indexOf('/office/'));
    if (clean.includes('/call/')) return clean.slice(clean.indexOf('/call/'));

    // Strip leading slashes
    clean = clean.replace(/^\/+/, '');

    // Auto-detect based on prefix or explicit type
    if (typeChoice === 'whiteboard' || clean.startsWith('wb-') || clean.startsWith('whiteboard/')) {
      const room = clean.replace(/^wb-|^whiteboard\//, '');
      return { type: 'Whiteboard', name: clean.startsWith('wb-') ? clean : room, path: `/whiteboard/${clean.startsWith('wb-') ? clean : room}` };
    }
    if (typeChoice === 'project' || clean.startsWith('prj-') || clean.startsWith('projects/')) {
      const room = clean.replace(/^prj-|^projects\//, '');
      return { type: 'Project Room', name: room, path: `/projects/${room}` };
    }
    if (typeChoice === 'office' || clean.startsWith('off-') || clean.startsWith('office/')) {
      const room = clean.replace(/^off-|^office\//, '');
      return { type: 'Office Board', name: room, path: `/office/${room}` };
    }
    if (typeChoice === 'call' || clean.startsWith('call-') || clean.startsWith('call/')) {
      const room = clean.replace(/^call-|^call\//, '');
      return { type: 'Video Call', name: room, path: `/call/${room}` };
    }
    if (typeChoice === 'chat' || clean.startsWith('chat/')) {
      const room = clean.replace(/^chat\//, '');
      return { type: 'Chat Room', name: room, path: `/chat/${room}` };
    }

    // Default auto fallback
    return { type: 'Chat Room', name: clean, path: `/chat/${clean}` };
  };

  const handleJoin = (e) => {
    e.preventDefault();
    if (!query.trim()) return;

    const target = resolveTargetUrl(query, selectedType);
    if (target) {
      saveToRecent(target.type, target.name, target.path);
      onClose();
      navigate(target.path);
    }
  };

  if (!isOpen) return null;

  const detectedTarget = query.trim() ? resolveTargetUrl(query, selectedType) : null;

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 px-2 py-4 backdrop-blur-[8px] sm:items-start sm:px-4 sm:pt-20 sm:pb-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-[580px] flex-col overflow-hidden rounded-[14px] border border-border bg-surface shadow-[0_25px_50px_-12px_rgba(0,0,0,0.7)] sm:max-h-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Header Form */}
        <form onSubmit={handleJoin} className="flex items-center gap-2 border-b border-white/8 px-3.5 py-2.5 sm:gap-3 sm:px-[18px] sm:py-3.5">
          <Search size={18} className="shrink-0 text-muted" />
          <input
            ref={inputRef}
            type="text"
            className="flex-1 border-none bg-transparent text-base font-medium text-foreground outline-none placeholder:text-[0.9rem] placeholder:text-muted md:text-base"
            placeholder="Search or paste any Room ID (e.g. wb-7f91, my-chat, project-alpha)..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            className="cursor-pointer rounded-md border-none bg-transparent p-1 text-muted hover:bg-foreground/8 hover:text-foreground"
            onClick={onClose}
            title="Close (Esc)"
          >
            <X size={16} />
          </button>
        </form>

        {/* Room Type Selector Filter */}
        <div className="flex gap-1 overflow-x-auto border-b border-white/5 bg-black/20 px-3 py-2 sm:gap-1.5 sm:px-4 sm:py-2.5">
          {ROOM_TYPES.map(t => (
            <button
              key={t.id}
              type="button"
              className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 py-[3px] text-[0.72rem] font-semibold whitespace-nowrap transition-all sm:px-2.5 sm:py-1 sm:text-[0.78rem] ${
                selectedType === t.id
                  ? 'border-primary bg-primary/20 text-white'
                  : 'border-white/8 bg-white/4 text-muted hover:bg-white/8 hover:text-white'
              }`}
              onClick={() => setSelectedType(t.id)}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* Instant Match Action Box */}
        {detectedTarget && (
          <div
            className="flex cursor-pointer items-center justify-between border-b border-primary/25 bg-primary/12 px-[18px] py-3.5 transition-colors hover:bg-primary/20"
            onClick={handleJoin}
          >
            <div className="flex items-center gap-3">
              <Sparkles size={16} className="text-primary" />
              <div>
                <div className="text-[0.92rem] text-foreground">
                  Jump to <strong>{detectedTarget.type}</strong>: <code className="rounded bg-black/30 px-1.5 py-0.5 text-sky-300">{detectedTarget.name}</code>
                </div>
                <div className="mt-0.5 text-[0.75rem] text-muted">Press Enter to join immediately</div>
              </div>
            </div>
            <button
              type="button"
              className="flex cursor-pointer items-center gap-1.5 rounded-md border-none bg-primary px-3 py-1.5 text-[0.8rem] font-bold text-white"
            >
              <span>Join</span> <ArrowRight size={14} />
            </button>
          </div>
        )}

        {/* Recent Workspaces History */}
        <div className="max-h-[260px] overflow-y-auto px-[18px] py-3.5">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[0.75rem] font-bold tracking-[0.05em] text-muted uppercase">
              <Clock size={13} /> Recently Visited Workspaces
            </span>
            {recentRooms.length > 0 && (
              <button
                className="flex cursor-pointer items-center gap-1 border-none bg-transparent text-[0.72rem] text-muted hover:text-red-500"
                onClick={handleClearHistory}
                title="Clear history"
              >
                <Trash2 size={12} /> Clear
              </button>
            )}
          </div>

          {recentRooms.length === 0 ? (
            <div className="py-4 text-center text-[0.82rem] text-muted">
              No recent rooms yet. Enter any room ID above to jump into collaboration!
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {recentRooms.map((item, idx) => (
                <div
                  key={idx}
                  className="flex cursor-pointer items-center justify-between rounded-lg border border-white/4 bg-white/3 px-3 py-2 transition-all hover:border-white/10 hover:bg-white/7"
                  onClick={() => {
                    onClose();
                    navigate(item.url);
                  }}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="rounded border border-blue-500/30 bg-blue-500/15 px-1.5 py-0.5 text-[0.68rem] font-bold text-blue-400">{item.type}</span>
                    <span className="text-[0.85rem] font-semibold text-foreground">{item.roomName}</span>
                  </div>
                  <span className="text-[0.9rem] text-muted">↳</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Hotkey Info */}
        <div className="hidden items-center justify-end gap-3.5 border-t border-white/5 bg-black/30 px-[18px] py-2 text-[0.72rem] text-muted sm:flex">
          <span><kbd className="rounded bg-white/10 px-[5px] py-0.5 font-sans font-semibold text-slate-300">Esc</kbd> to close</span>
          <span><kbd className="rounded bg-white/10 px-[5px] py-0.5 font-sans font-semibold text-slate-300">↵</kbd> to select</span>
          <span><kbd className="rounded bg-white/10 px-[5px] py-0.5 font-sans font-semibold text-slate-300">Ctrl</kbd> + <kbd className="rounded bg-white/10 px-[5px] py-0.5 font-sans font-semibold text-slate-300">K</kbd> to toggle</span>
        </div>
      </div>
    </div>
  );
}
