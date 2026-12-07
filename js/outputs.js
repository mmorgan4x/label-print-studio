// Output views on the right: Mailing labels (preview.js), Email list and Phone list.
// All views use the included (checked) contacts of the tabs in scope.
import { toCSV, isEmptyRow, esc } from './model.js';
import { colOfRole, resolveToken, fieldValue } from './fields.js';

const EMAIL_RE = /[^\s<>,;:"'()[\]]+@[^\s<>,;:"'()[\]]+\.[^\s<>,;:"'()[\]]+/g;
const str = (v) => (v == null ? '' : String(v)).trim();
// Column for a setting: 'auto' = the column whose header looks like the role, else a header name.
const colFor = (tab, setting, role) => (setting && setting !== 'auto' ? resolveToken(tab, setting).col : colOfRole(tab, role));
const nameOf = (tab, row) => fieldValue(tab, row, 'Name');
function* included(tabs) {
  for (const tab of tabs) for (const row of tab.rows) if (row.print !== false && !isEmptyRow(row)) yield [tab, row];
}

// [{name, email}] without duplicates (case-insensitive); a cell may hold several addresses.
export function collectEmails(tabs, setting = 'auto') {
  const seen = new Set(), list = [];
  let missing = 0;
  for (const [tab, row] of included(tabs)) {
    const id = colFor(tab, setting, 'email');
    const found = (id ? str(row.cells[id]) : '').match(EMAIL_RE) || [];
    if (!found.length) { missing++; continue; }
    for (const email of found) {
      const k = email.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      list.push({ name: nameOf(tab, row), email });
    }
  }
  return { list, missing };
}

// [{name, phone}] without duplicates (same digits); a cell may hold several numbers separated by ; or ,.
export function collectPhones(tabs, setting = 'auto') {
  const seen = new Set(), list = [];
  let missing = 0;
  for (const [tab, row] of included(tabs)) {
    const id = colFor(tab, setting, 'phone');
    const found = (id ? str(row.cells[id]) : '').split(/[;,]/).map((x) => x.trim()).filter((x) => /\d{3}/.test(x));
    if (!found.length) { missing++; continue; }
    for (const phone of found) {
      const k = phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
      if (seen.has(k)) continue;
      seen.add(k);
      list.push({ name: nameOf(tab, row), phone });
    }
  }
  return { list, missing };
}

const nameAddr = (name, email) => {
  if (!name) return email;
  const n = /[,;:<>@"()[\]\\.]/.test(name) ? `"${name.replace(/["\\]/g, '\\$&')}"` : name;
  return `${n} <${email}>`;
};
const SEP = { ';': '; ', ',': ', ', '\n': '\n' };

function download(name, matrix) {
  const blob = new Blob(['\uFEFF' + toCSV(matrix) + '\r\n'], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function createOutputs({ state, save, toast, tabs: scoped }) {
  const $ = (s) => document.querySelector(s);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  function emailText() {
    const { list } = collectEmails(scoped(), state.email.col);
    return list.map((x) => (state.email.names ? nameAddr(x.name, x.email) : x.email)).join(SEP[state.email.sep] || '; ');
  }
  function phoneText() {
    const { list } = collectPhones(scoped(), state.phone.col);
    return list.map((x) => (state.phone.names && x.name ? `${x.name}: ${x.phone}` : x.phone)).join(SEP[state.phone.sep] || '\n');
  }

  // Column picker: Automatic + every column name in the tabs in use.
  function fillPicker(sel, setting, role) {
    const names = [];
    const seen = new Set();
    for (const t of scoped()) for (const c of t.cols) { const k = c.name.toLowerCase(); if (c.name && !seen.has(k)) { seen.add(k); names.push(c.name); } }
    const auto = scoped().map((t) => t.cols.find((c) => c.id === colOfRole(t, role))?.name).find(Boolean);
    sel.innerHTML = `<option value="auto">Automatic${auto ? ` (${esc(auto)})` : ''}</option>` + names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    sel.value = setting && names.some((n) => n === setting) ? setting : 'auto';
  }
  function renderEmail() {
    fillPicker($('#em-col'), state.email.col, 'email');
    const { list, missing } = collectEmails(scoped(), state.email.col);
    $('#em-text').value = emailText();
    $('#em-count').textContent = `${plural(list.length, 'email')}${missing ? ` · ${missing} included contact${missing === 1 ? '' : 's'} without email` : ''}`;
    document.querySelectorAll('#em-sep button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === state.email.sep)));
    $('#em-names').checked = state.email.names;
  }
  function renderPhone() {
    fillPicker($('#ph-col'), state.phone.col, 'phone');
    const { list, missing } = collectPhones(scoped(), state.phone.col);
    $('#ph-text').value = phoneText();
    $('#ph-count').textContent = `${plural(list.length, 'number')}${missing ? ` · ${missing} included contact${missing === 1 ? '' : 's'} without phone` : ''}`;
    document.querySelectorAll('#ph-sep button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === state.phone.sep)));
    $('#ph-names').checked = state.phone.names;
  }
  function refresh() {
    if (state.view === 'email') renderEmail();
    else if (state.view === 'phone') renderPhone();
  }

  function show(view) {
    state.view = ['labels', 'email', 'phone'].includes(view) ? view : 'labels';
    document.querySelectorAll('#out-tabs .tab').forEach((b) => {
      const on = b.dataset.view === state.view;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    document.querySelectorAll('.out-view').forEach((v) => { v.hidden = v.dataset.view !== state.view; });
    $('.out-print').hidden = state.view !== 'labels';
    refresh();
    save();
  }
  $('#out-tabs').addEventListener('click', (e) => { const b = e.target.closest('.tab'); if (b) show(b.dataset.view); });

  async function copy(text, what) {
    if (!text) { toast(`No ${what} to copy`); return; }
    try { await navigator.clipboard.writeText(text); toast(`Copied ${what}`); }
    catch { toast('Copy failed: select the text and press Ctrl+C'); }
  }

  $('#em-col').addEventListener('change', (e) => { state.email.col = e.target.value; renderEmail(); save(); });
  $('#ph-col').addEventListener('change', (e) => { state.phone.col = e.target.value; renderPhone(); save(); });

  // Email controls
  $('#em-sep').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { state.email.sep = b.dataset.v; renderEmail(); save(); } });
  $('#em-names').addEventListener('change', (e) => { state.email.names = e.target.checked; renderEmail(); save(); });
  $('#em-copy').addEventListener('click', () => copy(emailText(), plural(collectEmails(scoped(), state.email.col).list.length, 'email')));
  $('#em-mail').addEventListener('click', () => {
    const { list } = collectEmails(scoped(), state.email.col);
    if (!list.length) { toast('No emails yet'); return; }
    const href = `mailto:?bcc=${list.map((x) => encodeURIComponent(x.email)).join(',')}`;
    if (href.length > 2000) toast('Long list: some mail apps cut it off. If people are missing, use Copy instead.', { ms: 8000 });
    location.href = href;
  });
  function exportEmails() {
    const { list } = collectEmails(scoped(), state.email.col);
    if (!list.length) { toast('No emails yet'); return; }
    download('email-list.csv', [['Name', 'Email'], ...list.map((x) => [x.name, x.email])]);
  }
  $('#em-csv').addEventListener('click', exportEmails);

  // Phone controls
  $('#ph-sep').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { state.phone.sep = b.dataset.v; renderPhone(); save(); } });
  $('#ph-names').addEventListener('change', (e) => { state.phone.names = e.target.checked; renderPhone(); save(); });
  $('#ph-copy').addEventListener('click', () => copy(phoneText(), plural(collectPhones(scoped(), state.phone.col).list.length, 'number')));
  function exportPhones() {
    const { list } = collectPhones(scoped(), state.phone.col);
    if (!list.length) { toast('No phone numbers yet'); return; }
    download('phone-list.csv', [['Name', 'Phone'], ...list.map((x) => [x.name, x.phone])]);
  }
  $('#ph-csv').addEventListener('click', exportPhones);

  show(state.view);
  return { refresh, show, exportEmails, exportPhones };
}
