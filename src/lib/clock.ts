/**
 * Clock abstraction: all domain logic asks `clock.now()`, so "best of the day"
 * and cleanup are testable, and the dev panel can shift days.
 */
export interface Clock {
  now(): Date;
}

let offsetMs = 0;
let fixed: Date | null = null;

export const clock: Clock = {
  now: () => (fixed ? new Date(fixed.getTime()) : new Date(Date.now() + offsetMs)),
};

export function setClockOffsetDays(days: number): void {
  offsetMs = days * 86400000;
}

export function clockOffsetDays(): number {
  return offsetMs / 86400000;
}

export function fixClock(date: Date | null): void {
  fixed = date;
}

/** Local calendar day 'YYYY-MM-DD'. */
export function dayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
}

export function uid(prefix = ''): string {
  const r =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return prefix ? `${prefix}_${r}` : r;
}
