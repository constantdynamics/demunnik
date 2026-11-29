/**
 * Driestemmig (D32–D33): the trio engine, its validator and the choice of a
 * voicing for the singer's range. Both built-in songs with a melody are covered.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_SONGS } from '../../src/content/songs';
import { amazingGrace } from '../../src/content/songs/amazing-grace';
import { auldLangSyne } from '../../src/content/songs/auld-lang-syne';
import { guantanamera } from '../../src/content/songs/guantanamera';
import { chordInfoAt, type EngineInput } from '../../src/domain/harmony';
import { songView, type SongView } from '../../src/domain/songview';
import { mod12, parseKey } from '../../src/domain/theory';
import {
  anchorPart,
  cadenceStarts,
  dedupeTrios,
  familyPhrase,
  generateTrio,
  outOfRangeTail,
  PART_NAME,
  parseTrioId,
  rankTrios,
  SAME_TRIO_SHARE,
  sameTrio,
  sungOutOfRange,
  suggestTrioTranspose,
  thirdPart,
  TRIO_SHIFTS,
  trioFor,
  trioLabel,
  trioLineById,
  trioOk,
  validateTrio,
  VOICING_ORDER,
  VOICINGS,
  type Trio,
} from '../../src/domain/trio';
import type { HarmonyNote, Note, Section, TrioPart, TrioVoicing } from '../../src/domain/types';
import { warmupSong } from '../../src/domain/warmups';

const C = parseKey('C');
const G = parseKey('G');
const WIDE = { lowest: 36, highest: 96 };

// The six voice types and the default profile (src/store/app.ts), as in golden.test.ts.
const PROFILES = [
  { id: 'bas', lowest: 40, highest: 60 },
  { id: 'bariton', lowest: 43, highest: 64 },
  { id: 'tenor', lowest: 48, highest: 69 },
  { id: 'alt', lowest: 53, highest: 74 },
  { id: 'mezzo', lowest: 57, highest: 77 },
  { id: 'sopraan', lowest: 60, highest: 81 },
  { id: 'standaard', lowest: 45, highest: 66 },
];
const TENOR = { lowest: 48, highest: 69 };
const SONGS = BUILTIN_SONGS.filter((s) => s.melody.length);

const mk = (spec: [number, number][]): Note[] => {
  let t = 0;
  return spec.map(([pitch, dur]) => {
    const n = { pitch, start: t, dur };
    t += dur;
    return n;
  });
};

/** G major scale up and down over G, D and G chords (as in harmony.test.ts). */
function scaleInput(range = { lowest: 55, highest: 79 }, chords = true): EngineInput {
  const pitches = [67, 69, 71, 72, 74, 72, 71, 69, 67];
  return {
    melody: pitches.map((p, i) => ({ pitch: p, start: i, dur: 1 })),
    chords: chords
      ? [
          { start: 0, symbol: 'G' },
          { start: 4, symbol: 'D' },
          { start: 6, symbol: 'G' },
        ]
      : [],
    key: G,
    meter: [4, 4],
    range,
    placement: 'onder',
  };
}

/** E5 D5 C5 | C5 A4 C5 D5 | B4 G4 | C5 over C D7 G C (as in harmony.test.ts). */
const d7Case = (range = { lowest: 48, highest: 69 }): EngineInput => ({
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
  range,
  placement: 'onder',
});

function viewInput(view: SongView): EngineInput {
  return {
    melody: view.melody,
    chords: view.chords,
    key: view.key,
    meter: view.song.meter,
    range: view.range,
    placement: view.placement,
  };
}

/**
 * The end of a phrase: a rest of at least a beat follows, the song ends, or the
 * note is the last one of a section (D35: a closing chord).
 */
function lastFlags(melody: Note[], sections: Section[] = []): boolean[] {
  return melody.map((n, i) => {
    const next = melody[i + 1];
    if (!next || next.start - (n.start + n.dur) >= 1 - 1e-6) return true;
    return sections.some(
      (s) =>
        n.start >= s.start && n.start < s.end && !(next.start < s.end && next.start >= s.start),
    );
  });
}

/** The structural rules of the trio, checked independently of validateTrio. */
function expectSound(t: Trio, label: string, sections?: Section[]) {
  const voices = t.order.map((p) => t.parts[p].notes);
  const mel = t.parts.melodie.notes;
  const last = lastFlags(mel, sections);
  for (const v of voices) {
    expect(
      v.map((n) => n.start),
      label,
    ).toEqual(mel.map((n) => n.start));
    expect(
      v.map((n) => n.dur),
      label,
    ).toEqual(mel.map((n) => n.dur));
  }
  for (let i = 0; i < mel.length; i++) {
    const at = `${label} tel ${mel[i].start}`;
    for (let k = 0; k < 2; k++) {
      const hi = voices[k][i].pitch;
      const lo = voices[k + 1][i].pitch;
      // No crossing; the same pitch only at the end of a phrase.
      expect(hi, at).toBeGreaterThanOrEqual(lo);
      if (hi === lo) expect(last[i], `${at}: unisono`).toBe(true);
      // Adjacent voices at most an octave apart.
      expect(hi - lo, at).toBeLessThanOrEqual(12);
    }
    if (t.parts.hoog.notes[i].pitch === t.parts.laag.notes[i].pitch)
      expect(last[i], `${at}: stemmen unisono`).toBe(true);
    // No consecutive fifths, octaves or unisons in any pair.
    if (i > 0 && mel[i].start - (mel[i - 1].start + mel[i - 1].dur) < 1 - 1e-6) {
      for (const [a, b] of [
        [0, 1],
        [0, 2],
        [1, 2],
      ]) {
        const [a1, a2] = [voices[a][i - 1].pitch, voices[a][i].pitch];
        const [b1, b2] = [voices[b][i - 1].pitch, voices[b][i].pitch];
        if (a1 === a2 || b1 === b2) continue;
        const iv1 = mod12(Math.abs(a1 - b1));
        const iv2 = mod12(Math.abs(a2 - b2));
        expect(iv1 === iv2 && (iv2 === 0 || iv2 === 7), `${at}: parallel ${a}-${b}`).toBe(false);
      }
    }
  }
  // Every stem note says why, naming the other stem; the melody says it is the melody.
  for (const part of ['hoog', 'laag'] as const) {
    const mate = PART_NAME[t.voicing][part === 'hoog' ? 'laag' : 'hoog'].toLowerCase();
    for (const n of t.parts[part].notes) expect(n.why, `${label} ${part}`).toContain(` de ${mate}`);
  }
  for (const n of mel) expect(n.why, label).toMatch(/^melodie/);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('generateTrio', () => {
  const cases: [string, EngineInput, boolean][] = [
    ['toonladder', scaleInput(WIDE), true],
    ['D7', d7Case(WIDE), true],
    ['zonder akkoorden', scaleInput(WIDE, false), false],
  ];
  for (const [name, input, chords] of cases)
    for (const v of VOICING_ORDER)
      it(`${name} · ${v}: sound voice leading, explained, complete chords`, () => {
        const t = generateTrio(input, v, 0);
        expectSound(t, `${name} ${v}`);
        expect(t.errors, `${name} ${v}`).toEqual([]);
        if (chords) expect(t.completeShare).toBeGreaterThanOrEqual(0.8);
        else expect(t.completeShare).toBe(1);
        // The voices sit where the voicing says.
        const order = t.order.map((p) => t.parts[p].notes.map((n) => n.pitch));
        expect(order[0][0]).toBeGreaterThan(order[1][0]);
        expect(t.order).toEqual(VOICINGS[v].order);
      });

  it('builds parts with trio ids, level 4 and the names of the voicing', () => {
    const t = generateTrio(scaleInput(WIDE), 'folk', 0);
    expect(t.id).toBe('trio:folk');
    expect(t.seed).toBe('hoog');
    expect(t.parts.melodie).toMatchObject({
      id: 'trio:folk:melodie',
      kind: 'unisono',
      source: 'engine',
      level: 4,
      name: 'Melodie',
      explain: 'De melodie van het lied.',
    });
    expect(t.parts.hoog).toMatchObject({
      id: 'trio:folk:hoog',
      kind: 'akkoordtonen',
      name: 'Bovenstem',
      placement: 'boven',
      level: 4,
    });
    expect(t.parts.laag).toMatchObject({ name: 'Onderstem', placement: 'onder' });
    // Below half the duration no family is "vooral": the scale mixes thirds and sevenths.
    expect(t.parts.hoog.explain).toBe('Afwisselend een terts en een septiem boven de melodie.');
    // The filling voice says so.
    expect(t.parts.laag.explain).toMatch(
      /^(Vooral|Afwisselend) een [a-z ]+ onder de melodie\. Vult het akkoord aan\.$/,
    );
    // The melody notes are the melody, with lyrics kept.
    expect(t.parts.melodie.notes.map((n) => n.pitch)).toEqual(
      scaleInput().melody.map((n) => n.pitch),
    );
    expect(t.parts.melodie.notes[0].why).toBe('melodie · grondtoon van G');
  });

  it('shifts the melody and builds the trio around it at real pitch', () => {
    const view = songView(amazingGrace, TENOR);
    const t = generateTrio(viewInput(view), 'boven', -12);
    expect(t.melodyShift).toBe(-12);
    expect(t.parts.melodie.octaveShift).toBe(-12);
    expect(t.parts.melodie.notes.map((n) => n.pitch)).toEqual(view.melody.map((n) => n.pitch - 12));
    expect(t.melodyFits).toBe(true);
    // The interval family is measured against the shifted melody (an octave keeps a third a third).
    expect(t.parts.laag.explain).toMatch(/^Vooral een terts boven de melodie\./);
  });

  it('explains cadences and completed chords', () => {
    const all = VOICING_ORDER.flatMap((v) =>
      TRIO_SHIFTS.map((s) => generateTrio(viewInput(songView(amazingGrace, TENOR)), v, s)),
    );
    const whys = all
      .flatMap((t) => [...t.parts.hoog.notes, ...t.parts.laag.notes])
      .map((n) => n.why!);
    expect(whys.some((w) => w.includes(' · maakt het akkoord compleet'))).toBe(true);
    for (const w of whys) expect(w).not.toMatch(/undefined|NaN/);
    // The stems meet on one tone only at the end of a phrase, and say so (bass range, close).
    const bass = viewInput(songView(amazingGrace, { lowest: 40, highest: 60 }));
    let unisons = 0;
    for (const v of VOICING_ORDER)
      for (const s of TRIO_SHIFTS) {
        const t = generateTrio(bass, v, s);
        t.parts.hoog.notes.forEach((a, i) => {
          const b = t.parts.laag.notes[i];
          if (a.pitch !== b.pitch) return;
          unisons++;
          expect(a.why).toMatch(
            new RegExp(` · slotakkoord: unisono met de ${PART_NAME[v].laag.toLowerCase()}$`),
          );
          expect(b.why).toMatch(
            new RegExp(` · slotakkoord: unisono met de ${PART_NAME[v].hoog.toLowerCase()}$`),
          );
        });
      }
    expect(unisons).toBeGreaterThan(0);
  });

  it('ends a section on a root-position chord (D33)', () => {
    // Folk used to end every section on a 6/4 chord (the fifth in the bass). Its lowest
    // voice now joins the melody on the root when nothing lower fits in the range.
    const view = songView(auldLangSyne, { lowest: 45, highest: 66 });
    const t = trioFor(view).chosen!;
    expect(t.voicing).toBe('folk');
    for (const beat of [32, 64, 96, 128]) {
      const i = t.parts.melodie.notes.findIndex((n) => n.start === beat);
      const lowest = Math.min(...t.order.map((p) => t.parts[p].notes[i].pitch));
      expect(mod12(lowest), `tel ${beat}`).toBe(mod12(parseKey('F').tonic));
    }
    expect(t.parts.laag.notes.some((n) => n.why?.includes('unisono met de melodie'))).toBe(true);
    expect(t.warnings.some((w) => w.rule === 'trio-slot')).toBe(false);
    // In both songs the chosen trio of every profile ends on the root, and no trio that
    // fits ends on a 6/4 chord. A root more than at the edge of the range is not forced:
    // close harmony for Mezzo ends with the third in the bass rather than a G3 below it.
    for (const song of SONGS)
      for (const p of PROFILES) {
        const v = songView(song, { lowest: p.lowest, highest: p.highest });
        const choice = trioFor(v);
        for (const f of choice.fitting) {
          const i = f.parts.melodie.notes.length - 1;
          const lowest = Math.min(...f.order.map((q) => f.parts[q].notes[i].pitch));
          const { info } = chordInfoAt(v.chords, f.parts.melodie.notes[i].start + 1e-6);
          const label = `${song.id} ${p.id} ${f.id}`;
          expect(mod12(lowest - info!.root), label).not.toBe(7);
          if (f === choice.chosen) expect(mod12(lowest), label).toBe(info!.root);
        }
      }
  });

  it('finds the closing note of a section cut on a bar line (D33)', () => {
    // The editor ("Van maat … tot en met …") and a chord-sheet import cut sections on bar
    // lines, so a section ends on the pickup of the next phrase ("For", one beat). The
    // phrase still closes on the held "syne" before it, as with the built-in sections.
    const bars = (a: number, b: number) => ({ start: (a - 1) * 4, end: b * 4, phrases: [] });
    const barlines = {
      ...auldLangSyne,
      sections: [
        { id: 'c1', label: 'Couplet 1', ...bars(1, 9) },
        { id: 'r1', label: 'Refrein', ...bars(10, 17) },
        { id: 'c2', label: 'Slotcouplet', ...bars(18, 25) },
        { id: 'r2', label: 'Refrein (slot)', ...bars(26, 33) },
      ],
    };
    const ends = (s: typeof auldLangSyne) =>
      [...cadenceStarts(s.melody, s.sections, s.meter)].sort((a, b) => a - b);
    expect(ends(auldLangSyne)).toEqual([32, 64, 96, 128]);
    expect(ends(barlines)).toEqual([32, 64, 96, 128]);
    for (const p of PROFILES) {
      const range = { lowest: p.lowest, highest: p.highest };
      const a = trioFor(songView(auldLangSyne, range)).fitting;
      const b = trioFor(songView(barlines, range)).fitting;
      expect(
        b.map((t) => t.order.map((q) => t.parts[q].notes.map((n) => n.pitch))),
        p.id,
      ).toEqual(a.map((t) => t.order.map((q) => t.parts[q].notes.map((n) => n.pitch))));
      expect(b.map((t) => t.warnings.filter((w) => w.rule === 'trio-slot'))).toEqual(
        a.map((t) => t.warnings.filter((w) => w.rule === 'trio-slot')),
      );
    }
    // Two pickup notes step back too; running notes without a held one keep the last.
    const sec = (end: number): Section[] => [{ id: 'a', label: 'A', start: 0, end, phrases: [] }];
    const pickup2 = mk([
      [60, 2],
      [62, 2],
      [64, 3],
      [65, 0.5],
      [67, 0.5],
      [69, 4],
    ]);
    expect([...cadenceStarts(pickup2, sec(8), [4, 4])]).toEqual(expect.arrayContaining([4]));
    expect([...cadenceStarts(pickup2, sec(8), [4, 4])]).not.toContain(7.5);
    const running = mk([
      [60, 4],
      [62, 1],
      [64, 1],
      [65, 1],
      [67, 1],
      [69, 4],
    ]);
    expect([...cadenceStarts(running, sec(8), [4, 4])]).toContain(7);
    // A note followed by a rest closes its phrase whatever the section says.
    const rest = [
      ...mk([
        [60, 3],
        [62, 1],
      ]),
      { pitch: 64, start: 5, dur: 3 },
    ];
    expect([...cadenceStarts(rest, sec(4), [4, 4])]).toContain(3);
  });

  it('names the real distance to the melody, an octave or more included', () => {
    expect(familyPhrase(-4)).toBe('een terts');
    expect(familyPhrase(12)).toBe('een octaaf');
    expect(familyPhrase(-15)).toBe('een terts plus een octaaf');
    expect(familyPhrase(24)).toBe('twee octaven');
    // Amazing Grace for Mezzo a semitone down, Twee stemmen boven: the bovenstem lies an
    // exact octave above the melody for 22 beats. It used to say "een unisono".
    const mezzo = trioFor(
      songView(amazingGrace, { lowest: 57, highest: 77 }, { transpose: -1 }),
    ).fitting.find((t) => t.voicing === 'boven')!;
    expect(mezzo.parts.hoog.explain).toBe(
      'Afwisselend een sext en een octaaf boven de melodie. Vult het akkoord aan.',
    );
    // Auld Lang Syne for Bas six semitones down, gospel: the onderstem's "terts" is a tenth.
    const bas = trioFor(
      songView(auldLangSyne, { lowest: 40, highest: 60 }, { transpose: -6 }),
    ).fitting.find((t) => t.voicing === 'gospel' && t.melodyShift === 0)!;
    expect(bas.parts.laag.explain).toBe(
      'Afwisselend een sext en een terts plus een octaaf onder de melodie. Vult het akkoord aan.',
    );
    for (const song of SONGS)
      for (const p of PROFILES)
        for (const f of trioFor(songView(song, { lowest: p.lowest, highest: p.highest })).fitting)
          for (const part of ['hoog', 'laag'] as const)
            expect(f.parts[part].explain ?? '').not.toContain('unisono');
  });

  it('counts the notes out of range on the song page beyond a few', () => {
    expect(outOfRangeTail(0)).toBe('');
    expect(outOfRangeTail(1)).toBe(', op één noot na');
    expect(outOfRangeTail(3)).toBe(', op een paar noten na');
    expect(outOfRangeTail(25)).toBe(', op 25 noten na');
  });

  it('says "vooral" only for a family that covers half the duration', () => {
    for (const song of SONGS)
      for (const p of PROFILES)
        for (const f of trioFor(songView(song, { lowest: p.lowest, highest: p.highest })).fitting)
          for (const part of ['hoog', 'laag'] as const) {
            const m = /^Vooral (.+) (boven|onder) de melodie\./.exec(f.parts[part].explain ?? '');
            if (!m) continue;
            const mel = f.parts.melodie.notes;
            let fam = 0;
            let total = 0;
            f.parts[part].notes.forEach((n, i) => {
              total += n.dur;
              if (familyPhrase(n.pitch - mel[i].pitch) === m[1]) fam += n.dur;
            });
            expect(fam / total, `${song.id} ${p.id} ${f.id} ${part}`).toBeGreaterThanOrEqual(0.5);
          }
  });

  it('tells you when notes lie just outside your range, as the duet does', () => {
    // Tenor in Amazing Grace: the chosen twee boven has its bovenstem up to B4 (top A4).
    const view = songView(amazingGrace, TENOR);
    const t = trioFor(view).chosen!;
    const out = t.parts.hoog.notes.filter((n) => n.pitch > TENOR.highest).length;
    expect(out).toBeGreaterThan(0);
    expect(t.parts.hoog.remarks).toEqual([
      `${out} noten liggen net buiten je bereik; een lagere of hogere toonsoort maakt het makkelijker.`,
    ]);
    expect(sungOutOfRange(t, view.range)).toBeGreaterThanOrEqual(out);
    // A voice inside the range says nothing.
    const inside = (['melodie', 'hoog', 'laag'] as const).filter((p) =>
      t.parts[p].notes.every((n) => n.pitch >= TENOR.lowest && n.pitch <= TENOR.highest),
    );
    for (const p of inside) expect(t.parts[p].remarks).toEqual([]);
  });

  it('Amazing Grace for Tenor: every voicing that fits is sound', () => {
    const view = songView(amazingGrace, TENOR);
    const { fitting } = trioFor(view);
    expect(fitting.length).toBeGreaterThan(0);
    for (const t of fitting) {
      expectSound(t, t.id, amazingGrace.sections);
      expect(t.completeShare).toBeGreaterThanOrEqual(0.8);
    }
  });

  it('is deterministic and never uses Math.random', () => {
    const spy = vi.spyOn(Math, 'random');
    const view = songView(auldLangSyne, TENOR);
    for (const v of VOICING_ORDER) {
      const a = generateTrio(viewInput(view), v, 0);
      const b = generateTrio(viewInput(view), v, 0);
      expect(b).toEqual(a);
    }
    expect(suggestTrioTranspose(auldLangSyne, { lowest: 50, highest: 70 })).toEqual(
      suggestTrioTranspose({ ...auldLangSyne }, { lowest: 50, highest: 70 }),
    );
    expect(spy).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- validateTrio

const CTX = { chords: [{ start: 0, symbol: 'C' }], key: C, meter: [4, 4] as [number, number] };

/** A hand-made trio: one note per beat for each part, given as pitches. */
function handTrio(
  voicing: TrioVoicing,
  pitches: Record<TrioPart, number[]>,
): Pick<Trio, 'voicing' | 'order' | 'parts'> {
  const line = (part: TrioPart) => ({
    id: `trio:${voicing}:${part}`,
    kind: part === 'melodie' ? ('unisono' as const) : ('akkoordtonen' as const),
    source: 'engine' as const,
    notes: pitches[part].map((p, i): HarmonyNote => ({ pitch: p, start: i, dur: 1 })),
  });
  return {
    voicing,
    order: VOICINGS[voicing].order,
    parts: { melodie: line('melodie'), hoog: line('hoog'), laag: line('laag') },
  };
}

const rules = (r: ReturnType<typeof validateTrio>) => r.issues.map((i) => i.rule);

describe('validateTrio', () => {
  // Close: melody on top, all three within an octave; C major triads.
  const good = handTrio('close', {
    melodie: [72, 72, 76, 79],
    hoog: [67, 67, 72, 76],
    laag: [64, 64, 67, 72],
  });

  it('passes a clean trio', () => {
    const r = validateTrio(good, { ...CTX, range: WIDE });
    expect(r.issues.filter((i) => i.severity === 'fout')).toEqual([]);
    expect(r.completeShare).toBe(1);
  });

  const bad: [string, Pick<Trio, 'voicing' | 'order' | 'parts'>, RegExp][] = [
    [
      'trio-kruisen',
      handTrio('close', {
        melodie: [72, 76, 79, 72],
        hoog: [67, 64, 76, 67],
        laag: [64, 67, 72, 64],
      }),
      /^Middenstem en onderstem kruisen op tel 1\.$/,
    ],
    [
      'trio-unisono',
      handTrio('close', {
        melodie: [72, 76, 79, 72],
        hoog: [67, 67, 76, 67],
        laag: [64, 67, 72, 64],
      }),
      /^Middenstem en onderstem zingen dezelfde toon op tel 1\.$/,
    ],
    [
      'trio-afstand',
      handTrio('folk', {
        melodie: [72, 72, 76, 72],
        hoog: [76, 76, 79, 76],
        laag: [57, 64, 72, 64],
      }),
      /^Melodie en onderstem liggen meer dan een octaaf uit elkaar op tel 0\.$/,
    ],
    [
      'trio-parallel',
      handTrio('folk', {
        melodie: [72, 72, 72, 72],
        hoog: [79, 81, 79, 79],
        laag: [60, 62, 64, 64],
      }),
      /^Bovenstem en onderstem: parallelle kwinten op tel 1\.$/,
    ],
    [
      'trio-parallel',
      handTrio('gospel', {
        melodie: [76, 77, 76, 76],
        hoog: [72, 72, 67, 72],
        laag: [64, 65, 64, 64],
      }),
      /^Melodie en onderstem: parallelle octaven op tel 1\.$/,
    ],
    [
      'trio-akkoord',
      handTrio('close', {
        melodie: [72, 72, 72, 72],
        hoog: [67, 67, 67, 67],
        laag: [60, 60, 60, 60],
      }),
      /^Op tel 0 mist het akkoord C zijn terts\.$/,
    ],
    [
      'trio-akkoord',
      handTrio('close', {
        melodie: [76, 76, 76, 76],
        hoog: [67, 67, 67, 67],
        laag: [64, 64, 64, 64],
      }),
      /^Op tel 0 mist het akkoord C zijn grondtoon\.$|^Op tel 0 is de terts van C verdubbeld\.$/,
    ],
    [
      // D35: B over a C in the bass on a strong beat, reached and left by a leap.
      'trio-botsing',
      handTrio('folk', {
        melodie: [64, 64, 64, 64],
        hoog: [67, 67, 71, 67],
        laag: [60, 60, 60, 60],
      }),
      /^Op tel 2 botst de bovenstem \(geen akkoordtoon van C\) met de onderstem eronder\.$/,
    ],
    [
      // D35: the last chord with the third in the bass.
      'trio-slot',
      handTrio('close', {
        melodie: [72, 76, 79, 72],
        hoog: [67, 72, 76, 67],
        laag: [64, 67, 72, 64],
      }),
      /^Op tel 3 staat het slotakkoord C niet in grondligging: de terts ligt onderin\.$/,
    ],
  ];
  for (const [rule, trio, message] of bad)
    it(`catches ${rule} (${message.source.slice(1, 40)}…)`, () => {
      const r = validateTrio(trio, { ...CTX, range: WIDE });
      expect(rules(r)).toContain(rule);
      const hit = r.issues.filter((i) => i.rule === rule);
      expect(
        hit.some((i) => message.test(i.message)),
        JSON.stringify(hit),
      ).toBe(true);
      expect(hit[0].severity).toBe(
        rule === 'trio-akkoord' || rule === 'trio-slot' ? 'waarschuwing' : 'fout',
      );
    });

  it('lets a passing tone over the bass go, and a closing chord in root position', () => {
    // B on beat 2 reached from A and left to C: a passing tone, not a clash.
    const passing = handTrio('folk', {
      melodie: [64, 64, 64, 64],
      hoog: [67, 69, 71, 72],
      laag: [60, 60, 60, 60],
    });
    expect(rules(validateTrio(passing, { ...CTX, range: WIDE }))).not.toContain('trio-botsing');
    expect(rules(validateTrio(good, { ...CTX, range: WIDE }))).not.toContain('trio-slot');
  });

  it('names both voices in every pair rule', () => {
    const names = Object.values(PART_NAME).flatMap((p) => Object.values(p));
    for (const [rule, trio] of bad) {
      if (rule === 'trio-akkoord' || rule === 'trio-slot') continue;
      for (const i of validateTrio(trio, { ...CTX, range: WIDE }).issues.filter(
        (x) => x.rule === rule,
      )) {
        const named = names.filter((n) => i.message.toLowerCase().includes(n.toLowerCase()));
        expect(new Set(named).size, i.message).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('allows the same tone in the stems in a final chord', () => {
    const t = handTrio('close', {
      melodie: [72, 76, 79, 72],
      hoog: [67, 72, 76, 67],
      laag: [64, 67, 72, 67],
    });
    expect(rules(validateTrio(t, { ...CTX, range: WIDE }))).not.toContain('trio-unisono');
  });

  it('a stem more than two semitones outside the range is an error, one or two is not', () => {
    const r = validateTrio(good, { ...CTX, range: { lowest: 66, highest: 84 } });
    const out = r.issues.filter((i) => i.rule === 'bereik');
    // laag 64 is two out (tolerated); nothing else is out.
    expect(out).toEqual([]);
    const far = validateTrio(good, { ...CTX, range: { lowest: 67, highest: 84 } });
    const e = far.issues.filter((i) => i.rule === 'bereik');
    expect(e.length).toBeGreaterThan(0);
    expect(e[0]).toMatchObject({ severity: 'fout' });
    expect(e[0].message).toBe(
      'De onderstem ligt op tel 0 meer dan twee halve tonen buiten je bereik.',
    );
  });

  it('turns parallel fifths with the melody into an error and names the stem in line rules', () => {
    const t = handTrio('close', {
      melodie: [72, 74, 76, 79],
      hoog: [65, 67, 69, 72],
      laag: [60, 62, 64, 67],
    });
    const r = validateTrio(t, { chords: [], key: C, meter: [4, 4], range: WIDE });
    const par = r.issues.filter((i) => i.rule === 'trio-parallel');
    expect(par.length).toBeGreaterThan(0);
    expect(par.every((i) => i.severity === 'fout')).toBe(true);
    expect(par.some((i) => i.message.startsWith('Melodie en middenstem: parallelle kwinten'))).toBe(
      true,
    );
    // A rule of the stem against the melody (validateLine) carries the stem's name.
    const leap = handTrio('close', {
      melodie: [72, 72, 72, 72],
      hoog: [67, 61, 67, 67],
      laag: [60, 60, 60, 60],
    });
    const lr = validateTrio(leap, { ...CTX, range: WIDE });
    expect(lr.issues.some((i) => i.message.startsWith('Middenstem: tritonussprong'))).toBe(true);
  });

  it('never says "Fout"', () => {
    for (const [, trio] of bad)
      for (const i of validateTrio(trio, { ...CTX, range: { lowest: 70, highest: 80 } }).issues)
        expect(i.message).not.toMatch(/\bfout\b/i);
  });
});

// ---------------------------------------------------------------- choice

describe('trioFor', () => {
  for (const song of SONGS)
    for (const p of PROFILES)
      it(`${song.id} · ${p.id}: a sound trio, or a key where one fits`, () => {
        const range = { lowest: p.lowest, highest: p.highest };
        const view = songView(song, range);
        const choice = trioFor(view);
        if (!choice.chosen) {
          expect(choice.reason).toBe('past-niet');
          const sug = suggestTrioTranspose(song, range);
          expect(sug).not.toBeNull();
          const there = trioFor(
            songView(song, range, { transpose: song.transpose + sug!.transpose }),
          );
          expect(there.chosen).not.toBeNull();
          if (sug!.melodyFits) expect(there.chosen!.melodyFits).toBe(true);
          return;
        }
        expect(choice.fitting[0]).toBe(choice.chosen);
        expect(new Set(choice.fitting.map((t) => t.voicing)).size).toBe(choice.fitting.length);
        for (const t of choice.fitting) {
          expect(trioOk(t)).toBe(true);
          expectSound(t, `${p.id} ${t.id}@${t.melodyShift}`, song.sections);
          // Both harmony voices within two semitones of the range.
          for (const n of [...t.parts.hoog.notes, ...t.parts.laag.notes]) {
            expect(n.pitch).toBeGreaterThanOrEqual(range.lowest - 2);
            expect(n.pitch).toBeLessThanOrEqual(range.highest + 2);
          }
        }
        // No two offered voicings sound the same.
        for (let a = 0; a < choice.fitting.length; a++)
          for (let b = a + 1; b < choice.fitting.length; b++)
            expect(sameTrio(choice.fitting[a], choice.fitting[b])).toBe(false);
      });

  it('Amazing Grace for Tenor: a trio in the stored key in which the melody fits too', () => {
    const { chosen } = trioFor(songView(amazingGrace, TENOR));
    expect(chosen).not.toBeNull();
    expect(chosen!.melodyFits).toBe(true);
  });

  it('Bas sings it with the melody an octave lower', () => {
    const { chosen } = trioFor(songView(amazingGrace, { lowest: 40, highest: 60 }));
    expect(chosen?.melodyShift).toBe(-12);
  });

  it('a range of 55–62 is too narrow for three voices, in any key', () => {
    const range = { lowest: 55, highest: 62 };
    const choice = trioFor(songView(amazingGrace, range));
    expect(choice).toMatchObject({ chosen: null, fitting: [], reason: 'past-niet' });
    expect(suggestTrioTranspose(amazingGrace, range)).toBeNull();
  });

  it('has a reason when a trio cannot be made at all', () => {
    expect(trioFor(songView(guantanamera, TENOR))).toEqual({
      chosen: null,
      fitting: [],
      reason: 'geen-melodie',
    });
    const warm = warmupSong('terts', TENOR)!;
    expect(trioFor(songView(warm, TENOR)).reason).toBe('opwarmer');
    expect(suggestTrioTranspose(guantanamera, TENOR)).toBeNull();
    expect(suggestTrioTranspose(warm, TENOR)).toBeNull();
  });

  it('caches per view', () => {
    const view = songView(auldLangSyne, TENOR);
    expect(trioFor(view)).toBe(trioFor(view));
  });

  it('prefers the voicing of the song preset', () => {
    const view = songView(amazingGrace, { lowest: 53, highest: 74 });
    const ok = VOICING_ORDER.map((v) => generateTrio(viewInput(view), v, 0)).filter(trioOk);
    expect(ok.length).toBeGreaterThan(1);
    // Equal on everything but the voicing: the preset decides, else the fixed order.
    const twin = ok.map((t) => ({ ...t, melodyShift: 0 as const, melodyFits: true }));
    const flat = twin.map((t) => ({
      ...t,
      warnings: twin[0].warnings,
      parts: {
        ...t.parts,
        hoog: twin[0].parts.hoog,
        laag: twin[0].parts.laag,
        melodie: twin[0].parts.melodie,
      },
    }));
    let tested = 0;
    for (const style of ['close', 'folk-boven', 'pop-backing'] as const) {
      const want = VOICING_ORDER.find((v) => VOICINGS[v].presets.includes(style))!;
      if (!flat.some((t) => t.voicing === want)) continue;
      expect(rankTrios(flat, view.range, style)[0].voicing).toBe(want);
      tested++;
    }
    expect(tested).toBeGreaterThanOrEqual(2);
    // Without a preset the fixed order decides last.
    const order = rankTrios(flat, view.range).map((t) => t.voicing);
    expect(order).toEqual(
      [...order].sort((a, b) => VOICING_ORDER.indexOf(a) - VOICING_ORDER.indexOf(b)),
    );
  });

  it('drops a voicing whose notes equal a better one', () => {
    const t = generateTrio(scaleInput(WIDE), 'close', 0);
    const copy: Trio = { ...t, voicing: 'gospel', id: 'trio:gospel' };
    expect(dedupeTrios([t, copy])).toEqual([t]);
    const other = generateTrio(scaleInput(WIDE), 'folk', 0);
    expect(dedupeTrios([t, other, copy])).toEqual([t, other]);
  });

  it('drops a voicing that is nearly the same arrangement (at least 85% per voice)', () => {
    const t = generateTrio(
      viewInput(songView(amazingGrace, { lowest: 40, highest: 60 })),
      'close',
      -12,
    );
    const moved = (n: number): Trio => ({
      ...t,
      voicing: 'gospel',
      id: 'trio:gospel',
      parts: {
        ...t.parts,
        hoog: {
          ...t.parts.hoog,
          notes: t.parts.hoog.notes.map((x, i) => (i < n ? { ...x, pitch: x.pitch - 1 } : x)),
        },
      },
    });
    const len = t.parts.hoog.notes.length;
    const few = Math.floor(len * (1 - SAME_TRIO_SHARE));
    expect(sameTrio(t, moved(few))).toBe(true);
    expect(dedupeTrios([t, moved(few)])).toEqual([t]);
    expect(sameTrio(t, moved(few + 2))).toBe(false);
    // Close harmony and gospel are never both offered when they sound the same (Bas).
    const { fitting } = trioFor(songView(amazingGrace, { lowest: 40, highest: 60 }));
    expect(fitting.map((f) => f.voicing)).toEqual(['gospel']);
  });
});

describe('trioLineById', () => {
  const view = songView(amazingGrace, TENOR);
  const choice = trioFor(view);

  it('parses trio ids only', () => {
    expect(parseTrioId('trio:folk:laag')).toEqual({ voicing: 'folk', part: 'laag' });
    expect(parseTrioId('engine:terts-boven')).toBeNull();
    expect(parseTrioId('trio:folk')).toBeNull();
    expect(trioLineById(view, 'engine:terts-boven')).toBeUndefined();
    expect(trioLineById(view, undefined)).toBeUndefined();
  });

  it('finds the voicing when it fits, else the chosen one', () => {
    for (const t of choice.fitting)
      expect(trioLineById(view, `trio:${t.voicing}:laag`)).toEqual({ trio: t, part: 'laag' });
    // Mezzo in Auld Lang Syne: not every voicing fits.
    const narrow = songView(auldLangSyne, { lowest: 57, highest: 77 });
    const c = trioFor(narrow);
    const absent = VOICING_ORDER.filter((v) => !c.fitting.some((t) => t.voicing === v));
    expect(absent.length).toBeGreaterThan(0);
    for (const v of absent)
      expect(trioLineById(narrow, `trio:${v}:hoog`)).toEqual({ trio: c.chosen, part: 'hoog' });
  });

  it('the melody part resolves to the seed when the melody does not fit', () => {
    const outside = choice.fitting.find((t) => !t.melodyFits)!;
    expect(outside).toBeDefined();
    expect(trioLineById(view, `trio:${outside.voicing}:melodie`)).toEqual({
      trio: outside,
      part: outside.seed,
    });
    const inside = choice.fitting.find((t) => t.melodyFits)!;
    expect(trioLineById(view, `trio:${inside.voicing}:melodie`)).toEqual({
      trio: inside,
      part: 'melodie',
    });
  });

  it('is undefined without a trio', () => {
    expect(
      trioLineById(songView(amazingGrace, { lowest: 55, highest: 62 }), 'trio:folk:hoog'),
    ).toBeUndefined();
    expect(trioLineById(songView(guantanamera, TENOR), 'trio:folk:hoog')).toBeUndefined();
  });
});

describe('roles and labels', () => {
  const t = generateTrio(scaleInput(WIDE), 'boven', 0);

  it('the anchor is the melody, or the seed when you sing the melody', () => {
    expect(anchorPart(t, 'hoog')).toBe('melodie');
    expect(thirdPart(t, 'hoog')).toBe('laag');
    expect(anchorPart(t, 'laag')).toBe('melodie');
    expect(thirdPart(t, 'laag')).toBe('hoog');
    expect(anchorPart(t, 'melodie')).toBe('laag'); // boven: the seed is the lower voice
    expect(thirdPart(t, 'melodie')).toBe('hoog');
  });

  it('labels trio ids for the progress page', () => {
    expect(trioLabel('trio:folk:laag')).toBe('Driestemmig folk · onderstem');
    expect(trioLabel('trio:close:hoog')).toBe('Driestemmig close harmony · middenstem');
    expect(trioLabel('trio:boven:melodie')).toBe('Driestemmig twee boven · melodie');
    expect(trioLabel('engine:terts-boven')).toBeNull();
  });

  it('names the voices after their position', () => {
    expect(PART_NAME.close).toEqual({ melodie: 'Melodie', hoog: 'Middenstem', laag: 'Onderstem' });
    expect(PART_NAME.folk.hoog).toBe('Bovenstem');
    expect(PART_NAME.boven.laag).toBe('Middenstem');
    expect(VOICINGS.boven.label).toBe('Twee stemmen boven');
  });
});

// ---------------------------------------------------------------- golden

function describeTrio(t: Trio): string {
  const head = `## ${t.id}@${t.melodyShift} | melodyFits=${t.melodyFits} | complete=${t.completeShare.toFixed(3)} | warnings=${t.warnings.length}`;
  const lines = [head];
  for (const p of t.order) lines.push(`${p}: ${t.parts[p].name} | ${t.parts[p].explain ?? '-'}`);
  t.parts.melodie.notes.forEach((m, i) => {
    const h = t.parts.hoog.notes[i];
    const l = t.parts.laag.notes[i];
    lines.push(`${m.start} +${m.dur} ${m.pitch} ${h.pitch} ${l.pitch} | ${h.why} | ${l.why}`);
  });
  return lines.join('\n');
}

describe('golden: trio output', () => {
  for (const song of SONGS)
    it(`the chosen trio of ${song.id} for every profile`, async () => {
      const parts: string[] = [];
      for (const p of PROFILES) {
        const view = songView(song, { lowest: p.lowest, highest: p.highest });
        const c = trioFor(view);
        parts.push(
          `# ${p.id} (${p.lowest}–${p.highest}) · ${view.keyName} · ${c.reason ?? 'trio'} · past: ${c.fitting.map((t) => `${t.voicing}@${t.melodyShift}`).join(' ') || '-'}`,
          c.chosen ? describeTrio(c.chosen) : '(geen trio)',
          '',
        );
      }
      await expect(parts.join('\n')).toMatchFileSnapshot(
        `./__snapshots__/golden-trio-${song.id}.txt`,
      );
    });
});
