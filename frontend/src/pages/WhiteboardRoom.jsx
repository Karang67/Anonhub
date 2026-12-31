/**
 * @file WhiteboardRoom.jsx
 * @description Dedicated real-time collaborative Whiteboard page styled with Tailwind CSS v4.
 */

import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Palette, Users, Share2, Copy, Check, Plus, Download,
  Trash2, X, Pencil, ArrowRightLeft, LogOut, Grid
} from 'lucide-react';
import QRCode from 'qrcode';
import { initSocket, getCookie, setCookie } from '../services/socket';
import { useFeatureAccess } from '../context/FeatureAccessContext';
import WhiteboardCanvas from '../components/whiteboard/WhiteboardCanvas';

function generateRoomId() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const part = (len) => Array.from({ length: len }, () => chars.charAt(Math.floor(Math.random() * chars.length))).join('');
  return `wb-${part(4)}-${part(4)}`;
}

export default function WhiteboardRoom() {
  const { roomName } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const socketRef = useRef(null);
  const { isFeatureVisible } = useFeatureAccess();

  const [currentUser, setCurrentUser] = useState(() => {
    const savedName = sessionStorage.getItem('trinetra-username') || sessionStorage.getItem('anonhub-username') || getCookie('trinetra-username') || getCookie('anonhub-username');
    const guestName = savedName || `Guest-${Math.floor(100 + Math.random() * 900)}`;
    sessionStorage.setItem('trinetra-username', guestName);
    sessionStorage.setItem('anonhub-username', guestName);
    setCookie('trinetra-username', guestName);
    setCookie('anonhub-username', guestName);
    return {
      username: guestName,
      color: ['#E11D48', '#2563EB', '#059669', '#D97706', '#7C3AED', '#DB2777', '#0284C7', '#0D9488'][Math.floor(Math.random() * 8)]
    };
  });

  const [roster, setRoster] = useState([]);
  const [copied, setCopied] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [qrCodeUrl, setQrCodeUrl] = useState('');
  const [socketReady, setSocketReady] = useState(false);
  const [isGridMode, setIsGridMode] = useState(false);
  const editorInstanceRef = useRef(null);

  const handleExportJson = () => {
    if (!editorInstanceRef.current) return;
    try {
      const snapshot = editorInstanceRef.current.toJSON(['_wbId']);
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `whiteboard-${roomName}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('Export error:', e);
    }
  };

  const handleToggleGrid = () => {
    const next = !isGridMode;
    setIsGridMode(next);
    if (editorInstanceRef.current) {
      const wrapper = editorInstanceRef.current.getElement?.()?.closest('.whiteboard-canvas-container');
      if (wrapper) wrapper.classList.toggle('bg-[radial-gradient(circle,rgba(148,163,184,0.3)_1px,transparent_1px)]', next);
    }
  };

  const handleClearBoard = () => {
    if (!window.confirm('Are you sure you want to clear the entire whiteboard? This will affect all participants.')) return;
    if (editorInstanceRef.current) {
      const canvas = editorInstanceRef.current;
      canvas.clear();
      const dark = ['dark', 'dracula', 'cyberpunk', 'ocean', 'midnight'].includes(
        document.documentElement.getAttribute('data-theme') || 'modern'
      );
      canvas.backgroundColor = dark ? '#0f172a' : '#ffffff';
      canvas.requestRenderAll();
    }
    socketRef.current?.emit('whiteboard-clear', { roomName });
  };

  const handleSwitchRoom = () => {
    const targetRoom = prompt('Enter Room ID to open or join whiteboard:', roomName || '');
    if (targetRoom && targetRoom.trim() && targetRoom.trim() !== roomName) {
      navigate(`/whiteboard/${encodeURIComponent(targetRoom.trim())}`);
    }
  };

  const queryRoom = searchParams.get('room') || searchParams.get('project');
  useEffect(() => {
    if (!roomName) {
      if (queryRoom) {
        navigate(`/whiteboard/${encodeURIComponent(queryRoom)}`, { replace: true });
        return;
      }
      const activeProject = sessionStorage.getItem('trinetra-active-project-room') || sessionStorage.getItem('anonhub-active-project-room') || getCookie('trinetra-active-project-room');
      navigate(`/whiteboard/${activeProject || generateRoomId()}`, { replace: true });
    }
  }, [roomName, queryRoom, navigate]);

  useEffect(() => {
    if (!roomName) return;
    const socket = initSocket();
    socketRef.current = socket;
    setSocketReady(true);

    socket.on('set username', (assignedName) => {
      if (assignedName) {
        setCurrentUser((prev) => ({ ...prev, username: assignedName }));
        sessionStorage.setItem('trinetra-username', assignedName);
        sessionStorage.setItem('anonhub-username', assignedName);
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [roomName]);

  useEffect(() => {
    if (showShareModal && typeof window !== 'undefined') {
      QRCode.toDataURL(window.location.href, { width: 220, margin: 2, color: { dark: '#0f172a', light: '#ffffff' } })
        .then((url) => setQrCodeUrl(url))
        .catch((err) => console.error('QR Code Error:', err));
    }
  }, [showShareModal]);

  const handleCopyLink = () => {
    const url = window.location.href;
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }).catch(() => {
      const input = document.createElement('input');
      input.value = url;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    });
  };

  const handleNewBoard = () => navigate(`/whiteboard/${generateRoomId()}`);

  const handleLeaveRoom = () => {
    if (window.confirm(`Are you sure you want to exit whiteboard room "${roomName}"?`)) {
      socketRef.current?.emit('leave whiteboard', { roomName });
      sessionStorage.removeItem('trinetra-active-whiteboard-room');
      sessionStorage.removeItem('anonhub-active-whiteboard-room');
      navigate('/');
    }
  };

  const currentRoom = roomName || queryRoom || 'main';
  const btnBase =
    'inline-flex h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-2 text-xs font-semibold text-white transition hover:bg-white/20 sm:h-8 sm:w-auto sm:px-2.5';

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-slate-950">
      {/* Top Bar */}
      <header className="flex min-h-[calc(52px+env(safe-area-inset-top,0px))] shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-slate-900/95 px-2.5 pt-[env(safe-area-inset-top,0px)] text-white backdrop-blur-xl sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/')}
            title="Back to Home"
            className="inline-flex cursor-pointer items-center gap-1.5 border-none bg-transparent p-0 text-white"
          >
            <Palette size={18} className="shrink-0 text-primary" />
            <span className="text-sm font-bold tracking-tight sm:text-base">Trinetra</span>
            <span className="hidden rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold uppercase sm:inline-block">
              Whiteboard
            </span>
          </button>

          <button
            type="button"
            onClick={handleSwitchRoom}
            title="Click to switch or join any Room ID"
            className="inline-flex max-w-[115px] cursor-pointer items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-white/20 sm:max-w-[200px]"
          >
            <span className="hidden text-slate-400 sm:inline">Room:</span>
            <span className="truncate font-mono">{currentRoom}</span>
            <Pencil size={11} className="shrink-0 opacity-80" />
          </button>
        </div>

        {/* Center: Participants */}
        {isFeatureVisible('whiteboard.collaboration') && (
          <div className="hidden items-center gap-2 lg:flex">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-xs font-medium text-slate-200">
              <Users size={13} />
              <span>{roster.length || 1} online</span>
            </div>
            <div className="flex items-center gap-1.5">
              {roster.slice(0, 4).map((p) => (
                <div
                  key={p.id}
                  style={{ borderColor: p.color || '#2563EB' }}
                  className="inline-flex items-center gap-1.5 rounded-full border bg-white/5 px-2.5 py-0.5 text-[11px] font-medium text-slate-200"
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color || '#2563EB' }} />
                  <span>{p.username} {p.isSelf ? '(You)' : ''}</span>
                </div>
              ))}
              {roster.length > 4 && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-slate-300">+{roster.length - 4}</span>
              )}
            </div>
          </div>
        )}

        {/* Right: Actions (horizontally scrollable on narrow phones so nothing is hidden) */}
        <div className="flex max-w-[62vw] items-center gap-1.5 overflow-x-auto [scrollbar-width:none] sm:max-w-none">
          <button type="button" onClick={handleSwitchRoom} title="Switch Room" className={btnBase}>
            <ArrowRightLeft size={13} />
            <span className="hidden md:inline">Switch</span>
          </button>
          <button type="button" onClick={handleToggleGrid} title={isGridMode ? 'Hide Grid' : 'Show Grid'} className={btnBase}>
            <Grid size={13} />
            <span className="hidden md:inline">{isGridMode ? 'Grid On' : 'Grid'}</span>
          </button>
          {isFeatureVisible('whiteboard.export') && (
            <button type="button" onClick={handleExportJson} title="Export JSON" className={btnBase}>
              <Download size={14} />
              <span className="hidden md:inline">Export</span>
            </button>
          )}
          <button type="button" onClick={handleClearBoard} title="Clear board" className={btnBase}>
            <Trash2 size={14} />
          </button>
          <button type="button" onClick={() => setShowShareModal(true)} title="Share" className={`${btnBase} border-primary/40 bg-primary/25 hover:bg-primary/35`}>
            {copied ? <Check size={14} /> : <Share2 size={14} />}
            <span className="hidden md:inline">{copied ? 'Copied' : 'Share'}</span>
          </button>
          <button type="button" onClick={handleNewBoard} title="New Board" className={btnBase}>
            <Plus size={14} />
            <span className="hidden md:inline">New</span>
          </button>
          <button
            type="button"
            onClick={handleLeaveRoom}
            title="Exit Whiteboard Room"
            className="inline-flex h-9 min-w-9 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/15 px-2 text-xs font-semibold text-rose-400 transition hover:bg-rose-500/25 sm:h-8 sm:w-auto sm:px-2.5"
          >
            <LogOut size={13} />
            <span className="hidden md:inline">Exit</span>
          </button>
        </div>
      </header>

      {/* Main Canvas Viewport */}
      <main className="relative min-h-0 flex-1 overflow-hidden">
        {socketReady && socketRef.current && (
          <WhiteboardCanvas
            roomName={currentRoom}
            socket={socketRef.current}
            currentUser={currentUser}
            onRosterUpdate={setRoster}
            onEditorMount={(ed) => { editorInstanceRef.current = ed; }}
            height="100%"
          />
        )}
      </main>

      {/* Share Modal */}
      {showShareModal && (
        <div
          onClick={() => setShowShareModal(false)}
          className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[calc(100dvh-32px)] w-full max-w-[440px] overflow-y-auto rounded-2xl border border-border bg-surface p-6 text-foreground shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2 text-base font-bold">
                <Share2 size={18} className="text-primary" />
                <span>Invite Collaborators</span>
              </div>
              <button
                type="button"
                onClick={() => setShowShareModal(false)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border-none bg-transparent text-muted hover:bg-canvas hover:text-foreground"
              >
                <X size={18} />
              </button>
            </div>

            <p className="m-0 mb-4 text-sm leading-relaxed text-muted">
              Anyone with this link can join this Whiteboard immediately and draw together in real time — <strong className="text-foreground">no account required.</strong>
            </p>

            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={window.location.href}
                onClick={(e) => e.target.select()}
                className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2.5 text-sm text-foreground outline-none"
              />
              <button
                type="button"
                onClick={handleCopyLink}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border-none px-4 py-2.5 text-sm font-semibold text-white transition ${
                  copied ? 'bg-emerald-600' : 'bg-primary hover:opacity-90'
                }`}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                <span>{copied ? 'Copied!' : 'Copy'}</span>
              </button>
            </div>

            {qrCodeUrl && (
              <div className="mt-5 flex flex-col items-center gap-2.5">
                <span className="text-xs text-muted">Or scan QR Code to join on phone/tablet:</span>
                <div className="rounded-xl border border-border bg-white p-2 shadow-sm">
                  <img src={qrCodeUrl} alt="Room QR Code" className="block h-44 w-44" />
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowShareModal(false)}
                className="cursor-pointer rounded-xl border border-border bg-canvas px-5 py-2 text-sm font-semibold text-foreground hover:opacity-90"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
