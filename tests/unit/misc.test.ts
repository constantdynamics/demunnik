import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { transcribe, segmentTrack } from '../../src/domain/transcribe';
import { createMpm } from '../../src/pitch/detect';
import { analyseSignal } from '../../src/pitch/tracker';
import { synthNotes } from '../../src/pitch/signals';
import { decodeWav, encodeWav, resample } from '../../src/pitch/wav';
import { detectOnsets, envelope, estimateLatency, leakRatio } from '../../src/domain/latency';
import { arrange, voiceChord } from '../../src/domain/arrange';
import { WARMUPS, warmupSong, warmupOfDay } from '../../src/domain/warmups';
import { MunnikDB, setDb, DB_VERSION } from '../../src/store/db';
import { migrateBackup, songRepo, takeRepo } from '../../src/store/repos';
import { BACKUP_FORMAT } from '../../src/store/schemas';
import { amazingGrace } from '../../src/content/songs/amazing-grace';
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
