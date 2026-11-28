/**
 * Shared scoring fixtures: a melody and a third-below line (700 ms per note)
 * and synthetic sung pitch tracks for them. Used by scoring.test.ts and by the
 * golden snapshot, so both judge exactly the same signals.
 */
import { createMpm } from '../../src/pitch/detect';
import { analyseSignal } from '../../src/pitch/tracker';
import { synthNotes, type SynthOptions } from '../../src/pitch/signals';
import type { PitchFrame, ScoringInput, TimedNote } from '../../src/domain/types';

const SR = 22050;
const det = createMpm(1024);

const MEL = [67, 69, 71, 72, 74, 72, 71, 67];
const TGT = [64, 66, 67, 69, 71, 69, 67, 64];
const LYR = ['A', 'ma', 'zing', 'grace', 'how', 'sweet', 'the', 'sound'];
const note = (p: number, i: number, lyric?: string): TimedNote => ({
  pitch: p,
  startMs: i * 700,
  endMs: (i + 1) * 700,
  lyric,
});
export const melody = MEL.map((p, i) => note(p, i));
export const target = TGT.map((p, i) => note(p, i, LYR[i]));
export const input: ScoringInput = {
  target,
  melody,
  tolerance: 'normaal',
  a4: 440,
  keyTonic: 7,
  keyMode: 'major',
};

/** The pitch track the detector hears when these notes are sung (deterministic). */
export function track(notes: TimedNote[], o: Partial<SynthOptions> = {}): PitchFrame[] {
  const sig = synthNotes(notes, {
    sampleRate: SR,
    wave: 'vowel',
    vibratoHz: 5.5,
    vibratoCents: 35,
    noise: 0.003,
    durationMs: 6200,
    ...o,
  });
  return analyseSignal(sig, SR, (b, s) => det.detect(b, s), 1024, 10);
}
