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
export const defaultStyle = () => ({ font: 'Arial', size: 11, align: 'left', valign: 'middle', bold: 'none', color: '#000000' });

// cols: column objects (default: the standard contact columns).
export function newTab(name, rows = [], cols = DEFAULT_COLUMNS.map(newCol)) {
  return { id: uid(), name, cols, rows, colWidths: {} };
}
// Output settings shared by all tabs.
export const defaults = () => ({
  printHintOff: false, theme: 'system', split: null, gridZoom: 1, docZoom: 0.8, view: 'labels',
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
const hist = new Map();
// Saved history: the newest UNDO_KEEP steps per tab, trimmed further if it gets too big. Losing it is harmless.
function saveHistory() {
  const out = {};
  for (const t of state.tabs) {
    const h = hist.get(t.id);
    if (h && (h.undo.length || h.redo.length)) out[t.id] = { undo: h.undo.slice(-UNDO_KEEP), redo: h.redo.slice(-UNDO_KEEP) };
  }
  let json = JSON.stringify(out);
  while (json.length > UNDO_MAX_CHARS) {
    const big = Object.values(out).filter((h) => h.undo.length || h.redo.length).sort((a, b) => (b.undo.length + b.redo.length) - (a.undo.length + a.redo.length))[0];
    if (!big) break;
    if (big.redo.length) big.redo.shift(); else big.undo.shift();
    json = JSON.stringify(out);
  }
  try { localStorage.setItem(UNDO_KEY, json); } catch { try { localStorage.removeItem(UNDO_KEY); } catch { /* ignore */ } }
}
try {
  const saved = JSON.parse(localStorage.getItem(UNDO_KEY) || '{}');
  for (const t of state.tabs) {
    const h = saved[t.id];
    if (h && Array.isArray(h.undo) && Array.isArray(h.redo)) hist.set(t.id, { undo: h.undo, redo: h.redo, key: null });
  }
} catch { /* start with no history */ }
const H = (tab) => {
  if (!hist.has(tab.id)) hist.set(tab.id, { undo: [], redo: [], key: null });
  return hist.get(tab.id);
};
const snap = (tab) => ({ rows: structuredClone(tab.rows), cols: structuredClone(tab.cols), sort: tab.sort || null });

// Call before changing a tab's rows. Calls with the same key in a row share one undo step.
export function record(tab, key) {
  const h = H(tab);
  if (key && h.key === key) return;
  h.undo.push(snap(tab));
  if (h.undo.length > 200) h.undo.shift();
  h.redo.length = 0;
  h.key = key || null;
}
export const breakCoalesce = (tab) => { H(tab).key = null; };
function step(tab, from, to) {
  const h = H(tab);
  if (!h[from].length) return false;
  h[to].push(snap(tab));
  const s = h[from].pop();
  tab.rows = s.rows;
  tab.cols = s.cols;
  tab.sort = s.sort;
  h.key = null;
  return true;
}
export const undo = (tab) => step(tab, 'undo', 'redo');
export const redo = (tab) => step(tab, 'redo', 'undo');
export const canUndo = (tab) => H(tab).undo.length > 0;
export const canRedo = (tab) => H(tab).redo.length > 0;
