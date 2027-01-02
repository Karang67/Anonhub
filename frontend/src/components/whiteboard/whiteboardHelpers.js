/**
 * @file whiteboardHelpers.js
 * @description Pure Fabric.js v7 geometry, shape builders, sticky note presets,
 * color utilities, and serialization constants for AnonHub Whiteboard (Phase 2).
 */

import { Rect, Circle, Ellipse, Triangle, Polygon, Line, Path, IText } from 'fabric';

export const CUSTOM_PROPS = [
  '_wbId',
  '_wbType',
  '_wbAuthor',
  '_wbNoteColor',
  '_wbArrowType',
  '_wbBorderStyle',
  '_wbLocked',
  '_wbFrameName',
  '_wbFrameBg',
  '_wbFrameOrder'
];

export const FRAME_BG_PRESETS = [
  { id: 'slate', label: 'Neutral', light: 'rgba(241, 245, 249, 0.55)', dark: 'rgba(30, 41, 59, 0.55)' },
  { id: 'blue', label: 'Sky', light: 'rgba(224, 242, 254, 0.55)', dark: 'rgba(12, 74, 110, 0.35)' },
  { id: 'green', label: 'Mint', light: 'rgba(220, 252, 231, 0.55)', dark: 'rgba(20, 83, 45, 0.35)' },
  { id: 'amber', label: 'Sand', light: 'rgba(254, 243, 199, 0.55)', dark: 'rgba(120, 53, 15, 0.35)' },
  { id: 'rose', label: 'Rose', light: 'rgba(255, 228, 230, 0.55)', dark: 'rgba(136, 19, 55, 0.35)' },
  { id: 'purple', label: 'Lavender', light: 'rgba(243, 232, 255, 0.55)', dark: 'rgba(88, 28, 135, 0.35)' }
];

export function createFrameObject(x, y, width = 560, height = 380, name = 'Frame', bg = 'rgba(241, 245, 249, 0.55)', order = 0) {
  const frame = new Rect({
    left: x,
    top: y,
    width: Math.max(120, width),
    height: Math.max(90, height),
    fill: bg,
    stroke: '#64748b',
    strokeWidth: 2,
    strokeDashArray: [8, 5],
    rx: 12,
    ry: 12,
    strokeUniform: true,
    _wbType: 'frame',
    _wbFrameName: name,
    _wbFrameBg: bg,
    _wbFrameOrder: order
  });
  ensureObjId(frame);
  return frame;
}

export function getBoardBounds(objects) {
  const valid = (objects || []).filter((o) => !o._wbPreview);
  if (!valid.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  valid.forEach((o) => {
    const r = o.getBoundingRect();
    minX = Math.min(minX, r.left);
    minY = Math.min(minY, r.top);
    maxX = Math.max(maxX, r.left + r.width);
    maxY = Math.max(maxY, r.top + r.height);
  });
  if (!Number.isFinite(minX)) return null;
  return { left: minX, top: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
}

export const GRID_PRESETS = [10, 20, 40, 50];
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 5;

export function snapValue(val, gridSize) {
  if (!gridSize || gridSize <= 0) return val;
  return Math.round(val / gridSize) * gridSize;
}

/**
 * Recursively assigns stable _wbId values to an object and any group children.
 */
export function ensureDeepIds(obj) {
  if (!obj) return null;
  ensureObjId(obj);
  if (typeof obj.getObjects === 'function') {
    obj.getObjects().forEach((child) => ensureDeepIds(child));
  }
  return obj._wbId;
}

/**
 * Applies Fabric.js lock/unlock flags and persists _wbLocked.
 */
export function applyLockState(obj, locked) {
  if (!obj) return;
  const flag = Boolean(locked);
  obj._wbLocked = flag;
  obj.lockMovementX = flag;
  obj.lockMovementY = flag;
  obj.lockScalingX = flag;
  obj.lockScalingY = flag;
  obj.lockRotation = flag;
  obj.hasControls = !flag;
  obj.setCoords?.();
}

/**
 * Aligns multiple Fabric objects by their bounding rects.
 */
export function alignObjects(objects, mode) {
  if (!Array.isArray(objects) || objects.length < 2) return [];
  const bounds = objects.map((obj) => ({ obj, rect: obj.getBoundingRect() }));
  const minLeft = Math.min(...bounds.map((b) => b.rect.left));
  const maxRight = Math.max(...bounds.map((b) => b.rect.left + b.rect.width));
  const minTop = Math.min(...bounds.map((b) => b.rect.top));
  const maxBottom = Math.max(...bounds.map((b) => b.rect.top + b.rect.height));
  const centerX = (minLeft + maxRight) / 2;
  const centerY = (minTop + maxBottom) / 2;

  const changed = [];
  bounds.forEach(({ obj, rect }) => {
    if (obj._wbLocked) return;
    let dx = 0;
    let dy = 0;
    if (mode === 'left') dx = minLeft - rect.left;
    else if (mode === 'right') dx = maxRight - (rect.left + rect.width);
    else if (mode === 'center') dx = centerX - (rect.left + rect.width / 2);
    else if (mode === 'top') dy = minTop - rect.top;
    else if (mode === 'bottom') dy = maxBottom - (rect.top + rect.height);
    else if (mode === 'middle') dy = centerY - (rect.top + rect.height / 2);
    if (dx !== 0 || dy !== 0) {
      obj.set({ left: obj.left + dx, top: obj.top + dy });
      obj.setCoords?.();
      changed.push(obj);
    }
  });
  return changed;
}

/**
 * Evenly distributes 3+ objects horizontally or vertically.
 */
export function distributeObjects(objects, axis = 'horizontal') {
  if (!Array.isArray(objects) || objects.length < 3) return [];
  const items = objects.map((obj) => ({ obj, rect: obj.getBoundingRect() }));
  items.sort((a, b) => axis === 'horizontal' ? a.rect.left - b.rect.left : a.rect.top - b.rect.top);

  const first = items[0].rect;
  const last = items[items.length - 1].rect;
  const changed = [];

  if (axis === 'horizontal') {
    const startCenter = first.left + first.width / 2;
    const endCenter = last.left + last.width / 2;
    const step = (endCenter - startCenter) / (items.length - 1);
    items.forEach((item, i) => {
      if (i === 0 || i === items.length - 1 || item.obj._wbLocked) return;
      const targetCenter = startCenter + step * i;
      const dx = targetCenter - (item.rect.left + item.rect.width / 2);
      item.obj.set({ left: item.obj.left + dx });
      item.obj.setCoords?.();
      changed.push(item.obj);
    });
  } else {
    const startCenter = first.top + first.height / 2;
    const endCenter = last.top + last.height / 2;
    const step = (endCenter - startCenter) / (items.length - 1);
    items.forEach((item, i) => {
      if (i === 0 || i === items.length - 1 || item.obj._wbLocked) return;
      const targetCenter = startCenter + step * i;
      const dy = targetCenter - (item.rect.top + item.rect.height / 2);
      item.obj.set({ top: item.obj.top + dy });
      item.obj.setCoords?.();
      changed.push(item.obj);
    });
  }
  return changed;
}

/**
 * Recursively assigns fresh _wbId values to a serialized object JSON tree.
 */
export function reassignIdsDeep(serialized) {
  if (!serialized || typeof serialized !== 'object') return serialized;
  const copy = { ...serialized, _wbId: makeObjectId() };
  if (Array.isArray(copy.objects)) {
    copy.objects = copy.objects.map((child) => reassignIdsDeep(child));
  }
  return copy;
}

export const PRESET_COLORS = [
  '#0f172a', '#ffffff', '#e11d48', '#f97316',
  '#f59e0b', '#10b981', '#0ea5e9', '#2563eb',
  '#8b5cf6', '#ec4899', '#64748b'
];

export const HIGHLIGHTER_COLORS = [
  '#fef08a', '#bbf7d0', '#bae6fd', '#fbcfe8', '#fed7aa', '#ddd6fe'
];

export const STICKY_NOTE_COLORS = [
  { id: 'yellow', label: 'Yellow', bg: '#fef08a', text: '#1e293b' },
  { id: 'pink', label: 'Pink', bg: '#fbcfe8', text: '#831843' },
  { id: 'blue', label: 'Blue', bg: '#bae6fd', text: '#0c4a6e' },
  { id: 'green', label: 'Green', bg: '#bbf7d0', text: '#14532d' },
  { id: 'purple', label: 'Purple', bg: '#e9d5ff', text: '#581c87' },
  { id: 'orange', label: 'Orange', bg: '#fed7aa', text: '#7c2d12' }
];

export const STROKE_PRESETS = [
  { id: 'thin', label: 'Thin', width: 2 },
  { id: 'medium', label: 'Medium', width: 4 },
  { id: 'thick', label: 'Thick', width: 8 }
];

export const BORDER_STYLES = {
  solid: null,
  dashed: [10, 6],
  dotted: [2, 6]
};

export const FONT_FAMILIES = [
  'Inter, system-ui, sans-serif',
  'Georgia, serif',
  '"JetBrains Mono", monospace',
  '"Comic Sans MS", cursive, sans-serif'
];

export const SHAPE_TOOLS = new Set([
  'rect', 'roundrect', 'circle', 'ellipse',
  'triangle', 'diamond', 'star', 'line', 'arrow', 'double-arrow'
]);

export function makeObjectId() {
  return `wb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function ensureObjId(obj) {
  if (!obj) return null;
  if (!obj._wbId) obj._wbId = makeObjectId();
  return obj._wbId;
}

function mergeCustomPropsDeep(data, obj) {
  if (!data || !obj) return data;
  CUSTOM_PROPS.forEach((key) => {
    if (obj[key] !== undefined) data[key] = obj[key];
  });
  if (Array.isArray(data.objects) && typeof obj.getObjects === 'function') {
    const children = obj.getObjects();
    data.objects = data.objects.map((childData, i) => {
      const childObj = children[i];
      if (!childObj) return childData;
      return mergeCustomPropsDeep({ ...childData }, childObj);
    });
  }
  return data;
}

export function restoreCustomPropsDeep(obj, src) {
  if (!obj || !src) return;
  CUSTOM_PROPS.forEach((key) => {
    if (src[key] !== undefined) obj[key] = src[key];
  });
  if (Array.isArray(src.objects) && typeof obj.getObjects === 'function') {
    const children = obj.getObjects();
    children.forEach((childObj, i) => {
      if (src.objects[i]) restoreCustomPropsDeep(childObj, src.objects[i]);
    });
  }
}

export function serializeObject(obj) {
  ensureDeepIds(obj);
  const data = obj.toObject(CUSTOM_PROPS);
  return mergeCustomPropsDeep(data, obj);
}

export function hexToRgba(hex, alpha = 1) {
  if (!hex || typeof hex !== 'string') return `rgba(254, 240, 138, ${alpha})`;
  if (hex.startsWith('rgba(') || hex.startsWith('rgb(')) return hex;
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getStarPoints(cx, cy, outerR, innerR, points = 5) {
  const res = [];
  const step = Math.PI / points;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = i * step - Math.PI / 2;
    res.push({ x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) });
  }
  return res;
}

export function getDiamondPoints(w, h) {
  return [
    { x: w / 2, y: 0 },
    { x: w, y: h / 2 },
    { x: w / 2, y: h },
    { x: 0, y: h / 2 }
  ];
}

/**
 * Builds an SVG path string for a single or double-headed arrow.
 */
export function buildArrowPath(x1, y1, x2, y2, headLen = 14, doubleHeaded = false) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const rad = Math.PI / 6;

  const end1x = x2 - headLen * Math.cos(angle - rad);
  const end1y = y2 - headLen * Math.sin(angle - rad);
  const end2x = x2 - headLen * Math.cos(angle + rad);
  const end2y = y2 - headLen * Math.sin(angle + rad);

  let d = `M ${x1} ${y1} L ${x2} ${y2} M ${x2} ${y2} L ${end1x} ${end1y} M ${x2} ${y2} L ${end2x} ${end2y}`;

  if (doubleHeaded) {
    const sAngle = angle + Math.PI;
    const s1x = x1 - headLen * Math.cos(sAngle - rad);
    const s1y = y1 - headLen * Math.sin(sAngle - rad);
    const s2x = x1 - headLen * Math.cos(sAngle + rad);
    const s2y = y1 - headLen * Math.sin(sAngle + rad);
    d += ` M ${x1} ${y1} L ${s1x} ${s1y} M ${x1} ${y1} L ${s2x} ${s2y}`;
  }
  return d;
}

/**
 * Compute normalized bounding box from drag start/end (handles negative drags & Shift lock).
 */
export function computeDragBounds(start, end, lockAspect = false) {
  let dx = end.x - start.x;
  let dy = end.y - start.y;

  if (lockAspect) {
    const maxDim = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx >= 0 ? 1 : -1) * maxDim;
    dy = (dy >= 0 ? 1 : -1) * maxDim;
  }

  const left = dx >= 0 ? start.x : start.x + dx;
  const top = dy >= 0 ? start.y : start.y + dy;
  const width = Math.abs(dx);
  const height = Math.abs(dy);
  return { left, top, width, height, x2: start.x + dx, y2: start.y + dy };
}

/**
 * Creates a Fabric.js v7 shape object from a drag interaction.
 */
export function createShapeObject(tool, start, end, opts, lockAspect = false) {
  const {
    stroke = '#0f172a',
    fill = 'transparent',
    strokeWidth = 3,
    opacity = 1,
    borderStyle = 'solid'
  } = opts;

  const bounds = computeDragBounds(start, end, lockAspect);
  const w = Math.max(bounds.width, 4);
  const h = Math.max(bounds.height, 4);
  const strokeDashArray = BORDER_STYLES[borderStyle] || null;

  const common = {
    stroke,
    fill,
    strokeWidth,
    opacity,
    strokeDashArray,
    strokeUniform: true,
    _wbType: tool,
    _wbBorderStyle: borderStyle
  };

  if (tool === 'rect') {
    return new Rect({ ...common, left: bounds.left, top: bounds.top, width: w, height: h });
  }
  if (tool === 'roundrect') {
    return new Rect({ ...common, left: bounds.left, top: bounds.top, width: w, height: h, rx: Math.min(16, w / 4, h / 4), ry: Math.min(16, w / 4, h / 4) });
  }
  if (tool === 'circle') {
    const radius = Math.max(Math.min(w, h) / 2, 4);
    return new Circle({ ...common, left: bounds.left, top: bounds.top, radius });
  }
  if (tool === 'ellipse') {
    return new Ellipse({ ...common, left: bounds.left, top: bounds.top, rx: w / 2, ry: h / 2 });
  }
  if (tool === 'triangle') {
    return new Triangle({ ...common, left: bounds.left, top: bounds.top, width: w, height: h });
  }
  if (tool === 'diamond') {
    return new Polygon(getDiamondPoints(w, h), { ...common, left: bounds.left, top: bounds.top });
  }
  if (tool === 'star') {
    const outerR = Math.max(Math.min(w, h) / 2, 8);
    const innerR = outerR * 0.45;
    return new Polygon(getStarPoints(outerR, outerR, outerR, innerR, 5), { ...common, left: bounds.left, top: bounds.top });
  }
  if (tool === 'line') {
    return new Line([start.x, start.y, bounds.x2, bounds.y2], {
      stroke,
      strokeWidth,
      opacity,
      strokeDashArray,
      strokeLineCap: 'round',
      _wbType: 'line',
      _wbBorderStyle: borderStyle
    });
  }
  if (tool === 'arrow' || tool === 'double-arrow') {
    const headLen = Math.max(10, strokeWidth * 3.5);
    const d = buildArrowPath(start.x, start.y, bounds.x2, bounds.y2, headLen, tool === 'double-arrow');
    return new Path(d, {
      stroke,
      fill: 'transparent',
      strokeWidth,
      opacity,
      strokeDashArray,
      strokeLineCap: 'round',
      strokeLineJoin: 'round',
      _wbType: tool,
      _wbArrowType: tool,
      _wbBorderStyle: borderStyle
    });
  }
  return null;
}

/**
 * Creates a styled, editable sticky note object with author metadata.
 */
export function createStickyNoteObject(x, y, colorPreset, author = 'Anonymous') {
  const preset = STICKY_NOTE_COLORS.find((c) => c.id === colorPreset) || STICKY_NOTE_COLORS[0];
  const note = new IText(`Note (${author})\nType here...`, {
    left: x - 90,
    top: y - 60,
    width: 180,
    fill: preset.text,
    backgroundColor: preset.bg,
    fontSize: 16,
    padding: 16,
    fontFamily: FONT_FAMILIES[0],
    _wbType: 'sticky',
    _wbNoteColor: preset.id,
    _wbAuthor: author
  });
  ensureObjId(note);
  return note;
}

/**
 * Determine contextual category for an active Fabric object.
 */
export function getObjectCategory(obj) {
  if (!obj) return null;
  if (obj._wbType === 'sticky') return 'sticky';
  if (obj.type === 'i-text' || obj.type === 'text' || obj.type === 'textbox') return 'text';
  if (obj.type === 'path' && !obj._wbArrowType && obj._wbType !== 'arrow' && obj._wbType !== 'double-arrow') return 'drawing';
  return 'shape';
}
