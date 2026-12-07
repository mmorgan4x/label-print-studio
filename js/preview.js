// Live sheet preview (screen) and the printable pages built from the same layout.
import { layout, cellPos, labelHTML, sheetStyle } from './model.js';
import { showMenu } from './ui.js';

function sheetCells(tab, page, { preview, test }) {
  const L = layout(tab);
  const { t, per, labels, start } = L;
  const cache = new Map();
  let h = '';
  for (let i = 0; i < per; i++) {
    const pos = page * per + i;
    const li = pos - start;
    const { x, y } = cellPos(t, i);
    const st = `left:${x}in;top:${y}in`;
    if (test) { h += `<div class="lbl test" style="${st}"></div>`; continue; }
    if (pos < start) { if (preview) h += `<div class="lbl used" data-p="${pos}" style="${st}"></div>`; continue; }
    if (li < labels.length) {
      const r = labels[li];
      if (!cache.has(r)) cache.set(r, labelHTML(tab.rows[r], tab.style, t));
      h += `<div class="lbl full" data-p="${pos}" data-r="${r}" style="${st}">${cache.get(r)}</div>`;
    } else if (preview) h += `<div class="lbl empty" data-p="${pos}" style="${st}"></div>`;
  }
  return h;
}

export function printHTML(tab, test) {
  const { t, sheets } = layout(tab);
  const pages = test ? 1 : sheets;
  let h = '';
  for (let p = 0; p < pages; p++) {
    h += `<div class="pp" style="width:${t.page.w}in;height:${t.page.h}in;${sheetStyle(tab.style, t)}">${sheetCells(tab, p, { test })}</div>`;
  }
  return h;
}

export function createPreview(root, api) {
  root.tabIndex = 0;
  let sig = '';
  let byRow = new Map();
  let selSet = new Set();
  let cur = -1; // focused label position

  // Zoom: api.getZoom() is 'fit' (fit page width) or a scale where 1 = actual size.
  let s = 1;
  function fitScale() {
    const { t } = layout(api.tab());
    const z = api.getZoom();
    s = z === 'fit' ? Math.max(0.1, Math.min(4, (root.clientWidth - 40) / (t.page.w * 96))) : z;
    root.style.setProperty('--s', s.toFixed(4));
    api.onScale?.(s);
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
    const tab = api.tab();
    const L = layout(tab);
    const { t, sheets, labels, start } = L;
    sig = `${labels.join(',')}|${start}|${t.id}`;
    root.style.setProperty('--pw', `${t.page.w}in`);
    root.style.setProperty('--ph', `${t.page.h}in`);
    let h = '';
    for (let p = 0; p < sheets; p++) {
      h += `<div class="pv-page"><div class="pv-cap">Sheet ${p + 1} of ${sheets}</div>
        <div class="pv-sw"><div class="sheet" style="${sheetStyle(tab.style, t)}">${sheetCells(tab, p, { preview: true })}</div></div></div>`;
    }
    const top = root.scrollTop;
    root.innerHTML = h;
    root.scrollTop = top;
    byRow = new Map();
    root.querySelectorAll('.lbl[data-r]').forEach((el) => {
      const r = +el.dataset.r;
      if (!byRow.has(r)) byRow.set(r, []);
      byRow.get(r).push(el);
    });
    fitScale();
    highlight(selSet, false);
  }

  function refresh(changed) {
    const tab = api.tab();
    const L = layout(tab);
    if (!changed || `${L.labels.join(',')}|${L.start}|${L.t.id}` !== sig) { render(); return; }
    for (const r of changed) {
      const els = byRow.get(r);
      if (!els) continue;
      const html = labelHTML(tab.rows[r], tab.style, L.t);
      for (const el of els) el.innerHTML = html;
    }
  }

  function highlight(set, scroll = true) {
    root.querySelectorAll('.lbl.sel').forEach((el) => el.classList.remove('sel'));
    selSet = set;
    let first = null;
    for (const r of set) for (const el of byRow.get(r) || []) {
      el.classList.add('sel');
      if (!first || +el.dataset.p < +first.dataset.p) first = el;
    }
    if (first) cur = +first.dataset.p;
    if (scroll && first) {
      const a = root.getBoundingClientRect(), b = first.getBoundingClientRect();
      if (b.top < a.top || b.bottom > a.bottom) first.scrollIntoView({ block: 'center' });
    }
  }

  const lblAt = (pos) => root.querySelector(`.lbl[data-p="${pos}"]`);

  root.addEventListener('click', (e) => {
    const el = e.target.closest('.lbl');
    if (!el) return;
    root.focus({ preventScroll: true });
    cur = +el.dataset.p;
    if (el.dataset.r != null) api.onPick(+el.dataset.r);
  });
  root.addEventListener('dblclick', (e) => {
    const el = e.target.closest('.lbl[data-r]');
    if (el) api.onEdit(+el.dataset.r, el);
  });
  root.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.lbl');
    if (!el) return;
    e.preventDefault();
    const pos = +el.dataset.p;
    const { per, start } = layout(api.tab());
    const items = [];
    if (el.dataset.r != null) {
      const r = +el.dataset.r;
      api.onPick(r);
      items.push({ label: 'Edit label…', kbd: 'Enter', run: () => api.onEdit(r, el) }, '-');
    }
    items.push({ label: 'Start printing here', run: () => api.setStart(pos), disabled: pos >= per });
    if (start > 0) items.push({ label: 'Start at first label', run: () => api.setStart(0) });
    showMenu(e.clientX, e.clientY, items);
  });
  root.addEventListener('keydown', (e) => {
    const { t } = layout(api.tab());
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -t.cols, ArrowDown: t.cols }[e.key];
    if (step) {
      e.preventDefault();
      const el = lblAt(cur + step);
      if (el?.dataset.r != null) { cur += step; api.onPick(+el.dataset.r); }
    } else if (e.key === 'Enter' || e.key === 'F2') {
      const el = lblAt(cur);
      if (el?.dataset.r != null) { e.preventDefault(); api.onEdit(+el.dataset.r, el); }
    }
  });

  return { render, refresh, highlight, labelAt: lblAt, zoomTo, fit: fitScale, scale: () => s };
}
