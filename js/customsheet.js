// Custom label sheet dialog: basic size/grid, with advanced margins, pitch, padding and corners.
import { openDialog, enhanceNumbers } from './ui.js';
import { esc } from './model.js';

const PAGES = { letter: { w: 8.5, h: 11, name: 'Letter (8½ × 11 in)' }, legal: { w: 8.5, h: 14, name: 'Legal (8½ × 14 in)' }, a4: { w: 210 / 25.4, h: 297 / 25.4, name: 'A4 (210 × 297 mm)' } };
const MM = 25.4;

// "2 5/8", "2-5/8", "5/8", "2.625" -> number
function parseNum(s) {
  s = String(s).trim().replace(/″|"|in$|mm$/g, '').trim();
  const m = s.match(/^(\d+(?:\.\d+)?)?(?:[\s-]+)?(?:(\d+)\/(\d+))?$/);
  if (!m || (!m[1] && !m[2])) return NaN;
  return (m[1] ? parseFloat(m[1]) : 0) + (m[2] ? +m[2] / +m[3] : 0);
}
const round = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;

// Fills top/left/pitch from size, grid and gaps, centered on the page.
function autoLayout(c) {
  const usedW = c.cols * c.w + (c.cols - 1) * c.gapX;
  const usedH = c.rows * c.h + (c.rows - 1) * c.gapY;
  return { ...c, left: (c.page.w - usedW) / 2, top: (c.page.h - usedH) / 2 };
}

// from: an existing template (prefill). Resolves via onSave(sheet) / onDelete().
export function openCustomSheet({ from, existing, onSave, onDelete }) {
  const src = existing || from;
  const pageKey = Object.keys(PAGES).find((k) => Math.abs(PAGES[k].w - src.page.w) < 0.01 && Math.abs(PAGES[k].h - src.page.h) < 0.01) || 'letter';
  const c = {
    name: existing ? existing.brand : '',
    page: PAGES[pageKey], pageKey,
    w: src.label.w, h: src.label.h, cols: src.cols, rows: src.rows,
    gapX: Math.max(0, src.pitchX - src.label.w), gapY: Math.max(0, src.pitchY - src.label.h),
    top: src.top, left: src.left, radius: src.label.r ?? 0.07, padX: src.pad.x, padY: src.pad.y,
    center: !existing || existing.centered !== false,
    unit: 'in',
  };

  const field = (k, label, opts = '') => `<label class="cs-f"><span>${label}</span><input data-k="${k}" ${opts} spellcheck="false" autocomplete="off"></label>`;
  openDialog({
    title: existing ? 'Edit custom label sheet' : 'Custom label sheet',
    wide: true,
    body: `<div class="cs">
      <div class="cs-form">
        <div class="cs-row">${field('name', 'Name', 'placeholder="e.g. My 2×3 labels"')}
          <label class="cs-f"><span>Units</span><div class="seg text" data-unit><button type="button" data-v="in">in</button><button type="button" data-v="mm">mm</button></div></label></div>
        <div class="cs-row"><label class="cs-f"><span>Page</span><select data-k="pageKey">${Object.entries(PAGES).map(([k, p]) => `<option value="${k}">${esc(p.name)}</option>`).join('')}</select></label></div>
        <div class="cs-row">${field('w', 'Label width', 'inputmode="decimal"')}${field('h', 'Label height', 'inputmode="decimal"')}</div>
        <div class="cs-row">${field('cols', 'Columns', 'type="number" min="1" max="20"')}${field('rows', 'Rows', 'type="number" min="1" max="60"')}</div>
        <div class="cs-row">${field('gapX', 'Gap between columns', 'inputmode="decimal"')}${field('gapY', 'Gap between rows', 'inputmode="decimal"')}</div>
        <details class="cs-adv"${existing && existing.centered === false ? ' open' : ''}><summary>Advanced</summary>
          <label class="chk"><input type="checkbox" data-k="center"> Center labels on the page</label>
          <div class="cs-row">${field('top', 'Top margin', 'inputmode="decimal"')}${field('left', 'Left margin', 'inputmode="decimal"')}</div>
          <div class="cs-row">${field('padX', 'Text inset, sides', 'inputmode="decimal"')}${field('padY', 'Text inset, top/bottom', 'inputmode="decimal"')}</div>
          <div class="cs-row">${field('radius', 'Corner radius (preview only)', 'inputmode="decimal"')}</div>
          <p class="muted small">Sizes accept decimals or fractions, e.g. <code>2 5/8</code>. Margins are measured from the top-left corner of the page to the first label.</p>
        </details>
      </div>
      <div class="cs-side"><div class="cs-prev"></div><p class="cs-msg small"></p></div>
    </div>`,
    buttons: [...(existing ? [{ label: 'Delete', value: 'delete' }] : []), { label: 'Cancel', value: 'cancel' }, { label: 'Save sheet', value: 'ok', primary: true }],
    onReady(dlg) {
      const q = (s) => dlg.querySelector(s);
      enhanceNumbers(dlg);
      // Enter in a field must not submit the form (the first button may be Delete).
      dlg.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) e.preventDefault(); });
      const LEN = ['w', 'h', 'gapX', 'gapY', 'top', 'left', 'padX', 'padY', 'radius'];
      const show = (v) => String(round(c.unit === 'mm' ? v * MM : v, c.unit === 'mm' ? 2 : 4));
      function fill() {
        for (const k of LEN) q(`[data-k="${k}"]`).value = show(c[k]);
        q('[data-k="name"]').value = c.name;
        q('[data-k="cols"]').value = c.cols;
        q('[data-k="rows"]').value = c.rows;
        q('[data-k="pageKey"]').value = c.pageKey;
        q('[data-k="center"]').checked = c.center;
        dlg.querySelectorAll('[data-unit] button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === c.unit)));
        syncCenter();
      }
      function syncCenter() {
        if (c.center) Object.assign(c, autoLayout(c));
        for (const k of ['top', 'left']) {
          const inp = q(`[data-k="${k}"]`);
          inp.disabled = c.center;
          if (c.center) inp.value = show(c[k]);
        }
        draw();
      }
      function problems() {
        const out = [];
        if (!(c.w > 0 && c.h > 0)) out.push('Enter a label width and height.');
        if (!(c.cols >= 1 && c.rows >= 1)) out.push('Columns and rows must be at least 1.');
        const right = c.left + c.cols * c.w + (c.cols - 1) * c.gapX;
        const bottom = c.top + c.rows * c.h + (c.rows - 1) * c.gapY;
        if (c.left < -0.001 || c.top < -0.001 || right > c.page.w + 0.001 || bottom > c.page.h + 0.001) out.push('The labels don’t fit on the page. Make them smaller, use fewer rows or columns, or reduce the gaps or margins.');
        if (c.padX * 2 >= c.w || c.padY * 2 >= c.h) out.push('The text inset is larger than the label.');
        return out;
      }
      function draw() {
        const W = 220, s = W / c.page.w, H = c.page.h * s;
        let r = '';
        if (c.w > 0 && c.h > 0 && c.cols >= 1 && c.rows >= 1 && c.cols * c.rows <= 2000) {
          for (let y = 0; y < c.rows; y++) for (let x = 0; x < c.cols; x++) {
            r += `<rect x="${(c.left + x * (c.w + c.gapX)) * s}" y="${(c.top + y * (c.h + c.gapY)) * s}" width="${c.w * s}" height="${c.h * s}" rx="${Math.min(c.radius, c.w / 2, c.h / 2) * s}"/>`;
          }
        }
        q('.cs-prev').innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect class="pg" x="0" y="0" width="${W}" height="${H}"/>${r}</svg>`;
        const p = problems();
        const n = c.cols * c.rows;
        q('.cs-msg').innerHTML = p.length ? `<span class="bad">${esc(p[0])}</span>` : `<span class="muted">${n} label${n === 1 ? '' : 's'} per sheet</span>`;
        dlg.querySelector('footer .primary').disabled = p.length > 0;
      }
      dlg.addEventListener('input', (e) => {
        const k = e.target.dataset.k;
        if (!k) return;
        if (k === 'name') { c.name = e.target.value; return; }
        if (k === 'cols' || k === 'rows') { c[k] = Math.max(0, parseInt(e.target.value, 10) || 0); syncCenter(); return; }
        if (LEN.includes(k)) {
          const v = parseNum(e.target.value);
          e.target.classList.toggle('bad', Number.isNaN(v));
          if (Number.isNaN(v)) return;
          c[k] = c.unit === 'mm' ? v / MM : v;
          syncCenter();
        }
      });
      dlg.addEventListener('change', (e) => {
        const k = e.target.dataset.k;
        if (k === 'pageKey') { c.pageKey = e.target.value; c.page = PAGES[c.pageKey]; syncCenter(); }
        if (k === 'center') { c.center = e.target.checked; syncCenter(); }
      });
      dlg.querySelector('[data-unit]').addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (b) { c.unit = b.dataset.v; fill(); }
      });
      fill();
    },
    onClose(v) {
      if (v === 'delete') { onDelete?.(); return; }
      if (v !== 'ok') return;
      const fmt = (x) => `${round(x, 3)}″`;
      const n = c.cols * c.rows;
      onSave({
        id: existing ? existing.id : `custom-${Date.now().toString(36)}`,
        brand: c.name.trim() || `Custom ${fmt(c.w)} × ${fmt(c.h)}`,
        size: `${fmt(c.h)} × ${fmt(c.w)}`, count: `${n} per sheet`, use: 'Custom',
        page: { w: c.page.w, h: c.page.h }, label: { w: c.w, h: c.h, r: c.radius },
        cols: c.cols, rows: c.rows, top: c.top, left: c.left,
        pitchX: c.w + c.gapX, pitchY: c.h + c.gapY, pad: { x: c.padX, y: c.padY },
        centered: c.center, custom: true,
      });
    },
  });
}
