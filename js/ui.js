// Small UI helpers: context menu, toasts, dialogs.
import { esc } from './model.js';
import { icon } from './icons.js';

let menuEl = null, subEl = null;
// Menus opened from a modal dialog must live inside it (modal dialogs sit above everything else).
const menuHost = () => document.querySelector('dialog[open]') || document.body;
function closeSub() { if (subEl) { subEl.remove(); subEl = null; } }
export function closeMenu() {
  closeSub();
  if (menuEl) { menuEl.remove(); menuEl = null; }
}
// Color palettes, shared by the cell Fill color submenu and the label Text color button.
// Standard colors: one column per hue (red, orange, yellow, green, teal, blue, purple, gray), lighter row on top.
export const FILL_COLORS = [
  ['#fde2e2', 'Light red'], ['#fde9d9', 'Light orange'], ['#fff2cc', 'Light yellow'], ['#e2efda', 'Light green'],
  ['#dbf1f7', 'Light teal'], ['#ddebf7', 'Light blue'], ['#ece4f4', 'Light purple'], ['#f2f2f2', 'Light gray'],
  ['#f8b4b4', 'Red'], ['#f8cbad', 'Orange'], ['#ffe699', 'Yellow'], ['#c6e0b4', 'Green'],
  ['#b4e2ef', 'Teal'], ['#bdd7ee', 'Blue'], ['#d4c4e8', 'Purple'], ['#d9d9d9', 'Gray'],
];
export const TEXT_COLORS = [
  ['#ff0000', 'Red'], ['#ed7d31', 'Orange'], ['#ffc000', 'Gold'], ['#00b050', 'Green'],
  ['#00b0f0', 'Teal'], ['#0070c0', 'Blue'], ['#7030a0', 'Purple'], ['#7f7f7f', 'Gray'],
  ['#c00000', 'Dark red'], ['#c55a11', 'Dark orange'], ['#bf8f00', 'Dark gold'], ['#375623', 'Dark green'],
  ['#0b6e8a', 'Dark teal'], ['#002060', 'Dark blue'], ['#3f1f5f', 'Dark purple'], ['#000000', 'Black'],
];
const HEX = /^#[0-9a-f]{6}$/i;
const hsv2hex = (h, s, v) => {
  const f = (n) => { const k = (n + h / 60) % 6; return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return `#${[f(5), f(3), f(1)].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
};
const hex2hsv = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  const h = d ? 60 * (mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) : 0;
  return [(h + 360) % 360, mx ? d / mx : 0, mx];
};
// opts: { colors: [[hex, name]], value, onPick(hex|null), none: 'No fill' (adds a row that picks null) }
// Two tabs: preset swatches, and Custom (saturation/brightness square, hue slider, hex field).
function buildPalette(opts) {
  const el = document.createElement('div');
  el.className = 'pal';
  const v = (opts.value || '').toLowerCase();
  const isPreset = !v || opts.colors.some(([c]) => c === v);
  el.innerHTML = `<div class="pal-tabs" role="tablist"><button role="tab" data-t="sw">Standard</button><button role="tab" data-t="cu">Custom</button></div>
    <div class="pal-pane" data-p="sw">` +
    (opts.none ? `<button class="btn sm pal-none${!v ? ' cur' : ''}" data-c=""><span class="pal-sw none"></span>${esc(opts.none)}</button>` : '') +
    `<div class="pal-grid">${opts.colors.map(([c, n]) => `<button class="pal-sw${c === v ? ' cur' : ''}" data-c="${c}" title="${esc(n)}" aria-label="${esc(n)}" style="background:${c}"></button>`).join('')}</div></div>
    <div class="pal-pane" data-p="cu">
      <div class="pal-sv"><span class="pal-dot"></span></div>
      <input type="range" class="pal-hue" min="0" max="359" aria-label="Hue">
      <div class="pal-row"><span class="pal-prev"></span><input class="pal-hex" maxlength="7" spellcheck="false" aria-label="Hex color"><button class="btn sm primary pal-ok">Apply</button></div>
    </div>`;
  const show = (t) => {
    el.querySelectorAll('.pal-tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === t)));
    el.querySelectorAll('.pal-pane').forEach((p) => { p.hidden = p.dataset.p !== t; });
  };
  show(isPreset ? 'sw' : 'cu');
  el.querySelector('.pal-tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.t); });
  el.querySelector('[data-p="sw"]').addEventListener('click', (e) => {
    const sw = e.target.closest('[data-c]');
    if (sw) { closeMenu(); opts.onPick(sw.dataset.c || null); }
  });
  // Custom picker
  let [h, s, b] = hex2hsv(HEX.test(v) ? v : '#0f6cbd');
  const sv = el.querySelector('.pal-sv'), dot = el.querySelector('.pal-dot'), hue = el.querySelector('.pal-hue');
  const hexIn = el.querySelector('.pal-hex'), prev = el.querySelector('.pal-prev');
  const draw = (fromHex) => {
    const hex = hsv2hex(h, s, b);
    sv.style.setProperty('--hue', `hsl(${h} 100% 50%)`);
    dot.style.left = `${s * 100}%`;
    dot.style.top = `${(1 - b) * 100}%`;
    hue.value = String(Math.round(h));
    prev.style.background = hex;
    if (!fromHex) hexIn.value = hex;
  };
  draw();
  const pickAt = (e) => {
    const r = sv.getBoundingClientRect();
    s = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    b = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    draw();
  };
  sv.addEventListener('pointerdown', (e) => { sv.setPointerCapture(e.pointerId); pickAt(e); sv.onpointermove = pickAt; });
  sv.addEventListener('pointerup', () => { sv.onpointermove = null; });
  hue.addEventListener('input', () => { h = +hue.value; draw(); });
  hexIn.addEventListener('input', () => {
    let t = hexIn.value.trim();
    if (!t.startsWith('#')) t = `#${t}`;
    if (HEX.test(t)) { [h, s, b] = hex2hsv(t.toLowerCase()); draw(true); }
  });
  const apply = () => { closeMenu(); opts.onPick(hsv2hex(h, s, b)); };
  el.querySelector('.pal-ok').addEventListener('click', apply);
  hexIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
  return el;
}
// Menus keep focus where it was (the grid), except in the palette's own fields.
const keepFocus = (e) => { if (!e.target.matches('input')) e.preventDefault(); };
// A palette as a dropdown under a button.
export function showPalette(anchor, opts) {
  closeMenu();
  menuEl = document.createElement('div');
  menuEl.className = 'menu pal-menu';
  menuEl.appendChild(buildPalette(opts));
  menuEl.addEventListener('mousedown', keepFocus);
  menuHost().appendChild(menuEl);
  const r = anchor.getBoundingClientRect();
  place(menuEl, r.left, r.bottom + 4);
}
// items: [{label, kbd, run, disabled, danger, ext, submenu: [items], palette: {see buildPalette}}] or '-' for a separator.
// opts.right: x is the menu's right edge (for menus under right-aligned buttons).
export function showMenu(x, y, items, opts = {}) {
  closeMenu();
  menuEl = buildMenu(items);
  place(menuEl, opts.right ? x - menuEl.getBoundingClientRect().width : x, y);
}
function place(m, x, y) {
  const r = m.getBoundingClientRect();
  m.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
  m.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
}
function buildMenu(items, isSub) {
  const m = document.createElement('div');
  m.className = 'menu';
  m.setAttribute('role', 'menu');
  const icons = items.some((it) => it.icon);
  items.forEach((it) => {
    if (it === '-') { m.insertAdjacentHTML('beforeend', '<div class="menu-sep"></div>'); return; }
    const b = document.createElement('button');
    b.className = `menu-item${it.danger ? ' danger' : ''}`;
    b.disabled = !!it.disabled;
    const ext = it.ext ? '<svg class="ext" viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>' : '';
    b.innerHTML = `${icons ? `<span class="mi-ico${it.icon === 'check' ? ' ck' : ''}">${icon(it.icon)}</span>` : ''}<span class="mi-l">${esc(it.label)}</span>${it.kbd ? `<kbd>${esc(it.kbd)}</kbd>` : it.submenu || it.palette ? '<span class="menu-chev">›</span>' : ext}${it.alt ? `<span class="mi-alt${it.alt.disabled ? ' off' : ''}" title="${esc(it.alt.title)}">${icon(it.alt.icon)}</span>` : ''}`;
    if (it.submenu || it.palette) {
      b.setAttribute('aria-haspopup', 'menu');
      const openSub = () => {
        if (subEl?.dataset.for === it.label) return;
        closeSub();
        if (it.palette) {
          subEl = document.createElement('div');
          subEl.className = 'menu pal-menu';
          subEl.appendChild(buildPalette(it.palette));
          subEl.addEventListener('mousedown', keepFocus);
          menuHost().appendChild(subEl);
        } else subEl = buildMenu(it.submenu, true);
        subEl.dataset.for = it.label;
        const br = b.getBoundingClientRect(), mr = m.getBoundingClientRect(), w = subEl.getBoundingClientRect().width;
        place(subEl, mr.right + w + 4 < innerWidth ? mr.right - 2 : mr.left - w + 2, br.top - 5);
        m.querySelectorAll('.menu-item.open').forEach((x) => x.classList.remove('open'));
        b.classList.add('open');
      };
      b.addEventListener('mouseenter', openSub);
      b.addEventListener('click', openSub);
    } else {
      if (!isSub) b.addEventListener('mouseenter', () => { closeSub(); m.querySelectorAll('.menu-item.open').forEach((x) => x.classList.remove('open')); });
      b.addEventListener('click', (e) => {
        const alt = it.alt && e.target.closest('.mi-alt');
        if (alt && it.alt.disabled) return;
        closeMenu();
        if (alt) it.alt.run(e); else it.run(e);
      });
    }
    m.appendChild(b);
  });
  // Keep focus where it was (the grid), so clipboard commands still target it.
  m.addEventListener('mousedown', (e) => e.preventDefault());
  menuHost().appendChild(m);
  return m;
}
document.addEventListener('mousedown', (e) => { if (menuEl && !menuEl.contains(e.target) && !subEl?.contains(e.target)) closeMenu(); }, true);
document.addEventListener('keydown', (e) => { if (menuEl && e.key === 'Escape') { closeMenu(); e.stopPropagation(); } }, true);
window.addEventListener('resize', closeMenu);
window.addEventListener('blur', closeMenu);

export function toast(msg, { action, run, ms = 4000 } = {}) {
  let box = document.querySelector('.toasts');
  if (!box) { box = document.createElement('div'); box.className = 'toasts'; box.popover = 'manual'; document.body.appendChild(box); }
  // Toasts live in the top layer (popover), re-shown each time so they sit above any open modal dialog and its backdrop.
  // An open modal makes the rest of the page inert, so the box moves into it (and back out when it closes).
  const host = document.querySelector('dialog[open]') || document.body;
  if (box.parentElement !== host) host.appendChild(box);
  if (box.showPopover) { if (box.matches(':popover-open')) box.hidePopover(); box.showPopover(); }
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<span>${esc(msg)}</span>`;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action;
    b.addEventListener('click', () => { t.remove(); run(); });
    t.appendChild(b);
  }
  const x = document.createElement('button');
  x.className = 'toast-x';
  x.setAttribute('aria-label', 'Dismiss');
  x.innerHTML = icon('close');
  x.addEventListener('click', () => t.remove());
  t.appendChild(x);
  box.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

// A modal <dialog>. body: HTML string. Returns {dlg, close}. Resolves via onClose(result).
export function openDialog({ title, body, buttons = [], wide = false, width, onReady, onClose }) {
  const dlg = document.createElement('dialog');
  dlg.className = `dlg${wide ? ' wide' : ''}`;
  if (width) dlg.style.width = `min(${width}px, 94vw)`;
  dlg.innerHTML = `<form method="dialog">
    <header><h2>${esc(title)}</h2><button type="button" class="icon-btn dlg-x" aria-label="Close">✕</button></header>
    <div class="dlg-body">${body}</div>
    <footer>${buttons.map((b) => `<button class="btn${b.primary ? ' primary' : ''}${b.danger ? ' danger' : ''}" value="${esc(b.value)}"${(b.focus || (b.primary && !buttons.some((x) => x.focus))) ? ' autofocus' : ''}>${esc(b.label)}</button>`).join('')}</footer>
  </form>`;
  document.body.appendChild(dlg);
  dlg.querySelector('.dlg-x').addEventListener('click', () => dlg.close('cancel'));
  dlg.addEventListener('close', () => {
    onClose?.(dlg.returnValue, dlg);
    const box = dlg.querySelector(':scope > .toasts'); // keep toasts that are still showing
    if (box) { document.body.appendChild(box); if (box.showPopover && !box.matches(':popover-open')) box.showPopover(); }
    dlg.remove();
  });
  onReady?.(dlg);
  dlg.showModal();
  return dlg;
}

// Dropdown with two-line options. items: [{value, main, sub, group}]. Keyboard: arrows, Enter, Esc, type-ahead free.
export function createPicker(root, { items, label, onChange }) {
  root.classList.add('picker');
  root.innerHTML = `<button type="button" class="picker-btn" aria-haspopup="listbox" aria-label="${esc(label)}">
      <span class="p-ico"></span><span class="p-main"></span><span class="p-sub"></span>
      <svg class="p-caret" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button>`;
  const btn = root.querySelector('button');
  let value = items[0]?.value;
  let list = null, active = -1;

  function setValue(v) {
    value = v;
    const it = items.find((x) => x.value === v && !x.action) || items[0];
    btn.querySelector('.p-main').textContent = it.main;
    btn.querySelector('.p-sub').textContent = it.sub;
    btn.querySelector('.p-ico').innerHTML = it.icon || ''; // icon: trusted SVG markup from the app
    btn.classList.toggle('has-ico', !!it.icon);
  }
  function close(refocus) {
    if (!list) return;
    list.remove();
    list = null;
    btn.setAttribute('aria-expanded', 'false');
    if (refocus) btn.focus();
  }
  function mark() {
    list.querySelectorAll('.p-item').forEach((el, i) => el.classList.toggle('active', i === active));
    list.querySelector('.p-item.active')?.scrollIntoView({ block: 'nearest' });
  }
  function choose(i) {
    const it = items[i];
    close(true);
    if (it?.action) { it.action(); return; }
    if (it && it.value !== value) { setValue(it.value); onChange(it.value); }
  }
  function open() {
    if (list) { close(); return; }
    list = document.createElement('div');
    list.className = 'picker-list';
    list.setAttribute('role', 'listbox');
    let h = '', group = null;
    items.forEach((it, i) => {
      if (it.group !== group) { group = it.group; h += `<div class="p-group">${esc(group)}</div>`; }
      h += `<div class="p-item${it.value === value && !it.action ? ' cur' : ''}${it.action ? ' act' : ''}${it.icon ? ' has-ico' : ''}" role="option" data-i="${i}" aria-selected="${it.value === value}">
        ${it.icon ? `<span class="p-ico">${it.icon}</span>` : ''}<span class="p-main">${esc(it.main)}</span>${it.sub ? `<span class="p-sub">${esc(it.sub)}</span>` : ''}</div>`;
    });
    list.innerHTML = h;
    document.body.appendChild(list);
    const r = btn.getBoundingClientRect();
    list.style.minWidth = `${r.width}px`;
    list.style.left = `${Math.min(r.left, innerWidth - list.offsetWidth - 8)}px`;
    list.style.top = `${r.bottom + 4}px`;
    list.style.maxHeight = `${innerHeight - r.bottom - 16}px`;
    active = items.findIndex((x) => x.value === value);
    mark();
    btn.setAttribute('aria-expanded', 'true');
    list.addEventListener('mousedown', (e) => e.preventDefault());
    list.addEventListener('click', (e) => { const el = e.target.closest('.p-item'); if (el) choose(+el.dataset.i); });
    list.addEventListener('mousemove', (e) => { const el = e.target.closest('.p-item'); if (el && +el.dataset.i !== active) { active = +el.dataset.i; mark(); } });
  }
  btn.addEventListener('click', open);
  btn.addEventListener('keydown', (e) => {
    const k = e.key;
    if (!list) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(k)) { e.preventDefault(); open(); }
      return;
    }
    if (k === 'Escape' || k === 'Tab') { close(k === 'Escape'); if (k === 'Escape') e.preventDefault(); }
    else if (k === 'ArrowDown') { e.preventDefault(); active = Math.min(items.length - 1, active + 1); mark(); }
    else if (k === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); mark(); }
    else if (k === 'Home' || k === 'End') { e.preventDefault(); active = k === 'Home' ? 0 : items.length - 1; mark(); }
    else if (k === 'Enter' || k === ' ') { e.preventDefault(); choose(active); }
  });
  btn.addEventListener('blur', () => close());
  window.addEventListener('resize', () => close());
  return { setValue, setItems(next) { items = next; setValue(value); }, get value() { return value; } };
}

// Number inputs with always-visible step arrows (hold to repeat). Native spinners are hidden in CSS.
export function enhanceNumbers(root = document) {
  root.querySelectorAll('input[type="number"]:not([data-st])').forEach((inp) => {
    inp.dataset.st = '1';
    const w = document.createElement('span');
    w.className = 'nstep';
    inp.replaceWith(w);
    w.appendChild(inp);
    w.insertAdjacentHTML('beforeend', `<span class="st">
      <button type="button" tabindex="-1" data-d="1" aria-label="Increase"><svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg></button>
      <button type="button" tabindex="-1" data-d="-1" aria-label="Decrease"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button></span>`);
    const step = (d) => {
      if (inp.disabled) return;
      if (d > 0) inp.stepUp(); else inp.stepDown();
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    };
    w.querySelectorAll('.st button').forEach((b) => b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const d = +b.dataset.d;
      step(d);
      let t = setTimeout(function rep() { step(d); t = setTimeout(rep, 60); }, 400);
      const stop = () => {
        clearTimeout(t);
        inp.dispatchEvent(new Event('change', { bubbles: true }));
        window.removeEventListener('pointerup', stop);
      };
      window.addEventListener('pointerup', stop);
    }));
  });
}

// Keep password managers and browser autofill out of the app's fields (grid editor, popovers, dialogs).
// Bitwarden: data-bwignore, 1Password: data-1p-ignore, LastPass: data-lpignore, Dashlane: data-form-type.
function noAutofill(el) {
  if (el.dataset.af) return;
  el.dataset.af = '1';
  el.setAttribute('autocomplete', 'off');
  el.setAttribute('data-bwignore', 'true');
  el.setAttribute('data-1p-ignore', 'true');
  el.setAttribute('data-lpignore', 'true');
  el.setAttribute('data-form-type', 'other');
}
const tagFields = (root) => root.querySelectorAll?.('input:not([type="checkbox"]):not([type="range"]):not([type="file"]), textarea').forEach(noAutofill);
tagFields(document);

// Every <select> gets the app's own dropdown: a button showing the choice and a menu like the others.
// The native select stays (hidden) as the source of truth, so existing code keeps using .value and 'change'.
const selDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
function enhanceSelect(sel) {
  if (sel.dataset.enhanced) return;
  sel.dataset.enhanced = '1';
  sel.classList.add('sel-native');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sel-btn';
  btn.setAttribute('aria-haspopup', 'menu');
  if (sel.getAttribute('aria-label')) btn.setAttribute('aria-label', sel.getAttribute('aria-label'));
  btn.innerHTML = '<span class="sel-v"></span><svg class="p-caret" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>';
  sel.after(btn);
  const update = () => {
    btn.querySelector('.sel-v').textContent = sel.selectedOptions[0]?.textContent ?? '';
    btn.disabled = sel.disabled;
  };
  const choose = (v) => {
    if (v === sel.value) return;
    selDesc.set.call(sel, v);
    update();
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  };
  // Code that sets .value directly still updates the button.
  Object.defineProperty(sel, 'value', { configurable: true, get() { return selDesc.get.call(this); }, set(v) { selDesc.set.call(this, v); update(); } });
  new MutationObserver(update).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  btn.addEventListener('click', () => {
    const r = btn.getBoundingClientRect();
    showMenu(r.left, r.bottom + 4, [...sel.options].map((o) => ({ icon: o.value === sel.value ? 'check' : 'none', label: o.textContent, disabled: o.disabled, run: () => choose(o.value) })));
    if (menuEl) menuEl.style.minWidth = `${r.width}px`;
  });
  btn.addEventListener('keydown', (e) => {
    const opts = [...sel.options].filter((o) => !o.disabled);
    const i = opts.findIndex((o) => o.value === sel.value);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = opts[Math.min(opts.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (n) choose(n.value);
    }
  });
  update();
}
const enhanceSelects = (root) => root.querySelectorAll?.('select').forEach(enhanceSelect);
enhanceSelects(document);
new MutationObserver((muts) => {
  for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) {
    if (n.matches('input, textarea')) noAutofill(n); else tagFields(n);
    if (n.matches('select')) enhanceSelect(n); else enhanceSelects(n);
  }
}).observe(document.documentElement, { childList: true, subtree: true });
