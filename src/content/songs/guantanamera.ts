/**
 * Guantanamera — chord template only. The melody (Joseíto Fernández, †1979)
 * is protected, so it is not shipped: the singer adds it by singing it in
 * (route "Inzingen"), over this accompaniment. The I–IV–V chord pattern is
 * the PO's own choice: chorus F F G7 | C F G7, twice, in C major.
 */
import type { ChordEvent, Section, Song } from '../../domain/types';

const BAR = 4;

function bars(symbols: string[], startBar: number): ChordEvent[] {
  const out: ChordEvent[] = [];
  symbols.forEach((s, i) => {
    const prev = out[out.length - 1];
    if (!prev || prev.symbol !== s) out.push({ start: (startBar + i) * BAR, symbol: s });
  });
  return out;
}

const CHORUS = ['F', 'F', 'G7', 'C', 'F', 'G7', 'F', 'F', 'G7', 'C', 'F', 'G7'];
const VERSE = ['C', 'F', 'G7', 'C', 'F', 'G7', 'C', 'F', 'G7', 'C', 'F', 'G7'];

const sections: Section[] = [
  { id: 'refrein-1', label: 'Refrein', start: 0, end: 12 * BAR, phrases: [], together: true },
  {
    id: 'couplet-1',
    label: 'Couplet',
    start: 12 * BAR,
    end: 24 * BAR,
    phrases: [],
    together: false,
  },
  {
    id: 'refrein-2',
    label: 'Refrein 2',
    start: 24 * BAR,
    end: 36 * BAR,
    phrases: [],
    together: true,
  },
];

export const guantanamera: Song = {
  id: 'guantanamera',
  title: 'Guantanamera',
  artist: 'Akkoordensjabloon · zing de melodie zelf in',
  origin: 'ingebouwd',
  publicDomain: false,
  key: 'C',
  meter: [4, 4],
  bpm: 100,
  melody: [],
  chords: [...bars(CHORUS, 0), ...bars(VERSE, 12), ...bars(CHORUS, 24)],
  sections,
  harmonies: [],
  stylePreset: 'folk-boven',
  transpose: 0,
  createdAt: '2026-11-27T00:00:00.000Z',
  notesForUser:
    'Alleen de akkoorden zijn meegeleverd. Zing de melodie in (Liedje bewerken → Melodie inzingen); de begeleiding speelt mee. Daarna maakt de app de tweede stemmen.',
  credits:
    'Akkoordenschema (I–IV–V) op aanwijzing van de PO. Melodie niet meegeleverd: auteursrechtelijk beschermd.',
};
