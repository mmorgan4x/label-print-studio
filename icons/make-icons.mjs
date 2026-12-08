// App icons: a blue label (Fluent blue) with two white lines, the same drawing as the tab icon and the top bar logo.
// Run from the scratchpad test kit (needs cdp.mjs and headless Chrome on port 9333).
import { open } from './cdp.mjs';
import { writeFileSync } from 'node:fs';
const R = 'C:/git/label-print-studio/icons/';
const BLUE = '#0f6cbd';
const lines = (fill) => `<rect x="8" y="12" width="12" height="2.5" rx="1.2" fill="${fill}"/><rect x="8" y="17" width="16" height="2.5" rx="1.2" fill="${fill}"/>`;
const label = `<rect x="3" y="6" width="26" height="20" rx="4" fill="${BLUE}"/>${lines('#fff')}`;
const svg = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${inner}</svg>`;
const icon = svg(label);
// Full-bleed variants (maskable: content inside the 80% safe zone; apple: iOS rounds the corners itself).
const full = (k) => svg(`<rect width="32" height="32" fill="${BLUE}"/><g transform="translate(16 16) scale(${k}) translate(-16 -16)">${lines('#fff')}</g>`);
writeFileSync(R + 'icon.svg', icon + '\n');
const jobs = [['icon-192.png', 192, icon], ['icon-512.png', 512, icon], ['maskable-512.png', 512, full(1)], ['apple-touch-icon.png', 180, full(1.2)]];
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
