/**
 * @file Home.jsx
 * @description Landing Page gateway of the AnonHub collaboration platform.
 * Minimalistic glassmorphic UI with instant entry forms for Chat Rooms and Project Workspaces,
 * an interactive workspace preview, direct tool shortcuts, and a 3-step getting-started strip.
 */

import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { getApiUrl } from '../config';
import {
  MessageSquare,
  FolderPlus,
  Users,
  Zap,
  EyeOff,
  ArrowRight,
  Shield,
  Lock,
  Code2,
  Copy,
  Check,
  AlertCircle,
  FileText,
  PenTool,
  Video,
  Monitor,
  KeyRound,
  Share2,
  Sparkles,
  Paperclip
} from 'lucide-react';
import './Home.css';
import { setCookie } from '../services/socket';
import PWAInstallPrompt from '../components/PWAInstallPrompt';

const WORKSPACE_TABS = [
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'docs', label: 'Docs', icon: FileText },
  { id: 'code', label: 'Code', icon: Code2 },
  { id: 'board', label: 'Whiteboard', icon: PenTool },
  { id: 'call', label: 'Call', icon: Video }
];

const SUITE_TOOLS = [
  {
    to: '/chat',
    title: 'Chat Room',
    desc: 'Anonymous messaging with reactions, replies, and edits.',
    icon: MessageSquare
  },
  {
    to: '/projects',
    title: 'Project Room',
    desc: 'Unified hub for docs, code, whiteboard, and files.',
    icon: FolderPlus
  },
  {
    to: '/document',
    title: 'Document Board',
    desc: 'Rich-text notes and shared drafts with version history.',
    icon: FileText
  },
  {
    to: '/code',
    title: 'Coding Board',
    desc: 'Multi-language editor with real-time sync and runner.',
    icon: Code2
  },
  {
    to: '/office',
    title: 'Office Board',
    desc: 'Spreadsheets, word docs, notes, and Kanban tasks.',
    icon: Monitor
  },
  {
    to: '/call',
    title: 'Video Call',
    desc: 'Encrypted peer-to-peer audio, video, and screen share.',
    icon: Video
  }
];

const STEPS = [
  {
    num: '01',
    icon: MessageSquare,
    title: 'Pick a room name',
    desc: 'Choose any name for a chat room, project workspace, or call.'
  },
  {
    num: '02',
    icon: KeyRound,
    title: 'Set an access key',
    desc: 'Protect entry with a shared key. Optionally add an owner key.'
  },
  {
    num: '03',
    icon: Share2,
    title: 'Share & collaborate',
    desc: 'Send the invite link. Everyone joins instantly with zero sign-up.'
  }
];

/**
 * Home Component
 * Houses forms to dynamically route user connection handshakes.
 */
export default function Home() {
  const navigate = useNavigate();

  // Chat Form State bindings
  const [chatRoom, setChatRoom] = useState('');
  const [chatKey, setChatKey] = useState('');
  const [chatOwnerKey, setChatOwnerKey] = useState('');
  const [chatError, setChatError] = useState('');
  const [chatLoading, setChatLoading] = useState(false);

  // Project Form State bindings
  const [projectName, setProjectName] = useState('');
  const [projectKey, setProjectKey] = useState('');
  const [projectOwnerKey, setProjectOwnerKey] = useState('');
  const [projectError, setProjectError] = useState('');
  const [projectLoading, setProjectLoading] = useState(false);

  // Interactive preview tab state
  const [previewTab, setPreviewTab] = useState('chat');

  // Onboarding walkthrough states
  const [tourStep, setTourStep] = useState(-1);

  // Copy invite link state
  const [chatCopied, setChatCopied] = useState(false);
  const [projCopied, setProjCopied] = useState(false);

  const handleCopyChatInvite = () => {
    if (!chatRoom.trim() || !chatKey.trim()) return;
    const url = `${window.location.origin}/chat/${encodeURIComponent(chatRoom.trim())}?key=${encodeURIComponent(chatKey.trim())}`;
    navigator.clipboard?.writeText(url).then(() => {
      setChatCopied(true);
      setTimeout(() => setChatCopied(false), 2500);
    }).catch(() => {});
  };

  const handleCopyProjectInvite = () => {
    if (!projectName.trim() || !projectKey.trim()) return;
    const url = `${window.location.origin}/projects/${encodeURIComponent(projectName.trim())}?key=${encodeURIComponent(projectKey.trim())}`;
    navigator.clipboard?.writeText(url).then(() => {
      setProjCopied(true);
      setTimeout(() => setProjCopied(false), 2500);
    }).catch(() => {});
  };

  // Check if first-time visitor and register global tour listener
  useEffect(() => {
    const handleStartTour = () => {
      setTourStep(0);
    };
    window.addEventListener('start-anonhub-tour', handleStartTour);

    const hasSeenTour = localStorage.getItem('anonhub_home_tour_seen');
    if (!hasSeenTour) {
      const t = setTimeout(() => setTourStep(0), 1000);
      return () => {
        clearTimeout(t);
        window.removeEventListener('start-anonhub-tour', handleStartTour);
      };
    }

    return () => {
      window.removeEventListener('start-anonhub-tour', handleStartTour);
    };
  }, []);

  // Auto-scroll the landing page during the onboarding tour
  useEffect(() => {
    if (tourStep < 0) return;

    const scrollToElement = () => {
      if (tourStep === 0) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (tourStep === 1) {
        const el = document.getElementById('home-chat-card');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (tourStep === 2) {
        const el = document.getElementById('home-project-card');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (tourStep === 3) {
        const el = document.querySelector('.ai-chatbot-bubble');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else {
          window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
        }
      } else if (tourStep === 4) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    };

    const timer = setTimeout(scrollToElement, 100);
    return () => clearTimeout(timer);
  }, [tourStep]);

  const handleJoinChat = async (e) => {
    e.preventDefault();
    setChatError('');
    if (!chatRoom.trim() || !chatKey.trim()) {
      setChatError('Room name and access key are required.');
      return;
    }

    setChatLoading(true);
    try {
      const response = await fetch(getApiUrl('/join-chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: chatRoom.trim(), accessKey: chatKey.trim(), ownerKey: chatOwnerKey.trim() })
      });

      const data = await response.json();
      if (response.ok && data.redirectUrl) {
        sessionStorage.setItem(`accesskey_chat_${chatRoom.trim()}`, chatKey.trim());
        if (data.ownerToken) {
          localStorage.setItem(`owner_token_chat_${chatRoom.trim()}`, data.ownerToken);
          localStorage.setItem(`owner_token_${chatRoom.trim()}`, data.ownerToken);
        }
        navigate(`/chat/${encodeURIComponent(chatRoom.trim())}`);
      } else {
        setChatError(data.error || 'Could not join chat room.');
      }
    } catch (err) {
      console.error(err);
      setChatError('Network error. Please check your connection.');
    } finally {
      setChatLoading(false);
    }
  };

  const handleCreateProject = async (e) => {
    e.preventDefault();
    setProjectError('');
    if (!projectName.trim() || !projectKey.trim()) {
      setProjectError('Project name and access key are required.');
      return;
    }

    setProjectLoading(true);
    try {
      const response = await fetch(getApiUrl('/create-project'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: projectName.trim(), accessKey: projectKey.trim(), ownerKey: projectOwnerKey.trim() })
      });

      const data = await response.json();
      if (response.ok && data.redirectUrl) {
        sessionStorage.setItem(`accesskey_project_${projectName.trim()}`, projectKey.trim());
        setCookie(`accesskey_project_${projectName.trim()}`, projectKey.trim());
        if (data.ownerToken) {
          localStorage.setItem(`owner_token_${projectName.trim()}`, data.ownerToken);
          localStorage.setItem(`owner_token_chat_${projectName.trim()}`, data.ownerToken);
        }
        navigate(`/projects/${encodeURIComponent(projectName.trim())}`);
      } else {
        setProjectError(data.error || 'Could not create project.');
      }
    } catch (err) {
      console.error(err);
      setProjectError('Network error. Please check your connection.');
    } finally {
      setProjectLoading(false);
    }
  };

  return (
    <div className="home-glass-page">
      {/* Subtle ambient background light for glass refraction */}
      <div className="home-ambient" aria-hidden="true">
        <div className="ambient-orb orb-one" />
        <div className="ambient-orb orb-two" />
        <div className="ambient-orb orb-three" />
      </div>

      <div className="home-glass-container">
        <PWAInstallPrompt variant="banner" />

        {/* 1. Minimal Centered Hero */}
        <section className="home-hero">
          <div className="home-eyebrow glass-pill">
            <Shield size={13} />
            <span>Anonymous &middot; Encrypted &middot; Real-time</span>
          </div>

          <h1 className="home-title">
            Private rooms for<br />instant collaboration
          </h1>

          <p className="home-subtitle">
            Create password-protected spaces to chat, write docs, run code, sketch ideas, and call — with zero sign-ups and no tracking.
          </p>

          <div className="home-highlights">
            <span className="home-highlight-item">
              <Lock size={14} />
              No accounts
            </span>
            <span className="home-highlight-dot" aria-hidden="true" />
            <span className="home-highlight-item">
              <Zap size={14} />
              Real-time sync
            </span>
            <span className="home-highlight-dot" aria-hidden="true" />
            <span className="home-highlight-item">
              <EyeOff size={14} />
              Zero tracking
            </span>
          </div>
        </section>

        {/* 2. Glassmorphic Action Gateways */}
        <section className="home-actions-grid" aria-label="Join or create a room">
          {/* Chat Room Glass Card */}
          <div className="glass-card action-glass-card" id="home-chat-card">
            <div className="action-card-head">
              <div className="action-icon-box icon-accent-primary">
                <MessageSquare size={18} strokeWidth={1.75} />
              </div>
              <div>
                <h2>Chat room</h2>
                <p>Join or start an instant anonymous conversation.</p>
              </div>
            </div>

            {chatError && (
              <div className="glass-error" role="alert">
                <AlertCircle size={15} />
                <span>{chatError}</span>
              </div>
            )}

            <form onSubmit={handleJoinChat} className="action-form">
              <div className="input-stack">
                <input
                  type="text"
                  className="glass-input"
                  placeholder="Room name"
                  value={chatRoom}
                  onChange={(e) => setChatRoom(e.target.value)}
                  required
                  autoComplete="off"
                  aria-label="Chat room name"
                />
                <input
                  type="password"
                  className="glass-input"
                  placeholder="Access key"
                  value={chatKey}
                  onChange={(e) => setChatKey(e.target.value)}
                  required
                  autoComplete="off"
                  aria-label="Chat room access key"
                />
                <input
                  type="password"
                  className="glass-input input-optional"
                  placeholder="Owner secret key (optional)"
                  value={chatOwnerKey}
                  onChange={(e) => setChatOwnerKey(e.target.value)}
                  autoComplete="off"
                  aria-label="Chat room owner secret key"
                  title="Set a separate secret key to manage room permissions"
                />
              </div>

              <button type="submit" className="btn-glass-primary" disabled={chatLoading}>
                <span>{chatLoading ? 'Joining...' : 'Join chat room'}</span>
                {!chatLoading && <ArrowRight size={16} />}
              </button>

              {chatRoom.trim() && chatKey.trim() && (
                <button
                  type="button"
                  className={`btn-glass-ghost ${chatCopied ? 'copied' : ''}`}
                  onClick={handleCopyChatInvite}
                  title="Copy invite link with room name and key pre-filled"
                >
                  {chatCopied ? (
                    <>
                      <Check size={14} />
                      <span>Invite link copied</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} />
                      <span>Copy invite link</span>
                    </>
                  )}
                </button>
              )}
            </form>
          </div>

          {/* Project Workspace Glass Card */}
          <div className="glass-card action-glass-card" id="home-project-card">
            <div className="action-card-head">
              <div className="action-icon-box icon-accent-secondary">
                <FolderPlus size={18} strokeWidth={1.75} />
              </div>
              <div>
                <h2>Project room</h2>
                <p>Open a shared workspace with docs, code, and files.</p>
              </div>
            </div>

            {projectError && (
              <div className="glass-error" role="alert">
                <AlertCircle size={15} />
                <span>{projectError}</span>
              </div>
            )}

            <form onSubmit={handleCreateProject} className="action-form">
              <div className="input-stack">
                <input
                  type="text"
                  className="glass-input"
                  placeholder="Project name"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  required
                  autoComplete="off"
                  aria-label="Project name"
                />
                <input
                  type="password"
                  className="glass-input"
                  placeholder="Access key"
                  value={projectKey}
                  onChange={(e) => setProjectKey(e.target.value)}
                  required
                  autoComplete="off"
                  aria-label="Project access key"
                />
                <input
                  type="password"
                  className="glass-input input-optional"
                  placeholder="Owner secret key (optional)"
                  value={projectOwnerKey}
                  onChange={(e) => setProjectOwnerKey(e.target.value)}
                  autoComplete="off"
                  aria-label="Project owner secret key"
                  title="Set a separate secret key to manage room permissions"
                />
              </div>

              <button type="submit" className="btn-glass-secondary" disabled={projectLoading}>
                <span>{projectLoading ? 'Creating...' : 'Create & open'}</span>
                {!projectLoading && <ArrowRight size={16} />}
              </button>

              {projectName.trim() && projectKey.trim() && (
                <button
                  type="button"
                  className={`btn-glass-ghost ${projCopied ? 'copied' : ''}`}
                  onClick={handleCopyProjectInvite}
                  title="Copy invite link with project name and key pre-filled"
                >
                  {projCopied ? (
                    <>
                      <Check size={14} />
                      <span>Invite link copied</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} />
                      <span>Copy invite link</span>
                    </>
                  )}
                </button>
              )}
            </form>
          </div>
        </section>

        {/* 3. Interactive Glass Workspace Preview */}
        <section className="home-section" aria-label="Workspace preview">
          <div className="home-section-head">
            <span className="section-label">Inside a room</span>
            <h2>Everything synced in one private window</h2>
          </div>

          <div className="glass-card preview-shell">
            <div className="preview-topbar">
              <div className="preview-room-meta">
                <span className="preview-lock-dot" />
                <span className="preview-room-name">design-sprint</span>
                <span className="preview-room-count">3 online</span>
              </div>

              <div className="preview-tabs" role="tablist" aria-label="Workspace preview modes">
                {WORKSPACE_TABS.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={previewTab === id}
                    className={`preview-tab ${previewTab === id ? 'active' : ''}`}
                    onClick={() => setPreviewTab(id)}
                  >
                    <Icon size={14} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="preview-body">
              {previewTab === 'chat' && (
                <div className="preview-chat">
                  <div className="preview-msg">
                    <span className="preview-sender">Silent Fox</span>
                    <p>Uploaded the API contract into Shared Files. Ready to review?</p>
                    <span className="preview-time">10:24</span>
                  </div>
                  <div className="preview-msg preview-msg-own">
                    <span className="preview-sender">You</span>
                    <p>Looks clean — pushing the refactored socket handler to the Code tab now.</p>
                    <span className="preview-time">10:25</span>
                  </div>
                  <div className="preview-msg">
                    <span className="preview-sender">Lunar Owl</span>
                    <p>Joining the call in 2 min to walk through the whiteboard flow.</p>
                    <span className="preview-time">10:26</span>
                  </div>
                </div>
              )}

              {previewTab === 'docs' && (
                <div className="preview-doc">
                  <div className="preview-doc-meta">
                    <FileText size={14} />
                    <span>sprint-notes.md</span>
                    <span className="preview-doc-badge">Auto-saved</span>
                  </div>
                  <h3>Release checklist</h3>
                  <ul className="preview-doc-list">
                    <li>Verify per-room access key validation across sockets</li>
                    <li>Finalize responsive layout for mobile whiteboard tools</li>
                    <li>Attach latest architecture diagram before handoff</li>
                  </ul>
                  <div className="preview-attachment-row">
                    <Paperclip size={13} />
                    <span>architecture-v2.pdf &middot; 1.2 MB</span>
                  </div>
                </div>
              )}

              {previewTab === 'code' && (
                <div className="preview-code">
                  <div className="preview-code-head">
                    <span>roomHandler.js</span>
                    <span className="preview-lang-tag">JavaScript</span>
                  </div>
                  <pre className="preview-code-pre">
                    <code>{`export function createRoomToken(room, ownerKey) {
  const session = generateAnonymousId();
  return {
    room,
    identity: session,
    protected: Boolean(ownerKey)
  };
}`}</code>
                  </pre>
                </div>
              )}

              {previewTab === 'board' && (
                <div className="preview-board">
                  <div className="board-node node-a">
                    <Sparkles size={13} />
                    <span>Create room</span>
                  </div>
                  <div className="board-connector" />
                  <div className="board-node node-b">
                    <KeyRound size={13} />
                    <span>Verify key</span>
                  </div>
                  <div className="board-connector" />
                  <div className="board-node node-c">
                    <Users size={13} />
                    <span>Live sync</span>
                  </div>
                </div>
              )}

              {previewTab === 'call' && (
                <div className="preview-call">
                  <div className="call-tile">
                    <div className="call-avatar">SF</div>
                    <span>Silent Fox</span>
                  </div>
                  <div className="call-tile call-tile-active">
                    <div className="call-avatar">LO</div>
                    <span>Lunar Owl</span>
                  </div>
                  <div className="call-tile">
                    <div className="call-avatar">CC</div>
                    <span>Calm Crow</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 4. Explore Tools Grid */}
        <section className="home-section" aria-label="Available tools">
          <div className="home-section-head">
            <span className="section-label">Workspace suite</span>
            <h2>Pick the tool you need</h2>
          </div>

          <div className="home-tools-grid">
            {SUITE_TOOLS.map(({ to, title, desc, icon: Icon }) => (
              <Link key={to} to={to} className="glass-card tool-glass-card">
                <div className="tool-card-top">
                  <div className="feature-icon-wrap">
                    <Icon size={16} strokeWidth={1.75} />
                  </div>
                  <ArrowRight size={15} className="tool-arrow" />
                </div>
                <h3>{title}</h3>
                <p>{desc}</p>
              </Link>
            ))}
          </div>
        </section>

        {/* 5. How It Works */}
        <section className="home-section" aria-label="How it works">
          <div className="home-steps-grid">
            {STEPS.map(({ num, icon: Icon, title, desc }) => (
              <div key={num} className="glass-card step-glass-card">
                <div className="step-head">
                  <span className="step-num">{num}</span>
                  <Icon size={16} strokeWidth={1.75} />
                </div>
                <h3>{title}</h3>
                <p>{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 6. Quiet Bottom Glass Status Pill */}
        <div className="home-status-pill glass-pill">
          <Lock size={12} />
          <span>No sign-ups</span>
          <span className="status-sep">&middot;</span>
          <span>No tracking</span>
          <span className="status-sep">&middot;</span>
          <span>Just collaboration</span>
        </div>

        {/* Interactive Tour Tooltip Card */}
        {tourStep >= 0 && (
          <div className={`tour-tooltip-card home-step-${tourStep}`}>
            <div className="tour-tooltip-arrow" />
            <div className="tour-tooltip-header">
              <h4>Tour Guide</h4>
              <span className="tour-tooltip-badge">Step {tourStep + 1} of 5</span>
            </div>
            <div className="tour-tooltip-body">
              {tourStep === 0 && (
                <p>Welcome to <strong>AnonHub</strong>! This platform provides secure, password-protected real-time collaboration with complete privacy. No signup required.</p>
              )}
              {tourStep === 1 && (
                <p>Use the <strong>Chat Room</strong> card to create messaging-only rooms. Simply enter a name, set an access key, and invite your team to talk anonymously.</p>
              )}
              {tourStep === 2 && (
                <p>Use the <strong>Project Room</strong> card to spawn an advanced workspace containing whiteboard sketch pads, document writers, code runners, and attachment uploads.</p>
              )}
              {tourStep === 3 && (
                <p>Need some quick help? Click the floating <strong>AI Copilot</strong> chatbot button in the bottom right corner to get coding suggestions, layouts assistance, or copy drafts.</p>
              )}
              {tourStep === 4 && (
                <p>That's it for the landing page! You can toggle between <strong>Light</strong> and <strong>Dark</strong> modes at the top right, or click the links to read more. Have fun collaborating!</p>
              )}
            </div>
            <div className="tour-tooltip-footer">
              <button
                className="tour-skip-btn"
                onClick={() => {
                  setTourStep(-1);
                  localStorage.setItem('anonhub_home_tour_seen', 'true');
                }}
              >
                Skip
              </button>
              <button
                className="tour-next-btn"
                onClick={() => {
                  if (tourStep < 4) {
                    setTourStep(prev => prev + 1);
                  } else {
                    setTourStep(-1);
                    localStorage.setItem('anonhub_home_tour_seen', 'true');
                  }
                }}
              >
                {tourStep === 4 ? 'Finish' : 'Next'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
