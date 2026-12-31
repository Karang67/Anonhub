/**
 * @file OfficeBoard.jsx
 * @description Real-time collaborative office productivity suite.
 * Features a collaborative spreadsheet (Excel-style formula evaluator),
 * word document editor (rich page layout with formatting tools),
 * smart notes formatter (AI organization integration), and Kanban project board.
 * Synchronizes workspace states over Socket.IO using Room name authentication.
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { 
  Table, FileText, CheckSquare, ListTodo, Plus, Trash2, 
  Download, ArrowLeftRight, Edit3, Send, Check, X, 
  Copy, Bold, Italic, Underline, AlignLeft, AlignCenter, 
  AlignRight, Heading1, Heading2, List, ListOrdered, Sparkles, KeyRound, Eye, EyeOff, Link2, LogOut, MessageSquare, HelpCircle, AlertTriangle,
  ChevronUp, ChevronDown
} from 'lucide-react';
import { getApiUrl } from '../config';
import { initSocket, getCookie, setCookie, deleteCookie } from '../services/socket';
import { deleteRoom } from '../services/api';
import SpreadsheetEditor from '../components/spreadsheet/SpreadsheetEditor';
import WordEditor from '../components/word/WordEditor';

const FORM_GROUP = 'flex flex-col gap-2';
const FORM_LABEL = 'text-[0.85rem] font-bold text-foreground';
const FORM_INPUT = 'w-full rounded-[10px] border border-border bg-canvas px-4 py-3 text-base text-foreground outline-none transition-all focus:border-primary focus:shadow-[0_0_0_3px_var(--accent-glow)] md:text-[0.95rem]';
const SHARE_BTN = 'inline-flex min-h-[32px] min-w-[32px] cursor-pointer items-center justify-center gap-1 rounded-lg border border-primary/25 bg-primary/15 px-2 py-1.5 text-[0.78rem] font-bold text-primary no-underline transition-all hover:bg-primary hover:text-white md:px-3.5 md:py-2 md:text-[0.85rem]';
const EXIT_BTN = 'inline-flex min-h-[32px] min-w-[32px] cursor-pointer items-center justify-center gap-1 rounded-lg border border-red-500/25 bg-red-500/15 px-2 py-1.5 text-[0.78rem] font-bold text-red-500 no-underline transition-all hover:bg-red-500 hover:text-white md:px-3.5 md:py-2 md:text-[0.85rem]';
const LIGHTBOX_BACKDROP = 'fixed inset-0 z-[99999] flex items-center justify-center overflow-y-auto bg-black/75 p-4 backdrop-blur-[8px]';
const MODAL_CARD = 'max-h-[calc(100dvh-32px)] w-[calc(100vw-24px)] max-w-full overflow-y-auto rounded-[14px] border border-border bg-surface px-3.5 py-[18px] shadow-[0_20px_60px_rgba(0,0,0,0.5)] md:w-[min(480px,92vw)] md:p-6';

// ─────────────────────────────────────────────────────────────────────────────
// Spreadsheet Formula Evaluator Helpers
// ─────────────────────────────────────────────────────────────────────────────

const getCellRange = (start, end) => {
  const startCol = start[0].toUpperCase().charCodeAt(0);
  const startRow = parseInt(start.slice(1), 10);
  const endCol = end[0].toUpperCase().charCodeAt(0);
  const endRow = parseInt(end.slice(1), 10);

  const minCol = Math.min(startCol, endCol);
  const maxCol = Math.max(startCol, endCol);
  const minRow = Math.min(startRow, endRow);
  const maxRow = Math.max(startRow, endRow);

  const cells = [];
  for (let c = minCol; c <= maxCol; c++) {
    for (let r = minRow; r <= maxRow; r++) {
      cells.push(String.fromCharCode(c) + r);
    }
  }
  return cells;
};

const evaluateCell = (cellId, cellData, visited = new Set()) => {
  if (visited.has(cellId)) return '#CIRCULAR!';
  visited.add(cellId);

  const rawVal = cellData[cellId] || '';
  if (!rawVal.startsWith('=')) {
    return rawVal;
  }

  const formula = rawVal.slice(1).toUpperCase().trim();

  // Try SUM, e.g. SUM(A1:B3)
  const sumMatch = formula.match(/^SUM\(([A-H]\d+):([A-H]\d+)\)$/);
  if (sumMatch) {
    const startCell = sumMatch[1];
    const endCell = sumMatch[2];
    const cells = getCellRange(startCell, endCell);
    let sum = 0;
    for (const c of cells) {
      const val = parseFloat(evaluateCell(c, cellData, visited));
      if (!isNaN(val)) sum += val;
    }
    return sum.toString();
  }

  // Try AVERAGE, e.g. AVERAGE(A1:B3)
  const avgMatch = formula.match(/^AVERAGE\(([A-H]\d+):([A-H]\d+)\)$/);
  if (avgMatch) {
    const startCell = avgMatch[1];
    const endCell = avgMatch[2];
    const cells = getCellRange(startCell, endCell);
    let sum = 0;
    let count = 0;
    for (const c of cells) {
      const val = parseFloat(evaluateCell(c, cellData, visited));
      if (!isNaN(val)) {
        sum += val;
        count++;
      }
    }
    return count > 0 ? (sum / count).toFixed(2).toString() : '0';
  }

  // Basic math replacement
  let mathExpr = formula;
  const cellRefRegex = /[A-H]\d+/g;
  const matches = mathExpr.match(cellRefRegex) || [];
  
  for (const match of matches) {
    const val = parseFloat(evaluateCell(match, cellData, visited));
    mathExpr = mathExpr.replace(match, isNaN(val) ? 0 : val);
  }

  try {
    const cleanExpr = mathExpr.replace(/[^0-9+\-*/(). ]/g, '');
    const evaluated = Function(`"use strict"; return (${cleanExpr})`)();
    return (evaluated !== undefined) ? evaluated.toString() : '';
  } catch (e) {
    return '#ERROR!';
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// Component Implementation
// ─────────────────────────────────────────────────────────────────────────────

export default function OfficeBoard() {
  const { roomName } = useParams();
  const navigate = useNavigate();
  const socketRef = useRef(null);

  // Connection & Room Setup State
  const [roomInput, setRoomInput] = useState('');
  const [accessKeyInput, setAccessKeyInput] = useState('');
  const [overlayError, setOverlayError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [username, setUsername] = useState('');
  const [users, setUsers] = useState([]);
  const [isOwner, setIsOwner] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [tourStep, setTourStep] = useState(-1);

  // Room Delete state
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingRoom, setDeletingRoom] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Main navigation tab
  const [activeTab, setActiveTab] = useState('excel'); // 'excel' | 'word' | 'notes' | 'kanban'

  const steps = [
    {
      title: 'Office Suite Overview',
      body: 'Welcome to the <strong>Office Productivity Suite</strong>! Here you can collaboratively manage spreadsheets, rich word documents, smart markdown notes, and kanban project boards.',
      class: 'office-step-0'
    },
    {
      title: 'Spreadsheet Tab (Excel)',
      body: 'The <strong>Spreadsheet</strong> tab features a real-time reactive grid supporting mathematical formulas (e.g. <code>=A1+B1</code>, <code>=SUM(A1:A5)</code>, <code>=AVERAGE(A1:A5)</code>) with CSV import and export.',
      class: 'office-step-1'
    },
    {
      title: 'Document Tab (Word)',
      body: 'In the <strong>Word</strong> tab, write formatted rich text documents collaboratively with font controls, lists, alignments, and export tools.',
      class: 'office-step-2'
    },
    {
      title: 'Smart Notes & AI Organize',
      body: 'Use <strong>Smart Notes</strong> to capture meeting notes and ideas. Click <strong>AI Organize</strong> to automatically convert unstructured notes into organized summaries and action checklists.',
      class: 'office-step-3'
    },
    {
      title: 'Kanban Project Board',
      body: 'Use the <strong>Kanban Board</strong> to track tasks across stages. Add, edit, and move cards across columns (To Do, In Progress, Review, Done) in real time.',
      class: 'office-step-4'
    },
    {
      title: 'Share Board & Suite Controls',
      body: 'Use the top actions bar to <strong>Share Board</strong> with collaborators (generates instant invite links and QR codes), collapse the header for more workspace room, or manage room lifecycle.',
      class: 'office-step-5'
    }
  ];

  // Onboarding walkthrough tour logic
  useEffect(() => {
    const handleStartTour = () => setTourStep(0);
    window.addEventListener('start-trinetra-tour', handleStartTour);
    window.addEventListener('start-anonhub-tour', handleStartTour);

    if (roomName) {
      const hasSeenTour = localStorage.getItem('trinetra_office_tour_seen') || localStorage.getItem('anonhub_office_tour_seen');
      if (!hasSeenTour) {
        const t = setTimeout(() => setTourStep(0), 1500);
        return () => {
          clearTimeout(t);
          window.removeEventListener('start-trinetra-tour', handleStartTour);
          window.removeEventListener('start-anonhub-tour', handleStartTour);
        };
      }
    }

    return () => {
      window.removeEventListener('start-trinetra-tour', handleStartTour);
      window.removeEventListener('start-anonhub-tour', handleStartTour);
    };
  }, [roomName]);

  // Synchronize navigation tabs when walking through tour steps
  useEffect(() => {
    if (tourStep === 1) {
      setActiveTab('excel');
    } else if (tourStep === 2) {
      setActiveTab('word');
    } else if (tourStep === 3) {
      setActiveTab('notes');
    } else if (tourStep === 4) {
      setActiveTab('kanban');
    }
  }, [tourStep]);

  // Spreadsheet state (Default rows/cols structure mapping)
  const [sheetRows, setSheetRows] = useState(20);
  const [sheetCols, setSheetCols] = useState(8); // A to H
  const [sheetData, setSheetData] = useState({}); // { A1: "10", B1: "=A1+5" }
  const [selectedCell, setSelectedCell] = useState(null);
  const [cellFormulaInput, setCellFormulaInput] = useState('');
  const [tempCellInput, setTempCellInput] = useState('');
  const [editingCell, setEditingCell] = useState(null);

  const [wordContent, setWordContent] = useState('');
  const notesTimeoutRef = useRef(null);

  // Notes state
  const [notes, setNotes] = useState([]);
  const [activeNoteId, setActiveNoteId] = useState(null);
  const [notesSearch, setNotesSearch] = useState('');
  const [isFormattingAi, setIsFormattingAi] = useState(false);
  const [viewMode, setViewMode] = useState('original'); // 'original' | 'formatted'
  const [formattedContent, setFormattedContent] = useState(null); // stores AI-formatted content for active note

  // Kanban Board state
  const [kanbanTasks, setKanbanTasks] = useState([]); // [{ id, title, desc, status: 'todo' | 'progress' | 'done' }]
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [taskForm, setTaskForm] = useState({ id: '', title: '', desc: '', status: 'todo' });

  // Group Chat states
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isHeaderCollapsed, setIsHeaderCollapsed] = useState(false);
  const chatMessagesEndRef = useRef(null);

  useEffect(() => {
    if (chatMessagesEndRef.current) {
      chatMessagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Initial Authorization & Gateway
  // ─────────────────────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!roomName) return;

    // Retrieve cached token if it exists
    const cachedToken = localStorage.getItem(`trinetra-office-token-${roomName}`)
      || localStorage.getItem(`trinetra-office-token-${roomName.toLowerCase()}`)
      || localStorage.getItem(`anonhub-office-token-${roomName}`)
      || localStorage.getItem(`anonhub-office-token-${roomName.toLowerCase()}`)
      || '';

    // Instantiating Socket Connection
    const socket = initSocket();
    socketRef.current = socket;

    socket.connect();

    socket.on('connect', () => {
      // Handshake joining
      socket.emit('join office', {
        officeName: roomName,
        accessKey: sessionStorage.getItem(`accesskey_office_${roomName}`) || getCookie(`accesskey_office_${roomName}`) || '',
        ownerToken: cachedToken || ''
      });
    });

    socket.on('set username', (name) => {
      setUsername(name);
      document.cookie = `trinetra-username=${encodeURIComponent(name)}; path=/; SameSite=Lax`;
      document.cookie = `anonhub-username=${encodeURIComponent(name)}; path=/; SameSite=Lax`;
      sessionStorage.setItem('trinetra-username', name);
      sessionStorage.setItem('anonhub-username', name);
      if (socketRef.current) {
        socketRef.current.auth = { ...socketRef.current.auth, username: name };
      }
    });

    socket.on('username updated', (name) => {
      setUsername(name);
      document.cookie = `anonhub-username=${encodeURIComponent(name)}; path=/; SameSite=Lax`;
      sessionStorage.setItem('anonhub-username', name);
      if (socketRef.current) {
        socketRef.current.auth = { ...socketRef.current.auth, username: name };
      }
    });

    socket.on('is owner', (ownerStatus) => {
      setIsOwner(ownerStatus);
    });

    socket.on('set owner token', (token) => {
      localStorage.setItem(`anonhub-office-token-${roomName}`, token);
      localStorage.setItem(`anonhub-office-token-${roomName.toLowerCase()}`, token);
    });

    socket.on('room users', (roster) => {
      setUsers(roster);
    });

    // Receive all office suite data on join
    socket.on('office data', (data) => {
      try {
        setSheetData(JSON.parse(data.spreadsheet || '{}'));
      } catch(e) { setSheetData({}); }
      
      setWordContent(data.wordContent || '');

      try {
        const loadedNotes = JSON.parse(data.notes || '[]');
        setNotes(loadedNotes);
        if (loadedNotes.length > 0) setActiveNoteId(loadedNotes[0].id);
      } catch(e) { setNotes([]); }

      try {
        setKanbanTasks(JSON.parse(data.kanban || '[]'));
      } catch(e) { setKanbanTasks([]); }
    });

    // Real-time synchronization events
    socket.on('spreadsheet content', (data) => {
      try {
        setSheetData(JSON.parse(data || '{}'));
      } catch(e) {}
    });

    socket.on('word content', (content) => {
      setWordContent(content);
    });

    socket.on('office notes content', (data) => {
      try {
        setNotes(JSON.parse(data || '[]'));
      } catch(e) {}
    });

    socket.on('kanban content', (data) => {
      try {
        setKanbanTasks(JSON.parse(data || '[]'));
      } catch(e) {}
    });

    socket.on('access denied', ({ message }) => {
      setOverlayError(message || 'Incorrect access key.');
      navigate('/office');
    });

    socket.on('room deleted', ({ room, message }) => {
      alert(message || 'This office room has been permanently deleted by the owner.');
      navigate('/');
    });

    socket.on('chat message', (msg) => {
      setChatMessages(prev => [...prev, msg]);
    });

    socket.on('error', (msg) => {
      alert(`Error: ${msg}`);
    });

    return () => {
      socket.disconnect();
    };
  }, [roomName, navigate]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Action Handlers: Gateway Login
  // ─────────────────────────────────────────────────────────────────────────────

  const handleJoinOrCreateRoom = async (e) => {
    e.preventDefault();
    if (!roomInput.trim() || !accessKeyInput.trim()) {
      setOverlayError('Both room name and access key are required.');
      return;
    }
    setIsLoading(true);
    setOverlayError('');

    try {
      const res = await fetch(getApiUrl('/create-office'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: roomInput.trim(), accessKey: accessKeyInput.trim() })
      });
      let data = {};
      try {
        data = await res.json();
      } catch (e) {
        data = { error: `Server error: received non-JSON response (${res.status})` };
      }
      if (!res.ok) {
        setOverlayError(data.error || 'Access authorization failed.');
      } else {
        if (data.ownerToken) {
          localStorage.setItem(`trinetra-office-token-${roomInput.trim()}`, data.ownerToken);
          localStorage.setItem(`anonhub-office-token-${roomInput.trim()}`, data.ownerToken);
        }
        sessionStorage.setItem(`accesskey_office_${roomInput.trim()}`, accessKeyInput.trim());
        setCookie(`accesskey_office_${roomInput.trim()}`, accessKeyInput.trim());
        navigate(`/office/${encodeURIComponent(roomInput.trim())}`);
      }
    } catch (err) {
      console.error(err);
      setOverlayError(err.message || 'Could not connect to Office room.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteOfficeRoom = async () => {
    if (deleteConfirmText.trim().toLowerCase() !== roomName.trim().toLowerCase()) {
      setDeleteError(`Please type "${roomName}" exactly to confirm.`);
      return;
    }
    const ownerToken = localStorage.getItem(`trinetra-office-token-${roomName}`)
      || localStorage.getItem(`anonhub-office-token-${roomName}`)
      || localStorage.getItem(`owner_token_office_${roomName}`)
      || localStorage.getItem(`owner_token_${roomName}`);
    if (!ownerToken) {
      setDeleteError('Owner token not found in this browser session.');
      return;
    }
    setDeletingRoom(true);
    setDeleteError('');
    try {
      await deleteRoom('office', roomName, ownerToken);
      localStorage.removeItem(`trinetra-office-token-${roomName}`);
      localStorage.removeItem(`anonhub-office-token-${roomName}`);
      localStorage.removeItem(`owner_token_office_${roomName}`);
      localStorage.removeItem(`owner_token_${roomName}`);
      setShowDeleteModal(false);
      navigate('/');
    } catch (err) {
      setDeleteError(err.message || 'Failed to delete room.');
      setDeletingRoom(false);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // Action Handlers: Excel Spreadsheet
  // ─────────────────────────────────────────────────────────────────────────────

  const handleCellSelect = (colId, rowIdx) => {
    const cellId = colId + rowIdx;
    setSelectedCell(cellId);
    const val = sheetData[cellId] || '';
    setCellFormulaInput(val);
    setTempCellInput(val);
  };

  const handleCellChange = (cellId, value) => {
    const updated = { ...sheetData, [cellId]: value };
    setSheetData(updated);
    if (socketRef.current) {
      socketRef.current.emit('update spreadsheet', {
        officeName: roomName,
        spreadsheet: JSON.stringify(updated)
      });
    }
  };

  const handleFormulaBarChange = (e) => {
    const val = e.target.value;
    setCellFormulaInput(val);
    setTempCellInput(val);
  };

  const handleAddRow = () => {
    setSheetRows(r => r + 5);
  };

  const handleRemoveRow = () => {
    setSheetRows(r => Math.max(5, r - 5));
  };

  const handleAddCol = () => {
    setSheetCols(c => Math.min(c + 2, 26)); // Cap at Z columns (26)
  };

  const handleRemoveCol = () => {
    setSheetCols(c => Math.max(2, c - 2));
  };

  const handleClearSheet = () => {
    if (window.confirm("Are you sure you want to clear the entire spreadsheet?")) {
      setSheetData({});
      setSelectedCell(null);
      setCellFormulaInput('');
      setTempCellInput('');
      if (socketRef.current) {
        socketRef.current.emit('update spreadsheet', {
          officeName: roomName,
          spreadsheet: '{}'
        });
      }
    }
  };

  const exportToCSV = () => {
    let csv = '';
    // Headers
    for (let c = 0; c < sheetCols; c++) {
      csv += String.fromCharCode(65 + c) + (c === sheetCols - 1 ? '' : ',');
    }
    csv += '\n';

    // Rows
    for (let r = 1; r <= sheetRows; r++) {
      for (let c = 0; c < sheetCols; c++) {
        const cellId = String.fromCharCode(65 + c) + r;
        const evalVal = evaluateCell(cellId, sheetData);
        // escape commas
        const escaped = ('' + evalVal).replace(/"/g, '""');
        csv += `"${escaped}"` + (c === sheetCols - 1 ? '' : ',');
      }
      csv += '\n';
    }

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.setAttribute('download', `${roomName}_spreadsheet.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleSendChatMessage = (e) => {
    e.preventDefault();
    if (!chatInput.trim() || !socketRef.current) return;
    socketRef.current.emit('send chat message', { officeName: roomName, msg: chatInput.trim() });
    setChatInput('');
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // Action Handlers: Kanban Board
  // ─────────────────────────────────────────────────────────────────────────────

  const handleOpenTaskModal = (status, existingTask = null) => {
    if (existingTask) {
      setTaskForm({ id: existingTask.id, title: existingTask.title, desc: existingTask.desc || '', status: existingTask.status });
    } else {
      setTaskForm({ id: '', title: '', desc: '', status });
    }
    setShowTaskModal(true);
  };

  const handleSaveTask = (e) => {
    e.preventDefault();
    if (!taskForm.title.trim()) return;

    let updated;
    if (taskForm.id) {
      // Editing existing task
      updated = kanbanTasks.map(t =>
        t.id === taskForm.id
          ? { ...t, title: taskForm.title, desc: taskForm.desc, status: taskForm.status }
          : t
      );
    } else {
      // Creating new task
      const newTask = {
        id: Math.random().toString(36).substring(2, 9),
        title: taskForm.title.trim(),
        desc: taskForm.desc.trim(),
        status: taskForm.status
      };
      updated = [...kanbanTasks, newTask];
    }

    setKanbanTasks(updated);
    setShowTaskModal(false);
    setTaskForm({ id: '', title: '', desc: '', status: 'todo' });

    if (socketRef.current) {
      socketRef.current.emit('update kanban', {
        officeName: roomName,
        kanban: JSON.stringify(updated)
      });
    }
  };

  const handleDeleteTask = (taskId) => {
    if (!window.confirm('Delete this task?')) return;
    const updated = kanbanTasks.filter(t => t.id !== taskId);
    setKanbanTasks(updated);

    if (socketRef.current) {
      socketRef.current.emit('update kanban', {
        officeName: roomName,
        kanban: JSON.stringify(updated)
      });
    }
  };

  const handleMoveTask = (taskId, newStatus) => {
    const updated = kanbanTasks.map(t =>
      t.id === taskId ? { ...t, status: newStatus } : t
    );
    setKanbanTasks(updated);

    if (socketRef.current) {
      socketRef.current.emit('update kanban', {
        officeName: roomName,
        kanban: JSON.stringify(updated)
      });
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // Action Handlers: Smart Notes
  // ─────────────────────────────────────────────────────────────────────────────

  const getNoteTitle = (content) => {
    if (!content || !content.trim()) return 'Untitled Note';
    const lines = content.split('\n');
    const firstLine = lines[0].replace(/[#*_\-]/g, '').trim();
    return firstLine.substring(0, 24) || 'Untitled Note';
  };

  const handleAddNote = () => {
    const newNote = {
      id: Math.random().toString(36).substring(2, 9),
      content: '# New Note\nWrite notes here...',
      color: ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'][Math.floor(Math.random() * 5)],
      updatedAt: new Date().toISOString()
    };
    const updated = [newNote, ...notes];
    setNotes(updated);
    setActiveNoteId(newNote.id);
    if (socketRef.current) {
      socketRef.current.emit('update office notes', { officeName: roomName, notes: JSON.stringify(updated) });
    }
  };

  const handleDeleteNote = (id) => {
    if (!window.confirm('Delete this note permanently?')) return;
    const updated = notes.filter(n => n.id !== id);
    setNotes(updated);
    if (activeNoteId === id && updated.length > 0) {
      setActiveNoteId(updated[0].id);
    } else if (updated.length === 0) {
      setActiveNoteId(null);
    }
    if (socketRef.current) {
      socketRef.current.emit('update office notes', { officeName: roomName, notes: JSON.stringify(updated) });
    }
  };

  const handleNoteContentChange = (id, newContent) => {
    const updated = notes.map(n => 
      n.id === id 
        ? { ...n, content: newContent, updatedAt: new Date().toISOString() } 
        : n
    );
    setNotes(updated);
    if (socketRef.current) {
      if (notesTimeoutRef.current) clearTimeout(notesTimeoutRef.current);
      notesTimeoutRef.current = setTimeout(() => {
        socketRef.current.emit('update office notes', { officeName: roomName, notes: JSON.stringify(updated) });
      }, 400);
    }
  };

  const parseSmartNotes = (content) => {
    if (!content) return null;
    const lines = content.split('\n');
    return lines.map((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('# ')) {
        return <h1 key={idx} className="mt-2.5 mb-3 border-b border-border pb-1 text-[1.4rem] font-extrabold text-foreground">{trimmed.replace('# ', '')}</h1>;
      }
      if (trimmed.startsWith('## ')) {
        return <h2 key={idx} className="mt-3.5 mb-2 text-[1.15rem] font-bold text-foreground">{trimmed.replace('## ', '')}</h2>;
      }
      if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        return <li key={idx} className="mb-1 ml-4 list-disc text-[0.88rem] leading-[1.6] text-muted">{trimmed.replace(/^[-*]\s+/, '')}</li>;
      }
      if (trimmed === '') {
        return <div key={idx} className="h-3" />;
      }
      return <p key={idx} className="mt-0 mb-2.5 text-[0.88rem] leading-[1.6] text-muted">{line}</p>;
    });
  };

  // Toggle between original and AI-formatted view
  const toggleViewMode = () => {
    setViewMode(prev => {
      const newMode = prev === 'original' ? 'formatted' : 'original';
      // Store current view mode in localStorage for persistence
      localStorage.setItem(`office-board-view-mode-${roomName}`, newMode);
      return newMode;
    });
  };

  // Revert to original AI-organized content (undo button)
  const revertToOriginal = () => {
    setViewMode('original');
    setFormattedContent(null); // Clear saved formatted version
  };

  // Load saved view mode from localStorage
  useEffect(() => {
    if (roomName) {
      const savedViewMode = localStorage.getItem(`office-board-view-mode-${roomName}`);
      if (savedViewMode === 'formatted') {
        setViewMode('formatted');
      }
    }
  }, [roomName]);

    const handleAiOrganize = async () => {
    if (!activeNoteId) return;
    const note = notes.find(n => n.id === activeNoteId);
    if (!note || !note.content.trim()) return;

    setIsFormattingAi(true);
    setViewMode('original'); // Force display of original during processing
    try {
      const response = await fetch(getApiUrl('/api/ai-chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: `Please format and organize the following raw text note dump into a beautifully arranged structure with clear headings, title, body content, and bullet lists where appropriate. Keep the language natural and clear. Output ONLY the formatted text.\n\nRaw Note Dump:\n${note.content}`
        })
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      const organizedContent = data.response;
      
      setFormattedContent(organizedContent); // Store formatted version
      setViewMode('formatted'); // Switch to formatted view
      
      // Optionally save formatted version to the note but don't replace immediately
    } catch (err) {
      alert('Failed to organize note via AI.');
    } finally {
      setIsFormattingAi(false);
    }
  };


  // Persist state in localStorage when tab is not active
  useEffect(() => {
    if (!roomName) return;

    const saveStateToStorage = () => {
      if (activeTab !== 'excel') {
        localStorage.setItem(`office-${roomName}-sheetData`, JSON.stringify(sheetData));
      }
      if (activeTab !== 'word') {
        localStorage.setItem(`office-${roomName}-wordContent`, wordContent);
      }
      if (activeTab !== 'notes') {
        localStorage.setItem(`office-${roomName}-notes`, JSON.stringify(notes));
      }
      if (activeTab !== 'kanban') {
        localStorage.setItem(`office-${roomName}-kanbanTasks`, JSON.stringify(kanbanTasks));
      }
      localStorage.setItem(`office-${roomName}-activeTab`, activeTab);
    };

    const restoreStateFromStorage = () => {
      const savedSheetData = localStorage.getItem(`office-${roomName}-sheetData`);
      if (savedSheetData && activeTab === 'excel') {
        try {
          const parsed = JSON.parse(savedSheetData);
          if (JSON.stringify(parsed) !== JSON.stringify(sheetData)) {
            setSheetData(parsed);
          }
        } catch (e) {
          console.warn('Failed to restore sheet data:', e);
        }
      }

      const savedWordContent = localStorage.getItem(`office-${roomName}-wordContent`);
      if (savedWordContent && activeTab === 'word' && savedWordContent !== wordContent) {
        setWordContent(savedWordContent);
      }

      const savedNotes = localStorage.getItem(`office-${roomName}-notes`);
      if (savedNotes && activeTab === 'notes') {
        try {
          const parsedNotes = JSON.parse(savedNotes);
          if (JSON.stringify(parsedNotes) !== JSON.stringify(notes)) {
            setNotes(parsedNotes);
          }
        } catch (e) {
          console.warn('Failed to restore notes:', e);
        }
      }

      const savedKanbanTasks = localStorage.getItem(`office-${roomName}-kanbanTasks`);
      if (savedKanbanTasks && activeTab === 'kanban') {
        try {
          const parsedTasks = JSON.parse(savedKanbanTasks);
          if (JSON.stringify(parsedTasks) !== JSON.stringify(kanbanTasks)) {
            setKanbanTasks(parsedTasks);
          }
        } catch (e) {
          console.warn('Failed to restore kanban tasks:', e);
        }
      }

      const savedActiveTab = localStorage.getItem(`office-${roomName}-activeTab`);
      if (savedActiveTab) {
        setActiveTab(savedActiveTab);
      }
    };

    window.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        restoreStateFromStorage();
      } else {
        saveStateToStorage();
      }
    });

    window.addEventListener('beforeunload', saveStateToStorage);

    return () => {
      window.removeEventListener('visibilitychange', () => {});
      window.removeEventListener('beforeunload', saveStateToStorage);
    };
  }, [roomName, activeTab, sheetData, wordContent, notes, kanbanTasks]);

  // Auto-save state periodically
  useEffect(() => {
    if (!roomName) return;

    const interval = setInterval(() => {
      localStorage.setItem(`office-${roomName}-lastActive`, Date.now().toString());
      localStorage.setItem(`office-${roomName}-sheetData`, JSON.stringify(sheetData));
      localStorage.setItem(`office-${roomName}-wordContent`, wordContent);
      localStorage.setItem(`office-${roomName}-notes`, JSON.stringify(notes));
      localStorage.setItem(`office-${roomName}-kanbanTasks`, JSON.stringify(kanbanTasks));
    }, 5000);

    return () => clearInterval(interval);
  }, [roomName, sheetData, wordContent, notes, kanbanTasks]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Rendering Landing Page / Gateway Mode
  // ─────────────────────────────────────────────────────────────────────────────

  if (!roomName) {
    return (
      <div className="flex min-h-[calc(100dvh-var(--header-height,52px))] items-center justify-center bg-[var(--background-gradient)] px-3 py-4 md:min-h-[calc(100dvh-70px)] md:p-5">
        <div className="w-full max-w-full rounded-[14px] border border-border bg-surface/85 px-[18px] py-6 shadow-[0_20px_40px_rgba(0,0,0,0.3)] backdrop-blur-2xl md:max-w-[480px] md:rounded-2xl md:p-8">
          <div className="mb-7 text-center">
            <h2 className="mb-2.5 text-[1.45rem] font-extrabold text-foreground md:text-[1.8rem]">🏢 Connect to Office Board</h2>
            <p className="text-[0.95rem] leading-[1.5] text-muted">Collaboratively manage Spreadsheets, Rich Word Docs, Notes, and Kanban Boards in an anonymous workspace room.</p>
          </div>

          <form onSubmit={handleJoinOrCreateRoom} className="flex flex-col gap-5">
            {overlayError && (
              <div className="rounded-lg border border-red-500/20 bg-red-500/10 px-3.5 py-2.5 text-center text-[0.88rem] font-semibold text-red-500">{overlayError}</div>
            )}

            <div className={FORM_GROUP}>
              <label className={FORM_LABEL}>Workspace Room Name</label>
              <input
                type="text"
                className={FORM_INPUT}
                placeholder="e.g. project-planning"
                value={roomInput}
                onChange={e => setRoomInput(e.target.value)}
                required
              />
            </div>

            <div className={FORM_GROUP}>
              <label className={FORM_LABEL}>Room Access Key</label>
              <input
                type="password"
                className={FORM_INPUT}
                placeholder="Minimum 4 characters"
                value={accessKeyInput}
                onChange={e => setAccessKeyInput(e.target.value)}
                required
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="cursor-pointer rounded-[10px] border-none bg-[linear-gradient(135deg,var(--primary-color)_0%,var(--primary-hover)_100%)] p-3.5 text-base font-bold text-white shadow-[0_4px_12px_var(--accent-glow)] transition-all hover:-translate-y-px hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isLoading ? '🔌 Connecting...' : 'Create or Join Board'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Rendering In-Workspace Workspace
  // ─────────────────────────────────────────────────────────────────────────────

  return (
    <div className="flex h-[100dvh] min-h-[100dvh] max-w-[100vw] flex-col overflow-x-hidden bg-canvas p-0 text-foreground transition-all duration-300">

      {/* Workspace top bar header (Collapsible) */}
      {!isHeaderCollapsed && (
        <div className="z-10 flex shrink-0 flex-row flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/90 px-2 py-1.5 backdrop-blur-md sm:px-3 sm:py-2 md:px-6 md:py-3">
          <div className="flex min-w-0 max-w-[60%] items-center gap-2 md:max-w-none md:gap-4">
            <h2 className="m-0 max-w-[120px] truncate text-[0.88rem] font-extrabold sm:max-w-[180px] sm:text-[0.95rem] md:max-w-none md:text-[1.25rem]">🏢 Office: {roomName}</h2>
            <span className="hidden rounded-[20px] border border-border bg-foreground/6 px-2.5 py-1 text-[0.8rem] text-muted md:inline-flex">Username: <strong className="ml-1 text-foreground">{username}</strong></span>
          </div>

          {/* Action controls */}
          <div className="ml-auto flex items-center gap-1.5 md:ml-0 md:gap-3">
            <div className="rounded-lg bg-blue-500/10 px-1.5 py-[3px] text-[0.68rem] font-semibold text-muted sm:px-2 sm:py-1 sm:text-[0.72rem] md:px-3 md:py-1.5 md:text-[0.85rem]">
              👥 {users.length} <span className="hidden md:inline">connected</span>
            </div>
            <button className={SHARE_BTN} onClick={() => setShowShareModal(true)} title="Share Board">
              <Link2 size={14} /> <span className="hidden md:inline">Share Board</span>
            </button>
            <button
              className={SHARE_BTN}
              onClick={() => setTourStep(0)}
              title="Start Onboarding Tour"
            >
              <HelpCircle size={14} /> <span className="hidden md:inline">Quick Guide</span>
            </button>
            {isOwner && (
              <button
                className="inline-flex min-h-[32px] min-w-[32px] cursor-pointer items-center justify-center gap-1 rounded-lg border-none bg-red-500 px-2 py-1.5 text-[0.78rem] font-bold text-white transition-all hover:bg-red-600 md:px-3.5 md:py-2 md:text-[0.85rem]"
                onClick={() => { setShowDeleteModal(true); setDeleteConfirmText(''); setDeleteError(''); }}
                title="Delete this room permanently"
              >
                <Trash2 size={14} /> <span className="hidden md:inline">Delete Room</span>
              </button>
            )}
            <Link to="/" onClick={() => deleteCookie(`accesskey_office_${roomName}`)} className={EXIT_BTN} title="Leave Suite">
              <LogOut size={14} /> <span className="hidden md:inline">Leave Suite</span>
            </Link>
            <button
              className="ml-1 inline-flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-lg border border-border bg-foreground/8 text-foreground transition-all hover:scale-105 hover:bg-primary hover:text-white"
              onClick={() => setIsHeaderCollapsed(true)}
              title="Collapse Header (Maximize Workspace)"
              aria-label="Collapse Header"
            >
              <ChevronUp size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Tabs list Nav Bar */}
      <div className={`flex shrink-0 flex-nowrap items-center justify-between gap-1 overflow-x-auto border-b border-border transition-all duration-200 [scrollbar-width:none] md:gap-2 ${
        isHeaderCollapsed ? 'bg-surface/95 px-3.5 pt-1 pb-0' : 'bg-surface/90 px-2 pt-1 pb-0 md:px-4 md:pt-1.5'
      }`}>
        {isHeaderCollapsed && (
          <div className="mr-2 flex items-center rounded-md bg-foreground/6 px-1.5 py-0.5 text-[0.75rem] font-bold whitespace-nowrap text-foreground md:px-2.5 md:text-[0.82rem]">
            <span className="max-w-[120px] truncate md:max-w-none">🏢 {roomName}</span>
          </div>
        )}

        <div className="flex flex-nowrap items-center gap-0.5 md:gap-1">
          {[
            { id: 'excel', label: 'Spreadsheet (Excel)', icon: <Table size={15} /> },
            { id: 'word', label: 'Document (Word)', icon: <FileText size={15} /> },
            { id: 'notes', label: 'Smart Notes', icon: <CheckSquare size={15} /> },
            { id: 'kanban', label: 'Kanban Board', icon: <ListTodo size={15} /> }
          ].map(tab => (
            <button
              key={tab.id}
              className={`flex shrink-0 cursor-pointer items-center gap-1 rounded-t-lg border border-b-0 px-2 py-[5px] text-[0.72rem] font-bold whitespace-nowrap transition-all sm:px-2.5 sm:py-1.5 sm:text-[0.76rem] md:gap-1.5 md:px-3.5 md:py-2 md:text-[0.82rem] ${
                activeTab === tab.id
                  ? '-mb-px border-border border-b border-b-[var(--light-color)] bg-canvas text-primary'
                  : 'border-transparent bg-transparent text-muted hover:bg-foreground/3 hover:text-foreground'
              }`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.icon} {tab.label}
            </button>
          ))}
        </div>

        {isHeaderCollapsed && (
          <div className="ml-auto flex items-center gap-1.5">
            <button
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-border bg-foreground/8 text-foreground transition-all hover:bg-primary hover:text-white"
              onClick={() => setShowShareModal(true)}
              title="Share Room Link"
            >
              <Link2 size={14} />
            </button>
            <button
              className="ml-1 inline-flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-lg border border-border bg-foreground/8 text-foreground transition-all hover:scale-105 hover:bg-primary hover:text-white"
              onClick={() => setIsHeaderCollapsed(false)}
              title="Expand Full Header"
              aria-label="Expand Full Header"
            >
              <ChevronDown size={16} />
            </button>
          </div>
        )}
      </div>

      {/* Main interactive window viewport */}
      <div className="relative flex-1 overflow-hidden bg-canvas">

        {/* TABS CONTAINER 1: EXCEL SPREADSHEET */}
        {activeTab === 'excel' && (
          <div className="flex h-full w-full min-w-0 flex-col overflow-hidden p-0">
            <SpreadsheetEditor
              roomName={roomName}
              username={username}
              isOwner={isOwner}
              initialData={sheetData}
              socketRef={socketRef}
              onWorkbookChange={(newWb) => setSheetData(newWb)}
            />
          </div>
        )}

        {/* TABS CONTAINER 2: WORD DOCUMENT */}
        {activeTab === 'word' && (
          <div className="flex h-full w-full min-w-0 flex-col overflow-hidden p-0">
            <WordEditor
              roomName={roomName}
              username={username}
              isOwner={isOwner}
              initialContent={wordContent}
              socketRef={socketRef}
              onContentChange={(newHtml) => setWordContent(newHtml)}
            />
          </div>
        )}

        {/* TABS CONTAINER 3: SMART NOTES */}
        {activeTab === 'notes' && (
          <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
            <div className="flex h-full flex-col overflow-y-auto bg-canvas md:grid md:grid-cols-[260px_1fr] md:overflow-hidden">

              {/* Sidebar list of notes */}
              <div className="flex h-auto max-h-[190px] shrink-0 flex-col border-r-0 border-b border-border bg-black/5 md:h-full md:max-h-none md:border-r md:border-b-0">
                <div className="flex flex-col gap-1.5 border-b border-border px-2.5 py-2 md:gap-2.5 md:p-3.5">
                  <button
                    className="cursor-pointer rounded-lg border-none bg-[linear-gradient(135deg,var(--primary-color)_0%,var(--primary-hover)_100%)] px-3 py-1.5 text-[0.8rem] font-bold text-white transition-all hover:-translate-y-px hover:opacity-90 md:p-2.5 md:text-[0.85rem]"
                    onClick={handleAddNote}
                  >
                    ➕ Add Note
                  </button>
                  <input
                    type="text"
                    className="rounded-md border border-border bg-foreground/3 px-3 py-2 text-base text-foreground outline-none focus:border-primary md:text-[0.82rem]"
                    placeholder="Search notes..."
                    value={notesSearch}
                    onChange={e => setNotesSearch(e.target.value)}
                  />
                </div>

                <div className="flex max-h-[110px] flex-1 flex-col gap-1 overflow-y-auto px-2 py-1 md:max-h-none md:gap-1.5 md:p-2">
                  {notes.filter(n => {
                    const title = getNoteTitle(n.content).toLowerCase();
                    const body = n.content.toLowerCase();
                    const q = notesSearch.toLowerCase();
                    return title.includes(q) || body.includes(q);
                  }).map(n => (
                    <div
                      key={n.id}
                      className={`cursor-pointer rounded-lg border border-l-4 px-2.5 py-2 transition-all md:p-3 ${
                        n.id === activeNoteId
                          ? 'border-primary bg-primary/10'
                          : 'border-border bg-foreground/3 hover:bg-foreground/6'
                      }`}
                      style={{ borderLeftColor: n.color }}
                      onClick={() => {
                        setActiveNoteId(n.id);
                        setFormattedContent(null);
                        setViewMode('original');
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[0.85rem] font-bold text-foreground">{getNoteTitle(n.content)}</span>
                        <button
                          className="flex cursor-pointer items-center rounded border-none bg-transparent p-0.5 text-muted hover:bg-red-500/10 hover:text-red-500"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteNote(n.id);
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      <span className="mt-1 block text-[0.7rem] text-muted">
                        {new Date(n.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Note editor workspace split */}
              {activeNoteId ? (
                <div className="flex min-h-[420px] flex-1 flex-col md:grid md:h-full md:min-h-0 md:grid-cols-2">
                  <div className="flex min-h-[200px] flex-1 flex-col border-r-0 border-b border-border bg-surface md:h-full md:min-h-0 md:border-r md:border-b-0">
                    <div className="flex shrink-0 items-center justify-between border-b border-border bg-black/5 px-5 py-3">
                      <h3 className="m-0 text-[0.85rem] font-extrabold text-muted">📝 Raw Markdown Draft</h3>
                      <button
                        onClick={handleAiOrganize}
                        disabled={isFormattingAi}
                        className="flex cursor-pointer items-center gap-1.5 rounded-[20px] border-none bg-[linear-gradient(135deg,#8b5cf6_0%,#3b82f6_100%)] px-3 py-1.5 text-[0.78rem] font-bold text-white transition-all hover:-translate-y-px hover:shadow-[0_4px_10px_rgba(139,92,246,0.3)] disabled:opacity-60"
                      >
                        <Sparkles size={14} /> {isFormattingAi ? 'AI Organizing...' : 'AI Organize'}
                      </button>
                    </div>
                    <textarea
                      className="min-h-[160px] w-full flex-1 resize-none border-none bg-transparent p-3 font-sans text-base leading-[1.6] text-foreground outline-none md:min-h-0 md:p-5 md:text-[0.9rem]"
                      placeholder="Type note dump here (markdown header #, ## and list item - prefixes supported)..."
                      value={notes.find(n => n.id === activeNoteId)?.content || ''}
                      onChange={(e) => handleNoteContentChange(activeNoteId, e.target.value)}
                    />
                  </div>

                  <div className="flex min-h-[200px] flex-1 flex-col bg-surface md:h-full md:min-h-0">
                    <div className="flex shrink-0 items-center justify-between border-b border-border bg-black/5 px-5 py-3">
                      <h3 className="m-0 text-[0.85rem] font-extrabold text-muted">✨ Arranged Preview Layout</h3>
                      {formattedContent && (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={toggleViewMode}
                            className="cursor-pointer rounded-[20px] border border-border bg-canvas px-2.5 py-1 text-[0.72rem] font-semibold text-foreground transition-colors hover:bg-foreground/8"
                          >
                            Show {viewMode === 'original' ? 'AI Organized' : 'Original'}
                          </button>
                          <button
                            onClick={revertToOriginal}
                            className="cursor-pointer rounded-[20px] border border-red-500/25 bg-red-500/15 px-2.5 py-1 text-[0.72rem] font-semibold text-red-500 transition-colors hover:bg-red-500 hover:text-white"
                            title="Revert to original preview"
                          >
                            Undo
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="flex-1 overflow-y-auto p-5">
                      {parseSmartNotes(
                        (viewMode === 'formatted' && formattedContent)
                          ? formattedContent
                          : notes.find(n => n.id === activeNoteId)?.content
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-4 text-muted">
                  <FileText size={48} opacity={0.3} />
                  <p>No notes active. Click '➕ Add Note' to create your first note.</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TABS CONTAINER 4: KANBAN BOARD */}
        {activeTab === 'kanban' && (
          <div className="flex h-full w-full min-w-0 flex-col overflow-x-hidden overflow-y-auto bg-canvas px-2 py-3 md:p-6">
            <div className="flex h-full flex-row items-stretch gap-3 overflow-x-auto pb-3 snap-x snap-mandatory [scrollbar-width:thin] md:grid md:grid-cols-[repeat(auto-fit,minmax(280px,1fr))] md:items-start md:gap-5 md:overflow-visible md:pb-0">

              {/* Columns list */}
              {['todo', 'progress', 'done'].map(status => {
                const columnTitle = { todo: '📋 To Do', progress: '⚡ In Progress', done: '✅ Completed' }[status];
                const tasksInCol = kanbanTasks.filter(t => t.status === status);

                return (
                  <div
                    key={status}
                    className="flex h-full max-h-full w-[86vw] max-w-[320px] min-w-[250px] shrink-0 snap-center flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-[0_4px_12px_rgba(0,0,0,0.1)] sm:w-[82vw] sm:min-w-[260px] md:h-auto md:w-auto md:max-w-none md:min-w-0"
                  >
                    <div className="flex items-center justify-between border-b border-border bg-foreground/2 px-[18px] py-3.5">
                      <h4 className="m-0 text-[0.95rem] font-extrabold">{columnTitle} ({tasksInCol.length})</h4>
                      <button
                        className="flex cursor-pointer items-center justify-center rounded border-none bg-transparent p-1 text-primary transition-colors hover:bg-primary/12"
                        onClick={() => handleOpenTaskModal(status)}
                      >
                        <Plus size={14} />
                      </button>
                    </div>

                    <div className="flex max-h-[calc(100dvh-220px)] min-h-[150px] flex-col gap-2 overflow-y-auto p-2.5 md:max-h-none md:gap-3 md:p-3.5">
                      {tasksInCol.length === 0 ? (
                        <div className="rounded-lg border-[1.5px] border-dashed border-border p-6 text-center text-[0.78rem] text-muted italic">Empty column</div>
                      ) : (
                        tasksInCol.map(task => (
                          <div
                            key={task.id}
                            className="flex flex-col gap-2 rounded-lg border border-border bg-canvas px-3 py-2.5 shadow-[0_2px_6px_rgba(0,0,0,0.1)] transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-[0_6px_14px_rgba(0,0,0,0.2)] md:px-3.5 md:py-3"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <h5 className="m-0 text-[0.88rem] leading-[1.4] font-bold">{task.title}</h5>
                              <div className="flex gap-1">
                                <button
                                  className="flex min-h-[36px] min-w-[36px] cursor-pointer items-center justify-center rounded border-none bg-transparent p-0.5 text-muted transition-colors hover:bg-foreground/8 hover:text-foreground md:min-h-0 md:min-w-0"
                                  onClick={() => handleOpenTaskModal(status, task)}
                                  title="Edit Task"
                                >
                                  <Edit3 size={11} />
                                </button>
                                <button
                                  className="flex min-h-[36px] min-w-[36px] cursor-pointer items-center justify-center rounded border-none bg-transparent p-0.5 text-muted transition-colors hover:bg-red-500/10 hover:text-red-500 md:min-h-0 md:min-w-0"
                                  onClick={() => handleDeleteTask(task.id)}
                                  title="Delete Task"
                                >
                                  <Trash2 size={11} />
                                </button>
                              </div>
                            </div>
                            {task.desc && <p className="m-0 text-[0.78rem] leading-[1.4] whitespace-pre-wrap text-muted">{task.desc}</p>}

                            <div className="mt-1 flex items-center justify-between border-t border-border/50 pt-2">
                              {status !== 'todo' && (
                                <button
                                  className="min-h-[36px] min-w-[36px] cursor-pointer rounded border-none bg-transparent p-0.5 text-[0.8rem] hover:bg-foreground/8 md:min-h-0 md:min-w-0"
                                  onClick={() => handleMoveTask(task.id, status === 'done' ? 'progress' : 'todo')}
                                  title="Shift Left"
                                >
                                  ◀️
                                </button>
                              )}
                              <span className="text-[0.65rem] font-extrabold text-muted uppercase opacity-60">{status}</span>
                              {status !== 'done' && (
                                <button
                                  className="min-h-[36px] min-w-[36px] cursor-pointer rounded border-none bg-transparent p-0.5 text-[0.8rem] hover:bg-foreground/8 md:min-h-0 md:min-w-0"
                                  onClick={() => handleMoveTask(task.id, status === 'todo' ? 'progress' : 'done')}
                                  title="Shift Right"
                                >
                                  ▶️
                                </button>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

      </div>

      {/* Share / Invite Modal */}
      {showShareModal && (
        <div className={LIGHTBOX_BACKDROP} onClick={() => setShowShareModal(false)}>
          <div className={MODAL_CARD} onClick={e => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="m-0 text-[1.1rem] font-bold text-foreground">🔗 Invite to Office Board</h3>
              <button
                className="flex cursor-pointer items-center rounded-md border-none bg-transparent p-1 text-muted transition-colors hover:bg-red-500/10 hover:text-red-500"
                onClick={() => setShowShareModal(false)}
              >
                <X size={18} />
              </button>
            </div>
            <p className="mb-4 text-[0.85rem] leading-[1.5] text-muted">
              Share this link to collaborate in <strong>{roomName}</strong>.
            </p>
            <div className="flex flex-col gap-2 md:flex-row">
              <input
                type="text"
                className="min-w-0 flex-1 rounded-lg border border-border bg-canvas px-3.5 py-2.5 font-mono text-[0.82rem] text-foreground outline-none"
                value={`${window.location.origin}/office/${encodeURIComponent(roomName)}`}
                readOnly
                onClick={e => e.target.select()}
              />
              <button
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border-none bg-primary px-4 py-2.5 text-[0.82rem] font-bold whitespace-nowrap text-white transition-all hover:brightness-115 md:w-auto"
                onClick={() => {
                  const link = `${window.location.origin}/office/${encodeURIComponent(roomName)}`;
                  if (navigator.clipboard?.writeText) {
                    navigator.clipboard.writeText(link).catch(() => {});
                  }
                }}
              >
                Copy Link
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Kanban Task Modal */}
      {showTaskModal && (
        <div className={LIGHTBOX_BACKDROP}>
          <div className={`${MODAL_CARD} max-w-[440px]`} onClick={e => e.stopPropagation()}>
            <div className="mb-5 flex items-center justify-between">
              <h3 className="m-0 text-[1.15rem] font-extrabold">{taskForm.id ? '✏️ Edit Task' : '➕ Add Task'}</h3>
              <button
                className="cursor-pointer border-none bg-transparent text-muted hover:text-foreground"
                onClick={() => setShowTaskModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveTask} className="flex flex-col gap-4">
              <div className={FORM_GROUP}>
                <label className={FORM_LABEL}>Task Title</label>
                <input
                  type="text"
                  className={FORM_INPUT}
                  placeholder="Task title..."
                  value={taskForm.title}
                  onChange={e => setTaskForm({ ...taskForm, title: e.target.value })}
                  required
                />
              </div>

              <div className={FORM_GROUP}>
                <label className={FORM_LABEL}>Description</label>
                <textarea
                  className={`${FORM_INPUT} min-h-[100px] resize-y`}
                  placeholder="Task description (optional)..."
                  value={taskForm.desc}
                  onChange={e => setTaskForm({ ...taskForm, desc: e.target.value })}
                />
              </div>

              <div className={FORM_GROUP}>
                <label className={FORM_LABEL}>Status</label>
                <select
                  className={FORM_INPUT}
                  value={taskForm.status}
                  onChange={e => setTaskForm({ ...taskForm, status: e.target.value })}
                >
                  <option value="todo">To Do</option>
                  <option value="progress">In Progress</option>
                  <option value="done">Completed</option>
                </select>
              </div>

              <div className="mt-2.5 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowTaskModal(false)}
                  className="cursor-pointer rounded-lg border border-border bg-transparent px-4 py-2.5 text-[0.85rem] font-bold text-foreground transition-colors hover:bg-foreground/5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="cursor-pointer rounded-lg border-none bg-[linear-gradient(135deg,var(--primary-color)_0%,var(--primary-hover)_100%)] px-4 py-2.5 text-[0.85rem] font-bold text-white transition-all hover:shadow-[0_4px_12px_var(--accent-glow)]"
                >
                  Save Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Group Chat Drawer Floating Button */}
      <div className="fixed right-auto bottom-6 left-6 z-[990] h-14 w-14 sm:right-24 sm:left-auto">
        <button
          className={`flex h-14 w-14 cursor-pointer items-center justify-center rounded-full border-none text-white shadow-[0_4px_16px_var(--accent-glow)] transition-all hover:-translate-y-0.5 hover:scale-108 ${
            isChatOpen
              ? 'bg-foreground/90'
              : 'bg-[linear-gradient(135deg,var(--primary-color)_0%,var(--primary-hover)_100%)]'
          }`}
          onClick={() => setIsChatOpen(prev => !prev)}
          title="Open Room Group Chat"
          aria-label="Open Room Group Chat"
        >
          <MessageSquare size={20} />
        </button>
      </div>

      {/* ── Room Deletion Confirmation Modal (Owner) ────────────────────── */}
      {showDeleteModal && (
        <div className={LIGHTBOX_BACKDROP} onClick={() => !deletingRoom && setShowDeleteModal(false)}>
          <div className={`${MODAL_CARD} max-w-[420px] border-[1.5px] border-red-500`} onClick={e => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="m-0 flex items-center gap-2 text-[1.1rem] font-bold text-red-500">
                <AlertTriangle size={18} /> Delete Office Room Permanently?
              </h3>
              <button
                className="flex cursor-pointer items-center rounded-md border-none bg-transparent p-1 text-muted hover:bg-red-500/10 hover:text-red-500"
                onClick={() => !deletingRoom && setShowDeleteModal(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <p className="mb-4 text-[0.85rem] leading-[1.6] text-foreground">
              All spreadsheets, documents, notes, and kanban boards associated with <strong>{roomName}</strong> will be permanently removed. This action <strong>cannot be undone</strong>.
            </p>
            <div className="my-3.5">
              <label className="mb-1.5 block text-[0.82rem] font-semibold text-muted">
                Please type <strong>{roomName}</strong> to confirm:
              </label>
              <input
                type="text"
                className={`${FORM_INPUT} border-red-500`}
                placeholder={roomName}
                value={deleteConfirmText}
                onChange={e => { setDeleteConfirmText(e.target.value); setDeleteError(''); }}
                disabled={deletingRoom}
                autoFocus
              />
              {deleteError && <p className="mt-1.5 rounded-[5px] border border-red-500/20 bg-red-500/10 px-2 py-[5px] text-[0.74rem] font-semibold text-red-500">{deleteError}</p>}
            </div>
            <div className="mt-4 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                disabled={deletingRoom}
                className="cursor-pointer rounded-lg border border-border bg-transparent px-4 py-2 text-sm font-semibold text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteOfficeRoom}
                disabled={deletingRoom || deleteConfirmText.trim().toLowerCase() !== roomName.trim().toLowerCase()}
                className="rounded-lg border-none bg-red-500 px-[18px] py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {deletingRoom ? 'Deleting...' : 'Permanently Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div
        className={`fixed right-auto bottom-[calc(86px+env(safe-area-inset-bottom,0px))] left-3 z-[980] flex h-[min(420px,62dvh)] w-[calc(100vw-24px)] flex-col overflow-hidden rounded-xl border border-white/10 bg-slate-900/92 shadow-[0_12px_40px_rgba(0,0,0,0.3)] backdrop-blur-[20px] transition-all duration-250 sm:right-24 sm:bottom-[90px] sm:left-auto sm:h-[460px] sm:w-[340px] ${
          isChatOpen ? 'pointer-events-auto scale-100 opacity-100' : 'pointer-events-none scale-[0.92] opacity-0'
        }`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-white/8 bg-black/18 px-4 py-3 text-white">
          <div className="flex items-center gap-2 text-[0.95rem] font-bold">
            <MessageSquare className="text-primary" size={18} />
            <span>Office Chat ({users.length})</span>
          </div>
          <button
            className="flex cursor-pointer items-center justify-center rounded border-none bg-transparent p-1 text-white/60 transition-colors hover:bg-white/10 hover:text-white"
            onClick={() => setIsChatOpen(false)}
            title="Close Chat"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3 [scrollbar-width:thin]">
          <div className="flex flex-col gap-2.5">
            {chatMessages.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-slate-400">
                No messages yet. Send a message to start collaborating!
              </div>
            ) : (
              chatMessages.map((msg, index) => {
                const isMe = msg.username === username;
                return (
                  <div key={index} className={`flex w-full ${isMe ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`flex max-w-[85%] flex-col rounded-lg px-3 py-2 text-[0.82rem] leading-[1.4] shadow-sm ${
                        isMe
                          ? 'rounded-br-[2px] bg-[linear-gradient(135deg,var(--primary-color)_0%,var(--primary-hover)_100%)] text-white'
                          : 'rounded-bl-[2px] border border-white/5 bg-white/8 text-slate-200'
                      }`}
                    >
                      {!isMe && <div className="mb-0.5 text-[0.7rem] font-bold text-white/50">{msg.username}</div>}
                      <div>{msg.msg}</div>
                      <div className="mt-1 self-end text-[0.62rem] text-white/40">{msg.time}</div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatMessagesEndRef} />
          </div>
        </div>

        <form onSubmit={handleSendChatMessage} className="flex shrink-0 gap-2 border-t border-white/5 bg-black/12 px-3 py-2">
          <input
            type="text"
            className="min-w-0 flex-1 rounded-[20px] border-[1.5px] border-white/10 bg-black/20 px-3 py-1.5 text-base text-white outline-none transition-colors focus:border-primary md:text-[0.8rem]"
            placeholder="Type a message..."
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
          />
          <button
            type="submit"
            className="flex h-[30px] w-[30px] shrink-0 cursor-pointer items-center justify-center rounded-full border-none bg-primary text-white transition-transform hover:scale-108 disabled:cursor-not-allowed disabled:opacity-40"
            disabled={!chatInput.trim()}
          >
            <Send size={14} />
          </button>
        </form>
      </div>

      {tourStep >= 0 && steps[tourStep] && (
        <div className={`tour-tooltip-card ${steps[tourStep].class}`}>
          <div className="tour-tooltip-header">
            <h4>{steps[tourStep].title}</h4>
            <span className="tour-tooltip-badge">Step {tourStep + 1} of {steps.length}</span>
          </div>
          <div className="tour-tooltip-body">
            <p dangerouslySetInnerHTML={{ __html: steps[tourStep].body }} />
          </div>
          <div className="tour-tooltip-footer">
            <button
              className="tour-skip-btn"
              onClick={() => {
                localStorage.setItem('trinetra_office_tour_seen', 'true');
                setTourStep(-1);
              }}
            >
              Skip
            </button>
            <button
              className="tour-next-btn"
              onClick={() => {
                if (tourStep < steps.length - 1) {
                  setTourStep(prev => prev + 1);
                } else {
                  localStorage.setItem('trinetra_office_tour_seen', 'true');
                  setTourStep(-1);
                }
              }}
            >
              {tourStep === steps.length - 1 ? 'Finish' : 'Next'}
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
