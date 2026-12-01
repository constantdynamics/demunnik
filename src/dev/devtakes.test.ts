// @vitest-environment happy-dom
/**
 * The dev API's test takes (`window.__demunnik.testTakes`, ?dev=1) in a trio
 * session are trio takes like the session's own: Take.trio and the other voices
 * in the scoring input, so the stored verdict can be reproduced (D34) and the
 * replay offers the trio mix.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Take } from '../domain/types';

const h = vi.hoisted(() => ({ takes: [] as Take[] }));
vi.mock('../audio/engine', () => ({
  audio: {
    unlock: async () => true,
    ensure: () => ({ currentTime: 1 }),
    now: () => 0,
    outputLatency: () => 0,
    running: true,
    onState: () => () => {},
    setVolume: () => {},
    setMuted: () => {},
    isMuted: () => false,
    neutral: () => {},
    ctx: null,
  },
}));
vi.mock('../audio/mic', () => ({
  mic: {
    open: async () => ({ ok: true }),
    onFrames: () => () => {},
    cancel: () => {},
    setTestSignal: () => {},
    isOpen: false,
    framesBetween: () => [],
  },
}));
vi.mock('../audio/sequencer', () => ({
  Sequencer: class {
    play() {}
    stop() {}
  },
  lastPlayedKinds: () => [],
  resetPlayedKinds: () => {},
}));
vi.mock('../store/repos', () => ({
  progressRepo: { get: async () => undefined, put: async () => {} },
  takeRepo: { add: async (t: Take) => void h.takes.push(t) },
}));
vi.mock('../lib/speak', () => ({ speakTip: () => {}, stopSpeaking: () => {} }));

import { amazingGrace } from '../content/songs/amazing-grace';
import { scoreTake } from '../domain/scoring';
import { songView, suggestedLine, unitFor } from '../domain/songview';
import { trioFor, type Trio } from '../domain/trio';
import { PracticeSession } from '../features/practice/session';
import { DEFAULT_PROFILE, DEFAULT_SETTINGS } from '../store/app';
import { registerSession } from './DevPanel';

const TENOR = { lowest: 48, highest: 69 };
const view = songView(amazingGrace, TENOR);
const unit = unitFor(view, view.song.sections[0].id, 'p0', DEFAULT_SETTINGS.phraseLength)!;

function session(trio?: { trio: Trio; part: 'hoog' | 'laag' }) {
  const line = trio ? trio.trio.parts[trio.part] : suggestedLine(view)!;
  return new PracticeSession({
    view,
    line,
    unit,
    mode: 'oefen',
    settings: DEFAULT_SETTINGS,
    profile: { ...DEFAULT_PROFILE, ...TENOR },
    tempo: 1,
    level: line.level ?? 4,
    songIdForProgress: view.song.id,
    ...(trio ? { trio } : {}),
  });
}

describe('dev test takes', () => {
  it('in a trio carry Take.trio and the other voices, and rescore the same', async () => {
    h.takes.length = 0;
    const trio = trioFor(view).chosen!;
    const part = trio.order.find((p) => p !== 'melodie') as 'hoog' | 'laag';
    const s = session({ trio, part });
    registerSession(s);
    expect(await window.__demunnik!.testTakes()).toBe(4);
    for (const t of h.takes) {
      expect(t.harmonyId).toBe(`trio:${trio.voicing}:${part}`);
      expect(t.trio).toEqual({
        voicing: trio.voicing,
        part,
        melodyShift: trio.melodyShift,
        thirdOn: true,
      });
      expect(t.scoring.others).toEqual(s.timedOthers());
      expect(scoreTake(t.pitchTrack, t.scoring).verdict).toBe(t.verdict);
    }
    s.dispose();
  });

  it('in a duet stay duet takes', async () => {
    h.takes.length = 0;
    const s = session();
    registerSession(s);
    await window.__demunnik!.testTakes();
    for (const t of h.takes) {
      expect('trio' in t).toBe(false);
      expect('others' in t.scoring).toBe(false);
    }
    s.dispose();
  });
});
