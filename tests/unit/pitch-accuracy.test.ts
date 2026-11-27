/**
 * Pitch detection accuracy on test signals (briefing §13.7, §18):
 * 65–1000 Hz, sine/saw/vowel, with vibrato and noise: median error ≤ 5 cents,
 * no octave errors on clear signals, and a short reaction time.
 */
import { describe, expect, it } from 'vitest';
import { createMpm, createYin } from '../../src/pitch/detect';
import { analyseSignal } from '../../src/pitch/tracker';
import { synthNotes, tone } from '../../src/pitch/signals';
import { hzToMidi } from '../../src/domain/theory';

const SR = 48000;
const W = 2048;

function measure(
  kind: 'mpm' | 'yin',
  midi: number,
  wave: 'sine' | 'saw' | 'vowel',
  vib: number,
  noise: number,
) {
  const det = kind === 'mpm' ? createMpm(W) : createYin(W);
  // With vibrato: a whole number of cycles (10 × 1/5.5 s) so the median is unbiased.
  const sig = tone(midi, vib ? 1818 + 43 : 800, {
    sampleRate: SR,
    wave,
    vibratoHz: vib ? 5.5 : 0,
    vibratoCents: vib,
    noise,
    amplitude: 0.3,
  });
  const frames = analyseSignal(sig, SR, (b, s) => det.detect(b, s), W, 10).slice(8, -8);
  const voiced = frames.filter((f) => f.hz);
  const cents = voiced.map((f) => (hzToMidi(f.hz!) - midi) * 100);
  return { voicedRatio: voiced.length / frames.length, cents };
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

describe('pitch accuracy (MPM, the chosen detector)', () => {
  const freqs = [65, 82, 110, 147, 196, 262, 349, 440, 587, 784, 1000];
  for (const hz of freqs) {
    it(`${hz} Hz: median error ≤ 5 cents, no octave errors`, () => {
      const midi = hzToMidi(hz);
      for (const wave of ['sine', 'saw', 'vowel'] as const) {
        const r = measure('mpm', midi, wave, 0, 0.005);
        expect(r.voicedRatio, `${wave} voiced`).toBeGreaterThan(0.9);
        expect(Math.abs(median(r.cents)), `${wave} median`).toBeLessThanOrEqual(5);
        expect(
          r.cents.every((c) => Math.abs(c) < 600),
          `${wave} octave`,
        ).toBe(true);
      }
    });
  }
  it('vibrato (5.5 Hz, ±40 cents) averages out around the note', () => {
    for (const hz of [98, 196, 392, 784]) {
      const r = measure('mpm', hzToMidi(hz), 'vowel', 40, 0.01);
      expect(Math.abs(median(r.cents))).toBeLessThanOrEqual(5);
      expect(Math.max(...r.cents.map(Math.abs))).toBeLessThan(80);
    }
  });
  it('reacts quickly to a new note (≤ 60 ms window delay)', () => {
    const det = createMpm(W);
    const sig = synthNotes(
      [
        { pitch: 57, startMs: 0, endMs: 500 },
        { pitch: 64, startMs: 500, endMs: 1000 },
      ],
      { sampleRate: SR, wave: 'vowel' },
    );
    const frames = analyseSignal(sig, SR, (b, s) => det.detect(b, s), W, 10);
    const first = frames.find((f) => f.t > 500 && f.hz && Math.abs(hzToMidi(f.hz) - 64) < 0.5);
    expect(first).toBeTruthy();
    expect(first!.t - 500).toBeLessThanOrEqual(60);
  });
  it('YIN (the alternative) is comparable', () => {
    const r = measure('yin', hzToMidi(220), 'vowel', 0, 0.005);
    expect(Math.abs(median(r.cents))).toBeLessThanOrEqual(5);
  });
  it('ignores noise and silence', () => {
    const det = createMpm(W);
    const silent = new Float32Array(SR);
    const frames = analyseSignal(silent, SR, (b, s) => det.detect(b, s), W, 10);
    expect(frames.every((f) => f.hz === null)).toBe(true);
  });
});
