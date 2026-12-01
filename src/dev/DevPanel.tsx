/**
 * Dev panel (only in dev or with ?dev=1): a WAV file or synthetic signal as
 * microphone, pitch debug, manual latency, test takes, clock shift, reset.
 * Also exposes `window.__demunnik` for end-to-end tests: the synthetic singer
 * (scenario `derde` sings another trio voice), which kinds of sound were last
 * played and whether a bus is muted (the trio's third voice).
 */
import { useEffect, useState } from 'react';
import { mic } from '../audio/mic';
import { devEnabled } from './flag';
import { measureLatency } from '../audio/calibrate';
import { audio, type BusName } from '../audio/engine';
import { lastPlayedKinds, playedKindsLog, resetPlayedKinds } from '../audio/sequencer';
import { synthNotes } from '../pitch/signals';
import { decodeWav, encodeWav, resample } from '../pitch/wav';
import { hzToMidi, noteName } from '../domain/theory';
import { clockOffsetDays, setClockOffsetDays, clock, dayKey, uid } from '../lib/clock';
import { useApp } from '../store/app';
import { takeRepo, wipeAll } from '../store/repos';
import { scoreTake } from '../domain/scoring';
import type { PracticeSession } from '../features/practice/session';
import type { Take } from '../domain/types';

export type Scenario = 'doel' | 'laag40' | 'melodie' | 'octaaf' | 'stilte' | 'laat' | 'derde';

const SCENARIOS: Scenario[] = ['doel', 'laag40', 'melodie', 'octaaf', 'stilte', 'laat', 'derde'];

interface DevApi {
  session: PracticeSession | null;
  setScenario(s: Scenario | null): void;
  scenario: Scenario | null;
  lastFrames(): number;
  micState(): Record<string, unknown>;
  testTakes(): Promise<number>;
  pipelineLatency(): Promise<number>;
  calibrationCheck(latencyMs: number): Promise<number>;
  /** Kinds of sound (melody, support, third, …) of the last sequencer `play()`, sorted. */
  lastKinds(): string[];
  /** The kinds of each `play()` since resetKinds(), oldest first (the example, then the take). */
  playedKinds(): string[][];
  /** Forget the last `play()`, so a check of lastKinds() sees only what plays next. */
  resetKinds(): void;
  /** Whether a bus is muted (`third`: the trio's third voice switched off). */
  busMuted(name: BusName | 'master'): boolean;
  /** The volume a bus is set to (D36: the volume panel changes it while it plays). */
  busVolume(name: BusName | 'master'): number;
}

declare global {
  interface Window {
    __demunnik?: DevApi;
  }
}

let currentScenario: Scenario | null = null;

/** Build the synthetic "singer" for the current practice unit. */
function scenarioSignal(session: PracticeSession, s: Scenario, sampleRate: number): Float32Array {
  // Free mode has no target: the synthetic singer then sings the sixth-below engine line.
  const own = session.timedTarget();
  const target = own.length ? own : session.timedLine('engine:sext-onder');
  const melody = session.timedMelody();
  const len = session.unitLengthMs + 600;
  if (s === 'stilte') return new Float32Array(Math.round((len / 1000) * sampleRate));
  const base = {
    sampleRate,
    wave: 'vowel' as const,
    vibratoHz: 5.5,
    vibratoCents: 30,
    amplitude: 0.25,
    noise: 0.003,
    durationMs: len,
    a4: session.config.settings.a4,
  };
  if (s === 'melodie') return synthNotes(melody, base);
  // Trio: sing another voice the app sings (for a stem singer the third voice, for the
  // melody singer the higher stem). Outside a trio there is none: silence.
  if (s === 'derde') return synthNotes(session.timedOthers()[0]?.notes ?? [], base);
  return synthNotes(target, {
    ...base,
    centsOffset: s === 'laag40' ? -40 : 0,
    octave: s === 'octaaf' ? -1 : 0,
    timeOffsetMs: s === 'laat' ? 320 : 0,
  });
}

export function registerSession(session: PracticeSession | null): void {
  if (!devEnabled()) return;
  const api = ensureApi();
  api.session = session;
  if (session && currentScenario) applyScenario(currentScenario);
}

function applyScenario(s: Scenario | null) {
  currentScenario = s;
  const api = ensureApi();
  api.scenario = s;
  const session = api.session;
  const sr = audio.ctx?.sampleRate ?? 48000;
  if (!s || !session) {
    if (!s) mic.setTestSignal(null);
    return;
  }
  if (mic.isOpen && !mic.usingTestSource) mic.close();
  mic.setTestSignal(scenarioSignal(session, s, sr), sr, 0);
}

function ensureApi(): DevApi {
  if (!window.__demunnik) {
    window.__demunnik = {
      session: null,
      scenario: null,
      setScenario: (s) => applyScenario(s),
      lastFrames: () => mic.framesBetween(0, Infinity).length,
      testTakes: () => createTestTakes(),
      pipelineLatency: () => measurePipelineLatency(),
      calibrationCheck: (ms: number) => calibrationCheck(ms),
      lastKinds: () => lastPlayedKinds(),
      playedKinds: () => playedKindsLog(),
      resetKinds: () => resetPlayedKinds(),
      busMuted: (name) => audio.isMuted(name),
      busVolume: (name) => audio.volume(name),
      micState: () => {
        const all = mic.framesBetween(0, Infinity);
        return {
          open: mic.isOpen,
          test: mic.usingTestSource,
          frames: all.length,
          voiced: all.filter((f) => f.hz).length,
          lastT: all[all.length - 1]?.t,
          sample: all.filter((f) => f.hz).slice(0, 3),
          rmsMax: Math.max(0, ...all.map((f) => f.rms)),
          level: mic.level,
          ctx: audio.ctx?.state,
          now: audio.now(),
          sr: audio.ctx?.sampleRate,
        };
      },
    };
  }
  return window.__demunnik;
}

if (typeof window !== 'undefined' && devEnabled()) ensureApi();

/** Four synthetic takes over the past week for the open practice unit (track record). */
async function createTestTakes(): Promise<number> {
  const session = window.__demunnik?.session;
  if (!session) return 0;
  const { settings } = useApp.getState();
  const sr = 22050;
  for (let d = 6; d >= 0; d -= 2) {
    const cents = d * 6 - 10;
    const target = session.timedTarget();
    const sig = synthNotes(target, {
      sampleRate: sr,
      centsOffset: cents,
      vibratoHz: 5.5,
      vibratoCents: 25,
      durationMs: session.unitLengthMs + 400,
    });
    const at = new Date(clock.now().getTime() - d * 86400000);
    const track = target.flatMap((n) => {
      const out = [];
      for (let t = n.startMs + 10; t < n.endMs - 10; t += 10)
        out.push({ t, hz: 440 * 2 ** ((n.pitch + cents / 100 - 69) / 12), clarity: 0.95 });
      return out;
    });
    const trio = session.config.trio;
    const input = {
      target,
      melody: session.timedMelody(),
      tolerance: settings.tolerance,
      a4: settings.a4,
      keyTonic: session.config.view.key.tonic,
      keyMode: session.config.view.key.mode,
      // A trio take is judged against the other voices too, as in the session (D34).
      ...(trio ? { others: session.timedOthers() } : {}),
    };
    const r = scoreTake(track, input);
    const take: Take = {
      id: uid('take'),
      songId: session.config.view.song.id,
      sectionId: session.config.unit.sectionId,
      phraseIndex: session.config.unit.phraseIndex,
      harmonyId: session.config.line?.id,
      level: session.config.level,
      mode: 'oefen',
      support: 0,
      at: at.toISOString(),
      verdict: r.verdict,
      score: r.score,
      pitchTrack: track,
      audioRef: uid('audio'),
      bestOfDay: false,
      pinned: false,
      unitKey: session.config.unit.key,
      day: dayKey(at),
      scoring: input,
      tempo: 1,
      transpose: 0,
      durationMs: session.unitLengthMs,
      audioMime: 'audio/wav',
      latencyMs: 0,
      audioStartMs: 0,
      ...(trio
        ? {
            trio: {
              voicing: trio.trio.voicing,
              part: trio.part,
              melodyShift: trio.trio.melodyShift,
              thirdOn: true,
            },
          }
        : {}),
    };
    await takeRepo.add(take, new Blob([encodeWav(sig, sr)], { type: 'audio/wav' }));
  }
  return 4;
}

/**
 * Time from a sung onset to the moment its pitch frame reaches the main
 * thread (worklet → worker → main), without the microphone's own input
 * latency. Plays a tone through the capture pipeline at a known time.
 */
async function measurePipelineLatency(): Promise<number> {
  await audio.unlock();
  const sr = audio.ensure().sampleRate;
  if (mic.isOpen && !mic.usingTestSource) mic.close();
  const samples = synthNotes([{ pitch: 57, startMs: 0, endMs: 600 }], {
    sampleRate: sr,
    wave: 'vowel',
    amplitude: 0.3,
    attackMs: 5,
  });
  mic.setTestSignal(samples, sr, 0);
  await mic.open();
  const results: number[] = [];
  for (let i = 0; i < 5; i++) {
    const start = audio.now() + 0.3;
    const got = new Promise<number>((resolve) => {
      const off = mic.onFrames((frames) => {
        if (frames.some((f) => f.hz && f.t >= start * 1000 - 20)) {
          off();
          resolve((audio.now() - start) * 1000);
        }
      });
    });
    const rec = mic.record(start - 0.05, start + 0.7, start);
    results.push(await got);
    await rec.done;
  }
  mic.setTestSignal(null);
  mic.close();
  results.sort((a, b) => a - b);
  return Math.round(results[Math.floor(results.length / 2)]);
}

/** Latency calibration with a synthetic singer who answers each click `latencyMs` late. */
async function calibrationCheck(latencyMs: number): Promise<number> {
  await audio.unlock();
  const sr = audio.ensure().sampleRate;
  if (mic.isOpen && !mic.usingTestSource) mic.close();
  mic.setTestSignal(new Float32Array(sr), sr, 0);
  await mic.open();
  const est = await measureLatency('meezingen', 8, 92, (clicks, from) => {
    const notes = clicks.map((c) => ({
      pitch: 57,
      startMs: (c - from) * 1000 + latencyMs,
      endMs: (c - from) * 1000 + latencyMs + 180,
    }));
    mic.setTestSignal(
      synthNotes(notes, {
        sampleRate: sr,
        wave: 'vowel',
        amplitude: 0.35,
        attackMs: 4,
        releaseMs: 30,
      }),
      sr,
      0,
    );
  });
  mic.setTestSignal(null);
  mic.close();
  return est.ok ? est.latencyMs : -1;
}

export function DevPanel() {
  const [open, setOpen] = useState(false);
  const [live, setLive] = useState<{ hz: number | null; clarity: number; rms: number } | null>(
    null,
  );
  const [days, setDays] = useState(clockOffsetDays());
  const [msg, setMsg] = useState('');
  const { profile, settings, updateProfile, load } = useApp();
  useEffect(() => mic.onFrames((f) => f.length && setLive(f[f.length - 1])), []);

  const loadWav = async (file: File) => {
    const wav = decodeWav(await file.arrayBuffer());
    if (mic.isOpen && !mic.usingTestSource) mic.close();
    const sr = audio.ensure().sampleRate;
    mic.setTestSignal(resample(wav.samples, wav.sampleRate, sr), sr, 0);
    setMsg(
      `WAV als microfoon: ${(wav.samples.length / wav.sampleRate).toFixed(1)} s, start bij elke opname.`,
    );
  };

  const testTakes = async () => {
    const n = await createTestTakes();
    setMsg(n ? 'Vier testopnames over zeven dagen gemaakt.' : 'Open eerst een oefenscherm.');
  };

  if (!open) {
    if (/[?&]schoon=1/.test(location.search)) return null;
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed left-1 top-1/3 z-[60] rounded bg-black/60 px-1.5 py-1 text-[11px] text-white"
        aria-label="Dev-paneel openen"
      >
        dev
      </button>
    );
  }
  return (
    <div className="fixed right-2 top-2 z-[60] max-h-[90vh] w-80 overflow-y-auto rounded-ui border border-line bg-surface p-3 text-sm shadow-xl">
      <div className="mb-2 flex justify-between">
        <strong>Dev-paneel</strong>
        <button type="button" onClick={() => setOpen(false)} aria-label="Sluiten">
          ✕
        </button>
      </div>
      <p>
        Toonhoogte:{' '}
        {live?.hz
          ? `${live.hz.toFixed(1)} Hz · ${noteName(Math.round(hzToMidi(live.hz)), false, true)} ${Math.round((hzToMidi(live.hz) - Math.round(hzToMidi(live.hz))) * 100)}c`
          : '—'}{' '}
        · helderheid {live?.clarity.toFixed(2) ?? '—'} · rms {live?.rms.toFixed(3) ?? '—'}
      </p>
      <p>
        Microfoon: {mic.usingTestSource ? 'testbron' : mic.isOpen ? 'echt' : 'uit'} · EC{' '}
        {String(mic.report.echoCancellation)} · NS {String(mic.report.noiseSuppression)} · AGC{' '}
        {String(mic.report.autoGainControl)} · {audio.ctx?.sampleRate ?? '?'} Hz · uitvoerlatentie{' '}
        {Math.round(audio.outputLatency() * 1000)} ms
      </p>
      <label className="mt-2 block">
        WAV als microfoon
        <input
          type="file"
          accept=".wav,audio/wav"
          onChange={(e) => e.target.files?.[0] && void loadWav(e.target.files[0])}
        />
      </label>
      <div className="mt-2 flex flex-wrap gap-1">
        {SCENARIOS.map((s) => (
          <button
            key={s}
            type="button"
            className="rounded border border-line px-2 py-1"
            onClick={() => applyScenario(s)}
          >
            {s}
          </button>
        ))}
        <button
          type="button"
          className="rounded border border-line px-2 py-1"
          onClick={() => applyScenario(null)}
        >
          echte mic
        </button>
      </div>
      <label className="mt-2 block">
        Latentie ({settings.outputType}): {profile.latencyMs[settings.outputType]} ms
        <input
          type="range"
          min={0}
          max={400}
          value={profile.latencyMs[settings.outputType]}
          onChange={(e) =>
            updateProfile({
              latencyMs: { ...profile.latencyMs, [settings.outputType]: Number(e.target.value) },
            })
          }
          className="w-full"
        />
      </label>
      <label className="mt-2 block">
        Klok verschuiven: {days} dagen
        <input
          type="range"
          min={-30}
          max={30}
          value={days}
          onChange={(e) => {
            setDays(Number(e.target.value));
            setClockOffsetDays(Number(e.target.value));
          }}
          className="w-full"
        />
      </label>
      <div className="mt-2 flex flex-wrap gap-1">
        <button
          type="button"
          className="rounded border border-line px-2 py-1"
          onClick={() => void testTakes()}
        >
          Testopnames
        </button>
        <button
          type="button"
          className="rounded border border-miss px-2 py-1 text-miss"
          onClick={() =>
            void wipeAll()
              .then(load)
              .then(() => setMsg('Alles gewist.'))
          }
        >
          Alles resetten
        </button>
      </div>
      {msg && <p className="mt-2">{msg}</p>}
    </div>
  );
}
