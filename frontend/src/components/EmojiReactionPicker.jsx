/**
 * @file EmojiReactionPicker.jsx
 * @description Emoji reaction picker strip and reaction badge row for chat messages.
 * Shows on hover, lets users toggle reactions. Broadcasts via socket events.
 */
import React, { useState } from 'react';

const EMOJI_SET = ['👍', '❤️', '😂', '🔥', '😮', '😢', '🎉', '👀'];

export default function EmojiReactionPicker({ messageId, reactions = [], username, room, socket }) {
  const [showPicker, setShowPicker] = useState(false);

  const handleToggle = (emoji) => {
    if (!socket) return;
    const existing = reactions.find(r => r.emoji === emoji);
    const isMine = existing?.users?.includes(username);
    if (isMine) {
      socket.emit('remove reaction', { room, messageId, emoji });
    } else {
      socket.emit('add reaction', { room, messageId, emoji });
    }
    setShowPicker(false);
  };

  const hasReactions = reactions && reactions.some(r => r.users.length > 0);

  return (
    <div className="group/react relative mt-1">
      {/* Reaction badges row */}
      {hasReactions && (
        <div className="mt-1 flex flex-wrap gap-1">
          {reactions.filter(r => r.users.length > 0).map((r) => {
            const isMine = r.users.includes(username);
            return (
              <button
                key={r.emoji}
                className={`inline-flex cursor-pointer items-center gap-[3px] rounded-xl border-[1.5px] px-[7px] py-0.5 text-[0.78rem] leading-[1.4] transition-all ${
                  isMine
                    ? 'border-primary bg-[var(--accent-glow)] font-bold text-primary'
                    : 'border-border bg-canvas text-foreground hover:border-primary hover:bg-[var(--accent-glow)]'
                }`}
                onClick={() => handleToggle(r.emoji)}
                title={r.users.join(', ')}
              >
                {r.emoji} <span className={`text-[0.7rem] font-bold ${isMine ? 'text-primary' : 'text-muted'}`}>{r.users.length}</span>
              </button>
            );
          })}
          <button
            className="cursor-pointer rounded-xl border-[1.5px] border-dashed border-border bg-transparent px-[7px] py-0.5 text-[0.75rem] leading-[1.4] text-muted transition-all hover:border-primary hover:text-primary"
            onClick={() => setShowPicker(p => !p)}
            title="Add reaction"
          >
            +
          </button>
        </div>
      )}

      {/* Hover / touch trigger when no reactions yet */}
      {!hasReactions && (
        <button
          className="cursor-pointer rounded-xl border border-border bg-transparent px-1.5 py-px text-[0.75rem] leading-[1.4] text-muted opacity-0 transition-opacity duration-150 group-hover/react:opacity-100 hover:opacity-100 [@media(hover:none)_and_(pointer:coarse)]:opacity-85"
          onClick={() => setShowPicker(p => !p)}
          title="React"
        >
          😊
        </button>
      )}

      {/* Emoji picker strip */}
      {showPicker && (
        <div className="absolute bottom-[calc(100%+6px)] left-0 z-[100] flex gap-1 rounded-3xl border border-border bg-surface px-2.5 py-1.5 whitespace-nowrap shadow-md">
          {EMOJI_SET.map(emoji => (
            <button
              key={emoji}
              className="cursor-pointer rounded-md border-none bg-transparent px-1 py-0.5 text-[1.15rem] leading-none transition-transform duration-100 hover:scale-130 hover:bg-canvas"
              onClick={() => handleToggle(emoji)}
              title={emoji}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
