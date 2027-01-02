/**
 * @file WhiteboardNavigationBar.jsx
 * @description Compact floating zoom, grid, snap, and minimap controls (Phase 3).
 * Uses theme tokens and stays hidden on ultra-narrow viewports where pinch/scroll dominates.
 */

import React from 'react';
import { ZoomIn, ZoomOut, Maximize2, Grid, Magnet, Map as MapIcon, Frame } from 'lucide-react';
import { GRID_PRESETS } from './whiteboardHelpers';

export default function WhiteboardNavigationBar({
  zoom,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onZoomToFit,
  showGrid,
  onToggleGrid,
  gridSize,
  onChangeGridSize,
  snapToGrid,
  onToggleSnap,
  showMinimap,
  onToggleMinimap,
  showFrames,
  onToggleFrames,
  isDark
}) {
  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/90 text-slate-100'
    : 'border-border bg-surface/95 text-foreground';

  const iconBtn = (active = false) =>
    `inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-none transition ${
      active
        ? 'bg-primary text-white'
        : isDark
          ? 'bg-transparent text-slate-300 hover:bg-white/10'
          : 'bg-transparent text-foreground/80 hover:bg-foreground/8'
    }`;

  return (
    <div
      className={`absolute top-3 left-3 z-20 flex items-center gap-1 rounded-xl border px-1.5 py-1 shadow-lg backdrop-blur-xl ${surfaceCls}`}
    >
      <button type="button" onClick={onZoomOut} title="Zoom Out" aria-label="Zoom Out" className={iconBtn()}>
        <ZoomOut size={13} />
      </button>
      <button
        type="button"
        onClick={onResetZoom}
        title="Reset Zoom (100%)"
        className="min-w-[42px] cursor-pointer rounded-md border-none bg-transparent px-1 py-0.5 text-[11px] font-bold text-foreground hover:bg-foreground/8"
      >
        {Math.round(zoom * 100)}%
      </button>
      <button type="button" onClick={onZoomIn} title="Zoom In" aria-label="Zoom In" className={iconBtn()}>
        <ZoomIn size={13} />
      </button>
      <button type="button" onClick={onZoomToFit} title="Zoom to Fit" aria-label="Zoom to Fit" className={iconBtn()}>
        <Maximize2 size={12} />
      </button>

      <span className="mx-0.5 h-4 w-px bg-border" />

      <button type="button" onClick={onToggleGrid} title="Toggle Grid" aria-label="Toggle Grid" className={iconBtn(showGrid)}>
        <Grid size={13} />
      </button>
      {showGrid && (
        <select
          value={gridSize}
          onChange={(e) => onChangeGridSize(Number(e.target.value))}
          title="Grid Spacing"
          aria-label="Grid Spacing"
          className="cursor-pointer rounded-md border border-border bg-canvas px-1 py-0.5 text-[10px] font-semibold text-foreground outline-none"
        >
          {GRID_PRESETS.map((s) => (
            <option key={s} value={s}>{s}px</option>
          ))}
        </select>
      )}
      <button type="button" onClick={onToggleSnap} title="Snap to Grid" aria-label="Snap to Grid" className={iconBtn(snapToGrid)}>
        <Magnet size={13} />
      </button>

      <span className="mx-0.5 hidden h-4 w-px bg-border sm:inline-block" />

      <button
        type="button"
        onClick={onToggleMinimap}
        title="Toggle Minimap"
        aria-label="Toggle Minimap"
        className={`${iconBtn(showMinimap)} hidden sm:inline-flex`}
      >
        <MapIcon size={13} />
      </button>
      {onToggleFrames && (
        <button
          type="button"
          onClick={onToggleFrames}
          title="Frames & Sections"
          aria-label="Frames & Sections"
          className={iconBtn(showFrames)}
        >
          <Frame size={13} />
        </button>
      )}
    </div>
  );
}
