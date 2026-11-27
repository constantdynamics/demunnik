import { describe, expect, it } from 'vitest';
import { amazingGrace } from '../../src/content/songs/amazing-grace';
import { autoSections, splitPhrases } from '../../src/domain/phrasing';
import { parseNotation, syllables, toNotation, withLyrics } from '../../src/content/notation';
import { unitFor, songView } from '../../src/domain/songview';

describe('phrases', () => {
  it('splits a verse of Amazing Grace into its four text lines', () => {
    const ps = splitPhrases(amazingGrace.melody, { start: 0, end: 45 }, [3, 4], 76, 'regel');
    expect(ps).toEqual([
      { start: 2, end: 14 },
      { start: 14, end: 23 },
      { start: 23, end: 35 },
      { start: 35, end: 45 },
    ]);
  });
  it('short phrases are 2–4 seconds', () => {
    const ps = splitPhrases(amazingGrace.melody, { start: 0, end: 45 }, [3, 4], 76, 'kort');
    const spb = 60 / 76;
    for (const p of ps) {
      const sec = (p.end - p.start) * spb;
      expect(sec).toBeGreaterThanOrEqual(1.8);
      expect(sec).toBeLessThanOrEqual(5);
    }
  });
  it('a couplet is one phrase', () => {
    expect(splitPhrases(amazingGrace.melody, { start: 0, end: 45 }, [3, 4], 76, 'couplet')).toEqual(
      [{ start: 2, end: 45 }],
    );
  });
  it('finds repeated sections', () => {
    const secs = autoSections({ ...amazingGrace, sections: [] });
    expect(secs.length).toBeGreaterThanOrEqual(2);
    expect(secs[0].start).toBe(0);
  });
  it('builds units for phrases, pairs, sections and the song', () => {
    const view = songView(amazingGrace, { lowest: 48, highest: 69 });
    expect(unitFor(view, 'couplet-1', 'p1', 'regel')?.span).toEqual({ start: 14, end: 23 });
    expect(unitFor(view, 'couplet-1', 'p0-1', 'regel')?.span).toEqual({ start: 2, end: 23 });
    expect(unitFor(view, 'couplet-2', 'sectie', 'regel')?.span).toEqual({ start: 47, end: 90 });
    expect(unitFor(view, 'couplet-1', 'lied', 'regel')?.span).toEqual({ start: 2, end: 90 });
  });
});

describe('notation', () => {
  it('parses notes, rests, melisma and lyrics', () => {
    const { notes, length, barErrors } = parseNotation('R:2 D4:1 | G4:2 B4:.5 ~G4:.5', 3);
    expect(length).toBe(6);
    expect(barErrors).toEqual([]);
    const withL = withLyrics(notes, 'A-ma-zing');
    expect(withL.map((n) => n.lyric)).toEqual(['A-', 'ma-', 'zing', undefined]);
    expect(syllables("'Twas grace re-lieved")).toEqual(["'Twas", 'grace', 're-', 'lieved']);
  });
  it('round-trips notes through text', () => {
    const { notes } = parseNotation('D4:1 G4:2 R:1 B4:.5 A4:1.5', 4);
    const text = toNotation(notes, 4);
    const back = parseNotation(text).notes;
    expect(back.map((n) => [n.pitch, n.start, n.dur])).toEqual(
      notes.map((n) => [n.pitch, n.start, n.dur]),
    );
  });
});
