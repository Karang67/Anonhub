/**
 * @file Navbar.jsx
 * @description Global navigation bar styled with Tailwind CSS v4.
 * Supports RBAC-filtered dropdowns, theme switching, scroll auto-hide, and responsive mobile drawer.
 */

import React, { useState, useEffect, useRef } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import {
  Menu, X, ChevronDown, MessageSquare, FolderKanban, FileText, Code2,
  Monitor, Video, Info, HelpCircle, Home, Book, Palette, Globe, Download
} from 'lucide-react';
import PWAInstallPrompt from './PWAInstallPrompt';
import OmniRoomSearchModal from './OmniRoomSearchModal';
import { useFeatureAccess } from '../context/FeatureAccessContext';

const NAV_ITEMS = [
  { label: 'Home', to: '/', icon: <Home size={14} />, exact: true },
  {
    label: 'Collaborate',
    icon: <MessageSquare size={14} />,
    children: [
      { label: 'Global Chat', to: '/global-chat', icon: <Globe size={14} />, desc: 'Public chat with everyone online', feature: 'chat.global' },
      { label: 'Chat Room', to: '/chat', icon: <MessageSquare size={14} />, desc: 'Anonymous private group chat', feature: 'chat' },
      { label: 'Project Room', to: '/projects', icon: <FolderKanban size={14} />, desc: 'Real-time project board', feature: 'project' },
      { label: 'Document Board', to: '/document', icon: <FileText size={14} />, desc: 'Collaborative documents', feature: 'project.document_board' },
      { label: 'Coding Board', to: '/code', icon: <Code2 size={14} />, desc: 'Live code editor', feature: 'project.code_editor' },
    ],
  },
  {
    label: 'Workspace',
    icon: <Monitor size={14} />,
    children: [
      { label: 'Whiteboard', to: '/whiteboard', icon: <Palette size={14} />, desc: 'Real-time multiplayer canvas', feature: 'whiteboard' },
      { label: 'Office Board', to: '/office', icon: <Monitor size={14} />, desc: 'Office suite & tools', feature: 'officeboard' },
      { label: 'Video Call', to: '/call', icon: <Video size={14} />, desc: 'Peer-to-peer video calls', feature: 'call' },
    ],
  },
  {
    label: 'Info',
    icon: <Info size={14} />,
    children: [
      { label: 'About', to: '/about', icon: <Info size={14} />, desc: 'About Trinetra' },
      { label: 'Help', to: '/help', icon: <HelpCircle size={14} />, desc: 'FAQ & documentation' },
      { label: 'Guide', to: '/guide', icon: <Book size={14} />, desc: 'Complete user guide' },
      { label: 'Download App', to: '/download', icon: <Download size={14} />, desc: 'Get the Android APK', feature: 'download' },
    ],
  },
];

function DropdownMenu({ item, closeAll }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const location = useLocation();
  const { isFeatureVisible, can } = useFeatureAccess();

  useEffect(() => {
    function handler(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', handler);
    return () => document.removeEventListener('pointerdown', handler);
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  const visibleChildren = (item.children || []).filter((c) => {
    if (c.feature) return isFeatureVisible(c.feature) && can(c.feature, 'VIEW');
    return true;
  });

  if (visibleChildren.length === 0) return null;

  const isChildActive = visibleChildren.some((c) => location.pathname === c.to);

  return (
    <div className="relative w-full md:w-auto" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        className={`inline-flex w-full cursor-pointer items-center gap-1.5 rounded-xl border-none px-3 py-2 text-left text-sm font-semibold whitespace-nowrap transition md:w-auto md:py-1.5 md:text-[0.82rem] ${
          isChildActive
            ? 'bg-primary/35 text-white ring-1 ring-primary/50'
            : 'bg-transparent text-slate-200/85 hover:bg-white/10 hover:text-white'
        }`}
      >
        <span className="inline-flex opacity-80">{item.icon}</span>
        <span>{item.label}</span>
        <ChevronDown
          size={13}
          className={`ml-auto opacity-65 transition-transform duration-200 md:ml-0 ${open ? 'rotate-180 opacity-100' : ''}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="mt-1 flex flex-col gap-0.5 rounded-xl border border-white/10 bg-white/5 p-1.5 md:absolute md:top-[calc(100%+10px)] md:left-1/2 md:z-[2000] md:mt-0 md:min-w-[236px] md:-translate-x-1/2 md:rounded-2xl md:bg-slate-900/95 md:shadow-2xl md:backdrop-blur-2xl"
        >
          {visibleChildren.map((child) => (
            <NavLink
              key={child.to}
              to={child.to}
              role="menuitem"
              onClick={() => { setOpen(false); closeAll(); }}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 no-underline transition ${
                  isActive
                    ? 'bg-primary/25 text-white ring-1 ring-primary/40'
                    : 'text-slate-200/85 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-primary">
                {child.icon}
              </span>
              <span className="flex flex-col">
                <span className="text-sm leading-tight font-semibold">{child.label}</span>
                {child.desc && <span className="text-[11px] leading-snug text-slate-400">{child.desc}</span>}
              </span>
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Navbar() {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('trinetra-theme') || localStorage.getItem('anonhub-theme') || 'modern'; }
    catch { return 'modern'; }
  });

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [navVisible, setNavVisible] = useState(true);
  const lastScrollYRef = useRef(0);
  const location = useLocation();

  useEffect(() => {
    const handleOpen = () => setIsSearchOpen(true);
    window.addEventListener('openOmniSearch', handleOpen);
    return () => window.removeEventListener('openOmniSearch', handleOpen);
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      const currentScrollY = window.scrollY || document.documentElement.scrollTop || 0;
      const diff = currentScrollY - lastScrollYRef.current;
      if (currentScrollY > 50 && diff > 8) setNavVisible(false);
      else if (diff < -8 || currentScrollY <= 20) setNavVisible(true);
      lastScrollYRef.current = currentScrollY;
    };
    const handleMouseMove = (e) => {
      if (e.clientY <= 45) setNavVisible(true);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('mousemove', handleMouseMove);
    };
  }, []);

  useEffect(() => {
    setNavVisible(true);
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('trinetra-theme', theme); } catch {}
    window.dispatchEvent(new CustomEvent('themeChanged', { detail: { theme } }));
  }, [theme]);

  const closeAll = () => setMobileMenuOpen(false);

  const triggerTour = () => {
    closeAll();
    window.dispatchEvent(new CustomEvent('start-trinetra-tour'));
    window.dispatchEvent(new CustomEvent('start-anonhub-tour'));
  };

  return (
    <>
      {!navVisible && (
        <button
          type="button"
          onClick={() => setNavVisible(true)}
          title="Show Navigation Bar"
          aria-label="Show Navigation Bar"
          className="fixed top-[max(8px,env(safe-area-inset-top,8px))] left-1/2 z-[1050] inline-flex -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-slate-900/85 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur-xl"
        >
          <ChevronDown size={14} />
          <span>Show Nav</span>
        </button>
      )}

      <header
        className={`header sticky top-[max(10px,env(safe-area-inset-top,10px))] z-[1000] mx-3 my-2.5 flex h-[56px] items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-900/80 px-3.5 text-white shadow-xl backdrop-blur-xl transition-transform duration-300 md:mx-5 md:my-3.5 md:h-[64px] md:px-5 ${
          navVisible ? 'translate-y-0' : '-translate-y-[140%] pointer-events-none'
        }`}
      >
        {/* Brand */}
        <Link to="/" className="flex shrink-0 items-center gap-2 no-underline">
          <h1 className="m-0 bg-gradient-to-br from-white to-slate-400 bg-clip-text text-xl font-extrabold tracking-tight text-transparent md:text-2xl">
            Trinetra
          </h1>
          <span className="hidden rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase sm:inline-block">
            2.O
          </span>
        </Link>

        {/* Desktop & Mobile Nav */}
        <nav
          aria-label="Main navigation"
          className={`${
            mobileMenuOpen ? 'flex' : 'hidden'
          } absolute top-[calc(100%+8px)] right-0 left-0 z-[999] max-h-[82dvh] flex-col items-stretch gap-1 overflow-y-auto rounded-2xl border border-white/10 bg-slate-900/95 p-3 pb-[max(12px,env(safe-area-inset-bottom,12px))] shadow-2xl backdrop-blur-2xl md:static md:flex md:max-h-none md:flex-1 md:flex-row md:items-center md:justify-center md:gap-1 md:overflow-visible md:border-none md:bg-transparent md:p-0 md:shadow-none md:backdrop-blur-none`}
        >
          {NAV_ITEMS.map((item) =>
            item.children ? (
              <DropdownMenu key={item.label} item={item} closeAll={closeAll} />
            ) : (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.exact}
                onClick={closeAll}
                className={({ isActive }) =>
                  `inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold whitespace-nowrap no-underline transition md:py-1.5 md:text-[0.82rem] ${
                    isActive
                      ? 'bg-primary/35 text-white ring-1 ring-primary/50'
                      : 'text-slate-200/85 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                <span className="inline-flex opacity-80">{item.icon}</span>
                <span>{item.label}</span>
              </NavLink>
            )
          )}

          {/* Mobile Drawer Footer */}
          <div className="mt-2 flex flex-col gap-2 border-t border-white/10 pt-3 md:hidden">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-300">Theme</span>
              <select
                value={theme}
                onChange={(e) => { setTheme(e.target.value); closeAll(); }}
                className="rounded-xl border border-white/15 bg-slate-800 px-3 py-2 text-base font-medium text-white outline-none"
              >
                <option value="modern">Light</option>
                <option value="dark">Dark</option>
                <option value="dracula">Dracula</option>
                <option value="cyberpunk">Cyberpunk</option>
                <option value="ocean">Ocean</option>
                <option value="midnight">Midnight</option>
              </select>
            </div>
            <button
              type="button"
              onClick={triggerTour}
              className="w-full cursor-pointer rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-sm font-semibold text-white transition hover:bg-white/20"
            >
              Start Interactive Tour
            </button>
          </div>
        </nav>

        {/* Right Actions */}
        <div className="flex shrink-0 items-center gap-2">
          <PWAInstallPrompt variant="navbar" />

          <button
            type="button"
            onClick={triggerTour}
            title="Start Page Tour"
            className="hidden cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-white/90 transition hover:bg-white/20 md:inline-flex"
          >
            <span>Quick Tour</span>
          </button>

          <select
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
            title="Choose Accent Theme"
            className="hidden cursor-pointer rounded-xl border border-white/15 bg-slate-800/90 px-2.5 py-1.5 text-xs font-semibold text-white outline-none md:inline-block"
          >
            <option value="modern">Light</option>
            <option value="dark">Dark</option>
            <option value="dracula">Dracula</option>
            <option value="cyberpunk">Cyberpunk</option>
            <option value="ocean">Ocean</option>
            <option value="midnight">Midnight</option>
          </select>

          <button
            type="button"
            onClick={() => setNavVisible(false)}
            title="Hide Navigation Bar"
            aria-label="Hide Navigation Bar"
            className="hidden h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/10 text-white/85 transition hover:bg-white/20 md:inline-flex"
          >
            <ChevronDown size={14} className="rotate-180" />
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((p) => !p)}
            aria-label="Toggle Navigation"
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/10 text-white transition hover:bg-white/20 md:hidden"
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </header>

      <OmniRoomSearchModal isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
    </>
  );
}
