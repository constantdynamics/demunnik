/**
 * Warm-ups (niveau 0): short ear and interval exercises, generated as tiny
 * songs in the singer's range so they reuse the practice screen and scoring.
 */
import { generateLine, type VoiceRange } from './harmony';
import { intervalName, keyName, mod12, parseKey, pcName } from './theory';
import type { HarmonyLine, Note, Song } from './types';

export interface WarmupDef {
  id: string;
  title: string;
  explain: string;
}

export const WARMUPS: WarmupDef[] = [
  {
    id: 'unisono',
    title: 'Unisono matchen',
    explain: 'De app speelt een toon; jij zingt precies dezelfde toon.',
  },
  {
    id: 'kwint',
    title: 'Kwint boven een bordun',
    explain: 'Een lange grondtoon klinkt; zing de kwint erboven en houd hem vast.',
  },
  {
    id: 'terts',
    title: 'Terts boven een bordun',
    explain: 'Zing de grote terts boven de grondtoon. Luister hoe hij gaat glanzen.',
  },
  {
    id: 'sext',
    title: 'Sext onder een bordun',
    explain: 'Zing een sext onder de grondtoon: de klank van een warme tweede stem.',
  },
  {
    id: 'ladder-boven',
    title: 'Terts boven een toonladder',
    explain: 'De melodie loopt de toonladder op en af; jij zingt steeds een terts hoger.',
  },
  {
    id: 'ladder-onder',
    title: 'Terts onder een toonladder',
    explain: 'De melodie loopt de toonladder op en af; jij zingt steeds een terts lager.',
  },
];

export function warmupOfDay(day: string): WarmupDef {
  const n = day.split('-').reduce((s, x) => s + Number(x), 0);
  return WARMUPS[n % WARMUPS.length];
}

function tonicFor(range: VoiceRange, offset: number): number {
  // The tonic sits so that the exercise lies in the middle of the range.
  const center = Math.round((range.lowest + range.highest) / 2);
  return center - offset;
}

function line(
  id: string,
  kind: HarmonyLine['kind'],
  notes: HarmonyLine['notes'],
  name: string,
): HarmonyLine {
  return { id, kind, source: 'auteur', notes, name, level: 0, placement: 'boven' };
}

export function warmupSong(id: string, range: VoiceRange): Song | null {
  const def = WARMUPS.find((w) => w.id === id);
  if (!def) return null;
  const base: Omit<Song, 'melody' | 'chords' | 'harmonies' | 'key'> = {
    id: `opwarmer:${id}`,
    title: def.title,
    origin: 'ingebouwd',
    publicDomain: true,
    meter: [4, 4],
    bpm: 72,
    sections: [],
    transpose: 0,
    createdAt: '2026-11-27T00:00:00.000Z',
    notesForUser: def.explain,
  };
  let melody: Note[] = [];
  let harm: HarmonyLine;
  let tonic: number;
  if (id === 'unisono') {
    tonic = tonicFor(range, 3);
    const steps = [0, 4, 7, 2, 5, 0];
    melody = steps.map((s, i) => ({ pitch: tonic + s, start: i * 4, dur: 3 }));
    harm = line(
      'auteur:unisono',
      'unisono',
      melody.map((n) => ({ ...n, why: 'unisono' })),
      'Unisono',
    );
  } else if (id === 'kwint' || id === 'terts' || id === 'sext') {
    const iv = id === 'kwint' ? 7 : id === 'terts' ? 4 : -9;
    tonic = tonicFor(range, iv > 0 ? Math.round(iv / 2) : -4);
    melody = [0, 1, 2].map((i) => ({ pitch: tonic, start: i * 8, dur: 6 }));
    harm = {
      ...line(
        `auteur:${id}`,
        'eigen',
        melody.map((n) => ({
          ...n,
          pitch: n.pitch + iv,
          why: `${intervalName(Math.abs(iv))} ${iv > 0 ? 'boven' : 'onder'} de bordun`,
        })),
        `${intervalName(Math.abs(iv))} ${iv > 0 ? 'boven' : 'onder'}`,
      ),
      placement: iv > 0 ? 'boven' : 'onder',
    };
  } else {
    const above = id === 'ladder-boven';
    tonic = tonicFor(range, above ? 6 : 1);
    const scale = [0, 2, 4, 5, 7, 5, 4, 2, 0];
    melody = scale.map((s, i) => ({
      pitch: tonic + s,
      start: i * 2,
      dur: i === scale.length - 1 ? 4 : 2,
    }));
    const key = parseKey(keyName(mod12(tonic), 'major'));
    const tonicName = pcName(mod12(tonic), key.flats);
    const fifthName = pcName(mod12(tonic + 7), key.flats);
    const chords = [
      { start: 0, symbol: tonicName },
      { start: 6, symbol: fifthName },
      { start: 10, symbol: tonicName },
      { start: 12, symbol: fifthName },
      { start: 16, symbol: tonicName },
    ];
    const generated = generateLine(above ? 'terts-boven' : 'terts-onder', {
      melody,
      chords,
      key,
      meter: [4, 4],
      range: { lowest: range.lowest - 12, highest: range.highest + 12 },
      placement: above ? 'boven' : 'onder',
    });
    const end = 20;
    return {
      ...base,
      key: key.name,
      melody,
      chords,
      sections: [
        {
          id: 'oefening',
          label: def.title,
          start: 0,
          end,
          phrases: [{ start: 0, end }],
          manualPhrases: true,
        },
      ],
      harmonies: [
        {
          ...generated,
          id: `auteur:${id}`,
          source: 'auteur',
          level: 0,
          name: above ? 'Terts boven' : 'Terts onder',
        },
      ],
    };
  }
  const key = parseKey(keyName(mod12(tonic), 'major'));
  const end = melody.reduce((e, n) => Math.max(e, n.start + n.dur), 0);
  return {
    ...base,
    key: key.name,
    melody,
    chords: [
      { start: 0, symbol: pcName(mod12(tonic), key.flats).replace('♯', '#').replace('♭', 'b') },
    ],
    sections: [
      {
        id: 'oefening',
        label: def.title,
        start: 0,
        end,
        phrases: [{ start: 0, end }],
        manualPhrases: true,
      },
    ],
    harmonies: [harm],
  };
}
