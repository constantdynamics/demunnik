import { describe, expect, it } from 'vitest';
import {
  applyAttempt,
  growthTakes,
  markBestOfDay,
  newProgress,
  nextStep,
  takesToCleanUp,
} from '../../src/domain/progress';
import type { Take } from '../../src/domain/types';

const settings = { supportSteps: [1, 0.6, 0.3, 0], masteryStreak: 3 };

describe('support voice and mastery', () => {
  it('fades the support per success and masters after 3× Raak without support', () => {
    let p = newProgress('s', 'c', 'p0', 'l', settings.supportSteps);
    const seen: number[] = [];
    const changes: string[] = [];
    for (let i = 0; i < 6; i++) {
      const out = applyAttempt(p, 'raak', settings, 90, `2026-11-27T10:0${i}:00Z`);
      p = out.progress;
      seen.push(p.support);
      changes.push(out.change);
    }
    expect(seen).toEqual([0.6, 0.3, 0, 0, 0, 0]);
    expect(changes).toEqual(['zachter', 'zachter', 'zachter', 'gelijk', 'gelijk', 'beheerst']);
    expect(p.mastered).toBe(true);
    expect(p.bestScore).toBe(90);
  });
  it('a failed attempt makes the support louder again; bijna resets the streak', () => {
    let p = { ...newProgress('s', 'c', 'p0', 'l', settings.supportSteps), support: 0, streak: 2 };
    p = applyAttempt(p, 'bijna', settings, 70, 'x').progress;
    expect(p).toMatchObject({ support: 0, streak: 0 });
    p = applyAttempt(p, 'nog-eens', settings, 40, 'x').progress;
    expect(p.support).toBe(0.3);
  });
  it('not heard changes nothing', () => {
    const p = newProgress('s', 'c', 'p0', 'l', settings.supportSteps);
    const out = applyAttempt(p, 'niet-gehoord', settings, 0, 'x');
    expect(out.progress.support).toBe(1);
    expect(out.progress.attempts).toBe(0);
  });
});

function take(id: string, day: string, total: number, extra: Partial<Take> = {}): Take {
  return {
    id,
    songId: 's',
    sectionId: 'c',
    unitKey: 'p0',
    harmonyId: 'l',
    mode: 'oefen',
    day,
    at: `${day}T12:00:00.000Z`,
    verdict: total >= 80 ? 'raak' : 'bijna',
    score: {
      total,
      pitch: total,
      timing: 100,
      stability: 100,
      inTuneRatio: 1,
      meanCents: 0,
      melodyCaptureRatio: 0,
    },
    bestOfDay: false,
    pinned: false,
    level: 2,
    support: 0,
    pitchTrack: [],
    audioRef: `a_${id}`,
    scoring: {
      target: [],
      melody: [],
      tolerance: 'normaal',
      a4: 440,
      keyTonic: 7,
      keyMode: 'major',
    },
    tempo: 1,
    transpose: 0,
    durationMs: 1000,
    audioMime: 'audio/wav',
    latencyMs: 0,
    ...extra,
  };
}

describe('best of day, cleanup and growth', () => {
  it('marks one best take per day and group', () => {
    const marked = markBestOfDay([
      take('a', '2026-11-20', 70),
      take('b', '2026-11-20', 85),
      take('c', '2026-11-21', 60),
    ]);
    expect(marked.filter((t) => t.bestOfDay).map((t) => t.id)).toEqual(['b', 'c']);
  });
  it('cleans old takes except best-of-day and pinned', () => {
    const now = new Date('2026-11-30T12:00:00Z');
    const takes = [
      { ...take('old', '2026-11-20', 50), bestOfDay: false },
      { ...take('best', '2026-11-20', 90), bestOfDay: true },
      { ...take('pin', '2026-11-19', 40), pinned: true },
      { ...take('new', '2026-11-29', 40) },
    ];
    expect(takesToCleanUp(takes, now, 7).map((t) => t.id)).toEqual(['old']);
  });
  it('growth plays the best take of each day in order', () => {
    const takes = markBestOfDay([
      take('a', '2026-11-21', 70),
      take('b', '2026-11-20', 60),
      take('c', '2026-11-21', 75),
    ]);
    expect(growthTakes(takes).map((t) => t.id)).toEqual(['b', 'c']);
  });
});

describe('next step', () => {
  const sections = [
    { id: 'a', label: 'Couplet', phraseCount: 3 },
    { id: 'b', label: 'Refrein', phraseCount: 2 },
  ];
  it('walks phrase, couple, section, then the whole song', () => {
    const done = new Set<string>();
    const progressOf = (sid: string, uk: string) =>
      done.has(`${sid}|${uk}`) ? ({ mastered: true } as never) : undefined;
    const steps: string[] = [];
    for (let i = 0; i < 12; i++) {
      const s = nextStep(sections, progressOf);
      steps.push(`${s.sectionId}|${s.unitKey}`);
      if (s.unitKey === 'lied') break;
      done.add(`${s.sectionId}|${s.unitKey}`);
    }
    expect(steps).toEqual([
      'a|p0',
      'a|p1',
      'a|p0-1',
      'a|p2',
      'a|p1-2',
      'a|sectie',
      'b|p0',
      'b|p1',
      'b|p0-1',
      'a|lied',
    ]);
  });
});
