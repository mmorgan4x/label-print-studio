// Font menu: Recently used + Common in the main list, and "More fonts ›" opening a
// submenu of installed fonts (with a filter box). Each font name is shown in its own font.
import { esc, fontStack, FONTS } from './model.js';

// True if the font is installed here: text in it measures differently from the generic fallbacks.
let mctx;
export function fontAvailable(name) {
  const fam = FONTS[name] ? FONTS[name].split(',')[0].replace(/"/g, '').trim() : name;
  mctx ||= document.createElement('canvas').getContext('2d');
  const sample = 'mmmmmmmmmmlli1WQ@#&';
  return ['monospace', 'serif', 'sans-serif'].some((g) => {
    mctx.font = `40px ${g}`;
    const base = mctx.measureText(sample).width;
    mctx.font = `40px "${fam.replace(/"/g, '')}", ${g}`;
    return mctx.measureText(sample).width !== base;
  });
}

// opts: { recent(), common, installed(), value(), onPick(f), loadInstalled(): Promise<bool>, typeName() }
export function createFontPicker(root, opts) {
  root.classList.add('fpick');
  root.innerHTML = `<button type="button" class="fp-btn" aria-haspopup="menu" aria-label="Font"><span class="fp-val"></span>
    <svg class="p-caret" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button>`;
  const btn = root.querySelector('button');
  let menu = null, sub = null;
  let items = [], active = -1; // main list
  let subItems = [], subActive = -1;

  function refresh() {
    const v = opts.value();
    const el = btn.querySelector('.fp-val');
    el.textContent = v;
    el.style.fontFamily = fontStack(v);
    const ok = fontAvailable(v);
    btn.classList.toggle('missing', !ok);
    btn.title = ok ? '' : `“${v}” isn’t installed on this computer. Labels will print in Arial.`;
  }

  const itemHTML = (f, i, cls = 'fp-item') => `<div class="${cls}${f === opts.value() ? ' cur' : ''}" data-i="${i}" role="menuitem" style="font-family:${esc(fontStack(f))}">${esc(f)}</div>`;

  function close(refocus) {
    closeSub();
    if (!menu) return;
    menu.remove();
    menu = null;
    btn.setAttribute('aria-expanded', 'false');
    if (refocus) btn.focus();
  }
  function closeSub() {
    io?.disconnect();
    io = null;
    if (!sub) return;
    sub.remove();
    sub = null;
    menu?.querySelector('.fp-more')?.classList.remove('open');
  }

  function open() {
    if (menu) { close(); return; }
    const recent = opts.recent();
    const common = opts.common;
    items = [];
    let h = '';
    if (recent.length) {
      h += '<div class="p-group">Recently used</div>';
      for (const f of recent) { h += itemHTML(f, items.length); items.push(f); }
      h += '<div class="menu-sep"></div>';
    }
    h += '<div class="p-group">Common</div>';
    for (const f of common) { h += itemHTML(f, items.length); items.push(f); }
    h += `<div class="menu-sep"></div><div class="fp-item fp-more" data-i="${items.length}" role="menuitem" aria-haspopup="menu">More fonts<span class="fp-chev">›</span></div>`;
    items.push('__more');
    menu = document.createElement('div');
    menu.className = 'picker-list fp-list';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = h;
    document.body.appendChild(menu);
    const r = btn.getBoundingClientRect();
    menu.style.minWidth = `${Math.max(r.width, 200)}px`;
    menu.style.left = `${Math.min(r.left, innerWidth - menu.offsetWidth - 8)}px`;
    menu.style.top = `${r.bottom + 4}px`;
    menu.style.maxHeight = `${innerHeight - r.bottom - 16}px`;
    btn.setAttribute('aria-expanded', 'true');
    active = Math.max(0, items.indexOf(opts.value()));
    mark();
    menu.addEventListener('mousedown', (e) => e.preventDefault());
    menu.addEventListener('click', (e) => {
      const el = e.target.closest('.fp-item');
      if (!el) return;
      const i = +el.dataset.i;
      if (items[i] === '__more') openSub(); else pick(items[i]);
    });
    let hoverT = 0;
    menu.addEventListener('mousemove', (e) => {
      const el = e.target.closest('.fp-item');
      if (!el || +el.dataset.i === active) return;
      active = +el.dataset.i;
      mark(false);
      clearTimeout(hoverT);
      if (items[active] === '__more') hoverT = setTimeout(openSub, 150);
      else hoverT = setTimeout(closeSub, 250);
    });
  }
  function mark(scroll = true) {
    menu.querySelectorAll('.fp-item').forEach((el) => el.classList.toggle('active', +el.dataset.i === active));
    if (scroll) menu.querySelector('.fp-item.active')?.scrollIntoView({ block: 'nearest' });
  }
  function pick(f) {
    close(true);
    if (f && f !== opts.value()) opts.onPick(f);
  }

  function openSub(focusFilter = false) {
    if (!menu) return;
    if (sub) { if (focusFilter) sub.querySelector('input')?.focus(); return; }
    const anchor = menu.querySelector('.fp-more');
    anchor.classList.add('open');
    sub = document.createElement('div');
    sub.className = 'picker-list fp-sub';
    sub.setAttribute('role', 'menu');
    document.body.appendChild(sub);
    sub.addEventListener('mousedown', (e) => { if (!e.target.matches('input')) e.preventDefault(); });
    drawSub();
    if (focusFilter) sub.querySelector('input')?.focus();
  }
  // Next to "More fonts", kept inside the window.
  function placeSub() {
    if (!sub || !menu) return;
    const a = menu.querySelector('.fp-more').getBoundingClientRect(), m = menu.getBoundingClientRect();
    const w = sub.offsetWidth;
    sub.style.left = `${m.right + w + 4 < innerWidth ? m.right + 2 : Math.max(8, m.left - w - 2)}px`;
    sub.style.top = `${Math.max(8, Math.min(a.top - 6, innerHeight - sub.offsetHeight - 8))}px`;
  }
  function drawSub(filter = '') {
    const installed = opts.installed();
    if (!installed.length) {
      subItems = [];
      sub.innerHTML = `<div class="p-group">Installed fonts</div>
        <div class="fp-item fp-act" data-a="load" role="menuitem">Show installed fonts…</div>
        <div class="fp-item fp-act" data-a="type" role="menuitem">Type a font name…</div>
        <p class="fp-note muted small">Chrome and Edge can list the fonts on this computer after you allow it.</p>`;
      placeSub();
      sub.onclick = async (e) => {
        const el = e.target.closest('.fp-act');
        if (!el) return;
        if (el.dataset.a === 'type') { close(); opts.typeName(); return; }
        el.textContent = 'Loading…';
        const ok = await opts.loadInstalled();
        if (ok && sub) drawSub(); else close();
      };
      return;
    }
    const f = filter.trim().toLowerCase();
    subItems = installed.filter((x) => !f || x.toLowerCase().includes(f));
    subActive = Math.min(Math.max(0, subActive), subItems.length - 1);
    // Names get their own font only when scrolled into view (see lazyFonts), so opening is instant.
    const list = subItems.slice(0, 400).map((x, i) => `<div class="fp-item fp-sitem${x === opts.value() ? ' cur' : ''}" data-i="${i}" data-f="${esc(fontStack(x))}" role="menuitem">${esc(x)}</div>`).join('') || '<p class="fp-note muted small">No matching fonts</p>';
    if (!sub.querySelector('input')) {
      sub.innerHTML = `<div class="fp-fwrap"><input class="fp-filter" placeholder="Filter ${installed.length} fonts" spellcheck="false" aria-label="Filter fonts"></div>
        <div class="menu-sep"></div>
        <div class="fp-scroll">${list}</div>
        <div class="menu-sep"></div><div class="fp-item fp-act" data-a="refresh" role="menuitem">Refresh installed fonts</div>`;
      const inp = sub.querySelector('input');
      inp.addEventListener('input', () => { subActive = 0; drawSub(inp.value); });
      inp.addEventListener('keydown', subKeys);
      sub.onclick = async (e) => {
        const it = e.target.closest('.fp-sitem');
        if (it) { pick(subItems[+it.dataset.i]); return; }
        const act = e.target.closest('.fp-act');
        if (act?.dataset.a === 'refresh') { act.textContent = 'Loading…'; await opts.loadInstalled(); if (sub) { sub.innerHTML = ''; drawSub(); } }
      };
      sub.addEventListener('mousemove', (e) => {
        const it = e.target.closest('.fp-sitem');
        if (it && +it.dataset.i !== subActive) { subActive = +it.dataset.i; markSub(false); }
      });
    } else sub.querySelector('.fp-scroll').innerHTML = list;
    if (!filter) placeSub();
    lazyFonts();
    markSub();
  }
  let io = null;
  function lazyFonts() {
    const box = sub?.querySelector('.fp-scroll');
    if (!box) return;
    io?.disconnect();
    io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.style.fontFamily = e.target.dataset.f;
        io.unobserve(e.target);
      }
    }, { root: box, rootMargin: '200px 0px' });
    box.querySelectorAll('.fp-sitem[data-f]').forEach((el) => io.observe(el));
  }
  function markSub(scroll = true) {
    if (!sub) return;
    sub.querySelectorAll('.fp-sitem').forEach((el) => el.classList.toggle('active', +el.dataset.i === subActive));
    if (scroll) sub.querySelector('.fp-sitem.active')?.scrollIntoView({ block: 'nearest' });
  }
  function subKeys(e) {
    const k = e.key;
    if (k === 'ArrowDown') { e.preventDefault(); subActive = Math.min(subItems.length - 1, subActive + 1); markSub(); }
    else if (k === 'ArrowUp') { e.preventDefault(); subActive = Math.max(0, subActive - 1); markSub(); }
    else if (k === 'Enter') { e.preventDefault(); if (subItems[subActive]) pick(subItems[subActive]); }
    else if (k === 'Escape' || (k === 'ArrowLeft' && !e.target.value)) { e.preventDefault(); closeSub(); btn.focus(); }
  }

  btn.addEventListener('click', open);
  btn.addEventListener('keydown', (e) => {
    const k = e.key;
    if (!menu) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(k)) { e.preventDefault(); open(); }
      return;
    }
    if (k === 'Escape') { e.preventDefault(); if (sub) closeSub(); else close(true); }
    else if (k === 'Tab') close();
    else if (k === 'ArrowDown') { e.preventDefault(); active = Math.min(items.length - 1, active + 1); mark(); }
    else if (k === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); mark(); }
    else if (k === 'ArrowRight' && items[active] === '__more') { e.preventDefault(); openSub(true); }
    else if (k === 'ArrowLeft') { e.preventDefault(); closeSub(); }
    else if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      if (items[active] === '__more') openSub(true); else pick(items[active]);
    }
  });
  document.addEventListener('mousedown', (e) => {
    if (!menu) return;
    if (root.contains(e.target) || menu.contains(e.target) || sub?.contains(e.target)) return;
    close();
  }, true);
  window.addEventListener('resize', () => close());
  return { refresh };
}
