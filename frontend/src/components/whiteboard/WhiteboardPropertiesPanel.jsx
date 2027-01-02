/**
 * @file WhiteboardPropertiesPanel.jsx
 * @description Contextual object properties inspector for selected shapes,
 * drawings, text, and sticky notes. Uses theme variables across all 6 themes.
 */

import React from 'react';
import {
  Bold, Italic, AlignLeft, AlignCenter, AlignRight, Trash2, X,
  Lock, Unlock, Group, Ungroup, CopyPlus,
  ArrowUpToLine, ArrowDownToLine, ArrowUp, ArrowDown,
  AlignHorizontalJustifyStart, AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart, AlignVerticalJustifyCenter, AlignVerticalJustifyEnd
} from 'lucide-react';
import {
  PRESET_COLORS,
  STICKY_NOTE_COLORS,
  BORDER_STYLES,
  FONT_FAMILIES,
  getObjectCategory
} from './whiteboardHelpers';

export default function WhiteboardPropertiesPanel({
  selectedObj,
  selectionCount = 1,
  onUpdate,
  onDelete,
  onClose,
  onAction,
  onAlign,
  onDistribute,
  isDark
}) {
  if (!selectedObj) return null;

  const isMulti = selectionCount > 1;
  const isGroup = selectedObj.type === 'group';
  const isLocked = Boolean(selectedObj._wbLocked);
  const category = getObjectCategory(selectedObj);
  const stroke = selectedObj.stroke || '#0f172a';
  const fill = selectedObj.fill || 'transparent';
  const strokeWidth = selectedObj.strokeWidth ?? 3;
  const opacity = selectedObj.opacity ?? 1;
  const borderStyle = selectedObj._wbBorderStyle || 'solid';
  const rx = selectedObj.rx ?? 0;

  const fontSize = selectedObj.fontSize ?? 18;
  const fontFamily = selectedObj.fontFamily || FONT_FAMILIES[0];
  const isBold = selectedObj.fontWeight === 'bold' || selectedObj.fontWeight === 700;
  const isItalic = selectedObj.fontStyle === 'italic';
  const textAlign = selectedObj.textAlign || 'left';
  const textBg = selectedObj.backgroundColor || 'transparent';

  const cardBg = isDark
    ? 'border-white/15 bg-slate-900/90 text-slate-100'
    : 'border-border bg-surface/95 text-foreground';
  const labelCls = 'text-[10px] font-bold tracking-wide text-muted uppercase';
  const pillBtn = (active) =>
    `inline-flex h-7 cursor-pointer items-center justify-center rounded-md border px-2 text-[11px] font-semibold transition ${
      active
        ? 'border-primary bg-primary text-white'
        : 'border-border bg-canvas text-foreground hover:border-primary/50'
    }`;

  return (
    <div
      role="region"
      aria-label="Object properties"
      className={`absolute top-14 left-3 z-30 flex max-h-[calc(100%-130px)] w-[228px] flex-col gap-2.5 overflow-y-auto rounded-xl border p-3 shadow-xl backdrop-blur-xl ${cardBg}`}
    >
      <div className="flex items-center justify-between border-b border-border/70 pb-1.5">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wide uppercase">
          {isLocked && <Lock size={11} className="text-amber-500" />}
          {isMulti ? `${selectionCount} Selected` : isGroup ? 'Group' : category === 'sticky' ? 'Sticky Note' : category === 'text' ? 'Text' : category === 'drawing' ? 'Drawing' : 'Shape'}
        </span>
        <div className="flex items-center gap-1">
          {onAction && (
            <button
              type="button"
              onClick={() => onAction(isLocked ? 'unlock' : 'lock')}
              title={isLocked ? 'Unlock' : 'Lock'}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10 hover:text-foreground"
            >
              {isLocked ? <Unlock size={13} className="text-amber-500" /> : <Lock size={13} />}
            </button>
          )}
          {onAction && (
            <button
              type="button"
              onClick={() => onAction('duplicate')}
              title="Duplicate (Ctrl+D)"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10 hover:text-foreground"
            >
              <CopyPlus size={13} />
            </button>
          )}
          <button
            type="button"
            onClick={onDelete}
            title="Delete object (Delete)"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-red-500 hover:bg-red-500/15"
          >
            <Trash2 size={13} />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close inspector"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded border-none bg-transparent text-muted hover:bg-foreground/10 hover:text-foreground"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* MULTI-SELECTION: GROUP, ALIGN & DISTRIBUTE */}
      {isMulti && onAction && (
        <div className="flex flex-col gap-2 border-b border-border/70 pb-2">
          <button
            type="button"
            onClick={() => onAction('group')}
            className={pillBtn(false)}
          >
            <Group size={12} className="mr-1" /> Group Selection (Ctrl+G)
          </button>

          {onAlign && (
            <div className="flex flex-col gap-1">
              <span className={labelCls}>Align</span>
              <div className="grid grid-cols-6 gap-1">
                <button type="button" onClick={() => onAlign('left')} title="Align Left" className={pillBtn(false)}><AlignHorizontalJustifyStart size={12} /></button>
                <button type="button" onClick={() => onAlign('center')} title="Align Center" className={pillBtn(false)}><AlignHorizontalJustifyCenter size={12} /></button>
                <button type="button" onClick={() => onAlign('right')} title="Align Right" className={pillBtn(false)}><AlignHorizontalJustifyEnd size={12} /></button>
                <button type="button" onClick={() => onAlign('top')} title="Align Top" className={pillBtn(false)}><AlignVerticalJustifyStart size={12} /></button>
                <button type="button" onClick={() => onAlign('middle')} title="Align Middle" className={pillBtn(false)}><AlignVerticalJustifyCenter size={12} /></button>
                <button type="button" onClick={() => onAlign('bottom')} title="Align Bottom" className={pillBtn(false)}><AlignVerticalJustifyEnd size={12} /></button>
              </div>
            </div>
          )}

          {selectionCount >= 3 && onDistribute && (
            <div className="flex flex-col gap-1">
              <span className={labelCls}>Distribute</span>
              <div className="grid grid-cols-2 gap-1">
                <button type="button" onClick={() => onDistribute('horizontal')} className={pillBtn(false)}>Horizontal</button>
                <button type="button" onClick={() => onDistribute('vertical')} className={pillBtn(false)}>Vertical</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* GROUP: UNGROUP */}
      {!isMulti && isGroup && onAction && (
        <button type="button" onClick={() => onAction('ungroup')} className={pillBtn(false)}>
          <Ungroup size={12} className="mr-1" /> Ungroup (Ctrl+Shift+G)
        </button>
      )}

      {/* LAYER ORDERING */}
      {!isMulti && onAction && (
        <div className="flex flex-col gap-1 border-b border-border/70 pb-2">
          <span className={labelCls}>Layer Order</span>
          <div className="grid grid-cols-4 gap-1">
            <button type="button" onClick={() => onAction('front')} title="Bring to Front" className={pillBtn(false)}><ArrowUpToLine size={12} /></button>
            <button type="button" onClick={() => onAction('forward')} title="Bring Forward" className={pillBtn(false)}><ArrowUp size={12} /></button>
            <button type="button" onClick={() => onAction('backward')} title="Send Backward" className={pillBtn(false)}><ArrowDown size={12} /></button>
            <button type="button" onClick={() => onAction('back')} title="Send to Back" className={pillBtn(false)}><ArrowDownToLine size={12} /></button>
          </div>
        </div>
      )}

      {/* SHAPE & DRAWING CONTROLS */}
      {(category === 'shape' || category === 'drawing') && (
        <>
          <div className="flex flex-col gap-1">
            <span className={labelCls}>Stroke Color</span>
            <div className="flex flex-wrap items-center gap-1">
              {PRESET_COLORS.slice(0, 8).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onUpdate({ stroke: c })}
                  style={{ backgroundColor: c }}
                  title={c}
                  className={`h-5 w-5 cursor-pointer rounded-full border-2 p-0 ${
                    stroke === c ? 'scale-110 border-primary' : 'border-border'
                  }`}
                />
              ))}
              <input
                type="color"
                value={typeof stroke === 'string' && stroke.startsWith('#') ? stroke : '#0f172a'}
                onChange={(e) => onUpdate({ stroke: e.target.value })}
                title="Custom stroke color"
                className="h-5 w-5 cursor-pointer rounded border-none bg-transparent p-0"
              />
            </div>
          </div>

          {category === 'shape' && selectedObj.type !== 'line' && selectedObj._wbType !== 'arrow' && selectedObj._wbType !== 'double-arrow' && (
            <div className="flex flex-col gap-1">
              <span className={labelCls}>Fill Color</span>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => onUpdate({ fill: 'transparent' })}
                  title="No fill"
                  className={`h-5 w-5 cursor-pointer rounded-full border-2 bg-transparent text-[9px] font-bold text-red-500 ${
                    fill === 'transparent' || !fill ? 'border-primary' : 'border-border'
                  }`}
                >
                  /
                </button>
                {PRESET_COLORS.slice(0, 7).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => onUpdate({ fill: c })}
                    style={{ backgroundColor: c }}
                    title={c}
                    className={`h-5 w-5 cursor-pointer rounded-full border-2 p-0 ${
                      fill === c ? 'scale-110 border-primary' : 'border-border'
                    }`}
                  />
                ))}
                <input
                  type="color"
                  value={typeof fill === 'string' && fill.startsWith('#') ? fill : '#ffffff'}
                  onChange={(e) => onUpdate({ fill: e.target.value })}
                  title="Custom fill color"
                  className="h-5 w-5 cursor-pointer rounded border-none bg-transparent p-0"
                />
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className={labelCls}>Stroke Width</span>
              <span className="text-[11px] font-semibold">{strokeWidth}px</span>
            </div>
            <input
              type="range"
              min={1}
              max={20}
              value={strokeWidth}
              onChange={(e) => onUpdate({ strokeWidth: Number(e.target.value) })}
              className="w-full cursor-pointer accent-primary"
            />
          </div>

          {category === 'shape' && (
            <div className="flex flex-col gap-1">
              <span className={labelCls}>Border Style</span>
              <div className="grid grid-cols-3 gap-1">
                {Object.keys(BORDER_STYLES).map((style) => (
                  <button
                    key={style}
                    type="button"
                    onClick={() => onUpdate({ strokeDashArray: BORDER_STYLES[style], _wbBorderStyle: style })}
                    className={pillBtn(borderStyle === style)}
                  >
                    {style.charAt(0).toUpperCase() + style.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {category === 'shape' && selectedObj.type === 'rect' && (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className={labelCls}>Corner Radius</span>
                <span className="text-[11px] font-semibold">{rx}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={40}
                value={rx}
                onChange={(e) => {
                  const r = Number(e.target.value);
                  onUpdate({ rx: r, ry: r });
                }}
                className="w-full cursor-pointer accent-primary"
              />
            </div>
          )}
        </>
      )}

      {/* STICKY NOTE & TEXT CONTROLS */}
      {(category === 'text' || category === 'sticky') && (
        <>
          {category === 'sticky' && (
            <div className="flex flex-col gap-1">
              <span className={labelCls}>Note Color</span>
              <div className="flex flex-wrap gap-1.5">
                {STICKY_NOTE_COLORS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    title={p.label}
                    onClick={() => onUpdate({ backgroundColor: p.bg, fill: p.text, _wbNoteColor: p.id })}
                    style={{ backgroundColor: p.bg }}
                    className={`h-6 w-6 cursor-pointer rounded-md border-2 p-0 transition-transform ${
                      selectedObj._wbNoteColor === p.id ? 'scale-110 border-primary' : 'border-black/15'
                    }`}
                  />
                ))}
              </div>
              {selectedObj._wbAuthor && (
                <span className="mt-0.5 text-[10px] text-muted">Author: {selectedObj._wbAuthor}</span>
              )}
            </div>
          )}

          <div className="flex flex-col gap-1">
            <span className={labelCls}>Font Family</span>
            <select
              value={fontFamily}
              onChange={(e) => onUpdate({ fontFamily: e.target.value })}
              className="rounded-md border border-border bg-canvas px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
            >
              <option value={FONT_FAMILIES[0]}>Sans (Inter)</option>
              <option value={FONT_FAMILIES[1]}>Serif (Georgia)</option>
              <option value={FONT_FAMILIES[2]}>Mono (JetBrains)</option>
              <option value={FONT_FAMILIES[3]}>Handwriting</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className={labelCls}>Font Size</span>
              <span className="text-[11px] font-semibold">{fontSize}px</span>
            </div>
            <input
              type="range"
              min={10}
              max={72}
              value={fontSize}
              onChange={(e) => onUpdate({ fontSize: Number(e.target.value) })}
              className="w-full cursor-pointer accent-primary"
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className={labelCls}>Style & Align</span>
            <div className="grid grid-cols-5 gap-1">
              <button type="button" onClick={() => onUpdate({ fontWeight: isBold ? 'normal' : 'bold' })} className={pillBtn(isBold)} title="Bold">
                <Bold size={12} />
              </button>
              <button type="button" onClick={() => onUpdate({ fontStyle: isItalic ? 'normal' : 'italic' })} className={pillBtn(isItalic)} title="Italic">
                <Italic size={12} />
              </button>
              <button type="button" onClick={() => onUpdate({ textAlign: 'left' })} className={pillBtn(textAlign === 'left')} title="Align Left">
                <AlignLeft size={12} />
              </button>
              <button type="button" onClick={() => onUpdate({ textAlign: 'center' })} className={pillBtn(textAlign === 'center')} title="Align Center">
                <AlignCenter size={12} />
              </button>
              <button type="button" onClick={() => onUpdate({ textAlign: 'right' })} className={pillBtn(textAlign === 'right')} title="Align Right">
                <AlignRight size={12} />
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className={labelCls}>Text Color</span>
            <div className="flex flex-wrap items-center gap-1">
              {PRESET_COLORS.slice(0, 7).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => onUpdate({ fill: c })}
                  style={{ backgroundColor: c }}
                  className={`h-5 w-5 cursor-pointer rounded-full border-2 p-0 ${
                    selectedObj.fill === c ? 'scale-110 border-primary' : 'border-border'
                  }`}
                />
              ))}
              <input
                type="color"
                value={typeof selectedObj.fill === 'string' && selectedObj.fill.startsWith('#') ? selectedObj.fill : '#0f172a'}
                onChange={(e) => onUpdate({ fill: e.target.value })}
                className="h-5 w-5 cursor-pointer rounded border-none bg-transparent p-0"
              />
            </div>
          </div>

          {category === 'text' && (
            <div className="flex flex-col gap-1">
              <span className={labelCls}>Background</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onUpdate({ backgroundColor: '' })}
                  className={pillBtn(!textBg || textBg === 'transparent')}
                >
                  None
                </button>
                <input
                  type="color"
                  value={typeof textBg === 'string' && textBg.startsWith('#') ? textBg : '#fef08a'}
                  onChange={(e) => onUpdate({ backgroundColor: e.target.value })}
                  className="h-6 w-8 cursor-pointer rounded border border-border bg-transparent p-0"
                />
              </div>
            </div>
          )}
        </>
      )}

      {/* OPACITY (ALL OBJECTS) */}
      <div className="flex flex-col gap-1 border-t border-border/70 pt-2">
        <div className="flex items-center justify-between">
          <span className={labelCls}>Opacity</span>
          <span className="text-[11px] font-semibold">{Math.round(opacity * 100)}%</span>
        </div>
        <input
          type="range"
          min={10}
          max={100}
          value={Math.round(opacity * 100)}
          onChange={(e) => onUpdate({ opacity: Number(e.target.value) / 100 })}
          className="w-full cursor-pointer accent-primary"
        />
      </div>
    </div>
  );
}
