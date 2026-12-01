/**
 * Calibration routines on the real audio path: latency (sing "ta" on clicks,
 * or automatic speaker loop-back) and the headphone check.
 */
import {
  detectOnsets,
  envelope,
  estimateLatency,
  leakRatio,
  LEAK_THRESHOLD,
  type LatencyEstimate,
} from '../domain/latency';
import { decodeWav } from '../pitch/wav';
import { audio } from './engine';
import { playClick, playVoice } from './instruments';
import { mic } from './mic';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function measureLatency(
  mode: 'meezingen' | 'automatisch',
  clicks = 8,
  bpm = 92,
  onSchedule?: (clickTimesSec: number[], recordFromSec: number) => void,
): Promise<LatencyEstimate> {
  const ctx = audio.ensure();
  // A measurement: plain volumes, whatever the practice mix was (D36).
  audio.neutral();
  const buses = audio.buses!;
  const spb = 60 / bpm;
  const t0 = ctx.currentTime + 1.2;
  // Four count-in clicks (not scored) and then the measured clicks.
  const countIn = 4;
  const times: number[] = [];
  for (let i = 0; i < countIn + clicks; i++) {
    const t = t0 + i * spb;
    playClick(
      ctx,
      buses.click,
      t,
      i < countIn ? i === 0 : true,
      mode === 'automatisch' ? 1.2 : 0.5,
    );
    if (i >= countIn) times.push(t);
  }
  const from = t0 + countIn * spb - 0.3;
  const to = t0 + (countIn + clicks) * spb + 0.6;
  onSchedule?.(times, from);
  const rec = mic.record(from, to, from);
  const result = await rec.done;
  if (!result) return { latencyMs: 0, matched: 0, spreadMs: Infinity, ok: false };
  const wav = decodeWav(await result.wav.arrayBuffer());
  const env = envelope(wav.samples, wav.sampleRate, 2).map((e) => ({
    t: e.t + result.fromCtxMs,
    rms: e.rms,
  }));
  const onsets = detectOnsets(env, { quietMs: Math.min(250, spb * 1000 * 0.5) });
  return estimateLatency(
    times.map((t) => t * 1000),
    onsets,
    mode === 'automatisch' ? 400 : 500,
  );
}

export interface HeadphoneCheck {
  leak: number;
  leaking: boolean;
}

export async function headphoneCheck(): Promise<HeadphoneCheck> {
  const ctx = audio.ensure();
  // A measurement: plain volumes, whatever the practice mix was (D36).
  audio.neutral();
  const buses = audio.buses!;
  const t0 = ctx.currentTime + 0.3;
  const tones = [72, 76, 79]; // C5 E5 G5
  const dur = 0.5;
  tones.forEach((m, i) =>
    playVoice(ctx, buses.melody, m, t0 + i * (dur + 0.1), dur, {
      vowel: 'aa',
      gain: 0.6,
      vibrato: false,
    }),
  );
  const end = t0 + tones.length * (dur + 0.1) + 0.2;
  await wait((end - ctx.currentTime) * 1000 + 250);
  const frames = mic.framesBetween(t0 * 1000, end * 1000);
  const leak = leakRatio(
    frames,
    tones.map((m, i) => ({
      startMs: (t0 + i * (dur + 0.1)) * 1000,
      endMs: (t0 + i * (dur + 0.1) + dur) * 1000,
      hz: 440 * 2 ** ((m - 69) / 12),
    })),
  );
  return { leak, leaking: leak >= LEAK_THRESHOLD };
}

/** Voice range test helper: the median pitch while holding a note for `ms`. */
export async function holdNote(
  ms: number,
  onLevel?: (hz: number | null) => void,
): Promise<number | null> {
  const ctx = audio.ensure();
  const start = ctx.currentTime * 1000;
  const unsub = mic.onFrames((frames) => {
    const last = frames[frames.length - 1];
    if (last && onLevel) onLevel(last.hz);
  });
  await wait(ms);
  unsub();
  const frames = mic.framesBetween(start, ctx.currentTime * 1000).filter((f) => f.hz);
  if (frames.length < 20) return null;
  const midis = frames.map((f) => 69 + 12 * Math.log2(f.hz! / 440)).sort((a, b) => a - b);
  return midis[Math.floor(midis.length / 2)];
}
