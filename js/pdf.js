// Labels as a PDF, made in the browser with no library (D32). The printable pages (printHTML) are laid out
// off screen; each label is drawn on a canvas at 600 dpi with the browser's own fonts (so it looks exactly
// like the preview and print), stored as a compressed image, with invisible Helvetica text on top so the
// PDF can be searched and copied (like a scanned "searchable PDF"). The file asks viewers to print at
// actual size (PrintScaling /None).

const DPI = 600;
const PX = 96; // CSS px per inch
const enc = new TextEncoder();

// WinAnsiEncoding (the built-in Helvetica's character set): Latin-1, plus these in 0x80-0x9F.
const WIN = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e,
  '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
const winChar = (ch) => { const c = ch.codePointAt(0); return WIN[ch] ? ch : (c >= 32 && c < 127) || (c >= 160 && c < 256) ? ch : '?'; };
const winCode = (ch) => WIN[ch] ?? ch.codePointAt(0);
// A PDF literal string, ASCII only: ( ) \ escaped, other bytes as octal.
const pdfStr = (s) => '(' + [...s].map((ch) => {
  const b = winCode(ch);
  return ch === '(' || ch === ')' || ch === '\\' ? '\\' + ch : b < 127 ? ch : '\\' + b.toString(8).padStart(3, '0');
}).join('') + ')';
const n2 = (v) => +v.toFixed(2);

async function deflate(bytes) {
  const cs = new CompressionStream('deflate'); // zlib format, which is what /FlateDecode reads
  const out = new Response(new Blob([bytes]).stream().pipeThrough(cs));
  return new Uint8Array(await out.arrayBuffer());
}

// html: printHTML(...) output (one .pp div per page). Returns a Blob.
export async function labelsPDF(html, { onProgress } = {}) {
  const stage = document.createElement('div');
  stage.className = 'pdf-stage';
  stage.innerHTML = html;
  document.body.appendChild(stage);
  try {
    await document.fonts.ready;
    const pages = [...stage.querySelectorAll('.pp')];
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const meas = document.createElement('canvas').getContext('2d');
    meas.font = '1000px Arial'; // Arial has Helvetica's widths: used to stretch the invisible text over the drawn text
    const images = []; // {x0, y0 (pt from the label corner), w, h (px), rgb (null: black), data}
    const byLabel = new Map(); // same label text (copies) -> one image
    const out = [];
    let done = 0;
    const total = pages.reduce((n, p) => n + p.querySelectorAll('.lbl.full').length, 0);
    for (const pg of pages) {
      const pr = pg.getBoundingClientRect();
      const W = pr.width / PX * 72, H = pr.height / PX * 72; // points
      const page = { W, H, draws: [], texts: [] };
      for (const lbl of pg.querySelectorAll('.lbl.full')) {
        const lr = lbl.getBoundingClientRect();
        const lines = [];
        for (const ln of lbl.querySelectorAll('.ln')) {
          const text = ln.textContent;
          if (!text) continue;
          const cs = getComputedStyle(ln);
          // Baseline from a zero-size inline-block probe (its top sits on the baseline); text start from a Range.
          const probe = document.createElement('span');
          probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
          ln.appendChild(probe);
          const base = probe.getBoundingClientRect().top;
          probe.remove();
          const rg = document.createRange();
          rg.selectNodeContents(ln);
          const tr = rg.getBoundingClientRect();
          const box = ln.getBoundingClientRect();
          lines.push({ text, x: tr.left - lr.left, w: tr.width, base: base - lr.top, clip: box, color: cs.color,
            // the area this line can ink, in label px: its text, cut to its own box and the label (both clip)
            ax1: Math.max(0, tr.left - lr.left, box.left - lr.left) - 1, ax2: Math.min(lr.width, tr.right - lr.left, box.right - lr.left) + 1,
            ay1: Math.max(0, box.top - lr.top), ay2: Math.min(lr.height, box.bottom - lr.top),
            font: `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, size: parseFloat(cs.fontSize) });
        }
        if (!lines.length) continue;
        const key = lbl.innerHTML + '|' + lines.map((l) => `${n2(l.x)},${n2(l.base)}`).join(';');
        let img = byLabel.get(key);
        if (img == null) {
          // Only the text area is drawn (smaller and faster than the whole label), on a pixel grid anchored at the
          // label's corner, so positions are exact.
          const k = DPI / PX;
          const x0 = Math.max(0, Math.floor(Math.min(...lines.map((l) => l.ax1)) * k)), y0 = Math.max(0, Math.floor(Math.min(...lines.map((l) => l.ay1)) * k));
          const x1 = Math.ceil(Math.max(...lines.map((l) => l.ax2)) * k), y1 = Math.ceil(Math.max(...lines.map((l) => l.ay2)) * k);
          const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
          canvas.width = w; canvas.height = h;
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, w, h);
          ctx.setTransform(k, 0, 0, k, -x0, -y0); // CSS px of this label -> canvas px
          // Drawn in black; a colored label gets a 16-color palette from white to its color, so every image is
          // 4 bits per pixel (colored text would otherwise triple the file).
          const rgb = (lines[0].color.match(/\d+(\.\d+)?/g) || [0, 0, 0]).slice(0, 3).map(Number);
          for (const l of lines) {
            ctx.save();
            const cx1 = Math.max(0, l.clip.left - lr.left), cy1 = Math.max(0, l.clip.top - lr.top);
            ctx.beginPath();
            ctx.rect(cx1, cy1, Math.min(lr.width, l.clip.right - lr.left) - cx1, Math.min(lr.height, l.clip.bottom - lr.top) - cy1);
            ctx.clip();
            ctx.font = l.font;
            ctx.fillStyle = '#000';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'alphabetic';
            ctx.fillText(l.text, l.x, l.base);
            ctx.restore();
          }
          const px = ctx.getImageData(0, 0, w, h).data;
          // 4 bits per pixel (16 shades): looks the same as 8 at 600 dpi, half the data.
          const row = Math.ceil(w / 2), raw = new Uint8Array(row * h);
          for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
            const v = (px[(r * w + c) * 4] + 8) / 17 | 0; // 0-255 -> 0-15, rounded
            raw[r * row + (c >> 1)] |= (c & 1) ? v : v << 4;
          }
          img = images.length;
          images.push({ x0: x0 / DPI * 72, y0: y0 / DPI * 72, w, h, rgb: rgb.every((v) => v === 0) ? null : rgb, data: await deflate(raw) });
          byLabel.set(key, img);
        }
        const x = (lr.left - pr.left) / PX * 72, y = (lr.top - pr.top) / PX * 72;
        const im = images[img], iw = im.w / DPI * 72, ih = im.h / DPI * 72;
        page.draws.push({ img, x: x + im.x0, y: H - y - im.y0 - ih, w: iw, h: ih });
        for (const l of lines) {
          const s = [...l.text].map(winChar).join('');
          const size = l.size * 0.75; // px -> pt
          const hw = meas.measureText(s).width / 1000 * size; // the invisible text's own width
          // Only the part inside the label is visible; stretch the text over the drawn line (min 1%).
          page.texts.push({ s, size, x: x + l.x * 0.75, y: H - (y + l.base * 0.75), tz: hw > 0 ? Math.max(1, 100 * (l.w * 0.75) / hw) : 100 });
        }
        onProgress?.(++done, total);
      }
      out.push(page);
    }
    return writePDF(out, images);
  } finally {
    stage.remove();
  }
}

// Black text: plain gray. Colored: index v (0 = full ink, 15 = paper) -> the mix of the color and white.
function space(rgb) {
  if (!rgb) return '/DeviceGray';
  let hex = '';
  for (let v = 0; v < 16; v++) for (const c of rgb) hex += Math.round(c + (255 - c) * v / 15).toString(16).padStart(2, '0');
  return `[/Indexed /DeviceRGB 15 <${hex}>]`;
}

// Minimal PDF 1.4 writer: catalog, pages, one Helvetica font, image XObjects, content streams, xref.
function writePDF(pages, images) {
  const chunks = [];
  let len = 0;
  const offsets = [];
  const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); len += b.length; };
  const obj = (id, body, stream) => {
    offsets[id] = len;
    put(`${id} 0 obj\n${body}\n`);
    if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); }
    put('endobj\n');
  };
  // Ids: 1 catalog, 2 pages, 3 font, then images, then (page, content) pairs.
  const imgId = (i) => 4 + i;
  const pageId = (p) => 4 + images.length + p * 2;
  put('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>');
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, p) => `${pageId(p)} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  images.forEach((im, i) => obj(imgId(i), `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace ${space(im.rgb)} /BitsPerComponent 4 /Filter /FlateDecode /Length ${im.data.length} >>`, im.data));
  pages.forEach((pg, p) => {
    const used = [...new Set(pg.draws.map((d) => d.img))];
    let c = pg.draws.map((d) => `q ${n2(d.w)} 0 0 ${n2(d.h)} ${n2(d.x)} ${n2(d.y)} cm /Im${d.img} Do Q`).join('\n');
    if (pg.texts.length) c += '\nBT 3 Tr\n' + pg.texts.map((t) => `/F1 ${n2(t.size)} Tf ${n2(t.tz)} Tz 1 0 0 1 ${n2(t.x)} ${n2(t.y)} Tm ${pdfStr(t.s)} Tj`).join('\n') + '\nET';
    const content = enc.encode(c);
    obj(pageId(p), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n2(pg.W)} ${n2(pg.H)}] /Resources << /Font << /F1 3 0 R >> /XObject << ${used.map((i) => `/Im${i} ${imgId(i)} 0 R`).join(' ')} >> >> /Contents ${pageId(p) + 1} 0 R >>`);
    obj(pageId(p) + 1, `<< /Length ${content.length} >>`, content);
  });
  const n = 4 + images.length + pages.length * 2;
  const xref = len;
  put(`xref\n0 ${n}\n0000000000 65535 f \n`);
  for (let i = 1; i < n; i++) put(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}
