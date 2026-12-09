// Spreadsheet-style grid with free-form columns: selection, editing, clipboard, fill, resize, find,
// editable headers, and spare rows/columns that become real ones when you type in them.
import { esc, parseDelimited, toTSV, isEmptyRow, normalizeZip, sortCompare } from './model.js';
import { roleOf } from './fields.js';
import { showMenu, toast, FILL_COLORS } from './ui.js';
import { blankRow, newCol } from './store.js';
import { norm, bounds, box, stats, isAll, fullRow, fullCol, contains, overlaps, subtract } from './selection.js';

// The include checkbox lives in a plain gutter left of the row numbers.
const ROW_H = 26, HEAD_H = 28, GUT_W = 28, RN_W = 34, RH_W = GUT_W + RN_W;
const SPARE = 40, MIN_ROWS = 60, SPARE_COLS = 3, COL_W = 130, SPARE_W = 100;
const GRID_FONT = '13px "Segoe UI", system-ui, -apple-system, Roboto, sans-serif';
export const colLetter = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

export function createGrid(root, api) {
  root.innerHTML = `<div class="g-inner">
      <div class="g-head"></div>
      <div class="g-body"></div>
      <div class="g-ovl"></div>
      <textarea class="g-editor" rows="1" wrap="off" spellcheck="false" autocomplete="off"></textarea>
    </div>`;
  const wrap = root;
  const inner = root.querySelector('.g-inner');
  const head = root.querySelector('.g-head');
  const body = root.querySelector('.g-body');
  const ovl = root.querySelector('.g-ovl');
  const ed = root.querySelector('.g-editor');
  const widthStyle = document.createElement('style');
  document.head.appendChild(widthStyle);
  wrap.tabIndex = 0;

  let sel = { ranges: [{ ar: 0, ac: 0, fr: 0, fc: 0 }] };
  let editing = null; // {r, c, mode: 'enter'|'edit'}
  let tabStartCol = null;
  let shownRows = 0, shownCols = 0;
  let drag = null;
  let z = 1; // zoom
  let hq = null; // search highlight: RegExp for matching text, or null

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
    drawMap();
    if (neededSpare() > spareCols) render();
  }
  wrap.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const rc = wrap.getBoundingClientRect();
    const step = e.deltaY < 0 ? 0.1 : -0.1;
    setZoom(Math.round((z + step) * 10) / 10, e.clientX - rc.left, e.clientY - rc.top);
  }, { passive: false });

  const tab = () => api.tab();
  const all = () => tab().rows;
  // Filter (Show menu): the grid works in view rows; vmap maps them to data rows. The rows shown are kept as
  // objects, so a row you fix stays in view until the filter is picked again (Excel's Reapply).
  let filt = null, keep = null, vmap = null, vrows = null, inv = null;
  const rows = () => vrows || all();
  const D = (r) => (vmap ? vmap[r] : r); // view row -> data row
  const V = (d) => (vmap ? inv.get(d) : d); // data row -> view row (undefined when hidden)
  function syncView(rerun) {
    if (!filt) { keep = vmap = vrows = inv = null; return; }
    const a = all();
    if (rerun || !keep) keep = new Set(a.filter((row, i) => !isEmptyRow(row) && filt(row, i)));
    vmap = []; vrows = [];
    a.forEach((row, i) => { if (keep.has(row)) { vmap.push(i); vrows.push(row); } });
    // Rows replaced as objects (undo/redo, open): pick them again by the filter.
    if (!rerun && vrows.length < keep.size && a.some((row, i) => !isEmptyRow(row) && !keep.has(row) && filt(row, i))) { syncView(true); return; }
    inv = new Map(vmap.map((d, v) => [d, v]));
  }
  const cols = () => tab().cols;
  const NC = () => cols().length;
  let spareCols = SPARE_COLS;
  const DC = () => NC() + spareCols; // displayed columns, including spare ones
  const lastC = () => DC() - 1;
  // Filtered: blank filler rows below the matches, not selectable (no spare rows to type in).
  const nDisplay = () => Math.max(MIN_ROWS, rows().length + SPARE);
  const lastR = () => (vmap ? Math.max(0, vmap.length - 1) : nDisplay() - 1);
  const width = (c) => (c < NC() ? tab().colWidths[cols()[c].id] || COL_W : SPARE_W);
  const colX = (c) => { let x = RH_W; for (let i = 0; i < c; i++) x += width(i); return x; };
  const totalW = () => colX(DC());
  const clampR = (r) => Math.max(0, Math.min(lastR(), r));
  const clampC = (c) => Math.max(0, Math.min(lastC(), c));
  const last = () => sel.ranges[sel.ranges.length - 1];

  function text(r, c) {
    const row = rows()[r], col = cols()[c];
    if (!row || !col) return '';
    const v = row.cells[col.id];
    return v == null ? '' : String(v);
  }
  const isBlank = (r, c) => text(r, c).trim() === '';

  // ---------- rendering ----------
  function setWidthVars() {
    let css = '';
    for (let c = 0; c < DC(); c++) css += `#grid .g-c[data-c="${c}"],#grid .g-colh[data-c="${c}"]{width:${width(c)}px}`;
    widthStyle.textContent = css;
    inner.style.width = `${totalW()}px`;
  }
  function rowHTML(r) {
    const row = rows()[r];
    const off = row && row.print === false && !isEmptyRow(row);
    const gut = row && !isEmptyRow(row) ? `<span class="cb${row.print !== false ? ' on' : ''}" title="Include this contact"></span>` : '';
    const num = vmap ? (r < vmap.length ? vmap[r] + 1 : '') : r + 1;
    let h = `<div class="g-row${off ? ' off' : ''}${vmap && r >= vmap.length ? ' fill' : ''}" data-r="${r}"><div class="g-gut">${gut}</div><div class="g-rh">${num}</div>`;
    const cs = cols();
    for (let c = 0; c < DC(); c++) {
      const v = row && cs[c] ? row.cells[cs[c].id] : '';
      const fill = row?.fill && cs[c] ? row.fill[cs[c].id] : '';
      h += `<div class="g-c${fill ? ' filled' : ''}" data-c="${c}"${fill ? ` style="background:${esc(fill)}"` : ''}>${v ? (hq ? hiText(v) : esc(v)) : ''}</div>`;
    }
    return h + '</div>';
  }
  // Cell text with search matches wrapped in <mark>.
  function hiText(v) {
    let out = '', last = 0;
    hq.lastIndex = 0;
    for (const m of v.matchAll(hq)) {
      out += esc(v.slice(last, m.index)) + `<mark class="hit">${esc(m[0])}</mark>`;
      last = m.index + m[0].length;
    }
    return out + esc(v.slice(last));
  }
  function headHTML() {
    const cs = cols();
    let h = '<div class="g-gut"><span class="cb all" title="Include all / none"></span></div><div class="g-corner" title="Select all"></div>';
    for (let c = 0; c < DC(); c++) {
      const col = cs[c];
      const sorted = col && tab().sort?.id === col.id ? tab().sort.dir : 0;
      // Sorted: arrow plus bars growing (A→Z) or shrinking (Z→A); unsorted: up/down arrows.
      const icon = sorted > 0 ? '<path d="M3 8l4-4 4 4M7 4v16M11 12h4M11 16h7M11 20h10"/>'
        : sorted < 0 ? '<path d="M3 16l4 4 4-4M7 20V4M11 4h10M11 8h7M11 12h4"/>'
        : '<path d="M21 16l-4 4-4-4M17 20V4M3 8l4-4 4 4M7 4v16"/>';
      h += col
        ? `<div class="g-colh${sorted ? ' sorted' : ''}" data-c="${c}" title="${esc(col.name)} (double-click to rename)"><span class="g-hn">${esc(col.name) || `<span class="ph">Column ${colLetter(c)}</span>`}</span>` +
          `<button type="button" class="g-sort" data-c="${c}" tabindex="-1" aria-label="Sort by ${esc(col.name)}" title="${sorted > 0 ? 'Sorted A → Z (click for Z → A)' : sorted < 0 ? 'Sorted Z → A (click for A → Z)' : 'Sort A → Z'}"><svg viewBox="0 0 24 24">${icon}</svg></button>` +
          `<span class="rz" data-c="${c}"></span></div>`
        : `<div class="g-colh spare" data-c="${c}" title="Type in this column to add it"></div>`;
    }
    return h;
  }
  // Enough spare columns to fill the visible width (wide window, collapsed outputs pane, zoomed out).
  const neededSpare = () => Math.max(SPARE_COLS, Math.ceil((wrap.clientWidth / z - colX(NC())) / SPARE_W) + 1);
  new ResizeObserver(() => { if (neededSpare() > spareCols) render(); }).observe(wrap);
  function render() {
    syncView();
    wrap.classList.toggle('filtered', !!vmap);
    spareCols = neededSpare();
    setWidthVars();
    head.innerHTML = headHTML();
    const n = nDisplay();
    let h = '';
    for (let r = 0; r < n; r++) h += rowHTML(r);
    body.innerHTML = h;
    shownRows = n;
    shownCols = DC();
    inner.style.height = `${HEAD_H + n * ROW_H}px`;
    for (const g of sel.ranges) { g.ar = clampR(g.ar); g.fr = clampR(g.fr); g.ac = clampC(g.ac); g.fc = clampC(g.fc); }
    syncAllBox();
    markDupes();
    drawSel();
  }
  // Possible duplicates: a corner triangle on the row number, tooltip on the whole cell (api.dupes, live).
  // ---------- scrollbar map: thin marks on the vertical scrollbar where the selection is ----------
  const map = document.createElement('canvas');
  map.className = 'g-map';
  wrap.parentElement.appendChild(map);
  let mapRaf = 0;
  function drawMap() {
    cancelAnimationFrame(mapRaf);
    mapRaf = requestAnimationFrame(() => {
      const sbw = wrap.offsetWidth - wrap.clientWidth;
      const H = wrap.clientHeight;
      if (sbw < 4 || wrap.scrollHeight <= H) { map.style.display = 'none'; return; }
      const dpr = devicePixelRatio || 1;
      Object.assign(map.style, { display: 'block', left: `${wrap.offsetLeft + wrap.clientWidth}px`, top: `${wrap.offsetTop}px`, width: `${sbw}px`, height: `${H}px` });
      map.width = Math.round(sbw * dpr); map.height = Math.round(H * dpr);
      const g = map.getContext('2d'); // drawn in device pixels, snapped, so the 1px gap stays crisp at 125% / 150% scaling
      // The track runs between the arrow buttons (as tall as the scrollbar is wide), like the thumb.
      const arrow = sbw, track = H - 2 * arrow;
      const k = track / (wrap.scrollHeight / z); // content px (unzoomed) -> map px
      g.fillStyle = getComputedStyle(map).color; // --map-sel, resolved by CSS (it may be a color-mix)
      // Selection: a 2px lane on the scrollbar's left edge, leaving a gap before the thumb (which starts ~3-4px in).
      if (!wrap.classList.contains('nosel')) for (const sr of sel.ranges) {
        const n = norm(sr);
        const y = Math.round((arrow + (HEAD_H + n.r1 * ROW_H) * k) * dpr);
        g.fillRect(0, y, Math.round(2 * dpr), Math.max(Math.round(2 * dpr), Math.round((n.r2 - n.r1 + 1) * ROW_H * k * dpr)));
      }
    });
  }
  new ResizeObserver(drawMap).observe(wrap);

  let dupRel = null; // keys of the selected row's direct matches: their triangles turn blue
  function markDupes() {
    const d = api.dupes?.();
    const t = tab();
    for (const el of body.children) {
      const r = +el.dataset.r, rh = el.children[1];
      const info = r < rows().length ? d?.get(`${t.id}:${D(r)}`) : null;
      const tip = info ? api.dupTip(info) : '';
      rh.classList.toggle('rel', !!(tip && dupRel?.has(`${t.id}:${D(r)}`)));
      if ((rh.title || '') !== tip) {
        rh.classList.toggle('dup', !!tip);
        const num = r < rows().length || !vmap ? D(r) + 1 : '';
        rh.innerHTML = tip ? `<span class="dup-t"></span>${num}` : `${num}`;
        if (tip) rh.title = tip; else rh.removeAttribute('title');
      }
    }
    drawMap();
  }
  // Row r (view) and its direct matches in this worksheet, as data rows.
  function dupRows(r) {
    const info = api.dupes?.()?.get(`${tab().id}:${D(r)}`);
    return info ? [D(r), ...[...info.exact, ...info.addr, ...info.name].filter((x) => x.tab === tab()).map((x) => x.r)] : [];
  }
  // Header checkbox: checked if every contact is included, dash if some are.
  function syncAllBox() {
    const box = head.querySelector('.cb.all');
    if (!box) return;
    const rs = rows().filter((r) => !isEmptyRow(r));
    const on = rs.filter((r) => r.print !== false).length;
    box.classList.toggle('on', rs.length > 0 && on === rs.length);
    box.classList.toggle('mixed', on > 0 && on < rs.length);
    box.classList.toggle('off', !rs.length); // no contacts: an empty, disabled box
  }
  function refresh(changed) {
    const was = vmap?.length;
    syncView();
    if (!changed || nDisplay() !== shownRows || DC() !== shownCols || vmap?.length !== was) { render(); return; }
    for (const d of changed) {
      const r = V(d);
      if (r == null) continue;
      const el = body.children[r];
      if (el) el.outerHTML = rowHTML(r);
    }
    syncAllBox();
    markDupes();
    drawSel(false);
  }

  let prevHl = [];
  // Clicking outside the grid hides the selection (the active cell is remembered for the keyboard).
  function deselect() {
    if (wrap.classList.contains('nosel')) return;
    if (editing) endEdit(true, false);
    wrap.classList.add('nosel');
    head.querySelector('.g-corner')?.classList.remove('all');
    for (const el of prevHl) el.classList.remove('hl', 'hlf');
    api.onSelect(new Set());
    drawMap();
  }
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || wrap.contains(e.target)) return;
    if (e.target.closest('.menu, dialog, .pop, header.top, .lbl[data-k]')) return;
    deselect();
  });

  function drawSel(notify = true) {
    wrap.classList.remove('nosel');
    ovl.innerHTML = '';
    for (const el of prevHl) el.classList.remove('hl', 'hlf');
    prevHl = [];
    const full = new Set(); // headers of whole selected rows/columns get the stronger (blue) highlight
    const merged = sel.ranges.length > 1 && drawUnion();
    sel.ranges.forEach((g, i) => {
      const { r1, r2, c1, c2 } = norm(g);
      if (!merged) {
        const d = document.createElement('div');
        d.className = `g-rng${i === sel.ranges.length - 1 ? ' main' : ''}`;
        Object.assign(d.style, { left: `${colX(c1)}px`, top: `${HEAD_H + r1 * ROW_H}px`, width: `${colX(c2 + 1) - colX(c1)}px`, height: `${(r2 - r1 + 1) * ROW_H}px` });
        ovl.appendChild(d);
      }
      for (let c = c1; c <= c2; c++) { const el = head.children[c + 2]; prevHl.push(el); if (g.wc) full.add(el); }
      const rEnd = Math.min(r2, r1 + 2000);
      for (let r = r1; r <= rEnd; r++) if (body.children[r]) { const el = body.children[r].children[1]; prevHl.push(el); if (g.wr) full.add(el); }
    });
    // Same as a header selection: the selected cells (all ranges together) cover a row's columns A to the last
    // column, or a column's rows 1 to the last contact row (the extent Select all uses).
    const ns = sel.ranges.map(norm), nc = NC(), nr = rows().length;
    for (const el of prevHl) {
      if (full.has(el)) continue;
      if (el.classList.contains('g-rh')) { const r = +el.parentElement.dataset.r; if (r < nr && fullRow(ns, r, nc)) full.add(el); }
      else if (el.dataset.c != null) { const c = +el.dataset.c; if (c < nc && fullCol(ns, c, nr)) full.add(el); }
    }
    // Select-all corner turns blue when every data cell is selected.
    head.querySelector('.g-corner')?.classList.toggle('all', isAll(ns, nr, nc));
    const L = last();
    // Active-cell box only for a single-cell selection; ranges just show their shading and border.
    const nL = norm(L);
    const single = sel.ranges.length === 1 && nL.r1 === nL.r2 && nL.c1 === nL.c2;
    const a = document.createElement('div');
    a.className = `g-act${single ? '' : ' multi'}`;
    Object.assign(a.style, { left: `${colX(L.ac)}px`, top: `${HEAD_H + L.ar * ROW_H}px`, width: `${width(L.ac)}px`, height: `${ROW_H}px` });
    ovl.appendChild(a);
    if (sel.ranges.length === 1) {
      const x1 = colX(nL.c1), x2 = colX(nL.c2 + 1), y1 = HEAD_H + nL.r1 * ROW_H, y2 = HEAD_H + (nL.r2 + 1) * ROW_H;
      for (const [l, t, w, h] of [[x1 - 3, y1 - 3, x2 - x1 + 6, 6], [x1 - 3, y2 - 3, x2 - x1 - 6, 6], [x1 - 3, y1 - 3, 6, y2 - y1 + 6], [x2 - 3, y1 - 3, 6, y2 - y1 - 6]]) {
        const g = document.createElement('div');
        g.className = 'g-grab';
        g.title = 'Drag to move (Ctrl+drag to copy)';
        Object.assign(g.style, { left: `${l}px`, top: `${t}px`, width: `${w}px`, height: `${h}px` });
        ovl.appendChild(g);
      }
    }
    // Fill handle: only when the selection is one rectangle, also if it was built from several Ctrl+click pieces.
    const box = selBox();
    if (box) {
      const f = document.createElement('div');
      f.className = 'g-fill';
      f.title = 'Drag to fill';
      Object.assign(f.style, { left: `${colX(box.c2 + 1) - 4}px`, top: `${HEAD_H + (box.r2 + 1) * ROW_H - 4}px` });
      ovl.appendChild(f);
    }
    for (const el of prevHl) el?.classList.add(full.has(el) ? 'hlf' : 'hl');
    prevHl = prevHl.filter(Boolean);
    drawMap();
    if (notify) api.onSelect(selectedRows());
  }

  // Several selections: shade their union once and outline only its outer edges, so touching or
  // overlapping selections share one border (like a single shape).
  function drawUnion() {
    const ns = sel.ranges.map(norm);
    const { r1: R1, r2: R2 } = bounds(ns);
    if (R2 - R1 > 3000) return false; // very tall selections: fall back to plain boxes
    const W = DC();
    const on = (r, c) => r >= R1 && r <= R2 && c >= 0 && c < W && grid[(r - R1) * W + c] === 1;
    const grid = new Uint8Array((R2 - R1 + 1) * W);
    for (const n of ns) for (let r = n.r1; r <= n.r2; r++) grid.fill(1, (r - R1) * W + n.c1, (r - R1) * W + n.c2 + 1);
    const y = (r) => HEAD_H + r * ROW_H;
    let fill = '', edge = '';
    for (let r = R1; r <= R2; r++) {
      for (let c = 0; c < W;) {
        if (!on(r, c)) { c++; continue; }
        let e = c; while (on(r, e + 1)) e++;
        fill += `M${colX(c)} ${y(r)}H${colX(e + 1)}V${y(r + 1)}H${colX(c)}Z`;
        c = e + 1;
      }
      // Horizontal edges: top of cells whose upper neighbor is off, bottom likewise; merged into runs.
      for (const [dr, yy] of [[-1, y(r)], [1, y(r + 1)]]) {
        for (let c = 0; c < W;) {
          if (!(on(r, c) && !on(r + dr, c))) { c++; continue; }
          let e = c; while (on(r, e + 1) && !on(r + dr, e + 1)) e++;
          edge += `M${colX(c)} ${yy + 0.5 * -dr}H${colX(e + 1)}`;
          c = e + 1;
        }
      }
    }
    for (let c = 0; c < W; c++) {
      for (const [dc, xx] of [[-1, colX(c)], [1, colX(c + 1)]]) {
        for (let r = R1; r <= R2;) {
          if (!(on(r, c) && !on(r, c + dc))) { r++; continue; }
          let e = r; while (on(e + 1, c) && !on(e + 1, c + dc)) e++;
          edge += `M${xx + 0.5 * -dc} ${y(r)}V${y(e + 1)}`;
          r = e + 1;
        }
      }
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'g-union');
    svg.setAttribute('width', totalW());
    svg.setAttribute('height', HEAD_H + nDisplay() * ROW_H);
    svg.innerHTML = `<path class="u-fill" d="${fill}"/><path class="u-edge" d="${edge}"/>`;
    ovl.appendChild(svg);
    return true;
  }

  // Selected rows in view rows (selView) or data rows (selectedRows, for the app).
  function selView() {
    const set = new Set(), n = rows().length;
    for (const g of sel.ranges) {
      const { r1, r2 } = norm(g);
      for (let r = r1; r <= Math.min(r2, n - 1); r++) set.add(r);
    }
    return set;
  }
  const selectedRows = () => (vmap ? new Set([...selView()].map(D)) : selView());

  // Scrolls row r to the middle of the grid if it isn't fully visible.
  function centerRow(r) {
    const y = (HEAD_H + r * ROW_H) * z, h = ROW_H * z;
    if (y - HEAD_H * z >= wrap.scrollTop && y + h <= wrap.scrollTop + wrap.clientHeight) return;
    wrap.scrollTop = Math.max(0, y + h / 2 - (wrap.clientHeight + HEAD_H * z) / 2);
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
  // changes: [{r, c, v}]. Writing into a spare row/column creates it.
  function setCells(changes, { paste = false, key } = {}) {
    const n0 = rows().length, nc0 = NC();
    const ok = [];
    for (const ch of changes) {
      let v = String(ch.v ?? '').replace(/[\t\r\n]+/g, ' ');
      if (vmap && ch.r >= n0) continue; // filtered: no spare rows
      if ((ch.r >= n0 || ch.c >= nc0) && v.trim() === '') continue; // nothing to write in a spare cell
      if (paste && ch.c < nc0 && roleOf(cols()[ch.c].name) === 'zip') v = normalizeZip(v);
      ok.push({ r: ch.r, c: ch.c, v });
    }
    if (!ok.length) return;
    for (const x of ok) x.d = D(x.r);
    const touched = new Set(ok.map((x) => x.d));
    const grew = ok.some((x) => x.c >= nc0);
    api.mutate((t) => {
      const maxC = Math.max(...ok.map((x) => x.c));
      while (t.cols.length <= maxC) t.cols.push(newCol(`Column ${colLetter(t.cols.length)}`));
      const maxR = Math.max(...touched);
      while (t.rows.length <= maxR) t.rows.push(blankRow());
      for (const x of ok) t.rows[x.d].cells[t.cols[x.c].id] = x.v;
    }, { key, rows: grew ? null : touched });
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
    forEachSelCell((r, c) => { if (c < NC()) ch.push({ r: D(r), c, v: '' }); });
    api.mutate((t) => { for (const x of ch) if (t.rows[x.r]) delete t.rows[x.r].cells[t.cols[x.c].id]; }, { rows: new Set(ch.map((x) => x.r)) });
  }

  // Cell background for the selection (null clears it). Stored per row: row.fill = { colId: '#hex' }.
  function setFill(color) {
    const ch = [];
    forEachSelCell((r, c) => { if (c < NC()) ch.push({ r: D(r), c }); });
    if (!ch.length) return;
    api.mutate((t) => {
      for (const { r, c } of ch) {
        const row = t.rows[r];
        if (!row) continue;
        const id = t.cols[c].id;
        if (color) (row.fill ||= {})[id] = color;
        else if (row.fill) { delete row.fill[id]; if (!Object.keys(row.fill).length) delete row.fill; }
      }
    }, { rows: new Set(ch.map((x) => x.r)) });
  }
  function selFill() {
    const L = last();
    const row = rows()[L.ar], col = cols()[L.ac];
    return (row?.fill && col && row.fill[col.id]) || '';
  }

  // Toggle one row's include checkbox (bulk changes go through the context menu).
  function togglePrint(r) {
    setPrint([r], rows()[r]?.print === false);
  }
  function setPrint(rs, on, data) {
    if (!data) rs = rs.map(D);
    rs = rs.filter((r) => all()[r] && !isEmptyRow(all()[r]));
    if (!rs.length) return;
    api.mutate((t) => { for (const r of rs) t.rows[r].print = on; }, { rows: rs });
  }

  // ---------- editing cells ----------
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
    const { r, c, header } = editing;
    editing = null;
    ed.style.display = 'none';
    ed.classList.remove('hdr');
    if (commit) {
      if (header) renameCol(c, ed.value);
      else if (ed.value !== text(r, c)) setCells([{ r, c, v: ed.value }]);
    }
    if (refocus) wrap.focus({ preventScroll: true });
  }
  ed.addEventListener('input', () => { if (/[\r\n]/.test(ed.value)) ed.value = ed.value.replace(/[\r\n]+/g, ' '); sizeEditor(); });
  ed.addEventListener('blur', () => { if (editing) endEdit(true, false); });
  ed.addEventListener('keydown', (e) => {
    if (!editing) return;
    e.stopPropagation();
    const k = e.key;
    if (editing.header) {
      if (k === 'Enter') { e.preventDefault(); endEdit(true); }
      else if (k === 'Escape') { e.preventDefault(); endEdit(false); }
      else if (k === 'Tab') {
        e.preventDefault();
        const c = editing.c + (e.shiftKey ? -1 : 1);
        endEdit(true);
        if (c >= 0 && c <= NC()) editHeader(c);
      }
      return;
    }
    // Ctrl+Enter (Excel): the typed value goes into every selected cell, Ctrl+click ranges included; the selection stays.
    if (k === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      const v = ed.value;
      endEdit(false);
      const ch = [], seen = new Set();
      forEachSelCell((r, c) => { if (!seen.has(`${r},${c}`)) { seen.add(`${r},${c}`); ch.push({ r, c, v }); } }, false);
      setCells(ch);
      drawSel();
      return;
    }
    if (k === 'Enter') { e.preventDefault(); endEdit(true); enterMove(e.shiftKey ? -1 : 1); }
    else if (k === 'Tab') { e.preventDefault(); endEdit(true); tabMove(e.shiftKey ? -1 : 1); }
    else if (k === 'Escape') { e.preventDefault(); endEdit(false); }
    else if (editing.mode === 'enter' && k.startsWith('Arrow')) {
      e.preventDefault(); endEdit(true);
      const [dr, dc] = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
      move(dr, dc, false, false);
    } else if (k === 'F2') { e.preventDefault(); editing.mode = editing.mode === 'enter' ? 'edit' : 'enter'; }
  });

  // ---------- columns ----------
  // Inline rename in the header cell; editing a spare header creates the column.
  function editHeader(c) {
    if (c > NC()) c = NC();
    scrollTo(0, c);
    editing = { r: -1, c, header: true };
    ed.classList.add('hdr');
    ed.value = cols()[c]?.name ?? '';
    Object.assign(ed.style, { display: 'block', left: `${colX(c)}px`, top: `${wrap.scrollTop / z}px`, minWidth: `${width(c)}px`, height: `${HEAD_H}px` });
    sizeEditor();
    ed.focus({ preventScroll: true });
    ed.select();
  }
  function renameCol(c, name) {
    name = String(name).replace(/[\t\r\n]+/g, ' ').trim();
    if (c < NC()) {
      if (name === cols()[c].name) return;
      api.mutate((t) => { t.cols[c].name = name; });
    } else if (name) {
      api.mutate((t) => { while (t.cols.length < c) t.cols.push(newCol(`Column ${colLetter(t.cols.length)}`)); t.cols.push(newCol(name)); });
    }
  }
  function insertCol(at) {
    at = Math.min(at, NC());
    api.mutate((t) => { t.cols.splice(at, 0, newCol(`Column ${colLetter(t.cols.length)}`)); });
    setSingle(last().ar, at);
    drawSel();
    editHeader(at);
  }
  function deleteCols() {
    const { c1, c2 } = norm(last());
    const end = Math.min(c2, NC() - 1);
    if (c1 > end) return;
    const names = cols().slice(c1, end + 1).map((x) => x.name || 'column').join(', ');
    api.mutate((t) => {
      const gone = t.cols.splice(c1, end - c1 + 1);
      for (const row of t.rows) for (const g of gone) delete row.cells[g.id];
      for (const g of gone) delete t.colWidths[g.id];
    });
    setSingle(last().ar, clampC(c1));
    drawSel();
    toast(`Deleted ${names}`, { action: 'Undo', run: () => api.undo() });
  }

  // ---------- navigation ----------
  const inB = (r, c) => r >= 0 && c >= 0 && c <= lastC() && r <= Math.min(nDisplay() - 1, rows().length);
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
    const L = last();
    let r = extend ? L.fr : L.ar, c = extend ? L.fc : L.ac;
    if (jump) [r, c] = jumpFrom(r, c, dr, dc); else { r += dr; c += dc; }
    r = clampR(r); c = clampC(c);
    if (extend) { L.fr = r; L.fc = c; keepWhole(L); } else setSingle(r, c);
    scrollTo(r, c);
    drawSel();
  }
  function moveTo(r, c, extend) {
    tabStartCol = null;
    const L = last();
    r = clampR(r); c = clampC(c);
    if (extend) { L.fr = r; L.fc = c; keepWhole(L); } else setSingle(r, c);
    scrollTo(r, c);
    drawSel();
  }
  // After Shift+key resizes a range it stays a whole-row / whole-column selection only while it still spans them.
  function keepWhole(g) {
    const n = norm(g);
    if (g.wr && (n.c1 > 0 || n.c2 < lastDataC())) g.wr = false;
    if (g.wc && (n.r1 > 0 || n.r2 < rows().length - 1)) g.wc = false;
  }
  function tabMove(d) {
    const L = last();
    if (tabStartCol == null) tabStartCol = L.ac;
    const end = Math.max(0, NC() - 1);
    let r = L.ar, c = L.ac + d;
    if (c > end && d > 0) { c = 0; r++; } else if (c < 0) { c = end; r = Math.max(0, r - 1); }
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
  const lastDataC = () => Math.max(0, NC() - 1);

  function selectAll() {
    sel = { ranges: [{ ar: 0, ac: 0, fr: Math.max(0, rows().length - 1), fc: lastDataC(), wr: true, wc: true }] };
    drawSel();
  }
  function selectRowsOfSel() {
    const { r1, r2 } = norm(last());
    sel = { ranges: [{ ar: r1, ac: 0, fr: r2, fc: lastDataC(), wr: true }] };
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
    else if (k === 'End') moveTo(ctrl ? Math.max(0, rows().length - 1) : last()[sh ? 'fr' : 'ar'], lastDataC(), sh);
    else if (k === 'PageDown') move(pageRows(), 0, sh, false);
    else if (k === 'PageUp') move(-pageRows(), 0, sh, false);
    else if (k === 'F2') { if (last().wc && !last().wr) editHeader(last().ac); else startEdit('edit'); }
    else if (k === 'Delete') clearSel();
    else if (k === 'Backspace') startEdit('enter', '');
    else if (ctrl && !sh && k.toLowerCase() === 'a') selectAll();
    else if (ctrl && k.toLowerCase() === 'd') fillDir('down');
    else if (ctrl && k.toLowerCase() === 'r') fillDir('right');
    else if (ctrl && (k === '+' || (k === '=' && sh))) { if (last().wc && !last().wr) insertCol(norm(last()).c1); else insertRows(true); }
    else if (ctrl && (k === '-' || k === '_')) { if (last().wc && !last().wr) deleteCols(); else deleteRows(); }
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
    const cEnd = Math.max(c1, Math.min(c2, NC() - 1));
    const m = [];
    if (last().wc) m.push(cols().slice(c1, cEnd + 1).map((x) => x.name)); // whole columns: include headers
    for (let r = r1; r <= end; r++) { const row = []; for (let c = c1; c <= cEnd; c++) row.push(text(r, c)); m.push(row); }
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
    if (!vmap && api.onPaste?.(m, r1, c1)) return; // app took over (pasting a sheet with headers into an empty tab)
    const ch = [];
    if (m.length === 1 && m[0].length === 1 && (r2 > r1 || c2 > c1)) {
      forEachSelCell((r, c) => ch.push({ r, c, v: m[0][0] }), false);
      setCells(ch, { paste: true });
      return;
    }
    let maxC = c1;
    m.forEach((row, i) => row.forEach((v, j) => {
      ch.push({ r: r1 + i, c: c1 + j, v });
      maxC = Math.max(maxC, c1 + j);
    }));
    setCells(ch, { paste: true });
    sel = { ranges: [{ ar: r1, ac: c1, fr: clampR(r1 + m.length - 1), fc: clampC(maxC) }] };
    drawSel();
  }

  // ---------- fill ----------
  function fillDir(dir) {
    const { r1, r2, c1, c2 } = norm(last());
    const ch = [];
    if (dir === 'down') {
      const src = r1 === r2 ? r1 - 1 : r1;
      if (src < 0) return;
      for (let r = src + 1; r <= Math.max(r2, src + 1); r++) for (let c = c1; c <= c2; c++) ch.push({ r, c, v: text(src, c) });
    } else {
      const src = c1 === c2 ? c1 - 1 : c1;
      if (src < 0) return;
      for (let r = r1; r <= r2; r++) for (let c = src + 1; c <= Math.max(c2, src + 1); c++) ch.push({ r, c, v: text(r, src) });
    }
    setCells(ch);
  }
  // The selection as one rectangle {r1, r2, c1, c2}, or null when its ranges don't make exactly one rectangle.
  const selBox = () => box(sel.ranges.map(norm));
  function applyFill(src, to) {
    const ch = [];
    const h = src.r2 - src.r1 + 1, w = src.c2 - src.c1 + 1;
    const mod = (i, n) => ((i % n) + n) % n; // the source repeats both ways, so filling up or left continues it backwards
    for (let r = to.r1; r <= to.r2; r++) {
      for (let c = to.c1; c <= to.c2; c++) {
        if (r >= src.r1 && r <= src.r2 && c >= src.c1 && c <= src.c2) continue;
        ch.push({ r, c, v: text(src.r1 + mod(r - src.r1, h), src.c1 + mod(c - src.c1, w)) });
      }
    }
    setCells(ch);
    sel = { ranges: [{ ar: to.r1, ac: to.c1, fr: to.r2, fc: to.c2 }] };
    drawSel();
  }

  // Moves (or copies) a block of cells by (dr, dc). Reads everything first, so overlaps are safe.
  function moveBlock(src, dr, dc, copy) {
    const vals = [];
    for (let r = src.r1; r <= src.r2; r++) for (let c = src.c1; c <= src.c2; c++) vals.push({ r, c, v: text(r, c) });
    if (!vals.some((x) => x.v)) return;
    api.mutate((t) => {
      const maxC = src.c2 + dc;
      while (t.cols.length <= maxC) t.cols.push(newCol(`Column ${colLetter(t.cols.length)}`));
      while (!vmap && t.rows.length <= src.r2 + dr) t.rows.push(blankRow());
      if (!copy) for (const x of vals) if (t.rows[D(x.r)] && t.cols[x.c]) delete t.rows[D(x.r)].cells[t.cols[x.c].id];
      for (const x of vals) {
        const row = t.rows[D(x.r + dr)], id = t.cols[x.c + dc].id;
        if (!row) continue;
        if (x.v) row.cells[id] = x.v; else delete row.cells[id];
      }
    });
    sel = { ranges: [{ ar: src.r1 + dr, ac: src.c1 + dc, fr: src.r2 + dr, fc: src.c2 + dc }] };
    drawSel();
  }

  // ---------- rows ----------
  function insertRows(above) {
    const { r1, r2 } = norm(last());
    const count = r2 - r1 + 1;
    const at = above ? r1 : r2 + 1;
    if (vmap) { toast('Show all rows to insert rows'); return; }
    if (at >= rows().length) return;
    api.mutate((t) => { t.rows.splice(at, 0, ...Array.from({ length: count }, blankRow)); });
    sel = { ranges: [{ ar: at, ac: 0, fr: at + count - 1, fc: lastDataC(), wr: true }] };
    drawSel();
  }
  function deleteRows() {
    const rs = [...selectedRows()].sort((a, b) => b - a);
    if (!rs.length) return;
    const v1 = Math.min(...selView());
    api.mutate((t) => { for (const r of rs) t.rows.splice(r, 1); });
    if (vmap) { setSingle(clampR(v1), last().ac); drawSel(); return; }
    setSingle(clampR(Math.min(...rs)), last().ac);
    drawSel();
  }
  function sortBy(c, dir) {
    if (c >= NC()) return;
    const id = cols()[c].id;
    api.mutate((t) => {
      t.sort = { id, dir };
      const full = t.rows.filter((r) => !isEmptyRow(r));
      const empty = t.rows.filter((r) => isEmptyRow(r));
      full.sort(sortCompare(id, dir));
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
    if (c >= NC()) return;
    let w = measure(cols()[c].name) + 46; // room for the sort button
    for (let r = 0; r < rows().length; r++) w = Math.max(w, measure(text(r, c)) + 18);
    tab().colWidths[cols()[c].id] = Math.round(Math.min(Math.max(w, 56), 480));
    if (persist) { setWidthVars(); drawSel(false); api.saved(); }
  }
  function fitAll() {
    for (let c = 0; c < NC(); c++) autofit(c, false);
    setWidthVars(); drawSel(false); api.saved();
  }

  // ---------- mouse ----------
  function cellAt(x, y, clampHead = true) {
    const rc = inner.getBoundingClientRect();
    const px = (x - rc.left) / z, py = (y - rc.top) / z;
    let r = Math.floor((py - HEAD_H) / ROW_H);
    if (clampHead) r = clampR(r);
    let c = 0;
    while (c < lastC() && px >= colX(c + 1)) c++;
    return { r, c };
  }
  // Dragging past an edge keeps scrolling while the button is held, without moving the mouse (Excel); the further
  // past the edge, the faster. edgeTick scrolls and re-applies the drag at the last pointer position.
  let edgeTimer = null, lastEv = null;
  function edgeSpeed(x, y) {
    const rc = wrap.getBoundingClientRect();
    const sp = (d) => Math.round(Math.min(120, 10 + d));
    const top = rc.top + HEAD_H * z, left = rc.left + RH_W * z;
    const dy = y > rc.bottom - 8 ? sp(y - rc.bottom + 8) : y < top ? -sp(top - y) : 0;
    const dx = x > rc.right - 8 ? sp(x - rc.right + 8) : x < left ? -sp(left - x) : 0;
    // Row-header drags only scroll up/down, column-header drags only sideways (Excel).
    return [drag?.kind === 'row' ? 0 : dx, drag?.kind === 'col' ? 0 : dy];
  }
  function edgeTick() {
    const [dx, dy] = drag && lastEv ? edgeSpeed(lastEv.clientX, lastEv.clientY) : [0, 0];
    if (!dx && !dy) { stopEdge(); return; }
    wrap.scrollTop += dy;
    wrap.scrollLeft += dx;
    dragTo(lastEv);
  }
  function stopEdge() { clearInterval(edgeTimer); edgeTimer = null; }
  function startRange(r, c, e, mode) {
    if (e.shiftKey) { const L = last(); L.fr = r; L.fc = c; if (mode === 'cell') { L.wr = false; L.wc = false; } }
    else if (e.ctrlKey || e.metaKey) {
      // Ctrl+click on something already selected takes it out of the selection (Excel 365): a cell, or a whole
      // row / column from its header, cut out of every range it is in (rectangles, rows, columns alike).
      const cut = mode === 'row' ? { r1: r, r2: r, c1: 0, c2: lastC() } : mode === 'col' ? { r1: 0, r2: nDisplay() - 1, c1: c, c2: c } : { r1: r, r2: r, c1: c, c2: c };
      const ns = sel.ranges.map(norm);
      const hit = overlaps(ns, cut);
      const inside = mode === 'cell' ? hit : ns.some((n) => (mode === 'row' ? r >= n.r1 && r <= n.r2 : c >= n.c1 && c <= n.c2));
      if (hit && inside) {
        sel.ranges = subtract(sel.ranges, cut);
        if (!sel.ranges.length) setSingle(r, c);
        drawSel();
        return 'noop';
      }
      sel.ranges.push({ ar: r, ac: c, fr: r, fc: c });
    }
    else setSingle(r, c);
    const L = last();
    if (mode === 'row') { if (!e.shiftKey) L.ac = 0; L.fc = lastDataC(); L.wr = true; }
    if (mode === 'col') { if (!e.shiftKey) L.ar = 0; L.fr = Math.max(0, rows().length - 1); L.wc = true; }
    drawSel();
  }

  inner.addEventListener('mousedown', (e) => {
    if (e.target === ed) return;
    if (editing) endEdit(true);
    if (e.button !== 0) {
      if (e.button === 2) {
        const { r, c } = cellAt(e.clientX, e.clientY);
        const inSel = contains(sel.ranges.map(norm), r, c);
        const t = e.target.closest('.g-colh,.g-rh');
        if (!inSel && !t) { setSingle(r, c); drawSel(); }
        const colh = e.target.closest('.g-colh');
        if (colh) {
          const cc = +colh.dataset.c;
          const n = norm(last());
          if (!(last().wc && cc >= n.c1 && cc <= n.c2)) { sel = { ranges: [{ ar: 0, ac: cc, fr: Math.max(0, rows().length - 1), fc: cc, wc: true }] }; drawSel(); }
        }
      }
      return;
    }
    e.preventDefault();
    wrap.focus({ preventScroll: true });
    tabStartCol = null;
    const t = e.target;
    if (!t.closest('.g-head') && (e.clientX - inner.getBoundingClientRect().left) / z > colX(DC())) { deselect(); return; }
    if (t.closest('.g-gut')) {
      if (t.classList.contains('all')) {
        if (t.classList.contains('off')) return;
        const rs = rows().map((r, i) => i).filter((i) => !isEmptyRow(rows()[i]));
        setPrint(rs, !rs.every((i) => rows()[i].print !== false));
      } else if (t.classList.contains('cb')) togglePrint(+t.closest('.g-row').dataset.r);
      return;
    }
    if (t.classList.contains('rz')) {
      const c = +t.dataset.c;
      drag = { kind: 'resize', c, x0: e.clientX, w0: width(c) };
      inner.classList.add('resizing');
      drawGuide(c);
      return;
    }
    const sb = t.closest('.g-sort');
    if (sb) {
      const c = +sb.dataset.c;
      const s = tab().sort;
      sortBy(c, s && s.id === cols()[c].id && s.dir > 0 ? -1 : 1);
      return;
    }
    if (t.classList.contains('g-grab')) {
      const src = norm(last());
      const { r, c } = cellAt(e.clientX, e.clientY);
      drag = { kind: 'move', src, r0: r, c0: c, dr: 0, dc: 0 };
      return;
    }
    if (t.classList.contains('g-fill')) { const b = selBox(); drag = { kind: 'fill', src: b, to: { ...b } }; return; }
    if (t.classList.contains('g-corner')) { selectAll(); return; }
    const colh = t.closest('.g-colh');
    if (colh) { const c = +colh.dataset.c; if (startRange(0, c, e, 'col') !== 'noop') drag = { kind: 'col' }; return; }
    // The duplicate triangle selects the row's group; the rest of the row number selects the row.
    if (t.closest('.dup-t')) { const r = +t.closest('.g-row').dataset.r; api.selectRowsOf(dupRows(r), D(r)); return; }
    const rh = t.closest('.g-rh');
    if (rh) { const r = +rh.parentElement.dataset.r; if (startRange(r, 0, e, 'row') !== 'noop') drag = { kind: 'row' }; return; }
    const { r, c } = cellAt(e.clientX, e.clientY);
    if (startRange(r, c, e, 'cell') === 'noop') return;
    drag = { kind: 'cell' };
  });
  document.addEventListener('mousemove', (e) => {
    if (!drag) return;
    if (drag.kind === 'resize') {
      if (drag.c >= NC()) return;
      const w = Math.max(30, Math.min(600, drag.w0 + (e.clientX - drag.x0) / z));
      tab().colWidths[cols()[drag.c].id] = w;
      setWidthVars();
      drawSel(false);
      drawGuide(drag.c);
      return;
    }
    lastEv = { clientX: e.clientX, clientY: e.clientY, ctrlKey: e.ctrlKey, metaKey: e.metaKey };
    if (!edgeTimer && edgeSpeed(e.clientX, e.clientY).some(Boolean)) { edgeTimer = setInterval(edgeTick, 40); edgeTick(); }
    dragTo(e);
  });
  function dragTo(e) {
    const { r, c } = cellAt(e.clientX, e.clientY);
    const L = last();
    if (drag.kind === 'cell') { L.fr = r; L.fc = c; }
    else if (drag.kind === 'row') { L.fr = r; }
    else if (drag.kind === 'col') { L.fc = c; }
    else if (drag.kind === 'move') {
      const s = drag.src;
      drag.dr = Math.max(-s.r1, Math.min(lastR() - s.r2, r - drag.r0));
      drag.dc = Math.max(-s.c1, Math.min(lastC() - s.c2, c - drag.c0));
      drag.copy = e.ctrlKey || e.metaKey;
      drawFillPreview({ r1: s.r1 + drag.dr, r2: s.r2 + drag.dr, c1: s.c1 + drag.dc, c2: s.c2 + drag.dc });
      inner.classList.toggle('copying', drag.copy);
      return;
    }
    else if (drag.kind === 'fill') {
      const s = drag.src;
      // Excel: fills one way, down, up, right or left, whichever the pointer is furthest past the selection.
      const down = r - s.r2, up = s.r1 - r, right = c - s.c2, left = s.c1 - c;
      const v = Math.max(down, up), hz = Math.max(right, left);
      drag.to = v > 0 && v >= hz ? (down > 0 ? { ...s, r2: r } : { ...s, r1: Math.max(0, r) })
        : hz > 0 ? (right > 0 ? { ...s, c2: c } : { ...s, c1: Math.max(0, c) }) : { ...s };
      drawFillPreview(drag.to);
      return;
    }
    drawSel();
  }
  document.addEventListener('mouseup', () => {
    stopEdge();
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.kind === 'resize') { inner.classList.remove('resizing'); ovl.querySelector('.g-guide')?.remove(); api.saved(); }
    if (d.kind === 'move') {
      ovl.querySelector('.g-fillprev')?.remove();
      inner.classList.remove('copying');
      if (d.dr || d.dc) moveBlock(d.src, d.dr, d.dc, d.copy);
    }
    if (d.kind === 'fill') { ovl.querySelector('.g-fillprev')?.remove(); if (['r1', 'r2', 'c1', 'c2'].some((k) => d.to[k] !== d.src[k])) applyFill(d.src, d.to); }
  });
  function drawGuide(c) {
    let g = ovl.querySelector('.g-guide');
    if (!g) { g = document.createElement('div'); g.className = 'g-guide'; ovl.appendChild(g); }
    Object.assign(g.style, { left: `${colX(c + 1)}px`, height: `${HEAD_H + nDisplay() * ROW_H}px` });
  }
  function drawFillPreview(g) {
    let p = ovl.querySelector('.g-fillprev');
    if (!p) { p = document.createElement('div'); p.className = 'g-fillprev'; ovl.appendChild(p); }
    Object.assign(p.style, { left: `${colX(g.c1)}px`, top: `${HEAD_H + g.r1 * ROW_H}px`, width: `${colX(g.c2 + 1) - colX(g.c1)}px`, height: `${(g.r2 - g.r1 + 1) * ROW_H}px` });
  }
  inner.addEventListener('dblclick', (e) => {
    if (e.target.classList.contains('rz')) { autofit(+e.target.dataset.c); return; }
    const colh = e.target.closest('.g-colh');
    if (colh) { editHeader(+colh.dataset.c); return; }
    if (e.target.closest('.g-head,.g-rh,.g-gut') || e.target === ed) return;
    startEdit('edit');
  });

  // ---------- context menu ----------
  inner.addEventListener('contextmenu', (e) => {
    if (e.target === ed) return;
    e.preventDefault();
    wrap.focus({ preventScroll: true });
    const colh = e.target.closest('.g-colh');
    // Right-click on a row number selects that row, unless it's already in a whole-row selection.
    const rh = e.target.closest('.g-rh');
    if (rh) {
      const r = +rh.parentElement.dataset.r;
      if (!sel.ranges.some((g) => { const n = norm(g); return g.wr && r >= n.r1 && r <= n.r2; })) {
        sel = { ranges: [{ ar: r, ac: 0, fr: r, fc: lastDataC(), wr: true }] };
        drawSel();
      }
    }
    const { c } = colh ? { c: +colh.dataset.c } : cellAt(e.clientX, e.clientY);
    const rowsSel = selView().size;
    const rowWord = rowsSel > 1 ? `${rowsSel} rows` : 'row';
    const contactRows = [...selView()].filter((r) => rows()[r] && !isEmptyRow(rows()[r]));
    const isCol = c < NC();
    const colName = isCol ? (cols()[c].name || `Column ${colLetter(c)}`) : '';
    const items = [];
    if (!colh) {
      items.push(
        { icon: 'cut', label: 'Cut', kbd: 'Ctrl+X', run: () => document.execCommand('cut') },
        { icon: 'copy', label: 'Copy', kbd: 'Ctrl+C', run: () => document.execCommand('copy') },
        { icon: 'paste', label: 'Paste', kbd: 'Ctrl+V', run: () => navigator.clipboard.readText().then(pasteText, () => toast('Press Ctrl+V to paste')) },
        '-',
        { icon: 'rowAbove', label: 'Insert row above', kbd: 'Ctrl+Shift++', run: () => insertRows(true), disabled: !!vmap },
        { icon: 'rowBelow', label: 'Insert row below', run: () => insertRows(false), disabled: !!vmap },
        { icon: 'trash', label: `Delete ${rowWord}`, kbd: 'Ctrl+−', run: deleteRows, disabled: !rowsSel },
        { icon: 'clear', label: 'Clear contents', kbd: 'Del', run: clearSel },
        '-',
        // Include boxes of the selected rows (contacts only).
        // Only the ones that would change something are shown.
        ...(contactRows.some((r) => rows()[r].print === false) ? [{ icon: 'tick', label: `Check ${rowWord}`, run: () => setPrint(contactRows, true) }] : []),
        ...(contactRows.some((r) => rows()[r].print !== false) ? [{ icon: 'close', label: `Uncheck ${rowWord}`, run: () => setPrint(contactRows, false) }] : []),
        ...(rh && dupRows(+rh.parentElement.dataset.r).length ? [{ icon: 'duplicate', label: 'Select duplicates', run: () => { const r = +rh.parentElement.dataset.r; api.selectRowsOf(dupRows(r), D(r)); } }] : []),
        '-',
        { icon: 'fill', label: 'Fill color', palette: { colors: FILL_COLORS, value: selFill(), none: 'No fill', onPick: setFill } },
        '-',
      );
    } else {
      items.push(
        { icon: 'rename', label: isCol ? 'Rename column' : 'Add column', kbd: 'F2', run: () => editHeader(c) },
        { icon: 'colLeft', label: 'Insert column left', run: () => insertCol(c), disabled: !isCol },
        { icon: 'colRight', label: 'Insert column right', run: () => insertCol(c + 1), disabled: !isCol },
        { icon: 'trash', label: 'Delete column', kbd: 'Ctrl+−', run: deleteCols, disabled: !isCol },
        '-',
      );
    }
    // Sorting and fitting live on the column header menu only, not on cell menus.
    if (colh) {
      if (isCol) items.push({ icon: 'sortAsc', label: `Sort A → Z by ${colName}`, run: () => sortBy(c, 1) }, { icon: 'sortDesc', label: `Sort Z → A by ${colName}`, run: () => sortBy(c, -1) }, '-', { icon: 'fit', label: 'Fit column width', run: () => autofit(c) });
      items.push({ icon: 'fitAll', label: 'Fit all columns', run: fitAll });
      if (isCol) items.push('-', { icon: 'fill', label: 'Fill color', palette: { colors: FILL_COLORS, value: selFill(), none: 'No fill', onPick: setFill } });
    }
    while (items.at(-1) === '-') items.pop();
    showMenu(e.clientX, e.clientY, items.filter((x, i, a) => !(x === '-' && a[i - 1] === '-'))); // no double dividers
  });

  // ---------- find / replace ----------
  function matches(q, mc) {
    const out = [];
    if (!q) return out;
    const needle = mc ? q : q.toLowerCase();
    const cs = cols();
    rows().forEach((row, r) => cs.forEach((col, c) => {
      const s = String(row.cells[col.id] ?? '');
      if ((mc ? s : s.toLowerCase()).includes(needle)) out.push([r, c]);
    }));
    return out;
  }
  function findNext(q, mc, dir = 1, includeCurrent = false) {
    const m = matches(q, mc);
    if (!m.length) return { n: 0, i: 0 };
    const W = DC();
    const L = last();
    const cur = L.ar * W + L.ac;
    let i;
    if (dir > 0) { i = m.findIndex(([r, c]) => (includeCurrent ? r * W + c >= cur : r * W + c > cur)); if (i < 0) i = 0; }
    else { i = -1; for (let k = m.length - 1; k >= 0; k--) if (m[k][0] * W + m[k][1] < cur) { i = k; break; } if (i < 0) i = m.length - 1; }
    const [r, c] = m[i];
    setSingle(r, c); scrollTo(r, c); drawSel();
    return { n: m.length, i: i + 1 };
  }
  const reFor = (q, mc, g) => new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), (mc ? '' : 'i') + (g ? 'g' : ''));
  function replaceOne(q, rep, mc) {
    if (!q) return { n: 0, i: 0 };
    const L = last();
    const s = text(L.ar, L.ac);
    if (L.ac < NC() && rows()[L.ar] && reFor(q, mc).test(s)) setCells([{ r: L.ar, c: L.ac, v: s.replace(reFor(q, mc), () => rep) }]);
    return findNext(q, mc, 1);
  }
  function replaceAll(q, rep, mc) {
    const m = matches(q, mc);
    if (!m.length) return 0;
    setCells(m.map(([r, c]) => ({ r, c, v: text(r, c).replace(reFor(q, mc, true), () => rep) })));
    return m.length;
  }

  return {
    setHighlight(q, mc) {
      const next = q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), mc ? 'g' : 'gi') : null;
      if (String(next) === String(hq)) return;
      hq = next;
      render();
    },
    setZoom, zoom: () => z,
    render, refresh, markDupes, selectedRows,
    setDupRel(keys) { dupRel = keys; markDupes(); }, fitAll, findNext, replaceOne, replaceAll,
    insertRows, deleteRows, setPrint: (rs, on) => setPrint(rs, on, true), sortBy: (dir) => sortBy(last().ac, dir),
    commitEdit: () => endEdit(true, false),
    focus: () => wrap.focus({ preventScroll: true }),
    reset() { endEdit(false, false); setSingle(0, 0); wrap.scrollTop = 0; wrap.scrollLeft = 0; },
    selectRows(list, focus) {
      if (editing) endEdit(true, false);
      const rs = [...list].map(V).filter((r) => r != null).sort((a, b) => a - b);
      if (!rs.length) { if (vmap && list.length) toast('Hidden by the filter (Show: All rows)'); return; }
      sel = { ranges: rs.map((r) => ({ ar: r, ac: 0, fr: r, fc: lastDataC(), wr: true })) };
      centerRow(V(focus) ?? rs[0]);
      if (wrap.scrollLeft) wrap.scrollLeft = 0;
      drawSel();
    },
    // Filter: test(row, dataRow) -> bool, or null to show all rows. Picking a filter again re-runs it.
    setFilter(test, draw = true) {
      if (editing) endEdit(true, false);
      filt = test; keep = null;
      setSingle(0, last().ac);
      wrap.scrollTop = 0;
      if (draw) render();
    },
    shown: () => (vmap ? vmap.length : null),
    // Select data cells [{r, c}] (only those in view); returns how many were selected.
    selectCells(list) {
      if (editing) endEdit(true, false);
      const cs = list.map((x) => ({ r: V(x.r), c: x.c })).filter((x) => x.r != null).sort((a, b) => a.r - b.r || a.c - b.c);
      if (!cs.length) return 0;
      sel = { ranges: cs.map((x) => ({ ar: x.r, ac: x.c, fr: x.r, fc: x.c })) };
      sel.ranges.push(sel.ranges.shift()); // the first one is the active cell
      centerRow(cs[0].r);
      drawSel();
      return cs.length;
    },
    // Status bar counts for the selection (see stats in selection.js).
    info: () => stats(sel.ranges.map(norm), rows().length, NC()),
  };
}
