// Spreadsheet-style address grid: selection, editing, clipboard, fill, resize, find.
import { COLS, esc, coerce, parseDelimited, toTSV, isEmptyRow } from './model.js';
import { showMenu, toast } from './ui.js';
import { blankRow } from './store.js';

// Grid columns are the text fields; the print checkbox lives in a plain gutter left of the row numbers.
const GC = COLS.filter((c) => c.type !== 'bool');
const ROW_H = 26, HEAD_H = 28, GUT_W = 28, RN_W = 46, RH_W = GUT_W + RN_W, SPARE = 40, MIN_ROWS = 60;
const NC = GC.length;
const LAST_C = NC - 1;
const GRID_FONT = '13px "Segoe UI", system-ui, -apple-system, Roboto, sans-serif';
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function createGrid(root, api) {
  root.innerHTML = `<div class="g-inner">
      <div class="g-head"></div>
      <div class="g-body"></div>
      <div class="g-ovl"></div>
      <input class="g-editor" spellcheck="false" autocomplete="off">
    </div>`;
  const wrap = root;
  const inner = root.querySelector('.g-inner');
  const head = root.querySelector('.g-head');
  const body = root.querySelector('.g-body');
  const ovl = root.querySelector('.g-ovl');
  const ed = root.querySelector('.g-editor');
  wrap.tabIndex = 0;

  let sel = { ranges: [{ ar: 0, ac: 0, fr: 0, fc: 0 }] };
  let editing = null; // {r, c, mode: 'enter'|'edit'}
  let tabStartCol = null;
  let shownRows = 0;
  let drag = null;
  let z = 1; // zoom

  function setZoom(v, ax, ay) {
    const nz = Math.round(Math.min(2, Math.max(0.5, v)) * 100) / 100;
    if (nz === z) return;
    // Keep the point under (ax, ay) (relative to the grid box) in place.
    const mx = ax ?? 0, my = ay ?? 0;
    const cx = (wrap.scrollLeft + mx) / z, cy = (wrap.scrollTop + my) / z;
    z = nz;
    inner.style.zoom = z;
    wrap.scrollLeft = cx * z - mx;
    wrap.scrollTop = cy * z - my;
    api.onZoom?.(z);
  }
  wrap.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const rc = wrap.getBoundingClientRect();
    const step = e.deltaY < 0 ? 0.1 : -0.1;
    setZoom(Math.round((z + step) * 10) / 10, e.clientX - rc.left, e.clientY - rc.top);
  }, { passive: false });

  const tab = () => api.tab();
  const rows = () => tab().rows;
  const nDisplay = () => Math.max(MIN_ROWS, rows().length + SPARE);
  const width = (c) => tab().colWidths[GC[c].key] || GC[c].w;
  const colX = (c) => { let x = RH_W; for (let i = 0; i < c; i++) x += width(i); return x; };
  const totalW = () => colX(NC);
  const clampR = (r) => Math.max(0, Math.min(nDisplay() - 1, r));
  const clampC = (c) => Math.max(0, Math.min(LAST_C, c));
  const last = () => sel.ranges[sel.ranges.length - 1];
  const norm = (g) => ({ r1: Math.min(g.ar, g.fr), r2: Math.max(g.ar, g.fr), c1: Math.min(g.ac, g.fc), c2: Math.max(g.ac, g.fc) });

  function value(r, c) {
    const row = rows()[r], col = GC[c];
    if (!row) return col.type === 'bool' ? true : '';
    return row[col.key];
  }
  function text(r, c) {
    const v = value(r, c);
    if (GC[c].type === 'bool') return v === false ? 'FALSE' : 'TRUE';
    return v == null ? '' : String(v);
  }
  function isBlank(r, c) {
    if (GC[c].type === 'bool') return !rows()[r] || isEmptyRow(rows()[r]);
    return text(r, c).trim() === '';
  }

  // ---------- rendering ----------
  function setWidthVars() {
    for (let c = 0; c < NC; c++) wrap.style.setProperty(`--w${c}`, `${width(c)}px`);
    inner.style.width = `${totalW()}px`;
  }
  function cellHTML(r, c, row) {
    const col = GC[c];
    if (col.type === 'bool') {
      if (!row || isEmptyRow(row)) return `<div class="g-c cbx" data-c="${c}"></div>`;
      return `<div class="g-c cbx" data-c="${c}"><span class="cb${row.print !== false ? ' on' : ''}"></span></div>`;
    }
    const v = row ? row[col.key] : '';
    if (col.type === 'int') {
      const ph = row && !isEmptyRow(row) && !v ? '<span class="ph">1</span>' : esc(v);
      return `<div class="g-c num" data-c="${c}">${ph}</div>`;
    }
    return `<div class="g-c" data-c="${c}">${esc(v)}</div>`;
  }
  function rowHTML(r) {
    const row = rows()[r];
    const off = row && row.print === false && !isEmptyRow(row);
    const gut = row && !isEmptyRow(row) ? `<span class="cb${row.print !== false ? ' on' : ''}" title="Print this row"></span>` : '';
    let h = `<div class="g-row${off ? ' off' : ''}" data-r="${r}"><div class="g-gut">${gut}</div><div class="g-rh">${r + 1}</div>`;
    for (let c = 0; c < NC; c++) h += cellHTML(r, c, row);
    return h + '</div>';
  }
  function render() {
    setWidthVars();
    head.innerHTML = `<div class="g-gut"><span class="cb all" title="Include all / none"></span></div><div class="g-corner" title="Select all"></div>` + GC.map((col, c) =>
      `<div class="g-colh${col.type ? ' center' : ''}" data-c="${c}" title="${esc(col.tip || col.title)}">${esc(col.title)}<span class="rz" data-c="${c}"></span></div>`).join('');
    const n = nDisplay();
    let h = '';
    for (let r = 0; r < n; r++) h += rowHTML(r);
    body.innerHTML = h;
    shownRows = n;
    inner.style.height = `${HEAD_H + n * ROW_H}px`;
    for (const g of sel.ranges) { g.ar = clampR(g.ar); g.fr = clampR(g.fr); }
    syncAllBox();
    drawSel();
  }
  // Header checkbox: checked if every contact is included, dash if some are.
  function syncAllBox() {
    const box = head.querySelector('.cb.all');
    if (!box) return;
    const rs = rows().filter((r) => !isEmptyRow(r));
    const on = rs.filter((r) => r.print !== false).length;
    box.classList.toggle('on', rs.length > 0 && on === rs.length);
    box.classList.toggle('mixed', on > 0 && on < rs.length);
    box.style.visibility = rs.length ? 'visible' : 'hidden';
  }
  function refresh(changed) {
    if (!changed || nDisplay() !== shownRows) { render(); return; }
    for (const r of changed) {
      const el = body.children[r];
      if (el) el.outerHTML = rowHTML(r);
    }
    syncAllBox();
    drawSel(false);
  }

  let prevHl = [];
  // Clicking outside the grid hides the selection (the active cell is remembered for the keyboard).
  function deselect() {
    if (wrap.classList.contains('nosel')) return;
    if (editing) endEdit(true, false);
    wrap.classList.add('nosel');
    for (const el of prevHl) el.classList.remove('hl', 'hlf');
    api.onSelect(new Set());
  }
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || wrap.contains(e.target)) return;
    if (e.target.closest('.menu, dialog, .pop, #findbar, .pane.left .toolbar, .lbl[data-r]')) return;
    deselect();
  });

  function drawSel(notify = true) {
    wrap.classList.remove('nosel');
    ovl.innerHTML = '';
    for (const el of prevHl) el.classList.remove('hl', 'hlf');
    prevHl = [];
    const full = new Set(); // headers of whole selected rows/columns get the stronger (blue) highlight
    sel.ranges.forEach((g, i) => {
      const { r1, r2, c1, c2 } = norm(g);
      const d = document.createElement('div');
      d.className = `g-rng${i === sel.ranges.length - 1 ? ' main' : ''}`;
      Object.assign(d.style, { left: `${colX(c1)}px`, top: `${HEAD_H + r1 * ROW_H}px`, width: `${colX(c2 + 1) - colX(c1)}px`, height: `${(r2 - r1 + 1) * ROW_H}px` });
      ovl.appendChild(d);
      const wholeCols = !!g.wc, wholeRows = !!g.wr;
      for (let c = c1; c <= c2; c++) { const el = head.children[c + 2]; prevHl.push(el); if (wholeCols) full.add(el); }
      const rEnd = Math.min(r2, r1 + 2000);
      for (let r = r1; r <= rEnd; r++) if (body.children[r]) { const el = body.children[r].children[1]; prevHl.push(el); if (wholeRows) full.add(el); }
    });
    const L = last();
    // Active-cell box only for a single-cell selection; ranges just show their shading and border.
    const nL = norm(L);
    const single = sel.ranges.length === 1 && nL.r1 === nL.r2 && nL.c1 === nL.c2;
    const a = document.createElement('div');
    a.className = `g-act${single ? '' : ' multi'}`;
    Object.assign(a.style, { left: `${colX(L.ac)}px`, top: `${HEAD_H + L.ar * ROW_H}px`, width: `${width(L.ac)}px`, height: `${ROW_H}px` });
    ovl.appendChild(a);
    const { r2, c2 } = norm(L);
    const f = document.createElement('div');
    f.className = 'g-fill';
    f.title = 'Drag to fill';
    Object.assign(f.style, { left: `${colX(c2 + 1) - 4}px`, top: `${HEAD_H + (r2 + 1) * ROW_H - 4}px` });
    ovl.appendChild(f);
    for (const el of prevHl) el?.classList.add(full.has(el) ? 'hlf' : 'hl');
    prevHl = prevHl.filter(Boolean);
    if (notify) api.onSelect(selectedRows());
  }

  function selectedRows() {
    const set = new Set(), n = rows().length;
    for (const g of sel.ranges) {
      const { r1, r2 } = norm(g);
      for (let r = r1; r <= Math.min(r2, n - 1); r++) set.add(r);
    }
    return set;
  }

  function scrollTo(r, c) {
    // Layout math is in unzoomed px; scroll positions are in zoomed px.
    const x = colX(c) * z, w = width(c) * z, y = (HEAD_H + r * ROW_H) * z, h = ROW_H * z;
    if (y - HEAD_H * z < wrap.scrollTop) wrap.scrollTop = y - HEAD_H * z;
    else if (y + h > wrap.scrollTop + wrap.clientHeight) wrap.scrollTop = y + h - wrap.clientHeight;
    if (x - RH_W * z < wrap.scrollLeft) wrap.scrollLeft = c === 0 ? 0 : x - RH_W * z;
    else if (x + w > wrap.scrollLeft + wrap.clientWidth) wrap.scrollLeft = x + w - wrap.clientWidth;
  }

  function setSingle(r, c) {
    sel = { ranges: [{ ar: r, ac: c, fr: r, fc: c }] };
  }

  // ---------- writing ----------
  // changes: [{r, c, v}] ; values are coerced per column.
  function setCells(changes, { paste = false, key } = {}) {
    const n0 = rows().length;
    const ok = [];
    let bad = 0;
    for (const ch of changes) {
      const col = GC[ch.c];
      const v = coerce(col, ch.v, paste);
      if (v === null) { bad++; continue; }
      if (ch.r >= n0 && (v === '' || v === true)) continue; // nothing to write on a blank spare row
      ok.push({ r: ch.r, key: col.key, v });
    }
    if (bad) toast('Copies must be a whole number');
    if (!ok.length) return;
    const touched = new Set(ok.map((x) => x.r));
    api.mutate((t) => {
      const maxR = Math.max(...touched);
      while (t.rows.length <= maxR) t.rows.push(blankRow());
      for (const x of ok) t.rows[x.r][x.key] = x.v;
    }, { key, rows: touched });
  }

  function forEachSelCell(fn, dataOnly = true) {
    const n = rows().length;
    for (const g of sel.ranges) {
      const { r1, r2, c1, c2 } = norm(g);
      for (let r = r1; r <= (dataOnly ? Math.min(r2, n - 1) : r2); r++) for (let c = c1; c <= c2; c++) fn(r, c);
    }
  }

  function clearSel() {
    const ch = [];
    forEachSelCell((r, c) => ch.push({ r, c, v: GC[c].type === 'bool' ? true : '' }));
    setCells(ch);
  }

  // Toggle one row's print checkbox (bulk changes go through the context menu).
  function togglePrint(r) {
    setPrint([r], rows()[r]?.print === false);
  }
  function setPrint(rs, on) {
    rs = rs.filter((r) => rows()[r] && !isEmptyRow(rows()[r]));
    if (!rs.length) return;
    api.mutate((t) => { for (const r of rs) t.rows[r].print = on; }, { rows: rs });
  }

  // ---------- editing ----------
  function startEdit(mode, initial) {
    const L = last();
    const r = L.ar, c = L.ac;
    scrollTo(r, c);
    editing = { r, c, mode };
    ed.value = initial != null ? initial : text(r, c);
    Object.assign(ed.style, { display: 'block', left: `${colX(c)}px`, top: `${HEAD_H + r * ROW_H}px`, minWidth: `${width(c)}px`, height: `${ROW_H}px` });
    sizeEditor();
    ed.focus({ preventScroll: true });
    const n = ed.value.length;
    ed.setSelectionRange(n, n);
  }
  function sizeEditor() {
    const w = measure(ed.value) + 18;
    ed.style.width = `${Math.min(Math.max(w, width(editing?.c ?? 0)), 520)}px`;
  }
  function endEdit(commit, refocus = true) {
    if (!editing) return;
    const { r, c } = editing;
    editing = null;
    ed.style.display = 'none';
    if (commit && ed.value !== text(r, c)) setCells([{ r, c, v: ed.value }]);
    if (refocus) wrap.focus({ preventScroll: true });
  }
  ed.addEventListener('input', sizeEditor);
  ed.addEventListener('blur', () => { if (editing) endEdit(true, false); });
  ed.addEventListener('keydown', (e) => {
    if (!editing) return;
    e.stopPropagation();
    const k = e.key;
    if (k === 'Enter') { e.preventDefault(); endEdit(true); enterMove(e.shiftKey ? -1 : 1); }
    else if (k === 'Tab') { e.preventDefault(); endEdit(true); tabMove(e.shiftKey ? -1 : 1); }
    else if (k === 'Escape') { e.preventDefault(); endEdit(false); }
    else if (editing.mode === 'enter' && k.startsWith('Arrow')) {
      e.preventDefault(); endEdit(true);
      const [dr, dc] = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
      move(dr, dc, false, false);
    } else if (k === 'F2') { e.preventDefault(); editing.mode = editing.mode === 'enter' ? 'edit' : 'enter'; }
  });

  // ---------- navigation ----------
  const inB = (r, c) => r >= 0 && c >= 0 && c <= LAST_C && r <= Math.min(nDisplay() - 1, rows().length);
  function jumpFrom(r, c, dr, dc) {
    let nr = r + dr, nc = c + dc;
    if (!inB(nr, nc)) return [r, c];
    if (!isBlank(r, c) && !isBlank(nr, nc)) {
      while (inB(nr + dr, nc + dc) && !isBlank(nr + dr, nc + dc)) { nr += dr; nc += dc; }
      return [nr, nc];
    }
    while (isBlank(nr, nc)) {
      if (!inB(nr + dr, nc + dc)) return [nr, nc];
      nr += dr; nc += dc;
    }
    return [nr, nc];
  }
  function move(dr, dc, extend, jump) {
    tabStartCol = null;
    goTo(dr, dc, extend, jump);
  }
  function goTo(dr, dc, extend, jump) {
    const L = last();
    let r = extend ? L.fr : L.ar, c = extend ? L.fc : L.ac;
    if (jump) [r, c] = jumpFrom(r, c, dr, dc); else { r += dr; c += dc; }
    r = clampR(r); c = clampC(c);
    if (extend) { L.fr = r; L.fc = c; } else setSingle(r, c);
    scrollTo(r, c);
    drawSel();
  }
  function moveTo(r, c, extend) {
    tabStartCol = null;
    const L = last();
    r = clampR(r); c = clampC(c);
    if (extend) { L.fr = r; L.fc = c; } else setSingle(r, c);
    scrollTo(r, c);
    drawSel();
  }
  function tabMove(d) {
    const L = last();
    if (tabStartCol == null) tabStartCol = L.ac;
    let r = L.ar, c = L.ac + d;
    if (c > LAST_C) { c = 0; r++; } else if (c < 0) { c = LAST_C; r = Math.max(0, r - 1); }
    setSingle(clampR(r), c);
    scrollTo(last().ar, c);
    drawSel();
  }
  function enterMove(d) {
    const L = last();
    const c = tabStartCol != null ? tabStartCol : L.ac;
    tabStartCol = null;
    setSingle(clampR(L.ar + d), c);
    scrollTo(last().ar, c);
    drawSel();
  }
  const pageRows = () => Math.max(1, Math.floor((wrap.clientHeight / z - HEAD_H) / ROW_H) - 1);

  function selectAll() {
    sel = { ranges: [{ ar: 0, ac: 0, fr: Math.max(0, rows().length - 1), fc: LAST_C, wr: true, wc: true }] };
    drawSel();
  }
  function selectRowsOfSel() {
    const { r1, r2 } = norm(last());
    sel = { ranges: [{ ar: r1, ac: 0, fr: r2, fc: LAST_C, wr: true }] };
    drawSel();
  }
  function selectColsOfSel() {
    const { c1, c2 } = norm(last());
    sel = { ranges: [{ ar: 0, ac: c1, fr: Math.max(0, rows().length - 1), fc: c2, wc: true }] };
    drawSel();
  }

  wrap.addEventListener('keydown', (e) => {
    if (editing || e.target !== wrap) return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey, sh = e.shiftKey;
    const arrows = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    let handled = true;
    if (arrows[k]) move(...arrows[k], sh, ctrl);
    else if (k === 'Tab') tabMove(sh ? -1 : 1);
    else if (k === 'Enter') enterMove(sh ? -1 : 1);
    else if (k === 'Home') moveTo(ctrl ? 0 : last()[sh ? 'fr' : 'ar'], 0, sh);
    else if (k === 'End') moveTo(ctrl ? Math.max(0, rows().length - 1) : last()[sh ? 'fr' : 'ar'], LAST_C, sh);
    else if (k === 'PageDown') move(pageRows(), 0, sh, false);
    else if (k === 'PageUp') move(-pageRows(), 0, sh, false);
    else if (k === 'F2') startEdit('edit');
    else if (k === 'Delete') clearSel();
    else if (k === 'Backspace') startEdit('enter', '');
    else if (ctrl && !sh && k.toLowerCase() === 'a') selectAll();
    else if (ctrl && k.toLowerCase() === 'd') fillDir('down');
    else if (ctrl && k.toLowerCase() === 'r') fillDir('right');
    else if (ctrl && (k === '+' || (k === '=' && sh))) insertRows(true);
    else if (ctrl && (k === '-' || k === '_')) deleteRows();
    else if (ctrl && k === ' ') selectColsOfSel();
    else if (sh && k === ' ') selectRowsOfSel();
    else if (k.length === 1 && !ctrl && !e.altKey) startEdit('enter', k);
    else handled = false;
    if (handled) e.preventDefault();
  });

  // ---------- clipboard ----------
  const active = () => document.activeElement === wrap && !editing;
  function selectionMatrix() {
    const { r1, r2, c1, c2 } = norm(last());
    const end = Math.max(r1, Math.min(r2, rows().length - 1));
    const m = [];
    for (let r = r1; r <= end; r++) { const row = []; for (let c = c1; c <= c2; c++) row.push(text(r, c)); m.push(row); }
    return m;
  }
  function copy(e) {
    if (sel.ranges.length > 1) toast('Copying the last selected range');
    e.clipboardData.setData('text/plain', toTSV(selectionMatrix()) + '\r\n');
  }
  document.addEventListener('copy', (e) => { if (!active()) return; e.preventDefault(); copy(e); });
  document.addEventListener('cut', (e) => { if (!active()) return; e.preventDefault(); copy(e); clearSel(); });
  document.addEventListener('paste', (e) => {
    if (!active()) return;
    e.preventDefault();
    pasteText(e.clipboardData.getData('text/plain'));
  });
  function pasteText(txt) {
    if (!txt) return;
    const m = parseDelimited(txt.replace(/\r?\n$/, ''), '\t');
    if (!m.length) return;
    const { r1, r2, c1, c2 } = norm(last());
    if (api.onPaste?.(m, r1)) return; // app took over (e.g. pasted rows with a header row)
    const ch = [];
    if (m.length === 1 && m[0].length === 1 && (r2 > r1 || c2 > c1)) {
      forEachSelCell((r, c) => ch.push({ r, c, v: m[0][0] }), false);
      setCells(ch, { paste: true });
      return;
    }
    let maxC = c1;
    m.forEach((row, i) => row.forEach((v, j) => {
      if (c1 + j > LAST_C) return;
      ch.push({ r: r1 + i, c: c1 + j, v });
      maxC = Math.max(maxC, c1 + j);
    }));
    setCells(ch, { paste: true });
    sel = { ranges: [{ ar: r1, ac: c1, fr: clampR(r1 + m.length - 1), fc: maxC }] };
    drawSel();
    api.afterPaste?.(m, r1);
  }

  // ---------- fill ----------
  function fillDir(dir) {
    const { r1, r2, c1, c2 } = norm(last());
    const ch = [];
    if (dir === 'down') {
      const src = r1 === r2 ? r1 - 1 : r1;
      if (src < 0) return;
      for (let r = src + 1; r <= Math.max(r2, src + 1); r++) for (let c = c1; c <= c2; c++) ch.push({ r, c, v: value(src, c) });
    } else {
      const src = c1 === c2 ? c1 - 1 : c1;
      if (src < 0) return;
      for (let r = r1; r <= r2; r++) for (let c = src + 1; c <= Math.max(c2, src + 1); c++) {
        if (GC[c].type !== GC[src].type) continue;
        ch.push({ r, c, v: value(r, src) });
      }
    }
    setCells(ch);
  }
  function applyFill(src, to) {
    const ch = [];
    const h = src.r2 - src.r1 + 1, w = src.c2 - src.c1 + 1;
    if (to.r2 > src.r2) {
      for (let r = src.r2 + 1; r <= to.r2; r++) for (let c = src.c1; c <= src.c2; c++) ch.push({ r, c, v: value(src.r1 + ((r - src.r1) % h), c) });
    } else if (to.c2 > src.c2) {
      for (let r = src.r1; r <= src.r2; r++) for (let c = src.c2 + 1; c <= to.c2; c++) {
        const sc = src.c1 + ((c - src.c1) % w);
        if (GC[c].type === GC[sc].type) ch.push({ r, c, v: value(r, sc) });
      }
    }
    setCells(ch);
    sel = { ranges: [{ ar: src.r1, ac: src.c1, fr: to.r2, fc: to.c2 }] };
    drawSel();
  }

  // ---------- rows ----------
  function insertRows(above) {
    const { r1, r2 } = norm(last());
    const count = r2 - r1 + 1;
    const at = above ? r1 : r2 + 1;
    if (at >= rows().length) return;
    api.mutate((t) => { t.rows.splice(at, 0, ...Array.from({ length: count }, blankRow)); });
    sel = { ranges: [{ ar: at, ac: 0, fr: at + count - 1, fc: LAST_C }] };
    drawSel();
  }
  function deleteRows() {
    const rs = [...selectedRows()].sort((a, b) => b - a);
    if (!rs.length) return;
    api.mutate((t) => { for (const r of rs) t.rows.splice(r, 1); });
    setSingle(clampR(Math.min(...rs)), last().ac);
    drawSel();
  }
  function sortBy(c, dir) {
    const key = GC[c].key;
    api.mutate((t) => {
      const full = t.rows.filter((r) => !isEmptyRow(r));
      const empty = t.rows.filter((r) => isEmptyRow(r));
      const v = (r) => (GC[c].type === 'bool' ? (r.print === false ? '0' : '1') : String(r[key] ?? ''));
      full.sort((a, b) => {
        const x = v(a), y = v(b);
        if (!x !== !y) return x ? -1 : 1; // blanks last either way
        return dir * collator.compare(x, y);
      });
      t.rows = full.concat(empty);
    });
  }

  // ---------- column widths ----------
  let mctx;
  function measure(s) {
    mctx ||= document.createElement('canvas').getContext('2d');
    mctx.font = GRID_FONT;
    return mctx.measureText(s).width;
  }
  function autofit(c, persist = true) {
    if (GC[c].type === 'bool') return;
    let w = measure(GC[c].title) + 22;
    for (let r = 0; r < rows().length; r++) w = Math.max(w, measure(text(r, c)) + 18);
    tab().colWidths[GC[c].key] = Math.round(Math.min(Math.max(w, 56), 480));
    if (persist) { setWidthVars(); drawSel(false); api.saved(); }
  }
  function fitAll() {
    for (let c = 0; c < NC; c++) autofit(c, false);
    setWidthVars(); drawSel(false); api.saved();
  }

  // ---------- mouse ----------
  function cellAt(x, y, clampHead = true) {
    const rc = inner.getBoundingClientRect();
    const px = (x - rc.left) / z, py = (y - rc.top) / z;
    let r = Math.floor((py - HEAD_H) / ROW_H);
    if (clampHead) r = clampR(r);
    let c = 0;
    while (c < LAST_C && px >= colX(c + 1)) c++;
    return { r, c };
  }
  function autoScroll(e) {
    const rc = wrap.getBoundingClientRect();
    if (e.clientY > rc.bottom - 8) wrap.scrollTop += 24;
    else if (e.clientY < rc.top + HEAD_H * z) wrap.scrollTop -= 24;
    if (e.clientX > rc.right - 8) wrap.scrollLeft += 24;
    else if (e.clientX < rc.left + RH_W * z) wrap.scrollLeft -= 24;
  }
  function startRange(r, c, e, mode) {
    if (e.shiftKey) { const L = last(); L.fr = r; L.fc = c; if (mode === 'cell') { L.wr = false; L.wc = false; } }
    else if (e.ctrlKey || e.metaKey) sel.ranges.push({ ar: r, ac: c, fr: r, fc: c });
    else setSingle(r, c);
    const L = last();
    if (mode === 'row') { if (!e.shiftKey) L.ac = 0; L.fc = LAST_C; L.wr = true; }
    if (mode === 'col') { if (!e.shiftKey) L.ar = 0; L.fr = Math.max(0, rows().length - 1); L.wc = true; }
    drawSel();
  }

  inner.addEventListener('mousedown', (e) => {
    if (e.target === ed) return;
    if (editing) endEdit(true);
    if (e.button !== 0) {
      if (e.button === 2) {
        const { r, c } = cellAt(e.clientX, e.clientY);
        const inSel = sel.ranges.some((g) => { const n = norm(g); return r >= n.r1 && r <= n.r2 && c >= n.c1 && c <= n.c2; });
        const t = e.target.closest('.g-colh,.g-rh');
        if (!inSel && !t) { setSingle(r, c); drawSel(); }
      }
      return;
    }
    e.preventDefault();
    wrap.focus({ preventScroll: true });
    tabStartCol = null;
    const t = e.target;
    if (!t.closest('.g-head') && (e.clientX - inner.getBoundingClientRect().left) / z > colX(NC)) { deselect(); return; }
    if (t.closest('.g-gut')) {
      if (t.classList.contains('all')) {
        const rs = rows().map((r, i) => i).filter((i) => !isEmptyRow(rows()[i]));
        setPrint(rs, !rs.every((i) => rows()[i].print !== false));
      } else if (t.classList.contains('cb')) togglePrint(+t.closest('.g-row').dataset.r);
      return;
    }
    if (t.classList.contains('rz')) {
      const c = +t.dataset.c;
      drag = { kind: 'resize', c, x0: e.clientX, w0: width(c) };
      return;
    }
    if (t.classList.contains('g-fill')) { drag = { kind: 'fill', src: norm(last()), to: norm(last()) }; return; }
    if (t.classList.contains('g-corner')) { selectAll(); return; }
    const colh = t.closest('.g-colh');
    if (colh) { const c = +colh.dataset.c; startRange(0, c, e, 'col'); drag = { kind: 'col' }; return; }
    const rh = t.closest('.g-rh');
    if (rh) { const r = +rh.parentElement.dataset.r; startRange(r, 0, e, 'row'); drag = { kind: 'row' }; return; }
    const { r, c } = cellAt(e.clientX, e.clientY);
    startRange(r, c, e, 'cell');
    drag = { kind: 'cell' };
  });
  document.addEventListener('mousemove', (e) => {
    if (!drag) return;
    if (drag.kind === 'resize') {
      const w = Math.max(30, Math.min(600, drag.w0 + (e.clientX - drag.x0) / z));
      tab().colWidths[GC[drag.c].key] = w;
      setWidthVars();
      drawSel(false);
      return;
    }
    autoScroll(e);
    const { r, c } = cellAt(e.clientX, e.clientY);
    const L = last();
    if (drag.kind === 'cell') { L.fr = r; L.fc = c; }
    else if (drag.kind === 'row') { L.fr = r; }
    else if (drag.kind === 'col') { L.fc = c; }
    else if (drag.kind === 'fill') {
      const s = drag.src;
      const dr = r - s.r2, dc = c - s.c2;
      drag.to = dr >= dc && dr > 0 ? { ...s, r2: r } : dc > 0 ? { ...s, c2: c } : { ...s };
      drawFillPreview(drag.to);
      return;
    }
    drawSel();
  });
  document.addEventListener('mouseup', () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.kind === 'resize') api.saved();
    if (d.kind === 'fill') { ovl.querySelector('.g-fillprev')?.remove(); if (d.to.r2 !== d.src.r2 || d.to.c2 !== d.src.c2) applyFill(d.src, d.to); }
  });
  function drawFillPreview(g) {
    let p = ovl.querySelector('.g-fillprev');
    if (!p) { p = document.createElement('div'); p.className = 'g-fillprev'; ovl.appendChild(p); }
    Object.assign(p.style, { left: `${colX(g.c1)}px`, top: `${HEAD_H + g.r1 * ROW_H}px`, width: `${colX(g.c2 + 1) - colX(g.c1)}px`, height: `${(g.r2 - g.r1 + 1) * ROW_H}px` });
  }
  inner.addEventListener('dblclick', (e) => {
    if (e.target.classList.contains('rz')) { autofit(+e.target.dataset.c); return; }
    if (e.target.closest('.g-head,.g-rh') || e.target === ed) return;
    if (e.target.classList.contains('cb')) return;
    startEdit('edit');
  });

  // ---------- context menu ----------
  inner.addEventListener('contextmenu', (e) => {
    if (e.target === ed) return;
    e.preventDefault();
    wrap.focus({ preventScroll: true });
    const colh = e.target.closest('.g-colh');
    const { c } = colh ? { c: +colh.dataset.c } : cellAt(e.clientX, e.clientY);
    const rowsSel = selectedRows().size;
    const rowWord = rowsSel > 1 ? `${rowsSel} rows` : 'row';
    const items = [];
    if (!colh) {
      items.push(
        { label: 'Cut', kbd: 'Ctrl+X', run: () => document.execCommand('cut') },
        { label: 'Copy', kbd: 'Ctrl+C', run: () => document.execCommand('copy') },
        { label: 'Paste', kbd: 'Ctrl+V', run: () => navigator.clipboard.readText().then(pasteText, () => toast('Press Ctrl+V to paste')) },
        '-',
        { label: 'Insert row above', kbd: 'Ctrl+Shift++', run: () => insertRows(true) },
        { label: 'Insert row below', run: () => insertRows(false) },
        { label: `Delete ${rowWord}`, kbd: 'Ctrl+−', run: deleteRows, disabled: !rowsSel },
        { label: 'Clear contents', kbd: 'Del', run: clearSel },
        '-',
        { label: rowsSel > 1 ? 'Print these rows' : 'Print this row', run: () => setPrint([...selectedRows()], true), disabled: !rowsSel },
        { label: rowsSel > 1 ? 'Don’t print these rows' : 'Don’t print this row', run: () => setPrint([...selectedRows()], false), disabled: !rowsSel },
        '-',
      );
    }
    items.push(
      { label: `Sort A → Z by ${GC[c].title}`, run: () => sortBy(c, 1) },
      { label: `Sort Z → A by ${GC[c].title}`, run: () => sortBy(c, -1) },
      '-',
      { label: 'Fit column width', run: () => autofit(c), disabled: GC[c].type === 'bool' },
      { label: 'Fit all columns', run: fitAll },
    );
    showMenu(e.clientX, e.clientY, items);
  });

  // ---------- find / replace ----------
  function matches(q, mc) {
    const out = [];
    if (!q) return out;
    const needle = mc ? q : q.toLowerCase();
    rows().forEach((row, r) => GC.forEach((col, c) => {
      if (col.type) return;
      const s = String(row[col.key] ?? '');
      if ((mc ? s : s.toLowerCase()).includes(needle)) out.push([r, c]);
    }));
    return out;
  }
  function findNext(q, mc, dir = 1, includeCurrent = false) {
    const m = matches(q, mc);
    if (!m.length) return { n: 0, i: 0 };
    const L = last();
    const cur = L.ar * NC + L.ac;
    let i;
    if (dir > 0) { i = m.findIndex(([r, c]) => (includeCurrent ? r * NC + c >= cur : r * NC + c > cur)); if (i < 0) i = 0; }
    else { i = -1; for (let k = m.length - 1; k >= 0; k--) if (m[k][0] * NC + m[k][1] < cur) { i = k; break; } if (i < 0) i = m.length - 1; }
    const [r, c] = m[i];
    setSingle(r, c); scrollTo(r, c); drawSel();
    return { n: m.length, i: i + 1 };
  }
  const reFor = (q, mc, g) => new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), (mc ? '' : 'i') + (g ? 'g' : ''));
  function replaceOne(q, rep, mc) {
    if (!q) return { n: 0, i: 0 };
    const L = last();
    const col = GC[L.ac];
    const s = String(value(L.ar, L.ac) ?? '');
    if (!col.type && rows()[L.ar] && reFor(q, mc).test(s)) {
      setCells([{ r: L.ar, c: L.ac, v: s.replace(reFor(q, mc), () => rep) }]);
    }
    return findNext(q, mc, 1);
  }
  function replaceAll(q, rep, mc) {
    const m = matches(q, mc);
    if (!m.length) return 0;
    setCells(m.map(([r, c]) => ({ r, c, v: String(value(r, c)).replace(reFor(q, mc, true), () => rep) })));
    return m.length;
  }

  return {
    setZoom, zoom: () => z,
    render, refresh, selectedRows, fitAll, findNext, replaceOne, replaceAll,
    insertRows, deleteRows, sortBy: (dir) => sortBy(last().ac, dir),
    commitEdit: () => endEdit(true, false),
    focus: () => wrap.focus({ preventScroll: true }),
    reset() { endEdit(false, false); setSingle(0, 0); wrap.scrollTop = 0; wrap.scrollLeft = 0; },
    selectRows(list) {
      if (editing) endEdit(true, false);
      const rs = [...list].sort((a, b) => a - b);
      if (!rs.length) return;
      sel = { ranges: rs.map((r) => ({ ar: r, ac: 0, fr: r, fc: LAST_C, wr: true })) };
      scrollTo(rs[0], 0);
      drawSel();
    },
    info() { const L = norm(last()); return { cells: (L.r2 - L.r1 + 1) * (L.c2 - L.c1 + 1) }; },
  };
}
