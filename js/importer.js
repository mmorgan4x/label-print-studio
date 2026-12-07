// CSV / Excel import with a column-matching dialog. Each worksheet becomes its own list.
import { parseDelimited, normalizeZip, esc, isEmptyRow } from './model.js';
import { blankRow } from './store.js';
import { openDialog, toast } from './ui.js';

const TARGETS = [
  { key: 'name', label: 'Name' },
  { key: 'name2', label: '+ Name part 2', hint: 'e.g. Last name, joined with a space' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'addr1', label: 'Address 1' },
  { key: 'addr2', label: 'Address 2' },
  { key: 'city', label: 'City', hint: 'A "City, ST ZIP" column is split automatically' },
  { key: 'state', label: 'State' },
  { key: 'zip', label: 'ZIP' },
  { key: 'copies', label: 'Copies' },
];
const PATTERNS = {
  name: /^(full ?name|name|names|recipient|addressee|contact|contact name|mailing name|to)$/,
  first: /^(first|first ?name|given ?name|fname)$/,
  last: /^(last|last ?name|surname|family ?name|lname)$/,
  addr1: /^(address|address ?1|addr ?1?|street|street ?address|address ?line ?1|line ?1|mailing ?address)$/,
  addr2: /^(address ?2|addr ?2|address ?line ?2|line ?2|apt|apartment|suite|unit)$/,
  city: /^(city|town|city ?state ?zip|city\/state\/zip)$/,
  state: /^(state|st|province|region)$/,
  zip: /^(zip|zip ?code|zipcode|postal|postal ?code|postcode)$/,
  copies: /^(copies|copy|qty|quantity|count|labels)$/,
  email: /^(e ?mail|e ?mail ?address|email ?1|primary ?email|mail)$/,
  phone: /^(phone|phone ?number|phone ?1|tel|telephone|mobile|mobile ?phone|cell|cell ?phone|primary ?phone)$/,
};
const normH = (s) => String(s).toLowerCase().replace(/[^a-z0-9/ ]/g, ' ').replace(/\s+/g, ' ').trim();
const colName = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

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

function clean(matrix) {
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
    const delim = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? '\t' : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
    return [{ name: base, matrix: clean(parseDelimited(text, delim)) }];
  }
  await loadXLSX();
  const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
  return wb.SheetNames.map((n) => ({
    name: n,
    matrix: clean(window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '', blankrows: false })),
  }));
}

function guess(matrix) {
  const w = matrix[0]?.length || 0;
  const map = Object.fromEntries(TARGETS.map((t) => [t.key, -1]));
  const hdr = (matrix[0] || []).map(normH);
  let hits = 0;
  const find = (re) => hdr.findIndex((h) => re.test(h));
  for (const k of ['name', 'email', 'phone', 'addr1', 'addr2', 'city', 'state', 'zip', 'copies']) {
    const i = find(PATTERNS[k]);
    if (i >= 0) { map[k] = i; hits++; }
  }
  const fi = find(PATTERNS.first), li = find(PATTERNS.last);
  if (map.name < 0 && (fi >= 0 || li >= 0)) { map.name = fi >= 0 ? fi : li; if (fi >= 0 && li >= 0) map.name2 = li; hits++; }
  if (hits >= 2) return { header: true, map };
  // No recognizable headers: guess by position.
  const order = w >= 6 ? ['name', 'addr1', 'addr2', 'city', 'state', 'zip'] : w === 5 ? ['name', 'addr1', 'city', 'state', 'zip'] : ['name', 'addr1', 'city', 'state'].slice(0, w);
  const m2 = Object.fromEntries(TARGETS.map((t) => [t.key, -1]));
  order.forEach((k, i) => { m2[k] = i; });
  return { header: false, map: m2 };
}

const CITY_LINE = /^(.+?)[,\s]+([A-Za-z]{2})\.?\s+(\d{5}(?:-?\d{4})?)$/;
function toRows(sheet) {
  const { matrix, header, map } = sheet;
  const get = (r, k) => (map[k] >= 0 ? r[map[k]] ?? '' : '');
  const out = [];
  for (const r of matrix.slice(header ? 1 : 0)) {
    const row = blankRow();
    row.name = [get(r, 'name'), get(r, 'name2')].filter(Boolean).join(' ');
    row.email = get(r, 'email');
    row.phone = get(r, 'phone');
    row.addr1 = get(r, 'addr1');
    row.addr2 = get(r, 'addr2');
    row.city = get(r, 'city');
    row.state = get(r, 'state');
    row.zip = normalizeZip(get(r, 'zip'));
    if (/^[a-z]{2}$/i.test(row.state)) row.state = row.state.toUpperCase();
    const cp = get(r, 'copies');
    if (/^\d+$/.test(cp)) row.copies = String(Math.min(+cp, 9999));
    if (map.state < 0 && map.zip < 0) {
      const m = row.city.match(CITY_LINE);
      if (m) { row.city = m[1]; row.state = m[2].toUpperCase(); row.zip = normalizeZip(m[3].replace(/^(\d{5})(\d{4})$/, '$1-$2')); }
    }
    if (!isEmptyRow(row)) out.push(row);
  }
  return out;
}

// Opens the mapping dialog for one file. Resolves with [{name, rows}] (empty if cancelled).
export async function importFile(file) {
  let sheets;
  try { sheets = await readFile(file); } catch (e) { toast(`Couldn't read ${file.name}: ${e.message}`, { ms: 7000 }); return []; }
  sheets = sheets.filter((s) => s.matrix.length);
  if (!sheets.length) { toast(`${file.name} has no data`); return []; }
  const base = file.name.replace(/\.[^.]+$/, '');
  const lists = await mapDialog({ title: `Import ${file.name}`, verb: 'Import', sheets });
  return lists.map((x) => ({ name: sheets.length > 1 ? x.name : base, rows: x.rows }));
}

// True if the first row of a pasted block looks like column headers.
export const looksLikeHeader = (matrix) => matrix.length > 1 && guess(clean(matrix)).header;

// Column-matching dialog for pasted cells. Resolves with the mapped rows (null if cancelled).
export async function mapPasted(matrix) {
  const m = clean(matrix);
  if (!m.length) return null;
  const lists = await mapDialog({ title: 'Match pasted columns', verb: 'Paste', sheets: [{ name: 'Pasted', matrix: m }], keepEmpty: true });
  return lists ? lists[0]?.rows || [] : null;
}

// sheets: [{name, matrix}]. Resolves with [{name, rows}] (empty, or null with keepEmpty, if cancelled).
function mapDialog({ title, verb, sheets, keepEmpty }) {
  for (const s of sheets) Object.assign(s, guess(s.matrix), { on: true });
  const multi = sheets.length > 1;
  let curI = 0;

  return new Promise((resolve) => {
    openDialog({
      title,
      wide: true,
      body: `${multi ? '<div class="imp-sheets"></div><p class="muted small">Each checked worksheet becomes its own tab. Click a worksheet to check its columns.</p>' : ''}
        <label class="chk"><input type="checkbox" class="imp-hdr"> First row is column headers</label>
        <p class="muted small">Columns you don’t match are left out.</p>
        <div class="imp-map"></div>
        <h3 class="imp-h3">Preview</h3>
        <div class="imp-prev"></div>`,
      buttons: [{ label: 'Cancel', value: 'cancel' }, { label: verb, value: 'ok', primary: true }],
      onReady(dlg) {
        const $ = (s) => dlg.querySelector(s);
        const okBtn = dlg.querySelector('footer .primary');
        function draw() {
          const s = sheets[curI];
          if (multi) {
            $('.imp-sheets').innerHTML = sheets.map((x, i) => `<div class="imp-sheet${i === curI ? ' cur' : ''}" data-i="${i}">
              <input type="checkbox" data-i="${i}" ${x.on ? 'checked' : ''} aria-label="Import ${esc(x.name)}">
              <span>${esc(x.name)}</span><span class="muted">${toRows(x).length}</span></div>`).join('');
          }
          $('.imp-hdr').checked = s.header;
          const opts = (sel) => `<option value="-1">— none —</option>` + (s.matrix[0] || []).map((v, i) => {
            const lab = s.header ? (v || `Column ${colName(i)}`) : `Column ${colName(i)}${s.matrix[0][i] ? ` (${s.matrix[0][i]})` : ''}`;
            return `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(lab.slice(0, 40))}</option>`;
          }).join('');
          $('.imp-map').innerHTML = TARGETS.map((t) => `<label class="imp-row"><span>${esc(t.label)}</span>
            <select data-k="${t.key}">${opts(s.map[t.key])}</select>${t.hint ? `<span class="muted small">${esc(t.hint)}</span>` : '<span></span>'}</label>`).join('');
          const rows = toRows(s);
          const show = rows.slice(0, 6);
          $('.imp-prev').innerHTML = rows.length
            ? `<table class="imp-table"><thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Address 1</th><th>Address 2</th><th>City</th><th>State</th><th>ZIP</th><th>Copies</th></tr></thead><tbody>
              ${show.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.email)}</td><td>${esc(r.phone)}</td><td>${esc(r.addr1)}</td><td>${esc(r.addr2)}</td><td>${esc(r.city)}</td><td>${esc(r.state)}</td><td>${esc(r.zip)}</td><td>${esc(r.copies)}</td></tr>`).join('')}
              </tbody></table><p class="muted small">${rows.length} contact${rows.length === 1 ? '' : 's'}${rows.length > show.length ? ` · showing first ${show.length}` : ''}</p>`
            : '<p class="muted">No contacts with these settings.</p>';
          const n = sheets.filter((x) => x.on).length;
          okBtn.textContent = multi ? `${verb} ${n} list${n === 1 ? '' : 's'}` : `${verb} ${rows.length} contact${rows.length === 1 ? '' : 's'}`;
          okBtn.disabled = multi ? n === 0 : rows.length === 0;
        }
        dlg.addEventListener('change', (e) => {
          const s = sheets[curI];
          if (e.target.matches('.imp-hdr')) s.header = e.target.checked;
          else if (e.target.matches('select[data-k]')) s.map[e.target.dataset.k] = +e.target.value;
          else if (e.target.matches('.imp-sheets input')) sheets[+e.target.dataset.i].on = e.target.checked;
          draw();
        });
        dlg.addEventListener('click', (e) => {
          const it = e.target.closest('.imp-sheet');
          if (it && !e.target.matches('input')) { curI = +it.dataset.i; draw(); }
        });
        draw();
      },
      onClose(v) {
        if (v !== 'ok') { resolve(keepEmpty ? null : []); return; }
        resolve(sheets.filter((s) => s.on || !multi).map((s) => ({ name: s.name, rows: toRows(s) })).filter((x) => x.rows.length));
      },
    });
  });
}
