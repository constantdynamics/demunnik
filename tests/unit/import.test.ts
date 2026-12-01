// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { Midi } from '@tonejs/midi';
import { strToU8, zipSync } from 'fflate';
import { parseChordSheet } from '../../src/import/chordsheet';
import { buildFromMidi, guessMelodyTrack, parseMidi, skyline } from '../../src/import/midi';
import { parseMusicXml, xmlFromFile } from '../../src/import/musicxml';
import { chordsFromNotes, matchChord } from '../../src/domain/chords-from-notes';
import { analyseAudio } from '../../src/import/audiofile';
import { synthNotes } from '../../src/pitch/signals';

const opts = { meter: [4, 4] as [number, number], chordsPerBar: 1 as const, keepLyrics: true };

describe('chord sheet (chords above lyrics)', () => {
  const sheet = `Guantanamera
[Refrein]
F        F          G7
Guantanamera, guajira
C         F          G7
Guantanamera

[Couplet 1]
C          F       G7
Yo soy un hombre sincero

[Refrein]`;
  it('extracts chords, sections and bars; repeats an empty chorus', () => {
    const r = parseChordSheet(sheet, opts);
    expect(r.format).toBe('akkoorden-boven-tekst');
    expect(r.title).toBe('Guantanamera');
    expect(r.sections.map((s) => s.label)).toEqual(['Refrein 1', 'Couplet 1', 'Refrein 2']);
    expect(r.bars).toBe(6 + 3 + 6);
    expect(r.chords.slice(0, 4).map((c) => [c.start, c.symbol])).toEqual([
      [0, 'F'],
      [8, 'G7'],
      [12, 'C'],
      [16, 'F'],
    ]);
    expect(r.key).toBe('C');
    expect(r.lyrics[0].text).toContain('Guantanamera');
  });
  it('can drop the lyrics', () => {
    const r = parseChordSheet(sheet, { ...opts, keepLyrics: false });
    expect(r.lyrics).toEqual([]);
  });
  it('reads explicit bars with beat dots and repeats', () => {
    const r = parseChordSheet('| G . . . | C . G . | x2', opts);
    expect(r.bars).toBe(4);
    expect(r.chords.map((c) => [c.start, c.symbol])).toEqual([
      [0, 'G'],
      [4, 'C'],
      [6, 'G'],
      [12, 'C'],
      [14, 'G'],
    ]);
  });
  it('two chords per bar', () => {
    const r = parseChordSheet('G D Em C', { ...opts, chordsPerBar: 2 });
    expect(r.bars).toBe(2);
    expect(r.chords[1]).toEqual({ start: 2, symbol: 'D' });
  });
});

describe('ChordPro', () => {
  it('reads directives, inline chords and sections', () => {
    const r = parseChordSheet(
      `{title: Mijn lied}
{key: G}
{time: 3/4}
{start_of_verse}
[G]Hier begint [C]het [D]lied
{end_of_verse}
{soc}
[G]Dit is het [D]refrein
{eoc}`,
      opts,
    );
    expect(r.format).toBe('chordpro');
    expect(r.title).toBe('Mijn lied');
    expect(r.key).toBe('G');
    expect(r.meter).toEqual([3, 4]);
    expect(r.sections.map((s) => s.label)).toEqual(['Couplet', 'Refrein']);
    expect(r.chords.map((c) => c.symbol)).toEqual(['G', 'C', 'D', 'G', 'D']);
    expect(r.lyrics[0].text).toBe('Hier begint het lied');
  });
});

describe('MIDI', () => {
  function makeMidi(): ArrayBuffer {
    const m = new Midi();
    m.header.setTempo(90);
    m.header.timeSignatures.push({ ticks: 0, timeSignature: [3, 4] });
    const mel = m.addTrack();
    mel.name = 'Melodie';
    [67, 71, 74, 72].forEach((p, i) =>
      mel.addNote({ midi: p, ticks: i * m.header.ppq, durationTicks: m.header.ppq }),
    );
    const harm = m.addTrack();
    harm.name = 'Tweede stem';
    [64, 67, 71, 69].forEach((p, i) =>
      harm.addNote({ midi: p, ticks: i * m.header.ppq, durationTicks: m.header.ppq }),
    );
    const pad = m.addTrack();
    pad.name = 'Piano';
    [43, 55, 59, 62].forEach((p) =>
      pad.addNote({ midi: p, ticks: 0, durationTicks: m.header.ppq * 4 }),
    );
    const out = m.toArray();
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
  }
  it('lists tracks and builds melody, second voice and chords', () => {
    const p = parseMidi(makeMidi());
    expect(p.bpm).toBe(90);
    expect(p.meter).toEqual([3, 4]);
    expect(p.tracks.map((t) => t.name)).toEqual(['Melodie', 'Tweede stem', 'Piano']);
    expect(guessMelodyTrack(p)).toBe(0);
    const r = buildFromMidi(p, 0, 1);
    expect(r.melody.map((n) => n.pitch)).toEqual([67, 71, 74, 72]);
    expect(r.harmony?.map((n) => n.pitch)).toEqual([64, 67, 71, 69]);
    expect(r.chords[0].symbol).toBe('G');
    expect(r.harmonies).toHaveLength(1);
  });
  it('builds several voices at once, each from its own track (D37)', () => {
    const p = parseMidi(makeMidi());
    const r = buildFromMidi(p, 0, [1, 2]);
    expect(r.harmonies.map((h) => h.map((n) => n.pitch))).toEqual([[64, 67, 71, 69], [62]]);
    expect(r.harmony?.map((n) => n.pitch)).toEqual([64, 67, 71, 69]);
    // No other tracks left for the chords: melody and voices give them.
    expect(r.chords.length).toBeGreaterThan(0);
    expect(buildFromMidi(p, 0, []).harmonies).toEqual([]);
    expect(buildFromMidi(p, 0, null).harmony).toBeNull();
  });
  it('skyline keeps the top note of chords', () => {
    expect(
      skyline([
        { pitch: 60, start: 0, dur: 1 },
        { pitch: 64, start: 0, dur: 1 },
      ]).map((n) => n.pitch),
    ).toEqual([64]);
  });
});

describe('MusicXML', () => {
  const xml = `<?xml version="1.0"?>
<score-partwise version="3.1">
  <work><work-title>Testlied</work-title></work>
  <part-list><score-part id="P1"><part-name>Zang</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><key><fifths>1</fifths></key><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
      <direction><sound tempo="80"/></direction>
      <harmony><root><root-step>G</root-step></root><kind>major</kind></harmony>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><lyric><syllabic>begin</syllabic><text>A</text></lyric></note>
      <note><pitch><step>B</step><octave>4</octave></pitch><duration>2</duration><voice>1</voice><lyric><syllabic>end</syllabic><text>men</text></lyric></note>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><tie type="start"/><voice>1</voice></note>
      <backup><duration>6</duration></backup>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>6</duration><voice>2</voice></note>
    </measure>
    <measure number="2">
      <harmony><root><root-step>D</root-step></root><kind>dominant</kind></harmony>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><tie type="stop"/><voice>1</voice></note>
      <note><rest/><duration>2</duration><voice>1</voice></note>
      <note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch><duration>2</duration><voice>1</voice></note>
    </measure>
  </part>
</score-partwise>`;
  it('parses parts, voices, ties, lyrics and harmony', () => {
    const p = parseMusicXml(xml);
    expect(p.title).toBe('Testlied');
    expect(p.key).toBe('G');
    expect(p.meter).toEqual([3, 4]);
    expect(p.bpm).toBe(80);
    expect(p.tracks.map((t) => t.id)).toEqual(['P1', 'P1:v2']);
    const mel = p.notesOf('P1');
    expect(mel.map((n) => [n.pitch, n.start, n.dur])).toEqual([
      [67, 0, 1],
      [71, 1, 1],
      [74, 2, 2],
      [66, 5, 1],
    ]);
    expect(mel[0].lyric).toBe('A-');
    expect(p.notesOf('P1:v2')[0]).toMatchObject({ pitch: 64, start: 0, dur: 3 });
    expect(p.chords).toEqual([
      { start: 0, symbol: 'G' },
      { start: 3, symbol: 'D7' },
    ]);
  });
  it('reads compressed .mxl', () => {
    const zip = zipSync({
      'META-INF/container.xml': strToU8(
        '<container><rootfiles><rootfile full-path="song.xml"/></rootfiles></container>',
      ),
      'song.xml': strToU8(xml),
    });
    const text = xmlFromFile(
      'lied.mxl',
      zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer,
    );
    expect(parseMusicXml(text).title).toBe('Testlied');
  });
});

describe('chords from notes and audio', () => {
  it('matches triads and sevenths', () => {
    const w = new Array(12).fill(0);
    [7, 11, 2, 5].forEach((pc) => (w[pc] = 1));
    expect(matchChord(w, 7, false)?.symbol).toBe('G7');
    expect(
      chordsFromNotes(
        [
          { pitch: 57, start: 0, dur: 4 },
          { pitch: 60, start: 0, dur: 4 },
          { pitch: 64, start: 0, dur: 4 },
        ],
        4,
        false,
      )[0].symbol,
    ).toBe('Am');
  });
  it('estimates tempo and chords from an audio signal', () => {
    const sr = 22050;
    const bpm = 100;
    const beat = 60000 / bpm;
    const notes = [];
    for (let b = 0; b < 32; b++) {
      const chord = b < 16 ? [55, 59, 62] : [60, 64, 67];
      for (const p of chord)
        notes.push({ pitch: p, startMs: 500 + b * beat, endMs: 500 + b * beat + beat * 0.5 });
    }
    const sig = synthNotes(notes, {
      sampleRate: sr,
      wave: 'saw',
      amplitude: 0.15,
      attackMs: 5,
      releaseMs: 60,
    });
    const a = analyseAudio(sig, sr, 4);
    expect(Math.abs(a.bpm - bpm)).toBeLessThanOrEqual(3);
    expect(a.chords.map((c) => c.symbol)).toEqual(expect.arrayContaining(['G', 'C']));
  });
});
