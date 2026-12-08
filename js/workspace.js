// Save / open the whole workspace as one .xlsx: one worksheet per tab (its own columns), plus a
// hidden settings sheet so the app can restore include checkboxes, label format and settings.
import { loadXLSX } from './importer.js';
import { blankRow, newCol, newTab } from './store.js';
import { isEmptyRow } from './model.js';
const PRINT_COL = 'Print';

const SETTINGS_SHEET = '_label_print_studio';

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
  const meta = [];
  for (const t of state.tabs) {
    const rows = t.rows.filter((r) => !isEmptyRow(r));
    // First column "Print": TRUE/FALSE for the include checkbox. In Excel 365, Insert > Checkbox shows these as checkboxes.
    const aoa = [[PRINT_COL, ...t.cols.map((c) => c.name)], ...rows.map((r) => [r.print !== false, ...t.cols.map((c) => String(r.cells[c.id] ?? ''))])];
    const ws = X.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wpx: 50 }, ...t.cols.map((c) => ({ wpx: t.colWidths[c.id] || 130 }))];
    const n = sheetName(t.name, used);
    X.utils.book_append_sheet(wb, ws, n);
    // Cell fills as [row, col, color] (data rows, 0-based); Excel itself won't show them, the app restores them.
    const fills = [];
    rows.forEach((r, i) => { if (r.fill) t.cols.forEach((c, j) => { if (r.fill[c.id]) fills.push([i, j, r.fill[c.id]]); }); });
    meta.push({ sheet: n, name: t.name, printCol: true, widths: t.cols.map((c) => t.colWidths[c.id] || null), ...(fills.length ? { fills } : {}) });
  }
  const settings = {
    app: 'label-print-studio', version: 2, tabs: meta,
    active: Math.max(0, state.tabs.findIndex((t) => t.id === state.activeId)),
    out: state.out, email: state.email, phone: state.phone, allTabs: state.allTabs, customSheets: state.customSheets,
  };
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Settings for Label Print Studio. Do not edit.'], [JSON.stringify(settings)]]), SETTINGS_SHEET);
  wb.Workbook = { Sheets: wb.SheetNames.map((n) => ({ Hidden: n === SETTINGS_SHEET ? 1 : 0 })) };
  return new Uint8Array(X.write(wb, { type: 'array', bookType: 'xlsx' }));
}

// Returns {settings, tabs} if the file was saved by this app, otherwise null.
export async function readWorkspace(file) {
  if (!/\.xlsx$/i.test(file.name)) return null;
  await loadXLSX();
  const X = window.XLSX;
  const wb = X.read(await file.arrayBuffer(), { type: 'array' });
  const meta = wb.Sheets[SETTINGS_SHEET];
  if (!meta) return null;
  let settings;
  try { settings = JSON.parse(meta.A2?.v || ''); } catch { return null; }
  if (settings?.app !== 'label-print-studio' || settings.version !== 2) return null;
  const tabs = [];
  for (const info of settings.tabs || []) {
    const ws = wb.Sheets[info.sheet];
    if (!ws) continue;
    const m = X.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
    // Newer files carry a leading Print column (TRUE/FALSE); older ones list unchecked rows in info.off.
    const k = info.printCol ? 1 : 0;
    const cols = (m[0] || []).slice(k).map((h) => newCol(String(h)));
    const off = new Set(info.off || []);
    const all = m.slice(1).map((line, i) => {
      const r = blankRow();
      cols.forEach((c, j) => { const v = String(line[j + k] ?? ''); if (v) r.cells[c.id] = v; });
      if (k ? /^(false|0|no|n)$/i.test(String(line[0] ?? '').trim()) : off.has(i)) r.print = false;
      return r;
    });
    for (const [i, j, color] of info.fills || []) {
      if (all[i] && cols[j] && /^#[0-9a-f]{6}$/i.test(color)) (all[i].fill ||= {})[cols[j].id] = color;
    }
    const rows = all.filter((r) => !isEmptyRow(r));
    const t = newTab(info.name || info.sheet, rows, cols);
    (info.widths || []).forEach((w, j) => { if (w && cols[j]) t.colWidths[cols[j].id] = w; });
    tabs.push(t);
  }
  return { settings, tabs };
}
