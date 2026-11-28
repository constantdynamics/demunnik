// Renders the Android launcher icon (adaptive icon foreground, PNG per density) from the same
// app icon as the PWA icons in public/, with the pre-installed Chromium. The background layer is
// @color/ic_launcher_background (#14161a); the same PNG serves as the monochrome (themed) layer.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { GLYPH } from './icon-svg.mjs';

const RES = new URL('../android/app/src/main/res/', import.meta.url);
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

// An adaptive icon layer is 108×108 dp; launchers show the middle 72 dp and never clip the
// middle 66 dp. The 512 grid of icon-512.png goes onto the middle 68 dp, which keeps every
// shape (including the round line caps) inside the 66 dp safe circle.
const VISIBLE = 68;
const OFFSET = (108 - VISIBLE) / 2;
const foreground = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">
<g transform="translate(${OFFSET} ${OFFSET}) scale(${VISIBLE / 512})">
${GLYPH}
</g></svg>`;

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [density, factor] of Object.entries(DENSITIES)) {
  const size = Math.round(108 * factor);
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${foreground.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`,
  );
  const dir = new URL(`mipmap-${density}/`, RES);
  mkdirSync(dir, { recursive: true });
  const png = await page.screenshot({
    clip: { x: 0, y: 0, width: size, height: size },
    omitBackground: true,
  });
  writeFileSync(new URL('ic_launcher_foreground.png', dir), png);
}
await browser.close();
console.log('android icons ok');
