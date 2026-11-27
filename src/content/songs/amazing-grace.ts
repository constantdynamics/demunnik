/**
 * Amazing Grace — tune "New Britain" (American, 1829/1835), words John Newton
 * (Olney Hymns, 1779). Public domain. Melody checked note-for-note against an
 * MIT-licensed transcription of the engraved score in the English Wikipedia
 * article and Hymnary.org's incipit (see CREDITS.md). Chords and both second
 * voices are written for De Munnik.
 */
import { explainLine } from '../../domain/explain';
import type { Song } from '../../domain/types';
import { parseChordLine, parseNotation, stripMelisma, withLyrics } from '../notation';

const BAR = 3;

// One verse: 2 beats rest, pickup on beat 3, 14 bars.
const VERSE =
  'R:2 D4:1 | G4:2 B4:.5 ~G4:.5 | B4:2 A4:1 | G4:2 E4:1 | D4:2 D4:1 | ' +
  'G4:2 B4:.5 ~G4:.5 | B4:2 A4:1 | D5:2 B4:1 | D5:1.5 ~B4:.5 D5:.5 ~B4:.5 | ' +
  'G4:2 D4:1 | E4:1.5 ~G4:.5 G4:.5 ~E4:.5 | D4:2 D4:1 | G4:2 B4:.5 ~G4:.5 | B4:2 A4:1 | G4:3';

const LYRICS_1 =
  'A-ma-zing grace how sweet the sound, that saved a wretch like me. I once was lost but now am found, was blind but now I see.';
const LYRICS_2 =
  "'Twas grace that taught my heart to fear, and grace my fears re-lieved; how pre-cious did that grace ap-pear the hour I first be-lieved.";

const CHORDS =
  'G:3 | G:3 | G:2 D:1 | C:3 | G:3 | G:3 | G:2 D:1 | D:2 G:1 | G:3 | Em:3 | C:3 | G:3 | G:3 | G/D:2 D7:1 | G:3';

// Gospel/close voice below the melody: thirds and sixths, a held F♯ under "me",
// and a falling D–C–B in parallel sixths into the last chord.
const GOSPEL =
  'R:2 B3:1 | B3:2 D4:1 | G4:2 F#4:1 | E4:2 C4:1 | B3:2 B3:1 | B3:2 D4:1 | G4:2 F#4:1 | ' +
  'F#4:2 G4:1 | G4:3 | E4:2 B3:1 | C4:2 E4:.5 C4:.5 | B3:2 B3:1 | B3:2 D4:1 | D4:2 C4:1 | B3:3';

// Pop backing above the melody: long "ooh" notes on chord tones, with a rest
// in bar 8 where the melody turns around its high D ("once was").
const POP =
  'R:3 | D5:6 | E5:3 | B4:3 | D5:3 | D5:3 | F#5:2 D5:1 | R:3 | B4:3 | C5:3 | B4:3 | D5:3 | D5:2 C5:1 | B4:3';

const VERSE_LEN = 45;

function verseNotes(lyrics: string, offset: number) {
  const { notes } = parseNotation(VERSE, BAR, offset);
  return withLyrics(notes, lyrics);
}

function line(src: string, offset: number) {
  return stripMelisma(parseNotation(src, BAR, offset).notes);
}

const melody = [...verseNotes(LYRICS_1, 0), ...verseNotes(LYRICS_2, VERSE_LEN)];
const chords = [...parseChordLine(CHORDS, 0).chords, ...parseChordLine(CHORDS, VERSE_LEN).chords];
const gospel = [...line(GOSPEL, 0), ...line(GOSPEL, VERSE_LEN)];
const pop = [...line(POP, 0), ...line(POP, VERSE_LEN)];

export const amazingGrace: Song = {
  id: 'amazing-grace',
  title: 'Amazing Grace',
  artist: 'New Britain (trad.) · John Newton',
  origin: 'ingebouwd',
  publicDomain: true,
  key: 'G',
  meter: [3, 4],
  bpm: 76,
  melody,
  chords,
  sections: [
    { id: 'couplet-1', label: 'Couplet 1', start: 0, end: VERSE_LEN, phrases: [], together: true },
    {
      id: 'couplet-2',
      label: 'Couplet 2',
      start: VERSE_LEN,
      end: VERSE_LEN * 2,
      phrases: [],
      together: true,
    },
  ],
  harmonies: [
    {
      id: 'auteur:gospel',
      kind: 'eigen',
      style: 'close',
      source: 'auteur',
      name: 'Gospelstem',
      placement: 'onder',
      level: 3,
      notes: explainLine(gospel, melody, chords),
    },
    {
      id: 'auteur:pop',
      kind: 'eigen',
      style: 'pop-backing',
      source: 'auteur',
      name: 'Popstem',
      placement: 'boven',
      level: 4,
      notes: explainLine(pop, melody, chords),
    },
  ],
  transpose: 0,
  createdAt: '2026-11-27T00:00:00.000Z',
  credits:
    'Melodie New Britain (1829), tekst John Newton (1779): publiek domein. Akkoorden en tweede stemmen: De Munnik.',
};
