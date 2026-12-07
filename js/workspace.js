// Save / open the whole workspace as one .xlsx: one worksheet per tab, plus a hidden
// settings sheet so the app can restore tabs and label settings exactly.
import { loadXLSX } from './importer.js';
import { blankRow, newTab } from './store.js';
import { isEmptyRow } from './model.js';

const SETTINGS_SHEET = '_label_print_studio';
const HEAD = ['Name', 'Email', 'Phone', 'Address 1', 'Address 2', 'City', 'State', 'ZIP', 'Copies', 'Include'];
const KEYS = ['name', 'email', 'phone', 'addr1', 'addr2', 'city', 'state', 'zip', 'copies'];

function sheetName(name, used) {
  let base = String(name).replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'List';
  if (base.startsWith('_')) base = base.slice(1) || 'List';
  let n = base, i = 2;
  while (used.has(n.toLowerCase())) { const suf = ` (${i++})`; n = base.slice(0, 31 - suf.length) + suf; }
  used.add(n.toLowerCase());
  return n;
}

export async function buildWorkbook(state) {
  await loadXLSX();
  const X = window.XLSX;
  const wb = X.utils.book_new();
  const used = new Set([SETTINGS_SHEET]);
  const names = [];
  for (const t of state.tabs) {
    const rows = t.rows.filter((r) => !isEmptyRow(r)).map((r) => [...KEYS.map((k) => String(r[k] ?? '')), r.print === false ? 'FALSE' : 'TRUE']);
    const ws = X.utils.aoa_to_sheet([HEAD, ...rows]);
    ws['!cols'] = [24, 30, 16, 30, 16, 18, 7, 11, 8, 9].map((wch) => ({ wch }));
    const n = sheetName(t.name, used);
    names.push(n);
    X.utils.book_append_sheet(wb, ws, n);
  }
  const settings = {
    app: 'label-print-studio', version: 1,
    tabs: state.tabs.map((t, i) => ({ sheet: names[i], name: t.name, colWidths: t.colWidths })),
    active: Math.max(0, state.tabs.findIndex((t) => t.id === state.activeId)),
    out: state.out, email: state.email, phone: state.phone, customSheets: state.customSheets,
  };
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Settings for Label Print Studio. Do not edit.'], [JSON.stringify(settings)]]), SETTINGS_SHEET);
  wb.Workbook = { Sheets: wb.SheetNames.map((n) => ({ Hidden: n === SETTINGS_SHEET ? 1 : 0 })) };
  return new Uint8Array(X.write(wb, { type: 'array', bookType: 'xlsx' }));
}

// Returns {settings, tabs} if the file is a saved workspace, otherwise null.
export async function readWorkspace(file) {
  if (!/\.xlsx$/i.test(file.name)) return null;
  await loadXLSX();
  const X = window.XLSX;
  const wb = X.read(await file.arrayBuffer(), { type: 'array' });
  const meta = wb.Sheets[SETTINGS_SHEET];
  if (!meta) return null;
  let settings;
  try { settings = JSON.parse(meta.A2?.v || ''); } catch { return null; }
  if (settings?.app !== 'label-print-studio') return null;
  const tabs = [];
  for (const info of settings.tabs || []) {
    const ws = wb.Sheets[info.sheet];
    if (!ws) continue;
    const m = X.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
    const head = (m[0] || []).map((h) => String(h).trim());
    const col = (title) => head.indexOf(title);
    const rows = m.slice(1).map((line) => {
      const r = blankRow();
      HEAD.slice(0, KEYS.length).forEach((title, i) => { const c = col(title); if (c >= 0) r[KEYS[i]] = String(line[c] ?? ''); });
      const inc = col('Include');
      if (inc >= 0) r.print = !/^(false|no|0)$/i.test(String(line[inc]).trim());
      return r;
    }).filter((r) => !isEmptyRow(r));
    const t = newTab(info.name || info.sheet, rows);
    t.colWidths = { ...(info.colWidths || {}) };
    tabs.push(t);
  }
  return { settings, tabs };
}
