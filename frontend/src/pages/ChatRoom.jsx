/**
 * @file ChatRoom.jsx
 * @description Real-time Chat Room client view.
 * Handles instant messaging, peer roster lists, typing indicators, reconnection status,
 * and user avatar hash coloring using a connection to Socket.IO.
 * Enforces key verification gateway overlay (AccessKeyModal) for secure chat spaces.
 *
 * Phase 1 additions:
 * - Share/Invite modal with QR code
 * - Inline image preview + lightbox
 * - "Load older messages" pagination
 * - Custom user nickname (pencil icon edit)
 * - Emoji reactions display
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Users, Send, X, Edit2, Trash2, Link, Check, Copy, Pencil, PhoneCall, Shield, Key, Paperclip, Upload, AlertTriangle, FileText, Download, LogOut, Share2, Sparkles, KeyRound, CheckSquare } from 'lucide-react';
import QRCode from 'qrcode';
import { getApiUrl } from '../config';
import { initSocket, getCookie } from '../services/socket';
import { globalCallSession } from '../services/callSession';
import { deleteRoom } from '../services/api';
import { useFeatureAccess } from '../context/FeatureAccessContext';
import AccessKeyModal from '../components/AccessKeyModal';
import WebRTCCallWidget from '../components/WebRTCCallWidget';

const HEADER_BTN_BASE = 'inline-flex h-[28px] cursor-pointer items-center justify-center gap-1 rounded-[20px] border px-2 font-sans text-[0.72rem] font-semibold tracking-[0.01em] whitespace-nowrap shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-all duration-200 select-none hover:-translate-y-px hover:shadow-[0_3px_8px_rgba(0,0,0,0.08)] active:translate-y-0 sm:h-[29px] sm:px-[9px] sm:text-[0.75rem] md:h-8 md:gap-1.5 md:px-3 md:text-[0.8rem]';
const ATTACHMENT_CARD = 'mt-1.5 flex max-w-[280px] items-center gap-3 rounded-[10px] border px-3 py-2 text-inherit no-underline transition-all duration-200 hover:-translate-y-px';
const OWNER_KEY_INPUT = 'box-border w-full rounded-lg border-[1.5px] border-border bg-canvas px-3 py-[9px] text-base text-foreground outline-none transition-all focus:border-primary focus:bg-surface focus:shadow-[0_0_0_3px_var(--accent-glow)] md:text-[0.84rem]';
const OWNER_KEY_BTN = 'w-full cursor-pointer rounded-lg border-none bg-[linear-gradient(135deg,var(--primary-color),var(--primary-hover))] py-[9px] text-[0.84rem] font-bold tracking-[0.3px] text-white transition-all hover:-translate-y-px hover:opacity-88 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0';
const SWITCH_TRACK = 'relative inline-block h-[18px] w-[34px] shrink-0 cursor-pointer rounded-[20px] bg-border transition-colors duration-220 before:absolute before:top-[2px] before:left-[2px] before:h-[14px] before:w-[14px] before:rounded-full before:bg-white before:shadow-[0_1px_4px_rgba(0,0,0,0.25)] before:transition-transform before:duration-220 peer-checked:bg-primary peer-checked:before:translate-x-[16px]';
const LIGHTBOX_BACKDROP = 'fixed inset-0 z-[99999] flex items-center justify-center bg-black/88 p-4 backdrop-blur-[8px]';
const SHARE_MODAL_CARD = 'w-[min(480px,92vw)] rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-lg),var(--shadow-glow)] sm:px-7 sm:pt-7 sm:pb-6';
const SECTION_TOGGLE = 'flex w-full cursor-pointer items-center gap-[7px] border-none bg-canvas px-3 py-[9px] text-left text-[0.78rem] font-bold tracking-[0.4px] text-muted uppercase transition-colors hover:bg-surface hover:text-primary';

// ─── Image URL detection ─────────────────────────────────────────────────────
const IMAGE_URL_REGEX = /^https?:\/\/.+\.(jpg|jpeg|png|gif|webp|svg)(\?.*)?$/i;

function ChatImageMessage({ fullUrl, filename, onImageClick }) {
  const [hasError, setHasError] = useState(false);

  if (hasError) {
    return (
      <a
        href={fullUrl}
        download={filename}
        target="_blank"
        rel="noopener noreferrer"
        className={`${ATTACHMENT_CARD} border-black/10 bg-black/4 hover:border-white/25 hover:bg-white/15`}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/12 text-primary">
          <FileText size={18} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[0.85rem] font-semibold text-inherit" title={filename}>{filename}</span>
          <span className="text-[0.72rem] opacity-75">IMAGE • Click to view / download</span>
        </div>
        <div className="flex items-center justify-center rounded-md border-none bg-transparent p-1 text-inherit opacity-80 hover:bg-white/10 hover:opacity-100">
          <Download size={15} />
        </div>
      </a>
    );
  }

  return (
    <div className="group/img relative mt-1.5 inline-block max-w-full">
      <img
        src={fullUrl}
        alt={filename}
        className="mt-1.5 block max-h-[150px] max-w-[180px] cursor-zoom-in rounded-lg border border-black/8 object-cover transition-[opacity,transform] duration-150 hover:scale-[1.02] hover:opacity-90 sm:max-h-[200px] sm:max-w-[240px]"
        onClick={() => onImageClick && onImageClick(fullUrl)}
        onError={() => setHasError(true)}
        loading="lazy"
      />
      <a
        href={fullUrl}
        download={filename}
        className="absolute top-2 right-2 flex items-center justify-center rounded-md bg-black/60 p-1 text-white opacity-0 transition-opacity duration-200 group-hover/img:opacity-100 hover:bg-black/85 [@media(hover:none)_and_(pointer:coarse)]:opacity-85"
        title={`Download ${filename}`}
        onClick={e => e.stopPropagation()}
      >
        <Download size={14} />
      </a>
    </div>
  );
}

/**
 * Renders a single message's text content, auto-detecting attachments, images, and URLs.
 */
function MessageContent({ text, onImageClick }) {
  if (!text) return null;
  const trimmed = text.trim();

  // 1. Check for Audio / Voice Notes
  if (trimmed.startsWith('data:audio') || /\.(mp3|wav|ogg|webm)($|\?)/i.test(trimmed)) {
    return (
      <div className="chat-voice-note-card" style={{ marginTop: '4px', maxWidth: '100%' }}>
        <audio controls src={trimmed} style={{ maxWidth: '100%', height: '36px' }} />
      </div>
    );
  }

  // 2. Check if the message is an attachment or image URL
  const isAttachment = trimmed.includes('/api/attachments/') || trimmed.startsWith('/attachments/');
  const isDirectImage = IMAGE_URL_REGEX.test(trimmed) || (isAttachment && (/\.(jpg|jpeg|png|gif|webp|svg)($|\?)/i.test(trimmed) || /[?&]type=image/i.test(trimmed)));

  // If it is an image
  if (isDirectImage) {
    const fullUrl = trimmed.startsWith('http') ? trimmed : getApiUrl(trimmed);
    let filename = 'Image';
    try {
      const urlObj = new URL(fullUrl, window.location.origin);
      filename = urlObj.searchParams.get('name') || 'image';
    } catch(e) {}

    return <ChatImageMessage fullUrl={fullUrl} filename={filename} onImageClick={onImageClick} />;
  }

  // 3. If it's a non-image attachment (PDF, DOCX, ZIP, or /api/attachments/:id)
  if (isAttachment) {
    const fullUrl = trimmed.startsWith('http') ? trimmed : getApiUrl(trimmed);
    let filename = 'Attachment';
    let fileType = 'File';
    try {
      const urlObj = new URL(fullUrl, window.location.origin);
      filename = urlObj.searchParams.get('name') || urlObj.pathname.split('/').pop() || 'Attachment';
      const rawType = urlObj.searchParams.get('type') || '';
      fileType = rawType ? rawType.split('/').pop() : (filename.split('.').pop() || 'FILE');
    } catch(e) {}

    return (
      <a
        href={fullUrl}
        download={filename}
        target="_blank"
        rel="noopener noreferrer"
        className={`${ATTACHMENT_CARD} border-white/12 bg-black/15 hover:border-white/25 hover:bg-white/15`}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/12 text-current">
          <FileText size={18} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[0.85rem] font-semibold text-inherit" title={filename}>{filename}</span>
          <span className="text-[0.72rem] opacity-75">{fileType.toUpperCase()} • Click to download</span>
        </div>
        <div className="flex items-center justify-center rounded-md border-none bg-transparent p-1 text-inherit opacity-80 hover:bg-white/10 hover:opacity-100">
          <Download size={15} />
        </div>
      </a>
    );
  }

  // 4. Standard text with URL detection
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);
  return (
    <span className="break-words whitespace-pre-wrap">
      {parts.map((part, i) =>
        urlRegex.test(part) ? (
          <a key={i} href={part} className="break-all text-secondary underline" target="_blank" rel="noopener noreferrer">{part}</a>
        ) : part
      )}
    </span>
  );
}

/**
 * Share / Invite modal with QR code.
 */
function ShareModal({ roomName, accessKey, onClose }) {
  const inviteUrl = `${window.location.origin}/chat/${encodeURIComponent(roomName)}`;
  const [copied, setCopied] = useState(false);
  const canvasRef = useRef(null);

  useEffect(() => {
    if (canvasRef.current) {
      QRCode.toCanvas(canvasRef.current, inviteUrl, {
        width: 180,
        margin: 2,
        color: { dark: '#1a1a2e', light: '#ffffff' }
      });
    }
  }, [inviteUrl]);

  const handleCopy = () => {
    navigator.clipboard.writeText(inviteUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className={LIGHTBOX_BACKDROP} onClick={onClose}>
      <div className={SHARE_MODAL_CARD} onClick={e => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="m-0 text-[1.1rem] font-extrabold text-primary">🔗 Invite to Room</h3>
          <button
            className="flex cursor-pointer items-center rounded-md border-none bg-transparent p-1 text-muted transition-colors hover:bg-canvas hover:text-foreground"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        <p className="mb-4 text-[0.85rem] leading-[1.5] text-muted">
          Share this link to invite others to <strong>{roomName}</strong>.
          <span className="mt-1 block text-[0.78rem] text-amber-500">⚠️ Anyone with this link can join — share privately.</span>
        </p>
        <div className="mb-4 flex justify-center">
          <canvas ref={canvasRef} className="rounded-lg" />
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            className="min-w-0 flex-1 rounded-lg border-[1.5px] border-border bg-canvas px-3 py-2 font-mono text-[0.8rem] text-foreground outline-none"
            value={inviteUrl}
            readOnly
            onClick={e => e.target.select()}
          />
          <button
            className={`flex shrink-0 cursor-pointer items-center justify-center gap-[5px] rounded-lg border-none px-3.5 py-2 text-[0.8rem] font-bold whitespace-nowrap text-white transition-colors ${
              copied ? 'bg-emerald-600' : 'bg-primary hover:bg-primary-hover'
            }`}
            onClick={handleCopy}
          >
            {copied ? <><Check size={14} /> Copied!</> : <><Copy size={14} /> Copy</>}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Lightbox overlay for full-size image view.
 */
function ImageLightbox({ src, onClose }) {
  useEffect(() => {
    const handleKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div className={LIGHTBOX_BACKDROP} onClick={onClose}>
      <button
        className="absolute top-4 right-4 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-white/12 text-white transition-colors hover:bg-white/22"
        onClick={onClose}
        aria-label="Close lightbox"
      >
        <X size={20} />
      </button>
      <img
        src={src}
        alt="Full size"
        className="max-h-[85vh] max-w-[min(90vw,900px)] rounded-[10px] object-contain shadow-[0_20px_60px_rgba(0,0,0,0.5)]"
        onClick={e => e.stopPropagation()}
      />
    </div>
  );
}

/**
 * ChatRoom Component
 * Orchestrates local state hooks and listeners to coordinate live chat channels.
 */
export default function ChatRoom() {
  const { roomName } = useParams();
  const navigate = useNavigate();
  const { isFeatureVisible, can } = useFeatureAccess();

  // Real-time synchronization states
  const [messages, setMessages] = useState([]);
  const [messageInput, setMessageInput] = useState('');
  const [users, setUsers] = useState([]);
  const [typingUser, setTypingUser] = useState('');
  const [username, setUsername] = useState('');

  // Access Overlay gating states
  const [showOverlay, setShowOverlay] = useState(false);
  const [overlayError, setOverlayError] = useState('');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [tourStep, setTourStep] = useState(-1);
  const [isOwner, setIsOwner] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState(null);
  const [editingText, setEditingText] = useState('');
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  const [selectedMessageIds, setSelectedMessageIds] = useState([]);

  // ── Room Permissions (synced from server) ────────────────────────────────
  const [roomPermissions, setRoomPermissions] = useState({
    allowUserEdit: false,
    allowUserDelete: false,
    allowUserUpload: true
  });

  // ── Owner Permissions Panel (sidebar) ────────────────────────────────────
  const [showPermissionsPanel, setShowPermissionsPanel] = useState(false);

  // ── Owner Key Entry (sidebar — for claiming ownership) ───────────────────
  const [showOwnerKeyEntry, setShowOwnerKeyEntry] = useState(false);
  const [ownerKeyInput, setOwnerKeyInput] = useState('');
  const [ownerKeyError, setOwnerKeyError] = useState('');
  const [ownerKeySuccess, setOwnerKeySuccess] = useState('');
  const [claimingOwnership, setClaimingOwnership] = useState(false);
  const [newCustomOwnerKey, setNewCustomOwnerKey] = useState('');
  const [customOwnerKeyMsg, setCustomOwnerKeyMsg] = useState(null);

  // ── Room Delete state ─────────────────────────────────────────────────────
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingRoom, setDeletingRoom] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // ── File Upload ──────────────────────────────────────────────────────────
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef(null);

  // ── Phase 1 states ──────────────────────────────────────────────────────────
  const [showShareModal, setShowShareModal] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState(null);
  const [hasOlderMessages, setHasOlderMessages] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [isEditingNickname, setIsEditingNickname] = useState(false);
  const [nicknameInput, setNicknameInput] = useState('');
  const [mySocketId, setMySocketId] = useState(null);
  const [socketInstance, setSocketInstance] = useState(null);

  // Connection references & view locks
  const socketRef = useRef(null);
  const chatMessagesRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const accessKeyRef = useRef('');

  /**
   * Generates a deterministic background color based on a username hash.
   */
  const getAvatarColor = (name) => {
    if (!name) name = 'Anonymous';
    const colors = [
      '#A93F55', '#2E4052', '#3B7A57', '#8F6BBF',
      '#D97A53', '#4A7C59', '#61A5C2', '#D9A05B'
    ];
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  };

  /**
   * Formats database Date strings into local AM/PM time tags.
   */
  const formatTime = (timestamp) => {
    const date = timestamp ? new Date(timestamp) : new Date();
    let hours = date.getHours();
    let minutes = date.getMinutes();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12 || 12;
    minutes = minutes < 10 ? '0' + minutes : minutes;
    return `${hours}:${minutes} ${ampm}`;
  };

  // Onboarding walkthrough tour logic
  useEffect(() => {
    const handleStartTour = () => setTourStep(0);
    window.addEventListener('start-trinetra-tour', handleStartTour);
    window.addEventListener('start-anonhub-tour', handleStartTour);
    const hasSeenTour = localStorage.getItem('trinetra_chat_tour_seen') || localStorage.getItem('anonhub_chat_tour_seen');
    if (!hasSeenTour) {
      const t = setTimeout(() => setTourStep(0), 1500);
      return () => {
        clearTimeout(t);
        window.removeEventListener('start-trinetra-tour', handleStartTour);
        window.removeEventListener('start-anonhub-tour', handleStartTour);
      };
    }
    return () => {
      window.removeEventListener('start-trinetra-tour', handleStartTour);
      window.removeEventListener('start-anonhub-tour', handleStartTour);
    };
  }, []);

  // Lock body scroll for chat room page
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  // Connection lifecycle
  useEffect(() => {
    const socket = initSocket();
    socketRef.current = socket;
    setSocketInstance(socket);
    socket.connect();

    const savedKey = sessionStorage.getItem(`accesskey_chat_${roomName}`) || '';
    accessKeyRef.current = savedKey;
    const ownerToken = localStorage.getItem(`owner_token_chat_${roomName}`)
      || localStorage.getItem(`owner_token_chat_${roomName.toLowerCase()}`)
      || localStorage.getItem(`owner_token_${roomName}`)
      || localStorage.getItem(`owner_token_${roomName.toLowerCase()}`)
      || '';
    socket.emit('join room', { room: roomName, accessKey: savedKey, ownerToken });

    socket.on('connect', () => {
      setMySocketId(socket.id);
      const currentKey = sessionStorage.getItem(`accesskey_chat_${roomName}`) || '';
      const token = localStorage.getItem(`owner_token_chat_${roomName}`)
        || localStorage.getItem(`owner_token_chat_${roomName.toLowerCase()}`)
        || localStorage.getItem(`owner_token_${roomName}`)
        || localStorage.getItem(`owner_token_${roomName.toLowerCase()}`)
        || '';
      socket.emit('join room', { room: roomName, accessKey: currentKey, ownerToken: token });
    });

    socket.on('set username', (name) => {
      setUsername(name);
      setNicknameInput(name);
      // Use a session cookie (no max-age) so the name persists across page
      // navigations within the same browser session but resets when the browser closes.
      document.cookie = `trinetra-username=${encodeURIComponent(name)}; path=/; SameSite=Lax`;
      document.cookie = `anonhub-username=${encodeURIComponent(name)}; path=/; SameSite=Lax`;
      sessionStorage.setItem('trinetra-username', name);
      sessionStorage.setItem('anonhub-username', name);
      if (socketRef.current) {
        socketRef.current.auth = { ...socketRef.current.auth, username: name };
      }
    });

    // Custom nickname confirmed by server
    socket.on('username updated', (name) => {
      setUsername(name);
      setNicknameInput(name);
      document.cookie = `trinetra-username=${encodeURIComponent(name)}; path=/; SameSite=Lax`;
      document.cookie = `anonhub-username=${encodeURIComponent(name)}; path=/; SameSite=Lax`;
      sessionStorage.setItem('trinetra-username', name);
      sessionStorage.setItem('anonhub-username', name);
      if (socketRef.current) {
        socketRef.current.auth = { ...socketRef.current.auth, username: name };
      }
    });

    socket.on('access denied', (data) => {
      setShowOverlay(true);
      setOverlayError(data.message);
    });

    socket.on('join success', () => {
      setShowOverlay(false);
      setOverlayError('');
    });

    socket.on('room deleted', ({ room, message }) => {
      alert(message || 'This chat room has been permanently deleted by the owner.');
      navigate('/');
    });

    socket.on('set owner token', (token) => {
      localStorage.setItem(`owner_token_chat_${roomName}`, token);
      localStorage.setItem(`owner_token_chat_${roomName.toLowerCase()}`, token);
      localStorage.setItem(`owner_token_${roomName}`, token);
      localStorage.setItem(`owner_token_${roomName.toLowerCase()}`, token);
    });

    socket.on('is owner', (status) => setIsOwner(status));

    socket.on('load messages', (messagesArray) => {
      if (Array.isArray(messagesArray)) {
        setMessages(messagesArray);
        // If server returned < 50, there's nothing older to load
        setHasOlderMessages(messagesArray.length >= 50);
      }
    });

    socket.on('chat message', (data) => {
      setTypingUser('');
      setMessages(prev => [...prev, data]);
    });

    socket.on('message deleted', ({ messageId }) => {
      setMessages(prev => prev.filter(msg => msg._id !== messageId));
    });

    socket.on('messages deleted', ({ messageIds }) => {
      setMessages(prev => prev.filter(msg => !messageIds.includes(msg._id)));
      setSelectedMessageIds([]);
    });

    socket.on('message edited', ({ messageId, newMsg }) => {
      setMessages(prev => prev.map(msg =>
        msg._id === messageId ? { ...msg, msg: newMsg } : msg
      ));
    });

    // Room permissions update
    socket.on('room permissions', (perms) => {
      setRoomPermissions({
        allowUserEdit:   !!perms.allowUserEdit,
        allowUserDelete: !!perms.allowUserDelete,
        allowUserUpload: perms.allowUserUpload !== false
      });
    });

    // Claim ownership result
    socket.on('claim ownership result', ({ success, message }) => {
      setClaimingOwnership(false);
      if (success) {
        setOwnerKeySuccess(message);
        setOwnerKeyError('');
        setOwnerKeyInput('');
        setTimeout(() => setOwnerKeySuccess(''), 4000);
      } else {
        setOwnerKeyError(message);
        setOwnerKeySuccess('');
      }
    });

    socket.on('set owner key result', ({ success, message }) => {
      if (success) {
        setCustomOwnerKeyMsg({ type: 'success', text: message });
        setNewCustomOwnerKey('');
        setTimeout(() => setCustomOwnerKeyMsg(null), 4000);
      } else {
        setCustomOwnerKeyMsg({ type: 'error', text: message });
      }
    });

    // Emoji reaction update
    socket.on('reaction update', ({ messageId, reactions }) => {
      setMessages(prev => prev.map(msg =>
        msg._id === messageId ? { ...msg, reactions } : msg
      ));
    });

    socket.on('typing', (msg) => {
      setTypingUser(msg);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => setTypingUser(''), 4000);
    });

    socket.on('room users', (usersArray) => {
      if (Array.isArray(usersArray)) setUsers(usersArray);
    });

    socket.on('connect_error', () => {
      setMessages(prev => [
        ...prev,
        { username: 'System', msg: '⚠️ Connection lost. Attempting to reconnect...', timestamp: Date.now() }
      ]);
    });

    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (!globalCallSession.isSessionActive(roomName)) {
        socket.disconnect();
      }
    };
  }, [roomName]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (chatMessagesRef.current) {
      chatMessagesRef.current.scrollTo({
        top: chatMessagesRef.current.scrollHeight,
        behavior: 'smooth'
      });
    }
  }, [messages, typingUser]);

  // ── Load older messages (pagination) ───────────────────────────────────────
  const handleLoadOlder = useCallback(async () => {
    if (loadingOlder || !hasOlderMessages) return;
    const oldest = messages.find(m => m.timestamp);
    const before = oldest ? new Date(oldest.timestamp).toISOString() : new Date().toISOString();
    setLoadingOlder(true);
    try {
      const res = await fetch(getApiUrl(`/api/messages/${encodeURIComponent(roomName)}?before=${encodeURIComponent(before)}&limit=50`));
      if (!res.ok) throw new Error('Failed');
      const older = await res.json();
      if (older.length === 0) {
        setHasOlderMessages(false);
      } else {
        setMessages(prev => [...older, ...prev]);
        if (older.length < 50) setHasOlderMessages(false);
        // Maintain scroll position so user doesn't get jumped to top
        const container = chatMessagesRef.current;
        if (container) {
          const prevScrollHeight = container.scrollHeight;
          requestAnimationFrame(() => {
            container.scrollTop = container.scrollHeight - prevScrollHeight;
          });
        }
      }
    } catch {
      // Silently fail — user can try again
    } finally {
      setLoadingOlder(false);
    }
  }, [loadingOlder, hasOlderMessages, messages, roomName]);

  // ── Save nickname ───────────────────────────────────────────────────────────
  const handleSaveNickname = useCallback(() => {
    const trimmed = nicknameInput.trim().slice(0, 50);
    if (!trimmed || trimmed === username) {
      setIsEditingNickname(false);
      return;
    }
    socketRef.current?.emit('update username', { username: trimmed });
    setIsEditingNickname(false);
  }, [nicknameInput, username]);

  // ── Message actions ─────────────────────────────────────────────────────────
  const handleSendMessage = (e) => {
    e.preventDefault();
    const msg = messageInput.trim();
    if (msg && socketRef.current) {
      socketRef.current.emit('room message', { room: roomName, msg });
      setMessageInput('');
    }
  };

  const handleInputChange = (e) => {
    setMessageInput(e.target.value);
    if (socketRef.current) {
      socketRef.current.emit('typing', { room: roomName });
    }
  };

  const handleDeleteMessageClick = (messageId) => {
    if (window.confirm('Are you sure you want to delete this message?')) {
      socketRef.current?.emit('delete message', { room: roomName, messageId });
    }
  };

  const handleSaveEdit = (messageId) => {
    if (editingText.trim() && socketRef.current) {
      socketRef.current.emit('edit message', { room: roomName, messageId, newMsg: editingText.trim() });
      setEditingMessageId(null);
      setEditingText('');
    }
  };

  const handleToggleSelectMessage = (messageId) => {
    setSelectedMessageIds(prev =>
      prev.includes(messageId) ? prev.filter(id => id !== messageId) : [...prev, messageId]
    );
  };

  const handleDeleteSelected = () => {
    if (selectedMessageIds.length === 0) return;
    if (window.confirm(`Delete ${selectedMessageIds.length} message(s)?`)) {
      socketRef.current?.emit('delete messages', { room: roomName, messageIds: selectedMessageIds });
      setIsMultiSelectMode(false);
      setSelectedMessageIds([]);
    }
  };

  // ── Permissions panel helpers ───────────────────────────────────────────
  const handlePermissionToggle = (key) => {
    const updated = { ...roomPermissions, [key]: !roomPermissions[key] };
    setRoomPermissions(updated);
    socketRef.current?.emit('update permissions', { room: roomName, ...updated });
  };

  // ── Owner Key Claim ─────────────────────────────────────────────────────
  const handleClaimOwnership = () => {
    const key = ownerKeyInput.trim();
    if (!key) { setOwnerKeyError('Please enter your access key.'); return; }
    setClaimingOwnership(true);
    setOwnerKeyError('');
    setOwnerKeySuccess('');
    socketRef.current?.emit('claim ownership', { room: roomName, accessKey: key });
  };

  const handleSaveCustomOwnerKey = () => {
    const key = newCustomOwnerKey.trim();
    if (!key) { setCustomOwnerKeyMsg({ type: 'error', text: 'Please enter a key.' }); return; }
    socketRef.current?.emit('set owner key', { room: roomName, newOwnerKey: key });
  };

  const handleDeleteChatRoom = async () => {
    if (deleteConfirmText.trim().toLowerCase() !== roomName.trim().toLowerCase()) {
      setDeleteError(`Please type "${roomName}" exactly to confirm.`);
      return;
    }
    const ownerToken = localStorage.getItem(`owner_token_chat_${roomName}`)
      || localStorage.getItem(`owner_token_chat_${roomName.toLowerCase()}`)
      || localStorage.getItem(`owner_token_${roomName}`)
      || localStorage.getItem(`owner_token_${roomName.toLowerCase()}`);
    if (!ownerToken) {
      setDeleteError('Owner token not found in this browser session.');
      return;
    }
    setDeletingRoom(true);
    setDeleteError('');
    try {
      await deleteRoom('chat', roomName, ownerToken);
      localStorage.removeItem(`owner_token_chat_${roomName}`);
      localStorage.removeItem(`owner_token_${roomName}`);
      setShowDeleteModal(false);
      navigate('/');
    } catch (err) {
      setDeleteError(err.message || 'Failed to delete room.');
      setDeletingRoom(false);
    }
  };

  // ── File Upload ─────────────────────────────────────────────────────────
  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // Reset input so same file can be re-uploaded
    e.target.value = '';
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('room', roomName);
      const res = await fetch(getApiUrl('/upload'), { method: 'POST', body: formData });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Upload failed');
      }
      const data = await res.json();
      const location = data.location;
      const filename = data.filename || file.name;
      const contentType = data.contentType || file.type;

      // Preserve filename & type in query parameter for rich preview across all clients
      const fileUrl = `${getApiUrl(location)}?name=${encodeURIComponent(filename)}&type=${encodeURIComponent(contentType)}`;

      if (location && socketRef.current) {
        socketRef.current.emit('room message', { room: roomName, msg: fileUrl });
      }
    } catch (err) {
      alert(`Upload failed: ${err.message}`);
    } finally {
      setUploading(false);
    }
  };

  const handleOverlaySubmit = (room, key) => {
    sessionStorage.setItem(`accesskey_chat_${roomName}`, key);
    accessKeyRef.current = key;
    const token = localStorage.getItem(`owner_token_chat_${roomName}`)
      || localStorage.getItem(`owner_token_chat_${roomName.toLowerCase()}`)
      || '';
    if (socketRef.current) {
      socketRef.current.emit('join room', { room: roomName, accessKey: key, ownerToken: token });
    }
  };

  // ── Emoji reaction helpers ──────────────────────────────────────────────────
  const EMOJIS = ['👍', '❤️', '😂', '🔥', '😮', '😢'];

  const handleToggleReaction = (messageId, emoji, currentReactions) => {
    const myUsername = username;
    const existing = (currentReactions || []).find(r => r.emoji === emoji);
    const alreadyReacted = existing?.users?.includes(myUsername);
    if (alreadyReacted) {
      socketRef.current?.emit('remove reaction', { room: roomName, messageId, emoji });
    } else {
      socketRef.current?.emit('add reaction', { room: roomName, messageId, emoji });
    }
  };

  const handleLeaveRoom = () => {
    if (window.confirm(`Are you sure you want to leave chat room "${roomName}"?`)) {
      socketRef.current?.emit('leave room', { room: roomName });
      sessionStorage.removeItem(`accesskey_chat_${roomName}`);
      sessionStorage.removeItem(`accesskey_chat_${roomName.toLowerCase()}`);
      sessionStorage.removeItem('trinetra-active-chat-room');
      sessionStorage.removeItem('anonhub-active-chat-room');
      navigate('/chat');
    }
  };

  const handleCloseSession = () => {
    if (window.confirm(`Close active session for "${roomName}"?\n\nThis will clear your saved room access key and disconnect you from the active chat so you can re-enter with a different key or account.`)) {
      if (socketRef.current) {
        socketRef.current.emit('leave room', { room: roomName });
      }
      sessionStorage.removeItem(`accesskey_chat_${roomName}`);
      sessionStorage.removeItem(`accesskey_chat_${roomName.toLowerCase()}`);
      sessionStorage.removeItem('trinetra-active-chat-room');
      sessionStorage.removeItem('anonhub-active-chat-room');
      accessKeyRef.current = '';
      setMessages([]);
      setUsers([]);
      setOverlayError('');
      setShowOverlay(true);
    }
  };

  return (
    <div className="box-border flex h-[calc(100dvh-var(--header-height,60px))] w-full max-w-full flex-col overflow-hidden p-0 md:h-[calc(100dvh-var(--header-height,60px)-32px)] md:px-6 md:pb-6">
      {/* Access Authentication modal gating */}
      {showOverlay && (
        <AccessKeyModal
          title="Chat Room Verification"
          subtitle={`Please enter the access key to enter chat room: ${roomName}`}
          errorMessage={overlayError}
          onSubmit={handleOverlaySubmit}
        />
      )}

      {/* Share / Invite Modal */}
      {showShareModal && (
        <ShareModal
          roomName={roomName}
          onClose={() => setShowShareModal(false)}
        />
      )}

      {/* Image Lightbox */}
      {lightboxSrc && (
        <ImageLightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
      )}

      {/* Primary chat layout view */}
      <div className="mx-auto grid h-full w-full max-w-[1300px] flex-1 grid-cols-1 overflow-hidden rounded-none border-x-0 border-y border-border bg-surface shadow-lg md:grid-cols-[1fr_300px] md:rounded-2xl md:border">
        <div className="flex h-full min-h-0 flex-col bg-black/1" onClick={() => { if (mobileSidebarOpen) setMobileSidebarOpen(false); }}>

          {/* Top header bar */}
          <div className="flex min-h-0 flex-col items-stretch justify-between gap-2.5 border-b border-border bg-surface px-3 py-2.5 text-[0.88rem] font-bold md:min-h-[52px] md:flex-row md:flex-wrap md:items-center md:px-5 md:py-3 md:text-[1.1rem]">
            <div className="flex min-w-0 flex-1 items-center">
              {isEditingNickname ? (
                <div className="flex flex-1 items-center gap-1.5">
                  <input
                    className="min-w-0 flex-1 rounded-[20px] border-[1.5px] border-primary bg-surface px-2.5 py-1 text-base text-foreground shadow-[0_0_0_3px_var(--accent-glow)] outline-none md:text-[0.85rem]"
                    value={nicknameInput}
                    onChange={e => setNicknameInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') handleSaveNickname();
                      else if (e.key === 'Escape') setIsEditingNickname(false);
                    }}
                    autoFocus
                    maxLength={50}
                    placeholder="Your nickname..."
                  />
                  <button
                    className="flex h-[26px] w-[26px] shrink-0 cursor-pointer items-center justify-center rounded-full border-none bg-primary text-white transition-colors hover:bg-primary-hover"
                    onClick={handleSaveNickname}
                    title="Save nickname"
                  >
                    <Check size={13} />
                  </button>
                  <button
                    className="flex h-[26px] w-[26px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-canvas text-muted transition-colors hover:text-foreground"
                    onClick={() => setIsEditingNickname(false)}
                    title="Cancel"
                  >
                    <X size={13} />
                  </button>
                </div>
              ) : (
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="max-w-full truncate text-[0.9rem] font-bold text-foreground md:max-w-[160px] md:text-[0.95rem]">Room: {roomName}</span>
                  <button
                    className="inline-flex cursor-pointer items-center gap-1 rounded-[20px] border border-dashed border-border bg-black/4 px-2 py-0.5 text-[0.72rem] whitespace-nowrap text-muted transition-all hover:border-primary hover:bg-[var(--accent-glow)] hover:text-primary"
                    onClick={() => { setNicknameInput(username); setIsEditingNickname(true); }}
                    title="Change your nickname"
                  >
                    <Pencil size={10} />
                    <span className="max-w-[70px] truncate font-semibold sm:max-w-[100px]">{username}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-start gap-1.5 sm:gap-2">
              {/* Share button */}
              <button
                id="chat-share-btn"
                className={`${HEADER_BTN_BASE} border-secondary/30 bg-secondary/12 text-secondary hover:border-secondary hover:bg-secondary hover:text-white`}
                onClick={() => setShowShareModal(true)}
                title="Share invite link and QR code"
                aria-label="Share chat room"
              >
                <Share2 size={13} className="shrink-0" />
                <span>Share</span>
              </button>

              {/* Guided Tour */}
              <button
                onClick={() => setTourStep(0)}
                className={`${HEADER_BTN_BASE} border-purple-500/30 bg-purple-500/12 text-purple-500 hover:border-purple-500 hover:bg-purple-500 hover:text-white`}
                title="Start interactive guided tour"
                aria-label="Start Tour"
              >
                <Sparkles size={13} className="shrink-0" />
                <span>Tour</span>
              </button>

              {/* Multi-select Mode (Owner or user delete allowed) */}
              {(isOwner || roomPermissions.allowUserDelete) && (
                <button
                  onClick={() => { setIsMultiSelectMode(prev => !prev); setSelectedMessageIds([]); }}
                  className={`${HEADER_BTN_BASE} ${
                    isMultiSelectMode
                      ? 'border-primary bg-primary text-white shadow-[0_3px_12px_var(--accent-glow)]'
                      : 'border-border bg-canvas text-muted'
                  }`}
                  title={isMultiSelectMode ? 'Cancel multi-select' : 'Select messages to delete'}
                  aria-label="Toggle select mode"
                >
                  <CheckSquare size={13} className="shrink-0" />
                  <span>{isMultiSelectMode ? 'Cancel' : 'Select'}</span>
                </button>
              )}

              {/* Session Close Button (Clear saved key & session to enter differently) */}
              <button
                onClick={handleCloseSession}
                className={`${HEADER_BTN_BASE} border-amber-500/30 bg-amber-500/12 text-amber-600 hover:border-amber-600 hover:bg-amber-600 hover:text-white`}
                title="Close active session and clear saved access key to re-enter differently"
                aria-label="Close session"
              >
                <KeyRound size={13} className="shrink-0" />
                <span>Close Session</span>
              </button>

              {/* Exit Room */}
              <button
                onClick={handleLeaveRoom}
                className={`${HEADER_BTN_BASE} border-red-500/30 bg-red-500/10 text-red-500 hover:border-red-500 hover:bg-red-500 hover:text-white`}
                title="Exit chat room and return to lobby"
                aria-label="Exit room"
              >
                <LogOut size={13} className="shrink-0" />
                <span>Exit</span>
              </button>

              {/* Users & Call Panel Toggle */}
              <button
                id="sidebar-toggle"
                className={`${HEADER_BTN_BASE} border-border bg-canvas text-foreground hover:border-secondary hover:bg-secondary/8 hover:text-secondary`}
                onClick={() => setMobileSidebarOpen(prev => !prev)}
                title="Toggle users and call panel"
                aria-label="Toggle users and call"
              >
                <Users size={13} className="shrink-0" />
                <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-emerald-500/18 px-[5px] text-[0.72rem] leading-none font-bold text-emerald-500">{users.length}</span>
                <span className="mx-px font-light opacity-35">|</span>
                <PhoneCall size={12} className="shrink-0" />
                <span>Users & Call</span>
              </button>
            </div>
          </div>

          {/* Load older messages button */}
          {hasOlderMessages && (
            <div className="flex justify-center border-b border-border bg-canvas py-1.5">
              <button
                className="inline-flex cursor-pointer items-center gap-[5px] rounded-[20px] border border-border bg-transparent px-3.5 py-1 text-[0.75rem] font-semibold text-muted transition-all hover:border-primary hover:bg-surface hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                onClick={handleLoadOlder}
                disabled={loadingOlder}
              >
                {loadingOlder ? '⏳ Loading...' : '⬆ Load older messages'}
              </button>
            </div>
          )}

          {/* List of scrollable chat bubbles */}
          <ul ref={chatMessagesRef} className="m-0 flex min-h-0 flex-1 list-none flex-col gap-2.5 overflow-y-auto px-2 py-2.5 [scrollbar-width:thin] sm:gap-3 sm:px-2.5 sm:py-3.5 md:gap-4 md:p-6">
            {messages.map((msg, i) => {
              const isSystem = msg.username === 'System';
              const isOutgoing = msg.username === username;

              if (isSystem) {
                return (
                  <li key={msg._id || i} className="mb-1 flex w-full justify-center">
                    <div className="rounded-[30px] bg-foreground/6 px-4 py-1.5 text-[0.8rem] font-semibold text-muted">{msg.msg}</div>
                  </li>
                );
              }

              const isEditing = editingMessageId === msg._id;
              const reactions = msg.reactions || [];

              return (
                <li key={msg._id || i} className={`mb-1 flex w-full ${isOutgoing ? 'justify-end' : 'justify-start'}`}>
                  {isMultiSelectMode && (
                    <input
                      type="checkbox"
                      checked={selectedMessageIds.includes(msg._id)}
                      onChange={() => handleToggleSelectMessage(msg._id)}
                      className="mr-3 h-[18px] w-[18px] cursor-pointer self-center accent-primary"
                    />
                  )}
                  <div
                    className={`group/msg relative flex max-w-[86%] flex-col rounded-2xl px-3 py-2 text-[0.88rem] leading-[1.45] shadow-sm transition-all sm:max-w-[80%] sm:px-3.5 sm:py-2.5 sm:text-[0.9rem] md:max-w-[70%] md:px-[18px] md:py-3 md:text-[0.95rem] ${
                      isOutgoing
                        ? 'rounded-br-[2px] bg-[linear-gradient(135deg,var(--primary-color)_0%,var(--primary-hover)_100%)] text-white'
                        : 'rounded-bl-[2px] border border-border bg-canvas text-foreground'
                    } ${isMultiSelectMode ? 'cursor-pointer' : ''}`}
                    onClick={isMultiSelectMode ? () => handleToggleSelectMessage(msg._id) : undefined}
                  >
                    <div className="flex items-center justify-between gap-[15px]">
                      <span className={`mb-1 text-[0.7rem] font-extrabold opacity-85 sm:text-[0.75rem] ${isOutgoing ? 'text-white/90' : 'text-primary'}`}>
                        {msg.username} {isOutgoing && '(You)'}
                      </span>
                      {/* Show edit/delete to: owner (any msg) OR non-owner on OWN messages when permission granted */}
                      {!isEditing && !isMultiSelectMode && msg._id && (
                        (isOwner || (isOutgoing && (roomPermissions.allowUserEdit || roomPermissions.allowUserDelete)))
                      ) && (
                        <div className="flex items-center gap-1">
                          {(isOwner || (isOutgoing && roomPermissions.allowUserEdit)) && (
                            <button
                              className={`inline-flex cursor-pointer items-center justify-center border-none bg-transparent p-0.5 transition-colors ${isOutgoing ? 'text-white/70 hover:text-white' : 'text-muted hover:text-primary'}`}
                              onClick={() => { setEditingMessageId(msg._id); setEditingText(msg.msg); }}
                              title="Edit Message"
                            >
                              <Edit2 size={12} />
                            </button>
                          )}
                          {(isOwner || (isOutgoing && roomPermissions.allowUserDelete)) && (
                            <button
                              className={`inline-flex cursor-pointer items-center justify-center border-none bg-transparent p-0.5 transition-colors ${isOutgoing ? 'text-white/70 hover:text-white' : 'text-muted hover:text-primary'}`}
                              onClick={() => handleDeleteMessageClick(msg._id)}
                              title="Delete Message"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {isEditing ? (
                      <div className="mt-1.5 flex w-full min-w-[180px] flex-col gap-2">
                        <input
                          type="text"
                          value={editingText}
                          onChange={e => setEditingText(e.target.value)}
                          className="w-full rounded-md border-[1.5px] border-border bg-canvas px-2.5 py-1.5 text-base text-foreground outline-none md:text-[0.9rem]"
                          autoFocus
                          onKeyDown={e => {
                            if (e.key === 'Enter') handleSaveEdit(msg._id);
                            else if (e.key === 'Escape') setEditingMessageId(null);
                          }}
                        />
                        <div className="flex gap-1.5 self-end">
                          <button
                            onClick={() => handleSaveEdit(msg._id)}
                            className="cursor-pointer rounded border-none bg-primary px-2 py-[3px] text-[0.75rem] font-bold text-white"
                          >
                            Save
                          </button>
                          <button
                            onClick={() => setEditingMessageId(null)}
                            className={`cursor-pointer rounded border border-border bg-transparent px-2 py-[3px] text-[0.75rem] ${isOutgoing ? 'text-white' : 'text-foreground'}`}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <MessageContent text={msg.msg} onImageClick={setLightboxSrc} />
                    )}

                    <span className="mt-1 self-end text-[0.65rem] opacity-60 sm:text-[0.7rem]">{formatTime(msg.timestamp)}</span>

                    {/* Emoji reactions display */}
                    {isFeatureVisible('chat.reactions') && reactions.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {reactions.map(r => {
                          const isMine = r.users?.includes(username);
                          return (
                            <button
                              key={r.emoji}
                              className={`inline-flex cursor-pointer items-center gap-[3px] rounded-[20px] border-[1.5px] px-2 py-0.5 text-[0.78rem] font-semibold transition-all ${
                                isOutgoing
                                  ? isMine
                                    ? 'border-white/70 bg-white/30 text-white'
                                    : 'border-white/30 bg-white/15 text-white'
                                  : isMine
                                    ? 'border-primary bg-[var(--accent-glow)] text-primary'
                                    : 'border-border bg-canvas text-foreground hover:border-primary hover:bg-[var(--accent-glow)]'
                              }`}
                              onClick={() => handleToggleReaction(msg._id, r.emoji, reactions)}
                              title={r.users?.join(', ')}
                            >
                              {r.emoji} <span>{r.users?.length}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Emoji reaction picker row (hover on desktop, always visible on touch) */}
                    {isFeatureVisible('chat.reactions') && can('chat.reactions', 'CREATE') && !isEditing && !isMultiSelectMode && msg._id && (
                      <div className="absolute bottom-[calc(100%+4px)] left-0 z-10 mt-1.5 hidden flex-nowrap gap-[3px] rounded-[20px] border border-border bg-surface px-1.5 py-1 shadow-sm group-hover/msg:flex [@media(hover:none)_and_(pointer:coarse)]:flex [@media(hover:none)_and_(pointer:coarse)]:opacity-92">
                        {EMOJIS.map(emoji => (
                          <button
                            key={emoji}
                            className="cursor-pointer rounded-md border-none bg-transparent px-[3px] py-0.5 text-base leading-none transition-transform duration-100 hover:scale-130"
                            onClick={() => handleToggleReaction(msg._id, emoji, reactions)}
                            title={`React with ${emoji}`}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Real-time typing alerts */}
          {isFeatureVisible('chat.typing_indicator') && (
            <div className="min-h-[24px] px-3 py-1 text-[0.8rem] text-muted italic md:min-h-[28px] md:px-6 md:py-2 md:text-[0.85rem]">
              {typingUser && <span>💬 {typingUser}</span>}
            </div>
          )}

          {/* Message Dispatch form / Bulk actions bar */}
          {isMultiSelectMode ? (
            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-surface px-2.5 pt-2.5 pb-[max(10px,env(safe-area-inset-bottom,10px))] md:px-6 md:py-5">
              <span className="text-[0.95rem] font-semibold text-muted">
                {selectedMessageIds.length} message(s) selected
              </span>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => { setIsMultiSelectMode(false); setSelectedMessageIds([]); }}
                  className="cursor-pointer rounded-[20px] border border-border bg-transparent px-4 py-1.5 text-sm font-semibold text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSelected}
                  disabled={selectedMessageIds.length === 0}
                  className={`rounded-[20px] border-none px-5 py-1.5 text-sm font-bold text-white ${
                    selectedMessageIds.length === 0 ? 'cursor-not-allowed bg-border' : 'cursor-pointer bg-primary hover:bg-primary-hover'
                  }`}
                >
                  Delete Selected
                </button>
              </div>
            </div>
          ) : isFeatureVisible('chat.messaging') && can('chat.messaging', 'CREATE') ? (
            <form
              className="flex shrink-0 gap-1.5 border-t border-border bg-surface px-2 pt-2 pb-[max(10px,env(safe-area-inset-bottom,10px))] sm:gap-2 sm:px-2.5 sm:pt-2.5 md:gap-3 md:px-6 md:py-5"
              onSubmit={handleSendMessage}
            >
              {/* Hidden file input */}
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={handleFileUpload}
                accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.md,.json,.zip"
              />
              {/* File upload button — shown when owner allows uploads OR user is owner */}
              {isFeatureVisible('chat.file_upload') && can('chat.file_upload', 'CREATE') && (isOwner || roomPermissions.allowUserUpload) && (
                <button
                  type="button"
                  className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border-[1.5px] border-border bg-canvas p-0 text-muted transition-all hover:scale-106 hover:border-primary hover:bg-surface hover:text-primary disabled:cursor-not-allowed disabled:opacity-45 md:h-[42px] md:w-[42px]"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  title={uploading ? 'Uploading...' : 'Attach a file'}
                  aria-label="Attach file"
                >
                  {uploading ? <Upload size={16} className="animate-spin" /> : <Paperclip size={16} />}
                </button>
              )}
              <input
                className="min-w-0 flex-1 rounded-[30px] border-[1.5px] border-border bg-canvas px-3 py-2.5 text-base text-foreground outline-none transition-all focus:border-primary focus:bg-surface focus:shadow-[0_0_0_3px_var(--accent-glow)] md:px-[18px] md:py-3.5 md:text-[0.95rem]"
                value={messageInput}
                onChange={handleInputChange}
                placeholder="Type your message..."
                aria-label="Type your message"
                autoComplete="off"
              />
              <button
                type="submit"
                aria-label="Send message"
                className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[30px] border-none bg-primary px-3 text-[0.8rem] font-bold whitespace-nowrap text-white transition-all hover:scale-[1.02] hover:bg-primary-hover sm:px-3.5 sm:text-[0.85rem] md:px-5 md:text-base"
              >
                <span>Send</span>
                <Send size={14} />
              </button>
            </form>
          ) : (
            <div className="border-t border-border bg-surface px-5 py-3.5 text-center text-[0.85rem] font-semibold text-muted">
              🔒 Text messaging is disabled by administrator.
            </div>
          )}
        </div>

        {/* Sidebar list of users + call widget */}
        <aside
          className={`${
            mobileSidebarOpen
              ? 'fixed top-0 right-0 bottom-0 z-[1000] flex h-[100dvh] w-[240px] flex-col border-l border-border bg-surface px-4 pt-[calc(var(--header-height,52px)+env(safe-area-inset-top,0px))] pb-[env(safe-area-inset-bottom,0px)] shadow-lg sm:w-[260px]'
              : 'hidden'
          } min-h-0 overflow-y-auto md:static md:z-auto md:flex md:h-auto md:w-auto md:flex-col md:border-l md:border-border md:bg-surface md:px-4 md:py-[18px] md:shadow-none`}
        >
          <div className="mb-5 flex w-full items-center justify-between">
            <h4 className="m-0 text-[1.05rem] font-extrabold tracking-[0.5px] text-muted uppercase">Users in Room ({users.length})</h4>
            <button
              className="cursor-pointer border-none bg-transparent p-1 text-muted md:hidden"
              onClick={() => setMobileSidebarOpen(false)}
              title="Close Users Panel"
            >
              <X size={18} />
            </button>
          </div>

          {/* Voice & Video Call widget */}
          {socketInstance && (
            <div className="mb-2 max-h-[300px] shrink-0 overflow-y-auto px-3 pt-2.5 pb-1">
              <WebRTCCallWidget
                projectName={roomName}
                socket={socketInstance}
                username={username}
              />
            </div>
          )}

          {/* ── Room Permissions Panel (Owner only) ──────────────────────── */}
          {isOwner && (
            <div className="mb-1.5 shrink-0 overflow-hidden rounded-lg border border-border md:mb-1">
              <button
                className={SECTION_TOGGLE}
                onClick={() => setShowPermissionsPanel(p => !p)}
              >
                <Shield size={13} />
                <span>Room Permissions</span>
                <span className="ml-auto text-[0.6rem] opacity-60">{showPermissionsPanel ? '▲' : '▼'}</span>
              </button>
              {showPermissionsPanel && (
                <div className="flex max-h-[420px] flex-col gap-2.5 overflow-y-auto bg-surface px-3 pt-3 pb-3.5">
                  <p className="m-0 mb-1 text-[0.73rem] leading-[1.45] text-muted">Control what all users can do in this room.</p>
                  <label className="flex cursor-pointer items-center gap-2 border-b border-border py-1.5">
                    <span className="flex flex-1 items-center gap-[5px] text-[0.78rem] font-medium text-foreground select-none">
                      <Edit2 size={12} />
                      Allow users to edit messages
                    </span>
                    <input
                      type="checkbox"
                      className="peer hidden"
                      checked={roomPermissions.allowUserEdit}
                      onChange={() => handlePermissionToggle('allowUserEdit')}
                      id="perm-edit"
                    />
                    <label htmlFor="perm-edit" className={SWITCH_TRACK} />
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 border-b border-border py-1.5">
                    <span className="flex flex-1 items-center gap-[5px] text-[0.78rem] font-medium text-foreground select-none">
                      <Trash2 size={12} />
                      Allow users to delete messages
                    </span>
                    <input
                      type="checkbox"
                      className="peer hidden"
                      checked={roomPermissions.allowUserDelete}
                      onChange={() => handlePermissionToggle('allowUserDelete')}
                      id="perm-delete"
                    />
                    <label htmlFor="perm-delete" className={SWITCH_TRACK} />
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 py-1.5">
                    <span className="flex flex-1 items-center gap-[5px] text-[0.78rem] font-medium text-foreground select-none">
                      <Paperclip size={12} />
                      Allow users to upload files
                    </span>
                    <input
                      type="checkbox"
                      className="peer hidden"
                      checked={roomPermissions.allowUserUpload}
                      onChange={() => handlePermissionToggle('allowUserUpload')}
                      id="perm-upload"
                    />
                    <label htmlFor="perm-upload" className={SWITCH_TRACK} />
                  </label>

                  {/* Set Custom Owner Key Section */}
                  <div className="mt-3 border-t border-border pt-2.5">
                    <p className="m-0 mb-1 text-[0.73rem] leading-[1.45] font-semibold text-foreground">
                      🔑 Set Secret Owner Key
                    </p>
                    <p className="m-0 mb-2 text-[0.73rem] leading-[1.45] text-muted">
                      Set a secret key to manage owner privileges.
                    </p>
                    <div className="flex gap-1.5">
                      <input
                        type="password"
                        className={OWNER_KEY_INPUT}
                        placeholder="New secret Owner Key..."
                        value={newCustomOwnerKey}
                        onChange={e => setNewCustomOwnerKey(e.target.value)}
                        maxLength={128}
                      />
                      <button
                        className={`${OWNER_KEY_BTN} w-auto px-3 whitespace-nowrap`}
                        onClick={handleSaveCustomOwnerKey}
                      >
                        Save
                      </button>
                    </div>
                    {customOwnerKeyMsg && (
                      <p className={`mt-1.5 rounded-[5px] border px-2 py-[5px] text-[0.74rem] font-semibold ${
                        customOwnerKeyMsg.type === 'error'
                          ? 'border-red-500/20 bg-red-500/10 text-red-500'
                          : 'border-emerald-500/20 bg-emerald-500/10 text-emerald-600'
                      }`}>
                        {customOwnerKeyMsg.text}
                      </p>
                    )}
                  </div>

                  {/* Danger Zone */}
                  <div className="mt-3.5 border-t border-red-500/30 pt-2.5">
                    <p className="m-0 mb-1 flex items-center gap-1 text-[0.73rem] leading-[1.45] font-bold text-red-500">
                      <AlertTriangle size={12} /> Danger Zone
                    </p>
                    <p className="m-0 mb-2 text-[0.73rem] leading-[1.45] text-muted">
                      Permanently delete this chat room and all messages.
                    </p>
                    <button
                      onClick={() => { setShowDeleteModal(true); setDeleteConfirmText(''); setDeleteError(''); }}
                      className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border-none bg-red-500 px-3 py-1.5 text-[0.8rem] font-semibold text-white hover:bg-red-600"
                    >
                      <Trash2 size={12} /> Delete Room
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ── Owner Access Key Entry (visible to non-owners) ────────────── */}
          {!isOwner && (
            <div className="mb-1.5 shrink-0 overflow-hidden rounded-lg border border-border md:mb-1">
              <button
                className={SECTION_TOGGLE}
                onClick={() => { setShowOwnerKeyEntry(p => !p); setOwnerKeyError(''); setOwnerKeySuccess(''); }}
              >
                <Key size={13} />
                <span>Enter Owner Key</span>
                <span className="ml-auto text-[0.6rem] opacity-60">{showOwnerKeyEntry ? '▲' : '▼'}</span>
              </button>
              {showOwnerKeyEntry && (
                <div className="flex max-h-[420px] flex-col gap-2.5 overflow-y-auto bg-surface px-3 pt-3 pb-3.5">
                  <p className="m-0 mb-1 text-[0.73rem] leading-[1.45] text-muted">Room owners can enter their access key here to reclaim privileges.</p>
                  <input
                    type="password"
                    className={OWNER_KEY_INPUT}
                    placeholder="Enter access key..."
                    value={ownerKeyInput}
                    onChange={e => { setOwnerKeyInput(e.target.value); setOwnerKeyError(''); setOwnerKeySuccess(''); }}
                    onKeyDown={e => { if (e.key === 'Enter') handleClaimOwnership(); }}
                    maxLength={128}
                  />
                  {ownerKeyError && <p className="m-0 rounded-[5px] border border-red-500/20 bg-red-500/10 px-2 py-[5px] text-[0.74rem] font-semibold text-red-500">{ownerKeyError}</p>}
                  {ownerKeySuccess && <p className="m-0 rounded-[5px] border border-emerald-500/20 bg-emerald-500/10 px-2 py-[5px] text-[0.74rem] font-semibold text-emerald-600">{ownerKeySuccess}</p>}
                  <button
                    className={OWNER_KEY_BTN}
                    onClick={handleClaimOwnership}
                    disabled={claimingOwnership}
                  >
                    {claimingOwnership ? 'Verifying...' : 'Claim Ownership'}
                  </button>
                </div>
              )}
            </div>
          )}

          <ul className="m-0 flex min-h-0 flex-1 list-none flex-col gap-3 overflow-y-auto p-0 [scrollbar-width:thin]">
            {users.map((user, i) => {
              const isMe = user.username === username;
              return (
                <li key={i} className="flex items-center gap-3 rounded-lg border border-transparent bg-black/1 px-3 py-2.5 transition-all hover:border-border hover:bg-canvas">
                  <div
                    className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-[0.8rem] font-extrabold text-white sm:h-9 sm:w-9 sm:text-[0.95rem]"
                    style={{ backgroundColor: getAvatarColor(user.username) }}
                  >
                    {user.username ? user.username.charAt(0).toUpperCase() : '?'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between">
                      <span className="truncate text-[0.82rem] font-bold sm:text-[0.9rem]">{user.username}{isMe && ' (You)'}</span>
                      <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500"></span>
                    </div>
                    <div className="mt-0.5 text-[0.75rem] text-muted">
                      <span>online</span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </aside>
      </div>

      {/* Interactive Tour Tooltip Card */}
      {tourStep >= 0 && (
        <div className={`tour-tooltip-card chat-step-${tourStep}`}>
          <div className="tour-tooltip-arrow" />
          <div className="tour-tooltip-header">
            <h4>Tour Guide</h4>
            <span className="tour-tooltip-badge">Step {tourStep + 1} of 5</span>
          </div>
          <div className="tour-tooltip-body">
            {tourStep === 0 && <p>Welcome to the <strong>Secure Chat Room</strong>! Enjoy real-time, private group messaging with no registration and full anonymity.</p>}
            {tourStep === 1 && <p>Click the <strong>✏️ Nickname</strong> button in the header to set your custom display name, and view active collaborators in the user roster.</p>}
            {tourStep === 2 && <p>The <strong>Message Feed</strong> supports rich media: inline image rendering, file uploads, and recorded <strong>Voice Notes</strong>.</p>}
            {tourStep === 3 && <p>Hover over any message to add <strong>Emoji Reactions</strong>, reply directly in thread, or pin important notices to the top bar.</p>}
            {tourStep === 4 && <p>Use <strong>🔗 Share Room</strong> to copy invite links or QR codes, or click the <strong>📹 Video Call</strong> button to jump into a live meeting with your team!</p>}
          </div>
          <div className="tour-tooltip-footer">
            <button className="tour-skip-btn" onClick={() => { setTourStep(-1); localStorage.setItem('trinetra_chat_tour_seen', 'true'); }}>Skip</button>
            <button className="tour-next-btn" onClick={() => {
              if (tourStep < 4) setTourStep(prev => prev + 1);
              else { setTourStep(-1); localStorage.setItem('trinetra_chat_tour_seen', 'true'); }
            }}>
              {tourStep === 4 ? 'Finish' : 'Next'}
            </button>
          </div>
        </div>
      )}

      {/* ── Room Deletion Confirmation Modal ────────────────────────────── */}
      {showDeleteModal && (
        <div className={LIGHTBOX_BACKDROP} onClick={() => !deletingRoom && setShowDeleteModal(false)}>
          <div className={`${SHARE_MODAL_CARD} max-w-[420px] border-[1.5px] border-red-500`} onClick={e => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="m-0 flex items-center gap-2 text-[1.1rem] font-extrabold text-red-500">
                <AlertTriangle size={18} /> Delete Room Permanently?
              </h3>
              <button
                className="flex cursor-pointer items-center rounded-md border-none bg-transparent p-1 text-muted hover:bg-canvas hover:text-foreground"
                onClick={() => !deletingRoom && setShowDeleteModal(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <p className="mb-4 text-[0.85rem] leading-[1.6] text-foreground">
              All messages and files associated with <strong>{roomName}</strong> will be permanently removed. This action <strong>cannot be undone</strong>.
            </p>
            <div className="my-3.5">
              <label className="mb-1.5 block text-[0.82rem] font-semibold text-muted">
                Please type <strong>{roomName}</strong> to confirm:
              </label>
              <input
                type="text"
                className={`${OWNER_KEY_INPUT} border-red-500`}
                placeholder={roomName}
                value={deleteConfirmText}
                onChange={e => { setDeleteConfirmText(e.target.value); setDeleteError(''); }}
                disabled={deletingRoom}
                autoFocus
              />
              {deleteError && <p className="mt-1.5 rounded-[5px] border border-red-500/20 bg-red-500/10 px-2 py-[5px] text-[0.74rem] font-semibold text-red-500">{deleteError}</p>}
            </div>
            <div className="mt-4 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                disabled={deletingRoom}
                className="cursor-pointer rounded-lg border border-border bg-transparent px-4 py-2 text-sm font-semibold text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteChatRoom}
                disabled={deletingRoom || deleteConfirmText.trim().toLowerCase() !== roomName.trim().toLowerCase()}
                className="rounded-lg border-none bg-red-500 px-[18px] py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {deletingRoom ? 'Deleting...' : 'Permanently Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
