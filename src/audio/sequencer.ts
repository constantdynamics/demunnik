/**
 * Plays SoundEvents on the shared AudioContext with a look-ahead scheduler
 * (all times on AudioContext.currentTime, one clock). Stop fades out cleanly.
 */
import type { InstrumentKind, SoundEvent } from '../domain/arrange';
import { audio } from './engine';
import {
  playBass,
  playClick,
  playCue,
  playPiano,
  playPluck,
  playVoice,
  type Voice,
} from './instruments';

const LOOKAHEAD = 0.6;
const TICK_MS = 25;

let lastKinds: InstrumentKind[] = [];
/** The kinds of every `play()` since the last reset, in order (at most 50). */
let kindsLog: InstrumentKind[][] = [];

/**
 * The kinds of sound (melody, support, third, …) the most recent `play()` of
 * any sequencer was given, without muted kinds, sorted. For the dev API and e2e.
 */
export function lastPlayedKinds(): InstrumentKind[] {
  return [...lastKinds];
}

/**
 * The kinds of each `play()` since resetPlayedKinds(), oldest first (dev API, e2e):
 * the listening example and the take that follows it, each on its own.
 */
export function playedKindsLog(): InstrumentKind[][] {
  return kindsLog.map((k) => [...k]);
}

/** Forget the last `play()` (dev API, e2e): a stale value can never pass a check. */
export function resetPlayedKinds(): void {
  lastKinds = [];
  kindsLog = [];
}

export interface PlayOptions {
  a4?: number;
  mute?: Partial<Record<SoundEvent['kind'], boolean>>;
  onEnd?: () => void;
  endAt?: number; // context time; onEnd fires then
}

export class Sequencer {
  private timer: ReturnType<typeof setInterval> | null = null;
  private voices: Voice[] = [];
  private idx = 0;
  private events: SoundEvent[] = [];
  private startAt = 0;
  private opts: PlayOptions = {};
  private endTimer: ReturnType<typeof setTimeout> | null = null;

  get playing(): boolean {
    return this.timer !== null;
  }

  play(events: SoundEvent[], startAt: number, opts: PlayOptions = {}): void {
    this.stop();
    lastKinds = [...new Set(events.map((e) => e.kind))].filter((k) => !opts.mute?.[k]).sort();
    kindsLog = [...kindsLog, lastKinds].slice(-50);
    this.events = events;
    this.startAt = startAt;
    this.opts = opts;
    this.idx = 0;
    this.tick();
    this.timer = setInterval(() => this.tick(), TICK_MS);
    if (opts.endAt !== undefined && opts.onEnd) {
      const ms = Math.max(0, (opts.endAt - audio.now()) * 1000);
      this.endTimer = setTimeout(() => {
        this.endTimer = null;
        opts.onEnd?.();
      }, ms);
    }
  }

  private tick(): void {
    const ctx = audio.ctx;
    const buses = audio.buses;
    if (!ctx || !buses) return;
    const horizon = ctx.currentTime + LOOKAHEAD;
    const a4 = this.opts.a4 ?? 440;
    while (this.idx < this.events.length && this.startAt + this.events[this.idx].t < horizon) {
      const e = this.events[this.idx++];
      if (this.opts.mute?.[e.kind]) continue;
      const t = Math.max(ctx.currentTime + 0.005, this.startAt + e.t);
      const late = this.startAt + e.t < ctx.currentTime - 0.05;
      // A late sung note still sounds (a voice never drops out); late clicks and chords are dropped.
      if (late && e.kind !== 'melody' && e.kind !== 'support' && e.kind !== 'third') continue;
      let v: Voice | null = null;
      switch (e.kind) {
        case 'melody':
          v = playVoice(ctx, buses.melody, e.midi!, t, e.dur, {
            vowel: 'aa',
            gain: 0.5 * (e.gain ?? 1),
            a4,
          });
          break;
        case 'support':
          v = playVoice(ctx, buses.support, e.midi!, t, e.dur, {
            vowel: 'oo',
            gain: 0.55 * (e.gain ?? 1),
            a4,
          });
          break;
        case 'third':
          v = playVoice(ctx, buses.third, e.midi!, t, e.dur, {
            vowel: 'ee',
            gain: 0.45 * (e.gain ?? 1),
            a4,
          });
          break;
        case 'piano':
          v = playPiano(ctx, buses.accomp, e.midi!, t, e.dur, 0.16 * (e.gain ?? 1), a4);
          break;
        case 'pluck':
          v = playPluck(ctx, buses.accomp, e.midi!, t, e.dur, 0.2 * (e.gain ?? 1), a4);
          break;
        case 'bass':
          v = playBass(ctx, buses.accomp, e.midi!, t, e.dur, 0.3 * (e.gain ?? 1), a4);
          break;
        case 'click':
          v = playClick(ctx, buses.click, t, e.accent, 0.35 * (e.gain ?? 1));
          break;
        case 'cue':
          v = playCue(ctx, buses.cue, e.midi!, t, e.dur, 0.3 * (e.gain ?? 1), a4);
          break;
      }
      if (v) this.voices.push(v);
    }
    if (this.idx >= this.events.length && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.voices.length > 400) this.voices.splice(0, this.voices.length - 400);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.endTimer) clearTimeout(this.endTimer);
    this.endTimer = null;
    const now = audio.now();
    for (const v of this.voices) v.stop(now);
    this.voices = [];
    this.events = [];
  }
}

/** Play one or more notes right now (tap-to-hear, warm-ups). */
export function playNow(
  notes: {
    midi: number;
    dur: number;
    at?: number;
    kind?: 'melody' | 'support' | 'third' | 'cue' | 'piano';
  }[],
  a4 = 440,
): Voice[] {
  const ctx = audio.ensure();
  const buses = audio.buses!;
  const t0 = ctx.currentTime + 0.03;
  return notes.map((n) => {
    const t = t0 + (n.at ?? 0);
    if (n.kind === 'cue') return playCue(ctx, buses.cue, n.midi, t, n.dur, 0.35, a4);
    if (n.kind === 'piano') return playPiano(ctx, buses.accomp, n.midi, t, n.dur, 0.25, a4);
    if (n.kind === 'third')
      return playVoice(ctx, buses.third, n.midi, t, n.dur, { vowel: 'ee', gain: 0.45, a4 });
    return playVoice(ctx, n.kind === 'support' ? buses.support : buses.melody, n.midi, t, n.dur, {
      vowel: n.kind === 'support' ? 'oo' : 'aa',
      gain: 0.5,
      a4,
    });
  });
}
