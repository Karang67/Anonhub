/**
 * @file AccessKeyModal.jsx
 * @description Security gating overlay modal styled with Tailwind CSS v4.
 */

import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';

export default function AccessKeyModal({
  title = 'Access Key Required',
  subtitle = 'This workspace is secure. Please enter the access key to enter.',
  showRoomInput = false,
  initialRoomName = '',
  errorMessage = '',
  onSubmit
}) {
  const navigate = useNavigate();
  const [roomName, setRoomName] = useState(initialRoomName);
  const [accessKey, setAccessKey] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    if (showRoomInput && !roomName.trim()) return;
    if (!accessKey.trim()) return;
    onSubmit(roomName.trim(), accessKey.trim());
  };

  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/55 p-4 backdrop-blur-md">
      <div className="w-full max-w-[440px] rounded-2xl border border-border bg-surface p-7 text-center shadow-2xl sm:p-8">
        <div className="mb-4 flex justify-center">
          <ShieldAlert size={48} className="text-primary" />
        </div>

        <h2 className="m-0 mb-2 text-2xl font-bold text-foreground">{title}</h2>
        <p className="m-0 mb-5 text-sm leading-relaxed text-muted">{subtitle}</p>

        {errorMessage && (
          <p className="m-0 mb-4 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3.5 py-2.5 text-sm font-semibold text-rose-600 dark:text-rose-400">
            {errorMessage}
          </p>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          {showRoomInput && (
            <input
              type="text"
              placeholder="Enter room name..."
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              required
              autoComplete="off"
              className="w-full rounded-xl border border-border bg-canvas px-4 py-3 text-base text-foreground outline-none transition focus:border-primary"
            />
          )}

          <input
            type="password"
            placeholder="Enter access key..."
            value={accessKey}
            onChange={(e) => setAccessKey(e.target.value)}
            required
            autoComplete="off"
            className="w-full rounded-xl border border-border bg-canvas px-4 py-3 text-base text-foreground outline-none transition focus:border-primary"
          />

          <button
            type="submit"
            className="mt-1 w-full cursor-pointer rounded-xl border-none bg-primary px-4 py-3 text-base font-semibold text-white transition hover:opacity-90"
          >
            Join Room
          </button>

          <button
            type="button"
            onClick={() => navigate('/')}
            className="w-full cursor-pointer rounded-xl border border-border bg-transparent px-4 py-2.5 text-sm font-semibold text-muted transition hover:bg-canvas hover:text-foreground"
          >
            Back to Home
          </button>
        </form>
      </div>
    </div>
  );
}
