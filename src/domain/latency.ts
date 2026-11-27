/**
 * Latency calibration and headphone check analysis (briefing §9.2). Pure.
 */
import { hzToMidi } from './theory';

/** RMS envelope with a fixed window (ms) from mono samples. */
export function envelope(
  samples: Float32Array,
  sampleRate: number,
  windowMs = 2,
): { t: number; rms: number }[] {
  const n = Math.max(1, Math.round((sampleRate * windowMs) / 1000));
  const out: { t: number; rms: number }[] = [];
  for (let i = 0; i + n <= samples.length; i += n) {
    let s = 0;
    for (let j = i; j < i + n; j++) s += samples[j] * samples[j];
    out.push({ t: ((i + n / 2) / sampleRate) * 1000, rms: Math.sqrt(s / n) });
  }
  return out;
}

/** Onsets: the envelope rises above a threshold after ≥ `quietMs` below it. */
export function detectOnsets(
  env: { t: number; rms: number }[],
  opts: { quietMs?: number; factor?: number; min?: number } = {},
): number[] {
  if (!env.length) return [];
  const sorted = env.map((e) => e.rms).sort((a, b) => a - b);
  const noise = sorted[Math.floor(sorted.length * 0.2)] ?? 0;
  const peak = sorted[Math.floor(sorted.length * 0.99)] ?? 0;
  const thr = Math.max(opts.min ?? 0.01, noise * (opts.factor ?? 4), peak * 0.15);
  const quiet = opts.quietMs ?? 120;
  const onsets: number[] = [];
  let lastAbove = -Infinity;
  let below = true;
  for (const e of env) {
    if (e.rms >= thr) {
      if (below && e.t - lastAbove >= quiet) onsets.push(e.t);
      below = false;
      lastAbove = e.t;
    } else if (e.t - lastAbove > 30) below = true;
  }
  return onsets;
}

export interface LatencyEstimate {
  latencyMs: number;
  matched: number;
  spreadMs: number;
  ok: boolean;
}

/** Match each click with the first onset after it (within a window) and take the median offset. */
export function estimateLatency(
  clicksMs: number[],
  onsetsMs: number[],
  maxMs = 600,
): LatencyEstimate {
  const offsets: number[] = [];
  for (const c of clicksMs) {
    const o = onsetsMs.find((x) => x >= c - 120 && x <= c + maxMs);
    if (o !== undefined) offsets.push(o - c);
  }
  if (offsets.length < 3)
    return { latencyMs: 0, matched: offsets.length, spreadMs: Infinity, ok: false };
  const sorted = [...offsets].sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length / 2)];
  const dev = sorted.map((x) => Math.abs(x - med)).sort((a, b) => a - b);
  const mad = dev[Math.floor(dev.length / 2)];
  const ok = offsets.length >= Math.ceil(clicksMs.length * 0.6) && mad <= 40;
  return { latencyMs: Math.round(med), matched: offsets.length, spreadMs: Math.round(mad), ok };
}

/** Share of frames during test tones on which the microphone hears the tone. */
export function leakRatio(
  frames: { t: number; hz: number | null }[],
  tones: { startMs: number; endMs: number; hz: number }[],
): number {
  let hit = 0;
  let total = 0;
  for (const tn of tones) {
    const target = hzToMidi(tn.hz);
    for (const f of frames) {
      if (f.t < tn.startMs + 80 || f.t > tn.endMs) continue;
      total++;
      if (f.hz && Math.abs(hzToMidi(f.hz) - target) <= 0.5) hit++;
    }
  }
  return total ? hit / total : 0;
}

export const LEAK_THRESHOLD = 0.3;
