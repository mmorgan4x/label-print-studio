// App state, saved to localStorage, plus per-tab undo history (in memory).
import { DEFAULT_TEMPLATE, isEmptyRow, COLS } from './model.js';

const KEY = 'label-print-studio:v1';

export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

export const blankRow = () => ({ id: uid(), print: true, name: '', email: '', phone: '', addr1: '', addr2: '', city: '', state: '', zip: '', copies: '' });
export const defaultStyle = () => ({ font: 'Arial', size: 11, align: 'left', vcenter: true, boldFirst: false });

export function newTab(name, rows = []) {
  return { id: uid(), name, rows, colWidths: {} };
}
// Output settings shared by all tabs.
const defaults = () => ({
  printHintOff: false, split: 0.58, gridZoom: 1, docZoom: 0.8, view: 'labels',
  recentFonts: [], installedFonts: [], customSheets: [],
  out: { template: DEFAULT_TEMPLATE, start: 0, style: defaultStyle() },
  email: { sep: ';', names: false },
  phone: { sep: '\n', names: false },
});

function normalizeTab(t) {
  const base = newTab(t.name || 'List');
  const out = { ...base, ...t, colWidths: { ...(t.colWidths || {}) } };
  out.rows = (Array.isArray(t.rows) ? t.rows : []).map((r) => {
    const row = { ...blankRow(), ...r };
    for (const c of COLS) if (c.type !== 'bool' && typeof row[c.key] !== 'string') row[c.key] = row[c.key] == null ? '' : String(row[c.key]);
    row.print = row.print !== false;
    return row;
  });
  return out;
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.version === 1 && Array.isArray(s.tabs) && s.tabs.length) {
      s.tabs = s.tabs.map(normalizeTab);
      if (!s.tabs.some((t) => t.id === s.activeId)) s.activeId = s.tabs[0].id;
      const d = defaults();
      if (!s.out) { // older saves kept label settings per tab
        const a = s.tabs.find((t) => t.id === s.activeId);
        s.out = { template: a.template || DEFAULT_TEMPLATE, start: a.start || 0, style: { ...defaultStyle(), ...(a.style || {}) } };
      }
      if (s.docZoom === 'fit') s.docZoom = 0.8; // 80% is the default now
      return { ...d, ...s, email: { ...d.email, ...(s.email || {}) }, phone: { ...d.phone, ...(s.phone || {}) } };
    }
  } catch { /* fall through to a fresh state */ }
  const t = newTab('List 1');
  return { version: 1, tabs: [t], activeId: t.id, ...defaults() };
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
}
export function saveNow() {
  clearTimeout(timer);
  timer = null;
  if (wiped) return;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { onError(e); }
}
window.addEventListener('pagehide', () => { if (timer) saveNow(); });

// Drop trailing empty rows so "rows" always ends with real data.
export function trimRows(tab) {
  const rs = tab.rows;
  while (rs.length && isEmptyRow(rs[rs.length - 1]) && rs[rs.length - 1].print !== false && !rs[rs.length - 1].copies) rs.pop();
}

// ---- Undo / redo ----
const hist = new Map();
const H = (tab) => {
  if (!hist.has(tab.id)) hist.set(tab.id, { undo: [], redo: [], key: null });
  return hist.get(tab.id);
};
const snap = (tab) => ({ rows: structuredClone(tab.rows) });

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
  h.key = null;
  return true;
}
export const undo = (tab) => step(tab, 'undo', 'redo');
export const redo = (tab) => step(tab, 'redo', 'undo');
export const canUndo = (tab) => H(tab).undo.length > 0;
export const canRedo = (tab) => H(tab).redo.length > 0;
