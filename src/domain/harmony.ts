/**
 * Harmony engine: derives second voices from melody, chords, key, meter and
 * the singer's range. Every line is found with one optimisation (Viterbi over
 * candidate pitches per event) so voice-leading rules become costs:
 *  - diatonic parallels (alternating major/minor thirds), not chromatic;
 *  - chord tones on strong beats and long notes;
 *  - no crossing, no consecutive unisons/octaves, no augmented or too-large leaps;
 *  - stepwise motion, held notes while the melody moves, contrary motion;
 *  - inside the singer's range (whole-line octave shift first, then local fixes).
 * Pure and deterministic. Prepared for more voices: `otherVoices` are treated
 * like the melody for crossing and parallel checks.
 */
import {
  barBeats,
  chordToneFunction,
  letterDistance,
  noteName,
  pcFromName,
  spellLetter,
  diatonicShift,
  intervalFamily,
  intervalName,
  inScale,
  metricWeight,
  mod12,
  parseChord,
  pcName,
  type ChordInfo,
  type KeyInfo,
} from './theory';
import { chordSegments, songEnd } from './timeline';
import type {
  ChordEvent,
  HarmonyKind,
  HarmonyLine,
  HarmonyNote,
  Midi,
  Note,
  Placement,
  Section,
  StyleId,
} from './types';

export interface VoiceRange {
  lowest: Midi;
  highest: Midi;
}

export interface EngineInput {
  melody: Note[]; // sounding pitches (already transposed)
  chords: ChordEvent[]; // symbols in sounding key
  key: KeyInfo;
  meter: [number, number];
  range: VoiceRange;
  placement: Placement;
  sections?: Section[];
  otherVoices?: Note[][];
}

export const KIND_LABEL: Record<HarmonyKind, string> = {
  unisono: 'Unisono',
  octaaf: 'Octaaf',
  bordun: 'Bordun',
  grondtonen: 'Grondtonen',
  'terts-boven': 'Terts boven',
  'terts-onder': 'Terts onder',
  'sext-onder': 'Sext onder',
  akkoordtonen: 'Akkoordtonen',
  eigen: 'Eigen lijn',
};

export const KIND_LEVEL: Record<HarmonyKind, number> = {
  unisono: 0,
  octaaf: 0,
  bordun: 1,
  grondtonen: 1,
  'terts-boven': 2,
  'terts-onder': 2,
  'sext-onder': 3,
  akkoordtonen: 4,
  eigen: 4,
};

export const KIND_EXPLAIN: Record<HarmonyKind, string> = {
  unisono: 'Je zingt precies de melodie mee.',
  octaaf: 'De melodie, een octaaf hoger of lager.',
  bordun: 'Eén lange toon: de grondtoon van het lied, waar de melodie omheen beweegt.',
  grondtonen: 'Per akkoord de grondtoon: de basis van de harmonie.',
  'terts-boven': 'Een terts boven de melodie: de klassieke folk- en countrystem.',
  'terts-onder': 'Een terts onder de melodie: zacht en dicht bij elkaar.',
  'sext-onder': 'Een sext onder de melodie; wisselt naar terts of kwint waar dat mooier klinkt.',
  akkoordtonen: 'Een eigen lijn van akkoordtonen die soepel beweegt: de echte backing vocal.',
  eigen: 'Een lijn die je zelf hebt ingevoerd of ingezongen.',
};

/** @internal One step of the Viterbi search: a melody note, a chord span … */
export interface Event {
  start: number;
  dur: number;
  mel: Note | null; // melody note at the event start
  overlapping: Note[]; // melody (and other voices) sounding during the event
  chord: ChordInfo | null;
  chordSymbol: string;
  important: boolean;
  gapBefore: number; // beats of silence before this event in the line
  last: boolean; // last event of an active span (phrase end)
}

/** @internal A candidate pitch for one event, with its cost and explanation. */
export interface Cand {
  pitch: Midi;
  cost: number;
  why: string;
  nct?: boolean; // non-chord tone: must be approached and left by step
  wide?: boolean; // an octave further from the melody than the line's own interval
}

/** @internal */
export type CandFn = (ev: Event, offset: number) => Cand[];

const EPS = 1e-6;

// ---------------------------------------------------------------- events

/** @internal The note sounding at `beat`. */
export function melodyAt(notes: Note[], beat: number): Note | null {
  for (const n of notes) if (n.start <= beat + EPS && n.start + n.dur > beat + EPS) return n;
  return null;
}

function overlappingNotes(voices: Note[][], start: number, end: number): Note[] {
  const out: Note[] = [];
  for (const v of voices)
    for (const n of v) if (n.start < end - EPS && n.start + n.dur > start + EPS) out.push(n);
  return out;
}

/** @internal The chord in force at `beat` (the first chord for a pickup). */
export function chordInfoAt(
  chords: ChordEvent[],
  beat: number,
): { info: ChordInfo | null; symbol: string } {
  let found: ChordEvent | undefined;
  const sorted = [...chords].sort((a, b) => a.start - b.start);
  for (const c of sorted) if (c.start <= beat + EPS) found = c;
  if (!found && sorted.length) found = sorted[0]; // pickup before the first chord
  if (!found) return { info: null, symbol: '' };
  const info = parseChord(found.symbol);
  return { info: info.valid ? info : null, symbol: found.symbol };
}

/** @internal A strong beat or a long note (≥ 1 beat). */
export function isImportant(start: number, dur: number, meter: [number, number]): boolean {
  return metricWeight(start, meter) >= 1 || dur >= 1 - EPS;
}

/** Spans where the melody sounds, merging gaps shorter than `mergeGap` beats. */
export function activeSpans(melody: Note[], mergeGap: number): { start: number; end: number }[] {
  const sorted = [...melody].sort((a, b) => a.start - b.start);
  const spans: { start: number; end: number }[] = [];
  for (const n of sorted) {
    const last = spans[spans.length - 1];
    if (last && n.start - last.end < mergeGap - EPS) last.end = Math.max(last.end, n.start + n.dur);
    else spans.push({ start: n.start, end: n.start + n.dur });
  }
  return spans;
}

/** @internal One event per melody note (the rhythm of the parallel lines and the trio). */
export function noteEvents(input: EngineInput, melody: Note[]): Event[] {
  const voices = [melody, ...(input.otherVoices ?? [])];
  const sorted = [...melody].sort((a, b) => a.start - b.start);
  return sorted.map((n, i) => {
    const { info, symbol } = chordInfoAt(input.chords, n.start);
    const prevEnd = i > 0 ? sorted[i - 1].start + sorted[i - 1].dur : -Infinity;
    const next = sorted[i + 1];
    const gapAfter = next ? next.start - (n.start + n.dur) : Infinity;
    return {
      start: n.start,
      dur: n.dur,
      mel: n,
      overlapping: overlappingNotes(voices, n.start, n.start + n.dur),
      chord: info,
      chordSymbol: symbol,
      important: isImportant(n.start, n.dur, input.meter),
      gapBefore: i === 0 ? Infinity : n.start - prevEnd,
      last: gapAfter >= 1 - EPS || !next,
    };
  });
}

function spanEvents(
  input: EngineInput,
  melody: Note[],
  mode: 'chord' | 'strong' | 'span',
  mergeGap: number,
): Event[] {
  const voices = [melody, ...(input.otherVoices ?? [])];
  const spans = activeSpans(melody, mergeGap);
  const bar = barBeats(input.meter);
  const strongStep = input.meter[0] === 4 && input.meter[1] === 4 ? bar / 2 : bar;
  const events: Event[] = [];
  let prevEnd = -Infinity;
  for (const span of spans) {
    let pieces: { start: number; end: number }[];
    if (mode === 'span') {
      pieces = [span];
      // Split very long drones (> 4 bars) at bar lines near the middle for breath.
      const maxLen = bar * 4;
      if (span.end - span.start > maxLen + EPS) {
        pieces = [];
        let s = span.start;
        while (span.end - s > maxLen + EPS) {
          const cut = Math.ceil((s + maxLen * 0.75) / bar) * bar;
          pieces.push({ start: s, end: Math.min(cut, span.end) });
          s = cut;
        }
        if (span.end - s > EPS) pieces.push({ start: s, end: span.end });
      }
    } else {
      const segs = chordSegments(
        input.chords.length ? input.chords : [{ start: 0, symbol: '' }],
        span,
      );
      pieces = [];
      for (const seg of segs) {
        if (mode === 'strong') {
          let s = seg.start;
          while (seg.end - s > EPS) {
            const nextStrong = (Math.floor((s + EPS) / strongStep) + 1) * strongStep;
            // Also re-articulate at a long melody note (≥ 1 beat), so the line can step
            // away from a unison instead of leaping.
            const longNote = melody.find(
              (n) => n.start > s + EPS && n.start < nextStrong - EPS && n.dur >= 1 - EPS,
            );
            const e = Math.min(seg.end, nextStrong, longNote ? longNote.start : Infinity);
            // Merge fragments shorter than a beat into the previous piece.
            if (
              e - s < 1 - EPS &&
              pieces.length &&
              Math.abs(pieces[pieces.length - 1].end - s) < EPS &&
              seg.start !== s
            ) {
              pieces[pieces.length - 1].end = e;
            } else pieces.push({ start: s, end: e });
            s = e;
          }
        } else pieces.push({ start: seg.start, end: seg.end });
      }
    }
    pieces.forEach((p, i) => {
      const { info, symbol } = chordInfoAt(input.chords, p.start + EPS);
      events.push({
        start: p.start,
        dur: p.end - p.start,
        mel: melodyAt(melody, p.start) ?? melodyAt(melody, p.start + 0.25),
        overlapping: overlappingNotes(voices, p.start, p.end),
        chord: info,
        chordSymbol: symbol,
        important: true,
        gapBefore: i === 0 ? p.start - prevEnd : 0,
        last: i === pieces.length - 1,
      });
    });
    prevEnd = span.end;
  }
  return events;
}

// ---------------------------------------------------------------- costs

const LEAP_COST = [0, 0.1, 0.15, 0.6, 0.7, 1.2, 14, 1.8, 3, 3.5, 10, 10, 5]; // tritone ≈ forbidden

function leapCost(
  a: Midi,
  b: Midi,
  key: KeyInfo,
  chordA?: ChordInfo | null,
  chordB?: ChordInfo | null,
): number {
  const d = Math.abs(a - b);
  let c = d <= 12 ? LEAP_COST[d] : 15 + d;
  if (isAugmentedSecond(a, b, key, chordA, chordB)) c += 6;
  return c;
}

/** Three semitones written as one letter step (F→G♯), by the notes' spelling. */
function isAugmentedSecond(
  a: Midi,
  b: Midi,
  key: KeyInfo,
  chordA?: ChordInfo | null,
  chordB?: ChordInfo | null,
): boolean {
  return (
    Math.abs(a - b) === 3 &&
    Math.abs(letterDistance(a, b, key, chordA ?? undefined, chordB ?? undefined)) === 1
  );
}

function sideOk(
  pitch: Midi,
  ev: Event,
  placement: Placement,
  offset: number,
  allowUnison: boolean,
): boolean {
  for (const m of ev.overlapping) {
    const mp = m.pitch + offset;
    if (placement === 'boven' ? pitch < mp : pitch > mp) return false;
    if (pitch === mp && !allowUnison) return false;
  }
  return true;
}

function consonanceCost(pitch: Midi, ev: Event): number {
  let cost = 0;
  for (const m of ev.overlapping) {
    // The sounding interval with the real melody (the line may be octave-shifted).
    const iv = mod12(Math.abs(m.pitch - pitch));
    const important = isImportantNote(m, ev);
    if ([3, 4, 8, 9].includes(iv)) continue;
    if (iv === 7) cost += 0.2;
    else if (iv === 0) cost += important ? 5 : 1;
    else if (iv === 5) cost += important ? 1.5 : 0.3;
    else cost += important ? 4 : 0.3;
  }
  return cost;
}

/** Drones and roots: singing the melody's own pitch makes the second voice vanish. */
function unisonCost(pitch: Midi, ev: Event): number {
  let c = 0;
  for (const m of ev.overlapping) if (m.pitch === pitch) c += isImportantNote(m, ev) ? 2 : 0.6;
  return c;
}

function isImportantNote(m: Note, ev: Event): boolean {
  return Math.abs(m.start - ev.start) < EPS || m.dur >= 1 - EPS;
}

function tessituraCost(pitch: Midi, range: VoiceRange): number {
  const center = (range.lowest + range.highest) / 2;
  let c = 0.03 * Math.abs(pitch - center);
  if (pitch < range.lowest + 2 || pitch > range.highest - 2) c += 0.4;
  return c;
}

/** Tolerant at the edge: one or two semitones outside cost little, further out a lot. */
export function outCost(semis: number): number {
  return semis <= 0 ? 0 : semis <= 2 ? semis : 2 + 12 * (semis - 2);
}

function rangePenalty(pitch: Midi, range: VoiceRange): number {
  const out = semitonesOut(pitch, range);
  return out <= 0 ? 0 : out <= 2 ? 1.5 * out : 3 + 15 * (out - 2);
}

function semitonesOut(pitch: Midi, range: VoiceRange): number {
  return pitch < range.lowest
    ? range.lowest - pitch
    : pitch > range.highest
      ? pitch - range.highest
      : 0;
}

function chordName(ev: Event, key: KeyInfo): string {
  return ev.chordSymbol
    ? ev.chordSymbol.replace(/#/g, '♯').replace(/(?<=[A-G])b/g, '♭')
    : pcName(key.tonic, key.flats);
}

// ---------------------------------------------------------------- Viterbi

/** @internal */
export interface Solved {
  notes: HarmonyNote[];
  cost: number;
  outOfRange: number;
  semisOut: number;
  outCost: number;
  maxOut: number;
  melDist: number;
  wide: number; // notes taken an octave wider (local octave changes)
}

/**
 * The pitch window of one trio voice at one event (D33). `lo` and `hi` are the
 * nearest known voices below and above it (−∞/+∞ when there is none): the voice
 * stays strictly between them and may only equal one of them when `equalOk`
 * (the end of a phrase). `min`/`max` are further inclusive bounds, e.g. at most
 * an octave from a neighbour.
 */
export interface TrioBand {
  lo: Midi;
  hi: Midi;
  equalOk: boolean;
  min?: Midi;
  max?: Midi;
}

/**
 * Trio mode of `solve` (D33): the line is solved against fixed voices instead of
 * against the melody alone. Without it `solve` behaves exactly as for the duet.
 */
export interface TrioSolve {
  /** Real pitch of each fixed voice per event (null = silent); voices[0] is the melody. */
  voices: (Midi | null)[][];
  /** Index in `voices` of the voice that forms the outer pair with this line. */
  outer?: number;
  /** The allowed window per event; replaces the side check of the duet. */
  band: (t: number) => TrioBand;
  /** Extra cost of a pitch at an event (chord completeness and the like). */
  nodeCost?: (t: number, p: Midi) => number;
}

/** Consecutive unisons, octaves or fifths between two trio voices: never wanted. */
export const TRIO_PARALLEL_COST = 30;

/**
 * The band between the nearest known neighbours: strictly between them (equal
 * only when `equalOk`) and at most `maxGap` semitones from each of them.
 */
export function trioBand(
  below: Midi | null | undefined,
  above: Midi | null | undefined,
  equalOk: boolean,
  maxGap = 12,
): TrioBand {
  const lo = below ?? -Infinity;
  const hi = above ?? Infinity;
  const band: TrioBand = { lo, hi, equalOk };
  if (Number.isFinite(lo)) band.max = lo + maxGap;
  if (Number.isFinite(hi)) band.min = hi - maxGap;
  return band;
}

/** @internal Is `p` inside the band? */
export function inTrioBand(p: Midi, b: TrioBand): boolean {
  if (b.min !== undefined && p < b.min) return false;
  if (b.max !== undefined && p > b.max) return false;
  if (p === b.lo || p === b.hi) return b.equalOk;
  return p > b.lo && p < b.hi;
}

/**
 * @internal The Viterbi search. With `opts.trio` the line is fitted between fixed
 * voices (offset must be 0, `freeSide` is ignored); without it this is the duet search.
 */
export function solve(
  events: Event[],
  cands: CandFn,
  input: EngineInput,
  offset: number,
  opts: { holdBonus: number; freeSide?: boolean; trio?: TrioSolve },
): Solved {
  const trio = opts.trio;
  if (trio && offset !== 0) throw new Error('solve: trio mode works at real pitch (offset 0)');
  // Drones and roots are a bass function: parallel fifths with the melody are fine for them,
  // consecutive unisons and octaves are not (the line would vanish into the melody).
  const checkParallels = !opts.freeSide;
  const { key, range, placement } = input;
  const layers: Cand[][] = events.map((ev, t) => {
    // Drones and roots may sit inside the texture; other lines keep their side.
    // A trio voice keeps to its band between the other voices.
    let cs = trio
      ? cands(ev, offset).filter((c) => inTrioBand(c.pitch, trio.band(t)))
      : opts.freeSide
        ? cands(ev, offset)
        : cands(ev, offset).filter((c) => sideOk(c.pitch, ev, placement, offset, ev.last));
    if (!cs.length) cs = cands(ev, offset).map((c) => ({ ...c, cost: c.cost + 25 }));
    // Dedupe by pitch keeping the cheapest.
    const byPitch = new Map<number, Cand>();
    for (const c of cs) {
      const prev = byPitch.get(c.pitch);
      if (!prev || c.cost < prev.cost) byPitch.set(c.pitch, c);
    }
    return [...byPitch.values()].map((c) => ({
      ...c,
      cost:
        c.cost +
        tessituraCost(c.pitch, range) +
        rangePenalty(c.pitch, range) +
        (trio?.nodeCost ? trio.nodeCost(t, c.pitch) : 0),
    }));
  });
  const n = events.length;
  if (!n)
    return {
      notes: [],
      cost: 0,
      outOfRange: 0,
      semisOut: 0,
      outCost: 0,
      maxOut: 0,
      melDist: 0,
      wide: 0,
    };
  const dp: number[][] = layers.map((l) => l.map(() => Infinity));
  const back: number[][] = layers.map((l) => l.map(() => -1));
  layers[0].forEach((c, i) => (dp[0][i] = c.cost));
  for (let t = 1; t < n; t++) {
    const ev = events[t];
    const pev = events[t - 1];
    const phraseBreak = ev.gapBefore >= 1 - EPS;
    const melNow = ev.mel?.pitch;
    const melPrev = pev.mel?.pitch;
    layers[t].forEach((c, i) => {
      let best = Infinity;
      let arg = -1;
      layers[t - 1].forEach((p, j) => {
        if (!Number.isFinite(dp[t - 1][j])) return;
        let edge = leapCost(p.pitch, c.pitch, key, pev.chord, ev.chord) * (phraseBreak ? 0.3 : 1);
        if (!phraseBreak && (c.nct || p.nct) && Math.abs(c.pitch - p.pitch) > 2) edge += 2.5;
        if (trio) {
          if (!phraseBreak)
            edge +=
              trioEdge(trio, t, p.pitch, c.pitch, opts.holdBonus) +
              trioLeapCost(p.pitch, c.pitch, key, pev.chord, ev.chord);
        } else if (!phraseBreak && melNow !== undefined && melPrev !== undefined) {
          const mMove = melNow - melPrev;
          const hMove = c.pitch - p.pitch;
          // Sounding interval classes with the real melody, measured from the lower voice.
          const ivPrev = mod12(Math.abs(melPrev - p.pitch));
          const ivNow = mod12(Math.abs(melNow - c.pitch));
          if (mMove !== 0 && hMove !== 0 && ivPrev === ivNow) {
            if (ivNow === 0) edge += 9; // consecutive unisons/octaves
            if (ivNow === 7 && checkParallels) edge += 8; // consecutive fifths
          }
        }
        if (
          !trio &&
          checkParallels &&
          !phraseBreak &&
          melNow !== undefined &&
          melPrev !== undefined
        ) {
          const mMove = melNow - melPrev;
          const hMove = c.pitch - p.pitch;
          const ivNow = mod12(Math.abs(melNow - c.pitch));
          if (
            mMove !== 0 &&
            hMove !== 0 &&
            Math.sign(mMove) === Math.sign(hMove) &&
            (ivNow === 0 || ivNow === 7)
          )
            edge += 1; // hidden perfect interval
          if (mMove !== 0 && hMove !== 0 && Math.sign(mMove) !== Math.sign(hMove)) edge -= 0.2;
          if (mMove !== 0 && hMove === 0) edge -= opts.holdBonus;
        }
        const v = dp[t - 1][j] + edge;
        if (v < best) {
          best = v;
          arg = j;
        }
      });
      dp[t][i] = best + c.cost;
      back[t][i] = arg;
    });
  }
  let bi = 0;
  dp[n - 1].forEach((v, i) => {
    if (v < dp[n - 1][bi]) bi = i;
  });
  const total = dp[n - 1][bi];
  const picks: Cand[] = new Array(n);
  for (let t = n - 1; t >= 0; t--) {
    picks[t] = layers[t][bi];
    bi = back[t][bi];
  }
  let outOfRange = 0;
  let semisOut = 0;
  let outCostSum = 0;
  let maxOut = 0;
  let melDist = 0;
  let melCount = 0;
  const notes: HarmonyNote[] = picks.map((c, t) => {
    const out = c.pitch < range.lowest || c.pitch > range.highest;
    if (out) outOfRange++;
    semisOut += semitonesOut(c.pitch, range);
    outCostSum += outCost(semitonesOut(c.pitch, range));
    maxOut = Math.max(maxOut, semitonesOut(c.pitch, range));
    if (events[t].mel) {
      melDist += Math.abs(events[t].mel!.pitch - c.pitch);
      melCount++;
    }
    return {
      pitch: c.pitch,
      start: events[t].start,
      dur: events[t].dur,
      lyric:
        events[t].mel && Math.abs(events[t].mel!.start - events[t].start) < EPS
          ? events[t].mel!.lyric
          : undefined,
      why: c.why,
    };
  });
  return {
    notes,
    cost: total,
    outOfRange,
    semisOut,
    outCost: outCostSum,
    maxOut,
    melDist: melCount ? melDist / melCount : 0,
    wide: picks.filter((c) => c.wide).length,
  };
}

/**
 * Voice-leading cost of one step of a trio voice (prev → now) against every fixed
 * voice: consecutive unisons, octaves or fifths cost TRIO_PARALLEL_COST; contrary
 * motion and holding while the melody moves are rewarded against the melody only;
 * a hidden fifth or octave counts against the outer pair only.
 */
function trioEdge(trio: TrioSolve, t: number, prev: Midi, now: Midi, holdBonus: number): number {
  let edge = 0;
  const hMove = now - prev;
  trio.voices.forEach((v, k) => {
    const vPrev = v[t - 1];
    const vNow = v[t];
    if (vPrev === null || vPrev === undefined || vNow === null || vNow === undefined) return;
    const vMove = vNow - vPrev;
    // Sounding interval classes, measured from the lower voice.
    const ivPrev = mod12(Math.abs(vPrev - prev));
    const ivNow = mod12(Math.abs(vNow - now));
    if (vMove !== 0 && hMove !== 0 && ivPrev === ivNow && (ivNow === 0 || ivNow === 7))
      edge += TRIO_PARALLEL_COST;
    if (k === 0) {
      if (vMove !== 0 && hMove !== 0 && Math.sign(vMove) !== Math.sign(hMove)) edge -= 0.2;
      if (vMove !== 0 && hMove === 0) edge -= holdBonus;
    }
    if (
      k === trio.outer &&
      vMove !== 0 &&
      hMove !== 0 &&
      Math.sign(vMove) === Math.sign(hMove) &&
      (ivNow === 0 || ivNow === 7)
    )
      edge += 1; // hidden perfect interval in the outer pair
  });
  return edge;
}

/**
 * @internal A leap that validateLine calls a `fout` within a phrase (a tritone, an augmented
 * second, wider than a sixth but not an octave) costs a trio voice as much as a
 * parallel (D33): the trio gate rejects it, so the search must never trade it for
 * a fuller chord. On top of the leap cost the duet search already adds.
 */
export function trioLeapCost(
  a: Midi,
  b: Midi,
  key: KeyInfo,
  chordA?: ChordInfo | null,
  chordB?: ChordInfo | null,
): number {
  const d = Math.abs(a - b);
  return d === 6 || (d > 9 && d !== 12) || isAugmentedSecond(a, b, key, chordA, chordB)
    ? TRIO_PARALLEL_COST
    : 0;
}

/**
 * Try whole-line octave positions; keep the one that fits the range best,
 * weighing how far notes fall outside the range, how far the line drifts from
 * the melody (two octaves apart no longer sounds like one duet) and the shift.
 */
function solveBestOffset(
  events: Event[],
  cands: CandFn,
  input: EngineInput,
  opts: { holdBonus: number; offsets?: number[]; freeSide?: boolean },
): Solved & { offset: number } {
  const offsets = opts.offsets ?? [0, -12, 12, -24, 24];
  const solved = offsets.map((off) => ({ off, s: solve(events, cands, input, off, opts) }));
  // Leaving the tolerance band (more than two semitones out) is never chosen when avoidable.
  const inBand = solved.filter(({ s }) => s.maxOut <= 2);
  let best: (Solved & { offset: number; sel: number }) | null = null;
  for (const { off, s } of inBand.length ? inBand : solved) {
    // Moving a line to the other side of the melody changes what it is: prefer not to.
    const flipped =
      !opts.freeSide &&
      s.notes.length > 0 &&
      effectivePlacement(s.notes, input.melody, input.placement) !== input.placement;
    const sel =
      s.outCost +
      Math.max(0, s.melDist - 12) * 2.5 +
      (Math.abs(off) / 12) * 2 +
      (flipped ? 4 : 0) +
      // A line made of local octave changes is really a shifted line: then shift it openly.
      s.wide * 1 +
      s.cost * 0.02;
    if (!best || sel < best.sel) best = { ...s, offset: off, sel };
  }
  return best!;
}

// ---------------------------------------------------------------- candidates

function diatonicLabel(realMel: Midi, pitch: Midi): string {
  const d = pitch - realMel;
  if (d === 0) return 'unisono';
  return `${intervalName(Math.abs(d))} ${d > 0 ? 'boven' : 'onder'}`;
}

/** @internal Chord tones between lo and hi (tonic triad when no chord is known). */
export function chordToneCands(ev: Event, lo: Midi, hi: Midi, key: KeyInfo): Cand[] {
  if (!ev.chord) {
    // No chords known: use tonic triad tones as harmonic frame.
    const pcs = [key.scale[0], key.scale[2], key.scale[4]];
    const out: Cand[] = [];
    for (let p = lo; p <= hi; p++)
      if (pcs.includes(mod12(p))) out.push({ pitch: p, cost: 0.5, why: 'akkoordtoon' });
    return out;
  }
  const out: Cand[] = [];
  for (let p = lo; p <= hi; p++) {
    if (!ev.chord.pcs.includes(mod12(p))) continue;
    const fn = chordToneFunction(p, ev.chord) ?? 'akkoordtoon';
    // Sevenths and added tones are fine but slightly less stable.
    const extra = fn === 'septiem' || fn === 'noon' || fn === 'sext' ? 0.6 : 0;
    out.push({
      pitch: p,
      cost: extra,
      why: `${fn} van ${ev.chordSymbol ? chordName(ev, key) : ''}`.trim(),
    });
  }
  return out;
}

/** @internal Parallel line: a diatonic interval, with chord-tone alternatives on strong notes. */
export function parallelCands(
  steps: number, // scale steps: +2 third above, −2 third below, −5 sixth below
  side: Placement,
  preferred: number[], // interval preferences in semitones, best first
  input: EngineInput,
): CandFn {
  const { key } = input;
  return (ev, offset) => {
    if (!ev.mel) return [];
    const mel = ev.mel.pitch + offset;
    const real = ev.mel.pitch;
    const out: Cand[] = [];
    const prim = diatonicShift(mel, steps, key, ev.chord ?? undefined);
    const primIsChordTone = ev.chord ? ev.chord.pcs.includes(mod12(prim)) : true;
    let primCost = 0;
    if (ev.important && !primIsChordTone) primCost += ev.last ? 8 : 5;
    else if (!primIsChordTone) primCost += 0.2;
    if (!inScale(prim, key) && !primIsChordTone) primCost += 3;
    out.push({
      pitch: prim,
      cost: primCost,
      nct: !primIsChordTone && !!ev.chord,
      why:
        primIsChordTone || !ev.chord
          ? diatonicLabel(real, prim)
          : `doorgangsnoot (${diatonicLabel(real, prim)})`,
    });
    // Alternatives: chord tones within a sixth on the correct side, and the same
    // an octave further away (a tenth instead of a third): a local octave change
    // that keeps the line inside the range.
    const windows: [number, number, number][] =
      side === 'boven'
        ? [
            [mel + 1, mel + 9, 0],
            [mel + 13, mel + 21, 12],
          ]
        : [
            [mel - 9, mel - 1, 0],
            [mel - 21, mel - 13, 12],
          ];
    for (const [lo, hi, extra] of windows) {
      for (const c of chordToneCands(ev, lo, hi, key)) {
        const d = Math.abs(c.pitch - mel) - extra;
        const rank = preferred.indexOf(d);
        let cost = rank >= 0 ? 1 + rank * 0.6 : 3.5;
        if (d === 5) cost += 1.2;
        if (d <= 2) cost += 2.5;
        if (!inScale(c.pitch, key)) cost += 0.8;
        if (extra) cost += 2.5;
        if (c.pitch === prim) continue;
        // The wider alternative stays on the side of the real melody where the line sounds.
        if (extra && Math.sign(c.pitch - real) !== Math.sign(prim - real)) continue;
        out.push({
          pitch: c.pitch,
          cost: cost + c.cost,
          wide: extra > 0,
          why: `${c.why} · ${diatonicLabel(real, c.pitch)}`,
        });
      }
    }
    return out;
  };
}

// ---------------------------------------------------------------- public API

/**
 * @internal A non-chord tone is a "doorgangsnoot" only when it is approached and
 * left by step on a light beat; otherwise it is called what it is: a "vreemde toon".
 */
export function relabelForeignTones(notes: HarmonyNote[], meter: [number, number]): void {
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  sorted.forEach((n, i) => {
    if (!n.why?.startsWith('doorgangsnoot')) return;
    const prev = sorted[i - 1];
    const next = sorted[i + 1];
    const stepIn = !!prev && Math.abs(n.pitch - prev.pitch) <= 2;
    const stepOut = !next || Math.abs(next.pitch - n.pitch) <= 2;
    if (!stepIn || !stepOut || isImportant(n.start, n.dur, meter))
      n.why = n.why.replace('doorgangsnoot', 'vreemde toon');
  });
}

/**
 * The interval family a line mostly keeps against the melody ('terts', 'sext',
 * 'kwint' …), weighted by duration; undefined when no family dominates.
 */
export function dominantIntervalFamily(notes: Note[], melody: Note[]): string | undefined {
  const r = intervalFamilyShare(notes, melody);
  return r.share >= 0.5 ? r.fam : undefined;
}

/** The most frequent interval family against the melody and its share of the duration. */
export function intervalFamilyShare(
  notes: Note[],
  melody: Note[],
): { fam?: string; share: number } {
  const weight = new Map<string, number>();
  let total = 0;
  for (const n of notes) {
    const m = melodyAt(melody, n.start);
    if (!m) continue;
    const fam = intervalFamily(Math.abs(n.pitch - m.pitch) % 12);
    weight.set(fam, (weight.get(fam) ?? 0) + n.dur);
    total += n.dur;
  }
  let best: string | undefined;
  let bestW = 0;
  for (const [fam, w] of weight) if (w > bestW) [best, bestW] = [fam, w];
  return { fam: best, share: total ? bestW / total : 0 };
}

/** Above or below the melody, by majority of simultaneous notes. */
export function effectivePlacement(notes: Note[], melody: Note[], fallback: Placement): Placement {
  let above = 0;
  let below = 0;
  for (const n of notes) {
    const m = melodyAt(melody, n.start);
    if (!m) continue;
    if (n.pitch > m.pitch) above++;
    else if (n.pitch < m.pitch) below++;
  }
  if (above === below) return fallback;
  return above > below ? 'boven' : 'onder';
}

export interface GenerateOptions {
  style?: StyleId;
}

function restrictToSections(
  melody: Note[],
  sections: Section[] | undefined,
  style: StyleId | undefined,
): Note[] {
  if (!sections?.length || !style) return melody;
  let keep: Section[] = sections;
  if (style === 'folk-boven') {
    const chorus = sections.filter((s) => /refrein|chorus|refrain/i.test(s.label) || s.together);
    if (chorus.length) keep = chorus;
  } else if (style === 'duet-parallel' || style === 'pop-backing') {
    const together = sections.filter((s) => s.together !== false);
    if (together.length && together.length < sections.length) keep = together;
  }
  return melody.filter((n) => keep.some((s) => n.start >= s.start - EPS && n.start < s.end - EPS));
}

export function generateLine(
  kind: HarmonyKind,
  input: EngineInput,
  opts: GenerateOptions = {},
): HarmonyLine {
  const { key, range } = input;
  const melody = restrictToSections(input.melody, input.sections, opts.style).filter(
    (n) => n.dur > EPS,
  );
  const remarks: string[] = [];
  let notes: HarmonyNote[] = [];
  let placement: Placement = input.placement;
  let octaveShift = 0;
  let explain: string | undefined;

  const finish = (solved: Solved & { offset: number }, natural: number) => {
    octaveShift = solved.offset - natural;
    if (solved.offset !== natural) {
      const diff = solved.offset - natural;
      remarks.push(
        diff < 0
          ? `${Math.abs(diff) === 12 ? 'Een octaaf' : 'Twee octaven'} lager gelegd, zodat hij in je bereik ligt.`
          : `${diff === 12 ? 'Een octaaf' : 'Twee octaven'} hoger gelegd, zodat hij in je bereik ligt.`,
      );
    }
    if (solved.outOfRange > 0) {
      const near = solved.semisOut <= solved.outOfRange * 2;
      remarks.push(
        `${solved.outOfRange} ${solved.outOfRange === 1 ? 'noot ligt' : 'noten liggen'} ${near ? 'net' : ''} buiten je bereik${near ? '; een lagere of hogere toonsoort maakt het makkelijker' : ''}.`.replace(
          '  ',
          ' ',
        ),
      );
    }
    return solved.notes;
  };

  switch (kind) {
    case 'unisono':
    case 'octaaf': {
      const offsets = kind === 'unisono' ? [0] : [-12, 12, -24, 24];
      let best: { notes: HarmonyNote[]; out: number; off: number } | null = null;
      for (const off of offsets) {
        const ns = melody.map((n) => ({
          ...n,
          pitch: n.pitch + off,
          why: off === 0 ? 'unisono' : `octaaf ${off < 0 ? 'lager' : 'hoger'}`,
        }));
        const out = ns.filter((n) => n.pitch < range.lowest || n.pitch > range.highest).length;
        if (!best || out < best.out) best = { notes: ns, out, off };
      }
      notes = best!.notes;
      if (best!.out) remarks.push(`${best!.out} noten liggen buiten je bereik.`);
      placement = best!.off <= 0 ? 'onder' : 'boven';
      break;
    }
    case 'bordun': {
      const events = spanEvents(input, melody, 'span', 2);
      const cands: CandFn = (ev) => {
        const out: Cand[] = [];
        for (let p = range.lowest - 24; p <= range.highest + 24; p++) {
          // Preferably below the melody and never on the melody's own pitch.
          const place = (ev.overlapping.some((m) => p > m.pitch) ? 3 : 0) + unisonCost(p, ev);
          if (mod12(p) === key.tonic)
            out.push({
              pitch: p,
              cost: place,
              why: `bordun op de grondtoon (${pcName(key.tonic, key.flats)})`,
            });
          if (mod12(p) === key.scale[4])
            out.push({
              pitch: p,
              cost: 2 + place,
              why: `bordun op de kwint (${pcName(key.scale[4], key.flats)})`,
            });
        }
        return out;
      };
      const solved = solveBestOffset(events, cands, input, {
        holdBonus: 0,
        offsets: [0],
        freeSide: true,
      });
      notes = finish({ ...solved }, 0);
      const fifths = notes.filter((n) => n.why?.includes('op de kwint')).length;
      if (fifths)
        explain =
          fifths === notes.length
            ? 'Eén lange toon: de kwint van het lied. De grondtoon past hier niet goed in je bereik.'
            : 'Eén lange toon: de grondtoon van het lied, en de kwint waar de grondtoon niet goed ligt.';
      break;
    }
    case 'grondtonen': {
      const events = spanEvents(input, melody, 'chord', 0.75);
      const cands: CandFn = (ev) => {
        const root = ev.chord ? ev.chord.root : key.tonic;
        const out: Cand[] = [];
        for (let p = range.lowest - 24; p <= range.highest + 24; p++)
          if (mod12(p) === root)
            out.push({
              pitch: p,
              // A root above the melody is possible (inside the texture) but not preferred.
              cost: (ev.overlapping.some((m) => p > m.pitch) ? 2.5 : 0) + unisonCost(p, ev),
              why: `grondtoon van ${chordName(ev, key)}`,
            });
        return out;
      };
      const solved = solveBestOffset(events, cands, input, {
        holdBonus: 0,
        offsets: [0],
        freeSide: true,
      });
      notes = finish(solved, 0);
      break;
    }
    case 'terts-boven': {
      placement = 'boven';
      const events = noteEvents(input, melody);
      const cands = parallelCands(2, 'boven', [3, 4, 9, 8, 7], input);
      const solved = solveBestOffset(
        events,
        cands,
        { ...input, placement: 'boven' },
        { holdBonus: 0.05 },
      );
      notes = finish(solved, 0);
      break;
    }
    case 'terts-onder': {
      placement = 'onder';
      const events = noteEvents(input, melody);
      const cands = parallelCands(-2, 'onder', [3, 4, 8, 9, 7], input);
      const solved = solveBestOffset(
        events,
        cands,
        { ...input, placement: 'onder' },
        { holdBonus: 0.05 },
      );
      notes = finish(solved, 0);
      break;
    }
    case 'sext-onder': {
      placement = 'onder';
      const events = noteEvents(input, melody);
      const cands = parallelCands(-5, 'onder', [9, 8, 3, 4, 7], input);
      const solved = solveBestOffset(
        events,
        cands,
        { ...input, placement: 'onder' },
        { holdBonus: 0.05 },
      );
      notes = finish(solved, 0);
      break;
    }
    case 'akkoordtonen': {
      const long = opts.style === 'pop-backing';
      let events = spanEvents(input, melody, long ? 'chord' : 'strong', 0.75);
      // Events where no chord tone fits on the right side fall back to note-by-note events.
      const fine = noteEvents(input, melody);
      const side = input.placement;
      const fits = (ev: Event) => {
        const lo = range.lowest - 24;
        const hi = range.highest + 24;
        return [0, -12, 12].some((off) =>
          chordToneCands(ev, lo, hi, key).some((c) => sideOk(c.pitch, ev, side, off, false)),
        );
      };
      events = events.flatMap((ev) =>
        fits(ev)
          ? [ev]
          : fine.filter((f) => f.start >= ev.start - EPS && f.start < ev.start + ev.dur - EPS),
      );
      const close = opts.style === 'close';
      const cands: CandFn = (ev, offset) => {
        const lo = range.lowest - 24;
        const hi = range.highest + 24;
        return chordToneCands(ev, lo, hi, key).map((c) => {
          let cost = c.cost + consonanceCost(c.pitch, ev);
          if (ev.mel) {
            const d = Math.abs(ev.mel.pitch + offset - c.pitch);
            if (d > 12) cost += 1.5 + 0.2 * (d - 12);
            if (close && (d < 3 || d > 9)) cost += 2;
            if ([3, 4, 8, 9].includes(d)) cost -= 0.2;
          }
          return { ...c, cost };
        });
      };
      const solved = solveBestOffset(events, cands, input, { holdBonus: 0.4 });
      notes = finish(solved, 0);
      break;
    }
    case 'eigen':
      notes = [];
      break;
  }

  if (kind !== 'unisono' && kind !== 'octaaf')
    placement = effectivePlacement(notes, input.melody, placement);
  relabelForeignTones(notes, input.meter);
  const styleSuffix = opts.style ? `:${opts.style}` : '';
  return {
    id: `engine:${kind}${styleSuffix}`,
    kind,
    style: opts.style,
    source: 'engine',
    notes: notes.sort((a, b) => a.start - b.start),
    name: KIND_LABEL[kind],
    placement,
    level: KIND_LEVEL[kind],
    remarks,
    ...(octaveShift ? { octaveShift } : {}),
    ...(explain ? { explain } : {}),
  };
}

/** Above or below the melody, from the singer's range (briefing §19.7). */
export function choosePlacement(melody: Note[], range: VoiceRange, prefer?: Placement): Placement {
  if (!melody.length) return prefer ?? 'onder';
  const pitches = melody.map((n) => n.pitch).sort((a, b) => a - b);
  const median = pitches[Math.floor(pitches.length / 2)];
  const center = (range.lowest + range.highest) / 2;
  const fitAbove = pitches.filter((p) => p + 4 >= range.lowest && p + 4 <= range.highest).length;
  const fitBelow = pitches.filter((p) => p - 4 >= range.lowest && p - 4 <= range.highest).length;
  if (fitAbove > fitBelow * 1.15) return 'boven';
  if (fitBelow > fitAbove * 1.15) return 'onder';
  if (prefer) return prefer;
  return center > median + 1 ? 'boven' : 'onder';
}

export const ENGINE_KINDS: HarmonyKind[] = [
  'bordun',
  'grondtonen',
  'terts-boven',
  'terts-onder',
  'sext-onder',
  'akkoordtonen',
];

export function generateAll(input: EngineInput, style?: StyleId): HarmonyLine[] {
  return ENGINE_KINDS.map((k) =>
    generateLine(k, input, {
      style: k === 'akkoordtonen' || k === 'terts-boven' ? style : undefined,
    }),
  );
}

/** Suggest a transposition (in semitones) that puts the line comfortably in range. */
export function suggestTranspose(
  build: (transpose: number) => EngineInput,
  kind: HarmonyKind,
  style?: StyleId,
): { transpose: number; fit: number } {
  let best = { transpose: 0, fit: -Infinity };
  for (let t = -6; t <= 6; t++) {
    const input = build(t);
    const line = generateLine(kind, input, { style });
    if (!line.notes.length) continue;
    const inRange = line.notes.filter(
      (n) => n.pitch >= input.range.lowest && n.pitch <= input.range.highest,
    ).length;
    const center = (input.range.lowest + input.range.highest) / 2;
    const meanDist =
      line.notes.reduce((s, n) => s + Math.abs(n.pitch - center), 0) / line.notes.length;
    const octaveRemark = line.remarks?.some((r) => r.includes('gelegd')) ? 0.5 : 0;
    const fit =
      inRange / line.notes.length - meanDist * 0.01 - Math.abs(t) * 0.012 - octaveRemark * 0.01;
    if (fit > best.fit + 1e-9) best = { transpose: t, fit };
  }
  return best;
}

// ---------------------------------------------------------------- validation

export interface LineIssue {
  severity: 'fout' | 'waarschuwing';
  rule: string;
  at: number; // beat
  message: string;
}

/**
 * Check a (hand-written or generated) line against the rules of §8. Used by
 * `validate:content` for the built-in songs and by the editor.
 */
export function validateLine(
  line: Pick<HarmonyLine, 'notes' | 'placement' | 'kind'>,
  ctx: {
    melody: Note[];
    chords: ChordEvent[];
    key: KeyInfo;
    meter: [number, number];
    range?: VoiceRange;
  },
): LineIssue[] {
  const issues: LineIssue[] = [];
  const notes = [...line.notes].sort((a, b) => a.start - b.start);
  const melody = ctx.melody;
  const placement = line.placement;
  const end = songEnd({ melody, chords: ctx.chords, sections: [] });
  const isFinal = (n: Note) => {
    if (Math.abs(n.start + n.dur - end) < 1.01 || n === notes[notes.length - 1]) return true;
    const nextMel = melody.find((m) => m.start >= n.start + n.dur - EPS);
    const melNow = melodyAt(melody, n.start);
    return !!melNow && (!nextMel || nextMel.start - (melNow.start + melNow.dur) >= 1 - EPS);
  };
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const over = melody.filter(
      (m) => m.start < n.start + n.dur - EPS && m.start + m.dur > n.start + EPS,
    );
    const at = n.start;
    // Drones and roots may sit inside the texture; other lines keep their side.
    const sided = !['unisono', 'octaaf', 'bordun', 'grondtonen'].includes(line.kind);
    if (placement && sided) {
      for (const m of over) {
        const crossed = placement === 'boven' ? n.pitch < m.pitch : n.pitch > m.pitch;
        // Comparing in the same octave region: lines placed an octave away count by pitch class distance.
        if (crossed) {
          issues.push({
            severity: 'fout',
            rule: 'kruisen',
            at,
            message: `Kruist de melodie op tel ${fmt(at)}.`,
          });
          break;
        }
      }
    }
    if (ctx.range && (n.pitch < ctx.range.lowest || n.pitch > ctx.range.highest)) {
      issues.push({
        severity: 'waarschuwing',
        rule: 'bereik',
        at,
        message: `Buiten het bereik op tel ${fmt(at)}.`,
      });
    }
    const { info } = chordInfoAt(ctx.chords, n.start + EPS);
    const important = isImportant(n.start, n.dur, ctx.meter);
    // A semitone clash with an altered chord tone: F against the F♯ of D7.
    const clash =
      info && line.kind !== 'bordun' && !info.pcs.includes(mod12(n.pitch))
        ? info.spelled.find((name) => {
            const pc = pcFromName(name);
            return (
              pc !== null &&
              name[0].toUpperCase() === spellLetter(n.pitch, ctx.key) &&
              Math.abs(mod12(n.pitch - pc + 6) - 6) === 1
            );
          })
        : undefined;
    if (clash && info) {
      issues.push({
        severity: 'fout',
        rule: 'botsing',
        at,
        message: `Op tel ${fmt(at)} botst ${noteName(n.pitch, ctx.key.flats)} met de ${clash.replace('#', '♯').replace(/(?<=[A-G])b/, '♭')} van ${info.symbol}.`,
      });
    }
    if (info && important && !info.pcs.includes(mod12(n.pitch)) && line.kind !== 'bordun') {
      issues.push({
        severity: 'waarschuwing',
        rule: 'akkoordtoon',
        at,
        message: `Op tel ${fmt(at)} geen akkoordtoon van ${info.symbol} op een zware tel of lange noot.`,
      });
    }
    if (line.kind !== 'unisono' && line.kind !== 'octaaf') {
      for (const m of over) {
        if (
          Math.abs(m.start - n.start) < EPS &&
          mod12(m.pitch - n.pitch) === 0 &&
          important &&
          !isFinal(n)
        ) {
          issues.push({
            severity: 'waarschuwing',
            rule: 'unisono',
            at,
            message: `Unisono of octaaf met de melodie op tel ${fmt(at)}.`,
          });
        }
      }
    }
    if (i > 0) {
      const p = notes[i - 1];
      const leap = Math.abs(n.pitch - p.pitch);
      const contiguous = n.start - (p.start + p.dur) < 1 - EPS;
      if (contiguous) {
        if (leap === 6)
          issues.push({
            severity: 'fout',
            rule: 'overmatig',
            at,
            message: `Tritonussprong op tel ${fmt(at)}.`,
          });
        const prevChord = chordInfoAt(ctx.chords, p.start + EPS).info;
        if (isAugmentedSecond(p.pitch, n.pitch, ctx.key, prevChord, info))
          issues.push({
            severity: 'fout',
            rule: 'overmatig',
            at,
            message: `Overmatige secunde op tel ${fmt(at)}.`,
          });
        if (leap > 9 && leap !== 12)
          issues.push({
            severity: 'fout',
            rule: 'sprong',
            at,
            message: `Sprong groter dan een sext op tel ${fmt(at)}.`,
          });
        if (leap === 12)
          issues.push({
            severity: 'waarschuwing',
            rule: 'sprong',
            at,
            message: `Octaafsprong op tel ${fmt(at)}.`,
          });
        // Consecutive unisons/octaves with the melody.
        const mp = melodyAt(melody, p.start);
        const mn = melodyAt(melody, n.start);
        if (mp && mn && mp !== mn && line.kind !== 'unisono' && line.kind !== 'octaaf') {
          const a = mod12(Math.abs(mp.pitch - p.pitch));
          const b = mod12(Math.abs(mn.pitch - n.pitch));
          if (a === 0 && b === 0 && mp.pitch !== mn.pitch && p.pitch !== n.pitch)
            issues.push({
              // Roots and drones have no other note to choose when the melody sings the root.
              severity: sided ? 'fout' : 'waarschuwing',
              rule: 'parallel',
              at,
              message: `Opeenvolgende unisono's of octaven op tel ${fmt(at)}${sided ? '' : ' (de melodie zingt hier zelf de grondtonen)'}.`,
            });
          if (a === 7 && b === 7 && mp.pitch !== mn.pitch && p.pitch !== n.pitch && sided)
            issues.push({
              severity: 'waarschuwing',
              rule: 'parallel',
              at,
              message: `Opeenvolgende kwinten op tel ${fmt(at)}.`,
            });
        }
      }
      // Non-chord tones on weak beats must be approached and left by step.
      if (info && !important && !info.pcs.includes(mod12(n.pitch)) && line.kind !== 'bordun') {
        const next = notes[i + 1];
        const inStep = Math.abs(n.pitch - p.pitch) <= 2;
        const outStep = !next || Math.abs(next.pitch - n.pitch) <= 2;
        if (!inStep || !outStep)
          issues.push({
            severity: 'waarschuwing',
            rule: 'doorgang',
            at,
            message: `Niet-akkoordtoon op tel ${fmt(at)} niet stapsgewijs.`,
          });
      }
    }
  }
  return issues;
}

/** @internal A beat number as shown in messages ("tel 9", "tel 2.5"). */
export function fmt(beat: number): string {
  return String(Math.round(beat * 100) / 100);
}

export function isBarStart(beat: number, meter: [number, number]): boolean {
  const bar = barBeats(meter);
  return Math.abs(beat / bar - Math.round(beat / bar)) < EPS;
}
