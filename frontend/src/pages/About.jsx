/**
 * @file About.jsx
 * @description About Page for Trinetra styled with Tailwind CSS v4.
 */

import React from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, Shield, Compass, Heart, Code2, Palette, MessageSquare, FileText, Upload, Clock, Trash2, Lock, BookOpen } from 'lucide-react';

const FEATURES = [
  { icon: MessageSquare, colorClass: 'text-primary', label: 'Real-time anonymous chat' },
  { icon: FileText, colorClass: 'text-secondary', label: 'Collaborative rich text documents' },
  { icon: Code2, colorClass: 'text-primary', label: 'Coding board with live execution (JS, Python, C++, Java, TS)' },
  { icon: Palette, colorClass: 'text-secondary', label: 'Interactive whiteboard (Fabric.js) with real-time sync' },
  { icon: Upload, colorClass: 'text-primary', label: 'File sharing with per-room storage limits' },
  { icon: Lock, colorClass: 'text-secondary', label: 'Secure code execution (sandboxed, resource-limited)' },
  { icon: Clock, colorClass: 'text-primary', label: 'Automatic room expiration after 15 days of inactivity' },
  { icon: Trash2, colorClass: 'text-secondary', label: 'Owner-controlled permanent room deletion' },
  { icon: Shield, colorClass: 'text-primary', label: 'bcrypt-hashed access keys — no plain-text passwords' },
];

export default function About() {
  return (
    <main className="mx-auto w-full max-w-[960px] flex-1 px-5 py-10">
      <h2 className="mb-4 text-center text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
        About Trinetra
      </h2>

      <p className="mx-auto mb-10 max-w-[760px] text-center text-base leading-relaxed text-muted sm:text-lg">
        Trinetra is a free, open-source platform for <strong className="text-foreground">anonymous real-time collaboration</strong>. No accounts, no tracking — just create a room, share the link, and work together instantly.
      </p>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <section className="rounded-2xl border border-border bg-surface p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
          <h3 className="mb-3 flex items-center gap-2 text-lg font-semibold text-foreground">
            <Shield size={20} className="text-primary" /> Our Mission
          </h3>
          <p className="m-0 text-sm leading-relaxed text-muted">
            To provide a minimalist, registration-free environment for creative collaboration. We value <strong className="text-foreground">privacy</strong>, <strong className="text-foreground">simplicity</strong>, and <strong className="text-foreground">security</strong>. No user tracking, no profiles, no ads — just work.
          </p>
        </section>

        <section className="rounded-2xl border border-border bg-surface p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
          <h3 className="mb-3 flex items-center gap-2 text-lg font-semibold text-foreground">
            <Compass size={20} className="text-secondary" /> How It Works
          </h3>
          <ol className="m-0 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-muted">
            <li>Open Trinetra and create a room.</li>
            <li>Share the room name and access key privately.</li>
            <li>Others join with a random anonymous name.</li>
            <li>Collaborate in chat, docs, code, or whiteboard.</li>
            <li>The room auto-expires after 15 days of inactivity.</li>
          </ol>
        </section>

        <section className="rounded-2xl border border-border bg-surface p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
          <h3 className="mb-3 flex items-center gap-2 text-lg font-semibold text-foreground">
            <Sparkles size={20} className="text-primary" /> Core Values
          </h3>
          <p className="m-0 text-sm leading-relaxed text-muted">
            Clean interface, responsive real-time editors, zero-configuration setup. No account means no barriers — open Trinetra, create a room, and start collaborating in under 30 seconds.
          </p>
        </section>
      </div>

      <section className="mt-6 rounded-2xl border border-border bg-surface p-6 shadow-sm">
        <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold text-foreground">
          <Sparkles size={20} className="text-primary" /> What You Can Do
        </h3>
        <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2">
          {FEATURES.map(({ icon: Icon, colorClass, label }, i) => (
            <li key={i} className="flex items-center gap-2.5 text-sm text-foreground">
              <Icon size={18} className={`shrink-0 ${colorClass}`} />
              <span>{label}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-6 rounded-2xl border border-border bg-surface p-6 shadow-sm">
        <h3 className="mb-3 flex items-center gap-2 text-lg font-semibold text-foreground">
          <Code2 size={20} className="text-secondary" /> Technology
        </h3>
        <p className="m-0 text-sm leading-relaxed text-muted">
          Trinetra is built with <strong className="text-foreground">Node.js</strong> + <strong className="text-foreground">Express</strong>, <strong className="text-foreground">Socket.IO</strong> for real-time sync, <strong className="text-foreground">MongoDB/Mongoose</strong> for persistence, <strong className="text-foreground">React + Vite + Tailwind CSS</strong> on the frontend, <strong className="text-foreground">Fabric.js</strong> for the whiteboard, <strong className="text-foreground">Monaco Editor</strong> for code, <strong className="text-foreground">TinyMCE</strong> for documents, and <strong className="text-foreground">WebRTC</strong> for peer-to-peer calls.
        </p>
      </section>

      <div className="mt-8 flex flex-col items-center rounded-2xl border border-border bg-surface p-8 text-center shadow-sm">
        <h3 className="mb-2 flex items-center gap-2 text-lg font-semibold text-foreground">
          <Heart size={20} className="fill-rose-500 text-rose-500" /> Open Source &amp; Free
        </h3>
        <p className="m-0 max-w-[580px] text-sm leading-relaxed text-muted">
          Trinetra is developed by developers, for developers, writers, students, and teams worldwide. Contributions and feedback are welcome.
        </p>
        <Link
          to="/guide"
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-sm font-semibold text-white no-underline transition hover:opacity-90"
        >
          <BookOpen size={16} /> Read the User Guide
        </Link>
      </div>
    </main>
  );
}
