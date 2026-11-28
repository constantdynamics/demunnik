/**
 * Learning-loop progress (briefing §4.3.1–2, §6.2, §12): a support voice that
 * fades per success, mastery after N× Raak without support, best take of the
 * day, cleanup, and the coach's "what next".
 */
import { dayKey } from '../lib/clock';
import type { Progress, Settings, Take, Verdict } from './types';

export function progressKey(
  songId: string,
  sectionId: string,
  unitKey: string,
  harmonyId: string,
): string {
  return `${songId}|${sectionId}|${unitKey}|${harmonyId}`;
}

export function newProgress(
  songId: string,
  sectionId: string,
  unitKey: string,
  harmonyId: string,
  steps: number[],
): Progress {
  const m = /^p(\d+)$/.exec(unitKey);
  return {
    key: progressKey(songId, sectionId, unitKey, harmonyId),
    songId,
    sectionId,
    unitKey,
    phraseIndex: m ? Number(m[1]) : undefined,
    harmonyId,
    support: steps[0] ?? 1,
    streak: 0,
    mastered: false,
    attempts: 0,
  };
}

function stepIndex(support: number, steps: number[]): number {
  let best = 0;
  steps.forEach((s, i) => {
    if (Math.abs(s - support) < Math.abs(steps[best] - support)) best = i;
  });
  return best;
}

export interface AttemptOutcome {
  progress: Progress;
  change: 'zachter' | 'luider' | 'gelijk' | 'beheerst';
}

export interface AttemptOptions {
  /**
   * extra (D34): false when the take may not count towards mastery (a trio take
   * with the third voice switched off). A Raak without support then leaves the
   * streak and mastery as they were; everything else is applied as usual.
   */
  countsForMastery?: boolean;
}

/**
 * Apply one attempt. Raak: support one step softer (or, at zero, streak + 1).
 * Bijna: stay. Nog eens: one step louder. Niet gehoord: nothing changes.
 */
export function applyAttempt(
  p: Progress,
  verdict: Verdict,
  settings: Pick<Settings, 'supportSteps' | 'masteryStreak'>,
  score: number,
  at: string,
  opts: AttemptOptions = {},
): AttemptOutcome {
  const steps = settings.supportSteps.length ? settings.supportSteps : [1, 0.6, 0.3, 0];
  const idx = stepIndex(p.support, steps);
  const next: Progress = {
    ...p,
    lastAt: at,
    attempts: (p.attempts ?? 0) + (verdict === 'niet-gehoord' ? 0 : 1),
    bestScore: verdict === 'niet-gehoord' ? p.bestScore : Math.max(p.bestScore ?? 0, score),
  };
  if (verdict === 'niet-gehoord') return { progress: { ...p, lastAt: at }, change: 'gelijk' };
  if (verdict === 'raak') {
    if (steps[idx] > 0) {
      next.support = steps[Math.min(idx + 1, steps.length - 1)];
      next.streak = 0;
      return { progress: next, change: 'zachter' };
    }
    if (opts.countsForMastery === false) return { progress: next, change: 'gelijk' };
    next.streak = p.streak + 1;
    if (next.streak >= settings.masteryStreak) {
      next.mastered = true;
      return { progress: next, change: p.mastered ? 'gelijk' : 'beheerst' };
    }
    return { progress: next, change: 'gelijk' };
  }
  if (verdict === 'bijna') {
    next.streak = 0;
    return { progress: next, change: 'gelijk' };
  }
  // nog-eens
  next.streak = 0;
  if (idx > 0) {
    next.support = steps[idx - 1];
    return { progress: next, change: 'luider' };
  }
  return { progress: next, change: 'gelijk' };
}

// ---------------------------------------------------------------- takes

export function bestOfDayGroup(
  t: Pick<Take, 'songId' | 'sectionId' | 'unitKey' | 'harmonyId' | 'mode' | 'day'>,
): string {
  return `${t.songId}|${t.sectionId}|${t.unitKey}|${t.harmonyId ?? 'vrij'}|${t.mode}|${t.day}`;
}

/** Recompute bestOfDay flags within one group: highest total, latest wins ties. */
export function markBestOfDay<T extends Take>(takes: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const t of takes) {
    if (t.verdict === 'niet-gehoord') continue;
    const g = bestOfDayGroup(t);
    groups.set(g, [...(groups.get(g) ?? []), t]);
  }
  const best = new Set<string>();
  for (const list of groups.values()) {
    const top = [...list].sort(
      (a, b) => b.score.total - a.score.total || b.at.localeCompare(a.at),
    )[0];
    if (top) best.add(top.id);
  }
  return takes.map((t) => ({ ...t, bestOfDay: best.has(t.id) }));
}

/** Takes to delete: older than `keepDays`, not best of the day, not pinned. */
export function takesToCleanUp<T extends Pick<Take, 'id' | 'at' | 'bestOfDay' | 'pinned'>>(
  takes: T[],
  now: Date,
  keepDays: number,
): T[] {
  const limit = now.getTime() - keepDays * 86400000;
  return takes.filter((t) => !t.bestOfDay && !t.pinned && new Date(t.at).getTime() < limit);
}

export function takeDay(at: Date): string {
  return dayKey(at);
}

/** One best take per day, chronological: for "Luister je groei". */
export function growthTakes<T extends Pick<Take, 'day' | 'bestOfDay' | 'score' | 'at'>>(
  takes: T[],
): T[] {
  const byDay = new Map<string, T>();
  for (const t of takes) {
    if (!t.bestOfDay) continue;
    const prev = byDay.get(t.day);
    if (!prev || t.score.total > prev.score.total) byDay.set(t.day, t);
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

// ---------------------------------------------------------------- what next

export interface NextStep {
  sectionId: string;
  unitKey: string;
  mode: 'oefen' | 'doorloop';
  reason: string;
}

/**
 * The coach's ladder per section: phrase 1, phrase 2, couple 1–2, phrase 3,
 * couple 2–3, …, whole section; after all sections the whole song (run-through).
 */
export function nextStep(
  sections: { id: string; label: string; phraseCount: number }[],
  progressOf: (sectionId: string, unitKey: string) => Progress | undefined,
): NextStep {
  for (const s of sections) {
    for (let i = 0; i < s.phraseCount; i++) {
      const p = progressOf(s.id, `p${i}`);
      if (!p?.mastered)
        return {
          sectionId: s.id,
          unitKey: `p${i}`,
          mode: 'oefen',
          reason: `${s.label}: frase ${i + 1}`,
        };
      if (i > 0) {
        const pair = progressOf(s.id, `p${i - 1}-${i}`);
        if (!pair?.mastered)
          return {
            sectionId: s.id,
            unitKey: `p${i - 1}-${i}`,
            mode: 'oefen',
            reason: `${s.label}: frase ${i} en ${i + 1} koppelen`,
          };
      }
    }
    if (s.phraseCount > 2) {
      const sec = progressOf(s.id, 'sectie');
      if (!sec?.mastered)
        return {
          sectionId: s.id,
          unitKey: 'sectie',
          mode: 'oefen',
          reason: `${s.label} in zijn geheel`,
        };
    }
  }
  return {
    sectionId: sections[0]?.id ?? '',
    unitKey: 'lied',
    mode: 'doorloop',
    reason: 'Het hele lied in één keer',
  };
}
