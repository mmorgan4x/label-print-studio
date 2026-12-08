// Data model: sheet templates, label layout, text parsing helpers.
import { renderLines, hasAddress, copiesOf } from './fields.js';

// Sheet templates. All sizes in inches. Labels fill left to right, then down.
// Add new sheets (or other printer kinds later) here; the UI lists whatever is in this map.
const LETTER = { w: 8.5, h: 11 };
// name: "Brand codes · size · count (use)"; split into parts for the sheet picker.
const sheet = (id, name, w, h, cols, rows, top, left, pitchX, pitchY, r = 0.07) => ({
  id, name, page: LETTER, ...nameParts(name), label: { w, h, r }, cols, rows, top, left, pitchX, pitchY,
  pad: { x: Math.min(0.15, w * 0.06), y: Math.min(0.08, h * 0.06) },
});
function nameParts(name) {
  const [brand, size, rest = ''] = name.split(' · ');
  const m = rest.match(/^(.*?)\s*(?:\((.+)\))?$/);
  const use = m[2] ? m[2][0].toUpperCase() + m[2].slice(1) : size.includes('8½″ × 11″') ? 'Full sheet' : 'Address';
  return { brand, size, count: m[1], use };
}
const T = [
  sheet('avery-5160', 'Avery 5160 / 8160 · 1″ × 2⅝″ · 30 per sheet', 2.625, 1, 3, 10, 0.5, 0.1875, 2.75, 1),
  sheet('avery-5161', 'Avery 5161 / 8161 · 1″ × 4″ · 20 per sheet', 4, 1, 2, 10, 0.5, 0.15625, 4.1875, 1),
  sheet('avery-5162', 'Avery 5162 / 8162 · 1⅓″ × 4″ · 14 per sheet', 4, 4 / 3, 2, 7, 5 / 6, 0.15625, 4.1875, 4 / 3),
  sheet('avery-5163', 'Avery 5163 / 8163 · 2″ × 4″ · 10 per sheet', 4, 2, 2, 5, 0.5, 0.15625, 4.1875, 2),
  sheet('avery-5164', 'Avery 5164 / 8164 · 3⅓″ × 4″ · 6 per sheet', 4, 10 / 3, 2, 3, 0.5, 0.15625, 4.1875, 10 / 3),
  sheet('avery-5167', 'Avery 5167 / 8167 · ½″ × 1¾″ · 80 per sheet (return address)', 1.75, 0.5, 4, 20, 0.5, 0.28125, 2.0625, 0.5, 0.05),
  sheet('avery-5195', 'Avery 5195 / 6240 · ⅔″ × 1¾″ · 60 per sheet (return address)', 1.75, 2 / 3, 4, 15, 0.5, 0.28125, 2.0625, 2 / 3, 0.05),
  sheet('avery-5168', 'Avery 5168 / 8168 · 3½″ × 5″ · 4 per sheet (shipping)', 3.5, 5, 2, 2, 0.5, 0.5, 4, 5),
  sheet('avery-5126', 'Avery 5126 / 8126 · 5½″ × 8½″ · 2 per sheet (shipping)', 8.5, 5.5, 1, 2, 0, 0, 8.5, 5.5, 0),
  sheet('avery-5165', 'Avery 5165 / 8165 · 8½″ × 11″ · 1 per sheet (full sheet)', 8.5, 11, 1, 1, 0, 0, 8.5, 11, 0),
];
export const TEMPLATES = Object.fromEntries(T.map((t) => [t.id, t]));
export const DEFAULT_TEMPLATE = 'avery-5160';
// Tiny page picture with the sheet's label grid, drawn to scale (for the sheet picker).
export function sheetThumb(t) {
  const pw = t.page?.w || 8.5, ph = t.page?.h || 11, n = (x) => +x.toFixed(3);
  const g = Math.min(0.18, t.label.h * 0.2, t.label.w * 0.2); // inset so neighbouring labels stay apart
  let r = '';
  for (let row = 0; row < t.rows; row++) {
    for (let col = 0; col < t.cols; col++) {
      r += `<rect x="${n(t.left + col * t.pitchX + g)}" y="${n(t.top + row * t.pitchY + g)}" width="${n(t.label.w - 2 * g)}" height="${n(t.label.h - 2 * g)}"/>`;
    }
  }
  return `<svg class="sheet-ico" viewBox="-0.3 -0.3 ${pw + 0.6} ${ph + 0.6}" aria-hidden="true"><rect class="pg" x="0" y="0" width="${pw}" height="${ph}"/><g>${r}</g></svg>`;
}
// User-defined sheets (saved in state.customSheets) live alongside the built-in ones.
export const CUSTOM = {};
export function setCustomSheets(list) {
  for (const k of Object.keys(CUSTOM)) delete CUSTOM[k];
  for (const t of list || []) CUSTOM[t.id] = t;
}
export const tmpl = (id) => TEMPLATES[id] || CUSTOM[id] || TEMPLATES[DEFAULT_TEMPLATE];
export const perSheet = (t) => t.cols * t.rows;
export function cellPos(t, i) {
  const c = i % t.cols, r = Math.floor(i / t.cols);
  return { x: t.left + c * t.pitchX, y: t.top + r * t.pitchY };
}

export const FONTS = {
  'Arial': 'Arial, Helvetica, sans-serif',
  'Helvetica': 'Helvetica, Arial, sans-serif',
  'Verdana': 'Verdana, Geneva, sans-serif',
  'Tahoma': 'Tahoma, Verdana, sans-serif',
  'Calibri': 'Calibri, Carlito, Arial, sans-serif',
  'Segoe UI': '"Segoe UI", Arial, sans-serif',
  'Georgia': 'Georgia, serif',
  'Times New Roman': '"Times New Roman", Times, serif',
  'Garamond': 'Garamond, "EB Garamond", Georgia, serif',
  'Courier New': '"Courier New", Courier, monospace',
};
// Known fonts get a fallback stack; any other (installed) font is used by name with Arial as fallback.
export const fontStack = (f) => FONTS[f] || (f ? `"${String(f).replace(/["\\]/g, '')}", Arial, sans-serif` : FONTS.Arial);

const str = (v) => (v == null ? '' : String(v));
// A row with no text in any cell.
export const isEmptyRow = (r) => !Object.values(r.cells || {}).some((v) => str(v).trim());
// Sorting is a one-time reorder; tab.sort only marks the header. These keep the order rule in one place.
export const COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export function sortCompare(id, dir) {
  const v = (r) => String(r.cells[id] ?? '');
  return (a, b) => {
    const x = v(a), y = v(b);
    if (!x !== !y) return x ? -1 : 1; // blanks last either way
    return dir * COLLATOR.compare(x, y);
  };
}
// True while the rows are still in the tab's sort order (filled rows first, in order; empty rows after).
export function sortHolds(t) {
  const s = t.sort;
  if (!s) return true;
  if (!t.cols.some((c) => c.id === s.id)) return false;
  const cmp = sortCompare(s.id, s.dir);
  let seenEmpty = false, prev = null;
  for (const r of t.rows) {
    if (isEmptyRow(r)) { seenEmpty = true; continue; }
    if (seenEmpty) return false;
    if (prev && cmp(prev, r) > 0) return false;
    prev = r;
  }
  return true;
}

// One entry per printed label, in tab order: {tab, r, key, lines}. Contacts without an address are skipped.
// out: label settings {template (sheet id), format (text template), copies, start, style}.
export function buildLabels(out, tabs) {
  const res = [];
  for (const tab of tabs) {
    tab.rows.forEach((row, i) => {
      if (row.print === false || isEmptyRow(row) || !hasAddress(tab, row)) return;
      const lines = renderLines(tab, row, out.format);
      if (!lines.length) return;
      const n = copiesOf(tab, row, out.copies);
      for (let k = 0; k < n; k++) res.push({ tab, r: i, key: `${tab.id}:${i}`, lines });
    });
  }
  return res;
}

export function layout(out, tabs) {
  const t = tmpl(out.template);
  const per = perSheet(t);
  const labels = buildLabels(out, tabs);
  const start = Math.min(Math.max(0, out.start | 0), per - 1);
  const sheets = Math.max(1, Math.ceil((start + labels.length) / per));
  return { t, per, labels, start, sheets };
}

// Largest font size (pt, <= style.size) at which every line fits the label.
const LH = 1.15;
let ctx;
export function fitSize(lines, style, t) {
  ctx ||= document.createElement('canvas').getContext('2d');
  const maxW = (t.label.w - 2 * t.pad.x) * 96;
  const maxH = (t.label.h - 2 * t.pad.y) * 96;
  const stack = fontStack(style.font);
  let size = style.size;
  for (; size > 5; size -= 0.5) {
    const px = (size * 96) / 72;
    if (lines.length * px * LH > maxH) continue;
    let ok = true;
    for (let i = 0; i < lines.length && ok; i++) {
      ctx.font = `${isBold(style, i) ? 'bold ' : ''}${px}px ${stack}`;
      ok = ctx.measureText(lines[i]).width <= maxW;
    }
    if (ok) break;
  }
  return size;
}

export const esc = (s) => str(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Inner HTML of one label.
export function labelHTML(lines, style, t) {
  if (!lines.length) return '';
  const size = fitSize(lines, style, t);
  const inner = lines.map((l, i) => `<div class="ln${isBold(style, i) ? ' b' : ''}">${esc(l)}</div>`).join('');
  return `<div class="lt" style="font-size:${size}pt">${inner}</div>`;
}

// Bold: 'none' | 'first' (title line) | 'all'; older saved styles had a boldFirst boolean.
export const boldOf = (style) => style.bold || (style.boldFirst ? 'first' : 'none');
const isBold = (style, i) => { const b = boldOf(style); return b === 'all' || (b === 'first' && i === 0); };
// Vertical alignment; older saved styles had a vcenter boolean instead.
export const valignOf = (style) => style.valign || (style.vcenter === false ? 'top' : 'middle');
// Style applied to a sheet container (font, alignment).
export function sheetStyle(style, t) {
  return `font-family:${esc(fontStack(style.font))};text-align:${['center', 'right'].includes(style.align) ? style.align : 'left'};` +
    `--lw:${t.label.w}in;--lh:${t.label.h}in;--px:${t.pad.x}in;--py:${t.pad.y}in;--lr:${t.label.r}in;` +
    `--jc:${{ top: 'flex-start', bottom: 'flex-end' }[valignOf(style)] || 'center'};color:${/^#[0-9a-f]{6}$/i.test(style.color || '') ? style.color : '#000000'}`;
}

// Delimited text (CSV / TSV) -> rows of fields. Handles quotes and embedded newlines.
export function parseDelimited(text, delim) {
  const rows = [];
  let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') { f += '"'; i++; } else q = false;
      } else f += ch;
    } else if (ch === '"' && f === '') q = true;
    else if (ch === delim) { row.push(f); f = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(f); rows.push(row); row = []; f = '';
    } else f += ch;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows;
}

const quote = (v, delim) => {
  const s = str(v);
  return s.includes(delim) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toTSV = (m) => m.map((r) => r.map((v) => quote(v, '\t')).join('\t')).join('\r\n');
export const toCSV = (m) => m.map((r) => r.map((v) => quote(v, ',')).join(',')).join('\r\n');

// Restores leading zeros Excel drops from ZIP codes; formats 9 digits as ZIP+4.
export function normalizeZip(v) {
  const s = str(v).trim();
  if (!/^\d+$/.test(s)) return s;
  if (s.length <= 5) return s.padStart(5, '0');
  if (s.length <= 9) { const p = s.padStart(9, '0'); return `${p.slice(0, 5)}-${p.slice(5)}`; }
  return s;
}

export function parseBool(v) {
  const s = str(v).trim().toLowerCase();
  return !['false', 'no', 'n', '0', 'off'].includes(s);
}

