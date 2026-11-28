/**
 * Golden snapshot: what the duet engine and the scoring produce today, so later
 * changes (the trio, D32–D35) can prove they leave the existing flow untouched.
 *  - songView lines (every note: start, length, pitch, lyric, why) for the
 *    built-in songs with a melody × the six voice types and the default profile;
 *  - scoreTake on the scoring fixtures.
 * Update only when a change is meant to alter this output (`vitest run -u`).
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_SONGS } from '../../src/content/songs';
import { songView } from '../../src/domain/songview';
import { scoreTake } from '../../src/domain/scoring';
import type { HarmonyLine } from '../../src/domain/types';
import { input, melody, target, track } from './scoring-fixtures';

// The six voice types and the default profile (src/store/app.ts), fixed here on
// purpose: the golden output must not move when those defaults are edited.
const PROFILES = [
  { id: 'bas', lowest: 40, highest: 60 },
  { id: 'bariton', lowest: 43, highest: 64 },
  { id: 'tenor', lowest: 48, highest: 69 },
  { id: 'alt', lowest: 53, highest: 74 },
  { id: 'mezzo', lowest: 57, highest: 77 },
  { id: 'sopraan', lowest: 60, highest: 81 },
  { id: 'standaard', lowest: 45, highest: 66 },
];

function describeLine(l: HarmonyLine): string {
  const head = [
    `## ${l.id}`,
    `kind=${l.kind}`,
    `style=${l.style ?? '-'}`,
    `source=${l.source}`,
    `name=${l.name ?? '-'}`,
    `placement=${l.placement ?? '-'}`,
    `level=${l.level ?? '-'}`,
    `octaveShift=${l.octaveShift ?? 0}`,
  ].join(' | ');
  const out = [head];
  if (l.explain) out.push(`explain: ${l.explain}`);
  for (const r of l.remarks ?? []) out.push(`remark: ${r}`);
  for (const n of l.notes)
    out.push(`${n.start} +${n.dur} ${n.pitch} ${n.lyric ?? '-'} | ${n.why ?? '-'}`);
  return out.join('\n');
}

const songs = BUILTIN_SONGS.filter((s) => s.melody.length);

describe('golden: duet engine output', () => {
  it('covers Amazing Grace and Auld Lang Syne', () => {
    expect(songs.map((s) => s.id)).toEqual(['amazing-grace', 'auld-lang-syne']);
  });
  for (const song of songs) {
    it(`songView lines of ${song.id} for every profile`, async () => {
      const parts: string[] = [];
      for (const p of PROFILES) {
        const view = songView(song, { lowest: p.lowest, highest: p.highest });
        parts.push(
          `# ${p.id} (${p.lowest}–${p.highest}) · ${view.keyName} · ${view.placement} · ${view.lines.length} lijnen`,
          ...view.lines.map(describeLine),
          '',
        );
      }
      await expect(parts.join('\n')).toMatchFileSnapshot(
        `./__snapshots__/golden-songview-${song.id}.txt`,
      );
    });
  }
});

describe('golden: scoreTake on the scoring fixtures', () => {
  const wrong = target.map((n, i) => (i === 3 ? { ...n, pitch: n.pitch - 2 } : n));
  const cases: [string, () => ReturnType<typeof scoreTake>][] = [
    ['right line', () => scoreTake(track(target), input)],
    ['40 cents low', () => scoreTake(track(target, { centsOffset: -40 }), input)],
    ['20 cents low', () => scoreTake(track(target, { centsOffset: -20 }), input)],
    ['melody sung', () => scoreTake(track(melody), input)],
    ['an octave lower', () => scoreTake(track(target, { octave: -1 }), input)],
    ['silence', () => scoreTake(track([]), input)],
    ['late entry', () => scoreTake(track(target, { timeOffsetMs: 320 }), input)],
    ['one wrong note', () => scoreTake(track(wrong), input)],
    [
      '22 cents low, streng',
      () => scoreTake(track(target, { centsOffset: -22 }), { ...input, tolerance: 'streng' }),
    ],
    [
      '22 cents low, mild',
      () => scoreTake(track(target, { centsOffset: -22 }), { ...input, tolerance: 'mild' }),
    ],
    [
      'melody as target',
      () => scoreTake(track(melody), { ...input, target: melody.map((n) => ({ ...n })) }),
    ],
  ];
  for (const [name, run] of cases) {
    it(name, () => {
      expect(run()).toMatchSnapshot();
    });
  }
});
