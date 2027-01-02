/**
 * @file WhiteboardTimerWidget.jsx
 * @description Compact floating server-authoritative Collaborative Timer pill & popover (Phase 6C).
 * - Derives countdown strictly from serverNow + endAtMs (immune to browser tab throttling)
 * - Syncs immediately on mount, reconnect, and document visibility restoration
 * - Supports presets (1/3/5/10/15m), custom MM:SS, Start/Pause/Resume/Reset
 * - Optional Web Audio completion chime (user toggleable, zero external deps)
 * - Supports all 6 AnonHub themes and desktop/tablet/mobile layouts
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Clock, Play, Pause, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';

const PRESETS = [
  { label: '1m', ms: 60_000 },
  { label: '3m', ms: 180_000 },
  { label: '5m', ms: 300_000 },
  { label: '10m', ms: 600_000 },
  { label: '15m', ms: 900_000 }
];

const DEFAULT_TIMER = {
  status: 'idle',
  durationMs: 300_000,
  remainingMs: 300_000,
  endAtMs: null,
  updatedBy: null
};

function formatMs(ms) {
  const totalSec = Math.ceil(Math.max(0, ms) / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function parseCustomMmSs(input) {
  const clean = String(input || '').trim();
  const match = clean.match(/^(\d{1,3}):([0-5]\d)$/);
  if (match) {
    const mins = parseInt(match[1], 10);
    const secs = parseInt(match[2], 10);
    return (mins * 60 + secs) * 1000;
  }
  const plainMin = clean.match(/^(\d{1,3})$/);
  if (plainMin) {
    return parseInt(plainMin[1], 10) * 60_000;
  }
  return null;
}

function playBeepSafely() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
    setTimeout(() => { try { ctx.close(); } catch (_) {} }, 500);
  } catch (_) {}
}

export default function WhiteboardTimerWidget({ socket, roomName, isDark }) {
  const [open, setOpen] = useState(false);
  const [timer, setTimer] = useState(DEFAULT_TIMER);
  const [displayMs, setDisplayMs] = useState(DEFAULT_TIMER.remainingMs);
  const [customInput, setCustomInput] = useState('05:00');
  const [errorMsg, setErrorMsg] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [pulseDone, setPulseDone] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  const clockOffsetRef = useRef(0);
  const lastGetSentRef = useRef(null);
  const timerRef = useRef(DEFAULT_TIMER);
  const soundRef = useRef(false);
  const pulseTimerRef = useRef(null);
  const wrapRef = useRef(null);

  useEffect(() => { timerRef.current = timer; }, [timer]);
  useEffect(() => { soundRef.current = soundEnabled; }, [soundEnabled]);

  const computeRemaining = useCallback((t) => {
    if (!t) return 0;
    if (t.status === 'running' && typeof t.endAtMs === 'number') {
      const estimatedServerNow = Date.now() + clockOffsetRef.current;
      return Math.max(0, t.endAtMs - estimatedServerNow);
    }
    return Math.max(0, Number(t.remainingMs) || 0);
  }, []);

  const requestSync = useCallback(() => {
    if (!socket?.connected || !roomName) return;
    lastGetSentRef.current = Date.now();
    socket.emit('whiteboard-timer-get', { roomName });
  }, [socket, roomName]);

  useEffect(() => {
    if (!socket || !roomName) return undefined;

    const onTimerState = ({ roomName: rn, timer: nextTimer, serverNow }) => {
      if (rn && rn !== roomName) return;
      if (!nextTimer) return;
      const receiveTime = Date.now();
      if (typeof serverNow === 'number') {
        if (lastGetSentRef.current) {
          const rttMid = (lastGetSentRef.current + receiveTime) / 2;
          clockOffsetRef.current = serverNow - rttMid;
          lastGetSentRef.current = null;
        } else {
          clockOffsetRef.current = serverNow - receiveTime;
        }
      }
      setTimer(nextTimer);
      setDisplayMs(computeRemaining(nextTimer));
      setErrorMsg('');
      if (nextTimer.status !== 'done') {
        setPulseDone(false);
      }
    };

    const onTimerDone = ({ roomName: rn }) => {
      if (rn && rn !== roomName) return;
      setPulseDone(true);
      setAnnouncement('Collaborative timer finished.');
      if (soundRef.current) playBeepSafely();
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
      pulseTimerRef.current = setTimeout(() => setPulseDone(false), 6000);
    };

    const onTimerError = ({ message }) => {
      setErrorMsg(message || 'Timer action failed.');
    };

    const onConnect = () => requestSync();

    socket.on('whiteboard-timer-state', onTimerState);
    socket.on('whiteboard-timer-done', onTimerDone);
    socket.on('whiteboard-timer-error', onTimerError);
    socket.on('connect', onConnect);

    if (socket.connected) requestSync();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        setDisplayMs(computeRemaining(timerRef.current));
        requestSync();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      socket.off('whiteboard-timer-state', onTimerState);
      socket.off('whiteboard-timer-done', onTimerDone);
      socket.off('whiteboard-timer-error', onTimerError);
      socket.off('connect', onConnect);
      document.removeEventListener('visibilitychange', onVisibility);
      if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    };
  }, [socket, roomName, computeRemaining, requestSync]);

  // Display tick ONLY while running (zero idle recurring interval)
  useEffect(() => {
    if (timer.status !== 'running') {
      setDisplayMs(computeRemaining(timer));
      return undefined;
    }
    const id = setInterval(() => {
      setDisplayMs(computeRemaining(timerRef.current));
    }, 300);
    return () => clearInterval(id);
  }, [timer.status, timer.endAtMs, timer.remainingMs, computeRemaining]);

  useEffect(() => {
    if (!open) return undefined;
    const onOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, [open]);

  const emitCmd = (event, extra = {}) => {
    if (!socket?.connected || !roomName) return;
    setErrorMsg('');
    socket.emit(event, { roomName, ...extra });
  };

  const handleApplyCustom = (e) => {
    e.preventDefault();
    const ms = parseCustomMmSs(customInput);
    if (ms === null || ms < 5_000 || ms > 7_200_000) {
      setErrorMsg('Enter MM:SS between 00:05 and 120:00.');
      return;
    }
    emitCmd('whiteboard-timer-set', { durationMs: ms });
  };

  const pillCls = isDark
    ? 'border-white/15 bg-slate-900/85 text-slate-100 hover:bg-slate-800/90'
    : 'border-slate-900/10 bg-white/95 text-slate-900 hover:bg-white';

  const statusPillExtra =
    timer.status === 'running'
      ? 'border-primary/60 text-primary'
      : timer.status === 'done'
        ? `border-rose-500/60 text-rose-500 ${pulseDone ? 'animate-pulse' : ''}`
        : timer.status === 'paused'
          ? 'border-amber-500/60 text-amber-500'
          : '';

  const popoverCls = isDark
    ? 'border-white/15 bg-slate-900/95 text-slate-100'
    : 'border-border bg-surface/98 text-foreground';

  return (
    <div ref={wrapRef} className="relative flex flex-col items-end">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Collaborative Timer"
        aria-label="Collaborative Timer"
        className={`inline-flex cursor-pointer select-none items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold shadow-md backdrop-blur-md transition ${pillCls} ${statusPillExtra}`}
      >
        <Clock size={12} />
        <span className="tabular-nums">
          {timer.status === 'idle' && !open ? formatMs(displayMs) : timer.status === 'done' ? 'Done!' : formatMs(displayMs)}
        </span>
      </button>

      <span className="sr-only" aria-live="polite">{announcement}</span>

      {open && (
        <div className={`absolute top-9 right-0 z-40 flex w-[240px] flex-col gap-2.5 rounded-xl border p-3 shadow-2xl backdrop-blur-xl ${popoverCls}`}>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold tracking-wide text-muted uppercase">
              Shared Timer &bull; {timer.status}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSoundEnabled((s) => !s)}
                title={soundEnabled ? 'Mute completion beep' : 'Enable completion beep'}
                aria-label={soundEnabled ? 'Mute completion beep' : 'Enable completion beep'}
                className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:text-foreground"
              >
                {soundEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close timer"
                className="flex h-5 w-5 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:text-foreground"
              >
                <X size={12} />
              </button>
            </div>
          </div>

          <div className="py-1 text-center font-mono text-2xl font-bold tracking-wider tabular-nums">
            {formatMs(displayMs)}
          </div>

          {/* Preset Durations */}
          <div className="grid grid-cols-5 gap-1">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => emitCmd('whiteboard-timer-set', { durationMs: p.ms })}
                className={`cursor-pointer rounded-md border py-1 text-[10px] font-bold transition ${
                  timer.durationMs === p.ms && timer.status === 'idle'
                    ? 'border-primary bg-primary text-white'
                    : 'border-border bg-canvas text-foreground hover:border-primary/40'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Custom MM:SS */}
          <form onSubmit={handleApplyCustom} className="flex gap-1">
            <input
              type="text"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="MM:SS"
              aria-label="Custom duration"
              className="min-w-0 flex-1 rounded-md border border-border bg-canvas px-2 py-1 font-mono text-[11px] text-foreground outline-none focus:border-primary"
            />
            <button
              type="submit"
              className="cursor-pointer rounded-md border border-border bg-canvas px-2 py-1 text-[10px] font-bold text-foreground hover:border-primary/50"
            >
              Set
            </button>
          </form>

          {/* Controls */}
          <div className="flex gap-1.5">
            {timer.status === 'running' ? (
              <button
                type="button"
                onClick={() => emitCmd('whiteboard-timer-pause')}
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border-none bg-amber-500 py-1.5 text-xs font-bold text-white hover:opacity-90"
              >
                <Pause size={12} /> Pause
              </button>
            ) : timer.status === 'paused' ? (
              <button
                type="button"
                onClick={() => emitCmd('whiteboard-timer-resume')}
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border-none bg-primary py-1.5 text-xs font-bold text-white hover:opacity-90"
              >
                <Play size={12} /> Resume
              </button>
            ) : (
              <button
                type="button"
                onClick={() => emitCmd('whiteboard-timer-start')}
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border-none bg-primary py-1.5 text-xs font-bold text-white hover:opacity-90"
              >
                <Play size={12} /> Start
              </button>
            )}
            <button
              type="button"
              onClick={() => emitCmd('whiteboard-timer-reset')}
              title="Reset timer"
              aria-label="Reset timer"
              className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-foreground hover:border-primary/50"
            >
              <RotateCcw size={12} />
            </button>
          </div>

          {errorMsg && (
            <p className="m-0 text-[10px] font-medium text-rose-500">{errorMsg}</p>
          )}
          {timer.updatedBy && (
            <span className="text-center text-[9px] text-muted">
              Updated by {timer.updatedBy}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
