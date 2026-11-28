/**
 * Builds the sound events for one run of a unit: count-in, start note,
 * melody, support voice, the third trio voice and accompaniment from the
 * chords (briefing §10.3). Pure: times in seconds from the start of the run.
 */
import { barBeats, mod12, parseChord } from './theory';
import { chordSegments, msPerBeat, notesInSpan } from './timeline';
import type { ChordEvent, Note } from './types';

export type InstrumentKind =
  | 'melody'
  | 'support'
  | 'third' // extra (D34): the third voice of a trio
  | 'piano'
  | 'pluck'
  | 'bass'
  | 'click'
  | 'cue';

export interface SoundEvent {
  t: number; // seconds from run start
  dur: number;
  kind: InstrumentKind;
  midi?: number;
  gain?: number;
  accent?: boolean;
}

export interface ArrangeOptions {
  span: { start: number; end: number };
  melody: Note[]; // the anchor voice: the melody, or in a trio the voice that anchors yours
  target: Note[]; // your own voice (support); the start note is its first note
  third?: Note[]; // extra (D34): the third trio voice, always at full gain (muted on its bus)
  chords: ChordEvent[];
  meter: [number, number];
  bpm: number;
  tempo: number;
  countInBeats: number; // 0 = none
  startNote: boolean;
  melodyOn: boolean;
  support: number; // 0–1
  accompaniment: 'uit' | 'piano' | 'gitaar';
  click: boolean; // click during the unit
  leadIn?: number; // extra silent beats before the count-in
}

export interface Arrangement {
  events: SoundEvent[];
  unitStart: number; // seconds: when span.start sounds
  end: number; // seconds: end of the unit
  secPerBeat: number;
}

/** Close voicing of chord tones between lo and hi, near the previous voicing. */
export function voiceChord(pcs: number[], lo = 52, hi = 66, prev?: number[]): number[] {
  const opts: number[][] = [];
  const tones = pcs.slice(0, 4);
  // Enumerate one octave choice per tone inside [lo, hi].
  const choices = tones.map((pc) => {
    const out: number[] = [];
    for (let m = lo; m <= hi; m++) if (mod12(m) === pc) out.push(m);
    return out;
  });
  const rec = (i: number, acc: number[]) => {
    if (i === choices.length) {
      opts.push([...acc].sort((a, b) => a - b));
      return;
    }
    for (const c of choices[i]) rec(i + 1, [...acc, c]);
  };
  rec(0, []);
  if (!opts.length) return [];
  const center = prev?.length ? prev.reduce((a, b) => a + b, 0) / prev.length : (lo + hi) / 2;
  let best = opts[0];
  let bestCost = Infinity;
  for (const o of opts) {
    const spread = o[o.length - 1] - o[0];
    const avg = o.reduce((a, b) => a + b, 0) / o.length;
    const cost = Math.abs(avg - center) + spread * 0.3;
    if (cost < bestCost) {
      bestCost = cost;
      best = o;
    }
  }
  return best;
}

export function accompanimentEvents(
  chords: ChordEvent[],
  span: { start: number; end: number },
  meter: [number, number],
  spb: number,
  style: 'piano' | 'gitaar',
  origin: number, // seconds at span.start
): SoundEvent[] {
  const events: SoundEvent[] = [];
  const bar = barBeats(meter);
  const compound = meter[1] === 8 && meter[0] % 3 === 0;
  let prevVoicing: number[] | undefined;
  for (const seg of chordSegments(chords, span)) {
    const info = parseChord(seg.symbol);
    if (!info.valid) continue;
    const voicing = voiceChord(info.pcs, 52, 66, prevVoicing);
    prevVoicing = voicing;
    let bass = 40 + mod12(info.bass - 4); // E2..D#3
    if (bass > 50) bass -= 12;
    const fifth = bass + 7;
    // Walk the beats of this segment.
    const first = Math.ceil(seg.start - 1e-6);
    for (let b = seg.start; b < seg.end - 1e-6;) {
      const pos = ((b % bar) + bar) % bar;
      const t = origin + (b - span.start) * spb;
      const remaining = seg.end - b;
      if (style === 'piano') {
        if (meter[0] === 3 && !compound) {
          if (pos < 1e-6 || b === seg.start)
            events.push({
              t,
              dur: Math.min(1, remaining) * spb * 0.95,
              kind: 'bass',
              midi: bass,
              gain: 0.9,
            });
          else
            for (const m of voicing)
              events.push({ t, dur: 0.8 * spb, kind: 'piano', midi: m, gain: 0.5 });
          b += 1;
        } else if (compound) {
          if (pos < 1e-6 || b === seg.start) {
            events.push({
              t,
              dur: Math.min(1.5, remaining) * spb,
              kind: 'bass',
              midi: bass,
              gain: 0.9,
            });
            for (const m of voicing)
              events.push({
                t,
                dur: Math.min(1.5, remaining) * spb,
                kind: 'piano',
                midi: m,
                gain: 0.45,
              });
          } else
            for (const m of voicing)
              events.push({
                t,
                dur: Math.min(1.5, remaining) * spb * 0.9,
                kind: 'piano',
                midi: m,
                gain: 0.35,
              });
          b += 1.5;
        } else {
          // 4/4 and 2/4: bass on 1 and 3 (root, fifth), chord on every beat, softer off-beats.
          const strong = pos < 1e-6 || Math.abs(pos - 2) < 1e-6 || b === seg.start;
          if (strong)
            events.push({
              t,
              dur: Math.min(2, remaining) * spb * 0.95,
              kind: 'bass',
              midi: Math.abs(pos - 2) < 1e-6 && b !== seg.start ? fifth : bass,
              gain: 0.9,
            });
          for (const m of voicing)
            events.push({
              t,
              dur: Math.min(1, remaining) * spb * 0.9,
              kind: 'piano',
              midi: m,
              gain: strong ? 0.5 : 0.32,
            });
          b += 1;
        }
      } else {
        // Guitar: arpeggio on eighths (bass, then chord tones up and down).
        const pattern = [bass, ...voicing, ...voicing.slice(1, -1).reverse()];
        let k = 0;
        const step = 0.5;
        const end = Math.min(seg.end, b + bar - pos);
        for (let x = b; x < end - 1e-6; x += step) {
          const tt = origin + (x - span.start) * spb;
          const m = pattern[k++ % pattern.length];
          events.push({
            t: tt,
            dur: Math.max(0.4, end - x) * spb,
            kind: 'pluck',
            midi: m,
            gain: k === 1 ? 0.8 : 0.5,
          });
        }
        b = end;
      }
      void first;
    }
  }
  return events;
}

export function arrange(o: ArrangeOptions): Arrangement {
  const spb = msPerBeat(o.bpm, o.tempo) / 1000;
  const bar = barBeats(o.meter);
  const lead = (o.leadIn ?? 0.5) * spb;
  // Count-in on the song's own beat grid: quarter notes, or dotted quarters in 6/8, 9/8, 12/8.
  // The clicks are the grid beats just before the unit starts, so a pickup (also half a beat)
  // stays a pickup, and the accent falls on the song's own "one".
  const compound = o.meter[1] === 8 && o.meter[0] % 3 === 0;
  const step = compound ? 1.5 : 1;
  const clicks = o.countInBeats > 0 ? Math.max(1, Math.round(o.countInBeats / step)) : 0;
  const lastClick = Math.floor((o.span.start - 1e-6) / step) * step;
  const firstClick = clicks ? lastClick - (clicks - 1) * step : o.span.start;
  const unitStart = lead + (o.span.start - firstClick) * spb;
  const countIn = unitStart - lead;
  const events: SoundEvent[] = [];
  const isDownbeat = (b: number) => {
    const pos = ((b % bar) + bar) % bar;
    return pos < 1e-6 || bar - pos < 1e-6;
  };
  const accents = Array.from({ length: clicks }, (_, i) => isDownbeat(firstClick + i * step));
  if (!accents.some(Boolean) && accents.length) {
    // No downbeat inside the count-in: accent the first beat of the bar it belongs to.
    const firstBar = Math.floor(firstClick / bar) * bar;
    const k = Math.round((firstBar - firstClick) / step);
    if (k >= 0 && k < accents.length) accents[k] = true;
  }
  for (let i = 0; i < clicks; i++) {
    events.push({ t: lead + i * step * spb, dur: 0.05, kind: 'click', accent: accents[i] });
  }
  const target = notesInSpan(o.target, o.span);
  if (o.startNote && target.length) {
    // The first note of your line, softly, during the count-in (or just before).
    const len = Math.max(0.8, countIn - spb * 0.6);
    events.push({
      t: Math.max(0, unitStart - len - spb * 0.3),
      dur: len,
      kind: 'cue',
      midi: target[0].pitch,
    });
  }
  const toSec = (b: number) => unitStart + (b - o.span.start) * spb;
  if (o.melodyOn)
    for (const n of notesInSpan(o.melody, o.span))
      events.push({ t: toSec(n.start), dur: n.dur * spb, kind: 'melody', midi: n.pitch });
  if (o.support > 0)
    for (const n of target)
      events.push({
        t: toSec(n.start),
        dur: n.dur * spb,
        kind: 'support',
        midi: n.pitch,
        gain: o.support,
      });
  // The third voice never fades with the support: switching it off is a bus mute (D34).
  if (o.third)
    for (const n of notesInSpan(o.third, o.span))
      events.push({ t: toSec(n.start), dur: n.dur * spb, kind: 'third', midi: n.pitch, gain: 1 });
  if (o.accompaniment !== 'uit')
    events.push(...accompanimentEvents(o.chords, o.span, o.meter, spb, o.accompaniment, unitStart));
  if (o.click) {
    for (let b = Math.ceil(o.span.start - 1e-6); b < o.span.end - 1e-6; b++) {
      events.push({
        t: toSec(b),
        dur: 0.05,
        kind: 'click',
        accent: ((b % bar) + bar) % bar === 0,
        gain: 0.6,
      });
    }
  }
  events.sort((a, b) => a.t - b.t);
  return { events, unitStart, end: toSec(o.span.end), secPerBeat: spb };
}
