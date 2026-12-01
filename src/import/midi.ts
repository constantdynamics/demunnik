/**
 * MIDI import (briefing §10.2 c) via @tonejs/midi (MIT): choose a track for
 * the melody and optionally one for a second voice; chords are estimated from
 * the other (non-drum) tracks.
 */
import { Midi } from '@tonejs/midi';
import { chordsFromNotes } from '../domain/chords-from-notes';
import { barBeats, estimateKeyFromNotes, keyName, parseKey } from '../domain/theory';
import type { ChordEvent, Note } from '../domain/types';

export interface TrackInfo {
  index: number;
  name: string;
  channel: number;
  noteCount: number;
  lowest: number;
  highest: number;
  polyphony: number; // share of time with > 1 note
  drums: boolean;
}

export interface ParsedMidi {
  title: string;
  bpm: number;
  meter: [number, number];
  key?: string;
  tracks: TrackInfo[];
  notesOf(index: number): Note[];
  end: number; // beats
}

export function parseMidi(buf: ArrayBuffer): ParsedMidi {
  const midi = new Midi(buf);
  const ppq = midi.header.ppq || 480;
  const bpm = Math.round(midi.header.tempos[0]?.bpm ?? 100);
  const ts = midi.header.timeSignatures[0]?.timeSignature as [number, number] | undefined;
  const meter: [number, number] = ts && ts[0] > 0 && ts[1] > 0 ? [ts[0], ts[1]] : [4, 4];
  const ks = midi.header.keySignatures[0];
  const key = ks ? `${ks.key}${ks.scale === 'minor' ? 'm' : ''}` : undefined;
  const toNotes = (i: number): Note[] =>
    midi.tracks[i].notes
      .map((n) => ({
        pitch: n.midi,
        start: n.ticks / ppq,
        dur: Math.max(1 / 16, n.durationTicks / ppq),
      }))
      .sort((a, b) => a.start - b.start || b.pitch - a.pitch);
  const tracks: TrackInfo[] = midi.tracks.map((t, index) => {
    const ns = toNotes(index);
    let overlap = 0;
    for (let i = 1; i < ns.length; i++)
      if (ns[i].start < ns[i - 1].start + ns[i - 1].dur - 1e-3) overlap++;
    return {
      index,
      name: t.name || t.instrument?.name || `Spoor ${index + 1}`,
      channel: t.channel,
      noteCount: ns.length,
      lowest: ns.length ? Math.min(...ns.map((n) => n.pitch)) : 0,
      highest: ns.length ? Math.max(...ns.map((n) => n.pitch)) : 0,
      polyphony: ns.length ? overlap / ns.length : 0,
      drums: t.instrument?.percussion || t.channel === 9,
    };
  });
  const end = Math.max(
    0,
    ...midi.tracks.flatMap((t) => t.notes.map((n) => (n.ticks + n.durationTicks) / ppq)),
  );
  return {
    title: midi.header.name || '',
    bpm,
    meter,
    key,
    tracks: tracks.filter((t) => t.noteCount > 0),
    notesOf: toNotes,
    end,
  };
}

/** Highest note at each moment (for polyphonic tracks): the "skyline". */
export function skyline(notes: Note[]): Note[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start || b.pitch - a.pitch);
  const out: Note[] = [];
  for (const n of sorted) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.start - n.start) < 1e-3) continue; // same onset: keep the highest
    if (prev && prev.start + prev.dur > n.start) prev.dur = Math.max(1 / 16, n.start - prev.start);
    out.push({ ...n });
  }
  return out;
}

/** Guess the melody track: monophonic, many notes, mid-high register. */
export function guessMelodyTrack(p: ParsedMidi): number | null {
  const cands = p.tracks.filter((t) => !t.drums);
  if (!cands.length) return null;
  const score = (t: TrackInfo) =>
    t.noteCount *
    (1 - t.polyphony) *
    (t.highest >= 60 ? 1.2 : 0.7) *
    (/(melod|lead|vocal|zang|voice|stem)/i.test(t.name) ? 3 : 1);
  return [...cands].sort((a, b) => score(b) - score(a))[0].index;
}

export interface MidiImport {
  melody: Note[];
  /** The first chosen voice (null when none). */
  harmony: Note[] | null;
  /** extra (D37): every chosen voice, in the order asked. */
  harmonies: Note[][];
  chords: ChordEvent[];
  key: string;
  bpm: number;
  meter: [number, number];
}

/**
 * Melody, voices and chords from a MIDI file. `harmonyIdx` is one track, several
 * (D37: each becomes a voice of its own) or none. Chords come from the other
 * tracks, or from melody and voices when there are none.
 */
export function buildFromMidi(
  p: ParsedMidi,
  melodyIdx: number,
  harmonyIdx: number | number[] | null,
): MidiImport {
  const ids = harmonyIdx === null ? [] : Array.isArray(harmonyIdx) ? harmonyIdx : [harmonyIdx];
  const melody = skyline(p.notesOf(melodyIdx));
  const harmonies = ids.map((i) => skyline(p.notesOf(i)));
  const harmony = harmonies[0] ?? null;
  const key = p.key ?? estimateKeyFromNotes(melody);
  const flats = parseKey(key).flats;
  const others = p.tracks
    .filter((t) => !t.drums && t.index !== melodyIdx && !ids.includes(t.index))
    .flatMap((t) => p.notesOf(t.index));
  const source = others.length ? others : [...melody, ...harmonies.flat()];
  const chords = chordsFromNotes(
    source,
    barBeats(p.meter) / (p.meter[0] === 4 ? 2 : 1),
    flats,
    p.end,
  );
  return {
    melody,
    harmony,
    harmonies,
    chords,
    key: key || keyName(0, 'major'),
    bpm: p.bpm,
    meter: p.meter,
  };
}
