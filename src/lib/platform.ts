/**
 * Browser or Android app? The same web app runs as a PWA and inside the Android
 * shell (android/), which injects `window.DeMunnikAndroid`. Everything that differs
 * between the two goes through here; the rest of the app does not look at the bridge.
 */
import { blobToBase64 } from './base64';

function bridge(): DeMunnikAndroidBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  const b = window.DeMunnikAndroid;
  return b && typeof b.saveFile === 'function' ? b : undefined;
}

/** True inside the Android app (the native bridge is present). */
export function isAndroidApp(): boolean {
  return bridge() !== undefined;
}

/** How a file was handed over: Android "save as" dialog, or a browser download. */
export type SaveRoute = 'android' | 'download';

/**
 * Save a file the user asked for. In the Android app the shell opens the system
 * "save as" dialog, writes the bytes and confirms with a toast. In the browser it is
 * a normal download. Rejects when the file cannot be read or handed over.
 */
export async function saveFile(name: string, mime: string, blob: Blob): Promise<SaveRoute> {
  const b = bridge();
  if (b) {
    const data = await blobToBase64(blob);
    b.saveFile(name, mime || blob.type || 'application/octet-stream', data);
    return 'android';
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'download';
}

/**
 * Keep the screen on through the Android shell. Returns false without the bridge
 * (or when the call fails), so the caller can use the Screen Wake Lock API instead.
 */
export function keepScreenOn(on: boolean): boolean {
  const b = bridge();
  if (!b) return false;
  try {
    b.keepScreenOn(on);
    return true;
  } catch {
    return false;
  }
}

/** The app version: versionName of the installed APK, else package.json at build time. */
export function appVersion(): string {
  const b = bridge();
  if (b) {
    try {
      const v = b.version();
      if (typeof v === 'string' && v.trim()) return v.trim();
    } catch {
      /* fall back to the build-time version */
    }
  }
  return __APP_VERSION__;
}
