import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Strict Content-Security-Policy, only in the production build (the dev server
 * needs inline scripts and a websocket for hot reload). Everything comes from
 * our own origin: no fonts, models or scripts from elsewhere.
 */
function contentSecurityPolicy(): Plugin {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self' blob: data:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'demunnik-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`,
      );
    },
  };
}

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/**
 * Two builds from one source:
 * - `vite build` (mode production) → dist/: the PWA for GitHub Pages, with service worker.
 * - `vite build --mode apk` → dist-apk/: the web assets for the Android shell (android/).
 *   No service worker, no web manifest, no update prompt: the APK itself is the update.
 */
export default defineConfig(({ mode }) => {
  const apk = mode === 'apk';
  return {
    base: './',
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    worker: { format: 'es' },
    build: {
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 900,
      outDir: apk ? 'dist-apk' : 'dist',
    },
    plugins: [
      react(),
      tailwindcss(),
      contentSecurityPolicy(),
      VitePWA({
        // In the APK build the plugin stays loaded (virtual:pwa-register must resolve) but
        // emits nothing: no sw.js, no workbox, no manifest link.
        disable: apk,
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
        manifest: {
          name: 'De Munnik — tweede stem leren zingen',
          short_name: 'De Munnik',
          description: 'Leer een tweede stem zingen bij je eigen lievelingsliedjes.',
          lang: 'nl',
          dir: 'ltr',
          start_url: './',
          scope: './',
          display: 'standalone',
          orientation: 'any',
          background_color: '#14161a',
          theme_color: '#14161a',
          categories: ['music', 'education'],
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            {
              src: 'icon-maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,woff2,webmanifest}'],
          navigateFallback: 'index.html',
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        },
        devOptions: { enabled: false },
      }),
    ],
  };
});
