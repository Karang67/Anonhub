/**
 * @file whiteboardComponentStore.js
 * @description Local-only, versioned browser localStorage store for Reusable Components (Phase 5F).
 * Never touches backend APIs, MongoDB, or Socket.IO. Zero private user credentials stored.
 */

export const COMPONENT_LIBRARY_KEY = 'anonhub_wb_component_library_v1';
export const COMPONENT_SCHEMA_VERSION = 1;
export const MAX_COMPONENTS = 40;
export const MAX_COMPONENT_BYTES = 180_000;
export const DEFAULT_CATEGORIES = ['General', 'Diagrams', 'UI', 'Notes', 'Frames'];

function makeComponentId() {
  return `cmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function makeFreshWbId() {
  return `wb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function getStorage(customStorage) {
  if (customStorage) return customStorage;
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch (_) {
    return null;
  }
}

function isValidEntry(entry) {
  return Boolean(
    entry &&
    typeof entry === 'object' &&
    typeof entry.id === 'string' && entry.id.trim() &&
    typeof entry.name === 'string' && entry.name.trim() &&
    Array.isArray(entry.objects) && entry.objects.length > 0
  );
}

/**
 * Generates lightweight SVG preview box descriptors from serialized Fabric objects.
 * Avoids deserializing into a Fabric canvas just to render library cards.
 */
export function buildPreviewBoxes(objects = []) {
  if (!Array.isArray(objects) || objects.length === 0) return [];
  return objects.slice(0, 40).map((o) => {
    const left = Number(o?.left) || 0;
    const top = Number(o?.top) || 0;
    const w = Math.max(8, Number(o?.width) || (Number(o?.radius) ? Number(o.radius) * 2 : 60)) * (Number(o?.scaleX) || 1);
    const h = Math.max(8, Number(o?.height) || (Number(o?.radius) ? Number(o.radius) * 2 : 40)) * (Number(o?.scaleY) || 1);
    const color = (typeof o?.fill === 'string' && o.fill !== 'transparent' ? o.fill : '') ||
      (typeof o?.backgroundColor === 'string' && o.backgroundColor ? o.backgroundColor : '') ||
      (typeof o?.stroke === 'string' && o.stroke !== 'transparent' ? o.stroke : '#64748b');
    return { left, top, width: w, height: h, color, type: o?._wbType || o?.type || 'rect' };
  });
}

function computeObjectsBounds(objects = []) {
  const boxes = buildPreviewBoxes(objects);
  if (!boxes.length) return { left: 0, top: 0, width: 100, height: 100 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  boxes.forEach((b) => {
    minX = Math.min(minX, b.left);
    minY = Math.min(minY, b.top);
    maxX = Math.max(maxX, b.left + b.width);
    maxY = Math.max(maxY, b.top + b.height);
  });
  return {
    left: Number.isFinite(minX) ? minX : 0,
    top: Number.isFinite(minY) ? minY : 0,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY)
  };
}

/**
 * Recursively replaces every _wbId in a serialized object tree with a fresh ID
 * guaranteed not to collide with `usedIds`.
 */
export function regenerateIdsAvoidingCollisions(serialized, usedIds = new Set()) {
  if (!serialized || typeof serialized !== 'object') return serialized;
  let newId = makeFreshWbId();
  let attempts = 0;
  while (usedIds.has(newId) && attempts < 20) {
    newId = `${makeFreshWbId()}_${attempts}`;
    attempts++;
  }
  usedIds.add(newId);

  const cloned = { ...serialized, _wbId: newId };
  if (Array.isArray(cloned.objects)) {
    cloned.objects = cloned.objects.map((child) => regenerateIdsAvoidingCollisions(child, usedIds));
  }
  return cloned;
}

/**
 * Prepares a saved component's serialized objects for canvas insertion:
 * - Deeply regenerates all root & nested _wbId values avoiding existingIds
 * - Preserves relative offsets & stacking order
 * - Centers the component near (targetX, targetY) with a small anti-overlap offset
 */
export function prepareObjectsForInsert(savedObjects, targetX = 240, targetY = 200, existingIds = new Set(), offsetStep = 0) {
  if (!Array.isArray(savedObjects) || savedObjects.length === 0) return [];
  const usedIds = new Set(existingIds);
  const bounds = computeObjectsBounds(savedObjects);
  const shift = (offsetStep % 5) * 20;
  const dx = targetX - (bounds.left + bounds.width / 2) + shift;
  const dy = targetY - (bounds.top + bounds.height / 2) + shift;

  return savedObjects.map((obj) => {
    const fresh = regenerateIdsAvoidingCollisions(obj, usedIds);
    fresh.left = (Number(fresh.left) || 0) + dx;
    fresh.top = (Number(fresh.top) || 0) + dy;
    return fresh;
  });
}

export function loadComponentLibrary(customStorage) {
  const storage = getStorage(customStorage);
  if (!storage) return { items: [], error: '' };
  try {
    const raw = storage.getItem(COMPONENT_LIBRARY_KEY);
    if (!raw) return { items: [], error: '' };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { items: [], error: 'Saved component library data was invalid and reset safely.' };
    }
    if (parsed.schemaVersion !== COMPONENT_SCHEMA_VERSION) {
      return { items: [], error: `Unsupported library schema version (${String(parsed.schemaVersion)}).` };
    }
    if (!Array.isArray(parsed.items)) {
      return { items: [], error: 'Saved component library format was corrupted.' };
    }
    const seenIds = new Set();
    const validItems = [];
    for (const entry of parsed.items) {
      if (!isValidEntry(entry)) continue;
      if (seenIds.has(entry.id)) continue;
      seenIds.add(entry.id);
      validItems.push(entry);
    }
    return { items: validItems, error: '' };
  } catch (_) {
    return { items: [], error: 'Could not read saved components (invalid JSON in local storage).' };
  }
}

function persistLibrary(items, customStorage) {
  const storage = getStorage(customStorage);
  if (!storage) return { ok: false, error: 'Local storage is unavailable in this browser.' };
  try {
    const payload = JSON.stringify({
      schemaVersion: COMPONENT_SCHEMA_VERSION,
      items
    });
    storage.setItem(COMPONENT_LIBRARY_KEY, payload);
    return { ok: true, items, error: '' };
  } catch (err) {
    const isQuota = err?.name === 'QuotaExceededError' || err?.code === 22 || err?.name === 'NS_ERROR_DOM_QUOTA_REACHED';
    return {
      ok: false,
      error: isQuota
        ? 'Browser localStorage quota is full. Delete an older component to save a new one.'
        : 'Failed to save component library to local storage.'
    };
  }
}

export function saveComponentEntry({ name, description = '', category = 'General', objects }, customStorage) {
  const cleanName = String(name || '').trim();
  const cleanDesc = String(description || '').trim();
  const cleanCat = String(category || 'General').trim() || 'General';

  if (!cleanName || cleanName.length > 60) {
    return { ok: false, error: 'Component name must be 1–60 characters.' };
  }
  if (cleanDesc.length > 160) {
    return { ok: false, error: 'Description must be 160 characters or fewer.' };
  }
  if (cleanCat.length > 32) {
    return { ok: false, error: 'Category must be 32 characters or fewer.' };
  }
  if (!Array.isArray(objects) || objects.length === 0) {
    return { ok: false, error: 'Select at least one valid object to save.' };
  }

  const serializedStr = JSON.stringify(objects);
  if (serializedStr.length > MAX_COMPONENT_BYTES) {
    return { ok: false, error: `Component is too large (max ${Math.round(MAX_COMPONENT_BYTES / 1000)} KB).` };
  }

  const { items } = loadComponentLibrary(customStorage);
  if (items.length >= MAX_COMPONENTS) {
    return { ok: false, error: `Component library limit (${MAX_COMPONENTS}) reached. Delete one first.` };
  }

  const now = new Date().toISOString();
  const entry = {
    id: makeComponentId(),
    name: cleanName,
    description: cleanDesc,
    category: cleanCat,
    objects: JSON.parse(serializedStr), // deep snapshot isolated from live canvas refs
    previewBoxes: buildPreviewBoxes(objects),
    createdAt: now,
    updatedAt: now,
    schemaVersion: COMPONENT_SCHEMA_VERSION
  };

  const res = persistLibrary([entry, ...items], customStorage);
  return res.ok ? { ok: true, entry, items: res.items, error: '' } : res;
}

export function updateComponentEntry(id, patch = {}, customStorage) {
  if (!id) return { ok: false, error: 'Component ID is required.' };
  const { items } = loadComponentLibrary(customStorage);
  const idx = items.findIndex((item) => item.id === id);
  if (idx < 0) return { ok: false, error: 'Component not found.' };

  const current = items[idx];
  const nextName = patch.name !== undefined ? String(patch.name).trim() : current.name;
  const nextDesc = patch.description !== undefined ? String(patch.description).trim() : current.description;
  const nextCat = patch.category !== undefined ? (String(patch.category).trim() || 'General') : current.category;

  if (!nextName || nextName.length > 60) {
    return { ok: false, error: 'Component name must be 1–60 characters.' };
  }
  if (nextDesc.length > 160) {
    return { ok: false, error: 'Description must be 160 characters or fewer.' };
  }
  if (nextCat.length > 32) {
    return { ok: false, error: 'Category must be 32 characters or fewer.' };
  }

  const updated = {
    ...current,
    name: nextName,
    description: nextDesc,
    category: nextCat,
    updatedAt: new Date().toISOString()
  };
  const nextItems = items.slice();
  nextItems[idx] = updated;
  const res = persistLibrary(nextItems, customStorage);
  return res.ok ? { ok: true, entry: updated, items: res.items, error: '' } : res;
}

export function deleteComponentEntry(id, customStorage) {
  const { items } = loadComponentLibrary(customStorage);
  const nextItems = items.filter((item) => item.id !== id);
  const res = persistLibrary(nextItems, customStorage);
  return res.ok ? { ok: true, items: res.items, error: '' } : res;
}
