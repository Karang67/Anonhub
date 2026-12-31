/**
 * @file Home.jsx
 * @description Landing Page gateway of the Trinetra collaboration platform.
 * Minimalistic glassmorphic UI built with Tailwind CSS v4.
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
  { to: '/chat', title: 'Chat Room', desc: 'Anonymous messaging with reactions, replies, and edits.', icon: MessageSquare },
  { to: '/projects', title: 'Project Room', desc: 'Unified hub for docs, code, whiteboard, and files.', icon: FolderPlus },
  { to: '/document', title: 'Document Board', desc: 'Rich-text notes and shared drafts with version history.', icon: FileText },
  { to: '/code', title: 'Coding Board', desc: 'Multi-language editor with real-time sync and runner.', icon: Code2 },
  { to: '/office', title: 'Office Board', desc: 'Spreadsheets, word docs, notes, and Kanban tasks.', icon: Monitor },
  { to: '/call', title: 'Video Call', desc: 'Encrypted peer-to-peer audio, video, and screen share.', icon: Video }
];

const STEPS = [
  { num: '01', icon: MessageSquare, title: 'Pick a room name', desc: 'Choose any name for a chat room, project workspace, or call.' },
  { num: '02', icon: KeyRound, title: 'Set an access key', desc: 'Protect entry with a shared key. Optionally add an owner key.' },
  { num: '03', icon: Share2, title: 'Share & collaborate', desc: 'Send the invite link. Everyone joins instantly with zero sign-up.' }
];

const glassCard =
  'rounded-2xl border border-border/70 bg-surface/60 shadow-lg backdrop-blur-xl transition-all duration-200 hover:border-border hover:bg-surface/75 hover:shadow-xl';

const glassInput =
  'w-full rounded-xl border border-border bg-surface/65 px-3.5 py-3 text-base text-foreground outline-none transition placeholder:text-muted/80 focus:border-primary focus:bg-surface focus:ring-2 focus:ring-primary/15 sm:text-sm';

export default function Home() {
  const navigate = useNavigate();

  const [chatRoom, setChatRoom] = useState('');
  const [chatKey, setChatKey] = useState('');
  const [chatOwnerKey, setChatOwnerKey] = useState('');
  const [chatError, setChatError] = useState('');
  const [chatLoading, setChatLoading] = useState(false);

  const [projectName, setProjectName] = useState('');
  const [projectKey, setProjectKey] = useState('');
  const [projectOwnerKey, setProjectOwnerKey] = useState('');
  const [projectError, setProjectError] = useState('');
  const [projectLoading, setProjectLoading] = useState(false);

  const [previewTab, setPreviewTab] = useState('chat');
  const [tourStep, setTourStep] = useState(-1);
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

  useEffect(() => {
    const handleStartTour = () => setTourStep(0);
    window.addEventListener('start-anonhub-tour', handleStartTour);
    window.addEventListener('start-trinetra-tour', handleStartTour);

    const hasSeenTour = localStorage.getItem('anonhub_home_tour_seen') || localStorage.getItem('trinetra_home_tour_seen');
    if (!hasSeenTour) {
      const t = setTimeout(() => setTourStep(0), 1000);
      return () => {
        clearTimeout(t);
        window.removeEventListener('start-anonhub-tour', handleStartTour);
        window.removeEventListener('start-trinetra-tour', handleStartTour);
      };
    }

    return () => {
      window.removeEventListener('start-anonhub-tour', handleStartTour);
      window.removeEventListener('start-trinetra-tour', handleStartTour);
    };
  }, []);

  useEffect(() => {
    if (tourStep < 0) return;
    const timer = setTimeout(() => {
      if (tourStep === 0 || tourStep === 4) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (tourStep === 1) {
        document.getElementById('home-chat-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (tourStep === 2) {
        document.getElementById('home-project-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (tourStep === 3) {
        const el = document.querySelector('.ai-chatbot-bubble');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 100);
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

  const closeTour = () => {
    setTourStep(-1);
    localStorage.setItem('anonhub_home_tour_seen', 'true');
    localStorage.setItem('trinetra_home_tour_seen', 'true');
  };

  return (
    <div className="relative isolate min-h-[calc(100dvh-var(--header-height,70px)-64px)] w-full overflow-x-hidden">
      {/* Subtle ambient background light for glass refraction */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-36 -left-32 h-[520px] w-[520px] rounded-full bg-primary opacity-20 blur-[110px]" />
        <div className="absolute -right-32 -bottom-40 h-[480px] w-[480px] rounded-full bg-secondary opacity-20 blur-[110px]" />
        <div className="absolute top-[46%] left-1/2 h-[380px] w-[380px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary opacity-10 blur-[110px]" />
      </div>

      <div className="mx-auto flex w-full max-w-[1020px] flex-col items-center gap-12 px-4 pt-10 pb-20 sm:gap-16 sm:px-6 sm:pt-14">
        <PWAInstallPrompt variant="banner" />

        {/* 1. Minimal Centered Hero */}
        <section className="flex max-w-[660px] flex-col items-center gap-5 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-border bg-surface/60 px-3.5 py-1.5 text-xs font-medium text-foreground shadow-sm backdrop-blur-md">
            <Shield size={13} className="shrink-0 text-primary" />
            <span>Anonymous &middot; Encrypted &middot; Real-time</span>
          </div>

          <h1 className="m-0 text-4xl leading-[1.08] font-semibold tracking-[-0.035em] text-foreground sm:text-5xl md:text-[3.6rem]">
            Private rooms for<br />instant collaboration
          </h1>

          <p className="m-0 max-w-[520px] text-base leading-relaxed text-muted sm:text-[1.05rem]">
            Create password-protected spaces to chat, write docs, run code, sketch ideas, and call — with zero sign-ups and no tracking.
          </p>

          <div className="mt-1 flex flex-wrap items-center justify-center gap-3 text-xs font-medium text-muted sm:text-sm">
            <span className="inline-flex items-center gap-1.5"><Lock size={14} className="opacity-70" /> No accounts</span>
            <span className="h-1 w-1 rounded-full bg-muted/50" aria-hidden="true" />
            <span className="inline-flex items-center gap-1.5"><Zap size={14} className="opacity-70" /> Real-time sync</span>
            <span className="h-1 w-1 rounded-full bg-muted/50" aria-hidden="true" />
            <span className="inline-flex items-center gap-1.5"><EyeOff size={14} className="opacity-70" /> Zero tracking</span>
          </div>
        </section>

        {/* 2. Glassmorphic Action Gateways */}
        <section className="grid w-full grid-cols-1 gap-5 md:grid-cols-2" aria-label="Join or create a room">
          {/* Chat Room Card */}
          <div id="home-chat-card" className={`${glassCard} flex flex-col gap-5 p-6 sm:p-7 hover:-translate-y-0.5`}>
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface/70 text-primary">
                <MessageSquare size={18} strokeWidth={1.75} />
              </div>
              <div>
                <h2 className="m-0 mb-1 text-lg font-semibold tracking-tight text-foreground">Chat room</h2>
                <p className="m-0 text-sm leading-snug text-muted">Join or start an instant anonymous conversation.</p>
              </div>
            </div>

            {chatError && (
              <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2.5 text-sm font-medium text-rose-600 dark:text-rose-400">
                <AlertCircle size={15} className="shrink-0" />
                <span>{chatError}</span>
              </div>
            )}

            <form onSubmit={handleJoinChat} className="flex flex-1 flex-col gap-3">
              <div className="flex flex-col gap-2.5">
                <input type="text" className={glassInput} placeholder="Room name" value={chatRoom} onChange={(e) => setChatRoom(e.target.value)} required autoComplete="off" aria-label="Chat room name" />
                <input type="password" className={glassInput} placeholder="Access key" value={chatKey} onChange={(e) => setChatKey(e.target.value)} required autoComplete="off" aria-label="Chat room access key" />
                <input type="password" className={glassInput} placeholder="Owner secret key (optional)" value={chatOwnerKey} onChange={(e) => setChatOwnerKey(e.target.value)} autoComplete="off" aria-label="Chat room owner secret key" />
              </div>

              <button type="submit" disabled={chatLoading} className="mt-1 inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-none bg-primary px-4 py-3 text-sm font-semibold text-white transition hover:-translate-y-px hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60">
                <span>{chatLoading ? 'Joining...' : 'Join chat room'}</span>
                {!chatLoading && <ArrowRight size={16} />}
              </button>

              {chatRoom.trim() && chatKey.trim() && (
                <button
                  type="button"
                  onClick={handleCopyChatInvite}
                  className={`inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                    chatCopied
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'border-border bg-transparent text-muted hover:bg-surface/60 hover:text-foreground'
                  }`}
                >
                  {chatCopied ? <><Check size={14} /><span>Invite link copied</span></> : <><Copy size={14} /><span>Copy invite link</span></>}
                </button>
              )}
            </form>
          </div>

          {/* Project Room Card */}
          <div id="home-project-card" className={`${glassCard} flex flex-col gap-5 p-6 sm:p-7 hover:-translate-y-0.5`}>
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface/70 text-secondary">
                <FolderPlus size={18} strokeWidth={1.75} />
              </div>
              <div>
                <h2 className="m-0 mb-1 text-lg font-semibold tracking-tight text-foreground">Project room</h2>
                <p className="m-0 text-sm leading-snug text-muted">Open a shared workspace with docs, code, and files.</p>
              </div>
            </div>

            {projectError && (
              <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2.5 text-sm font-medium text-rose-600 dark:text-rose-400">
                <AlertCircle size={15} className="shrink-0" />
                <span>{projectError}</span>
              </div>
            )}

            <form onSubmit={handleCreateProject} className="flex flex-1 flex-col gap-3">
              <div className="flex flex-col gap-2.5">
                <input type="text" className={glassInput} placeholder="Project name" value={projectName} onChange={(e) => setProjectName(e.target.value)} required autoComplete="off" aria-label="Project name" />
                <input type="password" className={glassInput} placeholder="Access key" value={projectKey} onChange={(e) => setProjectKey(e.target.value)} required autoComplete="off" aria-label="Project access key" />
                <input type="password" className={glassInput} placeholder="Owner secret key (optional)" value={projectOwnerKey} onChange={(e) => setProjectOwnerKey(e.target.value)} autoComplete="off" aria-label="Project owner secret key" />
              </div>

              <button type="submit" disabled={projectLoading} className="mt-1 inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-none bg-foreground px-4 py-3 text-sm font-semibold text-canvas transition hover:-translate-y-px hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60">
                <span>{projectLoading ? 'Creating...' : 'Create & open'}</span>
                {!projectLoading && <ArrowRight size={16} />}
              </button>

              {projectName.trim() && projectKey.trim() && (
                <button
                  type="button"
                  onClick={handleCopyProjectInvite}
                  className={`inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                    projCopied
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'border-border bg-transparent text-muted hover:bg-surface/60 hover:text-foreground'
                  }`}
                >
                  {projCopied ? <><Check size={14} /><span>Invite link copied</span></> : <><Copy size={14} /><span>Copy invite link</span></>}
                </button>
              )}
            </form>
          </div>
        </section>

        {/* 3. Interactive Workspace Preview */}
        <section className="flex w-full flex-col gap-6" aria-label="Workspace preview">
          <div className="flex flex-col items-center gap-2 text-center">
            <span className="text-xs font-semibold tracking-wide text-primary">Inside a room</span>
            <h2 className="m-0 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Everything synced in one private window
            </h2>
          </div>

          <div className={`${glassCard} w-full overflow-hidden`}>
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border px-4 py-3.5 sm:px-5">
              <div className="inline-flex items-center gap-2.5 text-sm">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span className="font-mono text-xs font-medium text-foreground">design-sprint</span>
                <span className="rounded-full border border-border bg-surface/65 px-2 py-0.5 text-[11px] text-muted">3 online</span>
              </div>

              <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-surface/60 p-1" role="tablist">
                {WORKSPACE_TABS.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={previewTab === id}
                    onClick={() => setPreviewTab(id)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border-none px-3 py-1.5 text-xs font-medium transition ${
                      previewTab === id ? 'bg-surface text-foreground shadow-sm' : 'bg-transparent text-muted hover:text-foreground'
                    }`}
                  >
                    <Icon size={14} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex min-h-[220px] items-center justify-center p-5 sm:p-6">
              {previewTab === 'chat' && (
                <div className="flex w-full max-w-[680px] flex-col gap-3">
                  <div className="flex max-w-[82%] flex-col gap-1 self-start rounded-2xl border border-border bg-surface/70 px-3.5 py-2.5">
                    <span className="text-[11px] font-semibold text-primary">Silent Fox</span>
                    <p className="m-0 text-sm text-foreground">Uploaded the API contract into Shared Files. Ready to review?</p>
                    <span className="self-end font-mono text-[10px] text-muted">10:24</span>
                  </div>
                  <div className="flex max-w-[82%] flex-col gap-1 self-end rounded-2xl border border-primary/25 bg-primary/10 px-3.5 py-2.5">
                    <span className="text-[11px] font-semibold text-primary">You</span>
                    <p className="m-0 text-sm text-foreground">Looks clean — pushing the refactored socket handler to Code now.</p>
                    <span className="self-end font-mono text-[10px] text-muted">10:25</span>
                  </div>
                </div>
              )}

              {previewTab === 'docs' && (
                <div className="flex w-full max-w-[640px] flex-col gap-3 rounded-2xl border border-border bg-surface/70 p-5">
                  <div className="flex items-center gap-2 font-mono text-xs text-muted">
                    <FileText size={14} />
                    <span>sprint-notes.md</span>
                    <span className="ml-auto rounded-full bg-emerald-500/15 px-2 py-0.5 font-sans text-[11px] text-emerald-600 dark:text-emerald-400">Auto-saved</span>
                  </div>
                  <h3 className="m-0 text-base font-semibold text-foreground">Release checklist</h3>
                  <ul className="m-0 space-y-1.5 pl-5 text-sm text-muted">
                    <li>Verify per-room access key validation across sockets</li>
                    <li>Finalize responsive layout for mobile whiteboard tools</li>
                    <li>Attach latest architecture diagram before handoff</li>
                  </ul>
                  <div className="inline-flex w-fit items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-foreground">
                    <Paperclip size={13} />
                    <span>architecture-v2.pdf &middot; 1.2 MB</span>
                  </div>
                </div>
              )}

              {previewTab === 'code' && (
                <div className="w-full max-w-[660px] overflow-hidden rounded-2xl border border-border bg-surface/70">
                  <div className="flex items-center justify-between border-b border-border px-4 py-2.5 font-mono text-xs text-muted">
                    <span>roomHandler.js</span>
                    <span className="font-sans text-[11px] text-secondary">JavaScript</span>
                  </div>
                  <pre className="m-0 overflow-x-auto p-4 font-mono text-xs leading-relaxed text-foreground">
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
                <div className="flex w-full max-w-[640px] flex-wrap items-center justify-center gap-3 py-6">
                  <div className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface/75 px-4 py-3 text-sm font-medium text-foreground">
                    <Sparkles size={14} className="text-primary" /> Create room
                  </div>
                  <span className="h-px w-6 bg-border" />
                  <div className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface/75 px-4 py-3 text-sm font-medium text-foreground">
                    <KeyRound size={14} className="text-secondary" /> Verify key
                  </div>
                  <span className="h-px w-6 bg-border" />
                  <div className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface/75 px-4 py-3 text-sm font-medium text-foreground">
                    <Users size={14} className="text-primary" /> Live sync
                  </div>
                </div>
              )}

              {previewTab === 'call' && (
                <div className="grid w-full max-w-[680px] grid-cols-1 gap-3.5 sm:grid-cols-3">
                  {[
                    { initials: 'SF', name: 'Silent Fox', active: false },
                    { initials: 'LO', name: 'Lunar Owl', active: true },
                    { initials: 'CC', name: 'Calm Crow', active: false }
                  ].map((p) => (
                    <div
                      key={p.name}
                      className={`flex items-center gap-3 rounded-2xl border bg-surface/70 p-4 sm:aspect-[4/3] sm:flex-col sm:justify-center ${
                        p.active ? 'border-primary ring-2 ring-primary/20' : 'border-border'
                      }`}
                    >
                      <div className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-xs font-semibold text-foreground">
                        {p.initials}
                      </div>
                      <span className="text-sm text-muted">{p.name}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 4. Explore Tools Grid */}
        <section className="flex w-full flex-col gap-6" aria-label="Available tools">
          <div className="flex flex-col items-center gap-2 text-center">
            <span className="text-xs font-semibold tracking-wide text-primary">Workspace suite</span>
            <h2 className="m-0 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Pick the tool you need
            </h2>
          </div>

          <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {SUITE_TOOLS.map(({ to, title, desc, icon: Icon }) => (
              <Link key={to} to={to} className={`${glassCard} group flex flex-col gap-2.5 p-5 no-underline hover:-translate-y-0.5`}>
                <div className="flex items-center justify-between">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-surface/75 text-foreground">
                    <Icon size={16} strokeWidth={1.75} />
                  </div>
                  <ArrowRight size={15} className="text-muted transition-transform group-hover:translate-x-1 group-hover:text-primary" />
                </div>
                <h3 className="m-0 text-base font-semibold tracking-tight text-foreground">{title}</h3>
                <p className="m-0 text-sm leading-relaxed text-muted">{desc}</p>
              </Link>
            ))}
          </div>
        </section>

        {/* 5. How It Works */}
        <section className="grid w-full grid-cols-1 gap-4 md:grid-cols-3" aria-label="How it works">
          {STEPS.map(({ num, icon: Icon, title, desc }) => (
            <div key={num} className={`${glassCard} flex flex-col gap-2.5 p-5`}>
              <div className="flex items-center justify-between text-muted">
                <span className="font-mono text-xs font-semibold text-primary">{num}</span>
                <Icon size={16} strokeWidth={1.75} />
              </div>
              <h3 className="m-0 text-base font-semibold tracking-tight text-foreground">{title}</h3>
              <p className="m-0 text-sm leading-relaxed text-muted">{desc}</p>
            </div>
          ))}
        </section>

        {/* 6. Status Pill */}
        <div className="inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-border bg-surface/60 px-4 py-2 text-xs font-medium text-muted backdrop-blur-md">
          <Lock size={12} />
          <span>No sign-ups</span>
          <span className="opacity-50">&middot;</span>
          <span>No tracking</span>
          <span className="opacity-50">&middot;</span>
          <span>Just collaboration</span>
        </div>

        {/* Onboarding Tour Tooltip */}
        {tourStep >= 0 && (
          <div className="fixed right-4 bottom-[calc(80px+env(safe-area-inset-bottom,0px))] left-4 z-[1300] mx-auto max-w-sm rounded-2xl border border-border bg-surface p-5 shadow-2xl sm:right-6 sm:left-auto">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="m-0 text-sm font-bold text-foreground">Tour Guide</h4>
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                Step {tourStep + 1} of 5
              </span>
            </div>
            <div className="mb-4 text-sm leading-relaxed text-muted">
              {tourStep === 0 && <p className="m-0">Welcome to <strong className="text-foreground">Trinetra</strong>! Secure, password-protected real-time collaboration with complete privacy.</p>}
              {tourStep === 1 && <p className="m-0">Use the <strong className="text-foreground">Chat Room</strong> card to create instant anonymous messaging rooms.</p>}
              {tourStep === 2 && <p className="m-0">Use the <strong className="text-foreground">Project Room</strong> card for whiteboards, docs, code, and shared files.</p>}
              {tourStep === 3 && <p className="m-0">Click the floating <strong className="text-foreground">AI Copilot</strong> button in the corner for coding or drafting help.</p>}
              {tourStep === 4 && <p className="m-0">Toggle between <strong className="text-foreground">Light</strong>, <strong className="text-foreground">Dark</strong>, and accent themes anytime in the navbar.</p>}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={closeTour} className="cursor-pointer rounded-lg border border-border bg-transparent px-3 py-1.5 text-xs font-semibold text-muted hover:text-foreground">
                Skip
              </button>
              <button
                type="button"
                onClick={() => (tourStep < 4 ? setTourStep((prev) => prev + 1) : closeTour())}
                className="cursor-pointer rounded-lg border-none bg-primary px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90"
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
