/**
 * @file PWAInstallPrompt.jsx
 * @description Progressive Web App (PWA) installation button and banner component.
 * Captures the browser's `beforeinstallprompt` event and provides a 1-click install button.
 * Includes iOS Safari detection with guidance for adding to Home Screen.
 */

import React, { useState, useEffect } from 'react';
import { Download, Smartphone, X } from 'lucide-react';

export default function PWAInstallPrompt({ variant = 'navbar' }) {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isInstallable, setIsInstallable] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSModal, setShowIOSModal] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    // Detect standalone mode (already installed as PWA)
    if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true) {
      setInstalled(true);
      return;
    }

    // Detect iOS Safari
    const ua = window.navigator.userAgent;
    const iosDevice = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
    if (iosDevice && !window.navigator.standalone) {
      setIsIOS(true);
    }

    // Listen for browser PWA install event
    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setIsInstallable(true);
    };

    const handleAppInstalled = () => {
      setInstalled(true);
      setIsInstallable(false);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (isIOS) {
      setShowIOSModal(true);
      return;
    }

    if (!deferredPrompt) return;

    deferredPrompt.prompt();
    const choiceResult = await deferredPrompt.userChoice;
    if (choiceResult.outcome === 'accepted') {
      console.log('[PWA] User accepted the install prompt');
      setInstalled(true);
    }
    setDeferredPrompt(null);
    setIsInstallable(false);
  };

  if (installed || dismissed) return null;
  if (!isInstallable && !isIOS) return null;

  if (variant === 'banner') {
    return (
      <div className="my-2 flex flex-col items-stretch justify-between gap-2.5 rounded-xl border border-primary bg-canvas px-3 py-2.5 shadow-[0_8px_24px_rgba(0,0,0,0.25)] sm:my-3 sm:flex-row sm:items-center sm:gap-3 sm:px-4 sm:py-3">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <div className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[10px] bg-emerald-500/15 text-emerald-500">
            <Smartphone size={20} />
          </div>
          <div className="flex flex-col gap-0.5">
            <strong className="text-[0.88rem] text-foreground">Install Trinetra App</strong>
            <span className="text-[0.76rem] text-muted">Fast offline access, video calls &amp; instant desktop/mobile workspace</span>
          </div>
        </div>
        <div className="flex w-full shrink-0 items-center justify-end gap-2 sm:w-auto">
          <button
            className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border-none bg-[linear-gradient(135deg,#10b981_0%,#059669_100%)] px-3 py-[7px] text-[0.8rem] font-bold text-white shadow-[0_4px_10px_rgba(16,185,129,0.2)] transition-all hover:-translate-y-px hover:shadow-[0_6px_14px_rgba(16,185,129,0.3)] sm:flex-none sm:px-4 sm:py-2 sm:text-[0.82rem]"
            onClick={handleInstallClick}
          >
            <Download size={14} /> Install App
          </button>
          <button
            className="flex cursor-pointer items-center justify-center rounded-full border-none bg-transparent p-1 text-muted transition-colors hover:text-foreground"
            onClick={() => setDismissed(true)}
            title="Close banner"
          >
            <X size={16} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <button
        onClick={handleInstallClick}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-[20px] border-none bg-[linear-gradient(135deg,#10b981_0%,#059669_100%)] px-3 py-1.5 text-[0.78rem] font-bold whitespace-nowrap text-white shadow-[0_4px_12px_rgba(16,185,129,0.25)] transition-all hover:-translate-y-px hover:shadow-[0_6px_16px_rgba(16,185,129,0.35)] hover:brightness-108"
        title="Install Trinetra PWA Desktop/Mobile App"
      >
        <Download size={14} />
        <span>Install App</span>
      </button>

      {showIOSModal && (
        <div
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/65 p-4 backdrop-blur-[6px]"
          onClick={() => setShowIOSModal(false)}
        >
          <div
            className="relative w-full max-w-[380px] rounded-2xl border border-border bg-surface p-6 text-foreground shadow-[0_20px_40px_rgba(0,0,0,0.4)]"
            onClick={e => e.stopPropagation()}
          >
            <button
              className="absolute top-3 right-3 cursor-pointer border-none bg-transparent text-muted hover:text-foreground"
              onClick={() => setShowIOSModal(false)}
            >
              <X size={16} />
            </button>
            <h3 className="mt-0 mb-2.5 text-[1.1rem] font-bold">Install Trinetra on iOS</h3>
            <p className="mb-3 text-[0.85rem] text-muted">To install Trinetra as an app on your iPhone or iPad:</p>
            <ol className="mb-5 flex list-decimal flex-col gap-2 pl-5 text-[0.85rem]">
              <li>Tap the <strong>Share</strong> icon in Safari's bottom toolbar.</li>
              <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
              <li>Tap <strong>Add</strong> in the top-right corner.</li>
            </ol>
            <button
              className="w-full cursor-pointer rounded-lg border-none bg-emerald-500 p-2.5 font-bold text-white hover:bg-emerald-600"
              onClick={() => setShowIOSModal(false)}
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
