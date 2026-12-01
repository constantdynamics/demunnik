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

  it('a written line above the melody takes the melody along an octave (D37)', () => {
    // Melody G4–A4, an imported line a third above (up to C5), a tenor (C3–A4).
    const melody = [
      { pitch: 69, start: 0, dur: 1 },
      { pitch: 67, start: 1, dur: 1 },
    ];
    const line = {
      id: 'imp',
      kind: 'eigen' as const,
      source: 'import' as const,
      notes: [
        { pitch: 72, start: 0, dur: 1 },
        { pitch: 71, start: 1, dur: 1 },
      ],
    };
    const fitted = fitLineToRange(line, { lowest: 48, highest: 69 }, melody);
    expect(fitted.notes.map((n) => n.pitch)).toEqual([60, 59]);
    expect(fitted.melodyShift).toBe(-12);
    expect(fitted.placement).toBe('boven');
    expect(fitted.remarks).toEqual([
      'Deze stem en de melodie klinken een octaaf lager: zo ligt hij in je bereik en blijft hij boven de melodie.',
    ]);
    // An engine line keeps the old rule: moved alone, it may change sides (named honestly).
    const engine = fitLineToRange(
      { ...line, source: 'engine' },
      { lowest: 48, highest: 69 },
      melody,
    );
    expect(engine.melodyShift).toBeUndefined();
    expect(engine.placement).toBe('onder');
    // A line that fits stays where it is, the melody too.
    const fits = fitLineToRange(line, { lowest: 48, highest: 74 }, melody);
    expect(fits).toBe(line);
    // Two octaves would take the melody out of the song's register: the old rule then.
    const far = fitLineToRange(
      { ...line, notes: line.notes.map((n) => ({ ...n, pitch: n.pitch + 12 })) },
      { lowest: 48, highest: 69 },
      melody,
    );
    expect(far.melodyShift).toBeUndefined();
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
  it('re-explains authored lines after an octave shift, against the melody they hear', () => {
    const view = songView(amazingGrace, { lowest: 60, highest: 81 });
    const gospel = view.lines.find((l) => l.id === 'auteur:gospel')!;
    expect(gospel.notes[0].pitch).toBe(71); // B4: raised an octave
    // D37: written below the melody, it stays below it; the melody goes up along with it,
    // and the explanation says what you hear.
    expect(gospel.melodyShift).toBe(12);
    expect(gospel.placement).toBe('onder');
    expect(gospel.notes[0].why).toMatch(/onder/);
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

describe('review round 2: range band, spelling, drones and names', () => {
  const C = parseKey('C');
  const mk = (spec: [number, number][]): Note[] => {
    let t = 0;
    return spec.map(([pitch, dur]) => {
      const n = { pitch, start: t, dur };
      t += dur;
      return n;
    });
  };
  const bassCase: EngineInput = {
    // C5 A4 C5 A4 | F4 F4 | D4 F4 | G4 E4 D4 | E4 over C F Dm C C, bass range.
    melody: mk([
      [72, 1],
      [69, 1],
      [72, 1],
      [69, 1],
      [65, 2],
      [65, 2],
      [62, 2],
      [65, 2],
      [67, 1],
      [64, 1],
      [62, 2],
      [64, 4],
    ]),
    chords: [
      { start: 0, symbol: 'C' },
      { start: 4, symbol: 'F' },
      { start: 8, symbol: 'Dm' },
      { start: 12, symbol: 'C' },
      { start: 16, symbol: 'C' },
    ],
    key: C,
    meter: [4, 4],
    range: { lowest: 40, highest: 60 },
    placement: 'onder',
  };
  const d7Case: EngineInput = {
    // E5 D5 C5 | C5 A4 C5 D5 | B4 G4 | C5 over C D7 G C.
    melody: mk([
      [76, 2],
      [74, 1],
      [72, 1],
      [72, 1],
      [69, 0.5],
      [72, 0.5],
      [74, 2],
      [71, 2],
      [67, 2],
      [72, 4],
    ]),
    chords: [
      { start: 0, symbol: 'C' },
      { start: 4, symbol: 'D7' },
      { start: 8, symbol: 'G' },
      { start: 12, symbol: 'C' },
    ],
    key: C,
    meter: [4, 4],
    range: { lowest: 48, highest: 69 },
    placement: 'onder',
  };

  it('never leaves the two-semitone tolerance band when an octave fits', () => {
    for (const kind of ['terts-onder', 'sext-onder', 'terts-boven'] as const) {
      const line = generateLine(kind, bassCase);
      for (const n of line.notes)
        expect(n.pitch, kind).toBeLessThanOrEqual(bassCase.range.highest + 2);
    }
    // Amazing Grace, baritone: no major seventh on "once" (beat 24) any more.
    const view = songView(amazingGrace, { lowest: 43, highest: 64 });
    const sext = view.lines.find((l) => l.id === 'engine:sext-onder')!;
    const once = sext.notes.find((n) => Math.abs(n.start - 24) < 1e-6)!;
    expect([7, 11, 2]).toContain(mod12(once.pitch)); // a G-chord tone
  });

  it('uses the altered chord tone of a secondary dominant (F♯ in D7, not F)', () => {
    const line = generateLine('terts-onder', d7Case);
    const inD7 = line.notes.filter((n) => n.start >= 4 && n.start < 8);
    expect(inD7.some((n) => mod12(n.pitch) === 6)).toBe(true);
    expect(inD7.every((n) => mod12(n.pitch) !== 5)).toBe(true);
    // And the validator names an F against D7 as a clash.
    const issues = validateLine(
      { kind: 'eigen', placement: 'onder', notes: [{ pitch: 65, start: 4, dur: 1 }] },
      { melody: d7Case.melody, chords: d7Case.chords, key: C, meter: [4, 4] },
    );
    expect(issues.some((i) => i.rule === 'botsing')).toBe(true);
  });

  it('spells chromatic notes when it looks for augmented seconds', () => {
    const Am = parseKey('Am');
    const ctx = {
      melody: [{ pitch: 76, start: 0, dur: 2 }],
      chords: [{ start: 0, symbol: 'E7' }],
      key: Am,
      meter: [4, 4] as [number, number],
    };
    const third = validateLine(
      {
        kind: 'eigen',
        placement: 'onder',
        notes: [
          { pitch: 68, start: 0, dur: 1 },
          { pitch: 71, start: 1, dur: 1 },
        ],
      },
      ctx,
    ); // G♯4 → B4: a minor third
    expect(third.some((i) => i.rule === 'overmatig')).toBe(false);
    const aug = validateLine(
      {
        kind: 'eigen',
        placement: 'onder',
        notes: [
          { pitch: 65, start: 0, dur: 1 },
          { pitch: 68, start: 1, dur: 1 },
        ],
      },
      ctx,
    ); // F4 → G♯4: an augmented second
    expect(aug.some((i) => i.rule === 'overmatig')).toBe(true);
  });

  it('keeps drones and roots off the melody pitch', () => {
    for (const input of [bassCase, d7Case]) {
      for (const kind of ['bordun', 'grondtonen'] as const) {
        const line = generateLine(kind, input);
        const unison = line.notes.filter((n) =>
          input.melody.some((m) => Math.abs(m.start - n.start) < 1e-6 && m.pitch === n.pitch),
        );
        expect(unison, kind).toHaveLength(0);
      }
    }
    // A drone on the fifth says so.
    for (let lo = 40; lo <= 64; lo += 3) {
      const view = songView(amazingGrace, { lowest: lo, highest: lo + 20 });
      const drone = view.lines.find((l) => l.id === 'engine:bordun')!;
      if (drone.notes.some((n) => n.why?.includes('kwint'))) expect(drone.explain).toMatch(/kwint/);
    }
  });

  it('calls a line "verplaatst" only when it was moved by octaves', () => {
    for (let lo = 36; lo <= 64; lo += 2) {
      const view = songView(amazingGrace, { lowest: lo, highest: lo + 20 });
      for (const l of view.lines.filter((x) => x.source === 'engine')) {
        if (l.name?.includes('verplaatst')) expect(l.octaveShift, l.name).toBeTruthy();
        // A moved line whose side flipped never keeps its old name.
        const nominal =
          l.kind === 'terts-boven' ? 'boven' : l.kind.endsWith('onder') ? 'onder' : null;
        if (nominal && l.octaveShift && l.placement !== nominal)
          expect(l.name, `${lo} ${l.kind}`).toMatch(/verplaatst/);
      }
    }
  });
});
