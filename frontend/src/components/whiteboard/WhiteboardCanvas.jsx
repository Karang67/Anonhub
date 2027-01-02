/**
 * @file WhiteboardCanvas.jsx
 * @description Real-time collaborative Whiteboard component powered by Fabric.js v7 (Phase 2 + Phase 3).
 * Styled with Tailwind CSS v4. Zero license key required.
 *
 * - Incremental _wbId delta sync (add / modify / remove / reorder / batch) over Socket.IO
 * - Phase 2: Select, Hand, Pencil, Pen, Highlighter, Object Eraser, Text, 10 Shapes/Arrows, Sticky Notes
 * - Phase 3: Copy/Cut/Paste/Duplicate, Multi-select, Group/Ungroup, Lock/Unlock, Layering,
 *   Align/Distribute, Zoom (10%-500%) & Pan (Space+drag, wheel zoom, fit), Minimap,
 *   Grid & Snap-to-Grid (CSS-only, never synced), Right-click Context Menu
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Canvas, PencilBrush, IText, Group, ActiveSelection, FabricImage, loadSVGFromString, util } from 'fabric';
import DOMPurify from 'dompurify';
import { Users, Eye, EyeOff, MessageSquare } from 'lucide-react';
import { initSocket } from '../../services/socket';
import WhiteboardToolbar from './WhiteboardToolbar';
import WhiteboardPropertiesPanel from './WhiteboardPropertiesPanel';
import WhiteboardNavigationBar from './WhiteboardNavigationBar';
import WhiteboardMinimap from './WhiteboardMinimap';
import WhiteboardContextMenu from './WhiteboardContextMenu';
import WhiteboardTemplatesModal from './WhiteboardTemplatesModal';
import WhiteboardFramesPanel from './WhiteboardFramesPanel';
import WhiteboardCommentsPanel from './WhiteboardCommentsPanel';
import WhiteboardPollsPanel from './WhiteboardPollsPanel';
import WhiteboardCreatePollModal from './WhiteboardCreatePollModal';
import WhiteboardExportModal from './WhiteboardExportModal';
import WhiteboardPresentationHUD from './WhiteboardPresentationHUD';
import WhiteboardSearchModal from './WhiteboardSearchModal';
import WhiteboardVersionHistoryPanel from './WhiteboardVersionHistoryPanel';
import WhiteboardCheckpointModal from './WhiteboardCheckpointModal';
import WhiteboardVersionPreviewModal from './WhiteboardVersionPreviewModal';
import WhiteboardActivityPanel from './WhiteboardActivityPanel';
import WhiteboardComponentLibrary from './WhiteboardComponentLibrary';
import WhiteboardSaveComponentModal from './WhiteboardSaveComponentModal';
import WhiteboardLaserOverlay, { LASER_TRAIL_MAX_POINTS, LASER_TRAIL_TTL_MS } from './WhiteboardLaserOverlay';
import WhiteboardReactionsOverlay, { WB_REACTIONS, REACTION_TTL_MS, MAX_VISIBLE_REACTIONS } from './WhiteboardReactionsOverlay';
import {
  MAX_UNREAD_COMMENT_IDS,
  getUnreadStorageKey,
  parseUnreadCommentIds,
  loadUnreadCommentIds,
  saveUnreadCommentIds,
  setsEqual
} from './whiteboardUnreadStore';
import WhiteboardTimerWidget from './WhiteboardTimerWidget';
import {
  loadComponentLibrary,
  saveComponentEntry,
  updateComponentEntry,
  deleteComponentEntry,
  prepareObjectsForInsert
} from './whiteboardComponentStore';
import { buildSearchIndex, filterSearchIndex } from './whiteboardSearch';
import {
  CUSTOM_PROPS,
  SHAPE_TOOLS,
  MIN_ZOOM,
  MAX_ZOOM,
  FRAME_BG_PRESETS,
  snapValue,
  ensureObjId,
  ensureDeepIds,
  serializeObject,
  restoreCustomPropsDeep,
  reassignIdsDeep,
  applyLockState,
  alignObjects,
  distributeObjects,
  hexToRgba,
  createShapeObject,
  createStickyNoteObject,
  createFrameObject,
  getBoardBounds
} from './whiteboardHelpers';

function getAnonAuthorToken() {
  try {
    let tok = sessionStorage.getItem('anonhub-wb-author-token');
    if (!tok) {
      tok = `tok_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
      sessionStorage.setItem('anonhub-wb-author-token', tok);
    }
    return tok;
  } catch (_) {
    return `tok_${Math.random().toString(36).slice(2, 12)}`;
  }
}

function isCommentsPanelActivelyViewed(showComments, isPresenting) {
  if (!showComments || isPresenting) return false;
  if (typeof document === 'undefined') return false;
  if (document.visibilityState !== 'visible') return false;
  if (typeof document.hasFocus === 'function' && !document.hasFocus()) return false;
  return true;
}

const DARK_THEMES = new Set(['dark', 'dracula', 'cyberpunk', 'ocean', 'midnight']);

function isDarkThemeActive() {
  return DARK_THEMES.has(document.documentElement.getAttribute('data-theme') || 'modern');
}

function isValidFabricSnapshot(parsed) {
  return Boolean(parsed && typeof parsed === 'object' && Array.isArray(parsed.objects));
}

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function applyLayerOrder(canvas, obj, order) {
  if (!canvas || !obj) return;
  if (order === 'front') canvas.bringObjectToFront(obj);
  else if (order === 'back') canvas.sendObjectToBack(obj);
  else if (order === 'forward') canvas.bringObjectForward(obj);
  else if (order === 'backward') canvas.sendObjectBackwards(obj);
}

export default function WhiteboardCanvas({
  roomName,
  socket,
  currentUser,
  onRosterUpdate,
  onEditorMount,
  readOnly = false,
  height = '100%'
}) {
  const containerRef = useRef(null);
  const canvasElRef = useRef(null);
  const fabricRef = useRef(null);
  const fallbackSocketRef = useRef(null);

  const activeSocket = socket || fallbackSocketRef.current || (fallbackSocketRef.current = initSocket());

  const [isConnected, setIsConnected] = useState(false);
  const [saveIndicator, setSaveIndicator] = useState('Saved');
  const [activeTool, setActiveTool] = useState('pencil');
  const [strokeColor, setStrokeColor] = useState(() => (isDarkThemeActive() ? '#ffffff' : '#0f172a'));
  const [fillColor, setFillColor] = useState('transparent');
  const [brushSize, setBrushSize] = useState(3);
  const [opacity, setOpacity] = useState(1);
  const [stickyColor, setStickyColor] = useState('yellow');
  const [recentColors, setRecentColors] = useState([]);
  const [isDark, setIsDark] = useState(() => isDarkThemeActive());
  const [remoteCursors, setRemoteCursors] = useState({});
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [selectedObj, setSelectedObj] = useState(null);
  const [selectionCount, setSelectionCount] = useState(0);
  const [, setPropTick] = useState(0);

  // Phase 3 navigation & UI state (strictly local — never broadcast!)
  const [zoom, setZoom] = useState(1);
  const [vpt, setVpt] = useState([1, 0, 0, 1, 0, 0]);
  const [showGrid, setShowGrid] = useState(false);
  const [gridSize, setGridSize] = useState(20);
  const [snapToGrid, setSnapToGrid] = useState(false);
  const [showMinimap, setShowMinimap] = useState(false);
  const [minimapBoxes, setMinimapBoxes] = useState([]);
  const [contextMenu, setContextMenu] = useState(null);
  const [showProps, setShowProps] = useState(true);

  // Phase 4 collaboration, organization & productivity state
  const [roster, setRoster] = useState([]);
  const [showRoster, setShowRoster] = useState(false);
  const [followingUserId, setFollowingUserId] = useState(null);
  const [frames, setFrames] = useState([]);
  const [showFrames, setShowFrames] = useState(false);
  const [comments, setComments] = useState([]);
  const [showComments, setShowComments] = useState(false);
  const [commentError, setCommentError] = useState('');
  const commentErrorTimerRef = useRef(null);
  const [ownCommentIds, setOwnCommentIds] = useState(() => new Set());
  const [ownReplyIds, setOwnReplyIds] = useState(() => new Set());
  const [unreadCommentIds, setUnreadCommentIds] = useState(() => loadUnreadCommentIds(roomName));
  // Phase 6E Collaborative Polls state
  const [polls, setPolls] = useState([]);
  const [showPolls, setShowPolls] = useState(false);
  const [showCreatePoll, setShowCreatePoll] = useState(false);
  const [pollsLoading, setPollsLoading] = useState(false);
  const [pollsError, setPollsError] = useState('');
  const [myPollVotes, setMyPollVotes] = useState(() => new Map());
  const [ownPollIds, setOwnPollIds] = useState(() => new Set());
  const lastPollActionRef = useRef(null);
  // Phase 6F-2 Ephemeral Emoji Reactions & Hand Raise
  const [reactions, setReactions] = useState([]);
  const [raisedHands, setRaisedHands] = useState([]);
  const reactionTimersRef = useRef(new Map());
  const mySocketIdRef = useRef(null);
  // Phase 6G-2 Live Presentation Spotlight & Follow Presenter
  const [remotePresentation, setRemotePresentation] = useState(null);
  const [spotlightError, setSpotlightError] = useState('');
  const [followingPresenter, setFollowingPresenter] = useState(false);
  const remotePresentationRef = useRef(null);
  const followingPresenterRef = useRef(false);
  useEffect(() => { remotePresentationRef.current = remotePresentation; }, [remotePresentation]);
  useEffect(() => { followingPresenterRef.current = followingPresenter; }, [followingPresenter]);
  useEffect(() => {
    setRemotePresentation(null);
    setSpotlightError('');
    setFollowingPresenter(false);
    setCommentError('');
    if (commentErrorTimerRef.current) {
      clearTimeout(commentErrorTimerRef.current);
      commentErrorTimerRef.current = null;
    }
  }, [roomName]);
  const commentsRef = useRef([]);
  const showCommentsRef = useRef(false);
  const ownCommentIdsRef = useRef(new Set());
  const ownReplyIdsRef = useRef(new Set());
  const unreadCommentIdsRef = useRef(unreadCommentIds);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [isPresenting, setIsPresenting] = useState(false);
  const [presentationIdx, setPresentationIdx] = useState(0);

  // Phase 5C client-side Smart Board Search (strictly local, zero persistence/socket events)
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchTypeFilter, setSearchTypeFilter] = useState('all');
  const [searchResults, setSearchResults] = useState([]);
  const [searchActiveIdx, setSearchActiveIdx] = useState(0);
  const [searchStatus, setSearchStatus] = useState('');
  const [searchHighlightRect, setSearchHighlightRect] = useState(null);
  const [highlightedCommentId, setHighlightedCommentId] = useState(null);
  const [highlightedReplyId, setHighlightedReplyId] = useState(null);
  const [searchIndexTick, setSearchIndexTick] = useState(0);
  const searchIndexRef = useRef([]);
  const searchDebounceRef = useRef(null);
  const showSearchRef = useRef(false);
  const highlightedTargetIdRef = useRef(null);
  const authorTokenRef = useRef(getAnonAuthorToken());

  // Phase 6D-3: keep unread comment refs synchronized & handle room switching
  useEffect(() => { commentsRef.current = comments; }, [comments]);
  useEffect(() => { showCommentsRef.current = showComments; }, [showComments]);
  useEffect(() => { isPresentingRef.current = isPresenting; }, [isPresenting]);
  useEffect(() => { ownCommentIdsRef.current = ownCommentIds; }, [ownCommentIds]);
  useEffect(() => { ownReplyIdsRef.current = ownReplyIds; }, [ownReplyIds]);
  useEffect(() => { unreadCommentIdsRef.current = unreadCommentIds; }, [unreadCommentIds]);

  useEffect(() => {
    const loaded = loadUnreadCommentIds(roomName);
    unreadCommentIdsRef.current = loaded;
    setUnreadCommentIds(loaded);
  }, [roomName]);

  // Phase 6D-3: mark loaded comments read when panel is genuinely open, visible, and focused
  useEffect(() => {
    const evaluateMarkRead = () => {
      if (!isCommentsPanelActivelyViewed(showCommentsRef.current, isPresentingRef.current)) return;
      if (unreadCommentIdsRef.current.size === 0) return;
      const loadedIds = new Set(commentsRef.current.map((c) => c?.id).filter(Boolean));
      const next = new Set();
      let changed = false;
      for (const id of unreadCommentIdsRef.current) {
        if (loadedIds.has(id)) changed = true;
        else next.add(id);
      }
      if (!changed) return;
      unreadCommentIdsRef.current = next;
      setUnreadCommentIds(next);
      saveUnreadCommentIds(roomName, next);
    };

    evaluateMarkRead();
    document.addEventListener('visibilitychange', evaluateMarkRead);
    window.addEventListener('focus', evaluateMarkRead);
    window.addEventListener('blur', evaluateMarkRead);
    return () => {
      document.removeEventListener('visibilitychange', evaluateMarkRead);
      window.removeEventListener('focus', evaluateMarkRead);
      window.removeEventListener('blur', evaluateMarkRead);
    };
  }, [showComments, isPresenting, comments, roomName]);

  // Phase 6D-3: cross-tab localStorage sync (same room, zero write-back loops)
  useEffect(() => {
    if (!roomName || typeof window === 'undefined') return undefined;
    const expectedKey = getUnreadStorageKey(roomName);
    const onStorage = (e) => {
      if (e.key !== expectedKey) return;
      const incoming = e.newValue === null ? new Set() : parseUnreadCommentIds(e.newValue);
      if (setsEqual(incoming, unreadCommentIdsRef.current)) return;
      unreadCommentIdsRef.current = incoming;
      setUnreadCommentIds(incoming);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [roomName]);

  // Phase 5D Version History, Checkpoints & Recovery state
  const [boardRevision, setBoardRevision] = useState(0);
  const boardRevisionRef = useRef(0);
  const [showHistory, setShowHistory] = useState(false);
  const [historyItems, setHistoryItems] = useState([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyFilter, setHistoryFilter] = useState('all');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [showCheckpointModal, setShowCheckpointModal] = useState(false);
  const [checkpointSaving, setCheckpointSaving] = useState(false);
  const [checkpointError, setCheckpointError] = useState('');
  const [previewVersion, setPreviewVersion] = useState(null);
  const [previewSnapshot, setPreviewSnapshot] = useState('');
  const [previewLiveSnapshot, setPreviewLiveSnapshot] = useState('');

  // Phase 5E Activity History state (shared read-only server timeline)
  const [showActivity, setShowActivity] = useState(false);
  const [activityItems, setActivityItems] = useState([]);
  const [activityHasMore, setActivityHasMore] = useState(false);
  const [activityCursor, setActivityCursor] = useState(null);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState('');
  const [activityCategory, setActivityCategory] = useState('all');
  const [activityActor, setActivityActor] = useState('');
  const [activitySearch, setActivitySearch] = useState('');
  const activityAppendRef = useRef(false);
  const activitySearchTimerRef = useRef(null);
  const showActivityRef = useRef(false);
  useEffect(() => { showActivityRef.current = showActivity; }, [showActivity]);

  // Phase 5F Reusable Component Library (100% browser localStorage — never synced)
  const [showComponents, setShowComponents] = useState(false);
  const [componentItems, setComponentItems] = useState(() => loadComponentLibrary().items);
  const [componentStorageError, setComponentStorageError] = useState(() => loadComponentLibrary().error);
  const [showSaveComponent, setShowSaveComponent] = useState(false);
  const [saveComponentError, setSaveComponentError] = useState('');
  const componentInsertStepRef = useRef(0);

  // Phase 6B Ephemeral Collaborative Laser Pointer (never persisted)
  const [remoteLasers, setRemoteLasers] = useState({});
  const lastLaserEmitRef = useRef(0);
  const lastLaserPtRef = useRef(null);
  const laserCleanupTimerRef = useRef(null);

  const handleToggleComponents = useCallback(() => {
    setShowComponents((prev) => {
      const next = !prev;
      if (next) {
        const loaded = loadComponentLibrary();
        setComponentItems(loaded.items);
        setComponentStorageError(loaded.error);
        setShowFrames(false);
        setShowComments(false);
        setShowHistory(false);
        setShowActivity(false);
        setShowPolls(false);
      }
      return next;
    });
  }, []);

  const handleSaveComponent = useCallback(({ name, description, category }) => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const active = canvas.getActiveObject();
    const rawTargets = !active
      ? []
      : active.type === 'activeSelection'
        ? active.getObjects().slice()
        : [active];
    const eligible = rawTargets.filter((o) => o && !o._wbPreview);
    if (!eligible.length) {
      setSaveComponentError('Select at least one valid object to save.');
      return;
    }
    // Preserve internal stacking order without modifying live canvas or selection
    const allObjs = canvas.getObjects();
    eligible.sort((a, b) => allObjs.indexOf(a) - allObjs.indexOf(b));
    const serialized = eligible.map((o) => serializeObject(o));

    const res = saveComponentEntry({ name, description, category, objects: serialized });
    if (!res.ok) {
      setSaveComponentError(res.error);
      return;
    }
    setComponentItems(res.items);
    setComponentStorageError('');
    setSaveComponentError('');
    setShowSaveComponent(false);
    setShowComponents(true);
    setShowFrames(false);
    setShowComments(false);
    setShowHistory(false);
    setShowActivity(false);
  }, []);

  const handleUpdateComponent = useCallback((id, patch) => {
    const res = updateComponentEntry(id, patch);
    if (res.ok) {
      setComponentItems(res.items);
      setComponentStorageError('');
    }
    return res;
  }, []);

  const handleDeleteComponent = useCallback((id) => {
    const res = deleteComponentEntry(id);
    if (res.ok) {
      setComponentItems(res.items);
      setComponentStorageError('');
    } else {
      setComponentStorageError(res.error);
    }
  }, []);

  const handleRequestActivity = useCallback(({ category = 'all', actorName = '', search = '', cursor = null } = {}) => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName) return;
    activityAppendRef.current = Boolean(cursor);
    setActivityLoading(true);
    setActivityError('');
    sock.emit('whiteboard-activity-list', {
      roomName,
      category: category === 'all' ? undefined : category,
      actorName: actorName || undefined,
      search: search.trim() || undefined,
      cursor: cursor || undefined,
      limit: 30
    });
  }, [roomName]);

  const handleToggleActivity = useCallback(() => {
    setShowActivity((prev) => {
      const next = !prev;
      if (next) {
        setShowFrames(false);
        setShowComments(false);
        setShowHistory(false);
        setShowComponents(false);
        setShowPolls(false);
        handleRequestActivity({ category: activityCategory, actorName: activityActor, search: activitySearch });
      }
      return next;
    });
  }, [handleRequestActivity, activityCategory, activityActor, activitySearch]);

  const handleTogglePolls = useCallback(() => {
    setShowPolls((prev) => {
      const next = !prev;
      if (next) {
        setShowFrames(false);
        setShowComments(false);
        setShowHistory(false);
        setShowActivity(false);
        setShowPolls(false);
        setShowComponents(false);
        setPollsError('');
        const sock = socketRef.current;
        if (sock?.connected && roomName) {
          setPollsLoading(true);
          sock.emit('whiteboard-poll-get', { roomName });
        }
      }
      return next;
    });
  }, [roomName]);

  const handlePollCreate = useCallback(({ question, options, allowMultiple, expiresInMs }) => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName) return;
    setPollsError('');
    lastPollActionRef.current = { type: 'create' };
    sock.emit('whiteboard-poll-create', { roomName, question, options, allowMultiple, expiresInMs });
  }, [roomName]);

  const handlePollVote = useCallback((pollId, optionIds) => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName || !pollId || !Array.isArray(optionIds) || !optionIds.length) return;
    setPollsError('');
    setMyPollVotes((prev) => {
      const next = new Map(prev);
      next.set(pollId, optionIds);
      return next;
    });
    sock.emit('whiteboard-poll-vote', { roomName, pollId, optionIds });
  }, [roomName]);

  const handlePollSetStatus = useCallback((pollId, status) => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName || !pollId) return;
    setPollsError('');
    sock.emit('whiteboard-poll-set-status', { roomName, pollId, status });
  }, [roomName]);

  const handlePollDelete = useCallback((pollId) => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName || !pollId) return;
    setPollsError('');
    sock.emit('whiteboard-poll-delete', { roomName, pollId });
  }, [roomName]);

  const appendReaction = useCallback((rxn) => {
    if (!rxn?.id || !rxn?.reaction) return;
    setReactions((prev) => {
      if (prev.some((r) => r.id === rxn.id)) return prev;
      const next = [...prev, rxn];
      return next.length > MAX_VISIBLE_REACTIONS ? next.slice(next.length - MAX_VISIBLE_REACTIONS) : next;
    });
    if (!reactionTimersRef.current.has(rxn.id)) {
      const t = setTimeout(() => {
        reactionTimersRef.current.delete(rxn.id);
        setReactions((prev) => prev.filter((r) => r.id !== rxn.id));
      }, REACTION_TTL_MS);
      reactionTimersRef.current.set(rxn.id, t);
    }
  }, []);

  const handleSendReaction = useCallback((emoji) => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName || !WB_REACTIONS.includes(emoji)) return;
    sock.emit('whiteboard-reaction', { roomName, reaction: emoji });
    // Show local feedback immediately (server broadcasts to other room peers only)
    appendReaction({
      id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      reaction: emoji,
      username: currentUserRef.current?.username || 'You',
      color: currentUserRef.current?.color || '#2563EB'
    });
  }, [roomName, appendReaction]);

  const handleToggleHandRaise = useCallback(() => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName) return;
    const myId = mySocketIdRef.current || sock.id;
    const currentlyRaised = raisedHands.some((h) => h.userId === myId);
    sock.emit('whiteboard-hand-raise', { roomName, raised: !currentlyRaised });
  }, [roomName, raisedHands]);

  useEffect(() => {
    if (!showActivity) return;
    if (activitySearchTimerRef.current) clearTimeout(activitySearchTimerRef.current);
    activitySearchTimerRef.current = setTimeout(() => {
      handleRequestActivity({ category: activityCategory, actorName: activityActor, search: activitySearch });
    }, 220);
    return () => {
      if (activitySearchTimerRef.current) clearTimeout(activitySearchTimerRef.current);
    };
  }, [activitySearch]);
  const showHistoryRef = useRef(false);
  const historyFilterRef = useRef('all');
  const historyAppendRef = useRef(false);
  useEffect(() => { showHistoryRef.current = showHistory; }, [showHistory]);
  useEffect(() => { historyFilterRef.current = historyFilter; }, [historyFilter]);

  const handleRequestVersions = useCallback((nextFilter = historyFilterRef.current, skip = 0) => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName) return;
    historyAppendRef.current = skip > 0;
    setHistoryLoading(true);
    setHistoryError('');
    sock.emit('whiteboard-version-list', {
      roomName,
      versionType: nextFilter === 'all' ? undefined : nextFilter,
      limit: 20,
      skip
    });
  }, [roomName]);

  const handleToggleHistory = useCallback(() => {
    setShowHistory((prev) => {
      const next = !prev;
      if (next) {
        setShowFrames(false);
        setShowComments(false);
        setShowActivity(false);
        setShowComponents(false);
        setShowPolls(false);
        handleRequestVersions(historyFilterRef.current, 0);
      }
      return next;
    });
  }, [handleRequestVersions]);

  const handleSaveCheckpoint = useCallback(({ label, description }) => {
    const sock = socketRef.current;
    const canvas = fabricRef.current;
    if (!sock?.connected || !canvas || !roomName) return;
    setCheckpointSaving(true);
    setCheckpointError('');
    try {
      canvas.getObjects().forEach((o) => ensureDeepIds(o));
      const snapshot = JSON.stringify(canvas.toJSON(CUSTOM_PROPS));
      sock.emit('whiteboard-version-save', { roomName, label, description, snapshot });
    } catch (_) {
      setCheckpointSaving(false);
      setCheckpointError('Failed to serialize board snapshot.');
    }
  }, [roomName]);

  const handlePreviewVersion = useCallback((version) => {
    const sock = socketRef.current;
    if (!sock?.connected || !version?.versionId || !roomName) return;
    sock.emit('whiteboard-version-get', { roomName, versionId: version.versionId });
  }, [roomName]);

  const handleRestoreVersion = useCallback((version) => {
    const sock = socketRef.current;
    if (!sock?.connected || !version?.versionId || !roomName) return;
    const name = version.label || `Version #${version.sequenceNumber}`;
    if (!window.confirm(`Restore "${name}" for all collaborators? Your current board will be auto-saved as a "Before Restore" safety snapshot first.`)) return;
    sock.emit('whiteboard-version-restore', {
      roomName,
      versionId: version.versionId,
      expectedRevision: boardRevisionRef.current
    });
  }, [roomName]);
  const fileInputRef = useRef(null);
  const followingRef = useRef(null);
  const isApplyingFollowRef = useRef(false);
  const isPresentingRef = useRef(false);
  const lastViewportEmitRef = useRef(0);
  const prePresentVptRef = useRef(null);

  const historyRef = useRef([]);
  const historyIdxRef = useRef(-1);
  const restoringCountRef = useRef(0);
  const isRestoring = () => restoringCountRef.current > 0;
  const cursorTimersRef = useRef(new Map());
  const saveTimerRef = useRef(null);
  const snapshotDebounceRef = useRef(null);
  const clipboardRef = useRef([]);
  const lastPointerSceneRef = useRef({ x: 200, y: 200 });
  const spaceHeldRef = useRef(false);

  const activeToolRef = useRef(activeTool);
  const strokeColorRef = useRef(strokeColor);
  const fillColorRef = useRef(fillColor);
  const brushSizeRef = useRef(brushSize);
  const opacityRef = useRef(opacity);
  const stickyColorRef = useRef(stickyColor);
  const readOnlyRef = useRef(readOnly);
  const isDarkRef = useRef(isDark);
  const socketRef = useRef(activeSocket);
  const currentUserRef = useRef(currentUser);
  const snapRef = useRef(snapToGrid);
  const gridSizeRef = useRef(gridSize);
  const showMinimapRef = useRef(showMinimap);

  const dragStartRef = useRef(null);
  const previewObjRef = useRef(null);
  const isErasingRef = useRef(false);
  const isPanningRef = useRef(false);
  const lastPanPosRef = useRef(null);

  useEffect(() => { activeToolRef.current = activeTool; }, [activeTool]);
  useEffect(() => { strokeColorRef.current = strokeColor; }, [strokeColor]);
  useEffect(() => { fillColorRef.current = fillColor; }, [fillColor]);
  useEffect(() => { brushSizeRef.current = brushSize; }, [brushSize]);
  useEffect(() => { opacityRef.current = opacity; }, [opacity]);
  useEffect(() => { stickyColorRef.current = stickyColor; }, [stickyColor]);
  useEffect(() => { readOnlyRef.current = readOnly; }, [readOnly]);
  useEffect(() => { isDarkRef.current = isDark; }, [isDark]);
  useEffect(() => { socketRef.current = activeSocket; }, [activeSocket]);
  useEffect(() => { currentUserRef.current = currentUser; }, [currentUser]);
  useEffect(() => { snapRef.current = snapToGrid; }, [snapToGrid]);
  useEffect(() => { gridSizeRef.current = gridSize; }, [gridSize]);
  useEffect(() => { showMinimapRef.current = showMinimap; }, [showMinimap]);
  useEffect(() => { followingRef.current = followingUserId; }, [followingUserId]);
  useEffect(() => { isPresentingRef.current = isPresenting; }, [isPresenting]);
  useEffect(() => { showSearchRef.current = showSearch; }, [showSearch]);

  const bumpSearchIndex = useCallback(() => {
    if (showSearchRef.current) setSearchIndexTick((t) => t + 1);
  }, []);

  const clearSearchHighlight = useCallback(() => {
    highlightedTargetIdRef.current = null;
    setSearchHighlightRect(null);
    setHighlightedCommentId(null);
    setHighlightedReplyId(null);
  }, []);

  const handleCloseSearch = useCallback(() => {
    setShowSearch(false);
    setSearchStatus('');
    clearSearchHighlight();
  }, [clearSearchHighlight]);

  const resolveObjByIdDeep = useCallback((objects, targetId) => {
    if (!targetId || !Array.isArray(objects)) return null;
    for (const obj of objects) {
      if (!obj || obj._wbPreview) continue;
      if (obj._wbId === targetId) return obj;
      if (typeof obj.getObjects === 'function') {
        const found = resolveObjByIdDeep(obj.getObjects(), targetId);
        if (found) return found;
      }
    }
    return null;
  }, []);

  const emitViewportIfActive = useCallback((canvas) => {
    if (!canvas || isApplyingFollowRef.current || isPresentingRef.current) return;
    const sock = socketRef.current;
    if (!sock || !sock.connected || !roomName) return;
    const now = Date.now();
    if (now - lastViewportEmitRef.current < 80) return;
    lastViewportEmitRef.current = now;
    const t = canvas.viewportTransform;
    if (!t) return;
    const z = t[0] || 1;
    const centerX = (canvas.getWidth() / 2 - t[4]) / z;
    const centerY = (canvas.getHeight() / 2 - t[5]) / z;
    sock.emit('whiteboard-viewport', { roomName, centerX, centerY, zoom: z });
  }, [roomName]);

  const cancelFollow = useCallback(() => {
    if (followingRef.current) {
      followingRef.current = null;
      setFollowingUserId(null);
    }
    if (followingPresenterRef.current) {
      followingPresenterRef.current = false;
      setFollowingPresenter(false);
    }
  }, []);

  const syncViewportState = useCallback((canvas, isManual = false) => {
    if (!canvas) return;
    const t = canvas.viewportTransform;
    if (t) {
      setZoom(t[0]);
      setVpt([t[0], t[1], t[2], t[3], t[4], t[5]]);
    }
    if (isManual) {
      cancelFollow();
      emitViewportIfActive(canvas);
    }
  }, [cancelFollow, emitViewportIfActive]);

  const focusSearchResult = useCallback((item, idx) => {
    const canvas = fabricRef.current;
    if (!canvas || !item) return;
    setSearchActiveIdx(idx);
    setSearchStatus('');
    clearSearchHighlight();

    if (item.type === 'comment' || item.type === 'reply') {
      setShowComments(true);
      setShowFrames(false);
      setHighlightedCommentId(item.commentId || item.id);
      setHighlightedReplyId(item.type === 'reply' ? (item.replyId || item.id) : null);
      const target = item.targetId ? resolveObjByIdDeep(canvas.getObjects(), item.targetId) : null;
      const r = target && typeof target.getBoundingRect === 'function' ? target.getBoundingRect() : null;
      const tx = r ? r.left + r.width / 2 : item.x;
      const ty = r ? r.top + r.height / 2 : item.y;
      if (Number.isFinite(tx) && Number.isFinite(ty)) {
        const z = canvas.getZoom() || 1;
        const t = canvas.viewportTransform;
        t[4] = canvas.getWidth() / 2 - tx * z;
        t[5] = canvas.getHeight() / 2 - ty * z;
        canvas.setViewportTransform(t);
        canvas.requestRenderAll();
        syncViewportState(canvas, true);
      }
      if (r) {
        highlightedTargetIdRef.current = item.targetId || null;
        setSearchHighlightRect({ left: r.left, top: r.top, width: r.width, height: r.height });
      }
      return;
    }

    const liveObj = (item.id && resolveObjByIdDeep(canvas.getObjects(), item.id)) ||
      (canvas.getObjects().includes(item.objRef) ? item.objRef : null);
    if (!liveObj) {
      setSearchStatus('This object was removed from the board. Refreshing results…');
      setSearchIndexTick((t) => t + 1);
      return;
    }

    const r = liveObj.getBoundingRect();
    const cw = canvas.getWidth();
    const ch = canvas.getHeight();
    let z = canvas.getZoom() || 1;
    // Keep current zoom when reasonable; gently fit only if object exceeds viewport
    if (r.width * z > cw * 0.88 || r.height * z > ch * 0.88) {
      z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min((cw * 0.8) / Math.max(1, r.width), (ch * 0.8) / Math.max(1, r.height))));
    }
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    canvas.setViewportTransform([z, 0, 0, z, cw / 2 - cx * z, ch / 2 - cy * z]);
    canvas.requestRenderAll();
    syncViewportState(canvas, true);
    highlightedTargetIdRef.current = liveObj._wbId || null;
    setSearchHighlightRect({ left: r.left, top: r.top, width: r.width, height: r.height });
  }, [clearSearchHighlight, resolveObjByIdDeep, syncViewportState]);

  // Rebuild search index only when search is open and board/comments change
  useEffect(() => {
    if (!showSearch || !fabricRef.current) return;
    const objs = fabricRef.current.getObjects();
    searchIndexRef.current = buildSearchIndex(objs, comments);
    const filtered = filterSearchIndex(searchIndexRef.current, searchQuery, searchTypeFilter);
    setSearchResults(filtered);

    // Keep highlight synced to moved/modified object, or clear if deleted
    if (highlightedTargetIdRef.current) {
      const liveTarget = resolveObjByIdDeep(objs, highlightedTargetIdRef.current);
      if (!liveTarget) {
        highlightedTargetIdRef.current = null;
        setSearchHighlightRect(null);
        setSearchStatus('Highlighted object was removed from the board.');
      } else {
        const nr = liveTarget.getBoundingRect();
        setSearchHighlightRect({ left: nr.left, top: nr.top, width: nr.width, height: nr.height });
      }
    }

    if (filtered.length === 0) {
      setSearchActiveIdx(0);
      clearSearchHighlight();
    } else if (searchActiveIdx >= filtered.length) {
      setSearchActiveIdx(0);
    }
  }, [showSearch, comments, searchIndexTick]);

  // Debounced query/filter execution (120ms) against cached index
  useEffect(() => {
    if (!showSearch) return;
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      const filtered = filterSearchIndex(searchIndexRef.current, searchQuery, searchTypeFilter);
      setSearchResults(filtered);
      setSearchActiveIdx(0);
      setSearchStatus('');
      if (filtered.length === 0) clearSearchHighlight();
    }, 120);
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, [showSearch, searchQuery, searchTypeFilter, clearSearchHighlight]);

  const refreshFramesList = useCallback((canvas) => {
    if (!canvas) return;
    const list = canvas.getObjects()
      .filter((o) => o._wbType === 'frame' && !o._wbPreview)
      .map((o, idx) => {
        const r = o.getBoundingRect();
        return {
          id: ensureObjId(o),
          name: o._wbFrameName || `Frame ${idx + 1}`,
          bg: o._wbFrameBg || o.fill || 'rgba(241,245,249,0.55)',
          order: typeof o._wbFrameOrder === 'number' ? o._wbFrameOrder : idx,
          left: o.left || 0,
          top: o.top || 0,
          width: r.width,
          height: r.height
        };
      })
      .sort((a, b) => a.order - b.order);
    setFrames(list);
  }, []);

  const handleStrokeColorChange = useCallback((color) => {
    setStrokeColor(color);
    setRecentColors((prev) => [color, ...prev.filter((c) => c !== color)].slice(0, 6));
  }, []);

  const refreshMinimap = useCallback((canvas) => {
    if (!canvas || !showMinimapRef.current) return;
    const boxes = canvas.getObjects()
      .filter((o) => !o._wbPreview)
      .slice(0, 200)
      .map((o) => {
        const r = o.getBoundingRect();
        return {
          id: o._wbId,
          left: r.left,
          top: r.top,
          width: r.width,
          height: r.height,
          color: typeof o.stroke === 'string' && o.stroke !== 'transparent' ? o.stroke : (o.backgroundColor || o.fill || '')
        };
      });
    setMinimapBoxes(boxes);
  }, []);

  useEffect(() => {
    if (showMinimap && fabricRef.current) refreshMinimap(fabricRef.current);
  }, [showMinimap, refreshMinimap]);

  useEffect(() => {
    const syncTheme = () => {
      const dark = isDarkThemeActive();
      setIsDark(dark);
      if (fabricRef.current) {
        fabricRef.current.backgroundColor = 'transparent';
        fabricRef.current.requestRenderAll();
      }
    };
    syncTheme();
    window.addEventListener('themeChanged', syncTheme);
    return () => window.removeEventListener('themeChanged', syncTheme);
  }, []);

  const pushHistory = useCallback((jsonStr) => {
    const next = historyRef.current.slice(0, historyIdxRef.current + 1);
    if (next[next.length - 1] === jsonStr) return;
    next.push(jsonStr);
    if (next.length > 35) next.shift();
    historyRef.current = next;
    historyIdxRef.current = next.length - 1;
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(false);
  }, []);

  const scheduleFullSnapshotSave = useCallback((canvas) => {
    if (!canvas || isRestoring()) return;
    if (snapshotDebounceRef.current) clearTimeout(snapshotDebounceRef.current);
    snapshotDebounceRef.current = setTimeout(() => {
      try {
        canvas.getObjects().forEach((o) => ensureDeepIds(o));
        const jsonObj = canvas.toJSON(CUSTOM_PROPS);
        const jsonStr = JSON.stringify(jsonObj);
        pushHistory(jsonStr);
        try { localStorage.setItem(`wb_fabric_${roomName}`, jsonStr); } catch (_) {}
        const sock = socketRef.current;
        if (sock && sock.connected) {
          sock.emit('whiteboard-changes', { roomName, changes: { type: 'snapshot-only' }, snapshot: jsonStr });
        }
        setSaveIndicator('Saved');
        refreshMinimap(canvas);
        refreshFramesList(canvas);
        bumpSearchIndex();
      } catch (err) {
        console.warn('[WHITEBOARD] Snapshot save warning:', err);
      }
    }, 600);
  }, [roomName, pushHistory, refreshMinimap, refreshFramesList]);

  const emitDelta = useCallback((action, obj, canvas) => {
    if (isRestoring() || readOnlyRef.current) return;
    const sock = socketRef.current;
    if (sock && sock.connected) {
      setSaveIndicator('Syncing...');
      const payload = action === 'remove'
        ? { type: 'delta', action: 'remove', id: ensureDeepIds(obj) }
        : { type: 'delta', action, id: ensureDeepIds(obj), object: serializeObject(obj) };
      sock.emit('whiteboard-changes', { roomName, changes: payload });
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => setSaveIndicator('Saved'), 450);
    }
    scheduleFullSnapshotSave(canvas);
  }, [roomName, scheduleFullSnapshotSave]);

  const handleRecoverObject = useCallback(async (deletedItem) => {
    const canvas = fabricRef.current;
    if (!canvas || readOnlyRef.current || !deletedItem?.serialized) return;
    const serialized = deletedItem.serialized;
    const existsOnCanvas = deletedItem.id && Boolean(resolveObjByIdDeep(canvas.getObjects(), deletedItem.id));
    // Protect existing objects: if ID collides, assign fresh unique IDs recursively
    const safeSerialized = existsOnCanvas ? reassignIdsDeep(serialized) : serialized;

    restoringCountRef.current += 1;
    let recovered = null;
    try {
      const enlivened = await util.enlivenObjects([safeSerialized]);
      if (enlivened && enlivened[0]) {
        recovered = enlivened[0];
        restoreCustomPropsDeep(recovered, safeSerialized);
        ensureDeepIds(recovered);
        if (recovered._wbLocked) applyLockState(recovered, true);
        const targetIdx = typeof deletedItem.stackIndex === 'number' && deletedItem.stackIndex >= 0
          ? Math.min(deletedItem.stackIndex, canvas.getObjects().length)
          : canvas.getObjects().length;
        if (typeof canvas.insertAt === 'function') {
          canvas.insertAt(targetIdx, recovered);
        } else {
          canvas.add(recovered);
        }
        canvas.requestRenderAll();
        refreshFramesList(canvas);
        refreshMinimap(canvas);
        bumpSearchIndex();
      }
    } catch (err) {
      console.warn('[WHITEBOARD] Individual object recovery failed:', err);
    } finally {
      restoringCountRef.current = Math.max(0, restoringCountRef.current - 1);
    }
    if (recovered) {
      emitDelta('add', recovered, canvas);
    }
  }, [resolveObjByIdDeep, refreshFramesList, refreshMinimap, bumpSearchIndex, emitDelta]);

  const emitBatch = useCallback((ops, canvas) => {
    if (isRestoring() || readOnlyRef.current || !ops.length) return;
    const sock = socketRef.current;
    if (sock && sock.connected) {
      setSaveIndicator('Syncing...');
      sock.emit('whiteboard-changes', { roomName, changes: { type: 'delta', action: 'batch', ops } });
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => setSaveIndicator('Saved'), 450);
    }
    scheduleFullSnapshotSave(canvas);
  }, [roomName, scheduleFullSnapshotSave]);

  const emitReorder = useCallback((obj, order, canvas) => {
    if (isRestoring() || readOnlyRef.current || !obj) return;
    const sock = socketRef.current;
    if (sock && sock.connected) {
      setSaveIndicator('Syncing...');
      sock.emit('whiteboard-changes', {
        roomName,
        changes: { type: 'delta', action: 'reorder', id: ensureDeepIds(obj), order }
      });
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => setSaveIndicator('Saved'), 450);
    }
    scheduleFullSnapshotSave(canvas);
  }, [roomName, scheduleFullSnapshotSave]);

  const loadSnapshotData = useCallback((canvas, rawSnapshot, saveToHistory = true) => {
    if (!canvas || !rawSnapshot || rawSnapshot === '{}') return;
    try {
      const parsed = typeof rawSnapshot === 'string' ? JSON.parse(rawSnapshot) : rawSnapshot;
      if (!isValidFabricSnapshot(parsed)) return;
      restoringCountRef.current += 1;
      canvas.loadFromJSON(parsed).then(() => {
        canvas.getObjects().forEach((o) => {
          ensureDeepIds(o);
          if (o._wbLocked) applyLockState(o, true);
        });
        canvas.backgroundColor = 'transparent';
        canvas.requestRenderAll();
        refreshMinimap(canvas);
        refreshFramesList(canvas);
        bumpSearchIndex();
        if (saveToHistory) pushHistory(JSON.stringify(parsed));
      }).catch((err) => {
        console.warn('[WHITEBOARD] loadFromJSON warning:', err);
      }).finally(() => {
        restoringCountRef.current = Math.max(0, restoringCountRef.current - 1);
      });
    } catch (err) {
      console.warn('[WHITEBOARD] Snapshot parse warning:', err);
    }
  }, [pushHistory, refreshMinimap, refreshFramesList, bumpSearchIndex]);

  const applySingleRemoteOp = useCallback(async (canvas, op) => {
    if (!canvas || !op) return;
    const { action, id, object, order } = op;
    if (!id) return;

    if (action === 'remove') {
      const existing = canvas.getObjects().find((o) => o._wbId === id);
      if (existing) {
        canvas.remove(existing);
        if (canvas.getActiveObject()?._wbId === id) {
          canvas.discardActiveObject();
          setSelectedObj(null);
          setSelectionCount(0);
        }
      }
      return;
    }

    if (action === 'reorder' && order) {
      const existing = canvas.getObjects().find((o) => o._wbId === id);
      if (existing) applyLayerOrder(canvas, existing, order);
      return;
    }

    if ((action === 'add' || action === 'modify') && object) {
      const enlivened = await util.enlivenObjects([object]);
      const allObjs = canvas.getObjects();
      const prevIndex = allObjs.findIndex((o) => o._wbId === id);
      const existingAfter = prevIndex >= 0 ? allObjs[prevIndex] : null;
      if (action === 'add' && existingAfter) return;
      if (existingAfter) canvas.remove(existingAfter);
      enlivened.forEach((obj) => {
        restoreCustomPropsDeep(obj, object);
        obj._wbId = id;
        ensureDeepIds(obj);
        if (obj._wbLocked) applyLockState(obj, true);
        if (action === 'modify' && prevIndex >= 0 && typeof canvas.insertAt === 'function') {
          canvas.insertAt(Math.min(prevIndex, canvas.getObjects().length), obj);
        } else {
          canvas.add(obj);
        }
      });
    }
  }, []);

  const applyRemoteDelta = useCallback(async (canvas, changes) => {
    if (!canvas || !changes || changes.type !== 'delta') return;
    restoringCountRef.current += 1;
    try {
      if (changes.action === 'batch' && Array.isArray(changes.ops)) {
        for (const op of changes.ops) {
          await applySingleRemoteOp(canvas, op);
        }
      } else {
        await applySingleRemoteOp(canvas, changes);
      }
      canvas.requestRenderAll();
      refreshMinimap(canvas);
      refreshFramesList(canvas);
      bumpSearchIndex();
    } catch (err) {
      console.warn('[WHITEBOARD] Remote delta error:', err);
    } finally {
      restoringCountRef.current = Math.max(0, restoringCountRef.current - 1);
    }
  }, [applySingleRemoteOp, refreshMinimap, refreshFramesList, bumpSearchIndex]);

  // ── Phase 3 Actions ──────────────────────────────────────────────────────
  const getActiveTargets = useCallback(() => {
    const canvas = fabricRef.current;
    const active = canvas?.getActiveObject();
    if (!active) return [];
    if (active.type === 'activeSelection') return active.getObjects().slice();
    return [active];
  }, []);

  const handleCopy = useCallback(() => {
    const targets = getActiveTargets();
    if (!targets.length) return;
    clipboardRef.current = targets.map((o) => serializeObject(o));
  }, [getActiveTargets]);

  const handleDeleteSelected = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas || readOnlyRef.current) return;
    const targets = getActiveTargets().filter((o) => !o._wbLocked);
    if (!targets.length) return;
    const ops = [];
    restoringCountRef.current += 1;
    try {
      canvas.discardActiveObject();
      targets.forEach((o) => {
        ops.push({ action: 'remove', id: ensureDeepIds(o) });
        canvas.remove(o);
      });
      canvas.requestRenderAll();
    } finally {
      restoringCountRef.current = Math.max(0, restoringCountRef.current - 1);
    }
    setSelectedObj(null);
    setSelectionCount(0);
    emitBatch(ops, canvas);
  }, [getActiveTargets, emitBatch]);

  const handleCut = useCallback(() => {
    handleCopy();
    handleDeleteSelected();
  }, [handleCopy, handleDeleteSelected]);

  const pasteSerialized = useCallback(async (items, offset = 24) => {
    const canvas = fabricRef.current;
    if (!canvas || readOnlyRef.current || !items?.length) return;
    const freshList = items.map((item) => {
      const cloned = reassignIdsDeep(item);
      cloned.left = (cloned.left || 0) + offset;
      cloned.top = (cloned.top || 0) + offset;
      cloned._wbLocked = false;
      return cloned;
    });
    restoringCountRef.current += 1;
    const added = [];
    try {
      const enlivened = await util.enlivenObjects(freshList);
      enlivened.forEach((obj, idx) => {
        const src = freshList[idx];
        restoreCustomPropsDeep(obj, src);
        ensureDeepIds(obj);
        applyLockState(obj, false);
        canvas.add(obj);
        added.push(obj);
      });
      if (added.length === 1) canvas.setActiveObject(added[0]);
      else if (added.length > 1) canvas.setActiveObject(new ActiveSelection(added, { canvas }));
      canvas.requestRenderAll();
    } finally {
      restoringCountRef.current = Math.max(0, restoringCountRef.current - 1);
    }
    const ops = added.map((obj) => ({ action: 'add', id: ensureDeepIds(obj), object: serializeObject(obj) }));
    emitBatch(ops, canvas);
  }, [emitBatch]);

  const handlePaste = useCallback(() => {
    if (!clipboardRef.current.length) return;
    pasteSerialized(clipboardRef.current, 24);
  }, [pasteSerialized]);

  const handleDuplicate = useCallback(() => {
    const targets = getActiveTargets();
    if (!targets.length) return;
    pasteSerialized(targets.map((o) => serializeObject(o)), 20);
  }, [getActiveTargets, pasteSerialized]);

  const handleSelectAll = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas || readOnlyRef.current) return;
    const objs = canvas.getObjects().filter((o) => !o._wbPreview);
    if (!objs.length) return;
    canvas.discardActiveObject();
    if (objs.length === 1) canvas.setActiveObject(objs[0]);
    else canvas.setActiveObject(new ActiveSelection(objs, { canvas }));
    canvas.requestRenderAll();
    setActiveTool('select');
  }, []);

  const handleGroup = useCallback(() => {
    const canvas = fabricRef.current;
    const active = canvas?.getActiveObject();
    if (!canvas || !active || active.type !== 'activeSelection' || readOnlyRef.current) return;
    const children = active.getObjects().slice();
    if (children.length < 2) return;
    const removeOps = children.map((c) => ({ action: 'remove', id: ensureDeepIds(c) }));

    restoringCountRef.current += 1;
    let group = null;
    try {
      canvas.discardActiveObject();
      children.forEach((c) => canvas.remove(c));
      group = new Group(children);
      group._wbType = 'group';
      ensureDeepIds(group);
      canvas.add(group);
      canvas.setActiveObject(group);
      canvas.requestRenderAll();
    } finally {
      restoringCountRef.current = Math.max(0, restoringCountRef.current - 1);
    }
    if (group) {
      setSelectedObj(group);
      setSelectionCount(1);
      emitBatch([...removeOps, { action: 'add', id: group._wbId, object: serializeObject(group) }], canvas);
    }
  }, [emitBatch]);

  const handleUngroup = useCallback(() => {
    const canvas = fabricRef.current;
    const active = canvas?.getActiveObject();
    if (!canvas || !active || active.type !== 'group' || readOnlyRef.current) return;
    const groupId = ensureDeepIds(active);
    const items = active.removeAll ? active.removeAll() : active.getObjects().slice();

    restoringCountRef.current += 1;
    try {
      canvas.remove(active);
      items.forEach((item) => {
        ensureDeepIds(item);
        canvas.add(item);
      });
      if (items.length > 1) canvas.setActiveObject(new ActiveSelection(items, { canvas }));
      else if (items.length === 1) canvas.setActiveObject(items[0]);
      canvas.requestRenderAll();
    } finally {
      restoringCountRef.current = Math.max(0, restoringCountRef.current - 1);
    }
    const ops = [
      { action: 'remove', id: groupId },
      ...items.map((item) => ({ action: 'add', id: ensureDeepIds(item), object: serializeObject(item) }))
    ];
    emitBatch(ops, canvas);
  }, [emitBatch]);

  const handleSetLock = useCallback((locked) => {
    const canvas = fabricRef.current;
    if (!canvas || readOnlyRef.current) return;
    const targets = getActiveTargets();
    if (!targets.length) return;
    targets.forEach((o) => applyLockState(o, locked));
    canvas.requestRenderAll();
    setPropTick((t) => t + 1);
    const ops = targets.map((o) => ({ action: 'modify', id: ensureDeepIds(o), object: serializeObject(o) }));
    emitBatch(ops, canvas);
  }, [getActiveTargets, emitBatch]);

  const handleReorder = useCallback((order) => {
    const canvas = fabricRef.current;
    const obj = canvas?.getActiveObject();
    if (!canvas || !obj || obj.type === 'activeSelection' || readOnlyRef.current) return;
    applyLayerOrder(canvas, obj, order);
    canvas.requestRenderAll();
    emitReorder(obj, order, canvas);
  }, [emitReorder]);

  const handleAlign = useCallback((mode) => {
    const canvas = fabricRef.current;
    if (!canvas || readOnlyRef.current) return;
    const active = canvas.getActiveObject();
    if (!active || active.type !== 'activeSelection') return;
    const changed = alignObjects(active.getObjects(), mode);
    if (!changed.length) return;
    active.setCoords?.();
    canvas.requestRenderAll();
    emitBatch(changed.map((o) => ({ action: 'modify', id: ensureDeepIds(o), object: serializeObject(o) })), canvas);
  }, [emitBatch]);

  const handleDistribute = useCallback((axis) => {
    const canvas = fabricRef.current;
    if (!canvas || readOnlyRef.current) return;
    const active = canvas.getActiveObject();
    if (!active || active.type !== 'activeSelection') return;
    const changed = distributeObjects(active.getObjects(), axis);
    if (!changed.length) return;
    active.setCoords?.();
    canvas.requestRenderAll();
    emitBatch(changed.map((o) => ({ action: 'modify', id: ensureDeepIds(o), object: serializeObject(o) })), canvas);
  }, [emitBatch]);

  const handleObjectAction = useCallback((action) => {
    if (action === 'copy') handleCopy();
    else if (action === 'cut') handleCut();
    else if (action === 'paste') handlePaste();
    else if (action === 'duplicate') handleDuplicate();
    else if (action === 'delete') handleDeleteSelected();
    else if (action === 'group') handleGroup();
    else if (action === 'ungroup') handleUngroup();
    else if (action === 'lock') handleSetLock(true);
    else if (action === 'unlock') handleSetLock(false);
    else if (['front', 'forward', 'backward', 'back'].includes(action)) handleReorder(action);
    else if (action === 'properties') setShowProps(true);
    else if (action === 'save-component') { setSaveComponentError(''); setShowSaveComponent(true); }
  }, [handleCopy, handleCut, handlePaste, handleDuplicate, handleDeleteSelected, handleGroup, handleUngroup, handleSetLock, handleReorder]);

  const handleInsertComponent = useCallback(async (entry) => {
    const canvas = fabricRef.current;
    if (!canvas || readOnlyRef.current || !entry?.objects?.length) return;

    const collectIds = (objs, set = new Set()) => {
      (objs || []).forEach((o) => {
        if (!o) return;
        if (o._wbId) set.add(o._wbId);
        if (typeof o.getObjects === 'function') collectIds(o.getObjects(), set);
      });
      return set;
    };
    const existingIds = collectIds(canvas.getObjects());
    const z = canvas.getZoom() || 1;
    const t = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];
    const centerX = (canvas.getWidth() / 2 - t[4]) / z;
    const centerY = (canvas.getHeight() / 2 - t[5]) / z;

    const freshList = prepareObjectsForInsert(entry.objects, centerX, centerY, existingIds, componentInsertStepRef.current);
    componentInsertStepRef.current += 1;

    restoringCountRef.current += 1;
    const added = [];
    try {
      const enlivened = await util.enlivenObjects(freshList);
      enlivened.forEach((obj, idx) => {
        const src = freshList[idx];
        restoreCustomPropsDeep(obj, src);
        ensureDeepIds(obj);
        if (obj._wbLocked) applyLockState(obj, true);
        canvas.add(obj);
        added.push(obj);
      });
      if (added.length === 1) canvas.setActiveObject(added[0]);
      else if (added.length > 1) canvas.setActiveObject(new ActiveSelection(added, { canvas }));
      canvas.requestRenderAll();
      refreshFramesList(canvas);
      refreshMinimap(canvas);
      bumpSearchIndex();
    } catch (err) {
      console.warn('[WHITEBOARD] Component insert failed:', err);
      return;
    } finally {
      restoringCountRef.current = Math.max(0, restoringCountRef.current - 1);
    }

    const ops = added.map((obj) => ({ action: 'add', id: ensureDeepIds(obj), object: serializeObject(obj) }));
    emitBatch(ops, canvas);
  }, [refreshFramesList, refreshMinimap, bumpSearchIndex, emitBatch]);

  // ── Zoom & Navigation Helpers (strictly local!) ──────────────────────────
  const setCanvasZoom = useCallback((nextZoom, centerPoint = null, isManual = true) => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
    const pt = centerPoint || { x: canvas.getWidth() / 2, y: canvas.getHeight() / 2 };
    canvas.zoomToPoint(pt, clamped);
    canvas.requestRenderAll();
    syncViewportState(canvas, isManual);
  }, [syncViewportState]);

  const handleResetZoom = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
    canvas.requestRenderAll();
    syncViewportState(canvas, true);
  }, [syncViewportState]);

  const handleZoomToFit = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const bounds = getBoardBounds(canvas.getObjects());
    if (!bounds) { handleResetZoom(); return; }
    const cw = canvas.getWidth();
    const ch = canvas.getHeight();
    const fitZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min((cw - 80) / bounds.width, (ch - 80) / bounds.height)));
    const cx = bounds.left + bounds.width / 2;
    const cy = bounds.top + bounds.height / 2;
    canvas.setViewportTransform([fitZoom, 0, 0, fitZoom, cw / 2 - cx * fitZoom, ch / 2 - cy * fitZoom]);
    canvas.requestRenderAll();
    syncViewportState(canvas, true);
  }, [handleResetZoom, syncViewportState]);

  const handleMinimapNavigate = useCallback((sceneX, sceneY) => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const z = canvas.getZoom();
    const cw = canvas.getWidth();
    const ch = canvas.getHeight();
    const t = canvas.viewportTransform;
    t[4] = cw / 2 - sceneX * z;
    t[5] = ch / 2 - sceneY * z;
    canvas.setViewportTransform(t);
    canvas.requestRenderAll();
    syncViewportState(canvas, true);
  }, [syncViewportState]);

  // ── Phase 4: Frames, Comments, Templates, Import/Export, Presentation ────
  const focusFrameObj = useCallback((frameObj) => {
    const canvas = fabricRef.current;
    if (!canvas || !frameObj) return;
    const r = frameObj.getBoundingRect();
    const cw = canvas.getWidth();
    const ch = canvas.getHeight();
    const pad = 64;
    const fitZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min((cw - pad) / Math.max(1, r.width), (ch - pad) / Math.max(1, r.height))));
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    canvas.setViewportTransform([fitZoom, 0, 0, fitZoom, cw / 2 - cx * fitZoom, ch / 2 - cy * fitZoom]);
    canvas.requestRenderAll();
    syncViewportState(canvas, false);
  }, [syncViewportState]);

  const handleFocusFrame = useCallback((frameId) => {
    const obj = fabricRef.current?.getObjects().find((o) => o._wbId === frameId);
    if (obj) focusFrameObj(obj);
  }, [focusFrameObj]);

  const handleCreateFrame = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas || readOnlyRef.current) return;
    const z = canvas.getZoom() || 1;
    const t = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];
    const cx = (canvas.getWidth() / 2 - t[4]) / z;
    const cy = (canvas.getHeight() / 2 - t[5]) / z;
    const count = canvas.getObjects().filter((o) => o._wbType === 'frame').length;
    const bgPreset = FRAME_BG_PRESETS[count % FRAME_BG_PRESETS.length];
    const frame = createFrameObject(cx - 280, cy - 190, 560, 380, `Frame ${count + 1}`, isDarkRef.current ? bgPreset.dark : bgPreset.light, count);
    canvas.add(frame);
    canvas.sendObjectToBack(frame);
    canvas.setActiveObject(frame);
    canvas.requestRenderAll();
    refreshFramesList(canvas);
    emitDelta('add', frame, canvas);
    emitReorder(frame, 'back', canvas);
  }, [refreshFramesList, emitDelta, emitReorder]);

  const handleRenameFrame = useCallback((frameId, name) => {
    const canvas = fabricRef.current;
    const obj = canvas?.getObjects().find((o) => o._wbId === frameId);
    if (!obj) return;
    obj._wbFrameName = name;
    canvas.requestRenderAll();
    refreshFramesList(canvas);
    emitDelta('modify', obj, canvas);
  }, [refreshFramesList, emitDelta]);

  const handleRecolorFrame = useCallback((frameId, bg) => {
    const canvas = fabricRef.current;
    const obj = canvas?.getObjects().find((o) => o._wbId === frameId);
    if (!obj) return;
    obj._wbFrameBg = bg;
    obj.set({ fill: bg });
    canvas.requestRenderAll();
    refreshFramesList(canvas);
    emitDelta('modify', obj, canvas);
  }, [refreshFramesList, emitDelta]);

  const handleReorderFrame = useCallback((frameId, dir) => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const ordered = canvas.getObjects()
      .filter((o) => o._wbType === 'frame')
      .sort((a, b) => (a._wbFrameOrder ?? 0) - (b._wbFrameOrder ?? 0));
    const idx = ordered.findIndex((o) => o._wbId === frameId);
    const nextIdx = idx + dir;
    if (idx < 0 || nextIdx < 0 || nextIdx >= ordered.length) return;
    [ordered[idx], ordered[nextIdx]] = [ordered[nextIdx], ordered[idx]];
    const ops = ordered.map((o, i) => {
      o._wbFrameOrder = i;
      return { action: 'modify', id: ensureObjId(o), object: serializeObject(o) };
    });
    refreshFramesList(canvas);
    emitBatch(ops, canvas);
  }, [refreshFramesList, emitBatch]);

  const handleDeleteFrame = useCallback((frameId) => {
    const canvas = fabricRef.current;
    const obj = canvas?.getObjects().find((o) => o._wbId === frameId);
    if (!obj) return;
    canvas.remove(obj);
    canvas.requestRenderAll();
    refreshFramesList(canvas);
  }, [refreshFramesList]);

  const handleCommentReply = useCallback((commentId, text) => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName) return;
    const replyId = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    ownReplyIdsRef.current.add(replyId);
    setOwnReplyIds((prev) => new Set([...prev, replyId]));
    sock.emit('whiteboard-comment-reply', {
      roomName,
      commentId,
      authorToken: authorTokenRef.current,
      reply: { id: replyId, text }
    });
  }, [roomName]);

  const handleCommentEdit = useCallback((commentId, text) => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName) return;
    sock.emit('whiteboard-comment-edit', {
      roomName,
      commentId,
      authorToken: authorTokenRef.current,
      text
    });
  }, [roomName]);

  const handleReplyEdit = useCallback((commentId, replyId, text) => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName) return;
    sock.emit('whiteboard-reply-edit', {
      roomName,
      commentId,
      replyId,
      authorToken: authorTokenRef.current,
      text
    });
  }, [roomName]);

  const handleReplyDelete = useCallback((commentId, replyId) => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName) return;
    sock.emit('whiteboard-reply-delete', {
      roomName,
      commentId,
      replyId,
      authorToken: authorTokenRef.current
    });
  }, [roomName]);

  const handleCommentReact = useCallback((commentId, reaction) => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName) return;
    sock.emit('whiteboard-comment-react', {
      roomName,
      commentId,
      reaction,
      actorKey: currentUserRef.current?.username || authorTokenRef.current
    });
  }, [roomName]);

  const handleCommentDelete = useCallback((commentId) => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName) return;
    sock.emit('whiteboard-comment-delete', {
      roomName,
      commentId,
      authorToken: authorTokenRef.current
    });
  }, [roomName]);

  const handleCommentResolve = useCallback((commentId, resolved) => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName || typeof resolved !== 'boolean') return;
    sock.emit('whiteboard-comment-resolve', {
      roomName,
      commentId,
      resolved
    });
  }, [roomName]);

  const handleFocusComment = useCallback((comment) => {
    const canvas = fabricRef.current;
    if (!canvas || !comment) return;
    const target = comment.targetId ? canvas.getObjects().find((o) => o._wbId === comment.targetId) : null;
    const r = target ? target.getBoundingRect() : null;
    const tx = r ? r.left + r.width / 2 : comment.x;
    const ty = r ? r.top + r.height / 2 : comment.y;
    handleMinimapNavigate(tx, ty);
  }, [handleMinimapNavigate]);

  const handleApplyTemplate = useCallback(async (template, mode = 'replace') => {
    const canvas = fabricRef.current;
    if (!canvas || readOnlyRef.current || !template) return;
    const items = template.build().map((item) => reassignIdsDeep(item));

    if (mode === 'replace') {
      const snap = JSON.stringify({ version: '7.4.0', objects: items });
      loadSnapshotData(canvas, snap, true);
      if (socketRef.current?.connected) {
        socketRef.current.emit('whiteboard-changes', { roomName, changes: { type: 'full' }, snapshot: snap });
      }
      return;
    }

    // Append below existing board content
    const bounds = getBoardBounds(canvas.getObjects());
    const offsetY = bounds ? bounds.top + bounds.height + 60 : 0;
    const shifted = items.map((it) => ({ ...it, top: (it.top || 0) + offsetY }));
    restoringCountRef.current += 1;
    const ops = [];
    try {
      const enlivened = await util.enlivenObjects(shifted);
      enlivened.forEach((obj, idx) => {
        restoreCustomPropsDeep(obj, shifted[idx]);
        ensureDeepIds(obj);
        canvas.add(obj);
        if (obj._wbType === 'frame') canvas.sendObjectToBack(obj);
        ops.push({ action: 'add', id: obj._wbId, object: serializeObject(obj) });
      });
      canvas.requestRenderAll();
      refreshFramesList(canvas);
      refreshMinimap(canvas);
    } finally {
      restoringCountRef.current = Math.max(0, restoringCountRef.current - 1);
    }
    emitBatch(ops, canvas);
  }, [roomName, loadSnapshotData, refreshFramesList, refreshMinimap, emitBatch]);

  const handleImportFile = useCallback(async (file) => {
    const canvas = fabricRef.current;
    if (!file || !canvas || readOnlyRef.current) return;
    if (file.size > 5 * 1024 * 1024) {
      window.alert('File is too large. Maximum import size is 5 MB.');
      return;
    }
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const allowed = ['png', 'jpg', 'jpeg', 'svg'];
    if (!allowed.includes(ext)) {
      window.alert('Only PNG, JPEG, and SVG files can be imported.');
      return;
    }
    const z = canvas.getZoom() || 1;
    const t = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];
    const cx = (canvas.getWidth() / 2 - t[4]) / z;
    const cy = (canvas.getHeight() / 2 - t[5]) / z;

    try {
      if (ext === 'svg' || file.type === 'image/svg+xml') {
        const raw = await file.text();
        const safeSvg = DOMPurify.sanitize(raw, {
          USE_PROFILES: { svg: true },
          FORBID_TAGS: ['script', 'foreignObject', 'iframe', 'object', 'embed'],
          FORBID_ATTR: ['onload', 'onerror', 'onclick', 'onmouseover']
        });
        const { objects, options } = await loadSVGFromString(safeSvg);
        const valid = (objects || []).filter(Boolean);
        if (!valid.length) {
          window.alert('No valid vector elements found in SVG.');
          return;
        }
        const grp = util.groupSVGElements(valid, options);
        const scale = Math.min(1, 600 / Math.max(grp.width || 1, grp.height || 1));
        grp.scale(scale);
        grp.set({ left: cx - (grp.getScaledWidth() / 2), top: cy - (grp.getScaledHeight() / 2), _wbType: 'svg' });
        ensureDeepIds(grp);
        canvas.add(grp);
        canvas.setActiveObject(grp);
        canvas.requestRenderAll();
        emitDelta('add', grp, canvas);
      } else {
        const reader = new FileReader();
        reader.onload = async () => {
          try {
            const img = await FabricImage.fromURL(String(reader.result));
            const maxW = 640;
            const sc = img.width > maxW ? maxW / img.width : 1;
            img.scale(sc);
            img.set({ left: cx - img.getScaledWidth() / 2, top: cy - img.getScaledHeight() / 2, _wbType: 'image' });
            ensureDeepIds(img);
            canvas.add(img);
            canvas.setActiveObject(img);
            canvas.requestRenderAll();
            emitDelta('add', img, canvas);
          } catch (err) {
            console.warn('[WHITEBOARD] Image import failed:', err);
            window.alert('Failed to load image file.');
          }
        };
        reader.readAsDataURL(file);
      }
    } catch (err) {
      console.warn('[WHITEBOARD] Import error:', err);
      window.alert('Failed to import file safely.');
    }
  }, [emitDelta]);

  const handleStartPresentation = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    refreshFramesList(canvas);
    const list = canvas.getObjects()
      .filter((o) => o._wbType === 'frame' && !o._wbPreview)
      .sort((a, b) => (a._wbFrameOrder ?? 0) - (b._wbFrameOrder ?? 0));
    prePresentVptRef.current = canvas.viewportTransform ? [...canvas.viewportTransform] : [1, 0, 0, 1, 0, 0];
    canvas.discardActiveObject();
    setSelectedObj(null);
    setSelectionCount(0);
    setShowProps(false);
    setShowFrames(false);
    setShowComments(false);
    setIsPresenting(true);
    setPresentationIdx(0);
    if (list[0]) focusFrameObj(list[0]);
  }, [refreshFramesList, focusFrameObj]);

  const handleExitPresentation = useCallback(() => {
    setIsPresenting(false);
    const curPres = remotePresentationRef.current;
    const myId = mySocketIdRef.current || socketRef.current?.id;
    if (curPres?.active && curPres.presenterId === myId && socketRef.current?.connected && roomName) {
      socketRef.current.emit('whiteboard-presentation-stop', { roomName });
    }
    const canvas = fabricRef.current;
    if (canvas && prePresentVptRef.current) {
      canvas.setViewportTransform(prePresentVptRef.current);
      canvas.requestRenderAll();
      syncViewportState(canvas, false);
    }
  }, [syncViewportState, roomName]);

  const handlePresentationStep = useCallback((delta) => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const list = canvas.getObjects()
      .filter((o) => o._wbType === 'frame' && !o._wbPreview)
      .sort((a, b) => (a._wbFrameOrder ?? 0) - (b._wbFrameOrder ?? 0));
    if (!list.length) return;
    cancelFollow();
    setPresentationIdx((prev) => {
      const next = Math.min(list.length - 1, Math.max(0, prev + delta));
      const frameObj = list[next];
      if (frameObj) {
        focusFrameObj(frameObj);
        const curPres = remotePresentationRef.current;
        const myId = mySocketIdRef.current || socketRef.current?.id;
        if (next !== prev && curPres?.active && curPres.presenterId === myId && socketRef.current?.connected && roomName) {
          socketRef.current.emit('whiteboard-presentation-update', {
            roomName,
            frameId: frameObj._wbId || `frm_${next}`,
            frameIndex: next,
            frameName: String(frameObj._wbFrameName || `Slide ${next + 1}`).slice(0, 120)
          });
        }
      }
      return next;
    });
  }, [focusFrameObj, cancelFollow, roomName]);

  const handleStartSpotlight = useCallback(() => {
    const sock = socketRef.current;
    const canvas = fabricRef.current;
    if (!sock?.connected || !roomName || !canvas) return;
    setSpotlightError('');
    const list = canvas.getObjects()
      .filter((o) => o._wbType === 'frame' && !o._wbPreview)
      .sort((a, b) => (a._wbFrameOrder ?? 0) - (b._wbFrameOrder ?? 0));
    const idx = Math.min(Math.max(0, presentationIdx), Math.max(0, list.length - 1));
    const frameObj = list[idx];
    if (!frameObj) {
      setSpotlightError('Create a frame before starting spotlight.');
      return;
    }
    sock.emit('whiteboard-presentation-start', {
      roomName,
      frameId: frameObj._wbId || `frm_${idx}`,
      frameIndex: idx,
      frameName: String(frameObj._wbFrameName || `Slide ${idx + 1}`).slice(0, 120)
    });
  }, [roomName, presentationIdx]);

  const handleStopSpotlight = useCallback(() => {
    const sock = socketRef.current;
    if (!sock?.connected || !roomName) return;
    setSpotlightError('');
    sock.emit('whiteboard-presentation-stop', { roomName });
  }, [roomName]);

  const handleToggleFollowPresenter = useCallback(() => {
    const pres = remotePresentationRef.current;
    if (!pres?.active) return;
    if (followingPresenterRef.current && followingRef.current === pres.presenterId) {
      cancelFollow();
      return;
    }
    followingRef.current = pres.presenterId;
    followingPresenterRef.current = true;
    setFollowingUserId(pres.presenterId);
    setFollowingPresenter(true);
    const canvas = fabricRef.current;
    if (canvas) {
      const target = canvas.getObjects().find((o) => o._wbType === 'frame' && !o._wbPreview && o._wbId === pres.frameId);
      if (target) focusFrameObj(target);
    }
  }, [cancelFollow, focusFrameObj]);

  const applyToolToCanvas = useCallback((canvas, tool, color, width, alpha, isRO) => {
    if (!canvas) return;
    const touchAction = (isRO || tool === 'select') ? 'pan-y' : 'none';
    if (canvas.upperCanvasEl) canvas.upperCanvasEl.style.touchAction = touchAction;
    if (canvas.wrapperEl) canvas.wrapperEl.style.touchAction = touchAction;

    if (isRO) {
      canvas.isDrawingMode = false;
      canvas.selection = false;
      canvas.skipTargetFind = true;
      canvas.defaultCursor = 'default';
      return;
    }

    canvas.skipTargetFind = false;
    if (tool === 'pencil' || tool === 'pen') {
      canvas.isDrawingMode = true;
      canvas.selection = false;
      const brush = new PencilBrush(canvas);
      brush.color = alpha < 1 ? hexToRgba(color, alpha) : color;
      brush.width = tool === 'pen' ? Math.max(width, 2) : width;
      brush.decimate = tool === 'pen' ? 1.5 : 2.5;
      brush.strokeLineCap = 'round';
      brush.strokeLineJoin = 'round';
      canvas.freeDrawingBrush = brush;
      canvas.defaultCursor = 'crosshair';
    } else if (tool === 'highlighter') {
      canvas.isDrawingMode = true;
      canvas.selection = false;
      const brush = new PencilBrush(canvas);
      brush.color = hexToRgba(color, 0.35);
      brush.width = Math.max(width * 3.5, 16);
      brush.decimate = 2;
      brush.strokeLineCap = 'round';
      brush.strokeLineJoin = 'round';
      canvas.freeDrawingBrush = brush;
      canvas.defaultCursor = 'crosshair';
    } else if (tool === 'select') {
      canvas.isDrawingMode = false;
      canvas.selection = true;
      canvas.defaultCursor = 'default';
    } else if (tool === 'hand') {
      canvas.isDrawingMode = false;
      canvas.selection = false;
      canvas.skipTargetFind = true;
      canvas.defaultCursor = 'grab';
    } else if (tool === 'eraser') {
      canvas.isDrawingMode = false;
      canvas.selection = false;
      canvas.defaultCursor = 'cell';
    } else if (tool === 'laser') {
      canvas.isDrawingMode = false;
      canvas.selection = false;
      canvas.skipTargetFind = true;
      canvas.defaultCursor = 'crosshair';
    } else {
      canvas.isDrawingMode = false;
      canvas.selection = false;
      canvas.defaultCursor = 'crosshair';
    }
  }, []);

  const eraseAtEvent = useCallback((canvas, e) => {
    if (!canvas || readOnlyRef.current) return;
    const hit = canvas.findTarget(e);
    const hitTarget = hit?.target || (hit && hit._wbId ? hit : null);
    if (hitTarget && !hitTarget._wbPreview && !hitTarget._wbLocked) {
      canvas.remove(hitTarget);
      if (canvas.getActiveObject() === hitTarget) {
        canvas.discardActiveObject();
        setSelectedObj(null);
        setSelectionCount(0);
      }
      canvas.requestRenderAll();
      return;
    }
    const ptr = canvas.getScenePoint ? canvas.getScenePoint(e) : canvas.getPointer(e);
    if (!ptr) return;
    const objs = canvas.getObjects().slice().reverse();
    for (const obj of objs) {
      if (obj._wbPreview || obj._wbLocked) continue;
      if (typeof obj.containsPoint === 'function' && obj.containsPoint(ptr)) {
        canvas.remove(obj);
        if (canvas.getActiveObject() === obj) {
          canvas.discardActiveObject();
          setSelectedObj(null);
          setSelectionCount(0);
        }
        canvas.requestRenderAll();
        return;
      }
    }
  }, []);

  const cancelPreview = useCallback((canvas) => {
    if (previewObjRef.current && canvas) {
      restoringCountRef.current += 1;
      try { canvas.remove(previewObjRef.current); } finally { restoringCountRef.current = Math.max(0, restoringCountRef.current - 1); }
      previewObjRef.current = null;
      canvas.requestRenderAll();
    }
    dragStartRef.current = null;
  }, []);

  useEffect(() => {
    if (!canvasElRef.current || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const canvas = new Canvas(canvasElRef.current, {
      width: Math.max(Math.floor(rect.width), 300),
      height: Math.max(Math.floor(rect.height), 300),
      backgroundColor: 'transparent',
      preserveObjectStacking: true
    });

    fabricRef.current = canvas;
    applyToolToCanvas(canvas, activeToolRef.current, strokeColorRef.current, brushSizeRef.current, opacityRef.current, readOnlyRef.current);
    pushHistory(JSON.stringify(canvas.toJSON(CUSTOM_PROPS)));
    syncViewportState(canvas);

    try {
      const cached = localStorage.getItem(`wb_fabric_${roomName}`);
      if (cached) loadSnapshotData(canvas, cached, true);
    } catch (_) {}

    if (onEditorMount) onEditorMount(canvas);

    const onMouseDown = (opt) => {
      if (readOnlyRef.current) return;
      const e = opt.e;
      const tool = activeToolRef.current;

      if (tool === 'hand' || spaceHeldRef.current || e.button === 1) {
        isPanningRef.current = true;
        lastPanPosRef.current = { x: e.clientX ?? e.touches?.[0]?.clientX ?? 0, y: e.clientY ?? e.touches?.[0]?.clientY ?? 0 };
        canvas.defaultCursor = 'grabbing';
        return;
      }

      if (tool === 'eraser') {
        isErasingRef.current = true;
        eraseAtEvent(canvas, e);
        return;
      }

      if (SHAPE_TOOLS.has(tool)) {
        const ptr = canvas.getScenePoint ? canvas.getScenePoint(e) : canvas.getPointer(e);
        const gs = snapRef.current ? gridSizeRef.current : 0;
        dragStartRef.current = gs ? { x: snapValue(ptr.x, gs), y: snapValue(ptr.y, gs) } : ptr;
        return;
      }

      if (tool === 'text') {
        if (opt.target) return;
        const ptr = canvas.getScenePoint ? canvas.getScenePoint(e) : canvas.getPointer(e);
        const textObj = new IText('Type here', {
          left: ptr.x, top: ptr.y,
          fill: strokeColorRef.current, opacity: opacityRef.current,
          fontSize: 20, fontFamily: 'Inter, system-ui, sans-serif', _wbType: 'text'
        });
        ensureDeepIds(textObj);
        canvas.add(textObj);
        canvas.setActiveObject(textObj);
        textObj.enterEditing?.();
        textObj.selectAll?.();
        canvas.requestRenderAll();
        setActiveTool('select');
        emitDelta('add', textObj, canvas);
        return;
      }

      if (tool === 'sticky') {
        if (opt.target) return;
        const ptr = canvas.getScenePoint ? canvas.getScenePoint(e) : canvas.getPointer(e);
        const author = currentUserRef.current?.username || 'Anonymous';
        const note = createStickyNoteObject(ptr.x, ptr.y, stickyColorRef.current, author);
        canvas.add(note);
        canvas.setActiveObject(note);
        note.enterEditing?.();
        note.selectAll?.();
        canvas.requestRenderAll();
        setActiveTool('select');
        emitDelta('add', note, canvas);
        return;
      }

      if (tool === 'frame') {
        const ptr = canvas.getScenePoint ? canvas.getScenePoint(e) : canvas.getPointer(e);
        const count = canvas.getObjects().filter((o) => o._wbType === 'frame').length;
        const bgPreset = FRAME_BG_PRESETS[count % FRAME_BG_PRESETS.length];
        const frame = createFrameObject(ptr.x - 160, ptr.y - 120, 480, 320, `Frame ${count + 1}`, isDarkRef.current ? bgPreset.dark : bgPreset.light, count);
        canvas.add(frame);
        canvas.sendObjectToBack(frame);
        canvas.setActiveObject(frame);
        canvas.requestRenderAll();
        setActiveTool('select');
        refreshFramesList(canvas);
        emitDelta('add', frame, canvas);
        emitReorder(frame, 'back', canvas);
        return;
      }

      if (tool === 'comment') {
        const ptr = canvas.getScenePoint ? canvas.getScenePoint(e) : canvas.getPointer(e);
        const hit = opt.target && !opt.target._wbPreview ? ensureObjId(opt.target) : null;
        const text = window.prompt('Add a comment:');
        if (text && text.trim()) {
          const cid = `cmt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
          ownCommentIdsRef.current.add(cid);
    setOwnCommentIds((prev) => new Set([...prev, cid]));
          socketRef.current?.emit('whiteboard-comment-add', {
            roomName,
            authorToken: authorTokenRef.current,
            comment: { id: cid, targetId: hit, x: ptr.x, y: ptr.y, text: text.trim() }
          });
          setShowComments(true);
        }
        setActiveTool('select');
      }
    };

    let lastPresenceEmit = 0;
    const onMouseMove = (opt) => {
      const e = opt.e;

      if (isPanningRef.current && lastPanPosRef.current) {
        const cx = e.clientX ?? e.touches?.[0]?.clientX ?? lastPanPosRef.current.x;
        const cy = e.clientY ?? e.touches?.[0]?.clientY ?? lastPanPosRef.current.y;
        const dx = cx - lastPanPosRef.current.x;
        const dy = cy - lastPanPosRef.current.y;
        canvas.relativePan({ x: dx, y: dy });
        lastPanPosRef.current = { x: cx, y: cy };
        syncViewportState(canvas, true);
        return;
      }

      if (isErasingRef.current && activeToolRef.current === 'eraser') {
        eraseAtEvent(canvas, e);
        return;
      }

      try {
        const ptr = canvas.getScenePoint ? canvas.getScenePoint(e) : canvas.getPointer(e);
        if (ptr) lastPointerSceneRef.current = ptr;

        if (dragStartRef.current && SHAPE_TOOLS.has(activeToolRef.current)) {
          const gs = snapRef.current ? gridSizeRef.current : 0;
          const endPt = gs ? { x: snapValue(ptr.x, gs), y: snapValue(ptr.y, gs) } : ptr;
          if (previewObjRef.current) {
            restoringCountRef.current += 1;
            try { canvas.remove(previewObjRef.current); } finally { restoringCountRef.current = Math.max(0, restoringCountRef.current - 1); }
          }
          const preview = createShapeObject(
            activeToolRef.current, dragStartRef.current, endPt,
            { stroke: strokeColorRef.current, fill: fillColorRef.current, strokeWidth: brushSizeRef.current, opacity: opacityRef.current },
            Boolean(e.shiftKey)
          );
          if (preview) {
            preview._wbPreview = true;
            preview.selectable = false;
            preview.evented = false;
            restoringCountRef.current += 1;
            try { canvas.add(preview); } finally { restoringCountRef.current = Math.max(0, restoringCountRef.current - 1); }
            previewObjRef.current = preview;
            canvas.requestRenderAll();
          }
          return;
        }

        const sock = socketRef.current;
        if (!sock || !sock.connected || !roomName) return;
        const now = Date.now();

        // Phase 6B: Ephemeral laser pointer broadcast (throttled ~40ms, skips duplicate coords)
        if (activeToolRef.current === 'laser' && ptr) {
          const prevPt = lastLaserPtRef.current;
          const moved = !prevPt || Math.hypot(ptr.x - prevPt.x, ptr.y - prevPt.y) >= 1;
          if (moved && now - lastLaserEmitRef.current >= 40) {
            lastLaserEmitRef.current = now;
            lastLaserPtRef.current = { x: ptr.x, y: ptr.y };
            sock.emit('whiteboard-laser', { roomName, x: ptr.x, y: ptr.y, active: true });
          }
          return;
        }

        if (now - lastPresenceEmit < 50) return;
        lastPresenceEmit = now;
        if (ptr) sock.emit('whiteboard-presence', { roomName, presence: { x: ptr.x, y: ptr.y } });
      } catch (_) {}
    };

    const onMouseUp = (opt) => {
      if (isPanningRef.current) {
        isPanningRef.current = false;
        lastPanPosRef.current = null;
        canvas.defaultCursor = activeToolRef.current === 'hand' ? 'grab' : 'default';
        return;
      }
      if (isErasingRef.current) {
        isErasingRef.current = false;
        return;
      }
      if (dragStartRef.current && SHAPE_TOOLS.has(activeToolRef.current)) {
        const e = opt.e;
        const ptr = canvas.getScenePoint ? canvas.getScenePoint(e) : canvas.getPointer(e);
        const gs = snapRef.current ? gridSizeRef.current : 0;
        const snappedEnd = gs ? { x: snapValue(ptr.x, gs), y: snapValue(ptr.y, gs) } : ptr;
        const start = dragStartRef.current;
        const tool = activeToolRef.current;
        cancelPreview(canvas);

        const dist = Math.hypot(snappedEnd.x - start.x, snappedEnd.y - start.y);
        const finalEnd = dist < 6 ? { x: start.x + 110, y: start.y + 70 } : snappedEnd;

        const shape = createShapeObject(
          tool, start, finalEnd,
          { stroke: strokeColorRef.current, fill: fillColorRef.current, strokeWidth: brushSizeRef.current, opacity: opacityRef.current },
          Boolean(e.shiftKey)
        );
        if (shape) {
          ensureDeepIds(shape);
          canvas.add(shape);
          canvas.setActiveObject(shape);
          canvas.requestRenderAll();
          setActiveTool('select');
          emitDelta('add', shape, canvas);
        }
      }
    };

    const onMouseWheel = (opt) => {
      const e = opt.e;
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY;
      let nextZoom = canvas.getZoom() * (0.999 ** delta);
      nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
      canvas.zoomToPoint({ x: e.offsetX, y: e.offsetY }, nextZoom);
      canvas.requestRenderAll();
      syncViewportState(canvas, true);
    };

    const onMouseOut = () => {
      const sock = socketRef.current;
      if (sock?.connected && roomName) {
        sock.emit('whiteboard-presence', { roomName, presence: null });
        if (activeToolRef.current === 'laser') {
          lastLaserPtRef.current = null;
          sock.emit('whiteboard-laser', { roomName, active: false });
        }
      }
    };

    const onObjectMoving = (opt) => {
      if (!snapRef.current || !opt?.target || opt.target._wbLocked) return;
      const gs = gridSizeRef.current;
      opt.target.set({ left: snapValue(opt.target.left, gs), top: snapValue(opt.target.top, gs) });
    };

    const onPathCreated = (opt) => {
      if (isRestoring() || readOnlyRef.current) return;
      if (opt?.path) {
        ensureDeepIds(opt.path);
        opt.path._wbType = activeToolRef.current;
        emitDelta('add', opt.path, canvas);
      }
    };

    const onObjectModified = (opt) => {
      if (isRestoring() || readOnlyRef.current || !opt?.target || opt.target._wbPreview) return;
      if (opt.target.type === 'activeSelection') {
        const ops = opt.target.getObjects()
          .filter((o) => !o._wbLocked)
          .map((o) => ({ action: 'modify', id: ensureDeepIds(o), object: serializeObject(o) }));
        emitBatch(ops, canvas);
      } else {
        emitDelta('modify', opt.target, canvas);
      }
      setPropTick((t) => t + 1);
    };

    const onTextChanged = (opt) => {
      if (!isRestoring() && !readOnlyRef.current && opt?.target) emitDelta('modify', opt.target, canvas);
    };

    const onObjectRemoved = (opt) => {
      if (!isRestoring() && !readOnlyRef.current && opt?.target && !opt.target._wbPreview) {
        emitDelta('remove', opt.target, canvas);
      }
    };

    const onSelectionChange = () => {
      const sel = canvas.getActiveObject();
      if (!sel || sel._wbPreview) {
        setSelectedObj(null);
        setSelectionCount(0);
        return;
      }
      setSelectedObj(sel);
      setSelectionCount(sel.type === 'activeSelection' ? sel.getObjects().length : 1);
      setShowProps(true);
    };
    const onSelectionCleared = () => { setSelectedObj(null); setSelectionCount(0); };

    canvas.on('mouse:down', onMouseDown);
    canvas.on('mouse:move', onMouseMove);
    canvas.on('mouse:up', onMouseUp);
    canvas.on('mouse:wheel', onMouseWheel);
    canvas.on('mouse:out', onMouseOut);
    canvas.on('object:moving', onObjectMoving);
    canvas.on('path:created', onPathCreated);
    canvas.on('object:modified', onObjectModified);
    canvas.on('text:changed', onTextChanged);
    canvas.on('object:removed', onObjectRemoved);
    canvas.on('selection:created', onSelectionChange);
    canvas.on('selection:updated', onSelectionChange);
    canvas.on('selection:cleared', onSelectionCleared);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        const h = Math.floor(entry.contentRect.height);
        if (w < 10 || h < 10) continue;
        canvas.setDimensions({ width: w, height: h });
        canvas.calcOffset();
        canvas.requestRenderAll();
        syncViewportState(canvas);
      }
    });
    resizeObserver.observe(containerRef.current);

    const handleKeyDown = (e) => {
      if (readOnlyRef.current) return;
      const activeObj = canvas.getActiveObject();
      if (isTypingTarget(document.activeElement) || activeObj?.isEditing) return;

      if (e.code === 'Space') {
        spaceHeldRef.current = true;
        canvas.defaultCursor = 'grab';
        return;
      }

      if (e.key === 'Escape') {
        cancelPreview(canvas);
        setContextMenu(null);
        canvas.discardActiveObject();
        canvas.requestRenderAll();
        setSelectedObj(null);
        setSelectionCount(0);
        setActiveTool('select');
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod) {
        if (key === 'f') { e.preventDefault(); setShowSearch(true); setSearchIndexTick((t) => t + 1); return; }
        if (key === 'c') { e.preventDefault(); handleCopy(); return; }
        if (key === 'x') { e.preventDefault(); handleCut(); return; }
        if (key === 'v') { e.preventDefault(); handlePaste(); return; }
        if (key === 'd') { e.preventDefault(); handleDuplicate(); return; }
        if (key === 'a') { e.preventDefault(); handleSelectAll(); return; }
        if (key === 'g' && e.shiftKey) { e.preventDefault(); handleUngroup(); return; }
        if (key === 'g') { e.preventDefault(); handleGroup(); return; }
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!activeObj) return;
        e.preventDefault();
        handleDeleteSelected();
        return;
      }

      if (e.altKey) return;
      const map = { v: 'select', h: 'hand', p: 'pencil', e: 'eraser', r: 'rect', o: 'circle', l: 'line', a: 'arrow', t: 'text', s: 'sticky' };
      if (map[key]) {
        e.preventDefault();
        setActiveTool(map[key]);
      }
    };

    const handleKeyUp = (e) => {
      if (e.code === 'Space') {
        spaceHeldRef.current = false;
        canvas.defaultCursor = activeToolRef.current === 'hand' ? 'grab' : 'default';
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      resizeObserver.disconnect();
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (snapshotDebounceRef.current) clearTimeout(snapshotDebounceRef.current);
      canvas.dispose();
      fabricRef.current = null;
    };
  }, [
    roomName, applyToolToCanvas, cancelPreview, emitDelta, emitBatch, eraseAtEvent,
    loadSnapshotData, onEditorMount, pushHistory, syncViewportState,
    handleCopy, handleCut, handlePaste, handleDuplicate, handleSelectAll,
    handleGroup, handleUngroup, handleDeleteSelected
  ]);

  useEffect(() => {
    cancelPreview(fabricRef.current);
    applyToolToCanvas(fabricRef.current, activeTool, strokeColor, brushSize, opacity, readOnly);
    // Immediately deactivate local laser when switching away from laser tool
    if (activeTool !== 'laser' && lastLaserPtRef.current) {
      lastLaserPtRef.current = null;
      if (socketRef.current?.connected && roomName) {
        socketRef.current.emit('whiteboard-laser', { roomName, active: false });
      }
    }
  }, [activeTool, strokeColor, brushSize, opacity, readOnly, isDark, roomName, applyToolToCanvas, cancelPreview]);

  useEffect(() => {
    if (!activeSocket || !roomName) return;
    setIsConnected(activeSocket.connected);

    const onConnect = () => {
      setIsConnected(true);
      activeSocket.emit('join whiteboard', {
        roomName,
        username: currentUserRef.current?.username,
        color: currentUserRef.current?.color,
        authorToken: authorTokenRef.current
      });
      activeSocket.emit('whiteboard-poll-get', { roomName });
    };
    const onDisconnect = () => setIsConnected(false);
    const onInit = (data) => {
      if (typeof data?.revision === 'number') {
        boardRevisionRef.current = data.revision;
        setBoardRevision(data.revision);
      }
      if (data?.snapshot && data.snapshot !== '{}' && fabricRef.current) loadSnapshotData(fabricRef.current, data.snapshot, true);
      if (Array.isArray(data?.raisedHands)) {
        setRaisedHands(data.raisedHands);
      }
      if (data?.user?.id) {
        mySocketIdRef.current = data.user.id;
      }
      if (data && Object.prototype.hasOwnProperty.call(data, 'presentation')) {
        setRemotePresentation(data.presentation || null);
      }
      if (Array.isArray(data?.comments)) {
        setComments(data.comments);
        commentsRef.current = data.comments;
        const validIds = new Set(data.comments.map((c) => c?.id).filter(Boolean));
        const stored = loadUnreadCommentIds(roomName);
        const pruned = new Set();
        for (const id of stored) {
          if (validIds.has(id)) pruned.add(id);
        }
        unreadCommentIdsRef.current = pruned;
        setUnreadCommentIds(pruned);
        if (!setsEqual(stored, pruned)) {
          saveUnreadCommentIds(roomName, pruned);
        }
      }
    };
    const onRevision = ({ revision }) => {
      if (typeof revision === 'number' && revision >= boardRevisionRef.current) {
        boardRevisionRef.current = revision;
        setBoardRevision(revision);
      }
    };
    const onRemoteChanges = ({ changes, snapshot, senderId, revision }) => {
      if (typeof revision === 'number' && revision >= boardRevisionRef.current) {
        boardRevisionRef.current = revision;
        setBoardRevision(revision);
      }
      if (senderId && senderId === activeSocket.id) return;
      if (!fabricRef.current) return;
      if (changes?.type === 'delta') applyRemoteDelta(fabricRef.current, changes);
      else if (changes?.type === 'snapshot-only') return;
      else if (snapshot) loadSnapshotData(fabricRef.current, snapshot, false);
    };
    const onVersionItems = ({ items, total, revision }) => {
      setHistoryLoading(false);
      setHistoryError('');
      if (typeof revision === 'number') {
        boardRevisionRef.current = revision;
        setBoardRevision(revision);
      }
      setHistoryItems((prev) => {
        if (!Array.isArray(items)) return prev;
        const map = new Map();
        if (historyAppendRef.current) {
          prev.forEach((p) => map.set(p.versionId, p));
        }
        items.forEach((i) => map.set(i.versionId, i));
        historyAppendRef.current = false;
        return Array.from(map.values()).sort((a, b) => b.sequenceNumber - a.sequenceNumber);
      });
      setHistoryTotal(Number(total) || 0);
    };
    const onVersionData = ({ version, snapshotData }) => {
      if (!version || !snapshotData) return;
      try {
        const live = fabricRef.current ? JSON.stringify(fabricRef.current.toJSON(CUSTOM_PROPS)) : '{}';
        setPreviewLiveSnapshot(live);
      } catch (_) {
        setPreviewLiveSnapshot('{}');
      }
      setPreviewVersion(version);
      setPreviewSnapshot(snapshotData);
    };
    const onVersionSaved = ({ version }) => {
      setCheckpointSaving(false);
      setCheckpointError('');
      setShowCheckpointModal(false);
      if (version) {
        setHistoryItems((prev) => (prev.some((v) => v.versionId === version.versionId) ? prev : [version, ...prev]));
        setHistoryTotal((t) => t + 1);
      }
    };
    const onVersionRestored = ({ revision }) => {
      if (typeof revision === 'number') {
        boardRevisionRef.current = revision;
        setBoardRevision(revision);
      }
      setHistoryError('');
      setPreviewVersion(null);
      if (showHistoryRef.current) {
        activeSocket.emit('whiteboard-version-list', {
          roomName,
          versionType: historyFilterRef.current === 'all' ? undefined : historyFilterRef.current,
          limit: 20,
          skip: 0
        });
      }
    };
    const onVersionError = ({ message }) => {
      setHistoryLoading(false);
      setCheckpointSaving(false);
      setHistoryError(message || 'Version history error.');
      setCheckpointError(message || 'Failed to save checkpoint.');
    };
    const onActivityItems = ({ items, hasMore, nextCursor }) => {
      setActivityLoading(false);
      setActivityError('');
      setActivityHasMore(Boolean(hasMore));
      setActivityCursor(nextCursor || null);
      setActivityItems((prev) => {
        const list = Array.isArray(items) ? items : [];
        if (!activityAppendRef.current) return list;
        activityAppendRef.current = false;
        const map = new Map();
        prev.forEach((p) => map.set(p.activityId, p));
        list.forEach((i) => map.set(i.activityId, i));
        return Array.from(map.values()).sort((a, b) => {
          const dt = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
          return dt !== 0 ? dt : String(b.activityId).localeCompare(String(a.activityId));
        });
      });
    };
    const onActivityAdded = ({ activity }) => {
      if (!activity?.activityId || !showActivityRef.current) return;
      setActivityItems((prev) => (prev.some((a) => a.activityId === activity.activityId) ? prev : [activity, ...prev]));
    };
    const onActivityError = ({ message }) => {
      setActivityLoading(false);
      setActivityError(message || 'Activity history error.');
    };
    const onRemotePresence = (data) => {
      if (!data || data.userId === activeSocket.id) return;
      const { userId, username, color, presence } = data;
      if (!presence) {
        setRemoteCursors((prev) => { const next = { ...prev }; delete next[userId]; return next; });
        return;
      }
      setRemoteCursors((prev) => ({
        ...prev,
        [userId]: { x: presence.x, y: presence.y, username: username || 'Guest', color: color || '#2563eb' }
      }));
      if (cursorTimersRef.current.has(userId)) clearTimeout(cursorTimersRef.current.get(userId));
      const timer = setTimeout(() => {
        setRemoteCursors((prev) => { const next = { ...prev }; delete next[userId]; return next; });
      }, 4000);
      cursorTimersRef.current.set(userId, timer);
    };
    const onRemoteViewport = (data) => {
      if (!data || data.userId !== followingRef.current || !fabricRef.current || isPresentingRef.current) return;
      const canvas = fabricRef.current;
      const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(data.zoom) || 1));
      const cw = canvas.getWidth();
      const ch = canvas.getHeight();
      isApplyingFollowRef.current = true;
      try {
        canvas.setViewportTransform([z, 0, 0, z, cw / 2 - data.centerX * z, ch / 2 - data.centerY * z]);
        canvas.requestRenderAll();
        syncViewportState(canvas, false);
      } finally {
        isApplyingFollowRef.current = false;
      }
    };
    const onUsers = (userList) => {
      const list = userList || [];
      // Deduplicate by socket id defensively
      const seen = new Set();
      const deduped = list.filter((u) => {
        if (!u?.id || seen.has(u.id)) return false;
        seen.add(u.id);
        return true;
      });
      setRoster(deduped);
      if (followingRef.current && !seen.has(followingRef.current)) {
        followingRef.current = null;
        setFollowingUserId(null);
      }
      if (onRosterUpdate) onRosterUpdate(deduped);
    };
    const onUserLeft = ({ userId }) => {
      setRemoteCursors((prev) => { const next = { ...prev }; delete next[userId]; return next; });
      setRemoteLasers((prev) => {
        if (!prev[userId]) return prev;
        const next = { ...prev };
        delete next[userId];
        return next;
      });
      if (followingRef.current === userId) {
        followingRef.current = null;
        setFollowingUserId(null);
      }
    };
    const onRemoteLaser = (data) => {
      if (!data || !data.userId || data.userId === activeSocket.id) return;
      const { userId, username, color, x, y, active } = data;
      if (!active) {
        setRemoteLasers((prev) => {
          if (!prev[userId]) return prev;
          const next = { ...prev };
          delete next[userId];
          return next;
        });
        return;
      }
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const now = Date.now();
      setRemoteLasers((prev) => {
        const existing = prev[userId]?.points || [];
        const fresh = existing.filter((p) => now - p.ts < LASER_TRAIL_TTL_MS);
        const nextPts = [...fresh, { x, y, ts: now }].slice(-LASER_TRAIL_MAX_POINTS);
        return {
          ...prev,
          [userId]: { username: username || 'Guest', color: color || '#e11d48', points: nextPts }
        };
      });
      if (laserCleanupTimerRef.current) clearTimeout(laserCleanupTimerRef.current);
      laserCleanupTimerRef.current = setTimeout(() => {
        const cutoff = Date.now() - LASER_TRAIL_TTL_MS;
        setRemoteLasers((prev) => {
          let changed = false;
          const next = {};
          for (const [id, entry] of Object.entries(prev)) {
            const kept = (entry.points || []).filter((p) => p.ts > cutoff);
            if (kept.length > 0) next[id] = { ...entry, points: kept };
            else changed = true;
          }
          return changed ? next : prev;
        });
      }, LASER_TRAIL_TTL_MS + 80);
    };
    const onCommentAdded = (payload) => {
      const { comment, senderId, roomName: evtRoom } = payload || {};
      if (evtRoom && evtRoom !== roomName) return;
      if (!comment?.id) return;
      setComments((prev) => {
        if (prev.some((c) => c.id === comment.id)) return prev;
        const next = [...prev, comment];
        commentsRef.current = next;
        return next;
      });
      const isOwn = senderId === activeSocket.id || ownCommentIdsRef.current.has(comment.id);
      if (!isOwn && !isCommentsPanelActivelyViewed(showCommentsRef.current, isPresentingRef.current)) {
        if (!unreadCommentIdsRef.current.has(comment.id)) {
          const next = new Set(unreadCommentIdsRef.current);
          next.add(comment.id);
          while (next.size > MAX_UNREAD_COMMENT_IDS) {
            const first = next.values().next().value;
            next.delete(first);
          }
          unreadCommentIdsRef.current = next;
          setUnreadCommentIds(next);
          saveUnreadCommentIds(roomName, next);
        }
      }
    };
    const onCommentReplied = (payload) => {
      const { commentId, reply, roomName: evtRoom } = payload || {};
      if (evtRoom && evtRoom !== roomName) return;
      if (!commentId || !reply) return;
      const parentExists = commentsRef.current.some((c) => c.id === commentId);
      setComments((prev) => {
        const next = prev.map((c) => (c.id === commentId ? { ...c, replies: [...(c.replies || []), reply] } : c));
        commentsRef.current = next;
        return next;
      });
      const isOwn = Boolean(reply.id && ownReplyIdsRef.current.has(reply.id));
      if (parentExists && !isOwn && !isCommentsPanelActivelyViewed(showCommentsRef.current, isPresentingRef.current)) {
        if (!unreadCommentIdsRef.current.has(commentId)) {
          const next = new Set(unreadCommentIdsRef.current);
          next.add(commentId);
          while (next.size > MAX_UNREAD_COMMENT_IDS) {
            const first = next.values().next().value;
            next.delete(first);
          }
          unreadCommentIdsRef.current = next;
          setUnreadCommentIds(next);
          saveUnreadCommentIds(roomName, next);
        }
      }
    };
    const onCommentReacted = ({ commentId, reactions }) => {
      if (!commentId || !reactions) return;
      setComments((prev) => prev.map((c) => (c.id === commentId ? { ...c, reactions } : c)));
    };
    const onCommentDeleted = ({ commentId }) => {
      if (!commentId) return;
      setComments((prev) => {
        const next = prev.filter((c) => c.id !== commentId);
        commentsRef.current = next;
        return next;
      });
      if (unreadCommentIdsRef.current.has(commentId)) {
        const next = new Set(unreadCommentIdsRef.current);
        next.delete(commentId);
        unreadCommentIdsRef.current = next;
        setUnreadCommentIds(next);
        saveUnreadCommentIds(roomName, next);
      }
    };
    const onCommentError = (payload) => {
      const code = payload && typeof payload.code === 'string' ? payload.code : '';
      const msg = code === 'COMMENT_LIMIT_REACHED'
        ? "You've reached the maximum of 500 comments in this room. New comments cannot be added."
        : code === 'REPLY_LIMIT_REACHED'
          ? 'This comment has reached its maximum of 100 replies. New replies cannot be added.'
          : 'Unable to save comment right now. Please try again.';
      setCommentError((prev) => (prev === msg ? prev : msg));
      if (commentErrorTimerRef.current) clearTimeout(commentErrorTimerRef.current);
      commentErrorTimerRef.current = setTimeout(() => {
        commentErrorTimerRef.current = null;
        setCommentError('');
      }, 8000);
    };
    const onCommentResolved = ({ comment }) => {
      if (!comment?.id) return;
      setComments((prev) => prev.map((c) => (c.id === comment.id ? { ...c, ...comment } : c)));
    };
    const onCommentEdited = ({ comment }) => {
      if (!comment?.id) return;
      setComments((prev) => prev.map((c) => (c.id === comment.id ? { ...c, ...comment } : c)));
    };
    const onReplyEdited = ({ commentId, reply }) => {
      if (!commentId || !reply?.id) return;
      setComments((prev) => prev.map((c) => (
        c.id === commentId
          ? {
              ...c,
              replies: (c.replies || []).map((r) => (r.id === reply.id ? { ...r, ...reply } : r))
            }
          : c
      )));
    };
    const onReplyDeleted = ({ commentId, replyId }) => {
      if (!commentId || !replyId) return;
      setComments((prev) => prev.map((c) => (
        c.id === commentId
          ? { ...c, replies: (c.replies || []).filter((r) => r.id !== replyId) }
          : c
      )));
    };
    const onCleared = ({ senderId }) => {
      if (senderId === activeSocket.id || !fabricRef.current) return;
      restoringCountRef.current += 1;
      try {
        fabricRef.current.clear();
        fabricRef.current.backgroundColor = 'transparent';
        fabricRef.current.requestRenderAll();
      } finally {
        restoringCountRef.current = Math.max(0, restoringCountRef.current - 1);
      }
      setSelectedObj(null);
      setSelectionCount(0);
      refreshMinimap(fabricRef.current);
      try { localStorage.removeItem(`wb_fabric_${roomName}`); } catch (_) {}
    };

    activeSocket.on('connect', onConnect);
    activeSocket.on('disconnect', onDisconnect);
    activeSocket.on('whiteboard-init', onInit);
    activeSocket.on('whiteboard-remote-changes', onRemoteChanges);
    activeSocket.on('whiteboard-remote-presence', onRemotePresence);
    activeSocket.on('whiteboard-remote-laser', onRemoteLaser);
    activeSocket.on('whiteboard-remote-viewport', onRemoteViewport);
    activeSocket.on('whiteboard-users', onUsers);
    activeSocket.on('whiteboard-user-left', onUserLeft);
    activeSocket.on('whiteboard-cleared', onCleared);
    activeSocket.on('whiteboard-comment-added', onCommentAdded);
    activeSocket.on('whiteboard-comment-replied', onCommentReplied);
    activeSocket.on('whiteboard-comment-reacted', onCommentReacted);
    activeSocket.on('whiteboard-comment-deleted', onCommentDeleted);
    activeSocket.on('whiteboard-comment-error', onCommentError);
    activeSocket.on('whiteboard-comment-resolved', onCommentResolved);
    activeSocket.on('whiteboard-comment-edited', onCommentEdited);
    activeSocket.on('whiteboard-reply-edited', onReplyEdited);
    activeSocket.on('whiteboard-reply-deleted', onReplyDeleted);
    activeSocket.on('whiteboard-revision', onRevision);
    activeSocket.on('whiteboard-version-items', onVersionItems);
    activeSocket.on('whiteboard-version-data', onVersionData);
    activeSocket.on('whiteboard-version-saved', onVersionSaved);
    activeSocket.on('whiteboard-version-restored', onVersionRestored);
    activeSocket.on('whiteboard-version-error', onVersionError);
    activeSocket.on('whiteboard-activity-items', onActivityItems);
    activeSocket.on('whiteboard-activity-added', onActivityAdded);
    const onPollList = ({ roomName: evtRoom, polls: list }) => {
      if (evtRoom && evtRoom !== roomName) return;
      setPollsLoading(false);
      if (Array.isArray(list)) setPolls(list);
    };
    const onPollCreated = ({ roomName: evtRoom, poll }) => {
      if (evtRoom && evtRoom !== roomName) return;
      if (!poll?.pollId) return;
      setPolls((prev) => (prev.some((p) => p.pollId === poll.pollId) ? prev : [poll, ...prev]));
      if (lastPollActionRef.current?.type === 'create' && poll.createdBy === (currentUserRef.current?.username || poll.createdBy)) {
        setOwnPollIds((prev) => new Set([...prev, poll.pollId]));
        lastPollActionRef.current = null;
      }
    };
    const onPollUpdated = ({ roomName: evtRoom, poll }) => {
      if (evtRoom && evtRoom !== roomName) return;
      if (!poll?.pollId) return;
      setPolls((prev) => prev.map((p) => (p.pollId === poll.pollId ? poll : p)));
    };
    const onPollDeleted = ({ roomName: evtRoom, pollId }) => {
      if (evtRoom && evtRoom !== roomName) return;
      if (!pollId) return;
      setPolls((prev) => prev.filter((p) => p.pollId !== pollId));
      setMyPollVotes((prev) => {
        if (!prev.has(pollId)) return prev;
        const next = new Map(prev);
        next.delete(pollId);
        return next;
      });
    };
    const onPollError = ({ message }) => {
      setPollsLoading(false);
      setPollsError(message || 'Poll action failed.');
    };

    activeSocket.on('whiteboard-activity-error', onActivityError);
    activeSocket.on('whiteboard-poll-list', onPollList);
    activeSocket.on('whiteboard-poll-created', onPollCreated);
    activeSocket.on('whiteboard-poll-updated', onPollUpdated);
    activeSocket.on('whiteboard-poll-deleted', onPollDeleted);
    const onRemoteReaction = (data) => {
      if (!data || (data.roomName && data.roomName !== roomName)) return;
      appendReaction(data);
    };
    const onRemoteHandRaise = (data) => {
      if (!data || !data.userId || (data.roomName && data.roomName !== roomName)) return;
      setRaisedHands((prev) => {
        if (data.raised) {
          if (prev.some((h) => h.userId === data.userId)) {
            return prev.map((h) => (h.userId === data.userId ? data : h));
          }
          return [...prev, data];
        }
        return prev.filter((h) => h.userId !== data.userId);
      });
    };

    activeSocket.on('whiteboard-poll-error', onPollError);
    activeSocket.on('whiteboard-remote-reaction', onRemoteReaction);
    const onRemotePresentation = (data) => {
      if (!data || (data.roomName && data.roomName !== roomName)) return;
      if (!data.active) {
        setRemotePresentation(null);
        setSpotlightError('');
        if (followingPresenterRef.current && (!data.presenterId || followingRef.current === data.presenterId)) {
          cancelFollow();
        }
        return;
      }
      setSpotlightError('');
      setRemotePresentation(data);
      const myId = mySocketIdRef.current || activeSocket.id;
      if (data.presenterId !== myId && followingPresenterRef.current && followingRef.current === data.presenterId && fabricRef.current) {
        const target = fabricRef.current.getObjects().find((o) => o._wbType === 'frame' && !o._wbPreview && o._wbId === data.frameId);
        if (target) focusFrameObj(target);
      }
    };
    const onPresentationError = ({ message }) => {
      setSpotlightError(message || 'Unable to update presentation spotlight.');
    };

    activeSocket.on('whiteboard-remote-hand-raise', onRemoteHandRaise);
    activeSocket.on('whiteboard-remote-presentation', onRemotePresentation);
    activeSocket.on('whiteboard-presentation-error', onPresentationError);

    if (activeSocket.connected) onConnect();
    else activeSocket.connect();

    return () => {
      activeSocket.off('connect', onConnect);
      activeSocket.off('disconnect', onDisconnect);
      activeSocket.off('whiteboard-init', onInit);
      activeSocket.off('whiteboard-remote-changes', onRemoteChanges);
      activeSocket.off('whiteboard-remote-presence', onRemotePresence);
      activeSocket.off('whiteboard-remote-laser', onRemoteLaser);
      activeSocket.off('whiteboard-remote-viewport', onRemoteViewport);
      if (laserCleanupTimerRef.current) {
        clearTimeout(laserCleanupTimerRef.current);
        laserCleanupTimerRef.current = null;
      }
      activeSocket.off('whiteboard-users', onUsers);
      activeSocket.off('whiteboard-user-left', onUserLeft);
      activeSocket.off('whiteboard-cleared', onCleared);
      activeSocket.off('whiteboard-comment-added', onCommentAdded);
      activeSocket.off('whiteboard-comment-replied', onCommentReplied);
      activeSocket.off('whiteboard-comment-reacted', onCommentReacted);
      activeSocket.off('whiteboard-comment-deleted', onCommentDeleted);
      activeSocket.off('whiteboard-comment-error', onCommentError);
      if (commentErrorTimerRef.current) {
        clearTimeout(commentErrorTimerRef.current);
        commentErrorTimerRef.current = null;
      }
      activeSocket.off('whiteboard-comment-resolved', onCommentResolved);
      activeSocket.off('whiteboard-comment-edited', onCommentEdited);
      activeSocket.off('whiteboard-reply-edited', onReplyEdited);
      activeSocket.off('whiteboard-reply-deleted', onReplyDeleted);
      activeSocket.off('whiteboard-revision', onRevision);
      activeSocket.off('whiteboard-version-items', onVersionItems);
      activeSocket.off('whiteboard-version-data', onVersionData);
      activeSocket.off('whiteboard-version-saved', onVersionSaved);
      activeSocket.off('whiteboard-version-restored', onVersionRestored);
      activeSocket.off('whiteboard-version-error', onVersionError);
      activeSocket.off('whiteboard-activity-items', onActivityItems);
      activeSocket.off('whiteboard-activity-added', onActivityAdded);
      activeSocket.off('whiteboard-activity-error', onActivityError);
      activeSocket.off('whiteboard-poll-list', onPollList);
      activeSocket.off('whiteboard-poll-created', onPollCreated);
      activeSocket.off('whiteboard-poll-updated', onPollUpdated);
      activeSocket.off('whiteboard-poll-deleted', onPollDeleted);
      activeSocket.off('whiteboard-poll-error', onPollError);
      activeSocket.off('whiteboard-remote-reaction', onRemoteReaction);
      activeSocket.off('whiteboard-remote-hand-raise', onRemoteHandRaise);
      activeSocket.off('whiteboard-remote-presentation', onRemotePresentation);
      activeSocket.off('whiteboard-presentation-error', onPresentationError);
      reactionTimersRef.current.forEach((t) => clearTimeout(t));
      reactionTimersRef.current.clear();
      activeSocket.emit('leave whiteboard', { roomName });
      cursorTimersRef.current.forEach((t) => clearTimeout(t));
      cursorTimersRef.current.clear();
    };
  }, [activeSocket, roomName, onRosterUpdate, loadSnapshotData, applyRemoteDelta, refreshMinimap, syncViewportState]);

  const handleUpdateSelected = useCallback((props) => {
    const canvas = fabricRef.current;
    const obj = canvas?.getActiveObject();
    if (!canvas || !obj || readOnlyRef.current) return;
    if (obj.type === 'activeSelection') {
      const targets = obj.getObjects().filter((o) => !o._wbLocked);
      if (!targets.length) return;
      targets.forEach((o) => {
        o.set(props);
        o.setCoords?.();
      });
      obj.setCoords?.();
      canvas.requestRenderAll();
      setPropTick((t) => t + 1);
      emitBatch(targets.map((o) => ({ action: 'modify', id: ensureDeepIds(o), object: serializeObject(o) })), canvas);
      return;
    }
    if (obj._wbLocked) return;
    obj.set(props);
    obj.setCoords?.();
    canvas.requestRenderAll();
    setPropTick((t) => t + 1);
    emitDelta('modify', obj, canvas);
  }, [emitDelta, emitBatch]);

  const handleUndo = () => {
    if (!fabricRef.current || historyIdxRef.current <= 0) return;
    historyIdxRef.current -= 1;
    const snap = historyRef.current[historyIdxRef.current];
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(historyIdxRef.current < historyRef.current.length - 1);
    loadSnapshotData(fabricRef.current, snap, false);
    if (socketRef.current?.connected) socketRef.current.emit('whiteboard-changes', { roomName, changes: { type: 'full' }, snapshot: snap });
  };

  const handleRedo = () => {
    if (!fabricRef.current || historyIdxRef.current >= historyRef.current.length - 1) return;
    historyIdxRef.current += 1;
    const snap = historyRef.current[historyIdxRef.current];
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(historyIdxRef.current < historyRef.current.length - 1);
    loadSnapshotData(fabricRef.current, snap, false);
    if (socketRef.current?.connected) socketRef.current.emit('whiteboard-changes', { roomName, changes: { type: 'full' }, snapshot: snap });
  };

  const handleClear = () => {
    if (!fabricRef.current || readOnly) return;
    if (!window.confirm('Clear the entire whiteboard for everyone?')) return;
    restoringCountRef.current += 1;
    try {
      fabricRef.current.clear();
      fabricRef.current.backgroundColor = 'transparent';
      fabricRef.current.requestRenderAll();
    } finally {
      restoringCountRef.current = Math.max(0, restoringCountRef.current - 1);
    }
    setSelectedObj(null);
    setSelectionCount(0);
    refreshMinimap(fabricRef.current);
    pushHistory(JSON.stringify(fabricRef.current.toJSON(CUSTOM_PROPS)));
    try { localStorage.removeItem(`wb_fabric_${roomName}`); } catch (_) {}
    if (socketRef.current?.connected) socketRef.current.emit('whiteboard-clear', { roomName });
  };

  const handleExport = ({ format = 'png', scope = 'full', scale = 2, transparent = false }) => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const prevActive = canvas.getActiveObject();
    const prevVpt = canvas.viewportTransform ? [...canvas.viewportTransform] : null;
    try {
      canvas.discardActiveObject();
      const bg = transparent && (format === 'png' || format === 'svg') ? undefined : (isDarkRef.current ? '#0f172a' : '#ffffff');
      let exportOpts = { format: format === 'jpeg' ? 'jpeg' : 'png', multiplier: scale, backgroundColor: bg };

      if (scope === 'full') {
        const bounds = getBoardBounds(canvas.getObjects());
        if (bounds) {
          canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
          const pad = 24;
          exportOpts = {
            ...exportOpts,
            left: bounds.left - pad,
            top: bounds.top - pad,
            width: bounds.width + pad * 2,
            height: bounds.height + pad * 2
          };
        }
      }

      if (format === 'svg') {
        const svgStr = canvas.toSVG({ suppressPreamble: false });
        const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.download = `whiteboard-${roomName || 'sketch'}.svg`;
        link.href = url;
        link.click();
        URL.revokeObjectURL(url);
        return;
      }

      if (format === 'pdf') {
        const dataUrl = canvas.toDataURL({ ...exportOpts, format: 'png' });
        const win = window.open('', '_blank', 'width=960,height=720');
        if (!win) { window.alert('Please allow pop-ups to print/save as PDF.'); return; }
        win.document.write(`<!doctype html><html><head><title>Whiteboard — ${roomName || 'Export'}</title><style>@page{margin:12mm;size:auto}body{margin:0;display:flex;align-items:center;justify-content:center;background:#fff}img{max-width:100%;max-height:96vh;object-fit:contain}</style></head><body><img src="${dataUrl}" onload="window.focus();window.print();" /></body></html>`);
        win.document.close();
        return;
      }

      const dataUrl = canvas.toDataURL(exportOpts);
      const link = document.createElement('a');
      link.download = `whiteboard-${roomName || 'sketch'}.${format}`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.warn('[WHITEBOARD] Export error:', err);
      window.alert('Export failed. Try lowering resolution or using Viewport area.');
    } finally {
      if (prevVpt) canvas.setViewportTransform(prevVpt);
      if (prevActive) canvas.setActiveObject(prevActive);
      canvas.requestRenderAll();
    }
  };

  useEffect(() => {
    if (!isPresenting) return;
    const onPresentKey = (e) => {
      if (e.key === 'Escape') handleExitPresentation();
      else if (e.key === 'ArrowRight' || e.key === 'PageDown') handlePresentationStep(1);
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') handlePresentationStep(-1);
    };
    window.addEventListener('keydown', onPresentKey);
    return () => window.removeEventListener('keydown', onPresentKey);
  }, [isPresenting, handleExitPresentation, handlePresentationStep]);

  const handleContextMenu = (e) => {
    if (readOnly) return;
    e.preventDefault();
    const canvas = fabricRef.current;
    if (canvas) {
      const hit = canvas.findTarget(e.nativeEvent);
      const hitTarget = hit?.target || (hit && hit._wbId ? hit : null);
      if (hitTarget && !hitTarget._wbPreview) {
        if (canvas.getActiveObject() !== hitTarget) {
          canvas.setActiveObject(hitTarget);
          canvas.requestRenderAll();
        }
      }
    }
    setContextMenu({ x: e.clientX, y: e.clientY });
  };

  // CSS-only grid synchronized with viewportTransform (never a Fabric object, never broadcast!)
  const gridStep = gridSize * vpt[0];
  const gridStyle = showGrid
    ? {
        backgroundImage: `radial-gradient(circle, ${isDark ? 'rgba(148,163,184,0.28)' : 'rgba(100,116,139,0.3)'} 1px, transparent 1px)`,
        backgroundSize: `${Math.max(8, gridStep)}px ${Math.max(8, gridStep)}px`,
        backgroundPosition: `${vpt[4]}px ${vpt[5]}px`
      }
    : undefined;

  const allowScroll = readOnly || activeTool === 'select';
  const viewportScene = {
    x: -vpt[4] / (vpt[0] || 1),
    y: -vpt[5] / (vpt[0] || 1),
    width: (containerRef.current?.clientWidth || 800) / (vpt[0] || 1),
    height: (containerRef.current?.clientHeight || 600) / (vpt[0] || 1)
  };

  return (
    <div
      ref={containerRef}
      onContextMenu={handleContextMenu}
      style={{ height, ...gridStyle }}
      className={`whiteboard-canvas-container relative w-full min-h-[320px] overflow-hidden rounded-xl border ${
        isDark ? 'border-white/10 bg-[#0f172a]' : 'border-border bg-white'
      } ${allowScroll ? 'touch-pan-y' : 'touch-none overscroll-none'}`}
    >
      {/* Top-Left Navigation Bar: Zoom, Grid, Snap, Minimap, Frames */}
      {!isPresenting && (
        <WhiteboardNavigationBar
          zoom={zoom}
          onZoomIn={() => setCanvasZoom(zoom * 1.2)}
          onZoomOut={() => setCanvasZoom(zoom / 1.2)}
          onResetZoom={handleResetZoom}
          onZoomToFit={handleZoomToFit}
          showGrid={showGrid}
          onToggleGrid={() => setShowGrid((g) => !g)}
          gridSize={gridSize}
          onChangeGridSize={setGridSize}
          snapToGrid={snapToGrid}
          onToggleSnap={() => setSnapToGrid((s) => !s)}
          showMinimap={showMinimap}
          onToggleMinimap={() => setShowMinimap((m) => !m)}
          showFrames={showFrames}
          onToggleFrames={() => { refreshFramesList(fabricRef.current); setShowFrames((f) => !f); setShowComments(false); setShowPolls(false); }}
          isDark={isDark}
        />
      )}

      {/* Top-Right Status Badge + Interactive Presence / Follow Popover */}
      {!isPresenting && (
        <div className="absolute top-3 right-3.5 z-20 flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-1.5">
            <WhiteboardTimerWidget socket={activeSocket} roomName={roomName} isDark={isDark} />
            {followingUserId && (
              <button
                type="button"
                onClick={cancelFollow}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-primary/50 bg-primary px-2.5 py-1 text-[10px] font-bold text-white shadow-md"
              >
                <Eye size={11} />
                <span>Following {roster.find((u) => u.id === followingUserId)?.username || 'user'}</span>
                <EyeOff size={10} className="ml-0.5 opacity-80" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowRoster((s) => !s)}
              title="Collaborators & Follow Mode"
              className={`inline-flex cursor-pointer select-none items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold shadow-md backdrop-blur-md transition ${
                isDark
                  ? 'border-white/15 bg-slate-900/85 text-slate-100 hover:bg-slate-800/90'
                  : 'border-slate-900/10 bg-white/95 text-slate-900 hover:bg-white'
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${isConnected ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.7)]' : 'bg-amber-500'}`} />
              <Users size={12} className="opacity-75" />
              <span>{roster.length || 1}</span>
              <span className="hidden text-[10px] font-medium opacity-70 sm:inline">&bull; {saveIndicator}</span>
            </button>
          </div>

          {showRoster && (
            <div className={`flex w-[220px] flex-col gap-1 rounded-xl border p-2 shadow-xl backdrop-blur-xl ${
              isDark ? 'border-white/15 bg-slate-900/95 text-slate-100' : 'border-border bg-surface/98 text-foreground'
            }`}>
              <div className="px-1.5 pb-1 text-[10px] font-bold tracking-wide text-muted uppercase">
                Participants ({roster.length || 1})
              </div>
              {roster.map((u) => (
                <div key={u.id} className="flex items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-xs hover:bg-foreground/5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="relative h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: u.color || '#2563EB' }}>
                      {u.status === 'idle' && <span className="absolute -right-0.5 -bottom-0.5 h-1.5 w-1.5 rounded-full bg-amber-400 ring-1 ring-white" />}
                    </span>
                    <span className="truncate font-medium">{u.username} {u.isSelf ? '(You)' : ''}</span>
                  </div>
                  {!u.isSelf && (
                    <button
                      type="button"
                      onClick={() => setFollowingUserId((cur) => (cur === u.id ? null : u.id))}
                      className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                        followingUserId === u.id
                          ? 'border-primary bg-primary text-white'
                          : 'border-border bg-canvas text-foreground hover:border-primary/50'
                      }`}
                    >
                      <Eye size={10} /> {followingUserId === u.id ? 'Stop' : 'Follow'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Projected Frame Title Labels (pointer-events-none so inner objects stay clickable!) */}
      <div className="pointer-events-none absolute inset-0 z-[5] overflow-hidden" aria-hidden="true">
        {frames.map((f) => {
          const sx = f.left * vpt[0] + vpt[4];
          const sy = f.top * vpt[0] + vpt[5] - 22;
          return (
            <div
              key={f.id}
              style={{ left: `${sx}px`, top: `${sy}px` }}
              className="absolute whitespace-nowrap rounded bg-slate-800/80 px-1.5 py-0.5 text-[10px] font-bold text-white shadow"
            >
              {f.name}
            </div>
          );
        })}
      </div>

      {/* Temporary non-persistent Search Result Highlight Overlay */}
      {searchHighlightRect && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-[12] rounded-lg border-2 border-amber-400 bg-amber-400/15 shadow-[0_0_0_4px_rgba(251,191,36,0.28)] transition-all duration-150"
          style={{
            left: `${searchHighlightRect.left * vpt[0] + vpt[4] - 6}px`,
            top: `${searchHighlightRect.top * vpt[0] + vpt[5] - 6}px`,
            width: `${Math.max(20, searchHighlightRect.width * vpt[0] + 12)}px`,
            height: `${Math.max(20, searchHighlightRect.height * vpt[0] + 12)}px`
          }}
        />
      )}

      {/* Projected Comment Pins */}
      {!isPresenting && (
        <div className="pointer-events-none absolute inset-0 z-[11] overflow-hidden">
          {comments.map((c) => {
            const target = c.targetId && fabricRef.current ? fabricRef.current.getObjects().find((o) => o._wbId === c.targetId) : null;
            const r = target ? target.getBoundingRect() : null;
            const cx = r ? r.left + r.width - 6 : c.x;
            const cy = r ? r.top + 6 : c.y;
            const sx = cx * vpt[0] + vpt[4];
            const sy = cy * vpt[0] + vpt[5];
            return (
              <button
                key={c.id}
                type="button"
                title={`${c.resolved ? '[Resolved] ' : ''}${c.author}: ${c.text}`}
                onClick={() => { setShowComments(true); setShowFrames(false); }}
                style={{ left: `${sx}px`, top: `${sy}px`, backgroundColor: c.color || '#2563EB' }}
                className={`pointer-events-auto absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border-2 border-white text-white shadow-md transition-transform hover:scale-110 ${c.resolved ? 'opacity-60' : ''}`}
              >
                <MessageSquare size={11} />
              </button>
            );
          })}
        </div>
      )}

      {/* Contextual Properties Inspector */}
      {!readOnly && selectedObj && showProps && (
        <WhiteboardPropertiesPanel
          selectedObj={selectedObj}
          selectionCount={selectionCount}
          onUpdate={handleUpdateSelected}
          onDelete={handleDeleteSelected}
          onAction={handleObjectAction}
          onAlign={handleAlign}
          onDistribute={handleDistribute}
          onClose={() => {
            fabricRef.current?.discardActiveObject();
            fabricRef.current?.requestRenderAll();
            setSelectedObj(null);
            setSelectionCount(0);
          }}
          isDark={isDark}
        />
      )}

      {/* Fabric.js Canvas */}
      <canvas ref={canvasElRef} className="block" />

      {/* Ephemeral Collaborative Laser Pointer Overlay (Phase 6B) */}
      <WhiteboardLaserOverlay lasers={remoteLasers} vpt={vpt} />

      {/* Ephemeral Emoji Reactions & Raised-Hand Overlay (Phase 6F-2) */}
      <WhiteboardReactionsOverlay
        reactions={reactions}
        raisedHands={raisedHands}
        isDark={isDark}
      />

      {/* Opt-in Live Presentation Spotlight Banner (Phase 6G-2) */}
      {!isPresenting && remotePresentation?.active && remotePresentation.presenterId !== (mySocketIdRef.current || socketRef.current?.id) && (
        <div
          role="status"
          aria-live="polite"
          className={`absolute top-3 left-1/2 z-20 flex max-w-[calc(100%-160px)] -translate-x-1/2 items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-semibold shadow-lg backdrop-blur-md ${
            isDark ? 'border-amber-500/35 bg-slate-900/95 text-slate-100' : 'border-amber-500/40 bg-surface/95 text-foreground'
          }`}
        >
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: remotePresentation.color || '#F59E0B' }}
            aria-hidden="true"
          />
          <span className="truncate">
            {remotePresentation.username} is presenting
            {remotePresentation.frameName ? ` · ${remotePresentation.frameName}` : ` · Slide ${(remotePresentation.frameIndex ?? 0) + 1}`}
          </span>
          <button
            type="button"
            onClick={handleToggleFollowPresenter}
            aria-pressed={followingPresenter && followingUserId === remotePresentation.presenterId}
            className={`shrink-0 cursor-pointer rounded-full border px-2 py-0.5 text-[10px] font-bold transition focus:outline-none focus:ring-1 focus:ring-primary ${
              followingPresenter && followingUserId === remotePresentation.presenterId
                ? 'border-primary bg-primary text-white'
                : 'border-border bg-canvas text-foreground hover:border-primary/50'
            }`}
          >
            {followingPresenter && followingUserId === remotePresentation.presenterId ? 'Stop Following' : 'Follow'}
          </button>
        </div>
      )}

      {/* Remote Peer Cursors (projected through local viewportTransform!) */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
        {Object.entries(remoteCursors).map(([userId, cursor]) => {
          const sx = cursor.x * vpt[0] + vpt[4];
          const sy = cursor.y * vpt[0] + vpt[5];
          return (
            <div
              key={userId}
              className="pointer-events-none absolute flex flex-col items-start transition-[left,top] duration-75 ease-out"
              style={{ left: `${sx}px`, top: `${sy}px` }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                <path
                  d="M5.65376 12.3673H5.46026L5.31717 12.4976L0.500002 16.8829L0.500002 1.19841L11.7841 12.3673H5.65376Z"
                  fill={cursor.color || '#2563eb'}
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />
              </svg>
              <span
                className="-mt-1 ml-3 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold text-white shadow"
                style={{ backgroundColor: cursor.color || '#2563eb' }}
              >
                {cursor.username}
              </span>
            </div>
          );
        })}
      </div>

      {/* Collapsible Minimap */}
      {showMinimap && (
        <WhiteboardMinimap
          boxes={minimapBoxes}
          viewport={viewportScene}
          onNavigate={handleMinimapNavigate}
          onClose={() => setShowMinimap(false)}
          isDark={isDark}
        />
      )}

      {/* Right-Click Context Menu */}
      <WhiteboardContextMenu
        position={contextMenu}
        hasSelection={Boolean(selectedObj)}
        canGroup={selectionCount > 1}
        canUngroup={selectedObj?.type === 'group'}
        isLocked={Boolean(selectedObj?._wbLocked)}
        onAction={handleObjectAction}
        onClose={() => setContextMenu(null)}
        isDark={isDark}
      />

      {/* Frames & Sections Panel */}
      {!isPresenting && showFrames && (
        <WhiteboardFramesPanel
          frames={frames}
          onCreateFrame={handleCreateFrame}
          onRenameFrame={handleRenameFrame}
          onRecolorFrame={handleRecolorFrame}
          onReorderFrame={handleReorderFrame}
          onDeleteFrame={handleDeleteFrame}
          onFocusFrame={handleFocusFrame}
          onStartPresentation={handleStartPresentation}
          onClose={() => setShowFrames(false)}
          isDark={isDark}
        />
      )}

      {/* Comments & Reactions Panel */}
      {!isPresenting && showComments && (
        <WhiteboardCommentsPanel
          comments={comments}
          ownCommentIds={ownCommentIds}
          ownReplyIds={ownReplyIds}
          actorKey={currentUserRef.current?.username || authorTokenRef.current}
          onReply={handleCommentReply}
          onReact={handleCommentReact}
          onDelete={handleCommentDelete}
          onEditComment={handleCommentEdit}
          onEditReply={handleReplyEdit}
          onDeleteReply={handleReplyDelete}
          onResolveComment={handleCommentResolve}
          onFocusComment={handleFocusComment}
          onClose={() => setShowComments(false)}
          highlightedCommentId={highlightedCommentId}
          highlightedReplyId={highlightedReplyId}
          error={commentError}
          onDismissError={() => {
            if (commentErrorTimerRef.current) {
              clearTimeout(commentErrorTimerRef.current);
              commentErrorTimerRef.current = null;
            }
            setCommentError('');
          }}
          isDark={isDark}
        />
      )}

      {/* Collaborative Polls Panel (Phase 6E) */}
      {!isPresenting && showPolls && (
        <WhiteboardPollsPanel
          polls={polls}
          loading={pollsLoading}
          error={pollsError}
          myPollVotes={myPollVotes}
          ownPollIds={ownPollIds}
          onOpenCreate={() => setShowCreatePoll(true)}
          onVote={handlePollVote}
          onSetStatus={handlePollSetStatus}
          onDelete={handlePollDelete}
          onClose={() => setShowPolls(false)}
          isDark={isDark}
        />
      )}

      {showCreatePoll && (
        <WhiteboardCreatePollModal
          onCreate={handlePollCreate}
          onClose={() => setShowCreatePoll(false)}
          isDark={isDark}
        />
      )}

      {/* Reusable Component Library Drawer (Phase 5F — localStorage only) */}
      {!isPresenting && showComponents && (
        <WhiteboardComponentLibrary
          items={componentItems}
          storageError={componentStorageError}
          hasSelection={Boolean(selectedObj)}
          onSaveSelection={() => { setSaveComponentError(''); setShowSaveComponent(true); }}
          onInsert={handleInsertComponent}
          onUpdate={handleUpdateComponent}
          onDelete={handleDeleteComponent}
          onClose={() => setShowComponents(false)}
          isDark={isDark}
        />
      )}

      {/* Save as Component Modal (Phase 5F) */}
      <WhiteboardSaveComponentModal
        isOpen={showSaveComponent}
        objectCount={selectionCount}
        error={saveComponentError}
        onSave={handleSaveComponent}
        onClose={() => setShowSaveComponent(false)}
        isDark={isDark}
      />

      {/* Activity History Panel (Phase 5E) */}
      {!isPresenting && showActivity && (
        <WhiteboardActivityPanel
          items={activityItems}
          hasMore={activityHasMore}
          loading={activityLoading}
          error={activityError}
          category={activityCategory}
          onCategoryChange={(c) => {
            setActivityCategory(c);
            handleRequestActivity({ category: c, actorName: activityActor, search: activitySearch });
          }}
          actorFilter={activityActor}
          onActorFilterChange={(name) => {
            setActivityActor(name);
            handleRequestActivity({ category: activityCategory, actorName: name, search: activitySearch });
          }}
          actors={Array.from(new Set([...roster.map((u) => u.username), ...activityItems.map((a) => a.actorName)].filter(Boolean)))}
          search={activitySearch}
          onSearchChange={setActivitySearch}
          onRefresh={() => handleRequestActivity({ category: activityCategory, actorName: activityActor, search: activitySearch })}
          onLoadMore={() => handleRequestActivity({ category: activityCategory, actorName: activityActor, search: activitySearch, cursor: activityCursor })}
          onJumpToTarget={(targetId) => {
            const canvas = fabricRef.current;
            if (!canvas) return;
            const liveObj = resolveObjByIdDeep(canvas.getObjects(), targetId);
            if (!liveObj) return;
            const r = liveObj.getBoundingRect();
            const z = canvas.getZoom() || 1;
            const cw = canvas.getWidth();
            const ch = canvas.getHeight();
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            canvas.setViewportTransform([z, 0, 0, z, cw / 2 - cx * z, ch / 2 - cy * z]);
            canvas.requestRenderAll();
            syncViewportState(canvas, true);
          }}
          onClose={() => setShowActivity(false)}
          isDark={isDark}
        />
      )}

      {/* Version History Panel (Phase 5D) */}
      {!isPresenting && showHistory && (
        <WhiteboardVersionHistoryPanel
          versions={historyItems}
          total={historyTotal}
          filterType={historyFilter}
          onFilterChange={(f) => { setHistoryFilter(f); handleRequestVersions(f, 0); }}
          loading={historyLoading}
          error={historyError}
          revision={boardRevision}
          onRefresh={() => handleRequestVersions(historyFilter, 0)}
          onLoadMore={() => handleRequestVersions(historyFilter, historyItems.length)}
          onOpenCheckpoint={() => { setCheckpointError(''); setShowCheckpointModal(true); }}
          onPreviewVersion={handlePreviewVersion}
          onRestoreVersion={handleRestoreVersion}
          onClose={() => setShowHistory(false)}
          isDark={isDark}
        />
      )}

      {/* Manual Named Checkpoint Modal (Phase 5D) */}
      <WhiteboardCheckpointModal
        isOpen={showCheckpointModal}
        saving={checkpointSaving}
        error={checkpointError}
        onSave={handleSaveCheckpoint}
        onClose={() => setShowCheckpointModal(false)}
        isDark={isDark}
      />

      {/* Read-Only Version Preview & Individual Recovery Modal (Phase 5D) */}
      <WhiteboardVersionPreviewModal
        isOpen={Boolean(previewVersion)}
        version={previewVersion}
        snapshotData={previewSnapshot}
        liveSnapshot={previewLiveSnapshot}
        onRestoreVersion={handleRestoreVersion}
        onRecoverObject={handleRecoverObject}
        onClose={() => setPreviewVersion(null)}
        isDark={isDark}
      />

      {/* Smart Board Search Modal (Phase 5C) */}
      <WhiteboardSearchModal
        isOpen={showSearch}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        typeFilter={searchTypeFilter}
        onTypeFilterChange={setSearchTypeFilter}
        results={searchResults}
        activeIndex={searchActiveIdx}
        statusMessage={searchStatus}
        onSelectResult={focusSearchResult}
        onPrev={() => {
          if (!searchResults.length) return;
          const prev = (searchActiveIdx - 1 + searchResults.length) % searchResults.length;
          focusSearchResult(searchResults[prev], prev);
        }}
        onNext={() => {
          if (!searchResults.length) return;
          const next = (searchActiveIdx + 1) % searchResults.length;
          focusSearchResult(searchResults[next], next);
        }}
        onClose={handleCloseSearch}
        isDark={isDark}
      />

      {/* Bottom Floating Toolbar */}
      {!isPresenting && (
        <WhiteboardToolbar
          activeTool={activeTool}
          onSelectTool={setActiveTool}
          strokeColor={strokeColor}
          onChangeStrokeColor={handleStrokeColorChange}
          fillColor={fillColor}
          onChangeFillColor={setFillColor}
          brushSize={brushSize}
          onChangeBrushSize={setBrushSize}
          opacity={opacity}
          onChangeOpacity={setOpacity}
          stickyColor={stickyColor}
          onChangeStickyColor={setStickyColor}
          recentColors={recentColors}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onClear={handleClear}
          onExportPng={() => setShowExportModal(true)}
          onOpenTemplates={() => setShowTemplates(true)}
          onImportImage={() => fileInputRef.current?.click()}
          onToggleFrames={() => { refreshFramesList(fabricRef.current); setShowFrames((f) => !f); setShowComments(false); setShowPolls(false); }}
          onToggleComments={() => { setShowComments((c) => !c); setShowFrames(false); setShowPolls(false); }}
          onTogglePolls={handleTogglePolls}
          showPolls={showPolls}
          onSendReaction={handleSendReaction}
          onToggleHandRaise={handleToggleHandRaise}
          isHandRaised={raisedHands.some((h) => h.userId === (mySocketIdRef.current || socketRef.current?.id))}
          raisedHandCount={raisedHands.length}
          onStartPresentation={handleStartPresentation}
          onToggleActivity={handleToggleActivity}
          onToggleComponents={handleToggleComponents}
          onToggleHistory={handleToggleHistory}
          onOpenSearch={() => { setShowSearch(true); setSearchIndexTick((t) => t + 1); }}
          commentCount={comments.filter((c) => c.resolved !== true).length}
          unreadCommentCount={unreadCommentIds.size}
          readOnly={readOnly}
          isDark={isDark}
        />
      )}

      {/* Hidden File Input for PNG / JPEG / SVG Import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleImportFile(f);
          e.target.value = '';
        }}
      />

      {/* Templates Gallery Modal */}
      <WhiteboardTemplatesModal
        isOpen={showTemplates}
        hasExistingObjects={(fabricRef.current?.getObjects().filter((o) => !o._wbPreview).length || 0) > 0}
        onApply={handleApplyTemplate}
        onClose={() => setShowTemplates(false)}
        isDark={isDark}
      />

      {/* Export Modal (PNG / JPEG / SVG / PDF) */}
      <WhiteboardExportModal
        isOpen={showExportModal}
        onExport={handleExport}
        onClose={() => setShowExportModal(false)}
        isDark={isDark}
      />

      {/* Presentation Mode HUD */}
      {isPresenting && (
        <WhiteboardPresentationHUD
          frames={frames}
          currentIndex={presentationIdx}
          onPrev={() => handlePresentationStep(-1)}
          onNext={() => handlePresentationStep(1)}
          onExit={handleExitPresentation}
          onSendReaction={handleSendReaction}
          onToggleHandRaise={handleToggleHandRaise}
          isHandRaised={raisedHands.some((h) => h.userId === (mySocketIdRef.current || socketRef.current?.id))}
          raisedHandCount={raisedHands.length}
          isSpotlightActive={Boolean(remotePresentation?.active && remotePresentation.presenterId === (mySocketIdRef.current || socketRef.current?.id))}
          spotlightError={spotlightError}
          otherPresenter={remotePresentation?.active && remotePresentation.presenterId !== (mySocketIdRef.current || socketRef.current?.id) ? remotePresentation : null}
          onStartSpotlight={handleStartSpotlight}
          onStopSpotlight={handleStopSpotlight}
          isDark={isDark}
        />
      )}
    </div>
  );
}
