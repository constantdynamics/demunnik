// @vitest-environment happy-dom
/**
 * Trio learning loop (D35, design step 9): the practice session with a trio
 * part. Audio, microphone, sequencer and storage are stand-ins; the recording
 * is a synthetic pitch track on a chosen voice, so the real scoring, tips and
 * progress rules run. Checked: the arrangement per bus, the whole-trio demo for
 * a new voice, the live switch with its mastery rule, Take.trio and the other
 * voices in the stored scoring input, and an unchanged duet.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SoundEvent } from '../../domain/arrange';
import type { Progress, Settings, Take, TimedNote } from '../../domain/types';

const h = vi.hoisted(() => ({
  muted: new Map<string, boolean>(),
  muteCalls: [] as [string, boolean][],
  /** Bus volumes in the order they were set. */
  volumeCalls: [] as [string, number][],
  plays: [] as SoundEvent[][],
  takes: [] as Take[],
  progress: new Map<string, Progress>(),
  /** Context time; 0 keeps a run in its count-in, a large value ends every wait. */
  now: (() => 0) as () => number,
  record: null as null | (() => void),
  sing: null as null | ((originMs: number) => { t: number; hz: number | null; clarity: number }[]),
}));

vi.mock('../../audio/engine', () => ({
  audio: {
    unlock: async () => true,
    ensure: () => ({ currentTime: 1, sampleRate: 48000 }),
    now: () => h.now(),
    outputLatency: () => 0,
    running: true,
    onState: () => () => {},
    setVolume: (name: string, v: number) => void h.volumeCalls.push([name, v]),
    setMuted: (name: string, on: boolean) => {
      h.muteCalls.push([name, on]);
      h.muted.set(name, on);
    },
    isMuted: (name: string) => h.muted.get(name) ?? false,
    // D36: every bus back at its plain volume, nothing muted (as in the engine).
    neutral: () => {
      for (const k of [...h.muted.keys()]) h.muted.set(k, false);
      for (const [name, v] of Object.entries({
        melody: 0.8,
        support: 0.8,
        third: 0.7,
        accomp: 0.5,
        click: 0.5,
        cue: 0.6,
        playback: 1,
        master: 0.85,
      }))
        h.volumeCalls.push([name, v]);
    },
  },
}));
vi.mock('../../audio/mic', () => ({
  mic: {
    open: async () => ({ ok: true }),
    onFrames: () => () => {},
    cancel: () => {},
    record: (_from: number, _to: number, originSec: number) => {
      let resolve!: (r: unknown) => void;
      const done = new Promise((r) => (resolve = r));
      // The test decides when the take ends (after switching, if it wants to).
      // The session's origin (unit start + latency) is this third argument.
      h.record = () =>
        resolve({
          id: 'rec',
          wav: new Blob([]),
          frames: h.sing!(originSec * 1000).map((f) => ({ ...f, rms: 0.1 })),
        });
      return { id: 'rec', done };
    },
  },
}));
vi.mock('../../audio/sequencer', () => ({
  Sequencer: class {
    play(events: SoundEvent[]) {
      h.plays.push(events);
    }
    stop() {}
  },
}));
vi.mock('../../store/repos', () => ({
  progressRepo: {
    get: async (key: string) => h.progress.get(key),
    put: async (p: Progress) => void h.progress.set(p.key, p),
  },
  takeRepo: { add: async (t: Take) => void h.takes.push(t) },
}));
vi.mock('../../lib/speak', () => ({ speakTip: () => {}, stopSpeaking: () => {} }));

import { amazingGrace } from '../../content/songs/amazing-grace';
import { newProgress, progressKey } from '../../domain/progress';
import { songView, suggestedLine, unitFor } from '../../domain/songview';
import { notesInSpan } from '../../domain/timeline';
import { anchorPart, PART_NAME, thirdPart, trioFor, type Trio } from '../../domain/trio';
import { PracticeSession } from './session';
import { DEFAULT_PROFILE, DEFAULT_SETTINGS } from '../../store/app';

const TENOR = { lowest: 48, highest: 69 };
const settings: Settings = {
  ...DEFAULT_SETTINGS,
  demoCount: 0, // "Geen" listening examples, as in the e2e onboarding
  autoContinue: false,
  volumes: { ...DEFAULT_SETTINGS.volumes },
};
const view = songView(amazingGrace, TENOR);
const trio = trioFor(view).chosen as Trio;
const section = view.song.sections[0];
const unit = unitFor(view, section.id, 'p0', settings.phraseLength)!;

/** Frames every 10 ms on the given voice (unit ms), at the run's origin. */
function singOn(notes: TimedNote[]) {
  return (originMs: number) => {
    const out: { t: number; hz: number | null; clarity: number }[] = [];
    const end = Math.max(...notes.map((n) => n.endMs));
    for (let t = -300; t < end + 300; t += 10) {
      const n = notes.find((x) => x.startMs + 30 <= t && x.endMs - 30 > t);
      out.push({
        t: originMs + t,
        hz: n ? 440 * 2 ** ((n.pitch - 69) / 12) : null,
        clarity: n ? 0.95 : 0.2,
      });
    }
    return out;
  };
}

function session(part: Trio['order'][number] | null, with_: Settings = settings) {
  const line = part ? trio.parts[part] : suggestedLine(view)!;
  return new PracticeSession({
    view,
    line,
    unit,
    mode: 'oefen',
    settings: with_,
    profile: { ...DEFAULT_PROFILE, ...TENOR },
    tempo: 1,
    level: line.level ?? 4,
    songIdForProgress: view.song.id,
    ...(part ? { trio: { trio, part } } : {}),
  });
}

function seed(part: Trio['order'][number], p: Partial<Progress>) {
  const id = trio.parts[part].id;
  const base = newProgress(view.song.id, section.id, unit.key, id, settings.supportSteps);
  h.progress.set(progressKey(view.song.id, section.id, unit.key, id), { ...base, ...p });
}

/** Start (or repeat) and wait until the take is being recorded. */
async function startTake(s: PracticeSession, again = false) {
  h.record = null;
  void (again ? s.again(false) : s.begin());
  await vi.waitFor(() => expect(h.record).not.toBeNull());
}

async function finishTake(s: PracticeSession) {
  const before = h.takes.length;
  h.record!();
  await vi.waitFor(() => expect(h.takes.length).toBe(before + 1));
  return { take: h.takes[h.takes.length - 1], state: s.getState() };
}

/** The pitches of a trio part in this unit, as the arrangement cuts them. */
const inUnit = (part: Trio['order'][number]) =>
  notesInSpan(trio.parts[part].notes, unit.span).map((n) => n.pitch);
const pitchesOf = (evs: SoundEvent[], kind: string) =>
  evs.filter((e) => e.kind === kind).map((e) => e.midi);
const stem = trio.order.find((p) => p !== 'melodie' && p !== trio.seed) as 'hoog' | 'laag';
const sessions: PracticeSession[] = [];
const track = (s: PracticeSession) => (sessions.push(s), s);

beforeEach(() => {
  h.now = () => 0;
  h.muted.clear();
  h.muteCalls.length = 0;
  h.volumeCalls.length = 0;
  h.plays.length = 0;
  h.takes.length = 0;
  h.progress.clear();
});
afterEach(() => {
  sessions.splice(0).forEach((s) => s.dispose());
});

describe('trio session', () => {
  it('the e2e trio exists and sings the melody', () => {
    expect(trio).toBeTruthy();
    expect(trio.melodyFits).toBe(true);
  });

  it('a new trio voice starts with the whole trio as an example, also with no demos set', async () => {
    const s = track(session(stem));
    await vi.waitFor(() => expect(s.getState().progress).not.toBeNull());
    expect(s.getState().demoLeft).toBe(1);
    const duet = track(session(null));
    await vi.waitFor(() => expect(duet.getState().progress).not.toBeNull());
    expect(duet.getState().demoLeft).toBe(0);
    seed(stem, { attempts: 2 });
    const known = track(session(stem));
    await vi.waitFor(() => expect(known.getState().progress).not.toBeNull());
    expect(known.getState().demoLeft).toBe(0);
  });

  it('plays the anchor, your part and the third voice; the demo is never muted', async () => {
    const s = track(session(stem));
    await vi.waitFor(() => expect(s.getState().demoLeft).toBe(1));
    s.setThird(false);
    h.sing = singOn(s.timedTarget());
    // The demo's wait is over at once; the run stays in its count-in.
    h.now = () => (s.getState().phase === 'voorbeeld' ? 1e6 : 0);
    await startTake(s);
    expect(s.getState().phase).toBe('aftellen');
    const [demo, run] = h.plays;
    const third = thirdPart(trio, stem);
    expect(third).toBe(trio.seed);
    for (const evs of [demo, run]) {
      expect(pitchesOf(evs, 'melody')).toEqual(inUnit('melodie'));
      expect(pitchesOf(evs, 'support')).toEqual(inUnit(stem));
      expect(pitchesOf(evs, 'third')).toEqual(inUnit(third));
    }
    // The demo unmuted the third bus; the run applies the switch (off).
    const i = h.muteCalls.findIndex(([n, on]) => n === 'third' && on === false);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(h.muted.get('third')).toBe(true);
    await finishTake(s);
  });

  it('a Raak stores Take.trio and the other voice in the scoring input', async () => {
    seed(stem, { attempts: 3 });
    const s = track(session(stem));
    await vi.waitFor(() => expect(s.getState().progress).not.toBeNull());
    h.sing = singOn(s.timedTarget());
    await startTake(s);
    const { take, state } = await finishTake(s);
    expect(state.result?.verdict).toBe('raak');
    expect(take.harmonyId).toBe(`trio:${trio.voicing}:${stem}`);
    expect(take.level).toBe(4);
    expect(take.trio).toEqual({
      voicing: trio.voicing,
      part: stem,
      melodyShift: trio.melodyShift,
      thirdOn: true,
    });
    const others = take.scoring.others!;
    expect(others.map((o) => o.part)).toEqual([thirdPart(trio, stem)]);
    expect(others[0].name).toMatch(/^(boven|midden|onder)stem$/);
    expect(others[0].notes).toEqual(s.timedOthers()[0].notes);
    // The scoring melody is the shifted trio melody.
    expect(take.scoring.melody.map((n) => n.pitch)).toEqual(inUnit('melodie'));
    expect(trio.melodyShift).not.toBe(0); // Tenor: the melody sounds an octave lower
    expect(inUnit('melodie')).toEqual(
      notesInSpan(view.melody, unit.span).map((n) => n.pitch + trio.melodyShift),
    );
  });

  it('switched off for the take: a Raak without support does not count, with its own tip', async () => {
    seed(stem, { attempts: 6, support: 0, streak: 0 });
    const s = track(session(stem));
    await vi.waitFor(() => expect(s.getState().progress?.support).toBe(0));
    h.sing = singOn(s.timedTarget());
    s.setThird(false);
    expect(s.getState().thirdOn).toBe(false);
    await startTake(s);
    expect(s.getState().phase).toBe('aftellen');
    expect(h.muted.get('third')).toBe(true);
    let { take, state } = await finishTake(s);
    expect(state.result?.verdict).toBe('raak');
    expect(state.result?.change).toBe('gelijk');
    expect(state.progress?.streak).toBe(0);
    expect(state.result?.tip.id).toBe('derde-uit');
    expect(state.result?.tip.text).toMatch(/weer aan, dan telt het mee voor beheersen/);
    expect(take.trio?.thirdOn).toBe(false);

    // Switched on again during the count-in: the third voice sounds for the whole unit.
    await startTake(s, true);
    s.setThird(true);
    expect(h.muted.get('third')).toBe(false);
    ({ take, state } = await finishTake(s));
    expect(take.trio?.thirdOn).toBe(true);
    expect(state.progress?.streak).toBe(1);

    // Off for a moment while singing: the take no longer counts, even when switched on again.
    await startTake(s, true);
    h.now = () => 1e6; // the count-in timer reaches the unit start
    await vi.waitFor(() => expect(s.getState().phase).toBe('zingen'));
    s.setThird(false);
    expect(h.muted.get('third')).toBe(true);
    s.setThird(true);
    ({ take, state } = await finishTake(s));
    expect(take.trio?.thirdOn).toBe(false);
    expect(state.progress?.streak).toBe(1);
    // It is on again now: the tip says why this one did not count, not to switch it on.
    expect(state.thirdHeard).toBe(true);
    expect(state.result?.tip.id).toBe('derde-uit');
    expect(state.result?.tip.text).toBe(
      `Raak. De ${PART_NAME[trio.voicing][thirdPart(trio, stem)].toLowerCase()} stond even uit, dus deze telt niet mee voor beheersen. Laat hem aan, dan telt de volgende wel.`,
    );
  });

  it('the "Derde stem" slider below 5% counts as off: for the take, Take.trio and the state', async () => {
    seed(stem, { attempts: 6, support: 0, streak: 0 });
    const quiet = { ...settings, volumes: { ...settings.volumes, third: 0.04 } };
    const s = track(
      new PracticeSession({
        view,
        line: trio.parts[stem],
        unit,
        mode: 'oefen',
        settings: quiet,
        profile: { ...DEFAULT_PROFILE, ...TENOR },
        tempo: 1,
        level: 4,
        songIdForProgress: view.song.id,
        trio: { trio, part: stem },
      }),
    );
    await vi.waitFor(() => expect(s.getState().progress?.support).toBe(0));
    // The switch is on, but the voice is not heard (the switch and lane label follow thirdHeard).
    expect(s.getState().thirdOn).toBe(true);
    expect(s.getState().thirdHeard).toBe(false);
    h.sing = singOn(s.timedTarget());
    await startTake(s);
    let { take, state } = await finishTake(s);
    expect(state.result?.verdict).toBe('raak');
    expect(state.result?.change).toBe('gelijk');
    expect(state.progress?.streak).toBe(0);
    expect(take.trio?.thirdOn).toBe(false);
    expect(state.result?.tip.text).toMatch(/weer aan, dan telt het mee voor beheersen/);

    // Exactly 5% is heard: the take counts.
    s.updateConfig({ settings: { ...settings, volumes: { ...settings.volumes, third: 0.05 } } });
    expect(s.getState().thirdHeard).toBe(true);
    await startTake(s, true);
    ({ take, state } = await finishTake(s));
    expect(take.trio?.thirdOn).toBe(true);
    expect(state.progress?.streak).toBe(1);

    // Turned down to 0 while singing: this take no longer counts, even when turned up again.
    await startTake(s, true);
    h.now = () => 1e6;
    await vi.waitFor(() => expect(s.getState().phase).toBe('zingen'));
    s.updateConfig({ settings: { ...settings, volumes: { ...settings.volumes, third: 0 } } });
    expect(s.getState().thirdHeard).toBe(false);
    s.updateConfig({ settings });
    ({ take, state } = await finishTake(s));
    expect(take.trio?.thirdOn).toBe(false);
    expect(state.progress?.streak).toBe(1);
    expect(state.result?.tip.text).toMatch(/stond even uit/);
  });

  it('speaker mode: no switch and nothing sounds while you sing, so the slider never blocks mastery', async () => {
    seed(stem, { attempts: 6, support: 0, streak: 0 });
    const speaker: Settings = {
      ...settings,
      outputType: 'speaker',
      volumes: { ...settings.volumes, third: 0 },
    };
    const s = track(session(stem, speaker));
    await vi.waitFor(() => expect(s.getState().progress?.support).toBe(0));
    expect(s.getState().thirdHeard).toBe(true);
    h.sing = singOn(s.timedTarget());
    await startTake(s);
    // Only the count-in sounds: no third voice to switch or turn down.
    expect(h.plays[h.plays.length - 1].some((e) => e.kind === 'third')).toBe(false);
    const { take, state } = await finishTake(s);
    expect(state.result?.verdict).toBe('raak');
    expect(take.trio?.thirdOn).toBe(true);
    expect(state.progress?.streak).toBe(1);
    expect(state.result?.tip.id).not.toBe('derde-uit');
    // Back on headphones the slider at 0 counts as off again.
    s.updateConfig({ settings: { ...speaker, outputType: 'bedraad' } });
    expect(s.getState().thirdHeard).toBe(false);
  });

  it('the whole-trio example is heard with the slider at 0; the take gets the slider back', async () => {
    const quiet: Settings = { ...settings, volumes: { ...settings.volumes, third: 0 } };
    const s = track(session(stem, quiet));
    await vi.waitFor(() => expect(s.getState().demoLeft).toBe(1));
    h.sing = singOn(s.timedTarget());
    let demoVolume: number | undefined;
    h.now = () => {
      if (s.getState().phase !== 'voorbeeld') return 0;
      demoVolume ??= h.volumeCalls.filter(([n]) => n === 'third').pop()?.[1];
      return 1e6;
    };
    await startTake(s);
    expect(h.plays[0].some((e) => e.kind === 'third')).toBe(true);
    expect(demoVolume).toBe(DEFAULT_SETTINGS.volumes.third);
    expect(h.volumeCalls.filter(([n]) => n === 'third').pop()).toEqual(['third', 0]);
    await finishTake(s);
    // A slider that is merely low (not "off") is the user's choice: the example keeps it.
    h.volumeCalls.length = 0;
    h.progress.clear(); // a new voice again
    const low: Settings = { ...settings, volumes: { ...settings.volumes, third: 0.2 } };
    const t = track(session(stem, low));
    await vi.waitFor(() => expect(t.getState().demoLeft).toBe(1));
    h.sing = singOn(t.timedTarget());
    h.now = () => (t.getState().phase === 'voorbeeld' ? 1e6 : 0);
    await startTake(t);
    expect(h.volumeCalls.filter(([n]) => n === 'third').every(([, v]) => v === 0.2)).toBe(true);
    await finishTake(t);
  });

  it('the slider changes nothing for the duet', async () => {
    const s = track(session(null));
    await vi.waitFor(() => expect(s.getState().progress).not.toBeNull());
    s.updateConfig({ settings: { ...settings, volumes: { ...settings.volumes, third: 0 } } });
    expect(h.muteCalls).toEqual([]);
  });

  it('singing the other voice is caught and named', async () => {
    seed(stem, { attempts: 3 });
    const s = track(session(stem));
    await vi.waitFor(() => expect(s.getState().progress).not.toBeNull());
    h.sing = singOn(s.timedOthers()[0].notes);
    await startTake(s);
    const { state } = await finishTake(s);
    expect(state.result?.verdict).not.toBe('raak');
    expect(state.result?.tip.id).toBe('stemvangst');
    expect(state.result?.tip.text.toLowerCase()).toContain(s.timedOthers()[0].name);
  });

  it('singing the melody: the seed anchors you, both stems are the other voices', async () => {
    seed('melodie', { attempts: 3 });
    const s = track(session('melodie'));
    await vi.waitFor(() => expect(s.getState().progress).not.toBeNull());
    h.sing = singOn(s.timedTarget());
    await startTake(s);
    const run = h.plays[h.plays.length - 1];
    const anchor = anchorPart(trio, 'melodie');
    expect(anchor).toBe(trio.seed);
    expect(pitchesOf(run, 'melody')).toEqual(inUnit(anchor));
    expect(pitchesOf(run, 'support')).toEqual(inUnit('melodie'));
    expect(pitchesOf(run, 'third')).toEqual(inUnit(thirdPart(trio, 'melodie')));
    const { take, state } = await finishTake(s);
    expect(state.result?.verdict).toBe('raak');
    expect(take.scoring.others?.map((o) => o.part).sort()).toEqual(['hoog', 'laag']);
    expect(take.scoring.target.map((n) => n.pitch)).toEqual(
      take.scoring.melody.map((n) => n.pitch),
    );
  });

  it('dispose unmutes the third bus', async () => {
    const s = session(stem);
    await vi.waitFor(() => expect(s.getState().progress).not.toBeNull());
    s.setThird(false);
    expect(h.muted.get('third')).toBe(true);
    s.dispose();
    expect(h.muted.get('third')).toBe(false);
  });

  it('the duet is unchanged: no third voice, no others, no Take.trio, no mute', async () => {
    const s = track(session(null));
    await vi.waitFor(() => expect(s.getState().progress).not.toBeNull());
    h.sing = singOn(s.timedTarget());
    s.setThird(false); // no trio: ignored
    expect(s.getState().thirdOn).toBe(true);
    await startTake(s);
    expect(h.plays.flat().some((e) => e.kind === 'third')).toBe(false);
    const { take } = await finishTake(s);
    expect('trio' in take).toBe(false);
    expect('others' in take.scoring).toBe(false);
    expect(s.timedOthers()).toEqual([]);
    expect(h.muteCalls).toEqual([]);
  });
});

describe('volume panel (D36)', () => {
  const duetLine = suggestedLine(view)!;
  const seedDuet = (p: Partial<Progress>) => {
    const base = newProgress(
      view.song.id,
      section.id,
      unit.key,
      duetLine.id,
      settings.supportSteps,
    );
    h.progress.set(progressKey(view.song.id, section.id, unit.key, duetLine.id), {
      ...base,
      attempts: 5,
      ...p,
    });
  };
  const lastVolume = (bus: string) =>
    [...h.volumeCalls].reverse().find(([name]) => name === bus)?.[1];
  const ready = async (s: PracticeSession, support: number) =>
    vi.waitFor(() => expect(s.getState().progress?.support).toBe(support));
  const toSinging = async (s: PracticeSession) => {
    h.now = () => 1e6; // the count-in timer reaches the unit start
    await vi.waitFor(() => expect(s.getState().phase).toBe('zingen'));
  };

  it('your line is scheduled at full strength; the support bus is its volume times the level', async () => {
    seedDuet({ support: 0.6 });
    const s = track(session(null));
    await ready(s, 0.6);
    h.sing = singOn(s.timedTarget());
    await startTake(s);
    expect(s.getState().phase).toBe('aftellen');
    const support = h.plays.flat().filter((e) => e.kind === 'support');
    expect(support.length).toBeGreaterThan(0);
    expect(support.every((e) => e.gain === 1)).toBe(true);
    expect(lastVolume('support')).toBeCloseTo(0.8 * 0.6, 9);
    // A volume change while it plays is heard at once (the panel stores it in the settings).
    s.updateConfig({ settings: { ...settings, volumes: { ...settings.volumes, support: 1.2 } } });
    expect(lastVolume('support')).toBeCloseTo(1.2 * 0.6, 9);
    s.updateConfig({ settings });
    const { take } = await finishTake(s);
    // After the take the bus is back at its plain volume (listening and playback use it).
    expect(lastVolume('support')).toBeCloseTo(0.8, 9);
    expect(take.support).toBe(0.6);
  });

  it('at support 0 your line is silent but there, so switching it on is heard at once', async () => {
    seedDuet({ support: 0 });
    const s = track(session(null));
    await ready(s, 0);
    h.sing = singOn(s.timedTarget());
    await startTake(s);
    expect(h.plays.flat().some((e) => e.kind === 'support')).toBe(true);
    expect(lastVolume('support')).toBe(0);
    await toSinging(s);
    s.setOwnVoice(true);
    expect(s.getState().support).toBe(settings.supportSteps[0]);
    expect(lastVolume('support')).toBeCloseTo(0.8, 9);
    const { take, state } = await finishTake(s);
    // Switched on while singing: the loudest level counts, so this Raak does not count;
    // your level stands (no automatic step), and the tip says why.
    expect(state.result?.verdict).toBe('raak');
    expect(state.result?.change).toBe('gelijk');
    expect(state.progress?.streak).toBe(0);
    expect(state.progress?.support).toBe(settings.supportSteps[0]);
    expect(take.support).toBe(settings.supportSteps[0]);
    expect(state.result?.tip.id).toBe('stem-aan');
    expect(state.result?.tip.text).toBe(
      'Raak. Je eigen stem zong mee, dus deze telt niet mee voor beheersen. Zet hem uit als je het alleen wilt proberen.',
    );
  });

  it('switched off while singing: that attempt keeps 0 and does not count; the next one does', async () => {
    seedDuet({ support: 0.6 });
    const s = track(session(null));
    await ready(s, 0.6);
    h.sing = singOn(s.timedTarget());
    await startTake(s);
    await toSinging(s);
    s.setOwnVoice(false);
    expect(s.getState().support).toBe(0);
    expect(lastVolume('support')).toBe(0);
    let { take, state } = await finishTake(s);
    expect(state.result?.verdict).toBe('raak');
    expect(state.result?.change).toBe('gelijk');
    expect(state.progress?.support).toBe(0); // no automatic step to 0.3
    expect(state.progress?.streak).toBe(0);
    expect(take.support).toBe(0.6);
    expect(state.result?.tip.id).not.toBe('stem-aan');

    h.now = () => 0;
    await startTake(s, true);
    ({ take, state } = await finishTake(s));
    expect(take.support).toBe(0);
    expect(state.progress?.streak).toBe(1);
  });

  it('changed during the count-in: the level at the start of the unit counts', async () => {
    seedDuet({ support: 0.6 });
    const s = track(session(null));
    await ready(s, 0.6);
    h.sing = singOn(s.timedTarget());
    await startTake(s);
    expect(s.getState().phase).toBe('aftellen');
    s.setOwnVoice(false);
    const { take, state } = await finishTake(s);
    expect(take.support).toBe(0);
    expect(state.progress?.streak).toBe(1);
    // Switched on again later, the level from before comes back.
    s.setOwnVoice(true);
    expect(s.getState().support).toBe(0.6);
  });

  it('in the example, your switch only silences your line in that example', async () => {
    seedDuet({ support: 0.6 });
    const s = track(session(null, { ...settings, demoCount: 1 }));
    await ready(s, 0.6);
    void s.begin();
    await vi.waitFor(() => expect(s.getState().phase).toBe('voorbeeld'));
    expect(lastVolume('support')).toBeCloseTo(0.8, 9); // the example sings your line in full
    s.setOwnVoice(false);
    expect(s.getState().demoLineOff).toBe(true);
    expect(lastVolume('support')).toBe(0);
    expect(s.getState().support).toBe(0.6); // the attempts keep their level
    s.setOwnVoice(true);
    expect(lastVolume('support')).toBeCloseTo(0.8, 9);
    s.setOwnVoice(false);
    s.pause();
    expect(s.getState().demoLineOff).toBe(false);
    expect(lastVolume('support')).toBeCloseTo(0.8, 9);
  });

  it('dispose puts the support bus back at its volume', async () => {
    seedDuet({ support: 0 });
    const s = session(null);
    await ready(s, 0);
    h.sing = singOn(s.timedTarget());
    await startTake(s);
    expect(lastVolume('support')).toBe(0);
    s.dispose();
    expect(lastVolume('support')).toBeCloseTo(0.8, 9);
  });
});

describe('volume panel in a trio (D36)', () => {
  it('a live change of another voice keeps the raised third voice of the example; its own slider wins', async () => {
    const quiet: Settings = {
      ...settings,
      demoCount: 1,
      volumes: { ...settings.volumes, third: 0 },
    };
    const s = track(session(stem, quiet));
    await vi.waitFor(() => expect(s.getState().demoLeft).toBe(1));
    void s.begin();
    await vi.waitFor(() => expect(s.getState().phase).toBe('voorbeeld'));
    const third = () => [...h.volumeCalls].reverse().find(([n]) => n === 'third')?.[1];
    expect(third()).toBe(DEFAULT_SETTINGS.volumes.third);
    // The melody made softer during the example: the third voice stays audible.
    s.updateConfig({ settings: { ...quiet, volumes: { ...quiet.volumes, melody: 0.5 } } });
    expect(third()).toBe(DEFAULT_SETTINGS.volumes.third);
    // Its own slider moved during the example: that is what you hear.
    s.updateConfig({
      settings: { ...quiet, volumes: { ...quiet.volumes, melody: 0.5, third: 0.3 } },
    });
    expect(third()).toBe(0.3);
    s.pause();
  });
});

describe('a written line that takes the melody along (D37)', () => {
  it('the melody sounds, is drawn and is scored an octave lower with the Popstem for a tenor', async () => {
    const pop = view.lines.find((l) => l.id === 'auteur:pop')!;
    expect(pop.melodyShift).toBe(-12);
    expect(pop.placement).toBe('boven');
    const s = track(
      new PracticeSession({
        view,
        line: pop,
        unit,
        mode: 'oefen',
        settings,
        profile: { ...DEFAULT_PROFILE, ...TENOR },
        tempo: 1,
        level: pop.level ?? 4,
        songIdForProgress: view.song.id,
      }),
    );
    await vi.waitFor(() => expect(s.getState().progress).not.toBeNull());
    const written = notesInSpan(view.melody, unit.span).map((n) => n.pitch - 12);
    expect(s.timedMelody().map((n) => n.pitch)).toEqual(written);
    h.sing = singOn(s.timedTarget());
    await startTake(s);
    expect(pitchesOf(h.plays[h.plays.length - 1], 'melody')).toEqual(written);
    const { take } = await finishTake(s);
    expect(take.scoring.melody.map((n) => n.pitch)).toEqual(written);
    // Above the melody it sounds, as written: every target note is higher than the melody.
    for (const n of s.timedTarget()) {
      const m = s.timedMelody().find((x) => x.startMs <= n.startMs && x.endMs > n.startMs);
      if (m) expect(n.pitch).toBeGreaterThan(m.pitch);
    }
  });
});

describe('volume panel in speaker mode (D36)', () => {
  it('your voice switched on while singing is for the next attempt: this Raak still counts', async () => {
    const speaker: Settings = { ...settings, outputType: 'speaker' };
    const duetLine = suggestedLine(view)!;
    const base = newProgress(
      view.song.id,
      section.id,
      unit.key,
      duetLine.id,
      settings.supportSteps,
    );
    h.progress.set(progressKey(view.song.id, section.id, unit.key, duetLine.id), {
      ...base,
      attempts: 5,
      support: 0,
      streak: 1,
    });
    const s = track(session(null, speaker));
    await vi.waitFor(() => expect(s.getState().progress?.support).toBe(0));
    h.sing = singOn(s.timedTarget());
    await startTake(s);
    h.now = () => 1e6;
    await vi.waitFor(() => expect(s.getState().phase).toBe('zingen'));
    s.setOwnVoice(true);
    expect(s.getState().support).toBe(settings.supportSteps[0]);
    const { take, state } = await finishTake(s);
    expect(state.result?.verdict).toBe('raak');
    expect(state.result?.tip.id).not.toBe('stem-aan');
    expect(take.support).toBe(0); // nothing sounded while you sang
    expect(state.progress?.streak).toBe(1); // counted (the raise reset the streak first)
    expect(state.progress?.support).toBe(settings.supportSteps[0]); // your level stands
  });
});
