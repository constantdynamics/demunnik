/**
 * Synthetic test signals (briefing §13.7): sine, sawtooth and a voice-like
 * vowel with vibrato, optional noise, octave errors and deliberate pitch or
 * timing offsets. Used by unit tests, the dev panel and end-to-end tests.
 */
import { midiToHz } from '../domain/theory';
import type { TimedNote } from '../domain/types';

export type Wave = 'sine' | 'saw' | 'vowel';

export interface SynthOptions {
  sampleRate: number;
  wave?: Wave;
  amplitude?: number;
  vibratoHz?: number; // 5.5
  vibratoCents?: number; // ±40
  noise?: number; // white noise amplitude
  centsOffset?: number; // whole-signal detune
  timeOffsetMs?: number; // shift everything later (+) or earlier (−)
  octave?: number; // whole-signal octave shift
  a4?: number;
  attackMs?: number;
  releaseMs?: number;
  durationMs?: number; // total length (default: end of last note + 300 ms)
  seed?: number;
  /** Per-note pitch override (e.g. sing the melody note instead). */
  pitchOf?: (n: TimedNote, i: number) => number;
}

/** Deterministic PRNG so noisy test signals are reproducible. */
export function prng(seed = 1): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
}

// Vowel "aa": formant centre frequencies and bandwidths (Hz), relative gains.
const FORMANTS = [
  { f: 730, bw: 90, g: 1 },
  { f: 1090, bw: 110, g: 0.5 },
  { f: 2440, bw: 160, g: 0.25 },
];

function harmonicGain(freq: number): number {
  let g = 0;
  for (const fm of FORMANTS) g += fm.g / (1 + ((freq - fm.f) / fm.bw) ** 2);
  return 0.15 + g;
}

/** Render notes (ms) to a mono signal. */
export function synthNotes(notes: TimedNote[], o: SynthOptions): Float32Array {
  const sr = o.sampleRate;
  const a4 = o.a4 ?? 440;
  const last = notes.reduce((m, n) => Math.max(m, n.endMs), 0);
  const dur = o.durationMs ?? last + (o.timeOffsetMs ?? 0) + 300;
  const out = new Float32Array(Math.max(1, Math.round((dur / 1000) * sr)));
  const amp = o.amplitude ?? 0.3;
  const vibHz = o.vibratoHz ?? 0;
  const vibC = o.vibratoCents ?? 0;
  const attack = (o.attackMs ?? 40) / 1000;
  const release = (o.releaseMs ?? 40) / 1000;
  const wave = o.wave ?? 'vowel';
  const shift = (o.timeOffsetMs ?? 0) / 1000;
  notes.forEach((n, idx) => {
    const midi =
      (o.pitchOf ? o.pitchOf(n, idx) : n.pitch) + 12 * (o.octave ?? 0) + (o.centsOffset ?? 0) / 100;
    const f0 = midiToHz(midi, a4);
    const t0 = n.startMs / 1000 + shift;
    const t1 = n.endMs / 1000 + shift;
    const i0 = Math.max(0, Math.round(t0 * sr));
    const i1 = Math.min(out.length, Math.round(t1 * sr));
    let phase = 0;
    const nyq = sr / 2;
    const harmonics: { k: number; g: number }[] = [];
    if (wave === 'saw')
      for (let k = 1; f0 * k < nyq && k <= 40; k++) harmonics.push({ k, g: 1 / k });
    if (wave === 'vowel')
      for (let k = 1; f0 * k < Math.min(nyq, 5000) && k <= 40; k++)
        harmonics.push({ k, g: harmonicGain(f0 * k) / k ** 0.6 });
    const norm =
      wave === 'sine' ? 1 : 1 / Math.max(1e-6, harmonics.reduce((s, h) => s + h.g, 0) * 0.6);
    for (let i = i0; i < i1; i++) {
      const t = i / sr - t0;
      const vib = vibHz ? (vibC / 100) * Math.sin(2 * Math.PI * vibHz * t) : 0;
      const f = f0 * 2 ** (vib / 12);
      phase += (2 * Math.PI * f) / sr;
      let env = 1;
      if (t < attack) env = t / attack;
      const left = t1 - t0 - t;
      if (left < release) env = Math.min(env, Math.max(0, left / release));
      let v = 0;
      if (wave === 'sine') v = Math.sin(phase);
      else for (const h of harmonics) v += h.g * Math.sin(h.k * phase);
      out[i] += amp * env * v * norm;
    }
  });
  if (o.noise) {
    const rnd = prng(o.seed ?? 7);
    for (let i = 0; i < out.length; i++) out[i] += o.noise * rnd();
  }
  return out;
}

/** A single steady tone (for detector tests). */
export function tone(midi: number, ms: number, o: SynthOptions): Float32Array {
  return synthNotes([{ pitch: midi, startMs: 0, endMs: ms }], { ...o, durationMs: ms });
}

/** Mix b into a (in place) starting at sample offset. */
export function mixInto(a: Float32Array, b: Float32Array, offset = 0, gain = 1): Float32Array {
  for (let i = 0; i < b.length && i + offset < a.length; i++) a[i + offset] += b[i] * gain;
  return a;
}
