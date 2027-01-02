/**
 * @file whiteboardUnreadStore.js
 * @description Pure localStorage helpers for whiteboard unread comment tracking (Phase 6D-3 / F-04-4).
 * Pure behavior-preserving extraction from WhiteboardCanvas.jsx.
 * Zero React hooks, zero Socket.IO listeners, zero Fabric.js dependencies.
 */

export const UNREAD_COMMENTS_VERSION = 1;
export const MAX_UNREAD_COMMENT_IDS = 200;

export function getUnreadStorageKey(roomName) {
  return `anonhub-wb-comments-unread-v1:${encodeURIComponent(String(roomName || ''))}`;
}

export function parseUnreadCommentIds(raw) {
  if (!raw || typeof raw !== 'string') return new Set();
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || parsed.v !== UNREAD_COMMENTS_VERSION || !Array.isArray(parsed.ids)) {
      return new Set();
    }
    const clean = [];
    const seen = new Set();
    for (const id of parsed.ids) {
      if (typeof id !== 'string') continue;
      const trimmed = id.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      clean.push(trimmed);
    }
    const capped = clean.length > MAX_UNREAD_COMMENT_IDS ? clean.slice(clean.length - MAX_UNREAD_COMMENT_IDS) : clean;
    return new Set(capped);
  } catch (_) {
    return new Set();
  }
}

export function loadUnreadCommentIds(roomName) {
  if (!roomName || typeof window === 'undefined') return new Set();
  try {
    return parseUnreadCommentIds(window.localStorage.getItem(getUnreadStorageKey(roomName)));
  } catch (_) {
    return new Set();
  }
}

export function saveUnreadCommentIds(roomName, idSet) {
  if (!roomName || typeof window === 'undefined') return;
  try {
    const arr = Array.from(idSet).filter((id) => typeof id === 'string' && id.trim());
    const capped = arr.length > MAX_UNREAD_COMMENT_IDS ? arr.slice(arr.length - MAX_UNREAD_COMMENT_IDS) : arr;
    window.localStorage.setItem(
      getUnreadStorageKey(roomName),
      JSON.stringify({ v: UNREAD_COMMENTS_VERSION, ids: capped, updatedAt: Date.now() })
    );
  } catch (_) {
    // Storage unavailable or quota exceeded — keep in-memory state working safely.
  }
}

export function setsEqual(a, b) {
  if (a.size !== b.size) return false;
  for (const v of a) {
    if (!b.has(v)) return false;
  }
  return true;
}
