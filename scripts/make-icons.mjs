// Renders the app icons (PNG) from an inline SVG with the pre-installed Chromium.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { iconSvg as svg } from './icon-svg.mjs';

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
