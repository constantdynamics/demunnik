import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { transcribe, segmentTrack } from '../../src/domain/transcribe';
import { createMpm } from '../../src/pitch/detect';
import { analyseSignal } from '../../src/pitch/tracker';
import { synthNotes } from '../../src/pitch/signals';
import { decodeWav, encodeWav, resample } from '../../src/pitch/wav';
import { detectOnsets, envelope, estimateLatency, leakRatio } from '../../src/domain/latency';
import {
  arrange,
  voiceChord,
  type ArrangeOptions,
  type Arrangement,
} from '../../src/domain/arrange';
import { songView, unitFor } from '../../src/domain/songview';
import { notesInSpan } from '../../src/domain/timeline';
import { anchorPart, thirdPart, trioFor } from '../../src/domain/trio';
import type { Note } from '../../src/domain/types';
import { WARMUPS, warmupSong, warmupOfDay } from '../../src/domain/warmups';
import { MunnikDB, setDb, DB_VERSION } from '../../src/store/db';
import { migrateBackup, songRepo, takeRepo } from '../../src/store/repos';
import { BACKUP_FORMAT } from '../../src/store/schemas';
import { amazingGrace } from '../../src/content/songs/amazing-grace';
import { auldLangSyne } from '../../src/content/songs/auld-lang-syne';
import { fixClock } from '../../src/lib/clock';

describe('transcription (inzingen)', () => {
  it('turns a sung melody into notes on the beat grid', () => {
    const sr = 22050;
    const bpm = 90;
    const beat = 60000 / bpm;
    const pitches = [67, 69, 71, 72, 74, 74, 72, 71];
    const durs = [1, 1, 1, 1, 2, 1, 1, 2];
    let t = 0;
    const notes = pitches.map((p, i) => {
      const n = { pitch: p, startMs: t * beat, endMs: (t + durs[i]) * beat - 60 };
      t += durs[i];
      return n;
    });
    // Sung 30 cents sharp with vibrato: tuning is corrected.
    const sig = synthNotes(notes, {
      sampleRate: sr,
      wave: 'vowel',
      vibratoHz: 5.5,
      vibratoCents: 30,
      centsOffset: 30,
      timeOffsetMs: 40,
    });
    const det = createMpm(1024);
    const frames = analyseSignal(sig, sr, (b, s) => det.detect(b, s), 1024, 10);
    const r = transcribe(frames, { bpm, grid: 0.5 });
    expect(r.notes.map((n) => n.pitch)).toEqual(pitches);
    expect(r.notes.map((n) => n.start)).toEqual([0, 1, 2, 3, 4, 6, 7, 8]);
    expect(r.key).toBe('G');
    expect(r.tuningCents).toBeGreaterThan(15);
  });
  it('uses tapped beats for free tempo', () => {
    const frames = [];
    for (let t = 0; t < 1900; t += 10) frames.push({ t, hz: t < 950 ? 392 : 440, clarity: 0.95 });
    const r = transcribe(frames, { bpm: 60, grid: 0.5, beatTimesMs: [0, 500, 1000, 1500, 2000] });
    expect(r.notes.map((n) => [n.pitch, n.start])).toEqual([
      [67, 0],
      [69, 2],
    ]);
    expect(segmentTrack([])).toEqual([]);
  });
});

describe('wav', () => {
  it('encodes and decodes PCM', () => {
    const s = new Float32Array(1000).map((_, i) => Math.sin(i / 10) * 0.5);
    const back = decodeWav(encodeWav(s, 22050));
    expect(back.sampleRate).toBe(22050);
    expect(back.samples[100]).toBeCloseTo(s[100], 3);
    expect(resample(s, 44100, 22050).length).toBe(500);
  });
});

describe('latency and headphone check', () => {
  it('finds onsets and the median offset', () => {
    const sr = 22050;
    const sig = new Float32Array(sr * 4);
    const clicks = [500, 1000, 1500, 2000, 2500, 3000];
    for (const c of clicks) {
      const start = Math.round(((c + 120) / 1000) * sr); // 120 ms latency
      for (let i = 0; i < sr * 0.1; i++) sig[start + i] = Math.sin(i / 3) * 0.4;
    }
    const onsets = detectOnsets(envelope(sig, sr, 2));
    const est = estimateLatency(clicks, onsets);
    expect(est.ok).toBe(true);
    expect(Math.abs(est.latencyMs - 120)).toBeLessThanOrEqual(5);
  });
  it('detects test tones leaking into the microphone', () => {
    const tones = [{ startMs: 0, endMs: 500, hz: 523.25 }];
    const leaking = Array.from({ length: 50 }, (_, i) => ({ t: i * 10, hz: 523 }));
    const quiet = Array.from({ length: 50 }, (_, i) => ({ t: i * 10, hz: null }));
    expect(leakRatio(leaking, tones)).toBeGreaterThan(0.8);
    expect(leakRatio(quiet, tones)).toBe(0);
  });
});

describe('arrangement', () => {
  it('count-in, start note, melody, support and accompaniment', () => {
    const a = arrange({
      span: { start: 2, end: 14 },
      melody: amazingGrace.melody,
      target: amazingGrace.harmonies[0].notes,
      chords: amazingGrace.chords,
      meter: [3, 4],
      bpm: 76,
      tempo: 1,
      countInBeats: 3,
      startNote: true,
      melodyOn: true,
      support: 0.6,
      accompaniment: 'piano',
      click: false,
    });
    expect(a.events.filter((e) => e.kind === 'click')).toHaveLength(3);
    const cue = a.events.find((e) => e.kind === 'cue');
    expect(cue?.midi).toBe(amazingGrace.harmonies[0].notes[0].pitch);
    expect(cue!.t + cue!.dur).toBeLessThanOrEqual(a.unitStart);
    expect(a.events.filter((e) => e.kind === 'support').every((e) => e.gain === 0.6)).toBe(true);
    expect(a.events.some((e) => e.kind === 'bass')).toBe(true);
    expect(a.end - a.unitStart).toBeCloseTo((12 * 60) / 76, 3);
  });
  it('voices chords closely', () => {
    const v = voiceChord([7, 11, 2]);
    expect(v[v.length - 1] - v[0]).toBeLessThanOrEqual(9);
  });
});

describe('warm-ups', () => {
  it('generate in range for every exercise', () => {
    for (const w of WARMUPS) {
      const s = warmupSong(w.id, { lowest: 48, highest: 69 });
      expect(s?.harmonies[0].notes.every((n) => n.pitch >= 48 && n.pitch <= 69)).toBe(true);
    }
    expect(warmupOfDay('2026-11-27')).toBeTruthy();
  });
});

describe('storage', () => {
  afterEach(async () => {
    setDb(null);
    fixClock(null);
  });
  it('migrates a v1 database to v2', async () => {
    const name = `t-${Math.random()}`;
    const v1 = new Dexie(name);
    v1.version(1).stores({
      songs: 'id',
      takes: 'id, songId, [songId+sectionId], day, at, bestOfDay, pinned',
      audio: 'id',
      progress: 'key',
      kv: 'key',
    });
    await v1.open();
    await v1
      .table('takes')
      .add({ id: 't1', songId: 's', sectionId: 'c', phraseIndex: 2, at: '2026-11-01T10:00:00Z' });
    v1.close();
    const db = new MunnikDB(name);
    await db.open();
    expect(db.verno).toBe(DB_VERSION);
    const t = await db.takes.get('t1');
    expect(t).toMatchObject({ unitKey: 'p2', day: '2026-11-01', pinned: false, bestOfDay: false });
    db.close();
  });
  it('stores own songs and takes with best-of-day', async () => {
    const db = new MunnikDB(`t-${Math.random()}`);
    setDb(db);
    await songRepo.put({ ...amazingGrace, id: 'eigen', origin: 'eigen' });
    expect((await songRepo.list()).some((s) => s.id === 'eigen')).toBe(true);
    const base = {
      songId: 'eigen',
      sectionId: 'c',
      unitKey: 'p0',
      harmonyId: 'l',
      mode: 'oefen' as const,
      day: '2026-11-27',
      level: 2,
      support: 0,
      pitchTrack: [],
      bestOfDay: false,
      pinned: false,
      scoring: {
        target: [],
        melody: [],
        tolerance: 'normaal' as const,
        a4: 440,
        keyTonic: 7,
        keyMode: 'major' as const,
      },
      tempo: 1,
      transpose: 0,
      durationMs: 1,
      audioMime: 'audio/wav',
      latencyMs: 0,
      verdict: 'bijna' as const,
    };
    const score = (total: number) => ({
      total,
      pitch: total,
      timing: 1,
      stability: 1,
      inTuneRatio: 1,
      meanCents: 0,
      melodyCaptureRatio: 0,
    });
    await takeRepo.add(
      { ...base, id: 'a', at: '2026-11-27T10:00:00Z', score: score(70), audioRef: 'x1' },
      new Blob(['a']),
    );
    await takeRepo.add(
      { ...base, id: 'b', at: '2026-11-27T11:00:00Z', score: score(85), audioRef: 'x2' },
      new Blob(['b']),
    );
    const all = await takeRepo.forUnit('eigen', 'c', 'p0');
    expect(all.find((t) => t.id === 'b')?.bestOfDay).toBe(true);
    expect(all.find((t) => t.id === 'a')?.bestOfDay).toBe(false);
    fixClock(new Date('2026-12-10T12:00:00Z'));
    expect(await takeRepo.cleanUp(7)).toBe(1);
    expect(await takeRepo.audio('x1')).toBeUndefined();
  });
  it('rejects foreign or newer backup files', () => {
    expect(() => migrateBackup({ format: 'iets' })).toThrow(/geen back-up/);
    expect(() => migrateBackup({ format: BACKUP_FORMAT, version: 99 })).toThrow(/nieuwere versie/);
  });
});

describe('review fixes: count-in and tips', () => {
  it('accents the count-in on the song’s own downbeat (pickup stays a pickup)', () => {
    const a = arrange({
      span: { start: 2, end: 14 }, // pickup on beat 3 of a 3/4 bar
      melody: amazingGrace.melody,
      target: [],
      chords: amazingGrace.chords,
      meter: [3, 4],
      bpm: 76,
      tempo: 1,
      countInBeats: 3,
      startNote: false,
      melodyOn: false,
      support: 0,
      accompaniment: 'uit',
      click: false,
    });
    expect(a.events.filter((e) => e.kind === 'click').map((e) => !!e.accent)).toEqual([
      false,
      true,
      false,
    ]);
  });
  it('puts count-in clicks on whole beats, also for a half-beat pickup and in 6/8', () => {
    const base = {
      melody: amazingGrace.melody,
      target: [],
      chords: [],
      bpm: 60,
      tempo: 1,
      startNote: false,
      melodyOn: false,
      support: 0,
      accompaniment: 'uit' as const,
      click: false,
    };
    // 4/4, the phrase starts on the "and" of beat 4 (bar position 3.5).
    const a = arrange({ ...base, span: { start: 3.5, end: 8 }, meter: [4, 4], countInBeats: 4 });
    const clicks = a.events.filter((e) => e.kind === 'click');
    const spb = a.secPerBeat;
    const lead = clicks[0].t;
    // Bar positions of the clicks: 0, 1, 2, 3 (accent on 0); the phrase half a beat after the last.
    expect(clicks.map((c) => (c.t - lead) / spb)).toEqual([0, 1, 2, 3]);
    expect(clicks.map((c) => !!c.accent)).toEqual([true, false, false, false]);
    expect((a.unitStart - lead) / spb).toBeCloseTo(3.5);
    // 6/8: two clicks per bar on the dotted quarter.
    const b = arrange({ ...base, span: { start: 0, end: 6 }, meter: [6, 8], countInBeats: 3 });
    const c8 = b.events.filter((e) => e.kind === 'click');
    expect(c8.map((c) => (c.t - c8[0].t) / b.secPerBeat)).toEqual([0, 1.5]);
    expect(c8.map((c) => !!c.accent)).toEqual([true, false]);
  });
});

// ---------------------------------------------------------------- trio audio (D34)

/** Arrangements the duet uses today; `third` is never set here. */
const DUET_ARRANGEMENTS: [string, ArrangeOptions][] = [
  [
    'amazing-grace p1 piano, support 0.6, start note',
    {
      span: { start: 2, end: 14 },
      melody: amazingGrace.melody,
      target: amazingGrace.harmonies[0].notes,
      chords: amazingGrace.chords,
      meter: [3, 4],
      bpm: 76,
      tempo: 1,
      countInBeats: 3,
      startNote: true,
      melodyOn: true,
      support: 0.6,
      accompaniment: 'piano',
      click: false,
    },
  ],
  [
    'amazing-grace verse gitaar, support 0, click, slower, lead-in',
    {
      span: { start: 0, end: 50 },
      melody: amazingGrace.melody,
      target: amazingGrace.harmonies[1].notes,
      chords: amazingGrace.chords,
      meter: [3, 4],
      bpm: 76,
      tempo: 0.8,
      countInBeats: 3,
      startNote: false,
      melodyOn: true,
      support: 0,
      accompaniment: 'gitaar',
      click: true,
      leadIn: 1,
    },
  ],
  [
    'auld-lang-syne verse, no accompaniment, support 1',
    {
      span: { start: 0, end: 34 },
      melody: auldLangSyne.melody,
      target: auldLangSyne.harmonies[0].notes,
      chords: auldLangSyne.chords,
      meter: [4, 4],
      bpm: 80,
      tempo: 1,
      countInBeats: 4,
      startNote: true,
      melodyOn: true,
      support: 1,
      accompaniment: 'uit',
      click: false,
    },
  ],
  [
    'auld-lang-syne piano, melody off, support 0.3',
    {
      span: { start: 3, end: 19 },
      melody: auldLangSyne.melody,
      target: auldLangSyne.harmonies[1].notes,
      chords: auldLangSyne.chords,
      meter: [4, 4],
      bpm: 80,
      tempo: 1.2,
      countInBeats: 1,
      startNote: true,
      melodyOn: false,
      support: 0.3,
      accompaniment: 'piano',
      click: false,
    },
  ],
];

/** One line per event; numbers as JavaScript prints them, so any change shows. */
function describeArrangement(name: string, a: Arrangement): string {
  const head = `# ${name} · unitStart=${a.unitStart} · end=${a.end} · secPerBeat=${a.secPerBeat}`;
  const v = (x: unknown) => (x === undefined ? '-' : String(x));
  const rows = a.events.map(
    (e) => `${e.t} +${e.dur} ${e.kind} midi=${v(e.midi)} gain=${v(e.gain)} accent=${v(e.accent)}`,
  );
  return [head, ...rows, ''].join('\n');
}

describe('golden: duet arrangements', () => {
  it('stay exactly as before the trio', async () => {
    const out = DUET_ARRANGEMENTS.map(([name, o]) => describeArrangement(name, arrange(o)));
    await expect(out.join('\n')).toMatchFileSnapshot('./__snapshots__/golden-arrange.txt');
  });
});

describe('trio arrangement (D34)', () => {
  // Amazing Grace for the Tenor (the e2e case): a real trio from the engine.
  const view = songView(amazingGrace, { lowest: 48, highest: 69 });
  const trio = trioFor(view).chosen!;
  const span = unitFor(view, view.song.sections[0].id, 'p1', 'regel')!.span;
  const base: ArrangeOptions = { ...DUET_ARRANGEMENTS[0][1], span, chords: view.chords };
  const pitches = (notes: Note[]) => notesInSpan(notes, span).map((n) => n.pitch);
  const of = (a: Arrangement, kind: string) => a.events.filter((e) => e.kind === kind);

  it('uses a trio with all three voices in the span', () => {
    expect(trio).toBeTruthy();
    for (const p of ['melodie', 'hoog', 'laag'] as const)
      expect(pitches(trio.parts[p].notes).length).toBeGreaterThan(2);
  });

  it('third voice at full gain for support 0, 0.3 and 1; the cue is your first note', () => {
    for (const support of [0, 0.3, 1]) {
      const a = arrange({
        ...base,
        melody: trio.parts.melodie.notes,
        target: trio.parts.laag.notes,
        third: trio.parts.hoog.notes,
        support,
      });
      const third = of(a, 'third');
      expect(third.map((e) => e.midi)).toEqual(pitches(trio.parts.hoog.notes));
      expect(third.every((e) => e.gain === 1)).toBe(true);
      const sup = of(a, 'support');
      expect(sup.map((e) => e.midi)).toEqual(support > 0 ? pitches(trio.parts.laag.notes) : []);
      expect(sup.every((e) => e.gain === support)).toBe(true);
      expect(of(a, 'melody').map((e) => e.midi)).toEqual(pitches(trio.parts.melodie.notes));
      const cue = of(a, 'cue');
      expect(cue).toHaveLength(1);
      expect(cue[0].midi).toBe(pitches(trio.parts.laag.notes)[0]);
    }
  });

  it('singing the melody: the anchor plays as melody, the third voice on its own bus', () => {
    const anchor = anchorPart(trio, 'melodie');
    const third = thirdPart(trio, 'melodie');
    expect(anchor).toBe(trio.seed);
    expect(new Set(['melodie', anchor, third]).size).toBe(3);
    const a = arrange({
      ...base,
      melody: trio.parts[anchor].notes,
      target: trio.parts.melodie.notes,
      third: trio.parts[third].notes,
      support: 0.6,
    });
    expect(of(a, 'support').map((e) => e.midi)).toEqual(pitches(trio.parts.melodie.notes));
    expect(of(a, 'melody').map((e) => e.midi)).toEqual(pitches(trio.parts[anchor].notes));
    expect(of(a, 'third').map((e) => e.midi)).toEqual(pitches(trio.parts[third].notes));
    expect(of(a, 'cue')[0].midi).toBe(pitches(trio.parts.melodie.notes)[0]);
  });

  it('without `third` the events are the duet events; with it only third events are added', () => {
    for (const [, o] of DUET_ARRANGEMENTS) {
      const duet = arrange(o);
      expect(arrange({ ...o, third: undefined })).toEqual(duet);
      expect(arrange({ ...o, third: [] })).toEqual(duet);
      const withThird = arrange({
        ...o,
        third: o.melody.map((n) => ({ ...n, pitch: n.pitch - 7 })),
      });
      expect(of(withThird, 'third').length).toBeGreaterThan(0);
      expect({ ...withThird, events: withThird.events.filter((e) => e.kind !== 'third') }).toEqual(
        duet,
      );
    }
  });
});
