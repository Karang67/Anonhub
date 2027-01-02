/**
 * @file WhiteboardPresentationHUD.jsx
 * @description Floating presentation navigation overlay for cycling through ordered frames.
 */

import React from 'react';
import { ChevronLeft, ChevronRight, X, Hand, Radio, Square } from 'lucide-react';

export default function WhiteboardPresentationHUD({
  frames,
  currentIndex,
  onPrev,
  onNext,
  onExit,
  onSendReaction,
  onToggleHandRaise,
  isHandRaised = false,
  raisedHandCount = 0,
  isSpotlightActive = false,
  spotlightError = '',
  otherPresenter = null,
  onStartSpotlight,
  onStopSpotlight,
  isDark
}) {
  const frame = frames[currentIndex];
  const surfaceCls = isDark
    ? 'border-white/20 bg-slate-900/95 text-slate-100'
    : 'border-border bg-surface/98 text-foreground';

  return (
    <div className={`fixed bottom-6 left-1/2 z-[1200] flex -translate-x-1/2 items-center gap-2 rounded-2xl border px-3 py-2 shadow-2xl backdrop-blur-xl ${surfaceCls}`}>
      <button
        type="button"
        onClick={onPrev}
        disabled={currentIndex <= 0}
        aria-label="Previous slide"
        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border-none bg-transparent text-foreground hover:bg-foreground/10 disabled:cursor-not-allowed disabled:opacity-30"
      >
        <ChevronLeft size={16} />
      </button>

      <div className="flex min-w-[140px] flex-col items-center px-2 text-center" aria-live="polite">
        <span className="max-w-[200px] truncate text-xs font-bold">
          {frame?.name || 'No frames'}
        </span>
        <span className="text-[10px] text-muted">
          {frames.length > 0 ? `Slide ${currentIndex + 1} of ${frames.length}` : 'Create a frame to present'}
          {isSpotlightActive ? ' · Live' : ''}
        </span>
        {spotlightError && (
          <span role="alert" className="max-w-[200px] truncate text-[9px] text-rose-500">
            {spotlightError}
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={onNext}
        disabled={currentIndex >= frames.length - 1}
        aria-label="Next slide"
        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border-none bg-transparent text-foreground hover:bg-foreground/10 disabled:cursor-not-allowed disabled:opacity-30"
      >
        <ChevronRight size={16} />
      </button>

      <span className="mx-1 h-5 w-px bg-border" />

      {onSendReaction && (
        <div className="hidden items-center gap-0.5 sm:flex" role="group" aria-label="Presentation reactions">
          {['👍', '❤️', '👏', '🎉', '❓'].map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={`Send ${emoji} reaction`}
              onClick={() => onSendReaction(emoji)}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-none bg-transparent text-sm transition hover:bg-foreground/10 focus:outline-none focus:ring-1 focus:ring-primary"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}

      {onToggleHandRaise && (
        <button
          type="button"
          onClick={onToggleHandRaise}
          title={isHandRaised ? 'Lower hand' : 'Raise hand'}
          aria-label={isHandRaised ? 'Lower hand' : 'Raise hand'}
          aria-pressed={isHandRaised}
          className={`relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border-none transition ${
            isHandRaised ? 'bg-amber-500/20 text-amber-500' : 'bg-transparent text-foreground hover:bg-foreground/10'
          }`}
        >
          <Hand size={14} />
          {raisedHandCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-white">
              {raisedHandCount > 9 ? '9+' : raisedHandCount}
            </span>
          )}
        </button>
      )}

      {onStartSpotlight && onStopSpotlight && (
        isSpotlightActive ? (
          <button
            type="button"
            onClick={onStopSpotlight}
            title="Stop Spotlight (keep presenting locally)"
            aria-label="Stop Spotlight"
            aria-pressed="true"
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/20 px-2.5 text-[11px] font-semibold text-amber-500 transition hover:bg-amber-500/30 focus:outline-none focus:ring-1 focus:ring-amber-500"
          >
            <Square size={11} className="fill-current" /> Stop Spotlight
          </button>
        ) : (
          <button
            type="button"
            onClick={onStartSpotlight}
            disabled={Boolean(otherPresenter)}
            title={otherPresenter ? `${otherPresenter.username} is already spotlighting` : 'Broadcast your slide to followers'}
            aria-label="Start Spotlight"
            aria-pressed="false"
            className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border border-border bg-transparent px-2.5 text-[11px] font-semibold text-foreground transition hover:bg-foreground/10 focus:outline-none focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Radio size={12} /> Spotlight
          </button>
        )
      )}

      <button
        type="button"
        onClick={onExit}
        className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/15 px-2.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/25"
      >
        <X size={13} /> Exit
      </button>
    </div>
  );
}
