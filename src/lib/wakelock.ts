/**
 * Keep the screen on while practising; release cleanly. In the Android app the
 * shell does it (FLAG_KEEP_SCREEN_ON); in the browser the Screen Wake Lock API.
 */
import { keepScreenOn } from './platform';

let sentinel: { release: () => Promise<void> } | null = null;
let wanted = false;

export async function acquireWakeLock(): Promise<void> {
  wanted = true;
  if (keepScreenOn(true)) return;
  const nav = navigator as Navigator & {
    wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> };
  };
  if (!nav.wakeLock || sentinel) return;
  try {
    sentinel = await nav.wakeLock.request('screen');
  } catch {
    sentinel = null;
  }
}

export async function releaseWakeLock(): Promise<void> {
  wanted = false;
  keepScreenOn(false);
  const s = sentinel;
  sentinel = null;
  try {
    await s?.release();
  } catch {
    /* ignore */
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wanted) {
      sentinel = null;
      void acquireWakeLock();
    }
  });
}
