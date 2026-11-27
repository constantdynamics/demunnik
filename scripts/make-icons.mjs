// Renders the app icons (PNG) from an inline SVG with the pre-installed Chromium.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const svg = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<rect width="512" height="512" fill="#14161a"/>
<g transform="translate(${pad} ${pad}) scale(${(512 - 2 * pad) / 512})">
<rect x="70" y="150" width="250" height="64" rx="32" fill="#7c8594"/>
<rect x="190" y="290" width="250" height="64" rx="32" fill="#f5a524"/>
<path d="M70 380 C 170 380, 200 322, 270 322 S 390 322, 442 322" fill="none" stroke="#38d6f5" stroke-width="30" stroke-linecap="round"/>
</g></svg>`;

const browser = await chromium.launch();
const page = await browser.newPage();
async function render(file, size, pad) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0">${svg(pad).replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`,
  );
  writeFileSync(file, await page.screenshot({ clip: { x: 0, y: 0, width: size, height: size } }));
}
await render('public/icon-192.png', 192, 0);
await render('public/icon-512.png', 512, 0);
await render('public/icon-maskable-512.png', 512, 70);
await render('public/apple-touch-icon.png', 180, 10);
await browser.close();
console.log('icons ok');
