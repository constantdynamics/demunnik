/**
 * The bridge the Android shell (android/) injects with addJavascriptInterface.
 * Only present inside the APK; in the browser `window.DeMunnikAndroid` is undefined.
 * Use it through src/lib/platform.ts, never directly.
 */
interface DeMunnikAndroidBridge {
  /** Opens the Android "save as" dialog and writes the bytes; the shell shows a toast. */
  saveFile(fileName: string, mimeType: string, base64Data: string): void;
  /** Sets or clears FLAG_KEEP_SCREEN_ON. */
  keepScreenOn(on: boolean): void;
  /** versionName of the installed APK. */
  version(): string;
}

interface Window {
  DeMunnikAndroid?: DeMunnikAndroidBridge;
}

/** package.json "version", replaced at build time (vite.config.ts, vitest.config.ts). */
declare const __APP_VERSION__: string;
