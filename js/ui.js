// Small UI helpers: context menu, toasts, dialogs.
import { esc } from './model.js';

let menuEl = null;
export function closeMenu() {
  if (menuEl) { menuEl.remove(); menuEl = null; }
}
// items: [{label, kbd, run, disabled}] or '-' for a separator.
export function showMenu(x, y, items) {
  closeMenu();
  const m = document.createElement('div');
  m.className = 'menu';
  m.setAttribute('role', 'menu');
  items.forEach((it) => {
    if (it === '-') { m.insertAdjacentHTML('beforeend', '<div class="menu-sep"></div>'); return; }
    const b = document.createElement('button');
    b.className = 'menu-item';
    b.disabled = !!it.disabled;
    const ext = it.ext ? '<svg class="ext" viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>' : '';
    b.innerHTML = `<span>${esc(it.label)}</span>${it.kbd ? `<kbd>${esc(it.kbd)}</kbd>` : ext}`;
    b.addEventListener('click', () => { closeMenu(); it.run(); });
    m.appendChild(b);
  });
  // Keep focus where it was (the grid), so clipboard commands still target it.
  m.addEventListener('mousedown', (e) => e.preventDefault());
  document.body.appendChild(m);
  const r = m.getBoundingClientRect();
  m.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
  m.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
  menuEl = m;
}
document.addEventListener('mousedown', (e) => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }, true);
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
    <footer>${buttons.map((b) => `<button class="btn${b.primary ? ' primary' : ''}" value="${esc(b.value)}"${b.primary ? ' autofocus' : ''}>${esc(b.label)}</button>`).join('')}</footer>
  </form>`;
  document.body.appendChild(dlg);
  dlg.querySelector('.dlg-x').addEventListener('click', () => dlg.close('cancel'));
  dlg.addEventListener('close', () => { onClose?.(dlg.returnValue, dlg); dlg.remove(); });
  onReady?.(dlg);
  dlg.showModal();
  return dlg;
}
