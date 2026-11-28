/**
 * Auld Lang Syne — traditional Scottish air (published with Burns's words by
 * George Thomson, Select Scottish Airs, 1799), words Robert Burns (1788).
 * Public domain. Melody checked note for note against two public-domain
 * sources: the OpenEWLD lead sheet (MIT dataset of public-domain scores) and
 * Felix Horetzky's "No. 31. Auld Lang Syne" (Mutopia, public domain); see
 * CREDITS.md for the choices where they differ. Chords: plain I–IV–V7 with vi,
 * after both sources; the cadences are plagal (Dm–B♭–F) on purpose. Both second
 * voices are written for De Munnik.
 */
import { explainLine } from '../../domain/explain';
import type { Song } from '../../domain/types';
import { parseChordLine, parseNotation, stripMelisma, withLyrics } from '../notation';

const BAR = 4;

/** Pickup bar + 16 bars: verse (8 bars) and chorus (8 bars). */
function tune(pickupThirdLine: string): string {
  return (
    'R:3 C4:1 | F4:1.5 F4:.5 F4:1 A4:1 | G4:1.5 F4:.5 G4:1 A4:1 | F4:1.5 F4:.5 A4:1 C5:1 | ' +
    `${pickupThirdLine} | C5:1.5 A4:.5 A4:1 F4:1 | G4:1.5 F4:.5 G4:1 A4:1 | F4:1.5 ~D4:.5 D4:1 ~C4:1 | ` +
    'F4:3 D5:1 | C5:1.5 ~A4:.5 A4:1 ~F4:1 | G4:1.5 F4:.5 G4:1 D5:1 | C5:1.5 ~A4:.5 A4:1 ~C5:1 | ' +
    'D5:3 D5:1 | C5:1.5 A4:.5 A4:1 F4:1 | G4:1.5 F4:.5 G4:1 A4:1 | F4:1.5 ~D4:.5 D4:1 ~C4:1 | F4:3 R:1'
  );
}

const CHORUS =
  "For auld lang syne, my dear, for auld lang syne. We'll tak a cup o' kind-ness yet, for auld lang syne.";
const VERSE_1 =
  'Should auld ac-quaint-ance be for-got, and nev-er brought to mind? Should auld ac-quaint-ance be for-got, and auld lang syne!';
// Burns's last verse: line 3 has one syllable more, so "And we'll" shares the pickup.
const VERSE_LAST =
  "And there's a hand, my trus-ty fiere! And gie's a hand o' thine! And we'll tak a right gude-wil-lie waught, for auld lang syne!";

// The second round starts in the last bar of the first: its pickup replaces the rest.
const ROUND_2 = 64;
const VERSE_END = 35; // chorus pickup "For"
const ROUND_END = 67; // end of the held "syne"

const CHORD_BARS =
  'F:4 | C7:4 | F:4 | Bb:4 | F:4 | C7:4 | Dm:2 Bb:2 | F:4 | F:4 | C7:4 | F:4 | Bb:4 | F:4 | C7:4 | Dm:2 Bb:2 | F:4';

// "Warme stem" below the melody: thirds and sixths, a held F under "mind" and the high
// "syne", a breath before the chorus, a rising C7 (B♭–C–E–G) under "syne, my dear, for"
// and a stepwise falling D–C–B♭–A in every plagal cadence.
const WARM =
  'R:3 A3:1 | A3:3 C4:1 | E4:1.5 D4:.5 E4:1 C4:1 | A3:2 C4:1 F4:1 | F4:3 F4:1 | ' +
  'A4:1.5 F4:1.5 C4:1 | Bb3:3 C4:1 | D4:1.5 C4:.5 Bb3:2 | A3:3 R:1 | F4:2 C4:2 | ' +
  'Bb3:1.5 C4:.5 E4:1 G4:1 | A4:1.5 F4:2.5 | F4:3 F4:1 | A4:1.5 F4:1.5 C4:1 | Bb3:3 C4:1 | ' +
  'D4:1.5 C4:.5 Bb3:2 | A3:3 R:1';

// "Stralende stem" above the melody: long notes climbing from A via B♭ and C to a held F
// over "mind" in the verse, opening up in sixths to the high A in the chorus, falling
// from there in the last line and closing each plagal cadence with B♭–A against the melody.
const STRALEND =
  'R:3 A4:1 | A4:3 C5:1 | Bb4:3 C5:1 | C5:3 F5:1 | F5:3 F5:1 | F5:2 C5:2 | C5:2 Bb4:1 C5:1 | ' +
  'A4:2 Bb4:2 | A4:3 F5:1 | A5:2 F5:2 | E5:1.5 C5:.5 E5:1 G5:1 | A5:2 F5:2 | F5:3 F5:1 | ' +
  'A5:2 F5:2 | E5:1.5 D5:.5 C5:2 | D5:2 Bb4:2 | A4:3 R:1';

function line(src: string) {
  return [
    ...stripMelisma(parseNotation(src, BAR, 0).notes),
    ...stripMelisma(parseNotation(src, BAR, ROUND_2).notes),
  ];
}

const round1 = withLyrics(parseNotation(tune('D5:3 D5:1'), BAR, 0).notes, `${VERSE_1} ${CHORUS}`);
const round2 = withLyrics(
  parseNotation(tune('D5:3 D5:.5 D5:.5'), BAR, ROUND_2).notes,
  `${VERSE_LAST} ${CHORUS}`,
);

const melody = [...round1, ...round2];
const chords = [
  ...parseChordLine(`F:4 | ${CHORD_BARS}`, 0).chords,
  ...parseChordLine(CHORD_BARS, ROUND_2 + BAR).chords,
];

export const auldLangSyne: Song = {
  id: 'auld-lang-syne',
  title: 'Auld Lang Syne',
  artist: 'Traditioneel (Schotland) · Robert Burns',
  origin: 'ingebouwd',
  publicDomain: true,
  key: 'F',
  meter: [4, 4],
  bpm: 80,
  melody,
  chords,
  sections: [
    { id: 'couplet-1', label: 'Couplet 1', start: 0, end: VERSE_END, phrases: [], together: true },
    {
      id: 'refrein-1',
      label: 'Refrein',
      start: VERSE_END,
      end: ROUND_END,
      phrases: [],
      together: true,
    },
    {
      id: 'couplet-2',
      label: 'Slotcouplet',
      start: ROUND_END,
      end: ROUND_2 + VERSE_END,
      phrases: [],
      together: true,
    },
    {
      id: 'refrein-2',
      label: 'Refrein (slot)',
      start: ROUND_2 + VERSE_END,
      end: ROUND_2 + ROUND_END + 1,
      phrases: [],
      together: true,
    },
  ],
  harmonies: [
    {
      id: 'auteur:warm',
      kind: 'eigen',
      source: 'auteur',
      name: 'Warme stem',
      placement: 'onder',
      level: 3,
      notes: explainLine(line(WARM), melody, chords),
    },
    {
      id: 'auteur:stralend',
      kind: 'eigen',
      source: 'auteur',
      name: 'Stralende stem',
      placement: 'boven',
      level: 4,
      notes: explainLine(line(STRALEND), melody, chords),
    },
  ],
  transpose: 0,
  createdAt: '2026-11-28T00:00:00.000Z',
  credits:
    'Melodie traditioneel (Thomson, 1799), tekst Robert Burns (1788): publiek domein. Akkoorden naar Horetzky en OpenEWLD; tweede stemmen: De Munnik.',
};
