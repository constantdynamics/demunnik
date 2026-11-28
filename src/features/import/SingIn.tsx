/**
 * Inzingen: sing a melody (or your own second voice) on a click or with
 * tapped beats; the app turns it into notes. With chords present, the
 * accompaniment plays along so the melody lands on the same grid.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { Button, MicMeter, Segmented } from '../../components/ui';
import { NoteLane, type LaneModel } from '../../components/NoteLane';
import { audio } from '../../audio/engine';
import { mic } from '../../audio/mic';
import { Sequencer } from '../../audio/sequencer';
import { accompanimentEvents, type SoundEvent } from '../../domain/arrange';
import { barBeats, hzToMidi, parseKey } from '../../domain/theory';
import { timeNotes } from '../../domain/timeline';
import { transcribe } from '../../domain/transcribe';
import type { ChordEvent, Note } from '../../domain/types';
import { useApp } from '../../store/app';

export interface SingInResult {
  notes: Note[];
  key: string;
}

export function SingIn({
  bpm,
  meter,
  chords,
  playAlong,
  lengthBars,
  onDone,
  label,
}: {
  bpm: number;
  meter: [number, number];
  chords: ChordEvent[];
  playAlong?: Note[]; // e.g. the melody when singing your own second voice
  lengthBars?: number;
  onDone: (r: SingInResult) => void;
  label: string;
}) {
  const { settings } = useApp();
  const [mode, setMode] = useState<'klik' | 'tikken'>('klik');
  const [grid, setGrid] = useState<'0.5' | '0.25'>('0.5');
  const [phase, setPhase] = useState<'idle' | 'opname' | 'klaar'>('idle');
  const [err, setErr] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const seq = useMemo(() => new Sequencer(), []);
  const taps = useRef<number[]>([]);
  const t0 = useRef(0);
  const recId = useRef<string | null>(null);
  const model = useRef<LaneModel | null>(null);
  const voice = useRef<{ t: number; midi: number | null }[]>([]);
  const result = useRef<SingInResult | null>(null);
  const spb = 60 / bpm;
  const bar = barBeats(meter);

  useEffect(
    () =>
      mic.onFrames((frames, l) => {
        setLevel(l);
        if (phase !== 'opname') return;
        for (const f of frames)
          voice.current.push({
            t: f.t - t0.current * 1000,
            midi: f.hz ? hzToMidi(f.hz, settings.a4) : null,
          });
      }),
    [phase, settings.a4],
  );
  useEffect(
    () => () => {
      seq.stop();
      if (recId.current) mic.cancel(recId.current);
    },
    [seq],
  );
  // Free the microphone when leaving this screen.
  useEffect(() => () => mic.scheduleClose(4000), []);

  useEffect(() => {
    let raf = 0;
    const key = parseKey('C');
    const tick = () => {
      raf = requestAnimationFrame(tick);
      model.current = {
        playheadMs: phase === 'opname' ? (audio.now() - t0.current) * 1000 : 0,
        melody: playAlong ? timeNotes(playAlong, 0, bpm, 1) : [],
        target: result.current ? timeNotes(result.current.notes, 0, bpm, 1) : null,
        voice: voice.current,
        toleranceCents: 25,
        key,
        noteNames: settings.noteNames,
        showLyrics: false,
        staticView:
          phase === 'klaar' && result.current?.notes.length
            ? {
                fromMs: -500,
                toMs:
                  Math.max(...result.current.notes.map((n) => (n.start + n.dur) * spb * 1000)) +
                  500,
              }
            : undefined,
      };
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [phase, playAlong, bpm, spb, settings.noteNames]);

  const start = async () => {
    setErr(null);
    const ok = await audio.unlock();
    const m = await mic.open();
    if (!ok || !m.ok)
      return setErr('Microfoon of geluid werkt niet. Geef toestemming en probeer opnieuw.');
    voice.current = [];
    taps.current = [];
    result.current = null;
    const now = audio.now();
    const countIn = bar * spb;
    t0.current = now + 0.3 + countIn; // beat 0
    const events: SoundEvent[] = [];
    for (let i = 0; i < Math.round(bar); i++)
      events.push({ t: 0.3 + i * spb, dur: 0.05, kind: 'click', accent: i === 0 });
    const lenBeats = (lengthBars ?? 32) * bar;
    if (mode === 'klik') {
      for (let b = 0; b < lenBeats; b++)
        events.push({
          t: 0.3 + countIn + b * spb,
          dur: 0.05,
          kind: 'click',
          accent: b % bar === 0,
          gain: 0.5,
        });
      if (chords.length)
        events.push(
          ...accompanimentEvents(
            chords,
            { start: 0, end: lenBeats },
            meter,
            spb,
            'piano',
            0.3 + countIn,
          ),
        );
      if (playAlong)
        for (const n of playAlong)
          events.push({
            t: 0.3 + countIn + n.start * spb,
            dur: n.dur * spb,
            kind: 'melody',
            midi: n.pitch,
            gain: 0.8,
          });
    }
    events.sort((a, b) => a.t - b.t);
    seq.play(events, now, { a4: settings.a4 });
    const rec = mic.record(now + 0.3, now + 0.3 + countIn + lenBeats * spb + 0.5, t0.current);
    recId.current = rec.id;
    setPhase('opname');
    void rec.done.then((r) => {
      if (r) finish(r.frames);
    });
  };

  const finish = (frames: { t: number; hz: number | null; clarity: number }[]) => {
    const lat = useApp.getState().profile.latencyMs[useApp.getState().settings.outputType] ?? 60;
    const rel = frames.map((f) => ({
      t: f.t - t0.current * 1000 - lat,
      hz: f.hz,
      clarity: f.clarity,
    }));
    const res = transcribe(rel, {
      bpm,
      grid: Number(grid),
      a4: settings.a4,
      beatTimesMs:
        mode === 'tikken' && taps.current.length >= 4
          ? taps.current.map((t) => t - t0.current * 1000)
          : undefined,
    });
    result.current = { notes: res.notes, key: res.key };
    setPhase('klaar');
  };

  const stop = () => {
    seq.stop();
    // The recording's own frames (not the shared history, which only keeps the last minute).
    const frames = recId.current ? mic.stopEarly(recId.current) : [];
    recId.current = null;
    finish(frames);
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="font-semibold">{label}</p>
      <Segmented
        label="Maat houden"
        value={mode}
        options={[
          { value: 'klik', label: chords.length ? 'Op de klik met akkoorden' : 'Op een klik' },
          { value: 'tikken', label: 'Vrij, tik op de tel' },
        ]}
        onChange={setMode}
      />
      <Segmented
        label="Kleinste noot"
        value={grid}
        options={[
          { value: '0.5', label: 'Achtsten' },
          { value: '0.25', label: 'Zestienden' },
        ]}
        onChange={setGrid}
      />
      <div className="h-48 overflow-hidden rounded-ui border border-line">
        <NoteLane model={model} label="Wat je inzingt" />
      </div>
      <MicMeter level={level} />
      {phase === 'opname' ? (
        <div className="flex flex-wrap gap-2">
          {mode === 'tikken' && (
            <Button
              size="lg"
              variant="secondary"
              onPointerDown={() => taps.current.push(audio.now() * 1000)}
            >
              Tik op de tel
            </Button>
          )}
          <Button size="lg" variant="primary" onClick={stop}>
            <Square aria-hidden /> Klaar
          </Button>
        </div>
      ) : (
        <Button size="lg" variant="primary" onClick={() => void start()}>
          <Mic aria-hidden /> {phase === 'klaar' ? 'Opnieuw inzingen' : 'Start inzingen'}
        </Button>
      )}
      <p className="text-sm text-ink-2">
        Na één maat aftellen zing je op "la" of met tekst. Druk op Klaar als je klaar bent.
      </p>
      {err && (
        <p role="alert" className="font-semibold text-miss">
          {err}
        </p>
      )}
      {phase === 'klaar' && result.current && (
        <div className="flex flex-col gap-2">
          <p>
            {result.current.notes.length} noten herkend
            {result.current.notes.length ? `, toonsoort ${result.current.key}` : ''}.
          </p>
          {result.current.notes.length > 0 && (
            <Button variant="primary" onClick={() => onDone(result.current!)}>
              Gebruik deze noten
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
