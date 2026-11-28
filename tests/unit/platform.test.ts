// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blobToBase64 } from '../../src/lib/base64';
import {
  ANDROID_SAVE_MAX_BYTES,
  appVersion,
  isAndroidApp,
  keepScreenOn,
  micProblemText,
  SaveTooLargeError,
  saveFile,
} from '../../src/lib/platform';

const pkgPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../package.json');
const pkgVersion = (JSON.parse(readFileSync(pkgPath, 'utf8')) as { version: string }).version;

/** Stand-in for the object the Android shell injects (same three methods). */
function fakeBridge(over: Partial<DeMunnikAndroidBridge> = {}) {
  const b = {
    saveFile: vi.fn<DeMunnikAndroidBridge['saveFile']>(over.saveFile),
    keepScreenOn: vi.fn<DeMunnikAndroidBridge['keepScreenOn']>(over.keepScreenOn),
    version: vi.fn<DeMunnikAndroidBridge['version']>(over.version ?? (() => '2.3.4')),
  };
  window.DeMunnikAndroid = b;
  return b;
}

function bytes(n: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = (i * 7 + 3) & 0xff;
  return out;
}

function decode(b64: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

afterEach(() => {
  delete window.DeMunnikAndroid;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('base64 of a blob', () => {
  it('matches a reference encoder for every length around the 3-byte boundary', async () => {
    for (const n of [0, 1, 2, 3, 4, 5, 255, 256]) {
      const data = bytes(n);
      expect(await blobToBase64(new Blob([data]))).toBe(Buffer.from(data).toString('base64'));
    }
  });

  it('handles all byte values and blobs larger than one chunk (0x8000)', async () => {
    const all = new Uint8Array(256).map((_, i) => i);
    expect(decode(await blobToBase64(new Blob([all])))).toEqual(all);
    const big = bytes(0x8000 * 3 + 17);
    const b64 = await blobToBase64(new Blob([big]));
    expect(b64).toBe(Buffer.from(big).toString('base64'));
  });

  it('encodes UTF-8 text (as in a JSON backup) byte for byte', async () => {
    const text = '{"titel":"Één stem — De Munnik ♪"}';
    const b64 = await blobToBase64(new Blob([text], { type: 'application/json' }));
    expect(Buffer.from(b64, 'base64').toString('utf8')).toBe(text);
  });
});

describe('platform: browser (no bridge)', () => {
  it('is not the Android app', () => {
    expect(window.DeMunnikAndroid).toBeUndefined();
    expect(isAndroidApp()).toBe(false);
  });

  it('saveFile downloads through <a download> and revokes the URL afterwards', async () => {
    vi.useFakeTimers();
    const create = vi.fn(() => 'blob:demunnik/1');
    const revoke = vi.fn();
    vi.spyOn(URL, 'createObjectURL').mockImplementation(create);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revoke);
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this);
    });

    const blob = new Blob(['{}'], { type: 'application/json' });
    const route = await saveFile('demunnik-backup.json', 'application/json', blob);

    expect(route).toBe('download');
    expect(create).toHaveBeenCalledWith(blob);
    expect(clicked).toHaveLength(1);
    expect(clicked[0].download).toBe('demunnik-backup.json');
    expect(clicked[0].getAttribute('href')).toBe('blob:demunnik/1');
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(revoke).toHaveBeenCalledWith('blob:demunnik/1');
  });

  it('keepScreenOn reports false so the Wake Lock API is used', () => {
    expect(keepScreenOn(true)).toBe(false);
  });

  it('has no size limit for a download', async () => {
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:demunnik/2');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const blob = new Blob(['{}']);
    Object.defineProperty(blob, 'size', { value: ANDROID_SAVE_MAX_BYTES * 2 });
    expect(await saveFile('groot.json', 'application/json', blob)).toBe('download');
  });

  it('keeps the browser wording for every microphone problem', () => {
    for (const e of ['geen-toestemming', 'geen-microfoon', 'niet-ondersteund', 'onbekend'])
      expect(micProblemText(e, 'browsertekst')).toBe('browsertekst');
  });

  it('appVersion is the package.json version from build time', () => {
    expect(appVersion()).toBe(pkgVersion);
  });

  it('ignores a bridge-shaped object without saveFile', () => {
    window.DeMunnikAndroid = {} as DeMunnikAndroidBridge;
    expect(isAndroidApp()).toBe(false);
    expect(appVersion()).toBe(pkgVersion);
  });
});

describe('platform: Android app (bridge present)', () => {
  beforeEach(() => {
    vi.spyOn(URL, 'createObjectURL');
  });

  it('is the Android app', () => {
    fakeBridge();
    expect(isAndroidApp()).toBe(true);
  });

  it('saveFile hands name, MIME type and base64 bytes to the bridge, no download', async () => {
    const b = fakeBridge();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    const data = bytes(70000);
    const route = await saveFile(
      'demunnik-backup-2026-11-28.json',
      'application/json',
      new Blob([data], { type: 'application/json' }),
    );
    expect(route).toBe('android');
    expect(b.saveFile).toHaveBeenCalledTimes(1);
    const [name, mime, b64] = b.saveFile.mock.calls[0];
    expect(name).toBe('demunnik-backup-2026-11-28.json');
    expect(mime).toBe('application/json');
    expect(b64).toMatch(/^[A-Za-z0-9+/]*={0,2}$/);
    expect(decode(b64)).toEqual(data);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });

  it('falls back to the blob type, then octet-stream, when no MIME type is given', async () => {
    const b = fakeBridge();
    await saveFile('a.wav', '', new Blob([bytes(4)], { type: 'audio/wav' }));
    await saveFile('b.bin', '', new Blob([bytes(4)]));
    expect(b.saveFile.mock.calls.map((c) => c[1])).toEqual([
      'audio/wav',
      'application/octet-stream',
    ]);
  });

  it('rejects when the bridge throws, without a silent browser download', async () => {
    fakeBridge({
      saveFile: () => {
        throw new Error('Java exception was raised during method invocation');
      },
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    await expect(saveFile('x.json', 'application/json', new Blob(['{}']))).rejects.toThrow(
      'Java exception',
    );
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
  });

  it('rejects when the blob cannot be read, and never calls the bridge', async () => {
    const b = fakeBridge();
    const broken = new Blob(['{}']);
    vi.spyOn(broken, 'arrayBuffer').mockRejectedValue(new Error('NotReadableError'));
    await expect(saveFile('x.json', 'application/json', broken)).rejects.toThrow(
      'NotReadableError',
    );
    expect(b.saveFile).not.toHaveBeenCalled();
  });

  it('refuses a file above the bridge limit with a clear error, before reading it', async () => {
    const b = fakeBridge();
    const blob = new Blob(['{}'], { type: 'application/json' });
    Object.defineProperty(blob, 'size', { value: ANDROID_SAVE_MAX_BYTES + 1 });
    const read = vi.spyOn(blob, 'arrayBuffer');
    const err = await saveFile('x.json', 'application/json', blob).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SaveTooLargeError);
    expect((err as SaveTooLargeError).size).toBe(ANDROID_SAVE_MAX_BYTES + 1);
    expect((err as SaveTooLargeError).limit).toBe(ANDROID_SAVE_MAX_BYTES);
    expect(read).not.toHaveBeenCalled();
    expect(b.saveFile).not.toHaveBeenCalled();
  });

  it('hands over a file of exactly the limit', async () => {
    const b = fakeBridge();
    const blob = new Blob(['{}'], { type: 'application/json' });
    Object.defineProperty(blob, 'size', { value: ANDROID_SAVE_MAX_BYTES });
    expect(await saveFile('x.json', 'application/json', blob)).toBe('android');
    expect(b.saveFile).toHaveBeenCalledTimes(1);
  });

  it('uses the app wording for microphone problems, never the browser', () => {
    fakeBridge();
    const browser = 'Geef toestemming in je browser (slotje naast het adres).';
    const denied = micProblemText('geen-toestemming', browser);
    expect(denied).toContain('Instellingen › Apps › De Munnik › Machtigingen');
    expect(micProblemText('niet-ondersteund', browser)).toContain('Android System WebView');
    expect(micProblemText('onbekend', browser)).toContain('andere app');
    for (const e of ['geen-toestemming', 'niet-ondersteund', 'onbekend']) {
      const text = micProblemText(e, browser);
      expect(text).not.toMatch(/browser|slotje|Chrome|Safari|https/i);
    }
    // "No microphone found" reads the same in both.
    expect(micProblemText('geen-microfoon', 'Ik vind geen microfoon.')).toBe(
      'Ik vind geen microfoon.',
    );
  });

  it('keepScreenOn forwards to the bridge and reports success', () => {
    const b = fakeBridge();
    expect(keepScreenOn(true)).toBe(true);
    expect(keepScreenOn(false)).toBe(true);
    expect(b.keepScreenOn.mock.calls).toEqual([[true], [false]]);
  });

  it('keepScreenOn reports false when the bridge call fails', () => {
    fakeBridge({
      keepScreenOn: () => {
        throw new Error('boom');
      },
    });
    expect(keepScreenOn(true)).toBe(false);
  });

  it('appVersion is the versionName of the installed APK', () => {
    fakeBridge();
    expect(appVersion()).toBe('2.3.4');
  });

  it('appVersion falls back to the build-time version when the bridge has none', () => {
    fakeBridge({ version: () => '' });
    expect(appVersion()).toBe(pkgVersion);
    fakeBridge({
      version: () => {
        throw new Error('boom');
      },
    });
    expect(appVersion()).toBe(pkgVersion);
  });
});

describe('wake lock', () => {
  let saved: PropertyDescriptor | undefined;
  beforeEach(() => {
    vi.resetModules();
    saved = Object.getOwnPropertyDescriptor(navigator, 'wakeLock');
  });
  afterEach(() => {
    if (saved) Object.defineProperty(navigator, 'wakeLock', saved);
    else Reflect.deleteProperty(navigator, 'wakeLock');
  });

  function fakeWakeLock() {
    const release = vi.fn(async () => {});
    const request = vi.fn(async () => ({ release }));
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    return { request, release };
  }

  it('uses FLAG_KEEP_SCREEN_ON through the bridge in the Android app', async () => {
    const b = fakeBridge();
    const wl = fakeWakeLock();
    const { acquireWakeLock, releaseWakeLock } = await import('../../src/lib/wakelock');
    await acquireWakeLock();
    expect(b.keepScreenOn).toHaveBeenLastCalledWith(true);
    await releaseWakeLock();
    expect(b.keepScreenOn).toHaveBeenLastCalledWith(false);
    expect(wl.request).not.toHaveBeenCalled();
  });

  it('uses the Screen Wake Lock API in the browser', async () => {
    const wl = fakeWakeLock();
    const { acquireWakeLock, releaseWakeLock } = await import('../../src/lib/wakelock');
    await acquireWakeLock();
    expect(wl.request).toHaveBeenCalledWith('screen');
    await releaseWakeLock();
    expect(wl.release).toHaveBeenCalledTimes(1);
  });
});
