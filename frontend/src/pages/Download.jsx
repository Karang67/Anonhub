/**
 * @file Download.jsx
 * @description Dedicated Android APK download page with minimal glassmorphic UI.
 * Hosting recommendation: upload the APK to GitHub Releases so the URL below
 * always resolves to your latest release without bloating the git repo.
 */

import React from 'react';
import { Download, Smartphone, ShieldCheck, CheckCircle2, ExternalLink } from 'lucide-react';
import './Download.css';

// Replace with your direct APK link (or set VITE_APK_DOWNLOAD_URL in Vercel env vars)
const APK_DOWNLOAD_URL =
  import.meta.env.VITE_APK_DOWNLOAD_URL ||
  'https://github.com/Karang67/Anonhub/releases/latest/download/TouchpadRemote.apk';

const RELEASES_PAGE_URL =
  import.meta.env.VITE_APK_RELEASES_URL ||
  'https://github.com/Karang67/Anonhub/releases/latest';

export default function DownloadPage() {
  return (
    <main className="download-glass-page">
      <div className="download-ambient" aria-hidden="true">
        <div className="download-orb orb-a" />
        <div className="download-orb orb-b" />
      </div>

      <div className="download-container">
        <div className="download-card">
          <div className="download-badge">
            <Smartphone size={14} />
            <span>Android APK</span>
          </div>

          <h1 className="download-title">Download the App</h1>
          <p className="download-subtitle">
            Install the Android app directly on your device for quick, private access anywhere.
          </p>

          <div className="download-actions">
            <a
              href={APK_DOWNLOAD_URL}
              className="download-primary-btn"
              download
              target="_blank"
              rel="noopener noreferrer"
            >
              <Download size={18} />
              <span>Download APK</span>
            </a>

            <a
              href={RELEASES_PAGE_URL}
              className="download-secondary-btn"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>View all releases</span>
              <ExternalLink size={14} />
            </a>
          </div>

          <div className="download-meta">
            <span><ShieldCheck size={14} /> Direct download</span>
            <span className="download-dot" aria-hidden="true" />
            <span>Android 8.0+</span>
          </div>
        </div>

        <section className="download-steps-card" aria-label="How to install">
          <h2>How to install</h2>
          <ol className="download-steps">
            <li>
              <CheckCircle2 size={16} />
              <span>Tap <strong>Download APK</strong> above and wait for the file to finish saving.</span>
            </li>
            <li>
              <CheckCircle2 size={16} />
              <span>Open the downloaded <code>.apk</code> file from your notifications or Downloads folder.</span>
            </li>
            <li>
              <CheckCircle2 size={16} />
              <span>If prompted, allow <strong>Install from this source</strong> and tap <strong>Install</strong>.</span>
            </li>
          </ol>
        </section>
      </div>
    </main>
  );
}
