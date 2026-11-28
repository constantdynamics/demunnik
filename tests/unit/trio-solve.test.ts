/**
 * The trio mode of the harmony search (D33): a line solved between fixed voices.
 * Without the option the search is the duet search (see golden.test.ts).
 */
import { describe, expect, it } from 'vitest';
import {
  inTrioBand,
  noteEvents,
  parallelCands,
  solve,
  trioBand,
  trioLeapCost,
  TRIO_PARALLEL_COST,
  type Cand,
  type CandFn,
  type EngineInput,
  type TrioSolve,
} from '../../src/domain/harmony';
import { mod12, parseChord, parseKey } from '../../src/domain/theory';
import type { ChordEvent } from '../../src/domain/types';

const C = parseKey('C');
const G = parseKey('G');

/** One quarter note per pitch, no rests: only the last event ends a phrase. */
function input(pitches: number[], chords: ChordEvent[] = [], key = C): EngineInput {
  return {
    melody: pitches.map((p, i) => ({ pitch: p, start: i, dur: 1 })),
    chords,
    key,
    meter: [4, 4],
    range: { lowest: 40, highest: 90 },
    placement: 'onder',
  };
}

const open = () => trioBand(null, null, true);

/** Fixed candidates per event: [pitch, cost][] for event t. */
function fixed(table: [number, number][][]): CandFn {
  return (ev) => {
    const t = Math.round(ev.start);
    return table[t].map(([pitch, cost]): Cand => ({ pitch, cost, why: `kandidaat ${pitch}` }));
  };
}

describe('trio band', () => {
  it('lies strictly between the neighbours and within an octave of each', () => {
    expect(trioBand(60, 75, false)).toEqual({ lo: 60, hi: 75, equalOk: false, min: 63, max: 72 });
    expect(trioBand(null, 72, true)).toEqual({ lo: -Infinity, hi: 72, equalOk: true, min: 60 });
    const b = trioBand(60, 67, false);
    expect([59, 60, 61, 66, 67, 68].map((p) => inTrioBand(p, b))).toEqual([
      false,
      false,
      true,
      true,
      false,
      false,
    ]);
    // Equal to a neighbour only where allowed (the end of a phrase).
    expect(inTrioBand(60, trioBand(60, 67, true))).toBe(true);
    expect(inTrioBand(67, trioBand(60, 67, true))).toBe(true);
    // The octave limit is inclusive and holds also when equal is allowed.
    expect(inTrioBand(72, trioBand(60, null, true))).toBe(true);
    expect(inTrioBand(73, trioBand(60, null, true))).toBe(false);
  });
});

describe('solve in trio mode', () => {
  it('avoids consecutive fifths against a fixed voice when an alternative exists', () => {
    const mel = [72, 74, 76, 77, 79];
    const low = mel.map((m) => m - 12);
    const inp = input(mel);
    const events = noteEvents(inp, inp.melody);
    // Candidate a fifth above the fixed low voice (cheap) or a third below the melody.
    const cands = fixed(
      mel.map((m, t) => [
        [low[t] + 7, 0],
        [m - 4, 1],
      ]),
    );
    const fifthAt = (pitches: number[]) => pitches.map((p, t) => mod12(p - low[t]) === 7);
    // The duet search only knows the melody: it takes the cheap fifths throughout.
    const duet = solve(events, cands, inp, 0, { holdBonus: 0.05 });
    expect(fifthAt(duet.notes.map((n) => n.pitch))).toEqual([true, true, true, true, true]);
    const trio: TrioSolve = {
      voices: [mel, low],
      outer: 1,
      band: (t) => trioBand(low[t], mel[t], events[t].last),
    };
    const solved = solve(events, cands, inp, 0, { holdBonus: 0.05, trio });
    const f = fifthAt(solved.notes.map((n) => n.pitch));
    for (let t = 1; t < f.length; t++) expect(f[t - 1] && f[t], `tel ${t}`).toBe(false);
    expect(solved.cost).toBeLessThan(TRIO_PARALLEL_COST);
  });

  it('keeps every note inside its band; equal to a neighbour only at a phrase end', () => {
    const mel = [72, 74, 72, 71, 72];
    const inp = input(mel);
    const events = noteEvents(inp, inp.melody);
    const row: [number, number][] = [];
    for (let p = 55; p <= 80; p++) row.push([p, p === 65 || p === 66 ? 0 : 2]);
    const cands = fixed(mel.map(() => row));
    const solved = solve(events, cands, inp, 0, {
      holdBonus: 0.05,
      trio: { voices: [mel], band: (t) => trioBand(60, 65, events[t].last) },
    });
    const pitches = solved.notes.map((n) => n.pitch);
    for (const p of pitches.slice(0, -1)) {
      expect(p).toBeGreaterThan(60);
      expect(p).toBeLessThan(65);
    }
    expect(pitches[pitches.length - 1]).toBe(65);
    // An inclusive max narrows it further.
    const capped = solve(events, cands, inp, 0, {
      holdBonus: 0.05,
      trio: { voices: [mel], band: () => ({ lo: 55, hi: 80, equalOk: false, max: 62 }) },
    });
    for (const n of capped.notes) expect(n.pitch).toBeLessThanOrEqual(62);
  });

  it('an empty band takes the +25 fallback with all candidates', () => {
    const mel = [72, 74, 76, 74];
    const inp = input(mel);
    const events = noteEvents(inp, inp.melody);
    const row: [number, number][] = [62, 64, 65, 67].map((p) => [p, 0]);
    const cands = fixed(mel.map(() => row));
    const free = solve(events, cands, inp, 0, {
      holdBonus: 0.05,
      trio: { voices: [mel], band: open },
    });
    const empty = solve(events, cands, inp, 0, {
      holdBonus: 0.05,
      trio: { voices: [mel], band: () => trioBand(60, 61, false) },
    });
    expect(empty.notes).toHaveLength(mel.length);
    expect(empty.notes).toEqual(free.notes);
    expect(empty.cost - free.cost).toBeCloseTo(25 * mel.length, 9);
  });

  it('adds the node cost', () => {
    const mel = [72, 74, 76];
    const inp = input(mel);
    const events = noteEvents(inp, inp.melody);
    const row: [number, number][] = [];
    for (let p = 60; p <= 70; p++) row.push([p, 0]);
    const solved = solve(events, fixed(mel.map(() => row)), inp, 0, {
      holdBonus: 0.05,
      trio: { voices: [mel], band: open, nodeCost: (_t, p) => (p === 63 ? 0 : 5) },
    });
    expect(solved.notes.map((n) => n.pitch)).toEqual([63, 63, 63]);
  });

  it('prices each step: parallels against any voice, motion against the melody, hidden in the outer pair', () => {
    const inp = input([72, 74]);
    const events = noteEvents(inp, inp.melody);
    const cost = (path: [number, number], voices: (number | null)[][], outer?: number) =>
      solve(events, fixed([[[path[0], 0]], [[path[1], 0]]]), inp, 0, {
        holdBonus: 0.4,
        trio: { voices, outer, band: open },
      }).cost;
    const up: [number, number] = [64, 65];
    const base = cost(up, [[72, 74]]);
    // Consecutive fifths with a second voice; the hidden fifth only counts in the outer pair.
    expect(
      cost(up, [
        [72, 74],
        [57, 58],
      ]) - base,
    ).toBeCloseTo(TRIO_PARALLEL_COST, 9);
    expect(
      cost(
        up,
        [
          [72, 74],
          [57, 58],
        ],
        1,
      ) - base,
    ).toBeCloseTo(TRIO_PARALLEL_COST + 1, 9);
    // Consecutive octaves too.
    expect(
      cost(up, [
        [72, 74],
        [52, 53],
      ]) - base,
    ).toBeCloseTo(TRIO_PARALLEL_COST, 9);
    // Contrary motion is rewarded against the melody only.
    const still = cost(up, [[72, 72]]);
    expect(cost(up, [[74, 72]]) - still).toBeCloseTo(-0.2, 9);
    expect(
      cost(up, [
        [72, 72],
        [70, 67],
      ]) - still,
    ).toBeCloseTo(0, 9);
    // Holding while the melody moves earns the hold bonus; another voice moving does not.
    const hold: [number, number] = [64, 64];
    const both = cost(hold, [[72, 72]]);
    expect(cost(hold, [[72, 74]]) - both).toBeCloseTo(-0.4, 9);
    expect(
      cost(hold, [
        [72, 72],
        [76, 77],
      ]) - both,
    ).toBeCloseTo(0, 9);
    // A silent voice counts for nothing.
    expect(
      cost(up, [
        [72, 74],
        [null, 58],
      ]) - base,
    ).toBeCloseTo(0, 9);
  });

  it('prices a leap the validator calls a fout like a parallel', () => {
    // Tritone, wider than a sixth (not the octave), augmented second (F→G♯ over E in A minor).
    expect([66, 70, 71, 73, 79].map((b) => trioLeapCost(60, b, C))).toEqual(
      Array(5).fill(TRIO_PARALLEL_COST),
    );
    expect([60, 62, 64, 65, 67, 69, 72].map((b) => trioLeapCost(60, b, C))).toEqual(
      Array(7).fill(0),
    );
    const Am = parseKey('Am');
    expect(trioLeapCost(65, 68, Am, parseChord('Dm'), parseChord('E'))).toBe(TRIO_PARALLEL_COST);
    // The trio search takes the dearer note to avoid a tritone leap; across a rest it may leap.
    const inp = input([72, 74]);
    const events = noteEvents(inp, inp.melody);
    // The tritone leap costs 14 in the duet search, less than the 20 of the other note.
    const cands = fixed([
      [[60, 0]],
      [
        [66, 0],
        [65, 20],
      ],
    ]);
    const trio = (evs: typeof events) =>
      solve(evs, cands, inp, 0, {
        holdBonus: 0,
        trio: { voices: [[72, 74]], band: open },
      }).notes.map((n) => n.pitch);
    expect(trio(events)).toEqual([60, 65]);
    expect(trio(events.map((ev, t) => (t ? { ...ev, gapBefore: 1 } : ev)))).toEqual([60, 66]);
  });

  it('with only the melody and the duet side as band, it finds the duet line', () => {
    const mel = [67, 69, 71, 72, 74, 72, 71, 69, 67];
    const chords = [
      { start: 0, symbol: 'G' },
      { start: 4, symbol: 'D' },
      { start: 6, symbol: 'G' },
    ];
    const inp = input(mel, chords, G);
    const events = noteEvents(inp, inp.melody);
    const cands = parallelCands(-2, 'onder', [3, 4, 8, 9, 7], inp);
    const duet = solve(events, cands, inp, 0, { holdBonus: 0.05 });
    const pitches = duet.notes.map((n) => n.pitch);
    // Premise: the duet line has no consecutive perfect intervals with the melody.
    for (let t = 1; t < mel.length; t++) {
      const a = mod12(Math.abs(mel[t - 1] - pitches[t - 1]));
      const b = mod12(Math.abs(mel[t] - pitches[t]));
      expect(a === b && (a === 0 || a === 7)).toBe(false);
    }
    const trio = solve(events, cands, inp, 0, {
      holdBonus: 0.05,
      trio: {
        voices: [mel],
        outer: 0,
        band: (t) => ({ lo: -Infinity, hi: mel[t], equalOk: events[t].last }),
      },
    });
    expect(trio.notes).toEqual(duet.notes);
    expect(trio.cost).toBeCloseTo(duet.cost, 9);
  });

  it('works at real pitch only', () => {
    const inp = input([72, 74]);
    const events = noteEvents(inp, inp.melody);
    expect(() =>
      solve(events, fixed([[[64, 0]], [[65, 0]]]), inp, -12, {
        holdBonus: 0,
        trio: { voices: [[72, 74]], band: open },
      }),
    ).toThrow(/offset 0/);
  });
});
