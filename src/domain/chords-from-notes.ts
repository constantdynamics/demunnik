/**
 * Chord estimation from pitch-class weights (template matching). Used for
 * MIDI/MusicXML accompaniment tracks and, via chroma, for own audio files.
 */
import { mod12, pcName } from './theory';
import type { ChordEvent, Note } from './types';

const TEMPLATES: { suffix: string; ivs: number[]; prior: number }[] = [
  { suffix: '', ivs: [0, 4, 7], prior: 1 },
  { suffix: 'm', ivs: [0, 3, 7], prior: 0.95 },
  { suffix: '7', ivs: [0, 4, 7, 10], prior: 0.85 },
  { suffix: 'm7', ivs: [0, 3, 7, 10], prior: 0.8 },
  { suffix: 'maj7', ivs: [0, 4, 7, 11], prior: 0.75 },
  { suffix: 'dim', ivs: [0, 3, 6], prior: 0.6 },
  { suffix: 'sus4', ivs: [0, 5, 7], prior: 0.6 },
];

/** Best chord for a 12-bin weight vector, or null when too weak. */
export function matchChord(
  weights: number[],
  bassPc: number | null,
  flats: boolean,
): { symbol: string; score: number } | null {
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 1e-9) return null;
  const w = weights.map((x) => x / total);
  let best: { symbol: string; score: number } | null = null;
  for (let root = 0; root < 12; root++) {
    for (const t of TEMPLATES) {
      const inChord = t.ivs.map((iv) => mod12(root + iv));
      // A four-note chord needs its added tone to be really there (not just overtones).
      if (t.ivs.length === 4) {
        const triadAvg = (w[inChord[0]] + w[inChord[1]] + w[inChord[2]]) / 3;
        if (w[inChord[3]] < triadAvg * 0.6) continue;
      }
      let s = 0;
      for (let pc = 0; pc < 12; pc++) s += inChord.includes(pc) ? w[pc] : -0.6 * w[pc];
      s *= t.prior;
      if (bassPc !== null && bassPc === root) s += 0.12;
      if (w[root] < 0.05) s -= 0.2;
      if (!best || s > best.score)
        best = {
          symbol: pcName(root, flats).replace('♯', '#').replace('♭', 'b') + t.suffix,
          score: s,
        };
    }
  }
  return best && best.score > 0.25 ? best : null;
}

/** Chords per window (beats) from notes, merging repeats. */
export function chordsFromNotes(
  notes: Note[],
  windowBeats: number,
  flats: boolean,
  end?: number,
): ChordEvent[] {
  if (!notes.length) return [];
  const last = end ?? notes.reduce((e, n) => Math.max(e, n.start + n.dur), 0);
  const out: ChordEvent[] = [];
  for (let t = 0; t < last - 1e-6; t += windowBeats) {
    const w = new Array(12).fill(0);
    let bass: { pitch: number; w: number } | null = null;
    for (const n of notes) {
      const s = Math.max(t, n.start);
      const e = Math.min(t + windowBeats, n.start + n.dur);
      if (e <= s) continue;
      w[mod12(n.pitch)] += e - s;
      if (!bass || n.pitch < bass.pitch) bass = { pitch: n.pitch, w: e - s };
    }
    const m = matchChord(w, bass ? mod12(bass.pitch) : null, flats);
    if (m && out[out.length - 1]?.symbol !== m.symbol) out.push({ start: t, symbol: m.symbol });
  }
  return out;
}
