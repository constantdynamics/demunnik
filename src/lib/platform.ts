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
 * The largest file the Android app hands to the shell. The bridge takes it as one base64
 * string (4/3 of the file), and the WebView passes that string to Java in a single IPC
 * message, which Chromium caps (128 MiB for classic IPC, 256 MiB for Mojo); past that the save
 * cannot work and fails without a clear message, or worse. Derived from those caps with room
 * to spare (90 MiB → 120 MiB of base64), not measured on a phone.
 */
export const ANDROID_SAVE_MAX_BYTES = 90 * 1024 * 1024;

/** The file is too large to pass to the Android shell (see ANDROID_SAVE_MAX_BYTES). */
export class SaveTooLargeError extends Error {
  readonly size: number;
  readonly limit: number;
  constructor(size: number, limit: number) {
    super('Dit bestand is te groot om in de app te bewaren.');
    this.name = 'SaveTooLargeError';
    this.size = size;
    this.limit = limit;
  }
}

/**
 * Save a file the user asked for. In the Android app the shell opens the system
 * "save as" dialog, writes the bytes and confirms with a toast. In the browser it is
 * a normal download. Rejects when the file cannot be read or handed over, and in the
 * app with a SaveTooLargeError above ANDROID_SAVE_MAX_BYTES.
 */
export async function saveFile(name: string, mime: string, blob: Blob): Promise<SaveRoute> {
  const b = bridge();
  if (b) {
    if (blob.size > ANDROID_SAVE_MAX_BYTES)
      throw new SaveTooLargeError(blob.size, ANDROID_SAVE_MAX_BYTES);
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

/**
 * What to say when the microphone cannot be opened. The browser texts point at the address
 * bar and at the browser, which the Android app does not have: there the app's own words.
 * In the browser, and for "no microphone found", the given browser text stays as it is.
 * `error` is a MicError (src/audio/mic.ts; not imported, so this module stays free of audio).
 */
export function micProblemText(error: string, browserText: string): string {
  if (!isAndroidApp()) return browserText;
  switch (error) {
    case 'geen-toestemming':
      return 'Ik mag de microfoon niet gebruiken. Tik nog eens en kies Toestaan, of zet hem aan via Instellingen › Apps › De Munnik › Machtigingen.';
    case 'niet-ondersteund':
      return 'De microfoon werkt niet met deze versie van Android System WebView. Werk die bij in de Play Store en probeer het opnieuw.';
    case 'onbekend':
      return 'De microfoon werkt nu niet. Gebruikt een andere app hem? Sluit die en probeer het opnieuw.';
    default:
      return browserText;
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
