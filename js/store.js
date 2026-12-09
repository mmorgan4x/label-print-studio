// App state, saved to localStorage, plus per-tab undo history (also saved, under its own key).
import { DEFAULT_TEMPLATE, isEmptyRow } from './model.js';
import { DEFAULT_COLUMNS, DEFAULT_TEMPLATE as DEFAULT_FORMAT } from './fields.js';

// v2: free-form columns. Tabs: {id, name, cols: [{id, name}], rows: [{id, print, cells: {colId: text}}], colWidths}.
const KEY = 'label-print-studio:v2';
const UNDO_KEY = 'label-print-studio:v2:undo';
const UNDO_KEEP = 50; // steps per tab that survive a reload
const UNDO_MAX_CHARS = 2_000_000; // stay well inside the browser's ~5 MB storage

export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

export const blankRow = () => ({ id: uid(), print: true, cells: {} });
export const newCol = (name) => ({ id: uid(), name });
export const defaultStyle = () => ({ font: 'Calibri', size: 11, align: 'left', valign: 'middle', bold: 'none', color: '#000000' });

// cols: column objects (default: the standard contact columns).
export function newTab(name, rows = [], cols = DEFAULT_COLUMNS.map(newCol)) {
  return { id: uid(), name, cols, rows, colWidths: {} };
}
// Output settings shared by all tabs.
export const defaults = () => ({
  printHintOff: false, dupesOff: false, pdfBrowser: false, printPages: false, theme: 'system', split: null, collapsed: null, gridZoom: 1, docZoom: 0.8, view: 'labels',
  recentFonts: [], installedFonts: [], customSheets: [],
  allTabs: true,
  out: { template: DEFAULT_TEMPLATE, format: DEFAULT_FORMAT, copies: 'auto', start: 0, style: defaultStyle() },
  email: { sep: ';', names: false, col: 'auto' },
  phone: { sep: '\n', names: false, col: 'auto' },
});

function normalizeTab(t) {
  const out = { ...newTab(t.name || 'List', [], []), ...t, colWidths: { ...(t.colWidths || {}) } };
  out.cols = (t.cols || []).map((c) => ({ id: c.id || uid(), name: String(c.name ?? '') }));
  out.rows = (t.rows || []).map((r) => ({ id: r.id || uid(), print: r.print !== false, cells: { ...(r.cells || {}) }, ...(r.fill ? { fill: { ...r.fill } } : {}) }));
  return out;
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.version === 2 && Array.isArray(s.tabs) && s.tabs.length) {
      s.tabs = s.tabs.map(normalizeTab);
      if (!s.tabs.some((t) => t.id === s.activeId)) s.activeId = s.tabs[0].id;
      const d = defaults();
      return { ...d, ...s, out: { ...d.out, ...(s.out || {}), style: { ...d.out.style, ...(s.out?.style || {}) } }, email: { ...d.email, ...(s.email || {}) }, phone: { ...d.phone, ...(s.phone || {}) } };
    }
  } catch { /* fall through to a fresh state */ }
  const t = newTab('List 1');
  return { version: 2, tabs: [t], activeId: t.id, ...defaults() };
}

export const state = load();

let timer = null;
let onError = () => {};
export const onSaveError = (fn) => { onError = fn; };
const changeListeners = [];
export const onChange = (fn) => changeListeners.push(fn);
export function save() {
  trackChange();
  for (const fn of changeListeners) fn();
  clearTimeout(timer);
  timer = setTimeout(saveNow, 250);
}
let wiped = false;
// Deletes everything saved in this browser; the caller reloads the page.
export function resetAll() {
  wiped = true;
  clearTimeout(timer);
  localStorage.removeItem(KEY);
  localStorage.removeItem(UNDO_KEY);
}
export function saveNow() {
  clearTimeout(timer);
  timer = null;
  if (wiped) return;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { onError(e); }
  saveHistory();
}
window.addEventListener('pagehide', () => { if (timer) saveNow(); });

// Drop trailing empty rows so "rows" always ends with real data.
export function trimRows(tab) {
  const rs = tab.rows;
  while (rs.length && isEmptyRow(rs[rs.length - 1]) && rs[rs.length - 1].print !== false) rs.pop();
}

// ---- Undo / redo ----
// One history for the whole document: worksheets plus label, email and phone settings. Every save() compares
// the document with the last known version and records a step when it changed, so any change is undoable.
// View settings (zoom, pane split, theme, active tab) are not part of it.
const docJSON = () => JSON.stringify({ tabs: state.tabs, out: state.out, email: state.email, phone: state.phone, allTabs: state.allTabs, customSheets: state.customSheets });
let base = docJSON();
let undoStack = [], redoStack = [];
// Changes that pass the same coalesce key back to back (e.g. one drag) make one step.
let pendingKey = null, lastKey = null;
export const coalesceNext = (key) => { pendingKey = key || null; };
function trackChange() {
  const j = docJSON();
  const key = pendingKey;
  pendingKey = null;
  if (j === base) return;
  if (!(key && key === lastKey)) {
    undoStack.push(base);
    if (undoStack.length > 200) undoStack.shift();
  }
  lastKey = key;
  redoStack.length = 0;
  base = j;
}
function applyDoc(j) {
  const d = JSON.parse(j);
  Object.assign(state, { tabs: d.tabs, out: d.out, email: d.email, phone: d.phone, allTabs: d.allTabs, customSheets: d.customSheets });
  if (!state.tabs.some((t) => t.id === state.activeId)) state.activeId = state.tabs[0].id;
}
function step(from, to) {
  if (!from.length) return false;
  to.push(base);
  base = from.pop();
  applyDoc(base);
  lastKey = null;
  return true;
}
export const undo = () => step(undoStack, redoStack);
export const redo = () => step(redoStack, undoStack);
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;
// The next change starts a new step even if it comes quickly.
export const breakCoalesce = () => { lastKey = null; };

// Saved history: the newest UNDO_KEEP steps, trimmed further if too big. Restored only if it matches the saved
// document, so it can never apply to different data. Losing it is harmless.
function saveHistory() {
  const h = { base, undo: undoStack.slice(-UNDO_KEEP), redo: redoStack.slice(-UNDO_KEEP) };
  let json = JSON.stringify(h);
  while (json.length > UNDO_MAX_CHARS && (h.undo.length || h.redo.length)) {
    if (h.redo.length) h.redo.shift(); else h.undo.shift();
    json = JSON.stringify(h);
  }
  try { localStorage.setItem(UNDO_KEY, json); } catch { try { localStorage.removeItem(UNDO_KEY); } catch { /* ignore */ } }
}
try {
  const h = JSON.parse(localStorage.getItem(UNDO_KEY) || 'null');
  if (h && h.base === base && Array.isArray(h.undo) && Array.isArray(h.redo)) { undoStack = h.undo; redoStack = h.redo; }
} catch { /* start with no history */ }
