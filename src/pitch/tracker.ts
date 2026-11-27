/**
 * Post-processing of raw detector output into a stable pitch track:
 * clarity and volume gates, frequency range, a short median filter and
 * octave-jump correction against the recent median.
 */
import type { PitchFrame } from '../domain/types';
import { MAX_HZ, MIN_HZ, type RawPitch } from './detect';

export interface TrackerOptions {
  minClarity: number; // 0.85
  minRms: number; // volume gate
  medianSize: number; // odd, frames
  octaveMemory: number; // frames of history for octave correction
}

export const DEFAULT_TRACKER: TrackerOptions = {
  minClarity: 0.85,
  minRms: 0.004,
  medianSize: 5,
  octaveMemory: 25,
};

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export class PitchTracker {
  private recent: (number | null)[] = [];
  private history: number[] = [];
  private opts: TrackerOptions;

  constructor(opts: Partial<TrackerOptions> = {}) {
    this.opts = { ...DEFAULT_TRACKER, ...opts };
  }

  reset(): void {
    this.recent = [];
    this.history = [];
  }

  /** Push one raw estimate (time in ms of the window centre); returns the cleaned frame. */
  push(t: number, raw: RawPitch): PitchFrame {
    const { minClarity, minRms, medianSize, octaveMemory } = this.opts;
    let hz: number | null =
      raw.hz &&
      raw.clarity >= minClarity &&
      raw.rms >= minRms &&
      raw.hz >= MIN_HZ &&
      raw.hz <= MAX_HZ
        ? raw.hz
        : null;

    // Octave correction: a sudden ±1 octave jump against a stable recent history.
    if (hz && this.history.length >= 6) {
      const ref = median(this.history.slice(-octaveMemory));
      const ratio = hz / ref;
      const semis = 12 * Math.log2(ratio);
      if (Math.abs(semis - 12) < 1) hz = hz / 2;
      else if (Math.abs(semis + 12) < 1) hz = hz * 2;
    }

    this.recent.push(hz);
    if (this.recent.length > medianSize) this.recent.shift();
    const voiced = this.recent.filter((x): x is number => x !== null);
    // Median over voiced frames, but only report voiced when the current frame is voiced
    // (keeps onsets and releases sharp).
    let out: number | null = null;
    if (hz !== null && voiced.length >= Math.ceil(medianSize / 2)) out = median(voiced);
    else if (hz !== null) out = hz;
    if (out !== null) {
      this.history.push(out);
      if (this.history.length > octaveMemory * 2)
        this.history.splice(0, this.history.length - octaveMemory * 2);
    } else if (this.recent.every((x) => x === null)) {
      // Silence: forget history so a new phrase in another octave is accepted.
      this.history = [];
    }
    return { t, hz: out, clarity: raw.clarity };
  }
}

/** Run a detector over a whole signal (offline): used by tests, import and the dev panel. */
export function analyseSignal(
  signal: Float32Array,
  sampleRate: number,
  detect: (buf: Float32Array, sr: number) => RawPitch,
  windowSize: number,
  hopMs = 10,
  trackerOpts: Partial<TrackerOptions> = {},
): PitchFrame[] {
  const hop = Math.max(1, Math.round((sampleRate * hopMs) / 1000));
  const tracker = new PitchTracker(trackerOpts);
  const frames: PitchFrame[] = [];
  const buf = new Float32Array(windowSize);
  for (let start = 0; start + windowSize <= signal.length; start += hop) {
    buf.set(signal.subarray(start, start + windowSize));
    const raw = detect(buf, sampleRate);
    const t = ((start + windowSize / 2) / sampleRate) * 1000;
    frames.push(tracker.push(t, raw));
  }
  return frames;
}
