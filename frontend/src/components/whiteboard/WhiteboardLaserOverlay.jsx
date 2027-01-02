/**
 * @file WhiteboardLaserOverlay.jsx
 * @description Ephemeral SVG/HTML overlay rendering live collaborative laser pointers (Phase 6B).
 * - Uses pointer-events: none (never blocks canvas interaction)
 * - Projects world coords through separate vpt[0] / vpt[3] scaling
 * - Fading trail capped at 24 points / 600ms lifetime
 * - On-demand requestAnimationFrame (zero idle CPU usage)
 */

import React, { useEffect, useState } from 'react';

export const LASER_TRAIL_MAX_POINTS = 24;
export const LASER_TRAIL_TTL_MS = 600;

export default function WhiteboardLaserOverlay({ lasers, vpt }) {
  const [, setTick] = useState(0);

  const hasAnyPoints = lasers && Object.keys(lasers).length > 0;

  useEffect(() => {
    if (!hasAnyPoints) return undefined;
    let rafId = null;
    const step = () => {
      setTick((t) => (t + 1) % 10000);
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [hasAnyPoints]);

  if (!hasAnyPoints) return null;

  const now = Date.now();
  const sxFactor = vpt?.[0] || 1;
  const syFactor = vpt?.[3] || 1;
  const tx = vpt?.[4] || 0;
  const ty = vpt?.[5] || 0;

  const entries = Object.entries(lasers)
    .map(([userId, data]) => {
      const freshPts = (data.points || []).filter((p) => now - p.ts < LASER_TRAIL_TTL_MS);
      return { userId, username: data.username || 'Guest', color: data.color || '#e11d48', points: freshPts };
    })
    .filter((e) => e.points.length > 0);

  if (entries.length === 0) return null;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-[15] overflow-hidden select-none"
      aria-hidden="true"
    >
      <svg className="h-full w-full overflow-hidden">
        {entries.map(({ userId, color, points }) => {
          const segments = [];
          for (let i = 1; i < points.length; i++) {
            const p0 = points[i - 1];
            const p1 = points[i];
            const age = now - p1.ts;
            const alpha = Math.max(0, 1 - age / LASER_TRAIL_TTL_MS);
            if (alpha <= 0.02) continue;
            segments.push(
              <line
                key={i}
                x1={p0.x * sxFactor + tx}
                y1={p0.y * syFactor + ty}
                x2={p1.x * sxFactor + tx}
                y2={p1.y * syFactor + ty}
                stroke={color}
                strokeWidth={Math.max(1.5, 4.5 * alpha)}
                strokeLinecap="round"
                opacity={alpha * 0.85}
              />
            );
          }
          return <g key={userId}>{segments}</g>;
        })}
      </svg>

      {entries.map(({ userId, username, color, points }) => {
        const head = points[points.length - 1];
        const age = now - head.ts;
        const alpha = Math.max(0, 1 - age / LASER_TRAIL_TTL_MS);
        const screenX = head.x * sxFactor + tx;
        const screenY = head.y * syFactor + ty;
        return (
          <div
            key={userId}
            style={{
              left: `${screenX}px`,
              top: `${screenY}px`,
              opacity: alpha
            }}
            className="pointer-events-none absolute flex items-center gap-1.5 -translate-x-1.5 -translate-y-1.5"
          >
            <span
              style={{
                backgroundColor: color,
                boxShadow: `0 0 10px 3px ${color}`
              }}
              className="h-3 w-3 shrink-0 rounded-full border border-white"
            />
            <span
              style={{ backgroundColor: color }}
              className="whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white shadow"
            >
              {username}
            </span>
          </div>
        );
      })}
    </div>
  );
}
