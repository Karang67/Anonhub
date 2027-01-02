/**
 * @file whiteboardVersionDiff.js
 * @description Pure O(N) Map-based diff utility for comparing historical and live
 * whiteboard snapshots (Phase 5D). Never mutates either input snapshot.
 */

const COMPARE_FIELDS = [
  'left', 'top', 'width', 'height', 'angle',
  'fill', 'stroke', 'text', '_wbFrameName', '_wbLocked'
];

function signatureOf(obj) {
  if (!obj || typeof obj !== 'object') return '';
  const parts = COMPARE_FIELDS.map((k) => {
    const v = obj[k];
    if (typeof v === 'number') return `${k}:${Math.round(v * 100) / 100}`;
    return `${k}:${v ?? ''}`;
  });
  return parts.join('|');
}

function summarizeObj(obj) {
  const type = obj?._wbType || obj?.type || 'Object';
  const text = obj?._wbFrameName || obj?.text || '';
  const preview = typeof text === 'string' && text.trim()
    ? text.trim().slice(0, 48)
    : '';
  return {
    id: obj?._wbId || null,
    type: String(type),
    preview
  };
}

/**
 * Recursively collects objects keyed by _wbId along with top-level/parent metadata.
 */
function indexSnapshotObjects(objects, map, parentGroupId = null, topLevel = true) {
  if (!Array.isArray(objects)) return;
  objects.forEach((obj, idx) => {
    if (!obj || typeof obj !== 'object') return;
    const id = typeof obj._wbId === 'string' && obj._wbId.trim() ? obj._wbId : null;
    if (id && !map.has(id)) {
      map.set(id, {
        obj,
        sig: signatureOf(obj),
        stackIndex: topLevel ? idx : -1,
        parentGroupId,
        isTopLevel: topLevel
      });
    }
    if (Array.isArray(obj.objects)) {
      indexSnapshotObjects(obj.objects, map, id || parentGroupId, false);
    }
  });
}

/**
 * Compares a historical snapshot against the current live snapshot.
 * - added: present in live, absent in historical
 * - modified: present in both, with changed geometry/style/text/frame/lock
 * - deleted: present in historical, absent in live (eligible for recovery)
 */
export function computeVersionDiff(historicalSnapshot, currentSnapshot) {
  const histObjs = Array.isArray(historicalSnapshot?.objects) ? historicalSnapshot.objects : [];
  const currObjs = Array.isArray(currentSnapshot?.objects) ? currentSnapshot.objects : [];

  const histMap = new Map();
  const currMap = new Map();
  indexSnapshotObjects(histObjs, histMap, null, true);
  indexSnapshotObjects(currObjs, currMap, null, true);

  const added = [];
  const modified = [];
  const deleted = [];

  currMap.forEach((currEntry, id) => {
    const histEntry = histMap.get(id);
    if (!histEntry) {
      added.push(summarizeObj(currEntry.obj));
    } else if (histEntry.sig !== currEntry.sig) {
      modified.push(summarizeObj(currEntry.obj));
    }
  });

  histMap.forEach((histEntry, id) => {
    if (!currMap.has(id)) {
      deleted.push({
        ...summarizeObj(histEntry.obj),
        serialized: histEntry.obj,
        stackIndex: histEntry.stackIndex,
        parentGroupId: histEntry.parentGroupId,
        isTopLevel: histEntry.isTopLevel
      });
    }
  });

  return {
    added,
    modified,
    deleted,
    counts: {
      added: added.length,
      modified: modified.length,
      deleted: deleted.length
    }
  };
}
