/**
 * @file whiteboardTemplates.js
 * @description Predefined starting board layouts built from native Fabric.js v7
 * JSON descriptors using unique _wbId values. Zero external dependencies.
 */

import { makeObjectId, buildArrowPath } from './whiteboardHelpers';

function mkRect(x, y, w, h, opts = {}) {
  return {
    type: 'Rect',
    _wbId: makeObjectId(),
    left: x,
    top: y,
    width: w,
    height: h,
    rx: opts.rx ?? 10,
    ry: opts.ry ?? 10,
    fill: opts.fill ?? 'rgba(241,245,249,0.65)',
    stroke: opts.stroke ?? '#64748b',
    strokeWidth: opts.strokeWidth ?? 2,
    strokeDashArray: opts.dash ?? null,
    strokeUniform: true,
    _wbType: opts._wbType ?? 'rect',
    _wbFrameName: opts._wbFrameName,
    _wbFrameBg: opts._wbFrameBg,
    _wbFrameOrder: opts._wbFrameOrder
  };
}

function mkText(x, y, text, opts = {}) {
  return {
    type: 'IText',
    _wbId: makeObjectId(),
    left: x,
    top: y,
    text,
    fontSize: opts.fontSize ?? 18,
    fontWeight: opts.fontWeight ?? 'bold',
    fill: opts.fill ?? '#0f172a',
    backgroundColor: opts.bg ?? '',
    fontFamily: 'Inter, system-ui, sans-serif',
    padding: opts.padding ?? 0,
    _wbType: opts._wbType ?? 'text',
    _wbNoteColor: opts._wbNoteColor,
    _wbAuthor: opts._wbAuthor
  };
}

function mkNote(x, y, text, colorId = 'yellow', bg = '#fef08a', fg = '#1e293b') {
  return {
    ...mkText(x, y, text, { fontSize: 15, fontWeight: 'normal', fill: fg, bg, padding: 14, _wbType: 'sticky', _wbNoteColor: colorId, _wbAuthor: 'Template' }),
    width: 170
  };
}

function mkArrow(x1, y1, x2, y2, stroke = '#475569') {
  return {
    type: 'Path',
    _wbId: makeObjectId(),
    path: buildArrowPath(x1, y1, x2, y2, 12, false),
    stroke,
    fill: 'transparent',
    strokeWidth: 2,
    strokeLineCap: 'round',
    strokeLineJoin: 'round',
    _wbType: 'arrow',
    _wbArrowType: 'arrow'
  };
}

function mkFrame(x, y, w, h, name, bg, order = 0) {
  return mkRect(x, y, w, h, {
    fill: bg,
    stroke: '#64748b',
    dash: [8, 5],
    rx: 12,
    ry: 12,
    _wbType: 'frame',
    _wbFrameName: name,
    _wbFrameBg: bg,
    _wbFrameOrder: order
  });
}

export const WHITEBOARD_TEMPLATES = [
  {
    id: 'blank',
    name: 'Blank Board',
    description: 'Start from a clean infinite canvas.',
    accent: '#64748b',
    build: () => []
  },
  {
    id: 'brainstorming',
    name: 'Brainstorming',
    description: 'Freeform sticky-note cluster board for ideas.',
    accent: '#f59e0b',
    build: () => [
      mkFrame(40, 40, 760, 420, 'Brainstorming Ideas', 'rgba(254, 243, 199, 0.4)', 0),
      mkText(70, 68, 'Big Ideas & Wild Concepts', { fontSize: 22, fill: '#78350f' }),
      mkNote(70, 120, 'Idea #1\nQuick win to ship', 'yellow', '#fef08a', '#1e293b'),
      mkNote(290, 120, 'Idea #2\nUser pain point', 'pink', '#fbcfe8', '#831843'),
      mkNote(510, 120, 'Idea #3\nAutomation opportunity', 'blue', '#bae6fd', '#0c4a6e'),
      mkNote(180, 270, 'Vote & Prioritize\nTop picks here', 'green', '#bbf7d0', '#14532d'),
      mkNote(420, 270, 'Open Question\nNeed research?', 'purple', '#e9d5ff', '#581c87')
    ]
  },
  {
    id: 'mindmap',
    name: 'Mind Map',
    description: 'Central topic branching out into sub-ideas.',
    accent: '#8b5cf6',
    build: () => [
      mkFrame(20, 20, 820, 460, 'Mind Map', 'rgba(243, 232, 255, 0.35)', 0),
      mkRect(330, 200, 180, 72, { fill: '#7c3aed', stroke: '#5b21b6', rx: 16, ry: 16 }),
      mkText(365, 224, 'Central Topic', { fontSize: 18, fill: '#ffffff' }),
      mkArrow(330, 220, 210, 120, '#7c3aed'),
      mkArrow(510, 220, 630, 120, '#7c3aed'),
      mkArrow(330, 252, 210, 355, '#7c3aed'),
      mkArrow(510, 252, 630, 355, '#7c3aed'),
      mkNote(55, 80, 'Branch A\nCore feature', 'blue', '#bae6fd', '#0c4a6e'),
      mkNote(630, 80, 'Branch B\nAudience', 'green', '#bbf7d0', '#14532d'),
      mkNote(55, 330, 'Branch C\nRisks', 'pink', '#fbcfe8', '#831843'),
      mkNote(630, 330, 'Branch D\nMetrics', 'orange', '#fed7aa', '#7c2d12')
    ]
  },
  {
    id: 'flowchart',
    name: 'Flowchart',
    description: 'Simple process flow with decision & outcome steps.',
    accent: '#0ea5e9',
    build: () => [
      mkFrame(30, 40, 820, 300, 'Process Flow', 'rgba(224, 242, 254, 0.38)', 0),
      mkRect(60, 150, 150, 64, { fill: '#e0f2fe', stroke: '#0284c7', rx: 32, ry: 32 }),
      mkText(110, 172, 'Start', { fontSize: 17, fill: '#0c4a6e' }),
      mkArrow(210, 182, 265, 182, '#0284c7'),
      mkRect(268, 150, 160, 64, { fill: '#ffffff', stroke: '#0284c7', rx: 8, ry: 8 }),
      mkText(298, 172, 'Process Step', { fontSize: 16, fill: '#0f172a' }),
      mkArrow(428, 182, 485, 182, '#0284c7'),
      mkRect(488, 150, 150, 64, { fill: '#fef3c7', stroke: '#d97706', rx: 8, ry: 8 }),
      mkText(522, 172, 'Review?', { fontSize: 16, fill: '#78350f' }),
      mkArrow(638, 182, 690, 182, '#059669'),
      mkRect(692, 150, 125, 64, { fill: '#dcfce7', stroke: '#059669', rx: 32, ry: 32 }),
      mkText(730, 172, 'Done', { fontSize: 17, fill: '#14532d' })
    ]
  },
  {
    id: 'swot',
    name: 'SWOT Analysis',
    description: 'Four quadrants for Strengths, Weaknesses, Opportunities, Threats.',
    accent: '#10b981',
    build: () => [
      mkFrame(30, 30, 380, 220, 'Strengths', 'rgba(220, 252, 231, 0.5)', 0),
      mkText(52, 52, 'Strengths', { fontSize: 18, fill: '#14532d' }),
      mkNote(52, 95, 'What we do best...', 'green', '#bbf7d0', '#14532d'),

      mkFrame(430, 30, 380, 220, 'Weaknesses', 'rgba(255, 228, 230, 0.5)', 1),
      mkText(452, 52, 'Weaknesses', { fontSize: 18, fill: '#881337' }),
      mkNote(452, 95, 'Where we can improve...', 'pink', '#fbcfe8', '#831843'),

      mkFrame(30, 270, 380, 220, 'Opportunities', 'rgba(224, 242, 254, 0.5)', 2),
      mkText(52, 292, 'Opportunities', { fontSize: 18, fill: '#0c4a6e' }),
      mkNote(52, 335, 'Growth areas...', 'blue', '#bae6fd', '#0c4a6e'),

      mkFrame(430, 270, 380, 220, 'Threats', 'rgba(254, 243, 199, 0.5)', 3),
      mkText(452, 292, 'Threats', { fontSize: 18, fill: '#78350f' }),
      mkNote(452, 335, 'External risks...', 'orange', '#fed7aa', '#7c2d12')
    ]
  },
  {
    id: 'kanban',
    name: 'Kanban Board',
    description: 'To Do, In Progress, and Done workflow columns.',
    accent: '#2563eb',
    build: () => [
      mkFrame(30, 30, 250, 440, 'To Do', 'rgba(241, 245, 249, 0.65)', 0),
      mkText(50, 52, 'To Do', { fontSize: 18, fill: '#0f172a' }),
      mkNote(50, 95, 'Task 1\nScope requirements', 'yellow', '#fef08a', '#1e293b'),
      mkNote(50, 225, 'Task 2\nDesign wireframe', 'blue', '#bae6fd', '#0c4a6e'),

      mkFrame(300, 30, 250, 440, 'In Progress', 'rgba(224, 242, 254, 0.45)', 1),
      mkText(320, 52, 'In Progress', { fontSize: 18, fill: '#0c4a6e' }),
      mkNote(320, 95, 'Task 3\nBuild API route', 'purple', '#e9d5ff', '#581c87'),

      mkFrame(570, 30, 250, 440, 'Done', 'rgba(220, 252, 231, 0.45)', 2),
      mkText(590, 52, 'Done', { fontSize: 18, fill: '#14532d' }),
      mkNote(590, 95, 'Task 0\nProject kickoff', 'green', '#bbf7d0', '#14532d')
    ]
  },
  {
    id: 'project',
    name: 'Project Planning',
    description: 'Goals, timeline milestones, and action owners.',
    accent: '#e11d48',
    build: () => [
      mkFrame(30, 30, 780, 170, 'Goals & Scope', 'rgba(255, 228, 230, 0.4)', 0),
      mkText(52, 52, 'Project Goals & Success Metrics', { fontSize: 20, fill: '#881337' }),
      mkNote(52, 95, 'Primary Goal:\nLaunch v1 milestone', 'pink', '#fbcfe8', '#831843'),
      mkNote(280, 95, 'Key Metric:\n99.9% uptime', 'blue', '#bae6fd', '#0c4a6e'),

      mkFrame(30, 220, 780, 220, 'Milestones & Owners', 'rgba(241, 245, 249, 0.55)', 1),
      mkText(52, 242, 'Timeline', { fontSize: 18, fill: '#0f172a' }),
      mkNote(52, 285, 'Week 1\nArchitecture', 'yellow', '#fef08a', '#1e293b'),
      mkNote(290, 285, 'Week 2\nImplementation', 'orange', '#fed7aa', '#7c2d12'),
      mkNote(528, 285, 'Week 3\nQA & Release', 'green', '#bbf7d0', '#14532d')
    ]
  },
  {
    id: 'meeting',
    name: 'Meeting Notes',
    description: 'Agenda, key decisions, and action items.',
    accent: '#0d9488',
    build: () => [
      mkFrame(30, 30, 780, 420, 'Meeting Notes', 'rgba(220, 252, 231, 0.35)', 0),
      mkText(55, 55, 'Meeting Notes — Date / Topic', { fontSize: 22, fill: '#0f172a' }),
      mkNote(55, 110, 'Agenda\n• Check-in\n• Blockers\n• Next steps', 'blue', '#bae6fd', '#0c4a6e'),
      mkNote(300, 110, 'Key Decisions\n• Ship Phase 4\n• Freeze schema', 'green', '#bbf7d0', '#14532d'),
      mkNote(545, 110, 'Action Items\n• Owner A: QA\n• Owner B: Docs', 'yellow', '#fef08a', '#1e293b')
    ]
  }
];
