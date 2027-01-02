/**
 * @file whiteboardSearch.js
 * @description Lightweight client-side search index & query helper for AnonHub Whiteboard (Phase 5C).
 * Purely read-only: never mutates Fabric objects, emits Socket.IO events, or alters snapshots.
 */

export const SEARCH_FILTER_TYPES = [
  { id: 'all', label: 'All' },
  { id: 'text', label: 'Text' },
  { id: 'sticky', label: 'Sticky' },
  { id: 'frame', label: 'Frames' },
  { id: 'label', label: 'Labels' },
  { id: 'comment', label: 'Comments' },
  { id: 'reply', label: 'Replies' }
];

const TEXT_TYPES = new Set(['i-text', 'text', 'textbox']);

/**
 * Recursively extracts searchable items from Fabric.js canvas objects and room comments.
 * Deduplicates by stable key and skips empty/whitespace-only text.
 */
export function buildSearchIndex(canvasObjects = [], comments = []) {
  const index = [];
  const seen = new Set();

  const frames = [];
  (canvasObjects || []).forEach((obj) => {
    if (obj && obj._wbType === 'frame' && !obj._wbPreview && typeof obj.getBoundingRect === 'function') {
      frames.push({
        id: obj._wbId || null,
        name: obj._wbFrameName || 'Frame',
        rect: obj.getBoundingRect()
      });
    }
  });

  const findFrameName = (rect) => {
    if (!rect || !frames.length) return null;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    for (const f of frames) {
      if (cx >= f.rect.left && cx <= f.rect.left + f.rect.width && cy >= f.rect.top && cy <= f.rect.top + f.rect.height) {
        return f.name;
      }
    }
    return null;
  };

  const pushEntry = (entry) => {
    const clean = typeof entry.text === 'string' ? entry.text.trim() : '';
    if (!clean) return;
    if (seen.has(entry.key)) return;
    seen.add(entry.key);
    index.push({
      ...entry,
      text: clean,
      lowerText: clean.toLowerCase(),
      preview: clean.length > 90 ? `${clean.slice(0, 90)}…` : clean
    });
  };

  const visitObject = (obj, parentGroup = null) => {
    if (!obj || obj._wbPreview) return;
    const objId = obj._wbId || null;
    const rect = typeof obj.getBoundingRect === 'function' ? obj.getBoundingRect() : null;
    const frameName = obj._wbType === 'frame' ? null : findFrameName(rect);

    // 1. Frame name
    if (obj._wbType === 'frame' && obj._wbFrameName) {
      pushEntry({
        key: `frame:${objId || obj._wbFrameName}`,
        id: objId,
        type: 'frame',
        text: obj._wbFrameName,
        label: 'Frame',
        parentGroupId: parentGroup?._wbId || null,
        frameName: obj._wbFrameName,
        objRef: obj
      });
    }

    // 2. Sticky note or text/textbox/IText
    const t = (obj.type || '').toLowerCase();
    if (obj._wbType === 'sticky' && typeof obj.text === 'string') {
      pushEntry({
        key: `sticky:${objId || index.length}`,
        id: objId,
        type: 'sticky',
        text: obj.text,
        label: obj._wbAuthor ? `Sticky • ${obj._wbAuthor}` : 'Sticky Note',
        parentGroupId: parentGroup?._wbId || null,
        frameName,
        objRef: obj
      });
    } else if (TEXT_TYPES.has(t) && typeof obj.text === 'string') {
      pushEntry({
        key: `text:${objId || index.length}`,
        id: objId,
        type: 'text',
        text: obj.text,
        label: 'Text',
        parentGroupId: parentGroup?._wbId || null,
        frameName,
        objRef: obj
      });
    }

    // 3. Generic object label (if present)
    const rawLabel = obj._wbLabel || (typeof obj.name === 'string' ? obj.name : '');
    if (rawLabel && obj._wbType !== 'frame') {
      pushEntry({
        key: `label:${objId || index.length}`,
        id: objId,
        type: 'label',
        text: rawLabel,
        label: 'Label',
        parentGroupId: parentGroup?._wbId || null,
        frameName,
        objRef: obj
      });
    }

    // 4. Recurse into nested groups without mutating structure
    if (typeof obj.getObjects === 'function' && (t === 'group' || obj._wbType === 'group')) {
      const children = obj.getObjects();
      if (Array.isArray(children)) {
        children.forEach((child) => visitObject(child, obj));
      }
    }
  };

  (canvasObjects || []).forEach((obj) => visitObject(obj, null));

  // 5. Comments & Replies
  (comments || []).forEach((c) => {
    if (!c || !c.id) return;
    pushEntry({
      key: `comment:${c.id}`,
      id: c.id,
      commentId: c.id,
      targetId: c.targetId || null,
      type: 'comment',
      text: c.text || '',
      label: c.author ? `Comment • ${c.author}` : 'Comment',
      x: c.x,
      y: c.y
    });

    if (Array.isArray(c.replies)) {
      c.replies.forEach((r, idx) => {
        if (!r) return;
        pushEntry({
          key: `reply:${c.id}:${r.id || idx}`,
          id: r.id || `${c.id}_r${idx}`,
          commentId: c.id,
          replyId: r.id || null,
          targetId: c.targetId || null,
          type: 'reply',
          text: r.text || '',
          label: r.author ? `Reply • ${r.author}` : 'Reply',
          x: c.x,
          y: c.y
        });
      });
    }
  });

  return index;
}

/**
 * Filters a prebuilt search index using a case-insensitive partial query and type filter.
 */
export function filterSearchIndex(index = [], query = '', typeFilter = 'all') {
  const q = (query || '').trim().toLowerCase();
  if (!q) return [];
  return index.filter((item) => {
    if (typeFilter !== 'all' && item.type !== typeFilter) return false;
    return item.lowerText.includes(q);
  });
}
