/**
 * @file Download.jsx
 * @description Dedicated Android APK download page styled with Tailwind CSS v4.
 */

import React from 'react';
import { Download, Smartphone, ShieldCheck, CheckCircle2, ExternalLink } from 'lucide-react';

const APK_DOWNLOAD_URL =
  import.meta.env.VITE_APK_DOWNLOAD_URL ||
  'https://github.com/Karang67/Anonhub/releases/latest/download/TouchpadRemote.apk';

const RELEASES_PAGE_URL =
  import.meta.env.VITE_APK_RELEASES_URL ||
  'https://github.com/Karang67/Anonhub/releases/latest';

export default function DownloadPage() {
  return (
    <main className="relative isolate flex min-h-[calc(100dvh-var(--header-height,70px)-70px)] items-center justify-center overflow-x-hidden px-5 py-14">
      {/* Subtle ambient background orbs */}
      <div className="pointer-events-none fixed inset-0 -z-10" aria-hidden="true">
        <div className="absolute -top-24 -left-24 h-[440px] w-[440px] rounded-full bg-primary opacity-20 blur-[110px]" />
        <div className="absolute -right-24 -bottom-24 h-[420px] w-[420px] rounded-full bg-secondary opacity-20 blur-[110px]" />
      </div>

      <div className="flex w-full max-w-[620px] flex-col gap-5">
        <div className="flex flex-col items-center gap-4 rounded-[22px] border border-border bg-surface/65 px-6 py-10 text-center shadow-lg backdrop-blur-xl sm:px-8">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/60 px-3.5 py-1.5 text-xs font-medium text-primary">
            <Smartphone size={14} />
            <span>Android APK</span>
          </div>

          <h1 className="m-0 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Download the App
          </h1>

          <p className="m-0 max-w-[440px] text-[0.98rem] leading-relaxed text-muted">
            Install the Android app directly on your device for quick, private access anywhere.
          </p>

          <div className="mt-1 flex w-full flex-wrap items-center justify-center gap-3">
            <a
              href={APK_DOWNLOAD_URL}
              download="TouchpadRemote.apk"
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-[0.94rem] font-semibold text-white no-underline transition hover:-translate-y-px hover:opacity-90 sm:w-auto"
            >
              <Download size={18} />
              <span>Download APK</span>
            </a>

            <a
              href={RELEASES_PAGE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-surface/60 px-5 py-3 text-[0.94rem] font-semibold text-foreground no-underline transition hover:-translate-y-px hover:opacity-90 sm:w-auto"
            >
              <span>View all releases</span>
              <ExternalLink size={14} />
            </a>
          </div>

          <div className="mt-1 inline-flex items-center gap-2.5 text-xs text-muted">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck size={14} /> Direct download
            </span>
            <span className="h-1 w-1 rounded-full bg-muted/50" aria-hidden="true" />
            <span>Android 8.0+</span>
          </div>
        </div>

        <section
          className="flex flex-col gap-4 rounded-[22px] border border-border bg-surface/65 p-6 shadow-lg backdrop-blur-xl sm:px-7"
          aria-label="How to install"
        >
          <h2 className="m-0 text-base font-semibold text-foreground">How to install</h2>
          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            <li className="flex items-start gap-2.5 text-sm leading-relaxed text-muted">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-primary" />
              <span>Tap <strong className="text-foreground">Download APK</strong> above and wait for the file to finish saving.</span>
            </li>
            <li className="flex items-start gap-2.5 text-sm leading-relaxed text-muted">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-primary" />
              <span>
                Open the downloaded{' '}
                <code className="rounded-md border border-border bg-surface/60 px-1.5 py-0.5 font-mono text-xs text-foreground">
                  .apk
                </code>{' '}
                file from your notifications or Downloads folder.
              </span>
            </li>
            <li className="flex items-start gap-2.5 text-sm leading-relaxed text-muted">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-primary" />
              <span>
                If prompted, allow <strong className="text-foreground">Install from this source</strong> and tap{' '}
                <strong className="text-foreground">Install</strong>.
              </span>
            </li>
          </ol>
        </section>
      </div>
    </main>
  );
}
