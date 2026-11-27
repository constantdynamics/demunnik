/**
 * Scoring on real signals: synthetic singing → MPM detector + tracker →
 * pitch track → verdict. The same scenarios as the end-to-end tests (§13.7).
 */
import { describe, expect, it } from 'vitest';
import { createMpm } from '../../src/pitch/detect';
import { analyseSignal } from '../../src/pitch/tracker';
import { synthNotes, type SynthOptions } from '../../src/pitch/signals';
import {
  classifyFree,
  frameCredit,
  scoreFree,
  scoreTake,
  TOLERANCE_CENTS,
} from '../../src/domain/scoring';
import { chooseTip, chooseFreeTip } from '../../src/domain/tips';
import { parseKey } from '../../src/domain/theory';
import type { PitchFrame, ScoringInput, TimedNote } from '../../src/domain/types';

const SR = 22050;
const det = createMpm(1024);

// Melody and a third-below line, 700 ms per note.
const MEL = [67, 69, 71, 72, 74, 72, 71, 67];
const TGT = [64, 66, 67, 69, 71, 69, 67, 64];
const LYR = ['A', 'ma', 'zing', 'grace', 'how', 'sweet', 'the', 'sound'];
const note = (p: number, i: number, lyric?: string): TimedNote => ({
  pitch: p,
  startMs: i * 700,
  endMs: (i + 1) * 700,
  lyric,
});
const melody = MEL.map((p, i) => note(p, i));
const target = TGT.map((p, i) => note(p, i, LYR[i]));
const input: ScoringInput = {
  target,
  melody,
  tolerance: 'normaal',
  a4: 440,
  keyTonic: 7,
  keyMode: 'major',
};

function track(notes: TimedNote[], o: Partial<SynthOptions> = {}): PitchFrame[] {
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

const ctx = (attempt = 0) => ({
  attempt,
  key: parseKey('G'),
  noteNames: 'letters' as const,
  kind: 'terts-onder' as const,
  tolerance: 'normaal' as const,
  support: 0,
  streak: 1,
  masteryStreak: 3,
  mastered: false,
});

describe('scoring the given second voice', () => {
  it('right line → Raak', () => {
    const r = scoreTake(track(target), input);
    expect(r.verdict).toBe('raak');
    expect(r.score.total).toBeGreaterThanOrEqual(90);
    expect(Math.abs(r.score.meanCents)).toBeLessThan(8);
  });
  it('40 cents low → Bijna with the "te laag" tip', () => {
    const r = scoreTake(track(target, { centsOffset: -40 }), input);
    expect(r.verdict).toBe('bijna');
    expect(r.score.meanCents).toBeLessThan(-25);
    const tip = chooseTip(r, ctx());
    expect(tip.id).toBe('te-laag');
    expect(tip.text).toMatch(/te laag/);
  });
  it('melody sung → melody capture tip', () => {
    const r = scoreTake(track(melody), input);
    expect(r.verdict).toBe('nog-eens');
    expect(r.score.melodyCaptureRatio).toBeGreaterThan(0.5);
    const tip = chooseTip(r, ctx());
    expect(tip.id).toBe('melodievangst');
    expect(tip.text).toMatch(/\*A\*/);
  });
  it('an octave lower → Raak with an octave note', () => {
    const r = scoreTake(track(target, { octave: -1 }), input);
    expect(r.score.octaveShift).toBe(-1);
    expect(r.verdict).toBe('raak');
    expect(chooseTip(r, ctx()).text).toMatch(/octaaf lager/);
  });
  it('silence → not heard, no score', () => {
    const r = scoreTake(track([]), input);
    expect(r.verdict).toBe('niet-gehoord');
    expect(r.score.total).toBe(0);
    expect(chooseTip(r, ctx()).text).toMatch(/Ik hoorde je niet|bijna niets/);
  });
  it('late entry → timing drops and the entry tip', () => {
    const r = scoreTake(track(target, { timeOffsetMs: 320 }), input);
    expect(r.score.timing).toBeLessThan(60);
    expect(r.verdict).not.toBe('raak');
    expect(chooseTip(r, ctx()).id).toBe('inzet-laat');
  });
  it('one wrong note → names target and sung note', () => {
    const wrong = target.map((n, i) => (i === 3 ? { ...n, pitch: n.pitch - 2 } : n));
    const r = scoreTake(track(wrong), input);
    const tip = chooseTip(r, ctx());
    expect(tip.id).toBe('verkeerde-noot');
    // The opening word follows the verdict (never "Bijna" under "Nog eens").
    if (r.verdict === 'nog-eens') expect(tip.text).toMatch(/^Nog niet/);
    expect(tip.text).toMatch(/\*grace\*.*A.*G/);
  });
  it('is reproducible from the stored pitch track', () => {
    const t = track(target, { centsOffset: -20 });
    const a = scoreTake(t, input);
    const b = scoreTake(JSON.parse(JSON.stringify(t)), JSON.parse(JSON.stringify(input)));
    expect(b).toEqual(a);
  });
  it('tolerance settings change the strictness', () => {
    const t = track(target, { centsOffset: -22 });
    const strict = scoreTake(t, { ...input, tolerance: 'streng' });
    const mild = scoreTake(t, { ...input, tolerance: 'mild' });
    expect(strict.score.total).toBeLessThan(mild.score.total);
    expect(TOLERANCE_CENTS.streng.green).toBe(15);
  });
  it('frame credit falls off beyond green', () => {
    const tol = TOLERANCE_CENTS.normaal;
    expect(frameCredit(10, tol)).toBe(1);
    expect(frameCredit(50, tol)).toBeCloseTo(0.25);
    expect(frameCredit(80, tol)).toBe(0);
  });
});

describe('free mode', () => {
  const chords = [{ startMs: 0, endMs: 6000, symbol: 'G', pcs: [7, 11, 2], root: 7 }];
  it('classifies intervals against melody and chord', () => {
    expect(classifyFree(64, 67, chords[0]).cls).toBe('passend'); // sixth below
    expect(classifyFree(66, 67, chords[0]).cls).toBe('schurend'); // second
    expect(classifyFree(55, 67, chords[0]).cls).toBe('melodie'); // octave
  });
  it('a line in thirds scores well; the melody scores low on own line', () => {
    const good = scoreFree(track(target), melody, chords, 'normaal', 440, 5600);
    expect(good.passend).toBeGreaterThan(80);
    expect(good.eigenLijn).toBeGreaterThan(90);
    expect(good.moments.some((m) => m.kind === 'mooi')).toBe(true);
    const onMel = scoreFree(track(melody), melody, chords, 'normaal', 440, 5600);
    expect(onMel.eigenLijn).toBeLessThan(20);
    expect(chooseFreeTip(onMel, 0).id).toBe('vrij-melodie');
  });
});

describe('tips', () => {
  it('never use forbidden words', () => {
    const scenarios = [
      track(target),
      track(target, { centsOffset: -40 }),
      track(melody),
      track([]),
      track(target, { timeOffsetMs: 320 }),
    ];
    for (const t of scenarios) {
      for (let a = 0; a < 3; a++) {
        const tip = chooseTip(scoreTake(t, input), ctx(a));
        expect(tip.text).not.toMatch(/\bfout\b|\bslecht\b|harder/i);
      }
    }
  });
});
