/**
 * Experimental (behind a setting): analyse an own audio file for use as the
 * accompaniment. Tempo from an onset envelope (autocorrelation), beat phase,
 * and chords per bar from a chroma vector. A help for aligning, not a truth:
 * the singer can always correct by tapping.
 */
import { matchChord } from '../domain/chords-from-notes';
import type { ChordEvent } from '../domain/types';
import { resample } from '../pitch/wav';

export interface AudioAnalysis {
  bpm: number;
  firstBeatMs: number;
  beatsMs: number[];
  chords: ChordEvent[]; // beats from the first beat
  durationMs: number;
}

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k];
        const ai = im[i + k];
        const br = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const bi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ar + br;
        im[i + k] = ai + bi;
        re[i + k + len / 2] = ar - br;
        im[i + k + len / 2] = ai - bi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

export function onsetEnvelope(x: Float32Array, sr: number, hop = 512, win = 1024): Float32Array {
  const frames = Math.max(0, Math.floor((x.length - win) / hop));
  const env = new Float32Array(frames);
  let prev = 0;
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = 0; i < win; i++) {
      const v = x[f * hop + i];
      e += v * v;
    }
    const le = Math.log(1e-6 + e);
    env[f] = Math.max(0, le - prev);
    prev = le;
  }
  void sr;
  return env;
}

export function estimateTempo(
  env: Float32Array,
  frameRate: number,
): { bpm: number; phase: number } {
  let best = { bpm: 100, score: -Infinity, lag: 0 };
  for (let bpm = 60; bpm <= 180; bpm += 0.5) {
    const lag = (60 / bpm) * frameRate;
    let s = 0;
    for (let i = 0; i + lag < env.length; i++) {
      const j = i + lag;
      const a = Math.floor(j);
      const f = j - a;
      s += env[i] * (env[a] * (1 - f) + (env[a + 1] ?? 0) * f);
    }
    s /= Math.max(1, env.length - lag);
    const prior = Math.exp(-0.5 * ((bpm - 110) / 40) ** 2);
    const score = s * (0.7 + 0.3 * prior);
    if (score > best.score) best = { bpm, score, lag };
  }
  // Phase: offset with the most onset energy on the beat grid.
  let bestPhase = 0;
  let bestSum = -Infinity;
  for (let ph = 0; ph < best.lag; ph++) {
    let s = 0;
    for (let t = ph; t < env.length; t += best.lag) s += env[Math.round(t)] ?? 0;
    if (s > bestSum) {
      bestSum = s;
      bestPhase = ph;
    }
  }
  return { bpm: Math.round(best.bpm), phase: bestPhase };
}

export function chroma(
  x: Float32Array,
  sr: number,
  from: number,
  to: number,
  size = 4096,
): number[] {
  const out = new Array(12).fill(0);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let start = from; start + size <= Math.min(to, x.length); start += size / 2) {
    for (let i = 0; i < size; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
      re[i] = x[start + i] * w;
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 1; k < size / 2; k++) {
      const hz = (k * sr) / size;
      if (hz < 80 || hz > 2000) continue;
      const midi = 69 + 12 * Math.log2(hz / 440);
      const pc = ((Math.round(midi) % 12) + 12) % 12;
      out[pc] += Math.sqrt(re[k] * re[k] + im[k] * im[k]);
    }
  }
  return out;
}

export function analyseAudio(
  samples: Float32Array,
  sampleRate: number,
  beatsPerBar = 4,
): AudioAnalysis {
  const sr = 22050;
  const x = resample(samples, sampleRate, sr);
  const hop = 512;
  const env = onsetEnvelope(x, sr, hop);
  const frameRate = sr / hop;
  const { bpm, phase } = estimateTempo(env, frameRate);
  const spbSamples = (60 / bpm) * sr;
  const firstBeat = (phase * hop + 512) / sr;
  const beatsMs: number[] = [];
  for (let t = firstBeat; t * sr < x.length; t += 60 / bpm) beatsMs.push(Math.round(t * 1000));
  const chords: ChordEvent[] = [];
  const barSamples = spbSamples * beatsPerBar;
  let bar = 0;
  for (let s = firstBeat * sr; s + barSamples / 2 < x.length; s += barSamples, bar++) {
    const c = chroma(x, sr, Math.floor(s), Math.floor(s + barSamples));
    const m = matchChord(c, null, false);
    if (m && chords[chords.length - 1]?.symbol !== m.symbol)
      chords.push({ start: bar * beatsPerBar, symbol: m.symbol });
  }
  return {
    bpm,
    firstBeatMs: Math.round(firstBeat * 1000),
    beatsMs,
    chords,
    durationMs: Math.round((x.length / sr) * 1000),
  };
}
