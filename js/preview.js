// Live sheet preview (screen) and the printable pages built from the same layout.
// Labels come from every tab; each label is keyed "tabId:rowIndex".
import { layout, cellPos, labelHTML, sheetStyle } from './model.js';
import { showMenu } from './ui.js';

const sigOf = (L) => `${L.labels.map((x) => x.key).join(',')}|${L.start}|${L.t.id}`;

function sheetCells(out, L, page, { preview, test }) {
  const { t, per, labels, start } = L;
  const cache = new Map();
  let h = '';
  const faint = [], line = []; // label indexes for the outline paths (preview)
  for (let i = 0; i < per; i++) {
    const pos = page * per + i;
    const li = pos - start;
    const { x, y } = cellPos(t, i);
    const st = `left:${x}in;top:${y}in`;
    if (test) { h += `<div class="lbl test" style="${st}"></div>`; continue; }
    if (pos < start) { if (preview) { h += `<div class="lbl used" data-p="${pos}" style="${st}"></div>`; line.push(i); } continue; }
    if (li < labels.length) {
      const { key, lines } = labels[li];
      if (!cache.has(key)) cache.set(key, labelHTML(lines, out.style, t));
      h += `<div class="lbl full" data-p="${pos}" data-k="${key}" style="${st}">${cache.get(key)}</div>`;
      line.push(i);
    } else if (preview) { h += `<div class="lbl empty" data-p="${pos}" style="${st}"></div>`; faint.push(i); }
  }
  if (preview) h += `<svg class="lbl-edges" viewBox="0 0 ${t.page.w} ${t.page.h}"><path class="faint" d="${edgePath(t, faint)}"/><path d="${edgePath(t, line)}"/><path class="hov"/><path class="sel"/></svg>`;
  return h;
}

// Label outlines as ONE path: a path's stroke is drawn as a single shape, so an edge shared by two touching
// labels looks exactly like any other edge (separate outlines would draw it twice: darker and thicker).
function edgePath(t, idx) {
  const { w, h } = t.label, r = Math.min(t.label.r || 0, w / 2, h / 2);
  let d = '';
  for (const i of idx) {
    const { x, y } = cellPos(t, i);
    d += r ? `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
      : `M${x} ${y}h${w}v${h}h${-w}Z`;
  }
  return d;
}

// Test page: the same single-path outlines, printed.
function testSVG(t) {
  const all = Array.from({ length: t.cols * t.rows }, (_, i) => i);
  return `<svg class="test-svg" width="${t.page.w}in" height="${t.page.h}in" viewBox="0 0 ${t.page.w} ${t.page.h}"><path fill="none" stroke-width="0.007" d="${edgePath(t, all)}"/></svg>`;
}

export function printHTML(out, tabs, test) {
  const L = layout(out, tabs);
  const { t, sheets } = L;
  if (test) return `<div class="pp" style="width:${t.page.w}in;height:${t.page.h}in">${testSVG(t)}</div>`;
  const pages = sheets;
  let h = '';
  for (let p = 0; p < pages; p++) {
    h += `<div class="pp" style="width:${t.page.w}in;height:${t.page.h}in;${sheetStyle(out.style, t)}">${sheetCells(out, L, p, { test })}</div>`;
  }
  return h;
}

const splitKey = (k) => { const i = k.lastIndexOf(':'); return [k.slice(0, i), +k.slice(i + 1)]; };

export function createPreview(root, api) {
  root.tabIndex = 0;
  let sig = '';
  let byKey = new Map();
  let shape = null; // { t, per } of the rendered sheets, for the hover / selection outline paths
  let selKeys = new Set();
  let cur = -1; // focused label position
  const L = () => layout(api.out(), api.tabs());

  // Zoom: api.getZoom() is 'fit' (fit page width) or a scale where 1 = actual size.
  let s = 1;
  function fitScale() {
    const { t } = L();
    const z = api.getZoom();
    s = z === 'fit' ? Math.max(0.1, Math.min(4, (root.clientWidth - 40) / (t.page.w * 96))) : z;
    root.style.setProperty('--s', s.toFixed(4));
    api.onScale?.(s);
    updatePage?.();
  }
  new ResizeObserver(fitScale).observe(root);
  function zoomTo(v, mx = root.clientWidth / 2, my = root.clientHeight / 2) {
    const ns = Math.round(Math.min(4, Math.max(0.25, v)) * 100) / 100;
    const k = ns / s;
    const cx = root.scrollLeft + mx, cy = root.scrollTop + my;
    api.setZoom(ns);
    fitScale();
    root.scrollLeft = cx * k - mx;
    root.scrollTop = cy * k - my;
  }
  root.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const rc = root.getBoundingClientRect();
    const step = e.deltaY < 0 ? 0.1 : -0.1;
    zoomTo(Math.round((s + step) * 10) / 10, e.clientX - rc.left, e.clientY - rc.top);
  }, { passive: false });

  function render() {
    const out = api.out();
    const lay = L();
    const { t, sheets } = lay;
    sig = sigOf(lay);
    root.style.setProperty('--pw', `${t.page.w}in`);
    root.style.setProperty('--ph', `${t.page.h}in`);
    let h = '';
    for (let p = 0; p < sheets; p++) {
      h += `<div class="pv-page">
        <div class="pv-sw"><div class="sheet" style="${sheetStyle(out.style, t)}">${sheetCells(out, lay, p, { preview: true })}</div></div></div>`;
    }
    const top = root.scrollTop;
    root.innerHTML = h;
    root.scrollTop = top;
    shape = { t, per: lay.per };
    byKey = new Map();
    root.querySelectorAll('.lbl[data-k]').forEach((el) => {
      const k = el.dataset.k;
      if (!byKey.has(k)) byKey.set(k, []);
      byKey.get(k).push(el);
    });
    fitScale();
    highlightKeys(selKeys, false);
    updatePage();
    markDupes();
  }
  // Possible duplicates: a corner mark and a tooltip on screen only (print builds its own labels).
  function markDupes() {
    const d = api.dupes?.();
    for (const [k, els] of byKey) {
      const info = d?.get(k);
      const tip = info ? api.dupTip(info) : '';
      for (const el of els) {
        el.classList.toggle('dup', !!tip);
        el.classList.toggle('rel', !!(tip && dupRel?.has(k)));
        if (info) { el.dataset.g = info.g; el.dataset.n = info.n; } else { delete el.dataset.g; delete el.dataset.n; }
        if (tip) el.title = tip; else el.removeAttribute('title');
      }
    }
  }
  let dupRel = null; // keys of the selected row's direct matches: their marks turn blue
  function setDupRel(keys) { dupRel = keys; root.classList.toggle('has-rel', !!keys); markDupes(); }

  // "Sheet N of M" for the sheet nearest the middle of the view.
  let pageRaf = 0;
  function updatePage() {
    cancelAnimationFrame(pageRaf);
    pageRaf = requestAnimationFrame(() => {
      const pages = root.querySelectorAll('.pv-page');
      if (!pages.length) return;
      const mid = root.getBoundingClientRect().top + root.clientHeight / 2;
      let cur = 0, best = Infinity;
      pages.forEach((el, i) => {
        const r = el.getBoundingClientRect();
        const d = mid < r.top ? r.top - mid : mid > r.bottom ? mid - r.bottom : 0;
        if (d < best) { best = d; cur = i; }
      });
      api.onPage?.(cur + 1, pages.length);
    });
  }
  root.addEventListener('scroll', updatePage, { passive: true });

  // changed: row indexes of the active tab.
  function refresh(changed) {
    const lay = L();
    if (!changed || sigOf(lay) !== sig) { render(); return; }
    const tabId = api.activeId();
    const linesOf = new Map(lay.labels.map((x) => [x.key, x.lines]));
    for (const r of changed) {
      const k = `${tabId}:${r}`;
      const els = byKey.get(k);
      if (!els || !linesOf.has(k)) continue;
      const html = labelHTML(linesOf.get(k), api.out().style, lay.t);
      for (const el of els) el.innerHTML = html;
    }
    markDupes();
  }

  // Hover and selection outlines are paths in each sheet's outline SVG, drawn exactly like the grey edges, so
  // they cover them (a CSS outline lands on slightly different pixels and the grey shows beside it).
  function outline(els, cls) {
    const bySheet = new Map();
    for (const el of els) {
      const sheet = el.parentElement;
      if (!bySheet.has(sheet)) bySheet.set(sheet, []);
      bySheet.get(sheet).push(+el.dataset.p % shape.per);
    }
    root.querySelectorAll(`.lbl-edges path.${cls}`).forEach((pth) => {
      const idx = bySheet.get(pth.closest('.sheet'));
      pth.setAttribute('d', idx ? edgePath(shape.t, idx) : '');
    });
  }
  function highlightKeys(keys, scroll = true) {
    root.querySelectorAll('.lbl.sel').forEach((el) => el.classList.remove('sel'));
    selKeys = keys;
    let first = null;
    const sel = [];
    for (const k of keys) for (const el of byKey.get(k) || []) {
      el.classList.add('sel');
      sel.push(el);
      if (!first || +el.dataset.p < +first.dataset.p) first = el;
    }
    if (shape) outline(sel, 'sel');
    // Keep the focused label if it is part of the selection (Ctrl/Shift+click), else focus the first one.
    const focused = lblAt(cur);
    const target = focused?.classList.contains('sel') ? focused : first;
    if (target) cur = +target.dataset.p;
    if (scroll && target) {
      const a = root.getBoundingClientRect(), b = target.getBoundingClientRect();
      if (b.top < a.top || b.bottom > a.bottom) target.scrollIntoView({ block: 'center' });
    }
  }
  // rows: selected row indexes of the active tab.
  const highlight = (rows, scroll = true) => highlightKeys(new Set([...rows].map((r) => `${api.activeId()}:${r}`)), scroll);

  const lblAt = (pos) => root.querySelector(`.lbl[data-p="${pos}"]`);
  const pick = (el) => { const [id, r] = splitKey(el.dataset.k); api.onPick(id, r); };
  const edit = (el) => { const [id, r] = splitKey(el.dataset.k); api.onEdit(id, r, +el.dataset.p); };

  // Multi-select like Excel / Explorer: Ctrl+click toggles a label, Shift+click (or Shift+arrows) selects the run
  // from the anchor, Ctrl+Shift adds the run. Only labels of the active worksheet (the grid selects its rows).
  let anchor = -1;
  // base: keys to keep (Ctrl), or null.
  function selectRange(to, base) {
    const id = api.activeId();
    const keys = new Set(base || []);
    const from = anchor >= 0 ? anchor : to;
    for (let p = Math.min(from, to); p <= Math.max(from, to); p++) {
      const x = lblAt(p);
      if (x?.dataset.k && splitKey(x.dataset.k)[0] === id) keys.add(x.dataset.k);
    }
    return keys;
  }
  function pickMany(keys, focusEl) {
    const rows = [...keys].map((k) => splitKey(k)[1]);
    if (!rows.length) return;
    cur = +focusEl.dataset.p;
    api.onPickMany(rows, splitKey(focusEl.dataset.k)[1]);
  }
  // Text in labels stays selectable by dragging, but Shift/Ctrl+click (multi-select) and double-click (Format)
  // must not select text: stop the browser's selection on those mousedowns.
  // Over the text of a label the cursor is an I-beam and dragging selects text; anywhere else on a label,
  // dragging selects the run of labels (like Shift+click; Ctrl+drag adds it).
  function overText(el, x, y) {
    for (const ln of el.querySelectorAll('.ln')) {
      if (!ln.firstChild) continue;
      const rg = document.createRange();
      rg.selectNodeContents(ln);
      for (const r of rg.getClientRects()) if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
    }
    return false;
  }
  // The duplicate corner mark (a ::before triangle): a click there selects the label's contact and its matches.
  function inDupCorner(el, x, y) {
    if (!el?.classList.contains('dup')) return false;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el, '::before');
    const reach = (parseFloat(cs.left) + parseFloat(cs.borderTopWidth)) * s + 4; // a little larger than the mark
    return x - r.left <= reach && y - r.top <= reach;
  }
  let hotDup = null;
  let drag = null, dragged = false;
  root.addEventListener('mousemove', (e) => {
    if (drag) {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('.lbl[data-k]');
      if (!el || !root.contains(el) || splitKey(el.dataset.k)[0] !== api.activeId()) return;
      const pos = +el.dataset.p;
      if (pos === drag.last) return;
      drag.last = pos;
      dragged = true;
      anchor = drag.from;
      pickMany(selectRange(pos, drag.base), el);
      return;
    }
    const el = e.target.closest('.lbl.full');
    const corner = inDupCorner(el, e.clientX, e.clientY) ? el : null;
    if (corner !== hotDup) { hotDup?.classList.remove('dup-hot'); corner?.classList.add('dup-hot'); hotDup = corner; }
    root.classList.toggle('on-text', !corner && !!el && overText(el, e.clientX, e.clientY));
  });
  root.addEventListener('mousedown', (e) => {
    const el = e.target.closest('.lbl');
    if (e.button !== 0 || !el) return;
    if (inDupCorner(el, e.clientX, e.clientY)) { e.preventDefault(); dragged = false; return; } // the click selects the matches
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.detail > 1) e.preventDefault(); // no text selection on multi-select / double-click
    dragged = false;
    if (e.shiftKey || e.detail > 1 || !el.dataset.k || splitKey(el.dataset.k)[0] !== api.activeId()) return;
    if (!(e.ctrlKey || e.metaKey) && overText(el, e.clientX, e.clientY)) return; // text: the browser selects it
    e.preventDefault();
    drag = { from: +el.dataset.p, last: +el.dataset.p, base: (e.ctrlKey || e.metaKey) ? new Set(selKeys) : null };
    const up = () => { drag = null; window.removeEventListener('mouseup', up); };
    window.addEventListener('mouseup', up);
  });
  root.addEventListener('click', (e) => {
    const el = e.target.closest('.lbl');
    if (!el) return;
    if (dragged) { dragged = false; root.focus({ preventScroll: true }); return; } // the drag already selected
    root.focus({ preventScroll: true });
    if (inDupCorner(el, e.clientX, e.clientY)) { cur = +el.dataset.p; anchor = cur; api.onDupPick(el.dataset.k); return; }
    const pos = +el.dataset.p;
    const ctrl = e.ctrlKey || e.metaKey;
    const same = el.dataset.k && splitKey(el.dataset.k)[0] === api.activeId();
    if (same && (ctrl || e.shiftKey) && selKeys.size) {
      if (e.shiftKey) pickMany(selectRange(pos, ctrl ? selKeys : null), el);
      else {
        const keys = new Set(selKeys);
        if (keys.has(el.dataset.k)) keys.delete(el.dataset.k); else keys.add(el.dataset.k);
        anchor = pos;
        pickMany(keys, el);
      }
      return;
    }
    cur = pos;
    anchor = pos;
    if (el.dataset.k) pick(el);
  });
  // Delete on labels unchecks their contacts (the row stays in the worksheet; undo or tick the box to bring it back).
  function removeSel() {
    const id = api.activeId();
    const rows = [...selKeys].map(splitKey).filter(([t]) => t === id).map(([, r]) => r);
    if (rows.length) api.onRemove(rows);
  }
  let hov = null;
  root.addEventListener('pointerover', (e) => {
    const el = e.target.closest('.lbl.full:not(.sel)'); // not on a selected label; the selection is drawn above it
    if (el === hov || !shape) return;
    hov = el;
    outline(el ? [el] : [], 'hov');
  });
  root.addEventListener('pointerleave', () => { hov = null; if (shape) outline([], 'hov'); hotDup?.classList.remove('dup-hot'); hotDup = null; });
  root.addEventListener('dblclick', (e) => {
    const el = e.target.closest('.lbl[data-k]');
    if (el) edit(el);
  });
  root.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.lbl');
    if (!el) return;
    e.preventDefault();
    const pos = +el.dataset.p;
    const { per, start } = L();
    const items = [];
    if (el.dataset.k) {
      if (!el.classList.contains('sel')) pick(el); // right-click inside a multi-selection keeps it
      const n = selKeys.size;
      items.push({ icon: 'rename', label: 'Format label…', kbd: 'Enter', run: () => { const e2 = lblAt(pos); if (e2) edit(e2); } },
        { icon: 'close', label: n > 1 ? `Don’t print these ${n} labels` : 'Don’t print this label', kbd: 'Del', run: removeSel });
      if (el.classList.contains('dup')) items.push({ icon: 'duplicate', label: 'Select duplicates', run: () => api.onDupPick(el.dataset.k) });
      items.push('-');
    }
    items.push({ icon: 'print', label: 'Start printing here', run: () => api.setStart(pos), disabled: pos >= per });
    if (start > 0) items.push({ icon: 'print', label: 'Start at first label', run: () => api.setStart(0) });
    showMenu(e.clientX, e.clientY, items);
  });
  root.addEventListener('keydown', (e) => {
    const { t } = L();
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -t.cols, ArrowDown: t.cols }[e.key];
    if (step) {
      e.preventDefault();
      const el = lblAt(cur + step);
      if (!el?.dataset.k) return;
      if (e.shiftKey && splitKey(el.dataset.k)[0] === api.activeId()) { if (anchor < 0) anchor = cur; pickMany(selectRange(cur + step, null), el); return; }
      cur += step; anchor = cur; pick(el);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      removeSel();
    } else if (e.key === 'Enter' || e.key === 'F2') {
      const el = lblAt(cur);
      if (el?.dataset.k) { e.preventDefault(); edit(el); }
    }
  });

  return { render, refresh, highlight, setDupRel, labelAt: lblAt, zoomTo, fit: fitScale, scale: () => s };
}
