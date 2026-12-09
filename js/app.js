// App wiring: tabs, toolbars, style controls, label editor popover, printing, import.
import { TEMPLATES, CUSTOM, setCustomSheets, sheetThumb, FONTS, fontStack, tmpl, perSheet, layout, esc, toCSV, isEmptyRow, valignOf, boldOf, sortHolds } from './model.js';
import { hasAddress, resolveToken, colOfRole } from './fields.js';
import { createOutputs } from './outputs.js';
import { buildWorkbook, readWorkspace } from './workspace.js';
import { openCustomSheet } from './customsheet.js';
import { createFontPicker, fontAvailable } from './fontpicker.js';
import { openFormat, missingFields } from './format.js';
import { VERSION, DATE, COMMIT } from './version.js';
import { labelsPDF } from './pdf.js';
import { state, save, saveNow, resetAll, defaults, onChange, onSaveError, newTab, newCol, blankRow, trimRows, undo, redo, breakCoalesce, coalesceNext, canUndo, canRedo, uid } from './store.js';
import { createGrid } from './grid.js';
import { findDupes, rowTip, labelTip } from './dupes.js';
import { createPreview, printHTML } from './preview.js';
import { icon } from './icons.js';
import { importFile, matrixToTable, hasHeaderRow } from './importer.js';
import { showMenu, toast, openDialog, createPicker, enhanceNumbers, showPalette, TEXT_COLORS } from './ui.js';

const $ = (s) => document.querySelector(s);
const tab = () => state.tabs.find((t) => t.id === state.activeId) || state.tabs[0];
// Tabs the outputs use: all of them, or just the active one.
const scopeTabs = () => (state.allTabs ? state.tabs : [tab()]);

onSaveError(() => toast('Could not save to this browser (storage full or blocked). Export your lists as CSV.', { ms: 8000 }));

// Possible duplicates among the printed contacts (D30): computed live, once per task, never saved.
let dupMemo = null;
function dupes() {
  if (state.dupesOff) return null;
  if (!dupMemo) { dupMemo = findDupes(scopeTabs(), state.out.format); queueMicrotask(() => { dupMemo = null; }); }
  return dupMemo;
}

// Selected rows that are one flagged row plus (some of) its direct matches: that row's match set, else null.
function dupRelOf(set) {
  const d = dupes();
  if (!d || !set.size || set.size > 50) return null;
  const keys = [...set].map((r) => `${tab().id}:${r}`);
  if (!keys.every((k) => d.has(k))) return null;
  for (const k of keys) {
    const info = d.get(k);
    const near = new Set([k, ...[...info.exact, ...info.addr, ...info.name].map((x) => x.key)]);
    if (keys.every((x) => near.has(x))) return near;
  }
  return null;
}

let syncGridZoom = () => {}, syncDocZoom = () => {}; // set up in the zoom section below

// ---------- changes ----------
let changeCount = 0;
function mutate(fn, { key, rows, noTrim } = {}) {
  changeCount++;
  const t = tab();
  fn(t);
  if (!noTrim) trimRows(t);
  coalesceNext(key);
  // An edit, paste, insert or move that breaks the order drops the header's sorted mark (full redraw).
  if (t.sort && !sortHolds(t)) { t.sort = null; rows = null; }
  afterChange(rows ? new Set(rows) : null);
}
function afterChange(changed) {
  dupMemo = null;
  grid.refresh(changed);
  preview.refresh(changed);
  outputs.refresh();
  updateInfo();
  save();
}
function fullRender() {
  dupMemo = null;
  grid.render();
  preview.render();
  outputs.refresh();
  syncControls();
  updateInfo();
}

// ---------- grid + preview ----------
const outputs = createOutputs({ state, save, toast, tabs: scopeTabs });
const grid = createGrid($('#grid'), {
  tab,
  mutate,
  saved: save,
  undo: () => doUndo(),
  // Pasting rows that start with a header row:
  // - into an empty tab at the first cell: the headers become the tab's columns;
  // - into the first column of a tab with contacts: columns are matched by name (or meaning,
  //   e.g. Postal Code = ZIP) and unknown headers become new columns.
  onPaste(m, r, c) {
    const t = tab();
    if (m.length < 2 || !hasHeaderRow(m)) return false;
    const empty = !t.rows.some((x) => !isEmptyRow(x));
    const { cols, rows } = matrixToTable(m);
    const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    if (empty && r === 0 && c === 0) {
      mutate((tt) => { tt.cols = cols; tt.rows = rows; tt.colWidths = {}; });
      grid.fitAll();
      toast(`Pasted ${plural(rows.length, 'contact')} with ${plural(cols.length, 'column')}`);
      return true;
    }
    if (empty || c !== 0) return false;
    const target = cols.map((pc) => resolveToken(t, pc.name).col || null);
    const matched = target.filter(Boolean).length;
    if (!matched) return false; // nothing lines up: paste as plain cells
    const added = target.length - matched;
    mutate((tt) => {
      cols.forEach((pc, j) => { if (!target[j]) { const nc = newCol(pc.name); tt.cols.push(nc); target[j] = nc.id; } });
      rows.forEach((src, i) => {
        while (tt.rows.length <= r + i) tt.rows.push(blankRow());
        const dst = tt.rows[r + i];
        cols.forEach((pc, j) => { const v = src.cells[pc.id]; if (v) dst.cells[target[j]] = v; else delete dst.cells[target[j]]; });
      });
    });
    grid.selectRows(rows.map((_, i) => r + i));
    toast(`Pasted ${plural(rows.length, 'contact')} · matched ${plural(matched, 'column')}${added ? `, added ${added}` : ''}`);
    return true;
  },
  onZoom(z) { state.gridZoom = z; save(); syncGridZoom(); },
  dupes,
  dupTip: rowTip,
  selectRowsOf(list, focus) { grid.selectRows(list, focus); },
  onSelect(set) {
    const rel = dupRelOf(set);
    grid.setDupRel(rel);
    preview.setDupRel(rel);
    preview.highlight(set);
    updateStatus();
  },
});
const preview = createPreview($('#preview'), {
  out: () => state.out,
  tabs: scopeTabs,
  activeId: () => tab().id,
  onPick(id, r) { if (id !== tab().id) switchTab(id); grid.selectRows([r]); },
  onPickMany(rows, focus) { grid.selectRows(rows, focus); },
  // Duplicate corner / Select duplicates on a label: that contact and its direct matches in its worksheet.
  onDupPick(key) {
    const i = key.lastIndexOf(':'), id = key.slice(0, i), r = +key.slice(i + 1);
    if (id !== tab().id) switchTab(id);
    const info = dupes()?.get(key);
    const same = info ? [...info.exact, ...info.addr, ...info.name].filter((x) => x.tab.id === id).map((x) => x.r) : [];
    grid.selectRows([r, ...same], r);
  },
  onRemove(rows) { // Delete on labels: uncheck those contacts (not deleted; Undo brings them back)
    grid.setPrint(rows, false);
    toast(`${plural(rows.length, 'contact')} unchecked: not printed`, { action: 'Undo', run: doUndo });
  }, // Ctrl/Shift+click on labels (active worksheet)
  // Double-click / Enter on a label: Format label, previewing that contact.
  onEdit(id, r) {
    if (id !== tab().id) switchTab(id);
    grid.selectRows([r]);
    showFormat({ tabId: id, r });
  },
  setStart(pos) { state.out.start = pos; preview.render(); updateInfo(); save(); },
  getZoom: () => state.docZoom,
  setZoom(z) { state.docZoom = z; save(); },
  onScale() { syncDocZoom(); },
  onPage(n, of) { $('#pv-page').textContent = `Page ${n} of ${of}`; },
  dupes,
  dupTip: labelTip,
});

function updateStatus() {
  const rs = tab().rows.filter((r) => !isEmptyRow(r));
  const n = rs.length, on = rs.filter((r) => r.print !== false).length;
  const { cells, rows, cols } = grid.info();
  // Whole rows / columns (the extent Select all uses) are named as such, with the cell count after.
  // Rows before columns, like Excel's "3R x 2C" while dragging.
  const sel = rows && cols ? ` · All selected (${plural(rows, 'row')}, ${plural(cols, 'column')}, ${plural(cells, 'cell')})`
    : rows ? ` · ${plural(rows, 'row')} selected (${plural(cells, 'cell')})`
    : cols ? ` · ${plural(cols, 'column')} selected (${plural(cells, 'cell')})`
    : cells > 1 ? ` · ${cells} cells selected` : '';
  const shown = grid.shown();
  $('#gstatus').textContent = `${shown != null ? `Showing ${shown} of ${n} · ` : ''}${on < n ? `${on} of ${n} contacts checked` : `${n} contact${n === 1 ? '' : 's'}`}${sel}`;
  syncShow();
}

// ---------- Show: filter the grid to some rows (per worksheet, not saved) ----------
const showBy = new Map(); // worksheet id -> filter key
const blankIn = (row, id) => !String(row.cells[id] ?? '').trim();
function showDefs() {
  const t = tab();
  const col = (role) => colOfRole(t, role);
  return [
    { k: 'dupes', label: 'Possible duplicates', test: (row, i) => !!dupes()?.get(`${tab().id}:${i}`), off: !dupes() },
    { k: 'checked', label: 'Checked', test: (row) => row.print !== false },
    { k: 'unchecked', label: 'Unchecked', test: (row) => row.print === false },
    { k: 'noaddr', label: 'Missing address', test: (row) => !hasAddress(tab(), row) },
    { k: 'noemail', label: 'Missing email', test: (row) => blankIn(row, colOfRole(tab(), 'email')), off: !col('email') },
    { k: 'nophone', label: 'Missing phone', test: (row) => blankIn(row, colOfRole(tab(), 'phone')), off: !col('phone') },
  ].filter((d) => !d.off);
}
const showDef = (k) => showDefs().find((d) => d.k === k);
function setShow(k) {
  const d = k && showDef(k);
  if (d) showBy.set(tab().id, k); else showBy.delete(tab().id);
  grid.setFilter(d ? d.test : null);
  updateStatus();
}
function syncShow() {
  const d = showDef(showBy.get(tab().id));
  // All rows: just the funnel; filtered: the funnel, the filter's name and a caret, in blue.
  const v = $('#show-btn .show-v');
  v.textContent = d ? d.label : '';
  v.hidden = !d;
  $('#show-btn .caret').toggleAttribute('hidden', !d);
  $('#show-btn').classList.toggle('on', !!d);
  $('#show-btn').setAttribute('aria-label', `Show: ${d ? d.label : 'All rows'}`);
}
// How many contacts of this worksheet pass a filter.
const matchCount = (d) => tab().rows.reduce((n, row, i) => n + (!isEmptyRow(row) && d.test(row, i) ? 1 : 0), 0);
$('#show-btn').addEventListener('click', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  const cur = showBy.get(tab().id);
  const n = tab().rows.filter((x) => !isEmptyRow(x)).length;
  showMenu(r.right, r.bottom + 4, [
    { icon: cur ? 'none' : 'check', label: 'All rows', kbd: String(n), run: () => setShow(null) },
    '-',
    ...showDefs().map((d) => {
      const c = matchCount(d);
      // Picking the current one again re-runs it (Excel's Reapply).
      return { icon: cur === d.k ? 'check' : 'none', label: d.label, kbd: String(c), disabled: !c, run: () => setShow(d.k) };
    }),
  ], { right: true });
});
function updateInfo() {
  const t = tab();
  const tabs = scopeTabs();
  const L = layout(state.out, tabs);
  let noAddr = 0;
  for (const x of tabs) for (const r of x.rows) if (r.print !== false && !isEmptyRow(r) && !hasAddress(x, r)) noAddr++;
  $('#totals').textContent = `${L.labels.length} label${L.labels.length === 1 ? '' : 's'}` +
    `${state.allTabs && state.tabs.length > 1 ? ` (all worksheets)` : ''}${noAddr ? ` · ${noAddr} without address` : ''}`;
  $('#all-tabs .from-v').textContent = state.allTabs ? 'All worksheets' : 'Active worksheet';
  $('#all-tabs').hidden = state.tabs.length < 2; // nothing to combine with one worksheet
  // Warning dot on Format when a tab in use lacks a field the template needs.
  const miss = missingFields(state.out.format, tabs);
  const dot = $('#btn-format .warn-dot');
  dot.hidden = !miss.length;
  $('#btn-format').title = miss.length ? `${miss.map((m) => `${m.tab.name}: no column for ${m.fields.map((f) => `{${f}}`).join(', ')}`).join('\n')}` : 'Choose which columns go on the label';
  $('#start').value = L.start + 1;
  $('#start').max = L.per;
  $('#start-of').textContent = `of ${L.per}`;
  $('#btn-undo').disabled = !canUndo();
  $('#btn-redo').disabled = !canRedo();
  updateStatus();
}

// ---------- tabs ----------
function uniqueName(name) {
  const names = new Set(state.tabs.map((t) => t.name));
  if (!names.has(name)) return name;
  let i = 2;
  while (names.has(`${name} (${i})`)) i++;
  return `${name} (${i})`;
}
function nextListName() {
  let i = 1;
  while (state.tabs.some((t) => t.name === `List ${i}`)) i++;
  return `List ${i}`;
}
function renderTabs() {
  $('#tabs').innerHTML = state.tabs.map((t) => `<div class="tab${t.id === state.activeId ? ' active' : ''}" role="tab" aria-selected="${t.id === state.activeId}" data-id="${t.id}" title="${esc(t.name)} (double-click to rename)">
      <span class="tab-name">${esc(t.name)}</span><button class="tab-x" title="Close list" aria-label="Close ${esc(t.name)}">✕</button></div>`).join('') +
    '<button class="tab-add" title="New list" aria-label="New list">+</button>';
  $('#tabs .tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
// Mouse wheel scrolls the tab strip sideways when it overflows.
$('#tabs').addEventListener('wheel', (e) => { const t = e.currentTarget; if (t.scrollWidth > t.clientWidth && !e.shiftKey) { t.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
function switchTab(id) {
  grid.commitEdit();
  closeEditor();
  state.activeId = id;
  grid.reset();
  grid.setFilter(showDef(showBy.get(id))?.test || null, false);
  renderTabs();
  fullRender();
  save();
}
function addTab(name, rows = [], cols) {
  const t = cols ? newTab(uniqueName(name), rows, cols) : newTab(uniqueName(name), rows);
  state.tabs.push(t);
  return t;
}
function closeTab(id) {
  const i = state.tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  const [removed] = state.tabs.splice(i, 1);
  if (!state.tabs.length) state.tabs.push(newTab('List 1'));
  if (state.activeId === id) state.activeId = state.tabs[Math.min(i, state.tabs.length - 1)].id;
  switchTab(state.activeId);
  const isEmpty = !removed.rows.some((r) => !isEmptyRow(r));
  if (!isEmpty) {
    toast(`Closed “${removed.name}”`, {
      action: 'Undo', ms: 9000,
      run() {
        // Drop the placeholder list created when the last one closed.
        if (state.tabs.length === 1 && !state.tabs[0].rows.length && i === 0) state.tabs.length = 0;
        state.tabs.splice(Math.min(i, state.tabs.length), 0, removed);
        switchTab(removed.id);
      },
    });
  }
}
function renameTab(id) {
  const el = $(`#tabs .tab[data-id="${id}"] .tab-name`);
  const t = state.tabs.find((x) => x.id === id);
  if (!el || !t) return;
  const inp = document.createElement('input');
  inp.className = 'tab-rename';
  inp.value = t.name;
  el.replaceWith(inp);
  inp.focus();
  inp.select();
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    const v = inp.value.trim();
    if (ok && v && v !== t.name) { t.name = v; save(); }
    renderTabs();
  };
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  inp.addEventListener('blur', () => finish(true));
}
function exportCSV(t) {
  const m = [t.cols.map((c) => c.name)];
  for (const r of t.rows) if (!isEmptyRow(r)) m.push(t.cols.map((c) => r.cells[c.id] ?? ''));
  const blob = new Blob(['﻿' + toCSV(m) + '\r\n'], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${t.name.replace(/[\\/:*?"<>|]+/g, '_')}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$('#tabs').addEventListener('click', (e) => {
  if (e.target.closest('.tab-add')) { const t = addTab(nextListName()); switchTab(t.id); return; }
  const tb = e.target.closest('.tab');
  if (!tb) return;
  if (e.target.closest('.tab-x')) { closeTab(tb.dataset.id); return; }
  if (tb.dataset.id !== state.activeId && !e.target.matches('.tab-rename')) switchTab(tb.dataset.id);
});
$('#tabs').addEventListener('dblclick', (e) => {
  const tb = e.target.closest('.tab');
  if (tb && !e.target.closest('.tab-x')) renameTab(tb.dataset.id);
});
$('#tabs').addEventListener('mousedown', (e) => {
  const tb = e.target.closest('.tab');
  if (tb && e.button === 1) { e.preventDefault(); closeTab(tb.dataset.id); }
});
$('#tabs').addEventListener('contextmenu', (e) => {
  const tb = e.target.closest('.tab');
  if (!tb) return;
  e.preventDefault();
  const t = state.tabs.find((x) => x.id === tb.dataset.id);
  showMenu(e.clientX, e.clientY, [
    { icon: 'rename', label: 'Rename', run: () => renameTab(t.id) },
    { icon: 'duplicate', label: 'Duplicate', run: () => { const c = structuredClone(t); c.id = uid(); c.name = uniqueName(`${t.name} copy`); c.rows.forEach((r) => { r.id = uid(); }); state.tabs.splice(state.tabs.indexOf(t) + 1, 0, c); switchTab(c.id); } },
    { icon: 'export', label: 'Export CSV', run: () => exportCSV(t) },
    '-',
    { icon: 'clear', label: 'Clear data…', run: () => confirmClearTab(t) },
    { icon: 'close', label: 'Close', run: () => closeTab(t.id) },
  ]);
});

// ---------- grid toolbar ----------
// Undo/redo restore the whole document, so redraw everything that shows it.
function afterHistory() {
  closeEditor(false);
  setCustomSheets(state.customSheets);
  tplPicker.setItems(sheetItems());
  renderTabs();
  fullRender();
  save();
  if (fq.value) showN(grid.findNext(fq.value, fmc.checked, 1, true)); // search counts follow the restored text
}
function doUndo() { grid.commitEdit(); if (undo()) afterHistory(); }
function doRedo() { grid.commitEdit(); if (redo()) afterHistory(); }
$('#btn-undo').addEventListener('click', doUndo);
$('#btn-redo').addEventListener('click', doRedo);
// ---------- search / replace (search box in the grid toolbar) ----------
const fq = $('#f-q'), fr = $('#f-r'), fmc = $('#f-mc'), fn = $('#f-n'), searchBox = $('#search');
// Replace card: opened with the caret left of the search box (or Ctrl+H). It stays open (caret shown, pointing
// down) while the replace field has text; the card itself shows while the search has focus.
function setReplace(on) { searchBox.classList.toggle('rep-open', on); $('#f-rt').setAttribute('aria-expanded', String(on)); }
function openFind(replace) {
  grid.commitEdit();
  if (replace) { setReplace(true); fq.focus(); } // the card shows while the search has focus; then the replace field can take it
  const inp = replace ? fr : fq;
  inp.focus();
  inp.select();
}
function clearFind() { fq.value = ''; onQuery(); grid.focus(); }
// Leaving the search with nothing in it also empties the replace field.
searchBox.addEventListener('focusout', (e) => {
  if (searchBox.contains(e.relatedTarget)) return;
  if (!fq.value) fr.value = '';
  if (!fr.value) setReplace(false); // with a replacement typed, the caret (and the open card next time) stays
});
$('#f-rt').addEventListener('click', () => { const on = !searchBox.classList.contains('rep-open'); setReplace(on); (on ? fr : fq).focus(); });
const showN = (res) => { fn.textContent = fq.value ? (res.n ? `${res.i}/${res.n}` : '0/0') : ''; searchBox.classList.toggle('no-res', !res.n); };
let hlT = 0;
function onQuery() {
  searchBox.classList.toggle('has-q', !!fq.value);
  showN(grid.findNext(fq.value, fmc.checked, 1, true));
  clearTimeout(hlT);
  hlT = setTimeout(() => grid.setHighlight(fq.value, fmc.checked), 80);
}
fq.addEventListener('input', onQuery);
fmc.addEventListener('change', onQuery);
$('#f-next').addEventListener('click', () => showN(grid.findNext(fq.value, fmc.checked, 1)));
$('#f-prev').addEventListener('click', () => showN(grid.findNext(fq.value, fmc.checked, -1)));
$('#f-rep').addEventListener('click', () => { showN(grid.replaceOne(fq.value, fr.value, fmc.checked)); grid.setHighlight(fq.value, fmc.checked); });
$('#f-all').addEventListener('click', () => {
  const n = grid.replaceAll(fq.value, fr.value, fmc.checked);
  showN(grid.findNext(fq.value, fmc.checked, 1, true)); // the box shows the matches left (n/m), the toast says what was replaced
  // Like Excel's "We made N replacements": a toast for Replace all (one Replace shows in the cell itself).
  toast(n ? `Replaced ${n} ${n === 1 ? 'match' : 'matches'}` : 'Nothing to replace', n ? { action: 'Undo', run: doUndo } : {});
  grid.setHighlight(fq.value, fmc.checked);
});
$('#f-x').addEventListener('click', clearFind);
$('#f-rx').addEventListener('click', () => { fr.value = ''; fr.focus(); });
// Clicks on the step buttons or on empty parts of the box / replace panel keep focus, so the panel stays open.
searchBox.addEventListener('mousedown', (e) => { if (e.target.closest('.search-b') || !e.target.closest('input, button')) e.preventDefault(); }); // labels too: they don't take focus
searchBox.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); clearFind(); }
  else if (e.key === 'Enter') {
    e.preventDefault();
    if (e.target === fr) { showN(grid.replaceOne(fq.value, fr.value, fmc.checked)); grid.setHighlight(fq.value, fmc.checked); }
    else showN(grid.findNext(fq.value, fmc.checked, e.shiftKey ? -1 : 1));
  }
});

// ---------- style + template ----------
const USE_ORDER = ['Address', 'Return address', 'Shipping', 'Full sheet'];
setCustomSheets(state.customSheets);
function useSheet(v) {
  const o = state.out;
  o.template = v;
  o.start = Math.min(o.start, perSheet(tmpl(o.template)) - 1);
  tplPicker.setItems(sheetItems());
  tplPicker.setValue(v);
  preview.render(); updateInfo(); save();
}
function editCustom(existing) {
  openCustomSheet({
    from: tmpl(state.out.template),
    existing,
    onSave(sheet) {
      const i = state.customSheets.findIndex((x) => x.id === sheet.id);
      if (i >= 0) state.customSheets[i] = sheet; else state.customSheets.push(sheet);
      setCustomSheets(state.customSheets);
      useSheet(sheet.id);
    },
    onDelete() {
      state.customSheets = state.customSheets.filter((x) => x.id !== existing.id);
      setCustomSheets(state.customSheets);
      useSheet(state.out.template === existing.id ? Object.keys(TEMPLATES)[0] : state.out.template);
    },
  });
}
function sheetItems() {
  const builtIn = Object.values(TEMPLATES)
    .sort((a, b) => USE_ORDER.indexOf(a.use) - USE_ORDER.indexOf(b.use))
    .map((t) => ({ value: t.id, main: t.brand, sub: `${t.size} · ${t.count}`, group: t.use, icon: sheetThumb(t) }));
  const custom = state.customSheets.map((t) => ({ value: t.id, main: t.brand, sub: `${t.size} · ${t.count}`, group: 'Custom', icon: sheetThumb(t) }));
  const cur = CUSTOM[state.out.template];
  const actions = [{ value: '__new', main: 'New custom size…', group: 'Custom', action: () => editCustom(null) }];
  if (cur) actions.push({ value: '__edit', main: `Edit “${cur.brand}”…`, group: 'Custom', action: () => editCustom(cur) });
  return [...builtIn, ...custom, ...actions];
}
const tplPicker = createPicker($('#tpl'), { label: 'Label sheet', items: sheetItems(), onChange: useSheet });
// Font menu: Recent (last few used), Common, and installed fonts in a "More fonts ›" submenu.
const RECENT_N = 6;
const fontPicker = createFontPicker($('#font'), {
  recent: () => (state.recentFonts || []).slice(0, RECENT_N),
  common: Object.keys(FONTS),
  installed: () => (state.installedFonts || []).filter((f) => !FONTS[f]),
  value: () => state.out.style.font,
  onPick: useFont,
  loadInstalled,
  typeName: typeFont,
});
function renderFonts() { fontPicker.refresh(); }
function useFont(f) {
  if (!fontAvailable(f)) toast(`“${f}” isn’t installed on this computer, so labels will use Arial.`, { ms: 7000 });
  state.recentFonts = [f, ...(state.recentFonts || []).filter((x) => x !== f)].slice(0, RECENT_N);
  setStyle('font', f);
}
// Asks the browser for installed fonts (Chrome/Edge). Returns true if the list was loaded.
async function loadInstalled() {
  if (!('queryLocalFonts' in window)) { typeFont(); return false; }
  try {
    const fonts = await window.queryLocalFonts();
    const fams = [...new Set(fonts.map((f) => f.family))].sort((a, b) => a.localeCompare(b));
    if (!fams.length) { toast('No installed fonts were shared'); return false; }
    state.installedFonts = fams;
    save();
    return true;
  } catch {
    toast('Font access was blocked. Allow it in the site settings, or type a font name.', { ms: 7000 });
    return false;
  }
}
function typeFont() {
  openDialog({
    title: 'Use another font',
    body: `<p class="muted">This browser can’t list installed fonts (Chrome and Edge can). Type the name of a font installed on this computer.</p>
      <input class="font-name" placeholder="e.g. Brush Script MT" style="width:100%" spellcheck="false">`,
    buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Use font', value: 'ok', primary: true }],
    onReady(dlg) { setTimeout(() => dlg.querySelector('.font-name').focus(), 0); },
    onClose(v, dlg) {
      const f = dlg.querySelector('.font-name').value.trim();
      if (v === 'ok' && f) useFont(f);
    },
  });
}
function syncControls() {
  const o = state.out, s = o.style;
  tplPicker.setValue(tmpl(o.template).id);
  renderFonts();
  $('#size').value = s.size;
  document.querySelectorAll('#align button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === s.align)));
  document.querySelectorAll('#valign button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === valignOf(s))));
  document.querySelectorAll('#bold button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === boldOf(s))));
  $('#color-bar').style.background = s.color || '#000000';
}
function setStyle(k, v) { state.out.style[k] = v; preview.render(); syncControls(); save(); }
$('#size').addEventListener('change', (e) => {
  const v = Math.min(72, Math.max(6, Math.round(parseFloat(e.target.value) * 2) / 2 || 11));
  setStyle('size', v);
});
$('#align').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setStyle('align', b.dataset.v); });
$('#valign').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setStyle('valign', b.dataset.v); });
$('#bold').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setStyle('bold', b.dataset.v); });
$('#color').addEventListener('click', (e) => showPalette(e.currentTarget, { colors: TEXT_COLORS, value: state.out.style.color || '#000000', onPick: (c) => setStyle('color', c || '#000000') }));
function showFormat(start) {
  grid.commitEdit();
  openFormat({
    out: state.out, tabs: scopeTabs(), sheet: tmpl(state.out.template), start,
    onSave({ format, copies }) { state.out.format = format; state.out.copies = copies; dupMemo = null; grid.markDupes(); preview.render(); updateInfo(); save(); },
  });
}
$('#btn-format').addEventListener('click', () => showFormat());
// Source of the outputs: every worksheet combined, or only the one being edited.
function setAllTabs(on) { state.allTabs = on; dupMemo = null; preview.render(); grid.markDupes(); outputs.refresh(); updateInfo(); save(); }
$('#all-tabs').addEventListener('click', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  showMenu(r.right, r.bottom + 4, [
    { icon: state.allTabs ? 'check' : 'none', label: 'All worksheets (combined)', run: () => setAllTabs(true) },
    { icon: state.allTabs ? 'none' : 'check', label: 'Active worksheet only', run: () => setAllTabs(false) },
  ], { right: true });
});
$('#start').addEventListener('change', (e) => {
  const per = perSheet(tmpl(state.out.template));
  state.out.start = Math.min(per, Math.max(1, parseInt(e.target.value, 10) || 1)) - 1;
  preview.render(); updateInfo(); save();
});

// ---------- label editor popover ----------
let pop = null;
function closeEditor(refocus) {
  if (!pop) return;
  pop.el.remove();
  pop = null;
  const t = tab();
  breakCoalesce();
  const n = t.rows.length;
  trimRows(t);
  if (t.rows.length !== n) { grid.render(); preview.render(); outputs.refresh(); updateInfo(); save(); }
  if (refocus) $('#preview').focus({ preventScroll: true });
}
document.addEventListener('mousedown', (e) => { if (pop && !pop.el.contains(e.target)) closeEditor(false); });

// ---------- printing ----------
const printRoot = $('#print-root');
let printing = false;
function preparePrint(test) {
  const pg = tmpl(state.out.template).page;
  let st = document.getElementById('page-size');
  if (!st) { st = document.createElement('style'); st.id = 'page-size'; document.head.appendChild(st); }
  st.textContent = `@media print { @page { size: ${pg.w}in ${pg.h}in; margin: 0; } }`;
  printRoot.innerHTML = printHTML(state.out, scopeTabs(), test);
  printing = true;
}
window.addEventListener('beforeprint', () => { grid.commitEdit(); if (!printing) preparePrint(false); });
window.addEventListener('afterprint', () => { printing = false; printRoot.innerHTML = ''; });
function paperName() {
  const { w, h } = tmpl(state.out.template).page;
  if (Math.abs(w - 8.5) < 0.01) return h > 12 ? 'Legal' : 'Letter';
  return Math.abs(w * 25.4 - 210) < 1 ? 'A4' : `${+w.toFixed(2)} × ${+h.toFixed(2)} in`;
}
// always: show the "Before you print" dialog even when it is turned off (Help > Printing tips).
function doPrint(test, { always = false } = {}) {
  grid.commitEdit();
  closeEditor(false);
  const empty = () => !test && !layout(state.out, scopeTabs()).labels.length;
  const nothing = () => toast('Nothing to print yet. Add contacts with an address first.');
  if (!always && empty()) { nothing(); return; }
  const go = () => { if (!test && pdfPrinting()) printPDF(); else { preparePrint(test); window.print(); } };
  if (state.printHintOff && !always) { go(); return; }
  openDialog({
    title: test ? 'Print a test page' : 'Before you print',
    body: `<ol class="checklist">
        <li>Paper size: <b>${paperName()}</b></li>
        <li>Scale: <b>100%</b> / <b>Actual size</b> (not “Fit to page”)</li>
        <li>Margins: <b>None</b> or <b>Default</b></li>
        <li>Headers and footers: <b>off</b></li>
      </ol>
      <p class="muted">${test ? 'Print on plain paper, then hold it against a label sheet up to the light. The boxes should line up with the labels.' : 'Tip: <a href="#" class="test-link">print a test page</a> on plain paper first to check alignment.'}</p>
      <label class="chk"><input type="checkbox" class="hint-off"${state.printHintOff ? ' checked' : ''}> Don’t show this again</label>`,
    buttons: always ? [{ label: 'Close', value: 'cancel', primary: true }] // Help > Printing tips: read only, no Print
      : [{ label: 'Cancel', value: 'cancel' }, { label: test ? 'Print test page' : 'Print', value: 'ok', primary: true }],
    onReady(dlg) {
      dlg.querySelector('.test-link')?.addEventListener('click', (e) => { e.preventDefault(); dlg.close('test'); });
      // Same setting as Settings > "Show the print checklist": applies at once.
      dlg.querySelector('.hint-off').addEventListener('change', (e) => { state.printHintOff = e.target.checked; save(); });
    },
    onClose(v) {
      if (v === 'test') { setTimeout(() => { preparePrint(true); window.print(); }, 60); return; } // straight to printing, no second dialog
      if (v !== 'ok') return;
      if (empty()) { nothing(); return; }
      setTimeout(go, 60);
    },
  });
}
$('#btn-print').addEventListener('click', () => doPrint(false));

// Download PDF (D32): made in the app (one click, actual size, every browser), or the browser's Save as PDF.
let pdfBusy = false;
async function downloadPDF() {
  grid.commitEdit();
  closeEditor(false);
  if (!layout(state.out, scopeTabs()).labels.length) { toast('Nothing to save yet. Add contacts with an address first.'); return; }
  if (state.pdfBrowser) {
    toast('In the print dialog, choose “Save as PDF” as the printer.', { ms: 8000 });
    setTimeout(() => { preparePrint(false); window.print(); }, 300);
    return;
  }
  const blob = await buildPDF($('#btn-pdf'), 'PDF');
  if (!blob) return;
  const name = `${(fileName || 'Labels').replace(/\.xlsx$/i, '')}${fileName ? ' labels' : ''}.pdf`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast(`Saved ${name}`);
}
// Makes the labels PDF, showing progress on the button that asked (no overlay: the app stays usable; the
// percentage appears only when it takes a moment). Returns the Blob, or null.
async function buildPDF(b, word) {
  if (pdfBusy) return null;
  pdfBusy = true;
  const label = b.innerHTML;
  b.disabled = true;
  const t0 = performance.now();
  const onProgress = (n, of) => { if (performance.now() - t0 > 300) b.lastChild.textContent = `${word} ${Math.floor((n / of) * 100)}%`; };
  try {
    return await labelsPDF(printHTML(state.out, scopeTabs(), false), { onProgress });
  } catch (e) {
    console.error(e);
    toast('Could not make the PDF. Try Print and choose “Save as PDF”.', { ms: 8000 });
    return null;
  } finally {
    pdfBusy = false;
    b.disabled = false;
    b.innerHTML = label;
  }
}
// Print through the PDF (Chrome / Edge): the print dialog previews our ready-made PDF instead of laying out
// the label pages itself, which made the dialog stutter. Firefox prints PDFs at low resolution and Safari
// can't print a PDF frame reliably, so they print the pages as before.
const chromium = () => !!navigator.userAgentData?.brands?.some((x) => /Chromium/.test(x.brand));
const pdfPrinting = () => chromium() && !state.pdfBrowser && !state.printPages;
let printFrame = null;
async function printPDF() {
  const blob = await buildPDF($('#btn-print'), 'Print');
  if (!blob) return;
  if (printFrame) { URL.revokeObjectURL(printFrame.src); printFrame.remove(); }
  const f = printFrame = document.createElement('iframe');
  f.className = 'print-frame';
  f.title = 'Labels PDF';
  f.addEventListener('load', () => setTimeout(() => {
    try { f.contentWindow.focus(); f.contentWindow.print(); } catch { preparePrint(false); window.print(); }
  }, 50), { once: true });
  f.src = URL.createObjectURL(blob);
  document.body.appendChild(f);
}
$('#btn-pdf').addEventListener('click', downloadPDF);

// ---------- save / open workspace (.xlsx) ----------
let fileHandle = null; // File System Access handle (Chrome/Edge) for Ctrl+S to the same file
let fileName = '';
let savedSig = null;
const XLSX_TYPE = { description: 'Excel workbook', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } };
const sigOf = () => JSON.stringify([state.tabs.map((t) => [t.name, t.rows.filter((r) => !isEmptyRow(r))]), state.out]);
let titleRaf = 0;
function updateFileTitle() {
  cancelAnimationFrame(titleRaf);
  titleRaf = requestAnimationFrame(() => {
    const dirty = fileName && sigOf() !== savedSig;
    $('#file-name').innerHTML = fileName ? `${esc(fileName)}${dirty ? '<span class="dot" title="Unsaved changes">●</span>' : ''}` : '';
    document.title = fileName ? `${dirty ? '• ' : ''}${fileName} · Label Print Studio` : 'Label Print Studio';
  });
}
onChange(updateFileTitle);
// Undo/redo buttons follow the history, which save() updates.
onChange(() => { $('#btn-undo').disabled = !canUndo(); $('#btn-redo').disabled = !canRedo(); });
function markSaved(name) { fileName = name; savedSig = sigOf(); updateFileTitle(); }

async function saveFile(saveAs) {
  grid.commitEdit();
  let data;
  try { data = await buildWorkbook(state); } catch (e) { toast(`Couldn't create the file: ${e.message}`); return; }
  if ('showSaveFilePicker' in window) {
    try {
      if (!fileHandle || saveAs) {
        fileHandle = await window.showSaveFilePicker({ suggestedName: fileName || 'contacts.xlsx', types: [XLSX_TYPE] });
      }
      const w = await fileHandle.createWritable();
      await w.write(data);
      await w.close();
      markSaved(fileHandle.name);
      toast(`Saved ${fileHandle.name}`);
    } catch (e) {
      if (e.name !== 'AbortError') toast(`Couldn't save: ${e.message}`, { ms: 7000 });
    }
    return;
  }
  // Other browsers: download a copy.
  const name = fileName || 'contacts.xlsx';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: Object.keys(XLSX_TYPE.accept)[0] }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  markSaved(name);
  toast(`Downloaded ${name}`);
}

async function openFile() {
  if ('showOpenFilePicker' in window) {
    try {
      const [h] = await window.showOpenFilePicker({ types: [XLSX_TYPE, { description: 'CSV', accept: { 'text/csv': ['.csv', '.tsv', '.txt'] } }], excludeAcceptAllOption: false });
      const file = await h.getFile();
      if (await openWorkspace(file, h)) return;
      importFiles([file]);
    } catch (e) { if (e.name !== 'AbortError') toast(`Couldn't open: ${e.message}`); }
    return;
  }
  fileInput.click();
}

// Opens a saved workspace file; returns false if the file isn't one (so it's imported instead).
async function openWorkspace(file, handle) {
  let ws;
  try { ws = await readWorkspace(file); } catch { ws = null; }
  if (!ws) return false;
  grid.commitEdit();
  closeEditor(false);
  const hasData = state.tabs.some((t) => t.rows.some((r) => !isEmptyRow(r)));
  const apply = (mode) => {
    if (mode === 'replace') {
      const prev = { tabs: state.tabs, activeId: state.activeId, out: state.out, email: state.email, phone: state.phone, fileHandle, fileName, savedSig };
      state.tabs = ws.tabs.length ? ws.tabs : [newTab('List 1')];
      state.activeId = state.tabs[Math.min(ws.settings.active || 0, state.tabs.length - 1)].id;
      for (const cs of ws.settings.customSheets || []) if (!state.customSheets.some((x) => x.id === cs.id)) state.customSheets.push(cs);
      setCustomSheets(state.customSheets);
      tplPicker.setItems(sheetItems());
      if (ws.settings.out) state.out = { ...state.out, ...ws.settings.out, style: { ...state.out.style, ...(ws.settings.out.style || {}) } };
      if (ws.settings.email) state.email = { ...state.email, ...ws.settings.email };
      if (ws.settings.phone) state.phone = { ...state.phone, ...ws.settings.phone };
      if (typeof ws.settings.allTabs === 'boolean') state.allTabs = ws.settings.allTabs;
      fileHandle = handle || null;
      switchTab(state.activeId);
      markSaved(file.name);
      if (hasData) {
        toast(`Opened ${file.name}`, {
          action: 'Undo', ms: 9000,
          run() {
            Object.assign(state, { tabs: prev.tabs, activeId: prev.activeId, out: prev.out, email: prev.email, phone: prev.phone });
            ({ fileHandle, fileName, savedSig } = prev);
            switchTab(state.activeId);
            updateFileTitle();
          },
        });
      } else toast(`Opened ${file.name}`);
    } else {
      for (const t of ws.tabs) { t.name = uniqueName(t.name); state.tabs.push(t); }
      if (ws.tabs.length) switchTab(ws.tabs[0].id);
      toast(`Added ${ws.tabs.length} list${ws.tabs.length === 1 ? '' : 's'} from ${file.name}`);
    }
    save();
  };
  if (!hasData) { apply('replace'); return true; }
  openDialog({
    title: `Open ${file.name}`,
    body: `<p>Replace your current lists with the ${ws.tabs.length} list${ws.tabs.length === 1 ? '' : 's'} in this file, or add them as new tabs?</p>`,
    buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Add as new tabs', value: 'add' }, { label: 'Replace', value: 'replace', primary: true }],
    onClose(v) { if (v === 'replace' || v === 'add') apply(v); },
  });
  return true;
}

const countContacts = (tabs) => tabs.reduce((a, t) => a + t.rows.filter((r) => !isEmptyRow(r)).length, 0);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
// Clears one tab's contacts (its columns stay). Undoable.
function confirmClearTab(t) {
  const n = countContacts([t]);
  if (!n) { toast(`“${t.name}” is already empty`); return; }
  openDialog({
    title: `Clear “${t.name}”?`,
    body: `<p>This removes all ${plural(n, 'contact')} in this tab. The columns stay, and you can undo it.</p>`,
    buttons: [{ label: 'Cancel', value: 'cancel', focus: true }, { label: 'Clear tab', value: 'clear', danger: true }],
    onClose(v) {
      if (v !== 'clear') return;
      if (t.id !== state.activeId) switchTab(t.id);
      mutate((tt) => { tt.rows = []; tt.sort = null; });
      toast(`Cleared “${t.name}”`, { action: 'Undo', ms: 9000, run: doUndo });
    },
  });
}
// Reset dialog: pick what to reset ('data': tabs and contacts, 'settings': label, fonts, custom sheets, list
// options, view, or 'all'), then confirm with the red button (its label follows the choice).
function showReset(pick = 'data') {
  const n = countContacts(state.tabs);
  const lists = state.tabs.length > 1 ? `all ${state.tabs.length} worksheets` : 'your worksheet';
  const opts = [
    ['data', 'All data', `Deletes ${lists} and ${plural(n, 'contact')}. Settings stay.`, 'Delete all data'],
    ['settings', 'All settings', 'Label sheet and format, font and size, custom sheets, saved font list, email/phone list options and zoom. Worksheets and contacts stay.', 'Reset settings'],
    ['all', 'All data and settings', 'Everything, as if you just opened the app for the first time.', 'Reset everything'],
  ];
  openDialog({
    title: 'Reset',
    body: `<div class="reset-opts">${opts.map(([v, l, d], i) => `<label class="reset-opt"><input type="radio" name="reset-k" value="${v}"${v === pick ? ' checked' : ''}><span><span>${l}</span><span class="muted small">${d}</span></span></label>`).join('')}</div>
      <p class="muted">This can’t be undone. To keep a copy, cancel and use <b>File › Save</b> first.</p>`,
    buttons: [{ label: 'Cancel', value: 'cancel', focus: true }, { label: opts.find((o) => o[0] === pick)[3], value: 'reset', danger: true }],
    onReady(dlg) {
      const btn = dlg.querySelector('button[value="reset"]');
      dlg.querySelector('.reset-opts').addEventListener('change', (e) => { btn.textContent = opts.find((o) => o[0] === e.target.value)[3]; });
    },
    onClose(v, dlg) {
      if (v !== 'reset') return;
      const kind = dlg.querySelector('input[name="reset-k"]:checked').value;
      if (kind === 'all') { resetAll(); location.reload(); return; }
      if (kind === 'data') {
        const t = newTab('List 1');
        state.tabs = [t];
        state.activeId = t.id;
      } else Object.assign(state, defaults());
      saveNow();
      location.reload();
    },
  });
}
$('#btn-file').addEventListener('click', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  showMenu(r.left, r.bottom + 4, [
    { icon: 'open', label: 'Open…', kbd: 'Ctrl+O', run: openFile },
    { icon: 'save', label: 'Save', kbd: 'Ctrl+S', run: () => saveFile(false) },
    { icon: 'saveAs', label: 'Save as…', kbd: 'Ctrl+Shift+S', run: () => saveFile(true) },
    '-',
    { icon: 'import', label: 'Import CSV or Excel…', run: () => fileInput.click() },
    '-',
    { icon: 'export', label: `Export “${tab().name}” as CSV`, run: () => exportCSV(tab()) },
    '-',
    { icon: 'reset', label: 'Reset…', danger: true, run: showReset },
    '-',
    { icon: 'settings', label: 'Settings…', run: showSettings },
    { icon: 'help', label: 'Help', submenu: helpItems() },
    { icon: 'about', label: 'About', run: showAbout },
  ]);
});

// ---------- import ----------
const fileInput = $('#file');
$('#btn-save').addEventListener('click', () => saveFile(false));
fileInput.addEventListener('change', () => { importFiles([...fileInput.files]); fileInput.value = ''; });
async function importFiles(files) {
  grid.commitEdit();
  closeEditor(false);
  let first = null, total = 0, lists = 0;
  for (const f of files) {
    if (await openWorkspace(f, null)) continue; // a file saved by this app
    const res = await importFile(f);
    for (const { name, cols, rows } of res) {
      const cur = tab();
      let t;
      if (!first && !cur.rows.some((r) => !isEmptyRow(r))) {
        t = cur; // fill the current tab when it's empty
        if (/^List \d+$/.test(cur.name)) t.name = uniqueName(name);
        t.cols = cols;
        t.rows = rows;
        t.colWidths = {};
      } else t = addTab(name, rows, cols);
      first ||= t;
      total += rows.length;
      lists++;
    }
  }
  if (!first) return;
  switchTab(first.id);
  grid.fitAll();
  toast(`Imported ${total} contact${total === 1 ? '' : 's'}${lists > 1 ? ` into ${lists} lists` : ''}`);
}
document.addEventListener('dragover', (e) => {
  if (![...e.dataTransfer.types].includes('Files')) return;
  e.preventDefault();
  document.body.classList.add('dropping');
});
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
document.addEventListener('drop', (e) => {
  document.body.classList.remove('dropping');
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  importFiles([...e.dataTransfer.files]);
});

// ---------- theme (system, light or dark; see Settings) ----------
const mq = matchMedia('(prefers-color-scheme: dark)');
const applyTheme = () => {
  document.documentElement.dataset.theme = state.theme === 'light' || state.theme === 'dark' ? state.theme : mq.matches ? 'dark' : 'light';
  // The installed app's title bar takes this color: follow the chosen theme, not only the system one.
  const panel = getComputedStyle(document.documentElement).getPropertyValue('--panel').trim();
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => { m.content = panel; });
};
mq.addEventListener('change', applyTheme);

// ---------- zoom ----------
function zoomControl(el, { min, max, step, get, set, reset, label }) {
  const range = el.querySelector('input');
  const sync = () => { const v = Math.round(get() * 100); range.value = v; range.style.setProperty('--p', `${((range.value - min) / (max - min)) * 100}%`); el.querySelector('.zv').textContent = label ? label() : `${v}%`; };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.classList.contains('zv')) reset();
    else set(Math.min(max, Math.max(min, (Math.round(get() * 100 / step) + +b.dataset.d) * step)) / 100);
    sync();
  });
  range.addEventListener('input', () => { set(+range.value / 100); sync(); });
  return sync;
}
syncGridZoom = zoomControl($('#gzoom'), {
  min: 50, max: 200, step: 10,
  get: () => grid.zoom(),
  set: (v) => grid.setZoom(v),
  reset: () => grid.setZoom(1),
});
syncDocZoom = zoomControl($('#dzoom'), {
  min: 25, max: 400, step: 10,
  get: () => preview.scale(),
  set: (v) => preview.zoomTo(v),
  reset: () => preview.zoomTo(1),
});

// ---------- help ----------
const REPO = 'https://github.com/mmorgan4x/label-print-studio';
const SHORTCUTS = [
  ['Move', 'Arrows · Tab / Shift+Tab · Enter / Shift+Enter'],
  ['Jump to edge of data', 'Ctrl+Arrow'],
  ['Row start / end · first / last cell', 'Home / End · Ctrl+Home / Ctrl+End'],
  ['Page up / down', 'PgUp / PgDn'],
  ['Extend selection', 'Shift+Arrow · Shift+click · drag'],
  ['Add a separate range', 'Ctrl+click'],
  ['Select all · row · column', 'Ctrl+A · Shift+Space · Ctrl+Space'],
  ['Edit cell', 'F2 · double-click · just start typing'],
  ['Cancel edit', 'Esc'],
  ['Clear', 'Delete'],
  ['Cut · copy · paste', 'Ctrl+X · Ctrl+C · Ctrl+V (works with Excel / Sheets)'],
  ['Fill down · fill right', 'Ctrl+D · Ctrl+R · drag the fill handle'],
  ['Type into all selected cells', 'type, then Ctrl+Enter'],
  ['Insert row · delete rows', 'Ctrl+Shift++ · Ctrl+−'],
  ['Print / skip rows', 'Checkbox left of the row number · right-click for several rows'],
  ['Undo · redo', 'Ctrl+Z · Ctrl+Y'],
  ['Find · replace', 'Ctrl+F · Ctrl+H'],
  ['Fit a column', 'Double-click the header border'],
  ['Zoom grid or sheet', 'Ctrl+mouse wheel · slider in the status bar'],
  ['Preview: select · format label', 'Click · double-click or Enter (arrows move)'],
  ['Preview: start on a used sheet', 'Right-click a label spot → Start printing here'],
  ['Open · save · print', 'Ctrl+O · Ctrl+S · Ctrl+P'],
];
function showShortcuts() {
  openDialog({
    title: 'Keyboard shortcuts',
    width: 680,
    body: `<table class="keys">${SHORTCUTS.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('')}</table>`,
    buttons: [{ label: 'Close', value: 'ok', primary: true }],
  });
}
const openLink = (url) => window.open(url, '_blank', 'noopener');
const helpItems = () => [
    { icon: 'keyboard', label: 'Keyboard shortcuts', run: showShortcuts },
    { icon: 'print', label: 'Printing tips', run: () => doPrint(false, { always: true }) },
    { icon: 'test', label: 'Print test page', run: () => doPrint(true) },
    '-',
    { icon: 'feedback', label: 'Send feedback or report a bug', ext: true, run: () => openLink(`${REPO}/issues/new`) },
  ];
// Changes apply right away; Close just closes.
function showSettings() {
  const themes = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']];
  openDialog({
    title: 'Settings',
    body: `<div class="set-row"><span>Theme</span><div class="seg text" data-k="theme">${themes.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${state.theme === v}">${l}</button>`).join('')}</div></div>
      <label class="chk set-row"><input type="checkbox" data-k="hint"${state.printHintOff ? '' : ' checked'}>Show the printing checklist before printing</label>
      <div class="set-row set-pdf"><div><span>Download PDF</span><p class="muted small set-desc"></p></div><div class="seg text" data-k="pdf"><button type="button" data-v="app" aria-pressed="${!state.pdfBrowser}">In the app</button><button type="button" data-v="browser" aria-pressed="${!!state.pdfBrowser}">Browser</button></div></div>
      ${chromium() ? `<label class="chk set-row" title="The print dialog shows the PDF made in the app (smoother). Off: it lays out the pages itself."><input type="checkbox" data-k="pdfprint"${state.printPages ? '' : ' checked'}${state.pdfBrowser ? ' disabled' : ''}>Print through the PDF</label>` : ''}
      <label class="chk set-row" title="Same address, or same name at a different address"><input type="checkbox" data-k="dupes"${state.dupesOff ? '' : ' checked'}>Mark possible duplicates</label>
      <div class="set-row"><span>Pane sizes and zoom</span><button type="button" class="btn sm" data-k="layout">Reset</button></div>
      <div class="set-row"><span>All settings</span><button type="button" class="btn sm" data-k="all-settings">Reset…</button></div>`,
    buttons: [{ label: 'Close', value: 'ok', primary: true }],
    onReady(dlg) {
      // Same Reset dialog as File > Reset, with "All settings" picked.
      dlg.querySelector('[data-k="all-settings"]').addEventListener('click', () => { dlg.close(); showReset('settings'); });
      dlg.querySelector('[data-k="theme"]').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        state.theme = b.dataset.v;
        dlg.querySelectorAll('[data-k="theme"] button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        applyTheme();
        save();
      });
      const PDF_DESC = {
        app: 'One click. Prints at actual size and works in every browser. The labels are stored as pictures (with searchable text), so files are larger.',
        browser: 'Opens the print dialog: choose “Save as PDF” as the printer. Real text and small files; check that Scale is 100%.',
      };
      const pdfDesc = () => { dlg.querySelector('.set-desc').textContent = PDF_DESC[state.pdfBrowser ? 'browser' : 'app']; };
      pdfDesc();
      dlg.querySelector('[data-k="pdf"]').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        state.pdfBrowser = b.dataset.v === 'browser';
        const pp = dlg.querySelector('[data-k="pdfprint"]');
        if (pp) pp.disabled = state.pdfBrowser;
        dlg.querySelectorAll('[data-k="pdf"] button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        pdfDesc();
        save();
      });
      dlg.querySelector('[data-k="pdfprint"]')?.addEventListener('change', (e) => { state.printPages = !e.target.checked; save(); });
      dlg.querySelector('[data-k="hint"]').addEventListener('change', (e) => { state.printHintOff = !e.target.checked; save(); });
      dlg.querySelector('[data-k="dupes"]').addEventListener('change', (e) => { state.dupesOff = !e.target.checked; grid.markDupes(); preview.render(); save(); });
      dlg.querySelector('[data-k="layout"]').addEventListener('click', () => {
        state.split = null;
        state.collapsed = null;
        applySplit();
        grid.setZoom(1);
        preview.zoomTo(0.8);
        save();
        toast('Pane sizes and zoom reset');
      });
    },
  });
}
// About, laid out like a browser's About page: app, version, and an update check that runs as soon as it opens.
function showAbout() {
  const updated = DATE ? ` · Updated ${new Date(`${DATE}T12:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}` : '';
  const ext = '<svg class="ext" viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
  openDialog({
    title: 'About',
    body: `<div class="about-head"><img src="icons/icon-192.png" alt=""><div><div class="about-name">Label Print Studio</div>
        <div class="muted small">Version ${COMMIT ? `<a class="about-ver" href="${REPO}/commit/${COMMIT}" target="_blank" rel="noopener" title="View this version's changes on GitHub">${esc(VERSION)}</a>` : esc(VERSION)}${updated}</div></div></div>
      <div class="about-upd" data-s="checking"><span class="au-ico"><svg class="au-ok" viewBox="0 0 18 18"><circle cx="9" cy="9" r="9"/><path d="M5.2 9.3l2.6 2.6 5-5.2"/></svg><svg class="au-new" viewBox="0 0 18 18"><circle cx="9" cy="9" r="9"/><path d="M9 4.5v8M5.6 9.2L9 12.6l3.4-3.4"/></svg></span><span class="au-t">Checking for updates…</span><button type="button" class="btn sm primary au-reload" hidden>Reload</button></div>
      <p>Print mailing labels, and make email and phone lists, from your contacts.</p>
      <p class="muted">Free and open source. Runs in your browser: your contacts stay on this computer and are never uploaded.</p>
      <p><span class="muted">GitHub:</span> <a href="${REPO}" target="_blank" rel="noopener">${REPO.replace('https://', '')}${ext}</a></p>`,
    buttons: [{ label: 'Close', value: 'ok', primary: true }],
    async onReady(dlg) {
      const box = dlg.querySelector('.about-upd'), t = dlg.querySelector('.au-t'), reload = dlg.querySelector('.au-reload');
      const set = (st, text) => { box.dataset.s = st; t.textContent = text; reload.hidden = st !== 'new'; };
      reload.addEventListener('click', () => location.reload());
      if (VERSION === 'dev') { set('dev', 'Development copy (not versioned)'); return; }
      const check = async () => {
        set('checking', 'Checking for updates…');
        // Keep the spinner up at least 800 ms so a fast check still reads as "checked".
        const [v] = await Promise.all([serverVersion(), new Promise((r) => setTimeout(r, 800))]);
        if (!v) set('error', 'Could not check for updates. Are you offline?');
        else if (v === VERSION) set('ok', 'Label Print Studio is up to date');
        else set('new', `Version ${v} is ready`);
      };
      check();
    },
  });
}

// ---------- global keys ----------
document.addEventListener('keydown', (e) => {
  const ctrl = e.ctrlKey || e.metaKey;
  if (!ctrl || e.altKey) return;
  const k = e.key.toLowerCase();
  if (document.querySelector('dialog[open]')) return;
  if (k === 'p') { e.preventDefault(); doPrint(false); return; }
  if (k === 'o') { e.preventDefault(); openFile(); return; }
  if (k === 's') { e.preventDefault(); saveFile(e.shiftKey); return; }
  if (k === 'f' || k === 'h') { e.preventDefault(); openFind(k === 'h'); return; }
  if (e.target.matches('input, textarea, select')) return;
  if (k === 'z' && !e.shiftKey) { e.preventDefault(); doUndo(); }
  else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); doRedo(); }
});

// App name in the top bar reloads the page.
$('.brand').addEventListener('click', () => location.reload());

// ---------- splitter ----------
const main = $('#main');
// Auto (split null): the preview gets the width of one Letter sheet at the default 80% zoom, the grid the rest
// (at least half). Dragging the splitter sets a fixed share; double-click goes back to auto.
if (state.split === 0.58) state.split = null; // the old fixed default
const SHEET_PANE = 720;
const STRIP = 0; // collapsed pane width (px): none; a tag in the other pane's tab strip opens it
const applySplit = (columnsOnly = false) => {
  const c = state.collapsed;
  main.style.setProperty('--split', c === 'left' ? `${STRIP}px` : c === 'right' ? `calc(100% - ${STRIP + 1}px)`
    : state.split ? `${(state.split * 100).toFixed(2)}%` : `max(50%, 100% - ${SHEET_PANE}px)`);
  main.classList.toggle('tag-left', c === 'left'); // edge tag that opens the collapsed pane
  main.classList.toggle('tag-right', c === 'right');
  if (columnsOnly) return;
  main.classList.toggle('one-pane', !!c);
  for (const side of ['left', 'right']) {
    $(`.pane.${side}`).classList.toggle('collapsed', c === side);
  }
};
// Collapse / expand a pane (null = both open). The pane slides off (or in) at its full width, like a drawer:
// it keeps a fixed width and sticks to the moving edge while its column animates; nothing fades or reflows.
let slideTimer = 0;
function setCollapsed(side) {
  const prev = state.collapsed;
  if (side === prev) return;
  const animate = main.classList.contains('ready') && !matchMedia('(max-width: 860px)').matches;
  const panes = { left: $('.pane.left'), right: $('.pane.right') };
  if (!animate) { state.collapsed = side; applySplit(); save(); return; }
  clearTimeout(slideTimer);
  for (const el of Object.values(panes)) el.style.width = el.style.justifySelf = '';
  // Measure each pane's width before and after (no transition), then go back and animate.
  const before = { left: panes.left.offsetWidth, right: panes.right.offsetWidth };
  main.classList.add('dragging');
  state.collapsed = side; applySplit();
  const after = { left: panes.left.offsetWidth, right: panes.right.offsetWidth };
  state.collapsed = prev; applySplit();
  void main.offsetWidth;
  main.classList.remove('dragging');
  state.collapsed = side;
  for (const k of ['left', 'right']) {
    if ((prev === k) === (side === k)) continue; // this pane does not open or close
    const el = panes[k];
    el.classList.remove('collapsed');
    el.style.width = `${Math.max(before[k], after[k])}px`; // full width while it slides
    el.style.justifySelf = k === 'left' ? 'end' : 'start'; // stuck to the edge that moves
  }
  main.classList.toggle('one-pane', !!side);
  applySplit(true);
  save();
  slideTimer = setTimeout(() => {
    for (const el of Object.values(panes)) el.style.width = el.style.justifySelf = '';
    applySplit();
  }, 230);
}
main.addEventListener('click', (e) => {
  const b = e.target.closest('.pane-col, .pane-strip');
  if (b) setCollapsed(b.classList.contains('pane-col') ? b.dataset.pane : null);
});
$('#splitter').addEventListener('dblclick', () => { state.split = null; applySplit(); save(); });
const SNAP = 0.1; // the splitter snaps a pane closed within 10% of either window edge (same on both sides)
$('#splitter').addEventListener('pointerdown', (e) => {
  const sp = e.currentTarget;
  sp.setPointerCapture(e.pointerId);
  const rc = main.getBoundingClientRect();
  const before = state.split;
  let raw = null;
  main.classList.add('dragging');
  // Follows the mouse to the edges; on release it collapses a pane (edge zones) or settles inside 25-80%.
  const end = () => {
    sp.removeEventListener('pointermove', move); sp.removeEventListener('pointerup', up);
    if (sp.hasPointerCapture(e.pointerId)) sp.releasePointerCapture(e.pointerId);
    main.classList.remove('dragging');
  };
  const move = (ev) => {
    raw = (ev.clientX - rc.left) / rc.width;
    // Past the edge zone the pane snaps closed right away (no need to let go); it reopens at the old split.
    if (raw < SNAP || raw > 1 - SNAP) { end(); setCollapsed(raw < SNAP ? 'left' : 'right'); state.split = before; save(); return; }
    state.split = Math.min(0.99, Math.max(0.01, raw)); applySplit();
  };
  const up = () => {
    end();
    if (raw != null) { state.split = Math.min(0.8, Math.max(0.25, raw)); applySplit(); } // settle inside the limits
    save();
  };
  sp.addEventListener('pointermove', move);
  sp.addEventListener('pointerup', up);
});

// ---------- start ----------
enhanceNumbers();
applyTheme();
applySplit();
requestAnimationFrame(() => requestAnimationFrame(() => main.classList.add('ready'))); // animate pane changes, not the first layout
grid.setZoom(state.gridZoom || 1);
renderTabs();
fullRender();
syncGridZoom();
syncDocZoom();
grid.focus();
window.addEventListener('pagehide', saveNow);

// Service worker: makes a normal reload pick up new deploys (and works offline).
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------- updates ----------
// The server's version.json (never cached) is compared with the loaded VERSION when the window regains focus, every 30 minutes,
// and from About > Check for updates. A newer one shows a toast with Reload (the service worker is network-first,
// so a reload picks up the new files).
async function serverVersion() {
  try {
    return (await (await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' })).json()).version || null;
  } catch { return null; } // offline
}
let updateShown = false;
async function checkForUpdate(manual) {
  if (VERSION === 'dev') { if (manual) toast('Development copy: no version to check'); return; }
  const v = await serverVersion();
  if (v && v !== VERSION) {
    if (!updateShown || manual) toast(`A new version is ready (${v})`, { action: 'Reload', run: () => location.reload(), ms: 600000 });
    updateShown = true;
  } else if (manual) toast(v ? `You have the latest version (${VERSION})` : 'Could not check for updates (offline?)');
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  checkForUpdate(false);
  navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {}); // fetch a new worker early
});
// Offline is fine (everything is local); just say so once, and when the connection is back.
window.addEventListener('offline', () => toast('You’re offline. Everything still works; changes are saved on this computer.', { ms: 6000 }));
window.addEventListener('online', () => toast('Back online', { ms: 2500 }));
setInterval(() => checkForUpdate(false), 30 * 60 * 1000);

// First start of a new version: a toast with What's new (the commits since the version seen last, on GitHub).
// Not on a first visit (nothing to compare) and not in local dev.
(() => {
  if (!COMMIT) return;
  let seen = null;
  try { seen = JSON.parse(localStorage.getItem('lps-seen-version') || 'null'); } catch { /* ignore */ }
  try { localStorage.setItem('lps-seen-version', JSON.stringify({ v: VERSION, c: COMMIT })); } catch { /* ignore */ }
  if (!seen || seen.c === COMMIT) return;
  const url = seen.c ? `${REPO}/compare/${seen.c}...${COMMIT}` : `${REPO}/commits/main`;
  setTimeout(() => toast(`New version ${VERSION}`, { action: 'What’s new', run: () => openLink(url), ms: 10000 }), 800);
})();

// Installed app: files opened with it (File > Open with, or double-click once associated) arrive here.
if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async ({ files }) => {
    for (const h of files || []) {
      const f = await h.getFile();
      if (!(await openWorkspace(f, h))) importFiles([f]);
    }
  });
}
