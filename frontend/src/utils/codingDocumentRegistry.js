/**
 * @file utils/codingDocumentRegistry.js
 * @description Client-side registry of Yjs Y.Doc instances keyed by immutable backend
 * document identity `${projectName}:${generation}:${fileId}` (C-04-3).
 *
 * Guarantees:
 * - Never identifies a document by path alone (path is mutable metadata).
 * - Reuses cached Y.Doc instances when switching tabs.
 * - Rename preserves the existing Y.Doc and its history.
 * - Delete / generation invalidation destroys the obsolete Y.Doc permanently.
 * - Recreating a deleted path with a new fileId always creates a fresh Y.Doc.
 */

import * as Y from 'yjs';
import { Awareness } from 'y-protocols/awareness';

export function makeDocKey(projectName, generation, fileId) {
  return `${projectName}:${generation}:${fileId}`;
}

export function makePathKey(projectName, filePath) {
  return `${projectName}::${filePath}`;
}

export function createCodingDocumentRegistry() {
  const docs = new Map();      // docKey -> entry
  const pathToKey = new Map(); // pathKey -> docKey

  function getByKey(docKey) {
    const entry = docs.get(docKey);
    return entry && entry.status === 'active' ? entry : null;
  }

  function getByPath(projectName, filePath) {
    const docKey = pathToKey.get(makePathKey(projectName, filePath));
    return docKey ? getByKey(docKey) : null;
  }

  /**
   * Returns an existing active entry for the exact immutable identity, or creates one.
   * If a different docKey previously occupied the same path, it is invalidated first.
   */
  function getOrCreate({ projectName, generation, fileId, path }) {
    const docKey = makeDocKey(projectName, generation, fileId);
    const pKey = makePathKey(projectName, path);

    const existing = docs.get(docKey);
    if (existing && existing.status === 'active') {
      if (existing.path !== path) {
        const oldPKey = makePathKey(existing.projectName, existing.path);
        if (pathToKey.get(oldPKey) === docKey) pathToKey.delete(oldPKey);
        existing.path = path;
      }
      pathToKey.set(pKey, docKey);
      return { entry: existing, created: false };
    }

    // If a stale identity previously mapped to this path, invalidate it cleanly
    const prevKeyAtPath = pathToKey.get(pKey);
    if (prevKeyAtPath && prevKeyAtPath !== docKey) {
      invalidateByKey(prevKeyAtPath);
    }

    const doc = new Y.Doc();
    const yText = doc.getText('content');
    const awareness = new Awareness(doc);
    const entry = {
      docKey,
      projectName,
      generation,
      fileId,
      path,
      doc,
      yText,
      awareness,
      synced: false,
      status: 'active',
      updateListener: null
    };

    docs.set(docKey, entry);
    pathToKey.set(pKey, docKey);
    return { entry, created: true };
  }

  function renamePath(projectName, oldPath, newPath) {
    const oldPKey = makePathKey(projectName, oldPath);
    const docKey = pathToKey.get(oldPKey);
    if (!docKey) return null;
    const entry = docs.get(docKey);
    if (!entry || entry.status !== 'active') return null;

    pathToKey.delete(oldPKey);
    entry.path = newPath;
    pathToKey.set(makePathKey(projectName, newPath), docKey);
    return entry;
  }

  function invalidateByKey(docKey) {
    const entry = docs.get(docKey);
    if (!entry) return false;
    entry.status = 'invalidated';
    if (entry.updateListener) {
      try { entry.doc.off('update', entry.updateListener); } catch (_) {}
      entry.updateListener = null;
    }
    const pKey = makePathKey(entry.projectName, entry.path);
    if (pathToKey.get(pKey) === docKey) pathToKey.delete(pKey);
    docs.delete(docKey);
    try { entry.awareness?.destroy?.(); } catch (_) {}
    try { entry.doc.destroy(); } catch (_) {}
    return true;
  }

  function invalidateByPath(projectName, filePath) {
    const docKey = pathToKey.get(makePathKey(projectName, filePath));
    if (!docKey) return false;
    return invalidateByKey(docKey);
  }

  function invalidateProject(projectName) {
    let count = 0;
    for (const [docKey, entry] of [...docs.entries()]) {
      if (entry.projectName === projectName) {
        invalidateByKey(docKey);
        count++;
      }
    }
    return count;
  }

  function destroyAll() {
    for (const docKey of [...docs.keys()]) {
      invalidateByKey(docKey);
    }
    docs.clear();
    pathToKey.clear();
  }

  return {
    getByKey,
    getByPath,
    getOrCreate,
    renamePath,
    invalidateByKey,
    invalidateByPath,
    invalidateProject,
    destroyAll,
    size: () => docs.size
  };
}
