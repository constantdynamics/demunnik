/**
 * Time helpers: beats ↔ milliseconds, slicing notes and chords for a unit
 * (phrase, section or whole song), transposition.
 */
import { parseChord } from './theory';
import type { Beat, ChordEvent, Note, Section, Song, TimedChord, TimedNote } from './types';

export const msPerBeat = (bpm: number, tempo = 1): number => 60000 / (bpm * tempo);

export interface Span {
  start: Beat;
  end: Beat;
}

export function songEnd(song: Pick<Song, 'melody' | 'chords' | 'sections'>): Beat {
  const m = song.melody.reduce((e, n) => Math.max(e, n.start + n.dur), 0);
  const s = song.sections.reduce((e, x) => Math.max(e, x.end), 0);
  const c = song.chords.length ? song.chords[song.chords.length - 1].start + 1 : 0;
  return Math.max(m, s, c);
}

/** Notes overlapping the span, clipped to it. */
export function notesInSpan<T extends Note>(notes: T[], span: Span): T[] {
  const out: T[] = [];
  for (const n of notes) {
    const s = Math.max(n.start, span.start);
    const e = Math.min(n.start + n.dur, span.end);
    if (e - s > 1e-6) out.push({ ...n, start: s, dur: e - s });
  }
  return out;
}

export function transposeNotes<T extends Note>(notes: T[], semitones: number): T[] {
  if (!semitones) return notes;
  return notes.map((n) => ({ ...n, pitch: n.pitch + semitones }));
}

/** Convert beat-based notes to ms relative to `origin` (the unit start). */
export function timeNotes(
  notes: (Note & { why?: string })[],
  origin: Beat,
  bpm: number,
  tempo: number,
  transpose = 0,
): TimedNote[] {
  const mpb = msPerBeat(bpm, tempo);
  return notes.map((n) => ({
    pitch: n.pitch + transpose,
    startMs: (n.start - origin) * mpb,
    endMs: (n.start + n.dur - origin) * mpb,
    lyric: n.lyric,
    why: n.why,
  }));
}

/** Chord active at a beat (last chord starting at or before it). */
export function chordAt(chords: ChordEvent[], beat: Beat): ChordEvent | undefined {
  let found: ChordEvent | undefined;
  for (const c of chords) {
    if (c.start <= beat + 1e-6) found = c;
    else break;
  }
  return found;
}

export function sortedChords(chords: ChordEvent[]): ChordEvent[] {
  return [...chords].sort((a, b) => a.start - b.start);
}

/** Chord segments clipped to a span, as [start, end) beats. */
export function chordSegments(
  chords: ChordEvent[],
  span: Span,
): { start: Beat; end: Beat; symbol: string }[] {
  const sorted = sortedChords(chords);
  const out: { start: Beat; end: Beat; symbol: string }[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i].start;
    const e = i + 1 < sorted.length ? sorted[i + 1].start : Infinity;
    const cs = Math.max(s, span.start);
    const ce = Math.min(e, span.end);
    if (ce - cs > 1e-6) out.push({ start: cs, end: ce, symbol: sorted[i].symbol });
  }
  // A span before the first chord: extend the first chord backwards (pickup bars).
  if (sorted.length && span.start < sorted[0].start && out.length) {
    out[0] = { ...out[0], start: span.start };
  }
  return out;
}

export function timeChords(
  chords: ChordEvent[],
  span: Span,
  bpm: number,
  tempo: number,
  transposeSymbol: (s: string) => string = (s) => s,
  transpose = 0,
): TimedChord[] {
  const mpb = msPerBeat(bpm, tempo);
  return chordSegments(chords, span).map((seg) => {
    const sym = transposeSymbol(seg.symbol);
    const info = parseChord(seg.symbol);
    return {
      startMs: (seg.start - span.start) * mpb,
      endMs: (seg.end - span.start) * mpb,
      symbol: sym,
      pcs: info.pcs.map((p) => (p + transpose + 1200) % 12),
      root: (info.root + transpose + 1200) % 12,
    };
  });
}

export function sectionById(song: Song, id: string): Section | undefined {
  return song.sections.find((s) => s.id === id);
}

export function midiRange(notes: Note[]): [number, number] | null {
  if (!notes.length) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const n of notes) {
    lo = Math.min(lo, n.pitch);
    hi = Math.max(hi, n.pitch);
  }
  return [lo, hi];
}
