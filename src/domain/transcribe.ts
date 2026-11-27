/**
 * Transcription for "inzingen" (briefing §4.3.8, §10.2 a): a sung pitch track
 * becomes editable notes, corrected for overall tuning, fitted to the beat
 * grid (constant tempo or tapped beats) and to the key.
 */
import { estimateKeyFromNotes, hzToMidi } from './theory';
import type { Note, PitchFrame } from './types';

export interface TranscribeOptions {
  bpm: number;
  grid: number; // beats, e.g. 0.5 (eighths) or 0.25
  a4?: number;
  beatTimesMs?: number[]; // tapped beats (free tempo)
  minNoteMs?: number;
  originMs?: number; // ms of beat 0 (constant tempo)
}

export interface TranscribeResult {
  notes: Note[];
  key: string;
  tuningCents: number;
}

interface Segment {
  startMs: number;
  endMs: number;
  midis: number[];
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export function segmentTrack(
  frames: PitchFrame[],
  a4 = 440,
  minNoteMs = 80,
): { startMs: number; endMs: number; midi: number }[] {
  const voiced = frames
    .filter((f) => f.hz && f.clarity >= 0.8)
    .map((f) => ({ t: f.t, m: hzToMidi(f.hz!, a4) }));
  if (!voiced.length) return [];
  const step =
    frames.length > 1 ? (frames[frames.length - 1].t - frames[0].t) / (frames.length - 1) : 10;
  const segs: Segment[] = [];
  let cur: Segment | null = null;
  let pendingJump: number[] = [];
  let lastT = -Infinity;
  for (const f of voiced) {
    const gap = f.t - lastT;
    lastT = f.t;
    if (!cur || gap > step * 4) {
      if (cur) segs.push(cur);
      cur = { startMs: f.t, endMs: f.t + step, midis: [f.m] };
      pendingJump = [];
      continue;
    }
    const ref = median(cur.midis.slice(-15));
    if (Math.abs(f.m - ref) > 0.6) {
      pendingJump.push(f.m);
      if (pendingJump.length >= 4) {
        // A sustained change: start a new note at the first jumped frame.
        const startNew = f.t - step * (pendingJump.length - 1);
        cur.endMs = startNew;
        segs.push(cur);
        cur = { startMs: startNew, endMs: f.t + step, midis: [...pendingJump] };
        pendingJump = [];
      }
      continue;
    }
    if (pendingJump.length) {
      cur.midis.push(...pendingJump);
      pendingJump = [];
    }
    cur.midis.push(f.m);
    cur.endMs = f.t + step;
  }
  if (cur) segs.push(cur);
  return segs
    .filter((s) => s.endMs - s.startMs >= minNoteMs && s.midis.length >= 3)
    .map((s) => ({ startMs: s.startMs, endMs: s.endMs, midi: median(s.midis) }));
}

/** ms → beats via a tapped tempo map (piecewise linear) or a constant tempo. */
export function msToBeat(ms: number, opts: TranscribeOptions): number {
  const taps = opts.beatTimesMs;
  if (taps && taps.length >= 2) {
    if (ms <= taps[0]) return (ms - taps[0]) / (taps[1] - taps[0]);
    for (let i = 1; i < taps.length; i++) {
      if (ms <= taps[i]) return i - 1 + (ms - taps[i - 1]) / (taps[i] - taps[i - 1]);
    }
    const last = taps.length - 1;
    return last + (ms - taps[last]) / (taps[last] - taps[last - 1]);
  }
  return (ms - (opts.originMs ?? 0)) / (60000 / opts.bpm);
}

export function transcribe(frames: PitchFrame[], opts: TranscribeOptions): TranscribeResult {
  const segs = segmentTrack(frames, opts.a4, opts.minNoteMs);
  if (!segs.length) return { notes: [], key: 'C', tuningCents: 0 };
  // Overall tuning: singers can be uniformly sharp or flat.
  const offsets = segs.map((s) => s.midi - Math.round(s.midi));
  const tuning = median(offsets);
  const g = opts.grid;
  const q = (b: number) => Math.round(b / g) * g;
  let notes: Note[] = segs.map((s) => {
    const start = q(msToBeat(s.startMs, opts));
    const end = q(msToBeat(s.endMs, opts));
    return { pitch: Math.round(s.midi - tuning), start, dur: Math.max(g, end - start) };
  });
  // Merge same-pitch fragments that touch after quantisation; resolve overlaps.
  notes.sort((a, b) => a.start - b.start);
  const merged: Note[] = [];
  for (const n of notes) {
    const prev = merged[merged.length - 1];
    if (prev && prev.start === n.start) {
      if (n.dur > prev.dur) Object.assign(prev, n);
      continue;
    }
    if (prev && prev.start + prev.dur > n.start) prev.dur = Math.max(g, n.start - prev.start);
    merged.push({ ...n });
  }
  notes = merged
    .filter((n) => n.start >= 0 || n.start + n.dur > 0)
    .map((n) => (n.start < 0 ? { ...n, dur: n.dur + n.start, start: 0 } : n));
  const key = estimateKeyFromNotes(notes);
  return { notes, key, tuningCents: Math.round(tuning * 100) };
}
