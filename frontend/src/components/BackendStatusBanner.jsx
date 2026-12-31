import React, { useState, useEffect } from 'react';
import { getApiUrl } from '../config';
import { RefreshCw, Server, AlertCircle, CheckCircle2 } from 'lucide-react';

export default function BackendStatusBanner() {
  const [status, setStatus] = useState('checking'); // 'checking' | 'waking' | 'connected' | 'error'
  const [attempts, setAttempts] = useState(0);

  useEffect(() => {
    let isMounted = true;
    let timer = null;

    const checkHealth = async () => {
      try {
        const healthUrl = getApiUrl('/api/health');
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);

        const res = await fetch(healthUrl, {
          signal: controller.signal,
          headers: { 'Accept': 'application/json' }
        });
        clearTimeout(timeoutId);

        if (res.ok) {
          if (isMounted) {
            setStatus('connected');
          }
          return;
        }
      } catch (err) {
        // Fetch failed or timed out (backend is waking up)
      }

      if (isMounted) {
        setAttempts(prev => prev + 1);
        setStatus('waking');
        // Schedule retry
        timer = setTimeout(checkHealth, 3000);
      }
    };

    checkHealth();

    return () => {
      isMounted = false;
      if (timer) clearTimeout(timer);
    };
  }, []);

  // Hide banner completely when connected cleanly on initial attempt or after short check
  if (status === 'connected' || (status === 'checking' && attempts === 0)) {
    return null;
  }

  return (
    <div
      className={`fixed right-3 bottom-[calc(76px+env(safe-area-inset-bottom,0px))] left-3 z-[99999] flex max-w-[calc(100vw-24px)] items-center gap-2.5 rounded-lg border border-white/15 border-l-4 bg-slate-900/92 px-3 py-2 font-sans text-xs text-white shadow-[0_10px_25px_-5px_rgba(0,0,0,0.5)] backdrop-blur-md sm:right-5 sm:bottom-5 sm:left-auto sm:max-w-none sm:px-4 sm:py-2.5 sm:text-[13px] ${
        status === 'waking' ? 'border-l-blue-500' : 'border-l-red-500'
      }`}
    >
      <div className="flex items-center gap-2.5">
        {status === 'waking' && <RefreshCw className="shrink-0 animate-spin text-blue-400" size={16} />}
        {status === 'error' && <AlertCircle className="shrink-0 text-red-400" size={16} />}

        <span className="leading-[1.4]">
          {status === 'waking' ? (
            <>
              <strong>Connecting to Trinetra server...</strong> Waking up backend service, please wait a moment.
            </>
          ) : (
            <>
              <strong>Server connection issue.</strong> Retrying connection...
            </>
          )}
        </span>
      </div>
    </div>
  );
}
