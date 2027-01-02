/**
 * @file WhiteboardMinimap.jsx
 * @description Lightweight collapsible SVG minimap for navigating large boards (Phase 3).
 * Displays simplified object bounds and the active viewport rectangle.
 * Supports clicking or dragging to pan the main canvas.
 */

import React, { useMemo, useRef } from 'react';
import { X } from 'lucide-react';

const MAP_W = 168;
const MAP_H = 112;

export default function WhiteboardMinimap({
  boxes,
  viewport, // { x, y, width, height } in scene coordinates
  onNavigate,
  onClose,
  isDark
}) {
  const draggingRef = useRef(false);
  const svgRef = useRef(null);

  const world = useMemo(() => {
    let minX = viewport.x;
    let minY = viewport.y;
    let maxX = viewport.x + viewport.width;
    let maxY = viewport.y + viewport.height;

    boxes.forEach((b) => {
      minX = Math.min(minX, b.left);
      minY = Math.min(minY, b.top);
      maxX = Math.max(maxX, b.left + b.width);
      maxY = Math.max(maxY, b.top + b.height);
    });

    const pad = 120;
    minX -= pad;
    minY -= pad;
    maxX += pad;
    maxY += pad;

    const w = Math.max(maxX - minX, 400);
    const h = Math.max(maxY - minY, 300);
    const scale = Math.min(MAP_W / w, MAP_H / h);
    return { minX, minY, w, h, scale };
  }, [boxes, viewport]);

  const toScene = (clientX, clientY) => {
    if (!svgRef.current) return null;
    const rect = svgRef.current.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    return {
      x: world.minX + mx / world.scale,
      y: world.minY + my / world.scale
    };
  };

  const handlePointer = (e) => {
    const pt = toScene(e.clientX, e.clientY);
    if (pt) onNavigate(pt.x, pt.y);
  };

  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/90 text-slate-100'
    : 'border-border bg-surface/95 text-foreground';

  return (
    <div
      className={`absolute right-3 bottom-[68px] z-20 hidden flex-col overflow-hidden rounded-xl border shadow-xl backdrop-blur-xl sm:flex ${surfaceCls}`}
      style={{ width: MAP_W + 2 }}
    >
      <div className="flex items-center justify-between border-b border-border/60 px-2 py-1">
        <span className="text-[10px] font-bold tracking-wide text-muted uppercase">Minimap</span>
        <button
          type="button"
          onClick={onClose}
          title="Hide minimap"
          className="cursor-pointer border-none bg-transparent p-0 text-muted hover:text-foreground"
        >
          <X size={12} />
        </button>
      </div>
      <svg
        ref={svgRef}
        width={MAP_W}
        height={MAP_H}
        className="cursor-crosshair select-none"
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          handlePointer(e);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) handlePointer(e);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
      >
        <rect width={MAP_W} height={MAP_H} fill={isDark ? '#0f172a' : '#f8fafc'} />
        {boxes.map((b, i) => (
          <rect
            key={b.id || i}
            x={(b.left - world.minX) * world.scale}
            y={(b.top - world.minY) * world.scale}
            width={Math.max(2, b.width * world.scale)}
            height={Math.max(2, b.height * world.scale)}
            fill={b.color || (isDark ? '#64748b' : '#94a3b8')}
            opacity={0.75}
            rx={1}
          />
        ))}
        {/* Current viewport indicator */}
        <rect
          x={(viewport.x - world.minX) * world.scale}
          y={(viewport.y - world.minY) * world.scale}
          width={Math.max(8, viewport.width * world.scale)}
          height={Math.max(8, viewport.height * world.scale)}
          fill="rgba(169, 63, 85, 0.12)"
          stroke="var(--primary-color, #A93F55)"
          strokeWidth={1.5}
          rx={2}
        />
      </svg>
    </div>
  );
}
