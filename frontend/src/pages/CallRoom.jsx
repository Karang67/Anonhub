/**
 * @file CallRoom.jsx
 * @description Dedicated full-screen real-time WebRTC Video Call room styled with Tailwind CSS v4.
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Video, VideoOff, Mic, MicOff, MonitorUp, PhoneOff,
  MessageSquare, X, Send, Home, RefreshCw
} from 'lucide-react';
import { getApiUrl } from '../config';
import { initSocket, getCookie, setCookie } from '../services/socket';
import { globalCallSession } from '../services/callSession';
import AccessKeyModal from '../components/AccessKeyModal';

const canShareScreen = () => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getDisplayMedia);

function formatTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function getInitials(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? (parts[0][0] + parts[1][0]).toUpperCase() : name[0].toUpperCase();
}

const AVATAR_COLORS = ['#7c4dff', '#f50057', '#00bcd4', '#4caf50', '#ff5722', '#2196f3', '#e91e63', '#009688'];

function getAvatarColor(name) {
  if (!name) return AVATAR_COLORS[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function RemoteVideoTile({ peer, stream }) {
  const videoRef = useRef(null);
  const [hasVideo, setHasVideo] = useState(false);

  useEffect(() => {
    if (!videoRef.current || !stream) return;
    videoRef.current.srcObject = stream;
    videoRef.current.play().catch(() => {});

    const updateTracks = () => {
      const v = stream.getVideoTracks();
      setHasVideo(v.length > 0 && v[0].enabled);
    };
    updateTracks();
    stream.onaddtrack = updateTracks;
    stream.onremovetrack = updateTracks;
  }, [stream]);

  return (
    <div className="relative flex min-h-[200px] items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[#0d0f1a]">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className={`absolute inset-0 h-full w-full bg-black object-contain ${hasVideo ? 'block' : 'hidden'}`}
      />
      {!hasVideo && (
        <div className="z-10 flex flex-col items-center gap-2.5">
          <div
            className="flex h-16 w-16 items-center justify-center rounded-full text-xl font-bold text-white shadow-lg"
            style={{ background: getAvatarColor(peer.username) }}
          >
            {getInitials(peer.username)}
          </div>
          <span className="text-sm font-medium text-slate-200">{peer.username}</span>
        </div>
      )}
      <div className="absolute bottom-2.5 left-2.5 z-20 inline-flex items-center gap-1.5 rounded-full bg-black/65 px-3 py-1 text-xs font-medium text-white backdrop-blur">
        <span className={peer.micMuted ? 'text-rose-400' : 'text-emerald-400'}>
          {peer.micMuted ? <MicOff size={11} /> : <Mic size={11} />}
        </span>
        <span>{peer.username}</span>
      </div>
    </div>
  );
}

export default function CallRoom() {
  const { roomName } = useParams();
  const navigate = useNavigate();

  const [isAuthed, setIsAuthed] = useState(false);
  const [authError, setAuthError] = useState('');
  const [username, setUsername] = useState('');
  const [callState, setCallState] = useState(() => globalCallSession.getState());
  const socketRef = useRef(null);

  const [sidebarOpen, setSidebarOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth > 768);
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const [roster, setRoster] = useState([]);
  const messagesEndRef = useRef(null);
  const localVideoRef = useRef(null);

  // Refs prevent toggling sidebar or username updates from tearing down the Socket.IO connection
  const sidebarOpenRef = useRef(sidebarOpen);
  const usernameRef = useRef(username);
  useEffect(() => { sidebarOpenRef.current = sidebarOpen; }, [sidebarOpen]);
  useEffect(() => { usernameRef.current = username; }, [username]);

  useEffect(() => {
    const unsubscribe = globalCallSession.subscribe((newState) => setCallState({ ...newState }));
    return () => unsubscribe();
  }, []);

  const localVideoRefCallback = useCallback((node) => {
    localVideoRef.current = node;
    if (node) {
      const stream = callState.screenSharing && callState.screenStream ? callState.screenStream : callState.localStream;
      if (stream && node.srcObject !== stream) {
        node.srcObject = stream;
        node.play().catch(() => {});
      }
    }
  }, [callState.localStream, callState.screenStream, callState.screenSharing]);

  useEffect(() => {
    if (localVideoRef.current) {
      const stream = callState.screenSharing && callState.screenStream ? callState.screenStream : callState.localStream;
      if (stream && localVideoRef.current.srcObject !== stream) {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }
    }
  }, [callState.localStream, callState.screenStream, callState.screenSharing]);

  useEffect(() => {
    const tryAutoAuth = async () => {
      const savedKey = sessionStorage.getItem(`accesskey_project_${roomName}`) || getCookie(`accesskey_project_${roomName}`) || '';
      try {
        const res = await fetch(getApiUrl('/create-project'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: roomName, accessKey: savedKey })
        });
        if (res.ok) {
          const data = await res.json();
          const uname = sessionStorage.getItem('trinetra-username') || sessionStorage.getItem('anonhub-username') || getCookie('trinetra-username') || getCookie('anonhub-username') || 'Anonymous';
          setUsername(uname);
          if (data.ownerToken) localStorage.setItem(`owner_token_${roomName}`, data.ownerToken);
          setIsAuthed(true);
        }
      } catch {
        setIsAuthed(true);
      }
    };
    tryAutoAuth();
  }, [roomName]);

  const handleAuthSubmit = async (rName, accessKey) => {
    setAuthError('');
    try {
      const res = await fetch(getApiUrl('/create-project'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: rName, accessKey })
      });
      const data = await res.json();
      if (res.ok) {
        sessionStorage.setItem(`accesskey_project_${rName}`, accessKey);
        setCookie(`accesskey_project_${rName}`, accessKey);
        setCookie('trinetra-active-call-room', rName);
        if (data.ownerToken) localStorage.setItem(`owner_token_${rName}`, data.ownerToken);
        const uname = sessionStorage.getItem('trinetra-username') || sessionStorage.getItem('anonhub-username') || getCookie('trinetra-username') || getCookie('anonhub-username') || 'Anonymous';
        setUsername(uname);
        setIsAuthed(true);
      } else {
        setAuthError(data.error || 'Invalid access key or room name.');
      }
    } catch {
      setAuthError('Network error. Please try again.');
    }
  };

  useEffect(() => {
    if (!isAuthed || !roomName) return;
    const socket = initSocket();
    socketRef.current = socket;
    globalCallSession.attachSocket(socket);

    const savedKey = sessionStorage.getItem(`accesskey_project_${roomName}`) || getCookie(`accesskey_project_${roomName}`) || '';
    const doJoinRoom = () => socket.emit('join-call-room', { room: roomName, accessKey: savedKey });

    socket.on('connect', doJoinRoom);
    socket.on('set username', (name) => setUsername(name));
    socket.on('room users', (users) => setRoster(users.map((u) => ({ socketId: u.id, username: u.username }))));
    socket.on('chat message', ({ username: u, msg, timestamp }) => {
      setMessages((prev) => [...prev, {
        id: `msg-${timestamp || Date.now()}-${Math.random()}`,
        author: u,
        text: msg,
        ts: timestamp || Date.now(),
        isSelf: u === usernameRef.current
      }]);
      if (!sidebarOpenRef.current) setUnreadCount((c) => c + 1);
    });
    socket.on('load messages', (msgs) => {
      setMessages(msgs.map((m) => ({
        id: m._id || `hist-${m.timestamp}-${Math.random()}`,
        author: m.username,
        text: m.msg,
        ts: m.timestamp || Date.now(),
        isSelf: m.username === usernameRef.current
      })));
    });

    socket.connect();
    if (socket.connected) doJoinRoom();

    return () => {
      socket.off('connect', doJoinRoom);
      socket.off('set username');
      socket.off('room users');
      socket.off('chat message');
      socket.off('load messages');
    };
  }, [isAuthed, roomName]);

  useEffect(() => {
    if (!isAuthed || !roomName) return;
    const persisted = globalCallSession.getPersistedCallState(roomName);
    if (persisted && persisted.active && !callState.inCall) {
      startCall(false);
    }
  }, [isAuthed, roomName]);

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);
  useEffect(() => { if (sidebarOpen) setUnreadCount(0); }, [sidebarOpen]);

  const startCall = async (preferScreen = false) => {
    if (preferScreen && !canShareScreen()) {
      alert('Screen sharing is not supported on this mobile browser.');
      return;
    }
    try {
      await globalCallSession.startCall({ roomName, username: username || 'Participant', socket: socketRef.current, preferScreen });
    } catch (err) {
      console.error('startCall error:', err);
      alert('Microphone and camera access is required to join the call.');
    }
  };

  const leaveCall = () => {
    globalCallSession.endCall();
    navigate(`/projects/${encodeURIComponent(roomName)}`);
  };

  const sendMessage = () => {
    const text = inputText.trim();
    if (!text || !socketRef.current) return;
    socketRef.current.emit('room message', { room: roomName, msg: text });
    setInputText('');
  };

  if (!isAuthed) {
    return (
      <AccessKeyModal
        isOpen={true}
        roomName={roomName}
        roomType="call"
        onSubmit={handleAuthSubmit}
        errorMessage={authError}
        onCancel={() => navigate('/')}
      />
    );
  }

  const { inCall, micMuted, videoMuted, screenSharing, facingMode, peers, remoteStreams } = callState;
  const totalTiles = (inCall ? 1 : 0) + peers.length;
  const allowScreen = canShareScreen();

  const ctrlBtn = (active = false, leave = false) =>
    `inline-flex min-h-[44px] min-w-[48px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border px-3 py-1.5 text-[11px] font-semibold transition sm:min-w-[60px] ${
      leave
        ? 'border-rose-500/40 bg-rose-600 text-white hover:bg-rose-500'
        : active
          ? 'border-rose-400/50 bg-rose-500/25 text-rose-300'
          : 'border-white/10 bg-white/10 text-white hover:bg-white/20'
    }`;

  return (
    <div className="relative flex h-dvh w-full overflow-hidden bg-[#04050a] text-white">
      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="flex min-h-[calc(54px+env(safe-area-inset-top,0px))] shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#0b0d17]/90 px-3 pt-[env(safe-area-inset-top,0px)] backdrop-blur-xl sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate(`/projects/${encodeURIComponent(roomName)}`)}
              title="Back to Project Workspace"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
            >
              <Home size={15} />
              <span className="hidden sm:inline">Workspace</span>
            </button>
            <div className="inline-flex min-w-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs">
              <span className="hidden text-slate-400 sm:inline">Room:</span>
              <span className="max-w-[110px] truncate font-mono font-semibold text-white sm:max-w-[200px]">{roomName}</span>
            </div>
            <span className="hidden rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-400 md:inline-block">
              WebRTC P2P
            </span>
          </div>

          <button
            type="button"
            onClick={() => setSidebarOpen((o) => !o)}
            title="Toggle In-Call Chat"
            className="relative inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
          >
            <MessageSquare size={15} />
            <span className="hidden sm:inline">Chat</span>
            {unreadCount > 0 && (
              <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{unreadCount}</span>
            )}
          </button>
        </header>

        {/* Video Grid */}
        <main className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-3 sm:p-4">
          {!inCall ? (
            <div className="flex max-w-md flex-col items-center gap-4 rounded-2xl border border-white/10 bg-white/5 p-7 text-center backdrop-blur-xl">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-400">
                <Video size={36} />
              </div>
              <h3 className="m-0 text-xl font-bold text-white">High-Performance Video Call</h3>
              <p className="m-0 text-sm leading-relaxed text-slate-400">
                Connect with low-latency peer-to-peer audio, video, and screen sharing.
              </p>
              <div className="mt-2 flex w-full flex-wrap items-center justify-center gap-3">
                <button
                  id="callroom-start-btn"
                  type="button"
                  onClick={() => startCall(false)}
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border-none bg-violet-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-violet-500"
                >
                  <Video size={17} />
                  <span>Join Video Call</span>
                </button>
                {allowScreen && (
                  <button
                    type="button"
                    onClick={() => startCall(true)}
                    className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border-none bg-sky-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-sky-500"
                  >
                    <MonitorUp size={17} />
                    <span>Share Screen</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div
              className={`grid h-full w-full gap-3 ${
                totalTiles <= 1
                  ? 'grid-cols-1'
                  : totalTiles === 2
                    ? 'grid-cols-1 md:grid-cols-2'
                    : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
              }`}
            >
              {/* Local Tile */}
              <div className="relative flex min-h-[200px] items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[#0d0f1a]">
                <video
                  ref={localVideoRefCallback}
                  autoPlay
                  playsInline
                  muted
                  className={`absolute inset-0 h-full w-full bg-[#0d0f1a] ${screenSharing ? 'object-contain' : 'object-cover'} ${
                    !screenSharing && facingMode === 'user' ? '-scale-x-100' : ''
                  } ${videoMuted && !screenSharing ? 'hidden' : 'block'}`}
                />
                {videoMuted && !screenSharing && (
                  <div className="z-10 flex flex-col items-center gap-2.5">
                    <div
                      className="flex h-16 w-16 items-center justify-center rounded-full text-xl font-bold text-white shadow-lg"
                      style={{ background: getAvatarColor(username) }}
                    >
                      {getInitials(username)}
                    </div>
                    <span className="text-sm font-medium text-slate-200">{username} (You)</span>
                  </div>
                )}
                {screenSharing && (
                  <div className="absolute top-2.5 left-2.5 z-20 inline-flex items-center gap-1 rounded-full bg-sky-600/90 px-2.5 py-1 text-[11px] font-semibold text-white">
                    <MonitorUp size={11} /> Sharing Screen
                  </div>
                )}
                <div className="absolute bottom-2.5 left-2.5 z-20 inline-flex items-center gap-1.5 rounded-full bg-black/65 px-3 py-1 text-xs font-medium text-white backdrop-blur">
                  <span className={micMuted ? 'text-rose-400' : 'text-emerald-400'}>
                    {micMuted ? <MicOff size={11} /> : <Mic size={11} />}
                  </span>
                  <span>{username} (You) {screenSharing ? '(Screen)' : ''}</span>
                </div>
              </div>

              {peers.map((peer) => (
                <RemoteVideoTile key={peer.socketId} peer={peer} stream={remoteStreams.get(peer.socketId)} />
              ))}
            </div>
          )}
        </main>

        {/* Bottom Controls */}
        {inCall && (
          <footer className="flex shrink-0 flex-wrap items-center justify-center gap-2 border-t border-white/10 bg-[#0b0d17]/95 px-3 py-2.5 pb-[max(12px,env(safe-area-inset-bottom,12px))] backdrop-blur-xl">
            <button id="callroom-mic-btn" type="button" onClick={() => globalCallSession.toggleMic()} className={ctrlBtn(micMuted)}>
              {micMuted ? <MicOff size={18} /> : <Mic size={18} />}
              <span>{micMuted ? 'Unmute' : 'Mic'}</span>
            </button>
            <button id="callroom-cam-btn" type="button" onClick={() => globalCallSession.toggleVideo()} className={ctrlBtn(videoMuted)}>
              {videoMuted ? <VideoOff size={18} /> : <Video size={18} />}
              <span>{videoMuted ? 'Cam Off' : 'Camera'}</span>
            </button>
            <button id="callroom-switch-cam-btn" type="button" onClick={() => globalCallSession.switchCamera()} className={ctrlBtn(false)}>
              <RefreshCw size={18} />
              <span>Flip</span>
            </button>
            {allowScreen && (
              <button
                id="callroom-screen-btn"
                type="button"
                onClick={() => globalCallSession.toggleScreenShare()}
                className={ctrlBtn(screenSharing)}
              >
                <MonitorUp size={18} />
                <span>{screenSharing ? 'Stop' : 'Share'}</span>
              </button>
            )}
            <span className="mx-1 hidden h-8 w-px bg-white/15 sm:inline-block" />
            <button id="callroom-leave-btn" type="button" onClick={leaveCall} className={ctrlBtn(false, true)}>
              <PhoneOff size={18} />
              <span>Leave</span>
            </button>
          </footer>
        )}
      </div>

      {/* In-Call Chat Drawer */}
      {sidebarOpen && (
        <aside className="fixed inset-y-0 right-0 z-[100] flex h-dvh w-full max-w-[320px] flex-col border-l border-white/10 bg-[#0b0d17] shadow-2xl md:static md:w-[300px]">
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 pt-[max(12px,env(safe-area-inset-top,12px))]">
            <h4 className="m-0 text-sm font-bold text-white">In-Call Chat</h4>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border-none bg-transparent text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X size={18} />
            </button>
          </div>

          <div className="border-b border-white/10 px-4 py-2.5">
            <div className="mb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              Participants ({roster.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {roster.map((r) => (
                <span key={r.socketId} className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-2.5 py-0.5 text-[11px] text-slate-200">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  {r.username} {r.socketId === socketRef.current?.id ? '(You)' : ''}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto px-3 py-3">
            {messages.length === 0 && (
              <div className="mt-6 text-center text-xs text-slate-500">No messages yet. Say hello!</div>
            )}
            {messages.map((msg) => (
              <div key={msg.id} className={`flex flex-col gap-0.5 ${msg.isSelf ? 'items-end' : 'items-start'}`}>
                <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                  <span className="font-semibold text-slate-300">{msg.isSelf ? 'You' : msg.author}</span>
                  <span>{formatTime(msg.ts)}</span>
                </div>
                <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${msg.isSelf ? 'bg-violet-600 text-white' : 'bg-white/10 text-slate-100'}`}>
                  {msg.text}
                </div>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          <div className="flex items-center gap-2 border-t border-white/10 p-2.5 pb-[max(12px,env(safe-area-inset-bottom,12px))]">
            <textarea
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } }}
              placeholder="Message..."
              rows={1}
              className="flex-1 resize-none rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-base text-white outline-none focus:border-violet-500"
            />
            <button
              type="button"
              onClick={sendMessage}
              disabled={!inputText.trim()}
              aria-label="Send message"
              className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border-none bg-violet-600 text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Send size={15} />
            </button>
          </div>
        </aside>
      )}
    </div>
  );
}
