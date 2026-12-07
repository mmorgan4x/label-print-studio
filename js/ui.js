// Small UI helpers: context menu, toasts, dialogs.
import { esc } from './model.js';
import { icon } from './icons.js';

let menuEl = null, subEl = null;
function closeSub() { if (subEl) { subEl.remove(); subEl = null; } }
export function closeMenu() {
  closeSub();
  if (menuEl) { menuEl.remove(); menuEl = null; }
}
// items: [{label, kbd, run, disabled, danger, ext, submenu: [items]}] or '-' for a separator.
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
    b.innerHTML = `${icons ? `<span class="mi-ico">${icon(it.icon)}</span>` : ''}<span class="mi-l">${esc(it.label)}</span>${it.kbd ? `<kbd>${esc(it.kbd)}</kbd>` : it.submenu ? '<span class="menu-chev">›</span>' : ext}`;
    if (it.submenu) {
      b.setAttribute('aria-haspopup', 'menu');
      const openSub = () => {
        if (subEl?.dataset.for === it.label) return;
        closeSub();
        subEl = buildMenu(it.submenu, true);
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
      b.addEventListener('click', () => { closeMenu(); it.run(); });
    }
    m.appendChild(b);
  });
  // Keep focus where it was (the grid), so clipboard commands still target it.
  m.addEventListener('mousedown', (e) => e.preventDefault());
  document.body.appendChild(m);
  return m;
}
document.addEventListener('mousedown', (e) => { if (menuEl && !menuEl.contains(e.target) && !subEl?.contains(e.target)) closeMenu(); }, true);
document.addEventListener('keydown', (e) => { if (menuEl && e.key === 'Escape') { closeMenu(); e.stopPropagation(); } }, true);
window.addEventListener('resize', closeMenu);
window.addEventListener('blur', closeMenu);

export function toast(msg, { action, run, ms = 4000 } = {}) {
  let box = document.querySelector('.toasts');
  if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.appendChild(box); }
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
export function openDialog({ title, body, buttons = [], wide = false, onReady, onClose }) {
  const dlg = document.createElement('dialog');
  dlg.className = `dlg${wide ? ' wide' : ''}`;
  dlg.innerHTML = `<form method="dialog">
    <header><h2>${esc(title)}</h2><button type="button" class="icon-btn dlg-x" aria-label="Close">✕</button></header>
    <div class="dlg-body">${body}</div>
    <footer>${buttons.map((b) => `<button class="btn${b.primary ? ' primary' : ''}${b.danger ? ' danger' : ''}" value="${esc(b.value)}"${(b.focus || (b.primary && !buttons.some((x) => x.focus))) ? ' autofocus' : ''}>${esc(b.label)}</button>`).join('')}</footer>
  </form>`;
  document.body.appendChild(dlg);
  dlg.querySelector('.dlg-x').addEventListener('click', () => dlg.close('cancel'));
  dlg.addEventListener('close', () => { onClose?.(dlg.returnValue, dlg); dlg.remove(); });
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
new MutationObserver((muts) => {
  for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.matches('input, textarea')) noAutofill(n); else tagFields(n); }
}).observe(document.documentElement, { childList: true, subtree: true });
