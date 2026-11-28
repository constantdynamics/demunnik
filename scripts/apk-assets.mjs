// Copies the APK web build (dist-apk/, from `npm run build:apk`) into the Android shell's
// assets (android/app/src/main/assets/www/). Refuses a build that is not the APK build.
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../dist-apk/', import.meta.url));
const dest = fileURLToPath(new URL('../android/app/src/main/assets/www/', import.meta.url));

function fail(msg) {
  console.error(`apk:assets: ${msg}`);
  process.exit(1);
}

if (!existsSync(`${src}index.html`))
  fail('dist-apk/index.html ontbreekt; draai eerst npm run build:apk');
// The APK has no service worker: a sw.js here means this is the PWA build, not the APK build.
if (existsSync(`${src}sw.js`))
  fail('dist-apk bevat sw.js; dit is niet de APK-build (vite build --mode apk)');
const assets = existsSync(`${src}assets`) ? readdirSync(`${src}assets`) : [];
for (const part of ['pitch.worker', 'capture.worklet']) {
  if (!assets.some((f) => f.startsWith(part) && f.endsWith('.js')))
    fail(`${part}*.js ontbreekt in dist-apk/assets`);
}

rmSync(dest, { recursive: true, force: true });
cpSync(src, dest, { recursive: true });
console.log(`apk:assets: dist-apk → ${dest}`);
