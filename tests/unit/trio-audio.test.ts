/**
 * Trio audio (D34, design step 8): the third bus with a live mute that keeps
 * the stored volume, and the sequencer playing the third voice on that bus with
 * its own vowel. A minimal fake AudioContext stands in for Web Audio; the
 * instruments are mocked so only the routing is checked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SoundEvent } from '../../src/domain/arrange';

const played = vi.hoisted(() => [] as { fn: string; bus: unknown; args: unknown[] }[]);
vi.mock('../../src/audio/instruments', () => {
  const voice = (fn: string) =>
    vi.fn((_ctx: unknown, bus: unknown, ...args: unknown[]) => {
      played.push({ fn, bus, args });
      return { stop: () => {} };
    });
  return {
    playVoice: voice('voice'),
    playPiano: voice('piano'),
    playPluck: voice('pluck'),
    playBass: voice('bass'),
    playClick: voice('click'),
    playCue: voice('cue'),
  };
});

import { audio } from '../../src/audio/engine';
import {
  lastPlayedKinds,
  playedKindsLog,
  playNow,
  resetPlayedKinds,
  Sequencer,
} from '../../src/audio/sequencer';

class FakeParam {
  value = 0;
  calls: [number, number, number][] = [];
  setTargetAtTime(v: number, t: number, c: number) {
    this.calls.push([v, t, c]);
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
  out: FakeNode[] = [];
  connect(n: FakeNode) {
    this.out.push(n);
    return n;
  }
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
}

const node = (n: unknown) => n as unknown as FakeNode;

function reset() {
  audio.ctx = null;
  audio.buses = null;
  for (const b of ['third', 'melody', 'master'] as const) audio.setMuted(b, false);
  audio.setVolume('third', 0.7);
  audio.setVolume('melody', 0.8);
  played.length = 0;
}

beforeEach(() => {
  reset();
  vi.stubGlobal('window', { AudioContext: FakeContext });
});
afterEach(() => {
  reset();
  vi.unstubAllGlobals();
});

describe('third bus and mute (D34)', () => {
  it('has a centred third bus at 0.7, muted from the start when asked before', () => {
    expect(audio.volume('third')).toBe(0.7);
    audio.setMuted('third', true);
    audio.ensure();
    const b = audio.buses!;
    expect(node(b.third).gain.value).toBe(0);
    expect(node(b.melody).gain.value).toBe(0.8);
    // No panner: straight into the master. Melody and support keep their pans.
    expect(node(b.third).out).toEqual([b.master]);
    expect(node(b.melody).out[0].pan.value).toBe(-0.22);
    expect(node(b.support).out[0].pan.value).toBe(0.22);
  });

  it('mutes and unmutes live, ramped, keeping the stored volume', () => {
    audio.ensure();
    const third = node(audio.buses!.third);
    expect(third.gain.value).toBe(0.7);
    expect(audio.isMuted('third')).toBe(false);
    audio.setMuted('third', true);
    expect(audio.isMuted('third')).toBe(true);
    expect(third.gain.calls.at(-1)).toEqual([0, 2, 0.03]);
    // A volume change while muted is stored, but the bus stays silent.
    audio.setVolume('third', 0.5);
    expect(audio.volume('third')).toBe(0.5);
    expect(third.gain.calls.at(-1)).toEqual([0, 2, 0.03]);
    audio.setMuted('third', false);
    expect(audio.isMuted('third')).toBe(false);
    expect(third.gain.calls.at(-1)).toEqual([0.5, 2, 0.03]);
    // Other buses are untouched by the third bus's mute.
    expect(node(audio.buses!.melody).gain.calls).toEqual([]);
    expect(audio.isMuted('melody')).toBe(false);
  });

  it('setVolume still works as before on unmuted buses', () => {
    audio.ensure();
    audio.setVolume('melody', 0.4);
    expect(node(audio.buses!.melody).gain.calls).toEqual([[0.4, 2, 0.03]]);
    expect(audio.volume('melody')).toBe(0.4);
  });
});

describe('sequencer: third voice (D34)', () => {
  const ev = (kind: SoundEvent['kind'], t: number, midi = 60, gain?: number): SoundEvent => ({
    t,
    dur: 0.5,
    kind,
    midi,
    gain,
  });

  it('plays the third voice on the third bus with the ee vowel, also when late', () => {
    audio.ensure();
    const b = audio.buses!;
    const seq = new Sequencer();
    seq.play(
      [
        ev('third', -1, 55, 1), // late: still sounds, like melody and support
        ev('click', -1), // late: dropped
        ev('melody', 0.1, 67),
        ev('support', 0.1, 64, 0.6),
        ev('third', 0.1, 60, 1),
      ],
      2,
    );
    seq.stop();
    const voices = played.filter((p) => p.fn === 'voice');
    expect(played.some((p) => p.fn === 'click')).toBe(false);
    const third = voices.filter((p) => p.bus === b.third);
    expect(third.map((p) => p.args[0])).toEqual([55, 60]);
    expect(third[0].args[1]).toBeCloseTo(2.005);
    for (const p of third) expect(p.args[3]).toEqual({ vowel: 'ee', gain: 0.45, a4: 440 });
    // The duet voices are unchanged: melody 'aa' on its bus, support 'oo' on its bus.
    expect(voices.find((p) => p.bus === b.melody)?.args[3]).toEqual({
      vowel: 'aa',
      gain: 0.5,
      a4: 440,
    });
    expect(voices.find((p) => p.bus === b.support)?.args[3]).toMatchObject({ vowel: 'oo' });
  });

  it('lastPlayedKinds: the kinds of the last play(), without muted kinds', () => {
    const seq = new Sequencer();
    seq.play([ev('support', 0), ev('melody', 0), ev('third', 0), ev('melody', 1)], 0);
    seq.stop();
    expect(lastPlayedKinds()).toEqual(['melody', 'support', 'third']);
    const copy = lastPlayedKinds();
    copy.push('click');
    expect(lastPlayedKinds()).toEqual(['melody', 'support', 'third']);
    // Module-wide: another sequencer's play() replaces it.
    const other = new Sequencer();
    other.play([ev('cue', 0), ev('third', 0)], 0, { mute: { third: true } });
    other.stop();
    expect(lastPlayedKinds()).toEqual(['cue']);
    // The dev API can forget it, so an e2e check never passes on a stale value.
    resetPlayedKinds();
    expect(lastPlayedKinds()).toEqual([]);
    expect(playedKindsLog()).toEqual([]);
    // Each play() since the reset on its own, oldest first: the example, then the take.
    seq.play([ev('melody', 0), ev('third', 0)], 0);
    other.play([ev('click', 0)], 0);
    seq.stop();
    other.stop();
    expect(playedKindsLog()).toEqual([['melody', 'third'], ['click']]);
  });

  it('playNow plays a third-voice note on the third bus', () => {
    audio.ensure();
    playNow([{ midi: 62, dur: 1, kind: 'third' }]);
    expect(played).toHaveLength(1);
    expect(played[0].bus).toBe(audio.buses!.third);
    expect(played[0].args[0]).toBe(62);
    expect(played[0].args[3]).toEqual({ vowel: 'ee', gain: 0.45, a4: 440 });
  });
});
