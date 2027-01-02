/**
 * @file WhiteboardToolbar.jsx
 * @description Floating bottom glass toolbar for AnonHub Whiteboard (Phase 2).
 * Includes selection, hand pan, pencil, pen, highlighter, eraser, text, sticky notes,
 * expandable shape menu, color picker (with recent colors), stroke presets, and actions.
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  MousePointer2, Hand, Pencil, PenTool, Highlighter, Eraser,
  Type, StickyNote, Square, Circle, Triangle, Diamond, Star,
  Minus, MoveRight, MoveHorizontal, Shapes, Undo2, Redo2, Trash2,
  Download, ChevronUp, Frame, MessageSquare, LayoutTemplate, ImagePlus, Play, Search, History, Activity, Boxes, Crosshair, BarChart2, Smile
} from 'lucide-react';
import {
  PRESET_COLORS,
  HIGHLIGHTER_COLORS,
  STICKY_NOTE_COLORS,
  STROKE_PRESETS,
  SHAPE_TOOLS
} from './whiteboardHelpers';

const SHAPE_OPTIONS = [
  { id: 'rect', label: 'Rectangle (R)', icon: Square },
  { id: 'roundrect', label: 'Rounded Rectangle', icon: Square },
  { id: 'circle', label: 'Circle (O)', icon: Circle },
  { id: 'ellipse', label: 'Ellipse', icon: Circle },
  { id: 'triangle', label: 'Triangle', icon: Triangle },
  { id: 'diamond', label: 'Diamond', icon: Diamond },
  { id: 'star', label: 'Star', icon: Star },
  { id: 'line', label: 'Line (L)', icon: Minus },
  { id: 'arrow', label: 'Arrow (A)', icon: MoveRight },
  { id: 'double-arrow', label: 'Double Arrow', icon: MoveHorizontal }
];

export default function WhiteboardToolbar({
  activeTool,
  onSelectTool,
  strokeColor,
  onChangeStrokeColor,
  fillColor,
  onChangeFillColor,
  brushSize,
  onChangeBrushSize,
  opacity,
  onChangeOpacity,
  stickyColor,
  onChangeStickyColor,
  recentColors,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onClear,
  onExportPng,
  onOpenTemplates,
  onImportImage,
  onToggleFrames,
  onToggleComments,
  onTogglePolls,
  showPolls = false,
  onSendReaction,
  onToggleHandRaise,
  isHandRaised = false,
  raisedHandCount = 0,
  onStartPresentation,
  onOpenSearch,
  onToggleHistory,
  onToggleActivity,
  onToggleComponents,
  commentCount = 0,
  unreadCommentCount = 0,
  readOnly,
  isDark
}) {
  const [openMenu, setOpenMenu] = useState(null); // 'shapes' | 'colors' | 'sticky' | null
  const toolbarWrapRef = useRef(null);

  useEffect(() => {
    const closeOnOutside = (e) => {
      if (toolbarWrapRef.current && !toolbarWrapRef.current.contains(e.target)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('pointerdown', closeOnOutside);
    return () => document.removeEventListener('pointerdown', closeOnOutside);
  }, []);

  const surfaceCls = isDark
    ? 'border-white/15 bg-slate-900/90 text-slate-100'
    : 'border-border bg-surface/95 text-foreground';

  const toolBtnCls = (active) =>
    `inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border-none transition ${
      active
        ? 'bg-primary text-white shadow-sm'
        : isDark
          ? 'bg-transparent text-slate-300 hover:bg-white/10 hover:text-white'
          : 'bg-transparent text-foreground/80 hover:bg-foreground/6 hover:text-foreground'
    }`;

  const activeShapeOpt = SHAPE_OPTIONS.find((s) => s.id === activeTool);
  const ActiveShapeIcon = activeShapeOpt ? activeShapeOpt.icon : Shapes;
  const isShapeActive = SHAPE_TOOLS.has(activeTool);

  const primaryTools = [
    { id: 'select', label: 'Select (V)', icon: MousePointer2 },
    { id: 'hand', label: 'Hand / Pan (H)', icon: Hand },
    { id: 'pencil', label: 'Pencil (P)', icon: Pencil },
    { id: 'pen', label: 'Pen', icon: PenTool },
    { id: 'highlighter', label: 'Highlighter', icon: Highlighter },
    { id: 'eraser', label: 'Object Eraser (E)', icon: Eraser },
    { id: 'laser', label: 'Laser Pointer', icon: Crosshair },
    { id: 'text', label: 'Text (T)', icon: Type }
  ];

  const palette = activeTool === 'highlighter' ? HIGHLIGHTER_COLORS : PRESET_COLORS;

  return (
    <div ref={toolbarWrapRef} className="pointer-events-none fixed right-0 bottom-[max(12px,env(safe-area-inset-bottom,12px))] left-0 z-30 flex flex-col items-center gap-2 px-2 md:absolute md:right-auto md:left-1/2 md:-translate-x-1/2">
      {/* Expandable Popovers */}
      {!readOnly && openMenu === 'shapes' && (
        <div className={`pointer-events-auto grid grid-cols-5 gap-1 rounded-2xl border p-2 shadow-2xl backdrop-blur-xl ${surfaceCls}`}>
          {SHAPE_OPTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              title={label}
              aria-label={label}
              onClick={() => { onSelectTool(id); setOpenMenu(null); }}
              className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border-none transition ${
                activeTool === id
                  ? 'bg-primary text-white'
                  : 'bg-transparent text-foreground hover:bg-foreground/10'
              }`}
            >
              <Icon size={16} className={id === 'roundrect' ? 'rounded-[3px]' : ''} />
            </button>
          ))}
        </div>
      )}

      {!readOnly && openMenu === 'sticky' && (
        <div className={`pointer-events-auto flex items-center gap-2 rounded-2xl border px-3 py-2 shadow-2xl backdrop-blur-xl ${surfaceCls}`}>
          <span className="text-[11px] font-bold text-muted uppercase">Note</span>
          {STICKY_NOTE_COLORS.map((p) => (
            <button
              key={p.id}
              type="button"
              title={`${p.label} sticky note`}
              onClick={() => {
                onChangeStickyColor(p.id);
                onSelectTool('sticky');
                setOpenMenu(null);
              }}
              style={{ backgroundColor: p.bg }}
              className={`h-7 w-7 cursor-pointer rounded-lg border-2 transition-transform hover:scale-110 ${
                stickyColor === p.id ? 'border-primary' : 'border-black/15'
              }`}
            />
          ))}
        </div>
      )}

      {!readOnly && openMenu === 'colors' && (
        <div className={`pointer-events-auto flex w-[min(320px,92vw)] flex-col gap-2.5 rounded-2xl border p-3 shadow-2xl backdrop-blur-xl ${surfaceCls}`}>
          {/* Stroke Palette */}
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-bold tracking-wide text-muted uppercase">
              {activeTool === 'highlighter' ? 'Highlighter Color' : 'Stroke Color'}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {palette.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onChangeStrokeColor(c)}
                  style={{ backgroundColor: c }}
                  title={c}
                  className={`h-6 w-6 cursor-pointer rounded-full border-2 p-0 transition-transform ${
                    strokeColor === c ? 'scale-110 border-primary' : 'border-border'
                  }`}
                />
              ))}
              <input
                type="color"
                value={strokeColor}
                onChange={(e) => onChangeStrokeColor(e.target.value)}
                title="Custom stroke color"
                className="h-6 w-6 cursor-pointer rounded-full border-none bg-transparent p-0"
              />
            </div>
          </div>

          {/* Recently Used Colors */}
          {recentColors.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-bold tracking-wide text-muted uppercase">Recent</span>
              <div className="flex flex-wrap gap-1.5">
                {recentColors.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => onChangeStrokeColor(c)}
                    style={{ backgroundColor: c }}
                    title={c}
                    className="h-5 w-5 cursor-pointer rounded-full border border-border p-0"
                  />
                ))}
              </div>
            </div>
          )}

          {/* Fill Color */}
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-bold tracking-wide text-muted uppercase">Shape Fill</span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onChangeFillColor('transparent')}
                className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                  fillColor === 'transparent' ? 'border-primary bg-primary text-white' : 'border-border bg-canvas text-foreground'
                }`}
              >
                None
              </button>
              {PRESET_COLORS.slice(0, 6).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onChangeFillColor(c)}
                  style={{ backgroundColor: c }}
                  className={`h-5 w-5 cursor-pointer rounded-full border-2 p-0 ${
                    fillColor === c ? 'scale-110 border-primary' : 'border-border'
                  }`}
                />
              ))}
              <input
                type="color"
                value={fillColor.startsWith('#') ? fillColor : '#ffffff'}
                onChange={(e) => onChangeFillColor(e.target.value)}
                title="Custom fill color"
                className="h-5 w-5 cursor-pointer rounded border-none bg-transparent p-0"
              />
            </div>
          </div>

          {/* Stroke Width Presets + Custom */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold tracking-wide text-muted uppercase">Thickness</span>
              <span className="text-[11px] font-semibold">{brushSize}px</span>
            </div>
            <div className="flex items-center gap-1.5">
              {STROKE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onChangeBrushSize(p.width)}
                  className={`flex-1 cursor-pointer rounded-md border px-2 py-1 text-[11px] font-semibold ${
                    brushSize === p.width ? 'border-primary bg-primary text-white' : 'border-border bg-canvas text-foreground'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <input
              type="range"
              min={1}
              max={24}
              value={brushSize}
              onChange={(e) => onChangeBrushSize(Number(e.target.value))}
              className="w-full cursor-pointer accent-primary"
            />
          </div>

          {/* Opacity */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold tracking-wide text-muted uppercase">Opacity</span>
              <span className="text-[11px] font-semibold">{Math.round(opacity * 100)}%</span>
            </div>
            <input
              type="range"
              min={15}
              max={100}
              value={Math.round(opacity * 100)}
              onChange={(e) => onChangeOpacity(Number(e.target.value) / 100)}
              className="w-full cursor-pointer accent-primary"
            />
          </div>
        </div>
      )}

      {/* Main Toolbar Bar */}
      <div
        role="toolbar"
        aria-label="Whiteboard tools"
        className={`pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl border px-2.5 py-1.5 shadow-xl backdrop-blur-xl [scrollbar-width:none] ${surfaceCls}`}
      >
        {!readOnly && (
          <>
            {primaryTools.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => { onSelectTool(id); setOpenMenu(null); }}
                title={label}
                aria-label={label}
                className={toolBtnCls(activeTool === id)}
              >
                <Icon size={16} />
              </button>
            ))}

            {/* Shapes Expandable Trigger */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'shapes' ? null : 'shapes'))}
              title="Shapes & Arrows"
              aria-label="Shapes & Arrows"
              className={`inline-flex h-9 shrink-0 cursor-pointer items-center gap-0.5 rounded-xl border-none px-2 transition ${
                isShapeActive || openMenu === 'shapes'
                  ? 'bg-primary text-white shadow-sm'
                  : isDark
                    ? 'bg-transparent text-slate-300 hover:bg-white/10 hover:text-white'
                    : 'bg-transparent text-foreground/80 hover:bg-foreground/6 hover:text-foreground'
              }`}
            >
              <ActiveShapeIcon size={16} />
              <ChevronUp size={12} />
            </button>

            {/* Sticky Notes Trigger */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'sticky' ? null : 'sticky'))}
              title="Sticky Note (S)"
              aria-label="Sticky Note (S)"
              className={toolBtnCls(activeTool === 'sticky' || openMenu === 'sticky')}
            >
              <StickyNote size={16} />
            </button>

            <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />

            {/* Color & Stroke Picker Trigger */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'colors' ? null : 'colors'))}
              title="Colors, Fill & Thickness"
              aria-label="Colors, Fill & Thickness"
              className={`inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-2 transition ${
                openMenu === 'colors' ? 'border-primary bg-primary/15' : 'border-border bg-canvas'
              }`}
            >
              <span
                className="h-4 w-4 rounded-full border border-black/20"
                style={{ backgroundColor: strokeColor }}
              />
              <span className="text-[11px] font-bold">{brushSize}</span>
            </button>

            <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />

            <button
              type="button"
              onClick={() => { onSelectTool('frame'); setOpenMenu(null); }}
              title="Frame / Section"
              aria-label="Frame / Section"
              className={toolBtnCls(activeTool === 'frame')}
            >
              <Frame size={16} />
            </button>
            <button
              type="button"
              onClick={() => { onSelectTool('comment'); setOpenMenu(null); }}
              title="Add Comment Pin"
              aria-label="Add Comment Pin"
              className={toolBtnCls(activeTool === 'comment')}
            >
              <MessageSquare size={16} />
            </button>
            {onOpenTemplates && (
              <button
                type="button"
                onClick={() => { setOpenMenu(null); onOpenTemplates(); }}
                title="Templates"
                aria-label="Templates"
                className={toolBtnCls(false)}
              >
                <LayoutTemplate size={16} />
              </button>
            )}
            {onImportImage && (
              <button
                type="button"
                onClick={() => { setOpenMenu(null); onImportImage(); }}
                title="Import PNG / JPEG / SVG"
                aria-label="Import image"
                className={toolBtnCls(false)}
              >
                <ImagePlus size={16} />
              </button>
            )}

            <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />

            <button type="button" onClick={onUndo} disabled={!canUndo} title="Undo" aria-label="Undo" className={`${toolBtnCls(false)} disabled:cursor-not-allowed disabled:opacity-35`}>
              <Undo2 size={16} />
            </button>
            <button type="button" onClick={onRedo} disabled={!canRedo} title="Redo" aria-label="Redo" className={`${toolBtnCls(false)} disabled:cursor-not-allowed disabled:opacity-35`}>
              <Redo2 size={16} />
            </button>
            <button
              type="button"
              onClick={onClear}
              title="Clear board"
              aria-label="Clear board"
              className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border-none bg-transparent text-foreground/80 transition hover:bg-red-500/15 hover:text-red-500"
            >
              <Trash2 size={16} />
            </button>

            <span className="mx-0.5 h-5 w-px shrink-0 bg-border" />
          </>
        )}

        {onToggleComponents && (
          <button type="button" onClick={onToggleComponents} title="Component Library (Local)" aria-label="Component Library" className={toolBtnCls(false)}>
            <Boxes size={15} />
          </button>
        )}
        {onToggleActivity && (
          <button type="button" onClick={onToggleActivity} title="Activity History" aria-label="Activity History" className={toolBtnCls(false)}>
            <Activity size={15} />
          </button>
        )}
        {onToggleHistory && (
          <button type="button" onClick={onToggleHistory} title="Version History & Recovery" aria-label="Version History" className={toolBtnCls(false)}>
            <History size={15} />
          </button>
        )}
        {onOpenSearch && (
          <button type="button" onClick={onOpenSearch} title="Search Board (Ctrl+F)" aria-label="Search Board" className={toolBtnCls(false)}>
            <Search size={15} />
          </button>
        )}
        {onToggleComments && (
          <button
            type="button"
            onClick={onToggleComments}
            title={unreadCommentCount > 0 ? `Comments & Reactions (${unreadCommentCount} unread)` : 'Comments & Reactions'}
            aria-label={unreadCommentCount > 0 ? `Comments & Reactions, ${unreadCommentCount} unread` : 'Comments & Reactions'}
            className={`${toolBtnCls(false)} relative`}
          >
            <MessageSquare size={15} />
            {commentCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-white">
                {commentCount > 9 ? '9+' : commentCount}
              </span>
            )}
            {unreadCommentCount > 0 && (
              <span
                aria-label={`${unreadCommentCount} unread comments`}
                className="absolute -bottom-0.5 -right-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-rose-500 px-1 text-[8px] font-bold text-white ring-1 ring-surface"
              >
                {unreadCommentCount > 9 ? '9+' : unreadCommentCount}
              </span>
            )}
          </button>
        )}
        {onTogglePolls && (
          <button
            type="button"
            onClick={onTogglePolls}
            title="Collaborative Polls"
            aria-label="Collaborative Polls"
            className={toolBtnCls(showPolls)}
          >
            <BarChart2 size={15} />
          </button>
        )}
        {onSendReaction && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'reactions' ? null : 'reactions')}
              title="Send Reaction"
              aria-label="Send emoji reaction"
              aria-expanded={openMenu === 'reactions'}
              className={toolBtnCls(openMenu === 'reactions')}
            >
              <Smile size={15} />
            </button>
            {openMenu === 'reactions' && (
              <div
                role="menu"
                aria-label="Emoji reactions"
                className={`absolute right-0 bottom-11 z-40 flex items-center gap-1 rounded-xl border p-1.5 shadow-xl backdrop-blur-xl ${
                  isDark ? 'border-white/15 bg-slate-900/95' : 'border-border bg-surface/98'
                }`}
              >
                {['👍', '❤️', '👏', '🎉', '❓'].map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    role="menuitem"
                    aria-label={`Send ${emoji} reaction`}
                    onClick={() => { onSendReaction(emoji); setOpenMenu(null); }}
                    className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border-none bg-transparent text-base transition hover:bg-foreground/10 focus:outline-none focus:ring-1 focus:ring-primary"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {onToggleHandRaise && (
          <button
            type="button"
            onClick={onToggleHandRaise}
            title={isHandRaised ? 'Lower hand' : 'Raise hand'}
            aria-label={isHandRaised ? 'Lower hand' : 'Raise hand'}
            aria-pressed={isHandRaised}
            className={`${toolBtnCls(isHandRaised)} relative`}
          >
            <Hand size={15} className={isHandRaised ? 'text-amber-500' : undefined} />
            {raisedHandCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-white">
                {raisedHandCount > 9 ? '9+' : raisedHandCount}
              </span>
            )}
          </button>
        )}
        {onStartPresentation && (
          <button type="button" onClick={onStartPresentation} title="Present Frames" aria-label="Present Frames" className={toolBtnCls(false)}>
            <Play size={15} />
          </button>
        )}
        <button type="button" onClick={onExportPng} title="Export (PNG / JPEG / SVG / PDF)" aria-label="Export whiteboard" className={toolBtnCls(false)}>
          <Download size={16} />
        </button>
      </div>
    </div>
  );
}
