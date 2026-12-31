/**
 * @file GlobalChat.jsx
 * @description Global Public Anonymous Chat styled with Tailwind CSS v4.
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Globe, Send, ShieldAlert, ArrowDown, Edit3,
  MessageSquare, Sparkles, AlertCircle, WifiOff, Check, X,
  Edit2, Trash2
} from 'lucide-react';
import { initSocket } from '../services/socket';

const MAX_MESSAGE_LEN = 2000;

export default function GlobalChat() {
  const getPersistentGuestId = () => {
    const key = 'trinetra-guest-id';
    let id = localStorage.getItem(key);
    if (!id) {
      id = typeof crypto !== 'undefined' && crypto.randomUUID
        ? `gc_${crypto.randomUUID()}`
        : `gc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(key, id);
    }
    return id;
  };
  const persistentGuestId = getPersistentGuestId();

  const [messages, setMessages] = useState([]);
  const [inputMsg, setInputMsg] = useState('');
  const [onlineCount, setOnlineCount] = useState(1);
  const [currentUser, setCurrentUser] = useState({ guestId: '', username: 'Guest', color: '#2563EB' });
  const [connected, setConnected] = useState(false);
  const [rateLimitWarning, setRateLimitWarning] = useState(null);
  const [systemAlert, setSystemAlert] = useState(null);
  const [showNickModal, setShowNickModal] = useState(false);
  const [newNickInput, setNewNickInput] = useState('');
  const [editingMessageId, setEditingMessageId] = useState(null);
  const [editingText, setEditingText] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const [isAtBottom, setIsAtBottom] = useState(true);

  const socketRef = useRef(null);
  const currentUserRef = useRef(currentUser);
  const messagesEndRef = useRef(null);
  const scrollContainerRef = useRef(null);

  useEffect(() => { currentUserRef.current = currentUser; }, [currentUser]);

  const formatTime = (ts) => {
    if (!ts) return '';
    try { return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
    catch { return ''; }
  };

  // Safe URL parser (non-stateful regex for .test())
  const renderMessageText = (text) => {
    if (!text) return null;
    const splitRe = /(https?:\/\/[^\s]+)/g;
    const isUrlRe = /^https?:\/\/[^\s]+$/;
    return text.split(splitRe).map((part, i) =>
      isUrlRe.test(part) ? (
        <a
          key={i}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="underline decoration-current/60 underline-offset-2 hover:opacity-80"
        >
          {part}
        </a>
      ) : part
    );
  };

  const scrollToBottom = useCallback((smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
    setUnreadCount(0);
    setIsAtBottom(true);
  }, []);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    setIsAtBottom(atBottom);
    if (atBottom) setUnreadCount(0);
  };

  useEffect(() => {
    const socket = initSocket();
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      socket.emit('join-global-chat', { username: currentUserRef.current.username, persistentGuestId });
    });

    socket.on('disconnect', () => setConnected(false));

    socket.on('global-chat-init', (data) => {
      if (data.user) {
        setCurrentUser(data.user);
        currentUserRef.current = data.user;
        setNewNickInput(data.user.username);
      }
      if (Array.isArray(data.messages)) setMessages(data.messages);
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'auto' }), 60);
    });

    socket.on('global-chat-message', (newMsg) => {
      setMessages((prev) => {
        const next = [...prev, newMsg];
        return next.length > 100 ? next.slice(-100) : next;
      });
      const el = scrollContainerRef.current;
      if (el) {
        const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
        const isSelf = newMsg.guestId === currentUserRef.current.guestId || newMsg.username === currentUserRef.current.username;
        if (dist < 100 || isSelf) setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);
        else setUnreadCount((c) => c + 1);
      }
    });

    socket.on('global-chat-message-edited', (data) => {
      setMessages((prev) => prev.map((m) => (m._id === data._id ? { ...m, msg: data.msg, edited: true } : m)));
    });

    socket.on('global-chat-message-deleted', ({ messageId }) => {
      setMessages((prev) => prev.filter((m) => m._id !== messageId));
    });

    socket.on('global-chat-count', ({ count }) => setOnlineCount(count || 1));

    socket.on('global-chat-system', ({ msg }) => {
      setMessages((prev) => [...prev, { _id: `sys_${Date.now()}_${Math.random()}`, isSystem: true, msg, timestamp: new Date() }]);
    });

    socket.on('global-username-updated', ({ username }) => {
      setCurrentUser((prev) => ({ ...prev, username }));
      currentUserRef.current.username = username;
    });

    socket.on('global-chat-rate-limited', ({ message }) => {
      setRateLimitWarning(message || 'You are sending messages too quickly. Please wait.');
      setTimeout(() => setRateLimitWarning(null), 4000);
    });

    socket.on('global-chat-disabled', ({ message }) => {
      setSystemAlert(message || 'Global Chat is currently disabled.');
    });

    socket.connect();
    if (socket.connected) {
      setConnected(true);
      socket.emit('join-global-chat', { username: currentUserRef.current.username, persistentGuestId });
    }

    return () => {
      socket.emit('leave-global-chat');
      ['connect', 'disconnect', 'global-chat-init', 'global-chat-message', 'global-chat-message-edited',
        'global-chat-message-deleted', 'global-chat-count', 'global-chat-system', 'global-username-updated',
        'global-chat-rate-limited', 'global-chat-disabled'].forEach((ev) => socket.off(ev));
      socket.disconnect();
    };
  }, []);

  const handleSendMessage = (e) => {
    if (e) e.preventDefault();
    const clean = inputMsg.trim();
    if (!clean || !socketRef.current) return;
    socketRef.current.emit('send-global-message', { message: clean });
    setInputMsg('');
  };

  const handleSaveEdit = (msgId) => {
    const clean = editingText.trim();
    if (!clean) return;
    socketRef.current?.emit('edit-global-message', { messageId: msgId, newMsg: clean });
    setEditingMessageId(null);
    setEditingText('');
  };

  const handleSaveNickname = (e) => {
    e.preventDefault();
    const cleanNick = newNickInput.trim().slice(0, 30);
    if (!cleanNick || !socketRef.current) return;
    socketRef.current.emit('update-global-username', { username: cleanNick });
    setShowNickModal(false);
  };

  return (
    <div className="mx-auto flex h-[calc(100dvh-var(--header-height,70px)-24px)] w-full max-w-[1040px] flex-col p-2 sm:p-4">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-lg">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-canvas/70 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Globe size={20} />
            </div>
            <div>
              <h1 className="m-0 text-base font-bold text-foreground sm:text-lg">Global Anonymous Chat</h1>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                {connected ? (
                  <>
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    {onlineCount} {onlineCount === 1 ? 'person' : 'people'} online
                  </>
                ) : (
                  <>
                    <WifiOff size={13} className="text-amber-500" />
                    <span className="text-amber-500">Connecting...</span>
                  </>
                )}
              </span>
            </div>
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-foreground">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: currentUser.color || '#3b82f6' }} />
            <span className="max-w-[120px] truncate">{currentUser.username}</span>
            <button
              type="button"
              onClick={() => setShowNickModal(true)}
              title="Change Nickname"
              aria-label="Change Nickname"
              className="flex cursor-pointer items-center border-none bg-transparent p-0.5 text-muted hover:text-primary"
            >
              <Edit3 size={13} />
            </button>
          </div>
        </header>

        {/* Notice Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-canvas/40 px-4 py-2 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles size={13} className="text-primary" />
            Public &amp; anonymous conversation. Do not share sensitive passwords.
          </span>
          <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 font-medium text-foreground">
            Rolling 100 messages
          </span>
        </div>

        {systemAlert && (
          <div className="flex items-center gap-2 bg-rose-500/10 px-4 py-2.5 text-sm font-medium text-rose-600 dark:text-rose-400">
            <AlertCircle size={16} /> <span>{systemAlert}</span>
          </div>
        )}

        {rateLimitWarning && (
          <div className="flex items-center gap-2 bg-amber-500/10 px-4 py-2.5 text-sm font-medium text-amber-700 dark:text-amber-400">
            <ShieldAlert size={16} /> <span>{rateLimitWarning}</span>
          </div>
        )}

        {/* Messages Feed */}
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="relative flex-1 overflow-y-auto px-3 py-4 sm:px-5"
        >
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-canvas text-primary">
                <MessageSquare size={28} />
              </div>
              <h2 className="m-0 text-lg font-semibold text-foreground">Welcome to Global Chat</h2>
              <p className="m-0 max-w-sm text-sm text-muted">
                Say hello and start an instant conversation with collaborators from anywhere.
              </p>
            </div>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {messages.map((item, idx) => {
                if (item.isSystem) {
                  return (
                    <li key={item._id || idx} className="my-1 text-center text-xs font-medium text-muted">
                      <span className="rounded-full bg-canvas px-3 py-1">{item.msg}</span>
                    </li>
                  );
                }

                const isSelf = item.guestId === currentUser.guestId || item.username === currentUser.username;
                const isEditing = editingMessageId === item._id;

                return (
                  <li key={item._id || idx} className={`flex flex-col gap-1 ${isSelf ? 'items-end' : 'items-start'}`}>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold" style={{ color: isSelf ? 'var(--primary-color)' : (item.color || 'var(--text-muted)') }}>
                        {item.username} {isSelf && '(You)'}
                      </span>
                      <span className="text-[11px] text-muted">
                        {formatTime(item.timestamp)}
                        {item.edited && <span className="italic"> (edited)</span>}
                      </span>

                      {isSelf && !isEditing && item._id && (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => { setEditingMessageId(item._id); setEditingText(item.msg); }}
                            title="Edit message"
                            aria-label="Edit message"
                            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-none bg-transparent text-muted hover:bg-canvas hover:text-foreground"
                          >
                            <Edit2 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => socketRef.current?.emit('delete-global-message', { messageId: item._id })}
                            title="Delete message"
                            aria-label="Delete message"
                            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border-none bg-transparent text-muted hover:bg-rose-500/10 hover:text-rose-500"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )}
                    </div>

                    {isEditing ? (
                      <div className="flex w-full max-w-md flex-col gap-2 rounded-xl border border-border bg-canvas p-2.5">
                        <input
                          type="text"
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveEdit(item._id);
                            else if (e.key === 'Escape') { setEditingMessageId(null); setEditingText(''); }
                          }}
                          autoFocus
                          maxLength={MAX_MESSAGE_LEN}
                          className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-base text-foreground outline-none focus:border-primary"
                        />
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(item._id)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border-none bg-primary px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            <Check size={12} /> Save
                          </button>
                          <button
                            type="button"
                            onClick={() => { setEditingMessageId(null); setEditingText(''); }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-muted"
                          >
                            <X size={12} /> Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        className={`max-w-[85%] break-words rounded-2xl px-4 py-2.5 text-sm leading-relaxed sm:max-w-[72%] ${
                          isSelf
                            ? 'bg-primary text-white'
                            : 'border border-border bg-canvas text-foreground'
                        }`}
                      >
                        {renderMessageText(item.msg)}
                      </div>
                    )}
                  </li>
                );
              })}
              <div ref={messagesEndRef} className="h-px" />
            </ul>
          )}

          {!isAtBottom && (
            <button
              type="button"
              onClick={() => scrollToBottom(true)}
              className="sticky bottom-3 left-1/2 inline-flex -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-foreground shadow-lg"
            >
              <ArrowDown size={14} />
              <span>Latest</span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] text-white">{unreadCount}</span>
              )}
            </button>
          )}
        </div>

        {/* Input Bar */}
        <footer className="border-t border-border bg-canvas/70 px-3 py-2.5 pb-[max(10px,env(safe-area-inset-bottom,10px))] sm:px-4">
          <form onSubmit={handleSendMessage} className="flex items-center gap-2">
            <div className="relative flex flex-1 items-center">
              <input
                type="text"
                placeholder="Type an anonymous message..."
                value={inputMsg}
                onChange={(e) => setInputMsg(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSendMessage(); } }}
                maxLength={MAX_MESSAGE_LEN}
                className="w-full rounded-xl border border-border bg-surface py-2.5 pr-16 pl-4 text-base text-foreground outline-none transition focus:border-primary"
              />
              <span className="pointer-events-none absolute right-3 font-mono text-[10px] text-muted">
                {inputMsg.length}/{MAX_MESSAGE_LEN}
              </span>
            </div>

            <button
              type="submit"
              disabled={!inputMsg.trim() || !connected}
              title="Send to Global Chat"
              aria-label="Send message"
              className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border-none bg-primary text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send size={17} />
            </button>
          </form>
        </footer>
      </div>

      {/* Nickname Modal */}
      {showNickModal && (
        <div
          onClick={() => setShowNickModal(false)}
          className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-2xl"
          >
            <h3 className="m-0 mb-4 text-lg font-bold text-foreground">Change Anonymous Nickname</h3>
            <form onSubmit={handleSaveNickname} className="flex flex-col gap-3">
              <input
                type="text"
                placeholder="Enter nickname (e.g. Cosmic Fox)"
                value={newNickInput}
                onChange={(e) => setNewNickInput(e.target.value)}
                maxLength={30}
                autoFocus
                className="w-full rounded-xl border border-border bg-canvas px-4 py-2.5 text-base text-foreground outline-none focus:border-primary"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNickModal(false)}
                  className="cursor-pointer rounded-xl border border-border bg-transparent px-4 py-2 text-sm font-semibold text-muted hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="cursor-pointer rounded-xl border-none bg-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
                >
                  Save Nickname
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
