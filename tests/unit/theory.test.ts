import { describe, expect, it } from 'vitest';
import {
  barBeats,
  chordToneFunction,
  diatonicChords,
  diatonicShift,
  displayNote,
  estimateKey,
  estimateKeyFromNotes,
  hzToMidi,
  intervalName,
  isChordSymbol,
  keyLabel,
  metricWeight,
  midiToHz,
  noteName,
  parseChord,
  parseKey,
  solfaName,
  transposeChordSymbol,
  transposeKey,
} from '../../src/domain/theory';

describe('keys and names', () => {
  it('parses keys with spelling', () => {
    expect(parseKey('G')).toMatchObject({ tonic: 7, mode: 'major', flats: false });
    expect(parseKey('Bb').flats).toBe(true);
    expect(parseKey('Dm')).toMatchObject({ tonic: 2, mode: 'minor', flats: true });
    expect(parseKey('F#m').scale).toEqual([6, 8, 9, 11, 1, 2, 4]);
    expect(keyLabel('Am')).toBe('A klein');
    expect(keyLabel('Eb')).toBe('E♭ groot');
  });
  it('transposes keys', () => {
    expect(transposeKey('G', -2)).toBe('F');
    expect(transposeKey('C', 1)).toBe('Db');
    expect(transposeKey('Am', 2)).toBe('Bm');
  });
  it('names notes with ♯ and ♭', () => {
    expect(noteName(61)).toBe('C♯');
    expect(noteName(61, true)).toBe('D♭');
    expect(noteName(60, false, true)).toBe('C4');
    expect(displayNote(67, parseKey('G'), 'solmisatie')).toBe('do');
    expect(solfaName(69, parseKey('Am'))).toBe('la');
  });
  it('converts Hz and midi', () => {
    expect(midiToHz(69)).toBe(440);
    expect(hzToMidi(261.6256)).toBeCloseTo(60, 3);
    expect(midiToHz(69, 442)).toBe(442);
  });
  it('names intervals in Dutch', () => {
    expect(intervalName(3)).toBe('kleine terts');
    expect(intervalName(9)).toBe('grote sext');
    expect(intervalName(7)).toBe('reine kwint');
    expect(intervalName(12)).toBe('octaaf');
    expect(intervalName(15)).toBe('kleine terts (+ octaaf)');
  });
});

describe('diatonic motion', () => {
  const G = parseKey('G');
  it('moves thirds within the scale (alternating major and minor)', () => {
    expect(diatonicShift(67, 2, G)).toBe(71); // G → B (major third)
    expect(diatonicShift(69, 2, G)).toBe(72); // A → C (minor third)
    expect(diatonicShift(71, 2, G)).toBe(74); // B → D (minor third)
    expect(diatonicShift(74, -5, G)).toBe(66); // D → F♯ below (sixth)
  });
  it('snaps chromatic notes before moving', () => {
    expect(diatonicShift(65, 2, G)).toBe(69); // F → (F♯) → A
  });
});

describe('chords', () => {
  it('parses symbols including slash and sevenths', () => {
    const d = parseChord('D/F#');
    expect(d).toMatchObject({ root: 2, bass: 6, valid: true, quality: 'majeur' });
    expect(parseChord('Em7').pcs).toEqual([4, 7, 11, 2]);
    expect(parseChord('G7').seventh).toBe(true);
    expect(parseChord('Bbmaj7').valid).toBe(true);
    expect(parseChord('Hello').valid).toBe(false);
  });
  it('tells chord tone functions', () => {
    const d = parseChord('D');
    expect(chordToneFunction(62, d)).toBe('grondtoon');
    expect(chordToneFunction(66, d)).toBe('terts');
    expect(chordToneFunction(69, d)).toBe('kwint');
    expect(chordToneFunction(60, d)).toBeNull();
  });
  it('recognises chord tokens', () => {
    expect(isChordSymbol('G7')).toBe(true);
    expect(isChordSymbol('Am/G')).toBe(true);
    expect(isChordSymbol('Guantanamera')).toBe(false);
    expect(isChordSymbol('And')).toBe(false);
  });
  it('transposes chord symbols', () => {
    expect(transposeChordSymbol('D/F#', -2, false)).toBe('C/E');
    expect(transposeChordSymbol('Em7', 1, true)).toBe('Fm7');
  });
  it('lists diatonic chords with the dominant seventh', () => {
    expect(diatonicChords(parseKey('C'))).toEqual(['C', 'Dm', 'Em', 'F', 'G', 'Am', 'G7']);
  });
  it('estimates keys from chords and notes', () => {
    expect(estimateKey(['F', 'F', 'G7', 'C', 'F', 'G7', 'C'])).toBe('C');
    expect(estimateKey(['Am', 'Dm', 'E7', 'Am'])).toBe('Am');
    const gMajor = [67, 69, 71, 72, 74, 76, 78, 79].map((p) => ({ pitch: p, dur: 1 }));
    expect(estimateKeyFromNotes([...gMajor, { pitch: 67, dur: 4 }])).toBe('G');
  });
});

describe('meter', () => {
  it('knows bar lengths and metric weights', () => {
    expect(barBeats([3, 4])).toBe(3);
    expect(barBeats([6, 8])).toBe(3);
    expect(metricWeight(0, [4, 4])).toBe(2);
    expect(metricWeight(2, [4, 4])).toBe(1);
    expect(metricWeight(1, [4, 4])).toBe(0);
    expect(metricWeight(3, [3, 4])).toBe(2);
    expect(metricWeight(1.5, [6, 8])).toBe(1);
  });
});
