/**
 * Explanations for notes of any line (authored, imported or sung): the
 * interval to the melody and the function within the chord.
 */
import { chordDisplay, chordToneFunction, intervalName, parseChord } from './theory';
import { chordAt } from './timeline';
import type { ChordEvent, HarmonyNote, Note } from './types';

export function explainNote(n: Note, melody: Note[], chords: ChordEvent[]): string {
  const mel = melody.find((m) => m.start <= n.start + 1e-6 && m.start + m.dur > n.start + 1e-6);
  const parts: string[] = [];
  if (mel) {
    const d = n.pitch - mel.pitch;
    parts.push(d === 0 ? 'unisono' : `${intervalName(Math.abs(d))} ${d > 0 ? 'boven' : 'onder'}`);
  }
  const c = chordAt(chords, n.start + 1e-6) ?? chords[0];
  if (c) {
    const info = parseChord(c.symbol);
    const fn = chordToneFunction(n.pitch, info);
    if (fn) parts.push(`${fn} van ${chordDisplay(c.symbol)}`);
    else parts.push('doorgangsnoot');
  }
  return parts.join(' · ');
}

export function explainLine(notes: Note[], melody: Note[], chords: ChordEvent[]): HarmonyNote[] {
  return notes.map((n) => ({ ...n, why: explainNote(n, melody, chords) }));
}
