/**
 * Compact note notation for hand-written content:
 *   'G4:2'   a note and its length in beats
 *   'R:1'    a rest
 *   '~G4:.5' a melisma: the previous syllable continues onto this note
 *   '|'      bar line (ignored, for readability; checked against the meter)
 * Lyrics: syllables separated by spaces or hyphens ('A-ma-zing grace').
 */
import { parseNoteName } from '../domain/theory';
import type { ChordEvent, HarmonyNote, Note } from '../domain/types';

export interface ParsedNotes {
  notes: (Note & { melisma?: boolean })[];
  length: number; // beats
  barErrors: number[]; // bar indices whose length differs from the meter
}

export function parseNotation(src: string, barLength?: number, start = 0): ParsedNotes {
  const notes: (Note & { melisma?: boolean })[] = [];
  let t = start;
  let barStart = start;
  let bar = 0;
  const barErrors: number[] = [];
  const tokens = src.trim().split(/\s+/);
  for (const tok of tokens) {
    if (tok === '|' || tok === '||') {
      if (barLength && bar > 0 && Math.abs(t - barStart - barLength) > 1e-6) barErrors.push(bar);
      bar++;
      barStart = t;
      continue;
    }
    const m = /^(~?)([A-Ga-g][#b]?-?\d|R):([\d.]+)$/.exec(tok);
    if (!m) throw new Error(`Onbekend token in notatie: "${tok}"`);
    const dur = Number(m[3]);
    if (m[2] === 'R') {
      t += dur;
      continue;
    }
    const pitch = parseNoteName(m[2].toUpperCase().replace(/^([A-G])B/, '$1b'));
    if (pitch === null) throw new Error(`Onbekende noot: "${m[2]}"`);
    notes.push({ pitch, start: t, dur, melisma: m[1] === '~' });
    t += dur;
  }
  return { notes, length: t - start, barErrors };
}

export function syllables(lyrics: string): string[] {
  return lyrics
    .trim()
    .split(/\s+/)
    .flatMap((w) => {
      const parts = w.split('-');
      return parts.map((p, i) => (i < parts.length - 1 ? `${p}-` : p));
    })
    .filter((s) => s.length > 0);
}

/** Attach syllables to non-melisma notes, in order. Throws when counts differ. */
export function withLyrics(notes: (Note & { melisma?: boolean })[], lyrics: string): Note[] {
  const syl = syllables(lyrics);
  const singable = notes.filter((n) => !n.melisma);
  if (syl.length !== singable.length) {
    throw new Error(`Tekst heeft ${syl.length} lettergrepen, melodie ${singable.length} noten.`);
  }
  let i = 0;
  return notes.map(({ melisma, ...n }) => (melisma ? { ...n } : { ...n, lyric: syl[i++] }));
}

export function stripMelisma(notes: (Note & { melisma?: boolean })[]): Note[] {
  return notes.map(({ melisma: _m, ...n }) => n);
}

/** 'G:3 | G:2 D:1' → chord events from `start`. */
export function parseChordLine(src: string, start = 0): { chords: ChordEvent[]; length: number } {
  const chords: ChordEvent[] = [];
  let t = start;
  for (const tok of src.trim().split(/\s+/)) {
    if (tok === '|' || tok === '||') continue;
    const m = /^([^:]+):([\d.]+)$/.exec(tok);
    if (!m) throw new Error(`Onbekend akkoordtoken: "${tok}"`);
    const prev = chords[chords.length - 1];
    if (!prev || prev.symbol !== m[1]) chords.push({ start: t, symbol: m[1] });
    t += Number(m[2]);
  }
  return { chords, length: t - start };
}

export function harmonyFromNotation(
  src: string,
  barLength: number,
  why?: (n: Note) => string,
): HarmonyNote[] {
  const { notes } = parseNotation(src, barLength);
  return stripMelisma(notes).map((n) => (why ? { ...n, why: why(n) } : n));
}

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

function fmtDur(d: number): string {
  const r = Math.round(d * 1000) / 1000;
  return String(r).replace(/^0\./, '.');
}

/** Notes → compact notation with rests and bar lines (inverse of parseNotation). */
export function toNotation(notes: Note[], barLength: number): string {
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  const out: string[] = [];
  let t = 0;
  let nextBar = barLength;
  const pushBarLines = (until: number) => {
    while (until >= nextBar - 1e-6) {
      out.push('|');
      nextBar += barLength;
    }
  };
  for (const n of sorted) {
    if (n.start > t + 1e-6) {
      out.push(`R:${fmtDur(n.start - t)}`);
      t = n.start;
    }
    pushBarLines(t);
    const name = `${NAMES[((n.pitch % 12) + 12) % 12]}${Math.floor(n.pitch / 12) - 1}`;
    out.push(`${name}:${fmtDur(n.dur)}`);
    t = n.start + n.dur;
  }
  return out.join(' ').replace(/\| \|/g, '|').trim();
}
