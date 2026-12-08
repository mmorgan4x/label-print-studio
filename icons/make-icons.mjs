// Renders the app icons from one design (Fluent blue rounded square, white label card, two blue lines).
// Run from the scratchpad test kit (needs cdp.mjs and headless Chrome on port 9333).
import { open } from './cdp.mjs';
import { writeFileSync } from 'node:fs';
const R = 'C:/git/label-print-studio/icons/';
const S = 'C:/Users/mmorg/AppData/Local/Temp/claude/s/495415341351/scratchpad/';
const BLUE = '#0f6cbd';
const card = (k = 1) => `<g transform="translate(256 256) scale(${k}) translate(-256 -256)"><rect x="112" y="148" width="288" height="216" rx="34" fill="#fff"/><rect x="152" y="206" width="132" height="30" rx="15" fill="${BLUE}"/><rect x="152" y="266" width="200" height="30" rx="15" fill="${BLUE}"/></g>`;
const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${inner}</svg>`;
const icon = svg(`<rect x="10" y="10" width="492" height="492" rx="110" fill="${BLUE}"/>${card()}`);
const full = (k) => svg(`<rect width="512" height="512" fill="${BLUE}"/>${card(k)}`);
writeFileSync(R + 'icon.svg', icon + '\n'); // source of the PNGs (icons/make-icons.mjs renders them)
const jobs = [['icon-192.png', 192, icon], ['icon-512.png', 512, icon], ['maskable-512.png', 512, full(0.8)], ['apple-touch-icon.png', 180, full(1)]];
const p = await open(9333, 'about:blank', { width: 512, height: 512 });
await p.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
for (const [name, size, s] of jobs) {
  await p.send('Emulation.setDeviceMetricsOverride', { width: size, height: size, deviceScaleFactor: 1, mobile: false });
  const html = `<html><body style="margin:0;background:transparent">${s.replace('<svg ', `<svg width="${size}" height="${size}" style="display:block" `)}</body></html>`;
  await p.send('Page.navigate', { url: 'data:text/html;base64,' + Buffer.from(html).toString('base64') });
  await new Promise((r) => setTimeout(r, 400));
  await p.shot(R + name, { x: 0, y: 0, width: size, height: size });
  console.log(name);
}
process.exit(0);
