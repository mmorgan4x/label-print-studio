// CSV / Excel import, no questions asked: each worksheet becomes a tab with its own columns.
// The label format finds the right columns by header name (see fields.js).
import { parseDelimited, normalizeZip } from './model.js';
import { roleOf } from './fields.js';
import { blankRow, newCol } from './store.js';
import { toast } from './ui.js';

let xlsxLoading = null;
export function loadXLSX() {
  if (window.XLSX) return Promise.resolve();
  xlsxLoading ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'vendor/sheetjs/xlsx.full.min.js';
    s.onload = res;
    s.onerror = () => { xlsxLoading = null; rej(new Error('Could not load the Excel reader')); };
    document.head.appendChild(s);
  });
  return xlsxLoading;
}

// Trims cells, drops empty rows and trailing empty columns.
export function clean(matrix) {
  let m = matrix.map((r) => r.map((v) => (v == null ? '' : String(v).trim())));
  m = m.filter((r) => r.some((v) => v !== ''));
  const w = m.reduce((a, r) => { let n = r.length; while (n && r[n - 1] === '') n--; return Math.max(a, n); }, 0);
  return m.map((r) => Array.from({ length: w }, (_, i) => r[i] ?? ''));
}

async function readFile(file) {
  const base = file.name.replace(/\.[^.]+$/, '');
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (['csv', 'tsv', 'txt'].includes(ext)) {
    const text = (await file.text()).replace(/^﻿/, '');
    const first = text.split(/\r?\n/, 1)[0];
    const n = (re) => (first.match(re) || []).length;
    const delim = n(/\t/g) > n(/,/g) ? '\t' : n(/;/g) > n(/,/g) ? ';' : ',';
    return [{ name: base, matrix: clean(parseDelimited(text, delim)) }];
  }
  await loadXLSX();
  const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
  return wb.SheetNames
    .filter((n) => !n.startsWith('_label_print_studio'))
    .map((n) => ({ name: n, matrix: clean(window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '' })) }));
}

const looksLikeData = (v) => /@|^\+?[\d\s().-]{5,}$|^\d{5}(-\d{4})?$/.test(v);
// True if the first row reads as column titles (text, no emails/numbers, a known name or unique labels).
export function hasHeaderRow(m) {
  const first = (m[0] || []).filter(Boolean);
  if (!first.length || first.some(looksLikeData)) return false;
  if (first.some((v) => roleOf(v))) return true;
  return m.length > 1 && new Set(first.map((v) => v.toLowerCase())).size === first.length && first.every((v) => v.length <= 40);
}

// matrix -> {cols, rows}. Uses the first row as headers when it looks like one.
export function matrixToTable(matrix) {
  const m = clean(matrix);
  const width = m[0]?.length || 0;
  const header = hasHeaderRow(m);
  const letter = (i) => { let s = ''; i++; while (i) { const k = (i - 1) % 26; s = String.fromCharCode(65 + k) + s; i = Math.floor((i - 1) / 26); } return s; };
  const cols = Array.from({ length: width }, (_, i) => newCol(header ? (m[0][i] || `Column ${letter(i)}`) : `Column ${letter(i)}`));
  const zipCols = new Set(cols.map((c, i) => (roleOf(c.name) === 'zip' ? i : -1)).filter((i) => i >= 0));
  const rows = m.slice(header ? 1 : 0).map((line) => {
    const row = blankRow();
    line.forEach((v, i) => { if (v !== '') row.cells[cols[i].id] = zipCols.has(i) ? normalizeZip(v) : v; });
    return row;
  });
  return { cols, rows, header };
}

// Resolves with [{name, cols, rows}] for each worksheet that has data.
export async function importFile(file) {
  let sheets;
  try { sheets = await readFile(file); } catch (e) { toast(`Couldn't read ${file.name}: ${e.message}`, { ms: 7000 }); return []; }
  sheets = sheets.filter((s) => s.matrix.length);
  if (!sheets.length) { toast(`${file.name} has no data`); return []; }
  const base = file.name.replace(/\.[^.]+$/, '');
  return sheets.map((s) => ({ name: sheets.length > 1 ? s.name : base, ...matrixToTable(s.matrix) }));
}
