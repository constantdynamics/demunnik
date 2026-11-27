/**
 * Pitch detectors. Two candidates, measured against each other in
 * tests/unit/pitch-accuracy.test.ts (see DECISIONS.md):
 *  - MPM (McLeod Pitch Method) via pitchy (MIT): NSDF with key-maximum picking.
 *  - YIN (de Cheveigné & Kawahara 2002): cumulative mean normalised difference.
 * Both return { hz, clarity } with clarity in 0–1.
 */
import { PitchDetector } from 'pitchy';

export interface RawPitch {
  hz: number | null;
  clarity: number;
  rms: number;
}

export type DetectorKind = 'mpm' | 'yin';

export const MIN_HZ = 60;
export const MAX_HZ = 1100;

export interface Detector {
  kind: DetectorKind;
  windowSize: number;
  detect(buf: Float32Array, sampleRate: number): RawPitch;
}

export function rmsOf(buf: Float32Array): number {
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / buf.length);
}

export function createMpm(windowSize: number): Detector {
  const pd = PitchDetector.forFloat32Array(windowSize);
  pd.clarityThreshold = 0.9;
  return {
    kind: 'mpm',
    windowSize,
    detect(buf, sampleRate) {
      const rms = rmsOf(buf);
      if (rms < 1e-4) return { hz: null, clarity: 0, rms };
      const [hz, clarity] = pd.findPitch(buf, sampleRate);
      if (!Number.isFinite(hz) || hz < MIN_HZ || hz > MAX_HZ) return { hz: null, clarity, rms };
      return { hz, clarity, rms };
    },
  };
}

export function createYin(windowSize: number, threshold = 0.12): Detector {
  const half = Math.floor(windowSize / 2);
  const diff = new Float32Array(half);
  const cmnd = new Float32Array(half);
  return {
    kind: 'yin',
    windowSize,
    detect(buf, sampleRate) {
      const rms = rmsOf(buf);
      if (rms < 1e-4) return { hz: null, clarity: 0, rms };
      const tauMin = Math.max(2, Math.floor(sampleRate / MAX_HZ));
      const tauMax = Math.min(half - 1, Math.ceil(sampleRate / MIN_HZ));
      for (let tau = 1; tau <= tauMax; tau++) {
        let s = 0;
        for (let i = 0; i < half; i++) {
          const d = buf[i] - buf[i + tau];
          s += d * d;
        }
        diff[tau] = s;
      }
      cmnd[0] = 1;
      let running = 0;
      for (let tau = 1; tau <= tauMax; tau++) {
        running += diff[tau];
        cmnd[tau] = running > 0 ? (diff[tau] * tau) / running : 1;
      }
      let tauEst = -1;
      for (let tau = tauMin; tau <= tauMax; tau++) {
        if (cmnd[tau] < threshold) {
          while (tau + 1 <= tauMax && cmnd[tau + 1] < cmnd[tau]) tau++;
          tauEst = tau;
          break;
        }
      }
      if (tauEst < 0) {
        // No dip below threshold: take the global minimum but report low clarity.
        let best = tauMin;
        for (let tau = tauMin; tau <= tauMax; tau++) if (cmnd[tau] < cmnd[best]) best = tau;
        tauEst = best;
      }
      // Parabolic interpolation.
      let better = tauEst;
      if (tauEst > 1 && tauEst < tauMax) {
        const s0 = cmnd[tauEst - 1];
        const s1 = cmnd[tauEst];
        const s2 = cmnd[tauEst + 1];
        const den = 2 * (2 * s1 - s2 - s0);
        if (den !== 0) better = tauEst + (s2 - s0) / den;
      }
      const clarity = Math.max(0, Math.min(1, 1 - cmnd[tauEst]));
      const hz = sampleRate / better;
      if (!Number.isFinite(hz) || hz < MIN_HZ || hz > MAX_HZ) return { hz: null, clarity, rms };
      return { hz, clarity, rms };
    },
  };
}

export function createDetector(kind: DetectorKind, windowSize: number): Detector {
  return kind === 'yin' ? createYin(windowSize) : createMpm(windowSize);
}

/** Window size for a sample rate: ≥ 2 periods of 65 Hz, power of two. */
export function windowFor(sampleRate: number): number {
  return sampleRate > 32000 ? 2048 : 1024;
}
