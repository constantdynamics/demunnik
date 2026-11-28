/**
 * Trio playback (D35, design step 11): "Jij + de andere twee" plays the melody
 * (unless you sang it) and the other stems on the third bus, unmuted first; the
 * duet mixes stay as they were. Also `trioUnavailable`, which the song page uses
 * to offer Driestemmig without running the search.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { amazingGrace } from '../../src/content/songs/amazing-grace';
import { guantanamera } from '../../src/content/songs/guantanamera';
import { songView } from '../../src/domain/songview';
import { trioFor, trioUnavailable } from '../../src/domain/trio';
import type { OtherVoice, TimedNote } from '../../src/domain/types';
import { warmupSong } from '../../src/domain/warmups';

const played = vi.hoisted(() => [] as { bus: unknown; midi: number; vowel: string }[]);
vi.mock('../../src/audio/instruments', () => {
  const none = vi.fn(() => ({ stop: () => {} }));
  return {
    playVoice: vi.fn(
      (_ctx: unknown, bus: unknown, midi: number, _t: number, _d: number, o: { vowel: string }) => {
        played.push({ bus, midi, vowel: o.vowel });
        return { stop: () => {} };
      },
    ),
    playPiano: none,
    playPluck: none,
    playBass: none,
    playClick: none,
    playCue: none,
  };
});

import { audio } from '../../src/audio/engine';
import { TakePlayer } from '../../src/audio/playback';
import { lastPlayedKinds } from '../../src/audio/sequencer';

class FakeParam {
  value = 0;
  setTargetAtTime(v: number) {
    this.value = v;
  }
}
class FakeNode {
  gain = new FakeParam();
  pan = new FakeParam();
  threshold = new FakeParam();
  knee = new FakeParam();
  ratio = new FakeParam();
  attack = new FakeParam();
  release = new FakeParam();
  buffer: unknown = null;
  onended: (() => void) | null = null;
  connect<T>(n: T) {
    return n;
  }
  disconnect() {}
  start() {}
  stop() {}
}
class FakeContext {
  currentTime = 2;
  state = 'running';
  sampleRate = 48000;
  destination = new FakeNode();
  onstatechange: (() => void) | null = null;
  createGain() {
    return new FakeNode();
  }
  createDynamicsCompressor() {
    return new FakeNode();
  }
  createStereoPanner() {
    return new FakeNode();
  }
  createBufferSource() {
    return new FakeNode();
  }
}

const note = (pitch: number, startMs: number, endMs = startMs + 100): TimedNote => ({
  pitch,
  startMs,
  endMs,
});
// Three short notes per voice, all inside the sequencer's first look-ahead.
const MELODY = [note(67, 0), note(69, 100), note(71, 200)];
const OWN = [note(64, 0), note(65, 100), note(67, 200)];
const STEM: OtherVoice = {
  part: 'laag',
  name: 'onderstem',
  notes: [note(60, 0), note(62, 100), note(64, 200)],
};
const BUFFER = { duration: 1 } as AudioBuffer;

function reset() {
  audio.ctx = null;
  audio.buses = null;
  audio.setMuted('third', false);
  played.length = 0;
}

beforeEach(() => {
  reset();
  vi.stubGlobal('window', { AudioContext: FakeContext });
});
afterEach(() => {
  vi.useRealTimers();
  reset();
  vi.unstubAllGlobals();
});

function playOnce(...args: Parameters<TakePlayer['play']>) {
  const p = new TakePlayer();
  void p.play(...args);
  p.stop();
  const b = audio.buses!;
  const on = (bus: unknown) => played.filter((x) => x.bus === bus).map((x) => x.midi);
  return { melody: on(b.melody), support: on(b.support), third: on(b.third) };
}

describe("TakePlayer: the 'trio' mix (D35)", () => {
  it('plays the melody and the other stem on the third bus, unmuted first', () => {
    audio.setMuted('third', true); // left switched off by practice
    const heard = playOnce(BUFFER, 0, MELODY, OWN, 'trio', 440, 0, {
      part: 'hoog',
      others: [STEM],
    });
    expect(heard.melody).toEqual([67, 69, 71]);
    expect(heard.third).toEqual([60, 62, 64]);
    expect(heard.support).toEqual([]);
    expect(audio.isMuted('third')).toBe(false);
    expect(lastPlayedKinds()).toEqual(['melody', 'third']);
    expect(played.filter((x) => x.bus === audio.buses!.third).map((x) => x.vowel)).toEqual([
      'ee',
      'ee',
      'ee',
    ]);
  });

  it('leaves the melody out when you sang it, and plays both stems', () => {
    const high: OtherVoice = { part: 'hoog', name: 'bovenstem', notes: [note(72, 0)] };
    const heard = playOnce(BUFFER, 0, MELODY, MELODY, 'trio', 440, 0, {
      part: 'melodie',
      others: [high, STEM],
    });
    expect(heard.melody).toEqual([]);
    expect(heard.third).toEqual([72, 60, 62, 64]);
  });

  it('merges the voices in time order, so an early stem note is not held up', () => {
    // The sequencer walks its events in order: a late melody note must not block the stem.
    const heard = playOnce(BUFFER, 0, [note(67, 0), note(69, 5000)], OWN, 'trio', 440, 0, {
      part: 'hoog',
      others: [STEM],
    });
    expect(heard.melody).toEqual([67]);
    expect(heard.third).toEqual([60, 62, 64]);
  });

  it('keeps the duet mixes as they were, also for a trio take', () => {
    audio.setMuted('third', true);
    const trio = { part: 'hoog' as const, others: [STEM] };
    expect(playOnce(BUFFER, 0, MELODY, OWN, 'duet', 440)).toEqual({
      melody: [67, 69, 71],
      support: [],
      third: [],
    });
    played.length = 0;
    expect(playOnce(BUFFER, 0, MELODY, OWN, 'doel', 440, 0, trio)).toEqual({
      melody: [],
      support: [64, 65, 67],
      third: [],
    });
    played.length = 0;
    expect(playOnce(BUFFER, 0, MELODY, OWN, 'jij', 440, 0, trio)).toEqual({
      melody: [],
      support: [],
      third: [],
    });
    // Only the trio mix touches the third bus's mute.
    expect(audio.isMuted('third')).toBe(true);
  });

  it('starts from fromMs and waits for the other voices to end', async () => {
    vi.useFakeTimers();
    const late: OtherVoice = { ...STEM, notes: [note(60, 0), note(62, 200, 3000)] };
    const p = new TakePlayer();
    let done = false;
    void p
      .play(BUFFER, 0, MELODY, OWN, 'trio', 440, 160, { part: 'hoog', others: [late] })
      .then(() => (done = true));
    const b = audio.buses!;
    // From 160 ms: only notes that start at most 50 ms earlier (as for the duet).
    expect(played.filter((x) => x.bus === b.melody).map((x) => x.midi)).toEqual([71]);
    expect(played.filter((x) => x.bus === b.third).map((x) => x.midi)).toEqual([62]);
    // The buffer and melody end after 1 s; the other voice only at 3 s.
    await vi.advanceTimersByTimeAsync(2500);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).toBe(true);
  });
});

describe('trioUnavailable', () => {
  const range = { lowest: 48, highest: 69 };
  it('names the reasons trioFor gives without searching', () => {
    const songs = [amazingGrace, guantanamera, warmupSong('terts', range)!];
    expect(songs.map((s) => trioUnavailable(songView(s, range)))).toEqual([
      undefined,
      'geen-melodie',
      'opwarmer',
    ]);
    for (const s of songs.slice(1)) {
      const view = songView(s, range);
      expect(trioFor(view).reason).toBe(trioUnavailable(view));
    }
  });
});
