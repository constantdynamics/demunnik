import { describe, expect, it } from 'vitest';
import { amazingGrace } from '../../src/content/songs/amazing-grace';
import {
  choosePlacement,
  ENGINE_KINDS,
  generateLine,
  suggestTranspose,
  validateLine,
  type EngineInput,
} from '../../src/domain/harmony';
import { fitLineToRange, songView, suggestedLine } from '../../src/domain/songview';
import { mod12, parseChord, parseKey } from '../../src/domain/theory';
import type { Note } from '../../src/domain/types';

const G = parseKey('G');

function scaleInput(
  range = { lowest: 55, highest: 79 },
  placement: 'boven' | 'onder' = 'boven',
): EngineInput {
  // G major scale up and down, half notes on G, D and G chords.
  const pitches = [67, 69, 71, 72, 74, 72, 71, 69, 67];
  const melody: Note[] = pitches.map((p, i) => ({ pitch: p, start: i, dur: 1 }));
  return {
    melody,
    chords: [
      { start: 0, symbol: 'G' },
      { start: 4, symbol: 'D' },
      { start: 6, symbol: 'G' },
    ],
    key: G,
    meter: [4, 4],
    range,
    placement,
  };
}

describe('harmony engine', () => {
  it('builds diatonic thirds above, with chord tones on strong beats', () => {
    const line = generateLine('terts-boven', scaleInput());
    expect(line.notes).toHaveLength(9);
    const input = scaleInput();
    line.notes.forEach((n, i) => {
      const mel = input.melody[i];
      expect(n.pitch).toBeGreaterThan(mel.pitch); // never crosses
      expect(n.pitch - mel.pitch).toBeLessThanOrEqual(9); // within a sixth
    });
    // First note: G → B (major third, chord tone of G).
    expect(line.notes[0].pitch).toBe(71);
    expect(line.notes[0].why).toContain('grote terts boven');
  });

  it('explains every note', () => {
    for (const kind of ENGINE_KINDS) {
      const line = generateLine(kind, scaleInput());
      expect(line.notes.length).toBeGreaterThan(0);
      for (const n of line.notes) expect(n.why, kind).toBeTruthy();
    }
  });

  it('keeps chord tones on strong beats for terts onder and sext onder', () => {
    for (const kind of ['terts-onder', 'sext-onder'] as const) {
      const input = scaleInput({ lowest: 48, highest: 72 }, 'onder');
      const line = generateLine(kind, input);
      for (const n of line.notes) {
        if (n.start % 2 !== 0) continue;
        const sym = n.start < 4 ? 'G' : n.start < 6 ? 'D' : 'G';
        expect(parseChord(sym).pcs, `${kind} at ${n.start}`).toContain(mod12(n.pitch));
      }
    }
  });

  it('drone and roots follow tonic and chords', () => {
    const input = scaleInput({ lowest: 43, highest: 64 }, 'onder');
    const bordun = generateLine('bordun', input);
    expect(new Set(bordun.notes.map((n) => mod12(n.pitch)))).toEqual(new Set([7]));
    const roots = generateLine('grondtonen', input);
    expect(roots.notes.map((n) => mod12(n.pitch))).toEqual([7, 2, 7]);
  });

  it('stays inside the range by shifting octaves, with a remark', () => {
    const line = generateLine('terts-boven', scaleInput({ lowest: 43, highest: 66 }));
    expect(line.notes.every((n) => n.pitch >= 43 && n.pitch <= 66)).toBe(true);
    expect(line.remarks?.join(' ')).toMatch(/lager gelegd/);
    // Shifted below the melody, the line counts as "onder".
    expect(line.placement).toBe('onder');
  });

  it('generates rule-abiding lines for Amazing Grace in all voice types', () => {
    for (const range of [
      { lowest: 40, highest: 60 },
      { lowest: 48, highest: 69 },
      { lowest: 60, highest: 81 },
    ]) {
      const view = songView(amazingGrace, range);
      for (const line of view.lines.filter((l) => l.source === 'engine')) {
        const errs = validateLine(line, {
          melody: view.melody,
          chords: view.chords,
          key: view.key,
          meter: [3, 4],
        }).filter((i) => i.severity === 'fout');
        expect(errs, `${line.id} ${JSON.stringify(range)}`).toEqual([]);
      }
    }
  });

  it('authored lines of Amazing Grace pass validation', () => {
    for (const h of amazingGrace.harmonies) {
      const issues = validateLine(h, {
        melody: amazingGrace.melody,
        chords: amazingGrace.chords,
        key: G,
        meter: [3, 4],
      });
      expect(issues.filter((i) => i.severity === 'fout')).toEqual([]);
    }
  });

  it('validation catches crossing, parallel octaves, tritone and big leaps', () => {
    const melody: Note[] = [
      { pitch: 67, start: 0, dur: 1 },
      { pitch: 69, start: 1, dur: 1 },
      { pitch: 71, start: 2, dur: 1 },
      { pitch: 72, start: 3, dur: 1 },
    ];
    const ctx = {
      melody,
      chords: [{ start: 0, symbol: 'G' }],
      key: G,
      meter: [4, 4] as [number, number],
    };
    const crossing = validateLine(
      { kind: 'eigen', placement: 'onder', notes: [{ pitch: 70, start: 0, dur: 1 }] },
      ctx,
    );
    expect(crossing.some((i) => i.rule === 'kruisen')).toBe(true);
    const octaves = validateLine(
      {
        kind: 'eigen',
        placement: 'onder',
        notes: [
          { pitch: 55, start: 0, dur: 1 },
          { pitch: 57, start: 1, dur: 1 },
        ],
      },
      ctx,
    );
    expect(octaves.some((i) => i.rule === 'parallel' && i.severity === 'fout')).toBe(true);
    const tritone = validateLine(
      {
        kind: 'eigen',
        placement: 'onder',
        notes: [
          { pitch: 59, start: 0, dur: 1 },
          { pitch: 65, start: 1, dur: 1 },
        ],
      },
      ctx,
    );
    expect(tritone.some((i) => i.rule === 'overmatig')).toBe(true);
    const leap = validateLine(
      {
        kind: 'eigen',
        placement: 'onder',
        notes: [
          { pitch: 43, start: 0, dur: 1 },
          { pitch: 54, start: 1, dur: 1 },
        ],
      },
      ctx,
    );
    expect(leap.some((i) => i.rule === 'sprong')).toBe(true);
  });

  it('chooses above or below from the range', () => {
    const melody = scaleInput().melody;
    expect(choosePlacement(melody, { lowest: 64, highest: 84 })).toBe('boven');
    expect(choosePlacement(melody, { lowest: 48, highest: 68 })).toBe('onder');
  });

  it('suggests a transposition that fits the range', () => {
    const base = scaleInput({ lowest: 40, highest: 58 }, 'onder');
    const res = suggestTranspose(
      (t) => ({ ...base, melody: base.melody.map((n) => ({ ...n, pitch: n.pitch + t })) }),
      'terts-onder',
    );
    expect(res.transpose).toBeLessThan(0);
  });

  it('fits fixed lines by whole octaves', () => {
    const fitted = fitLineToRange(
      {
        id: 'x',
        kind: 'eigen',
        source: 'auteur',
        notes: [
          { pitch: 71, start: 0, dur: 1 },
          { pitch: 74, start: 1, dur: 1 },
        ],
      },
      { lowest: 45, highest: 64 },
    );
    expect(fitted.notes.map((n) => n.pitch)).toEqual([59, 62]);
    expect(fitted.remarks?.[0]).toMatch(/octaaf lager/);
  });

  it('folk-boven style only harmonises the chorus when sections say so', () => {
    const input = scaleInput();
    const sections = [
      { id: 'c', label: 'Couplet', start: 0, end: 4, phrases: [] },
      { id: 'r', label: 'Refrein', start: 4, end: 9, phrases: [] },
    ];
    const line = generateLine('terts-boven', { ...input, sections }, { style: 'folk-boven' });
    expect(line.notes.every((n) => n.start >= 4)).toBe(true);
  });

  it('suggests a line for a song', () => {
    const view = songView(amazingGrace, { lowest: 45, highest: 66 });
    expect(suggestedLine(view)).toBeTruthy();
    expect(suggestedLine(view, 3)?.level).toBe(3);
  });
});

describe('review fixes: chromatic notes, naming and honesty', () => {
  it('snaps chromatic notes by their spelling (raised 7th in minor, secondary dominants)', async () => {
    const { diatonicShift, parseKey, parseChord, intervalName } =
      await import('../../src/domain/theory');
    const Am = parseKey('Am');
    const E7 = parseChord('E7');
    expect(diatonicShift(68, 2, Am, E7)).toBe(71); // G♯4 → B4 (minor third)
    expect(diatonicShift(68, -2, Am, E7)).toBe(64); // G♯4 → E4 (major third)
    const C = parseKey('C');
    expect(diatonicShift(66, 2, C, parseChord('D7'))).toBe(69); // F♯4 → A4
    expect(diatonicShift(70, 2, C, parseChord('C7'))).toBe(74); // B♭4 → D5
    expect(intervalName(27)).toBe('kleine terts (+ 2 octaven)');
    expect(intervalName(24)).toBe('2 octaven');
  });
  it('detects parallel fifths above the melody too', () => {
    const melody: Note[] = [
      { pitch: 60, start: 0, dur: 1 },
      { pitch: 62, start: 1, dur: 1 },
    ];
    const issues = validateLine(
      {
        kind: 'eigen',
        placement: 'boven',
        notes: [
          { pitch: 67, start: 0, dur: 1 },
          { pitch: 69, start: 1, dur: 1 },
        ],
      },
      {
        melody,
        chords: [
          { start: 0, symbol: 'C' },
          { start: 1, symbol: 'Dm' },
        ],
        key: parseKey('C'),
        meter: [4, 4],
      },
    );
    expect(issues.some((i) => i.rule === 'parallel')).toBe(true);
  });
  it('re-explains authored lines after an octave shift', () => {
    const view = songView(amazingGrace, { lowest: 60, highest: 81 });
    const gospel = view.lines.find((l) => l.id === 'auteur:gospel')!;
    expect(gospel.notes[0].pitch).toBe(71); // B4: raised an octave
    expect(gospel.notes[0].why).toMatch(/boven/); // now above the melody's D4, and it says so
  });
  it('drops engine lines that became identical and names shifted lines by their sound', () => {
    for (const range of [
      { lowest: 40, highest: 60 },
      { lowest: 48, highest: 69 },
      { lowest: 60, highest: 81 },
    ]) {
      const view = songView(amazingGrace, range);
      const engine = view.lines.filter((l) => l.source === 'engine');
      for (let a = 0; a < engine.length; a++)
        for (let b = a + 1; b < engine.length; b++)
          expect(JSON.stringify(engine[a].notes.map((n) => n.pitch))).not.toBe(
            JSON.stringify(engine[b].notes.map((n) => n.pitch)),
          );
    }
    const soprano = songView(amazingGrace, { lowest: 60, highest: 81 });
    const shifted = soprano.lines.find((l) => l.id === 'engine:terts-onder');
    if (shifted && shifted.placement === 'boven') expect(shifted.name).toMatch(/^Sext boven/);
  });
  it('keeps drone and roots inside the range for high voices', () => {
    for (const range of [
      { lowest: 57, highest: 77 },
      { lowest: 60, highest: 81 },
    ]) {
      const view = songView(amazingGrace, range);
      for (const id of ['engine:bordun', 'engine:grondtonen']) {
        const l = view.lines.find((x) => x.id === id)!;
        expect(
          l.notes.every((n) => n.pitch >= range.lowest - 2 && n.pitch <= range.highest + 2),
          id,
        ).toBe(true);
      }
    }
  });
});
