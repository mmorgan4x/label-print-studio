// Label format modal: edit the template ("{First Name} {Last Name}" …), pick where copies come
// from, and preview it like Word's mail merge (sample contact or real rows, ◀ ▶).
import { openDialog } from './ui.js';
import { esc, fontStack, isEmptyRow, labelHTML, sheetStyle, sheetThumb } from './model.js';
import { renderLines, tokensOf, resolveToken, roleOf, colOfRole, CANON, SAMPLE, DEFAULT_TEMPLATE } from './fields.js';

const OPTIONAL = new Set(['company', 'street2']);
export const PRESETS = {
  'Standard address': DEFAULT_TEMPLATE,
  'Name and address': '{First Name} {Last Name}\n{Street}\n{Street 2}\n{City}, {State} {ZIP}',
  'Family name': 'The {Last Name} Family\n{Street}\n{Street 2}\n{City}, {State} {ZIP}',
  'Name only': '{First Name} {Last Name}',
};

// A one-row tab holding the sample contact under the standard column names.
function sampleTab() {
  const cols = Object.keys(SAMPLE).map((role) => ({ id: `s-${role}`, name: CANON[role] }));
  const cells = Object.fromEntries(Object.entries(SAMPLE).map(([role, v]) => [`s-${role}`, v]));
  return { id: 'sample', cols, rows: [{ id: 'sample', print: true, cells }], colWidths: {} };
}

// Fields the template uses that a tab can't fill (optional ones like Company are ignored).
export function missingFields(template, tabs) {
  const out = [];
  for (const tab of tabs) {
    if (!tab.rows.some((r) => !isEmptyRow(r))) continue;
    const miss = [];
    for (const tok of new Set(tokensOf(template))) {
      const role = roleOf(tok);
      if (role && OPTIONAL.has(role)) continue;
      if (resolveToken(tab, tok).col) continue;
      // Covered by a fallback (Name from First/Last, City/State/ZIP from a combined column)?
      if (role === 'first' && colOfRole(tab, 'full')) continue;
      if (role === 'last' && (colOfRole(tab, 'full') || colOfRole(tab, 'first'))) continue;
      if (role === 'full' && colOfRole(tab, 'first')) continue;
      if (['city', 'state', 'zip'].includes(role) && colOfRole(tab, 'cityline')) continue;
      miss.push(tok);
    }
    if (miss.length) out.push({ tab, fields: miss });
  }
  return out;
}

// opts: { out (label settings), tabs (in scope), sheet (label template), onSave({format, copies}) }
// start: { tabId, r } opens the preview on that contact instead of the sample.
export function openFormat({ out, tabs, sheet, onSave, start }) {
  let format = out.format;
  let copies = out.copies;
  // Records to preview: the sample first, then every included contact.
  const records = [{ tab: sampleTab(), row: null, label: 'Sample contact' }];
  for (const tab of tabs) tab.rows.forEach((row, i) => { if (row.print !== false && !isEmptyRow(row)) records.push({ tab, row, label: `${tab.name} · row ${i + 1}` }); });
  records[0].row = records[0].tab.rows[0];
  let rec = start ? Math.max(0, records.findIndex((x) => x.tab.id === start.tabId && x.row === x.tab.rows[start.r])) : 0;

  // Field list: every column name in scope, then standard names not present.
  const names = [];
  const seen = new Set();
  for (const tab of tabs) for (const c of tab.cols) { const k = c.name.toLowerCase(); if (c.name && !seen.has(k)) { seen.add(k); names.push(c.name); } }
  for (const role of ['first', 'last', 'full', 'company', 'street', 'street2', 'city', 'state', 'zip']) {
    const n = CANON[role];
    if (!names.some((x) => roleOf(x) === role)) names.push(n);
  }
  const allCols = [...seen].length ? names.filter((n) => seen.has(n.toLowerCase())) : [];

  openDialog({
    title: 'Label format',
    wide: true,
    body: `<div class="fm">
      <div class="fm-left">
        <div class="fm-bar">
          <span class="muted small">Start from</span>
          <select class="fm-preset"><option value="">Choose…</option>${Object.keys(PRESETS).map((k) => `<option>${esc(k)}</option>`).join('')}</select>
          <span class="spacer"></span>
          <label class="fm-copies small"><span class="muted">Copies from</span>
            <select class="fm-cp"><option value="auto">Automatic (a “Copies” column)</option><option value="">None, 1 each</option>${allCols.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select></label>
        </div>
        <div class="fm-ed"><div class="fm-hl" aria-hidden="true"></div><textarea class="fm-ta" spellcheck="false" aria-label="Label template"></textarea></div>
        <p class="muted small fm-help">Type text, or click a field to insert it. Lines whose fields are empty are left out, and stray commas are tidied.</p>
        <div class="fm-fields">${names.map((n) => `<button type="button" class="fm-chip${seen.has(n.toLowerCase()) ? '' : ' std'}" data-f="${esc(n)}" title="${seen.has(n.toLowerCase()) ? 'Column in your sheet' : 'Standard field (matched to similar column names)'}">${esc(n)}</button>`).join('')}</div>
        <div class="fm-warn"></div>
      </div>
      <div class="fm-right">
        <div class="fm-nav"><button type="button" class="icon-btn fm-prev" aria-label="Previous record"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button>
          <span class="fm-rec small"></span>
          <button type="button" class="icon-btn fm-next" aria-label="Next record"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></button></div>
        <div class="fm-prevbox"><div class="fm-label lbl"></div></div>
        <div class="fm-dim"></div>
      </div>
    </div>`,
    buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Save format', value: 'ok', primary: true }],
    onReady(dlg) {
      const q = (s) => dlg.querySelector(s);
      const ta = q('.fm-ta'), hl = q('.fm-hl');
      ta.value = format;
      q('.fm-cp').value = copies || '';
      if (q('.fm-cp').value !== (copies || '')) q('.fm-cp').value = 'auto';
      dlg.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); });
      const known = (tok) => tabs.some((t) => resolveToken(t, tok).col) || roleOf(tok);
      function drawHL() {
        // Same text as the textarea, with {fields} drawn as chips behind it.
        hl.innerHTML = esc(ta.value).replace(/\{([^{}]+)\}/g, (m, t) => `<mark class="${known(t.trim()) ? '' : 'bad'}">${m}</mark>`) + '\n';
        hl.scrollTop = ta.scrollTop;
      }
      function drawPreview() {
        const r = records[rec];
        const lines = renderLines(r.tab, r.row, format);
        const s = Math.min(300 / (sheet.label.w * 96), 190 / (sheet.label.h * 96));
        const box = q('.fm-label');
        box.setAttribute('style', `${sheetStyle(out.style, sheet)};transform:scale(${s});transform-origin:0 0;position:absolute;left:0;top:0`);
        box.innerHTML = labelHTML(lines, out.style, sheet) || '<span class="fm-empty">(empty)</span>';
        const pb = q('.fm-prevbox');
        pb.style.width = `${sheet.label.w * 96 * s}px`;
        pb.style.height = `${sheet.label.h * 96 * s}px`;
        q('.fm-rec').textContent = rec === 0 ? 'Sample contact' : `${rec} of ${records.length - 1} · ${r.label}`;
        q('.fm-prev').disabled = rec === 0;
        q('.fm-next').disabled = rec === records.length - 1;
        q('.fm-dim').innerHTML = `${sheetThumb(sheet)}<span class="p-main">${esc(sheet.brand)}</span><span class="p-sub">${esc(`${sheet.size} · ${sheet.count}`)}</span>`;
      }
      function drawWarn() {
        const miss = missingFields(format, tabs);
        q('.fm-warn').innerHTML = miss.length
          ? `<div class="fm-w">⚠ ${miss.map((m) => `<b>${esc(m.tab.name)}</b> has no column for ${m.fields.map((f) => `{${esc(f)}}`).join(', ')}`).join('<br>⚠ ')}. Rename a column in that tab or change the template.</div>`
          : '';
      }
      const all = () => { drawHL(); drawPreview(); drawWarn(); };
      ta.addEventListener('input', () => { format = ta.value; all(); });
      ta.addEventListener('scroll', () => { hl.scrollTop = ta.scrollTop; });
      q('.fm-fields').addEventListener('click', (e) => {
        const b = e.target.closest('.fm-chip');
        if (!b) return;
        const ins = `{${b.dataset.f}}`;
        const { selectionStart: a, selectionEnd: z } = ta;
        ta.setRangeText(ins, a, z, 'end');
        ta.focus();
        format = ta.value;
        all();
      });
      q('.fm-preset').addEventListener('change', (e) => {
        if (!e.target.value) return;
        ta.value = format = PRESETS[e.target.value];
        e.target.value = '';
        all();
      });
      q('.fm-cp').addEventListener('change', (e) => { copies = e.target.value; });
      q('.fm-prev').addEventListener('click', () => { rec = Math.max(0, rec - 1); drawPreview(); });
      q('.fm-next').addEventListener('click', () => { rec = Math.min(records.length - 1, rec + 1); drawPreview(); });
      all();
      setTimeout(() => ta.focus(), 0);
    },
    onClose(v) {
      if (v === 'ok') onSave({ format: format.replace(/\r/g, ''), copies });
    },
  });
}
