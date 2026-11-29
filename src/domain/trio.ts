/**
 * Driestemmig (D32–D33): a trio of melody and two harmony voices, built as a
 * whole in the singer's register. The melody may sound an octave lower or
 * higher (`melodyShift`) so that all three voices lie around the range.
 *  - Same rhythm for all three voices: one note per melody note.
 *  - Solved in turns with the duet's Viterbi search in trio mode: the seed voice
 *    against the melody, the filling voice against both, then the seed again.
 *  - `validateTrio` is the gate: a voicing with any `fout` is never offered.
 * Pure and deterministic (no randomness; ties go to candidate order). Nothing is
 * stored: a trio is recomputed from the song view (D13).
 */
import {
  chordInfoAt,
  chordToneCands,
  fmt,
  inTrioBand,
  isImportant,
  melodyAt,
  noteEvents,
  outCost,
  parallelCands,
  relabelForeignTones,
  solve,
  trioBand,
  validateLine,
  type CandFn,
  type EngineInput,
  type Event,
  type LineIssue,
  type TrioBand,
  type VoiceRange,
} from './harmony';
import { presetStyle, type SongView } from './songview';
import {
  barBeats,
  chordDisplay,
  chordToneFunction,
  inScale,
  intervalFamily,
  intervalName,
  mod12,
  parseKey,
  pcName,
  transposeChordSymbol,
  transposeKey,
  type ChordInfo,
  type KeyInfo,
} from './theory';
import { songEnd, transposeNotes } from './timeline';
import type {
  ChordEvent,
  HarmonyLine,
  HarmonyNote,
  Midi,
  Note,
  Placement,
  Section,
  Song,
  StyleId,
  TrioPart,
  TrioVoicing,
} from './types';

const EPS = 1e-6;

// ---------------------------------------------------------------- voicings

export interface VoicingSpec {
  /** Card heading after "Driestemmig · ". */
  label: string;
  /** Short name in running text: "Driestemmig {short} · jij: …". */
  short: string;
  explain: string;
  /** The parts from high to low. */
  order: [TrioPart, TrioPart, TrioPart];
  /** Solved first; the anchor voice when you sing the melody. */
  seed: 'hoog' | 'laag';
  /** Diatonic steps from the melody and interval preferences (semitones), best first. */
  seedSteps: number;
  seedPrefs: number[];
  fillSteps: number;
  fillPrefs: number[];
  /** Nominal span of the harmony voices around the melody (semitones), for the prefilter. */
  spread: [number, number];
  /** Close harmony: the lowest voice at most an octave below the melody. */
  withinOctave?: boolean;
  /**
   * Gospel: a small preference for the root in the lowest voice. It does not make
   * a root bass (about 45% of the important events), so the copy does not claim one.
   */
  rootBass?: boolean;
  /** Preset styles of the song that point at this voicing. */
  presets: StyleId[];
}

/**
 * The four voicings (D32). Without chords the default intervals always form a
 * triad with no fifth or octave in any pair: close and folk give 6/4 chords,
 * gospel and boven 6/3 chords.
 */
export const VOICINGS: Record<TrioVoicing, VoicingSpec> = {
  close: {
    label: 'Close harmony',
    short: 'close harmony',
    explain: 'De drie stemmen dicht op elkaar, binnen een octaaf. De melodie ligt bovenop.',
    order: ['melodie', 'hoog', 'laag'],
    seed: 'hoog',
    seedSteps: -2,
    seedPrefs: [3, 4, 8, 9],
    fillSteps: -5,
    fillPrefs: [8, 9, 5],
    spread: [-9, -3],
    withinOctave: true,
    presets: ['close', 'duet-parallel'],
  },
  folk: {
    label: 'Folk',
    short: 'folk',
    explain: 'De melodie in het midden, een stem erboven en een eronder.',
    order: ['hoog', 'melodie', 'laag'],
    seed: 'hoog',
    seedSteps: 2,
    seedPrefs: [3, 4, 9, 8],
    fillSteps: -3,
    fillPrefs: [5, 8, 9],
    spread: [-6, 4],
    presets: ['folk-boven'],
  },
  gospel: {
    label: 'Gospel',
    short: 'gospel',
    explain: 'Beide stemmen onder de melodie; de onderste mag meer dan een octaaf lager liggen.',
    order: ['melodie', 'hoog', 'laag'],
    seed: 'hoog',
    seedSteps: -2,
    seedPrefs: [3, 4, 5],
    fillSteps: -5,
    fillPrefs: [8, 9, 5],
    spread: [-12, -3],
    rootBass: true,
    presets: ['pop-backing'],
  },
  boven: {
    label: 'Twee stemmen boven',
    short: 'twee boven',
    explain: 'Beide stemmen boven de melodie; de melodie ligt onderop.',
    order: ['hoog', 'laag', 'melodie'],
    seed: 'laag',
    seedSteps: 2,
    seedPrefs: [3, 4, 9, 8],
    fillSteps: 5,
    fillPrefs: [8, 9],
    spread: [3, 9],
    presets: [],
  },
};

/** The fixed order used as the last tie-break. */
export const VOICING_ORDER: TrioVoicing[] = ['close', 'folk', 'gospel', 'boven'];

/** Voices are named after their position (in the spirit of D18). */
export const PART_NAME: Record<TrioVoicing, Record<TrioPart, string>> = {
  close: { melodie: 'Melodie', hoog: 'Middenstem', laag: 'Onderstem' },
  folk: { melodie: 'Melodie', hoog: 'Bovenstem', laag: 'Onderstem' },
  gospel: { melodie: 'Melodie', hoog: 'Middenstem', laag: 'Onderstem' },
  boven: { melodie: 'Melodie', hoog: 'Bovenstem', laag: 'Middenstem' },
};

export const TRIO_SHIFTS = [0, -12, 12] as const;
export type MelodyShift = (typeof TRIO_SHIFTS)[number];

/**
 * A voicing is rejected below this share of complete chords. Measured in step 6
 * (both songs × 7 profiles × transpositions −6..+6): every offered trio has at
 * least 0.909. The error-free voicings below it (0.59–0.74) are all close harmony
 * at a shift where the melody lies far outside the range: its stems are pinned at
 * the edge of the range, with doubled thirds and lost roots.
 */
export const MIN_COMPLETE_SHARE = 0.8;

/** The prefilter skips a combination whose nominal span lies further out than this. */
const PREFILTER_OUT = 5;

export interface Trio {
  id: `trio:${TrioVoicing}`;
  voicing: TrioVoicing;
  melodyShift: MelodyShift;
  order: [TrioPart, TrioPart, TrioPart]; // high → low
  seed: 'hoog' | 'laag'; // solved first; the anchor voice when you sing the melody
  /** id trio:<v>:<p>, source 'engine', level 4; melodie kind 'unisono', stems 'akkoordtonen'. */
  parts: Record<TrioPart, HarmonyLine>;
  /** The (shifted) melody lies within two semitones of the range. */
  melodyFits: boolean;
  /** `fout` issues of validateTrio; always empty for an offered trio. */
  errors: LineIssue[];
  warnings: LineIssue[];
  completeShare: number;
}

export interface TrioChoice {
  chosen: Trio | null;
  /** The best shift per voicing, best first, without duplicates; `chosen` is the first. */
  fitting: Trio[];
  reason?: 'geen-melodie' | 'opwarmer' | 'past-niet';
}

/** Above or below the melody, from the order. */
function sideOf(order: TrioPart[], part: TrioPart): Placement {
  return order.indexOf(part) < order.indexOf('melodie') ? 'boven' : 'onder';
}

const other = (part: 'hoog' | 'laag'): 'hoog' | 'laag' => (part === 'hoog' ? 'laag' : 'hoog');

/**
 * The start beats of the melody notes that close a phrase: the last note of the
 * song, a note followed by at least a beat of rest, and the note that closes each
 * section (Auld Lang Syne runs on without a rest between its halves). The trio
 * wants its lowest voice on the root there (D33).
 *
 * A section cut on a bar line (the editor's "Van maat … tot en met …", a chord-sheet
 * import) ends on the pickup of the next phrase: short notes after the last downbeat
 * that run on into the next section. The phrase then closes on the held note before
 * them, as when the section ends right after that note.
 */
export function cadenceStarts(
  melody: Note[],
  sections: Section[] | undefined,
  meter: [number, number],
): Set<number> {
  const notes = melody.filter((n) => n.dur > EPS).sort((a, b) => a.start - b.start);
  const out = new Set<number>();
  const restAfter = (i: number) =>
    !notes[i + 1] || notes[i + 1].start - (notes[i].start + notes[i].dur) >= 1 - EPS;
  notes.forEach((n, i) => {
    if (restAfter(i)) out.add(n.start);
  });
  const bar = barBeats(meter);
  for (const s of sections ?? []) {
    let last = -1;
    notes.forEach((n, i) => {
      if (n.start >= s.start - EPS && n.start < s.end - EPS) last = i;
    });
    if (last < 0) continue;
    let k = last;
    if (!restAfter(last)) {
      const downbeat = Math.floor((notes[last].start + EPS) / bar) * bar;
      const first = notes.findIndex((n) => n.start >= s.start - EPS);
      while (k > first && notes[k].start > downbeat + EPS && notes[k].dur <= 1 + EPS) k--;
      if (k === last || notes[k].dur <= 1 + EPS) k = last;
    }
    out.add(notes[k].start);
  }
  return out;
}

/** Is the lowest voice the root of the chord (or its slash bass)? */
function rootInBass(lowest: Midi, chord: ChordInfo): boolean {
  return mod12(lowest) === chord.root || mod12(lowest) === chord.bass;
}

// ---------------------------------------------------------------- chords

interface Essentials {
  root: number;
  third?: number; // or the sus tone
  thirdName: string; // 'terts', 'kwart' (sus4), 'noon' (sus2)
  seventh?: number;
}

/** The tones a chord needs to be heard: root, third (or sus tone), seventh if any. */
function essentials(chord: ChordInfo): Essentials {
  const ints = chord.pcs.map((p) => mod12(p - chord.root));
  let third: number | undefined;
  let thirdName = 'terts';
  if (ints.includes(4)) third = 4;
  else if (ints.includes(3)) third = 3;
  else if (chord.quality === 'sus') {
    third = ints.includes(5) ? 5 : ints.includes(2) ? 2 : undefined;
    thirdName = third === 5 ? 'kwart' : 'noon';
  }
  let seventh: number | undefined;
  if (chord.seventh)
    seventh = ints.includes(10) ? 10 : ints.includes(11) ? 11 : ints.includes(9) ? 9 : undefined;
  return {
    root: chord.root,
    third: third === undefined ? undefined : mod12(chord.root + third),
    thirdName,
    seventh: seventh === undefined ? undefined : mod12(chord.root + seventh),
  };
}

interface Completeness {
  missingRoot: boolean;
  missingThird: boolean;
  missingSeventh: boolean;
  doubledThird: boolean;
}

function completeness(pcs: number[], ess: Essentials): Completeness {
  return {
    missingRoot: !pcs.includes(ess.root),
    missingThird: ess.third !== undefined && !pcs.includes(ess.third),
    missingSeventh: ess.seventh !== undefined && !pcs.includes(ess.seventh),
    doubledThird: ess.third !== undefined && pcs.filter((p) => p === ess.third).length >= 2,
  };
}

/** A tritone between two voices, unless both tones belong to the chord (V7). */
function badTritone(a: Midi, b: Midi, chord: ChordInfo | null): boolean {
  if (mod12(a - b) !== 6) return false;
  return !(chord && chord.pcs.includes(mod12(a)) && chord.pcs.includes(mod12(b)));
}

function chordLabel(symbol: string, key: KeyInfo): string {
  return symbol ? chordDisplay(symbol) : pcName(key.tonic, key.flats);
}

// ---------------------------------------------------------------- candidates

function intervalLabel(from: Midi, to: Midi): string {
  const d = to - from;
  if (d === 0) return 'unisono';
  return `${intervalName(Math.abs(d))} ${d > 0 ? 'boven' : 'onder'}`;
}

/**
 * The parallel candidates of the duet, plus chord tones a seventh or an octave
 * from the melody on the same side, so a voice can always find room in its band.
 */
function trioCands(
  steps: number,
  side: Placement,
  prefs: number[],
  input: EngineInput,
  unisonAt?: (ev: Event) => boolean,
): CandFn {
  const base = parallelCands(steps, side, prefs, input);
  return (ev, offset) => {
    const out = base(ev, offset);
    if (!ev.mel) return out;
    const mel = ev.mel.pitch;
    // Folk's lowest voice may join the melody on the root of a closing chord.
    if (unisonAt?.(ev) && ev.chord && mod12(mel) === ev.chord.root)
      for (const c of chordToneCands(ev, mel, mel, input.key))
        out.push({
          pitch: mel,
          cost: UNISON_END_COST + c.cost,
          why: `${c.why} · unisono met de melodie`,
        });
    const [lo, hi] = side === 'boven' ? [mel + 10, mel + 12] : [mel - 12, mel - 10];
    for (const c of chordToneCands(ev, lo, hi, input.key)) {
      if (out.some((o) => o.pitch === c.pitch)) continue;
      const d = Math.abs(c.pitch - mel);
      out.push({
        pitch: c.pitch,
        cost: 3.5 + (d === 12 ? 1 : 0) + (inScale(c.pitch, input.key) ? 0 : 0.8) + c.cost,
        why: `${c.why} · ${intervalLabel(mel, c.pitch)}`,
      });
    }
    return out;
  };
}

// ---------------------------------------------------------------- generate

function semitonesOut(p: Midi, range: VoiceRange): number {
  return p < range.lowest ? range.lowest - p : p > range.highest ? p - range.highest : 0;
}

/** Tessitura and range cost of a pitch, as the search adds them to every candidate. */
function rangeCost(p: Midi, range: VoiceRange): number {
  const centre = (range.lowest + range.highest) / 2;
  let c = 0.03 * Math.abs(p - centre);
  if (p < range.lowest + 2 || p > range.highest - 2) c += 0.4;
  const out = semitonesOut(p, range);
  return c + (out <= 0 ? 0 : out <= 2 ? 1.5 * out : 3 + 15 * (out - 2));
}

/** The duet's remark for notes outside the strict range (harmony.ts, generateLine). */
function rangeRemarks(notes: Note[], range: VoiceRange): string[] {
  const out = notes.filter((n) => semitonesOut(n.pitch, range) > 0);
  if (!out.length) return [];
  const semis = out.reduce((s, n) => s + semitonesOut(n.pitch, range), 0);
  const near = semis <= out.length * 2;
  return [
    `${out.length} ${out.length === 1 ? 'noot ligt' : 'noten liggen'}${near ? ' net' : ''} buiten je bereik${near ? '; een lagere of hogere toonsoort maakt het makkelijker' : ''}.`,
  ];
}

/**
 * The family of the real distance to the melody, with its article: "een terts",
 * "een octaaf", "een terts plus een octaaf". A stem a tenth below is not "een
 * terts", and one an octave above is not "een unisono" (gospel's lowest voice may
 * lie more than an octave down).
 */
export function familyPhrase(semitones: number): string {
  const d = Math.abs(Math.round(semitones));
  const octs = Math.floor(d / 12);
  if (!octs) return `een ${intervalFamily(d)}`;
  const octText = octs === 1 ? 'een octaaf' : octs === 2 ? 'twee octaven' : `${octs} octaven`;
  return d % 12 === 0 ? octText : `een ${intervalFamily(d)} plus ${octText}`;
}

/** The interval families of a line against the melody, by share of the duration, largest first. */
function familyShares(notes: Note[], melody: Note[]): { fam: string; share: number }[] {
  const weight = new Map<string, number>();
  let total = 0;
  for (const n of notes) {
    const m = melodyAt(melody, n.start);
    if (!m) continue;
    const fam = familyPhrase(n.pitch - m.pitch);
    weight.set(fam, (weight.get(fam) ?? 0) + n.dur);
    total += n.dur;
  }
  return [...weight]
    .map(([fam, w]) => ({ fam, share: total ? w / total : 0 }))
    .sort((a, b) => b.share - a.share);
}

/** Nominal out-of-range of a voicing at a shift (prefilter), from the spread column. */
function nominalOut(melody: Note[], range: VoiceRange, v: TrioVoicing, shift: number): number {
  if (!melody.length) return Infinity;
  let lo = Infinity;
  let hi = -Infinity;
  for (const n of melody) {
    lo = Math.min(lo, n.pitch + shift);
    hi = Math.max(hi, n.pitch + shift);
  }
  const [a, b] = VOICINGS[v].spread;
  return Math.max(0, range.lowest - (lo + a), hi + b - range.highest);
}

interface Pass {
  pitches: Midi[];
  whys: string[];
}

/**
 * Build the trio for one voicing and melody shift: three passes of the Viterbi
 * search, then explanations and validation. Always returns a trio; whether it is
 * offered is decided by `errors` and `completeShare` (see trioFor).
 */
export function generateTrio(input: EngineInput, voicing: TrioVoicing, shift: MelodyShift): Trio {
  const spec = VOICINGS[voicing];
  const { order } = spec;
  const melody = transposeNotes(
    input.melody.filter((n) => n.dur > EPS),
    shift,
  ).sort((a, b) => a.start - b.start);
  const inp: EngineInput = { ...input, melody, otherVoices: undefined };
  const events = noteEvents(inp, melody);
  const mel: Midi[] = events.map((ev) => ev.mel!.pitch);
  const seed = spec.seed;
  const fill = other(seed);
  const ends = cadenceStarts(melody, input.sections, input.meter);
  const isCadence = (ev: Event) => ev.last || ends.has(ev.start);
  const cadence = events.map(isCadence);
  // Only the lowest voice right under the melody (folk) can reach the root in unison.
  const unisonAt = (part: 'hoog' | 'laag') =>
    order[1] === 'melodie' && order[2] === part ? isCadence : undefined;
  const cands: Record<'hoog' | 'laag', CandFn> = {
    [seed]: trioCands(spec.seedSteps, sideOf(order, seed), spec.seedPrefs, inp, unisonAt(seed)),
    [fill]: trioCands(spec.fillSteps, sideOf(order, fill), spec.fillPrefs, inp, unisonAt(fill)),
  } as Record<'hoog' | 'laag', CandFn>;

  /** The window of `part` at event t, given the pitches of the voices known there. */
  const bandAt = (part: 'hoog' | 'laag', t: number, pitchOf: (p: TrioPart) => Midi | undefined) => {
    const idx = order.indexOf(part);
    const above = idx > 0 ? pitchOf(order[idx - 1]) : undefined;
    const below = idx < 2 ? pitchOf(order[idx + 1]) : undefined;
    const b = trioBand(below, above, cadence[t]);
    if (spec.withinOctave && part === 'laag') b.min = Math.max(b.min ?? -Infinity, mel[t] - 12);
    return b;
  };
  const rootBass = (part: 'hoog' | 'laag') => !!spec.rootBass && part === 'laag';
  const fillCands = events.map((ev) => cands[fill](ev, 0));

  /**
   * Look-ahead for the seed while the filling voice is unknown: the cheapest
   * filling note (with its chord and range costs) the seed leaves room for, so
   * the seed never squeezes the other voice into an octave or out of the chord.
   */
  const roomCost = (t: number, p: Midi): number => {
    const band = bandAt(fill, t, (q) => (q === 'melodie' ? mel[t] : q === seed ? p : undefined));
    let best = Infinity;
    for (const c of fillCands[t]) {
      if (!inTrioBand(c.pitch, band)) continue;
      const v =
        c.cost +
        trioNodeCost(events[t], mel[t], p, c.pitch, {
          rootBass: rootBass(fill),
          cadence: cadence[t],
        }) +
        bassClashCost(events[t], p, [mel[t], c.pitch]) +
        rangeCost(c.pitch, input.range);
      if (v < best) best = v;
    }
    return clashCost(events[t], mel[t], p) + (Number.isFinite(best) ? best : 25);
  };

  /** Solve `part` against the known voices. */
  const solvePart = (part: 'hoog' | 'laag', known: Partial<Record<TrioPart, Midi[]>>): Pass => {
    const idx = order.indexOf(part);
    const voiceParts = (['melodie', 'hoog', 'laag'] as TrioPart[]).filter(
      (p) => p !== part && known[p],
    );
    const voices = voiceParts.map((p) => known[p]!);
    const outerPart = idx === 0 ? order[2] : idx === 2 ? order[0] : undefined;
    const outer = outerPart ? voiceParts.indexOf(outerPart) : -1;
    const otherStem = known[other(part)];
    const band = (t: number): TrioBand => bandAt(part, t, (q) => known[q]?.[t]);
    const nodeCost = otherStem
      ? (t: number, p: Midi) =>
          trioNodeCost(events[t], mel[t], otherStem[t], p, {
            rootBass: rootBass(part),
            cadence: cadence[t],
          }) + bassClashCost(events[t], p, [mel[t], otherStem[t]])
      : roomCost;
    const solved = solve(events, cands[part], inp, 0, {
      holdBonus: 0.05,
      trio: { voices, outer: outer >= 0 ? outer : undefined, band, nodeCost },
    });
    return {
      pitches: solved.notes.map((n) => n.pitch),
      whys: solved.notes.map((n) => n.why ?? ''),
    };
  };

  const build = (seedPass: Pass, fillPass: Pass): Trio => {
    const passes: Record<'hoog' | 'laag', Pass> = { [seed]: seedPass, [fill]: fillPass } as Record<
      'hoog' | 'laag',
      Pass
    >;
    return assemble(input, voicing, shift, melody, events, passes);
  };

  // Pass 1: the seed against the melody alone.
  const p1 = solvePart(seed, { melodie: mel });
  // Pass 2: the filling voice against the melody and the seed.
  const p2 = solvePart(fill, { melodie: mel, [seed]: p1.pitches });
  let trio = build(p1, p2);
  // Pass 3: the seed again, now against both; kept only when it validates better.
  if (events.length) {
    const p3 = solvePart(seed, { melodie: mel, [fill]: p2.pitches });
    if (p3.pitches.some((p, t) => p !== p1.pitches[t])) {
      const again = build(p3, p2);
      if (betterValidation(again, trio)) trio = again;
    }
  }
  return trio;
}

/**
 * Chord costs on important events. A missing root or third weighs 8, not the 4
 * of the design. Around a melody on the fifth of a V7 (G over C7 in Auld Lang
 * Syne) the diatonic thirds and sixths are the cheap candidates, and the root is
 * a fourth or fifth from the melody, which the duet candidates price higher. At 4
 * the chord lost its root in every voicing; at 6 folk and twee boven still did,
 * and sat at a complete share of 0.808, one onset above MIN_COMPLETE_SHARE.
 * Measured in step 6 over both songs × 7 profiles × transpositions −6..+6 (182
 * views): at 8 every offered trio has at least 0.909 (mean 0.978, was 0.925), the
 * chosen trios have 29% fewer warnings, every view still has a trio, and the
 * error-free voicings rejected on completeness stay at 0.74 or below. 10 gains
 * nothing more. Without trioLeapCost in the search, 8 traded some chords for
 * tritone leaps and lost 7 trios.
 */
const CHORD_COST = {
  missingRootOrThird: 8,
  missingSeventh: 1.5,
  doubledThird: 3,
  complete: -0.5,
  gospelNonRoot: 0.8,
};

/**
 * A closing chord (cadenceStarts) whose lowest voice is not the root: 6, and 3
 * more for a 6/4 chord (the fifth in the bass). Measured over both songs ×
 * transpositions −6..+6 × 52 ranges (then 3279 offered trios): with no cadence
 * term the song's last chord had the root in the bass in 22% and the fifth in
 * 17% (folk ended every section on a 6/4); at 5 + 3 it was 86% root and 0%
 * fifth, at 6 + 3 99% (all closing chords 98%), with no hard rule broken and
 * the chosen voicing of every profile unchanged; 7 gains nothing on the last
 * chord. With near-duplicates dropped (SAME_TRIO_SHARE) and trio-botsing: 98%
 * of 2401 (closing chords 97%), still no 6/4.
 */
const CADENCE_COST = { notRoot: 6, fifth: 3 };

/**
 * Folk's lowest voice joining the melody in unison on the root of a closing
 * chord, priced like the chord tones a seventh to an octave away (trioCands):
 * often the only root within the range, as the melody lies in the middle.
 */
const UNISON_END_COST = 3.5;

/** See bassClashCost. validateTrio rejects the clash unless it is a passing tone. */
const BASS_CLASH_COST = 6;

/**
 * A non-chord tone on an important event a semitone or a major seventh above
 * the lowest voice (F♯ over a G in the bass).
 */
function bassClashCost(ev: Event, p: Midi, others: Midi[]): number {
  if (!ev.important || !ev.chord || ev.chord.pcs.includes(mod12(p))) return 0;
  const lowest = Math.min(...others);
  if (lowest >= p) return 0;
  const iv = mod12(p - lowest);
  return iv === 1 || iv === 11 ? BASS_CLASH_COST : 0;
}

/** Node cost of a candidate of the filling voice (or the re-solved seed). */
function trioNodeCost(
  ev: Event,
  m: Midi,
  otherStem: Midi,
  p: Midi,
  opts: { rootBass: boolean; cadence?: boolean },
): number {
  let c = 0;
  const chord = ev.chord;
  if (opts.cadence && chord) {
    const lowest = Math.min(m, otherStem, p);
    if (!rootInBass(lowest, chord)) {
      c += CADENCE_COST.notRoot;
      if (mod12(lowest - chord.root) === 7) c += CADENCE_COST.fifth;
    }
  }
  if (ev.important && chord) {
    const ess = essentials(chord);
    const k = completeness([mod12(m), mod12(otherStem), mod12(p)], ess);
    if (k.missingRoot) c += CHORD_COST.missingRootOrThird;
    if (k.missingThird) c += CHORD_COST.missingRootOrThird;
    if (k.missingSeventh) c += CHORD_COST.missingSeventh;
    if (k.doubledThird) c += CHORD_COST.doubledThird;
    // Complete as the validator counts it: root and third (the seventh is costed above).
    if (!k.missingRoot && !k.missingThird) c += CHORD_COST.complete;
    if (opts.rootBass && mod12(p) !== chord.root) c += CHORD_COST.gospelNonRoot;
  }
  for (const v of [m, otherStem]) c += clashCost(ev, v, p);
  return c;
}

/**
 * Harsh intervals between two voices: a tritone (unless both tones are in the
 * chord, as in V7) and a semitone (or its octave extensions), dearer on an
 * important event.
 */
function clashCost(ev: Event, a: Midi, b: Midi): number {
  let c = 0;
  if (badTritone(a, b, ev.chord)) c += ev.important ? 3 : 1;
  const iv = mod12(a - b);
  if (iv === 1 || iv === 11) c += ev.important ? 4 : 2;
  return c;
}

/** Lexicographically: fewer errors, then fewer warnings, then more complete chords. */
function betterValidation(a: Trio, b: Trio): boolean {
  if (a.errors.length !== b.errors.length) return a.errors.length < b.errors.length;
  if (a.warnings.length !== b.warnings.length) return a.warnings.length < b.warnings.length;
  return a.completeShare > b.completeShare + EPS;
}

function assemble(
  input: EngineInput,
  voicing: TrioVoicing,
  shift: MelodyShift,
  melody: Note[],
  events: Event[],
  passes: Record<'hoog' | 'laag', Pass>,
): Trio {
  const spec = VOICINGS[voicing];
  const names = PART_NAME[voicing];
  const { key } = input;
  const stems: ('hoog' | 'laag')[] = ['hoog', 'laag'];
  const melNotes: HarmonyNote[] = events.map((ev) => {
    const n = ev.mel!;
    let why = 'melodie';
    if (ev.chord) {
      const fn = chordToneFunction(n.pitch, ev.chord);
      why += fn ? ` · ${fn} van ${chordLabel(ev.chordSymbol, key)}` : ' · doorgangsnoot';
    }
    return {
      pitch: n.pitch,
      start: n.start,
      dur: n.dur,
      ...(n.lyric ? { lyric: n.lyric } : {}),
      why,
    };
  });
  const stemNotes = {} as Record<'hoog' | 'laag', HarmonyNote[]>;
  for (const part of stems) {
    const own = passes[part];
    const mate = passes[other(part)];
    const mateName = names[other(part)].toLowerCase();
    stemNotes[part] = events.map((ev, t) => {
      const p = own.pitches[t];
      const q = mate.pitches[t];
      let why = own.whys[t];
      why +=
        p === q
          ? ` · slotakkoord: unisono met de ${mateName}`
          : ` · ${intervalName(Math.abs(p - q))} ${p > q ? 'boven' : 'onder'} de ${mateName}`;
      if (ev.important && ev.chord) {
        const ess = essentials(ev.chord);
        const without = completeness([mod12(ev.mel!.pitch), mod12(q)], ess);
        const withIt = completeness([mod12(ev.mel!.pitch), mod12(q), mod12(p)], ess);
        if (
          (without.missingRoot || without.missingThird) &&
          !withIt.missingRoot &&
          !withIt.missingThird
        )
          why += ' · maakt het akkoord compleet';
      }
      return {
        pitch: p,
        start: ev.start,
        dur: ev.dur,
        ...(ev.mel!.lyric ? { lyric: ev.mel!.lyric } : {}),
        why,
      };
    });
    relabelForeignTones(stemNotes[part], input.meter);
  }
  const fillPart = other(spec.seed);
  const stemLine = (part: 'hoog' | 'laag'): HarmonyLine => {
    const placement = sideOf(spec.order, part);
    const fams = familyShares(stemNotes[part], melody);
    // "Vooral" only from half the duration on, as for the duet (dominantIntervalFamily).
    const famText =
      fams[0] && fams[0].share >= 0.5
        ? `Vooral ${fams[0].fam} ${placement} de melodie.`
        : fams[1] && fams[0].share + fams[1].share >= 0.6
          ? `Afwisselend ${fams[0].fam} en ${fams[1].fam} ${placement} de melodie.`
          : '';
    const explain = [famText, part === fillPart ? 'Vult het akkoord aan.' : '']
      .filter(Boolean)
      .join(' ');
    return {
      id: `trio:${voicing}:${part}`,
      kind: 'akkoordtonen',
      source: 'engine',
      notes: stemNotes[part],
      name: names[part],
      placement,
      level: 4,
      remarks: rangeRemarks(stemNotes[part], input.range),
      ...(explain ? { explain } : {}),
    };
  };
  const melodyFits = melNotes.every((n) => semitonesOut(n.pitch, input.range) <= 2);
  const parts: Record<TrioPart, HarmonyLine> = {
    melodie: {
      id: `trio:${voicing}:melodie`,
      kind: 'unisono',
      source: 'engine',
      notes: melNotes,
      name: names.melodie,
      level: 4,
      // A melody out of reach is not sung; its reason is shown instead (SongPage).
      remarks: melodyFits ? rangeRemarks(melNotes, input.range) : [],
      explain: 'De melodie van het lied.',
      ...(shift ? { octaveShift: shift } : {}),
    },
    hoog: stemLine('hoog'),
    laag: stemLine('laag'),
  };
  const { issues, completeShare } = validateTrio(
    { voicing, order: spec.order, parts },
    { chords: input.chords, key, meter: input.meter, range: input.range, sections: input.sections },
  );
  return {
    id: `trio:${voicing}`,
    voicing,
    melodyShift: shift,
    order: [...spec.order],
    seed: spec.seed,
    parts,
    melodyFits,
    errors: issues.filter((i) => i.severity === 'fout'),
    warnings: issues.filter((i) => i.severity === 'waarschuwing'),
    completeShare,
  };
}

// ---------------------------------------------------------------- validate

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** The note sounding at `beat`. */
function noteAt(notes: Note[], beat: number): Note | null {
  return melodyAt(notes, beat);
}

/**
 * Check a trio: each stem against the melody (validateLine, with parallels as
 * `fout`), and every pair of voices over the union of onsets. Messages name both
 * voices. Returns the issues (sorted by beat) and the share of important chord
 * onsets that have both root and third.
 */
export function validateTrio(
  t: Pick<Trio, 'voicing' | 'order' | 'parts'>,
  ctx: {
    chords: ChordEvent[];
    key: KeyInfo;
    meter: [number, number];
    range: VoiceRange;
    /** The song's sections: their last notes close a phrase (cadenceStarts). */
    sections?: Section[];
  },
): { issues: LineIssue[]; completeShare: number } {
  const names = PART_NAME[t.voicing];
  const name = (p: TrioPart) => names[p].toLowerCase();
  const melody = [...t.parts.melodie.notes].sort((a, b) => a.start - b.start);
  const issues: LineIssue[] = [];
  const stems: ('hoog' | 'laag')[] = ['hoog', 'laag'];
  const ends = cadenceStarts(melody, ctx.sections, ctx.meter);

  // Each stem against the melody, as for a duet line on its side.
  for (const part of stems) {
    const line = t.parts[part];
    const found = validateLine(
      { kind: line.kind, notes: line.notes, placement: sideOf(t.order, part) },
      { melody, chords: ctx.chords, key: ctx.key, meter: ctx.meter },
    );
    for (const i of found) {
      // Parallels are checked below for every pair, naming both voices.
      if (i.rule === 'parallel') continue;
      // A closing chord doubles its root in the melody on purpose (D33).
      if (i.rule === 'unisono' && ends.has(i.at)) continue;
      issues.push({ ...i, message: `${names[part]}: ${lowerFirst(i.message)}` });
    }
    for (const n of line.notes)
      if (semitonesOut(n.pitch, ctx.range) > 2)
        issues.push({
          severity: 'fout',
          rule: 'bereik',
          at: n.start,
          message: `De ${name(part)} ligt op tel ${fmt(n.start)} meer dan twee halve tonen buiten je bereik.`,
        });
  }

  // Pair rules over the union of onsets.
  const voices = t.order.map((part) => ({
    part,
    notes: [...t.parts[part].notes].sort((a, b) => a.start - b.start),
  }));
  const onsets = [...new Set(voices.flatMap((v) => v.notes.map((n) => n.start)))].sort(
    (a, b) => a - b,
  );
  const end = songEnd({ melody, chords: ctx.chords, sections: [] });
  const isFinal = (n: Note, notes: Note[]) => {
    if (Math.abs(n.start + n.dur - end) < 1.01 || n === notes[notes.length - 1]) return true;
    const melNow = noteAt(melody, n.start);
    if (!melNow) return false;
    if (ends.has(melNow.start)) return true;
    const nextMel = melody.find((m) => m.start >= melNow.start + melNow.dur - EPS);
    return !nextMel || nextMel.start - (melNow.start + melNow.dur) >= 1 - EPS;
  };
  const startsAt = (n: Note | null, o: number) => !!n && Math.abs(n.start - o) < EPS;
  const [hiStem, loStem] = t.order.filter((p) => p !== 'melodie') as ('hoog' | 'laag')[];
  const vHi = voices.find((v) => v.part === hiStem)!;
  const vLo = voices.find((v) => v.part === loStem)!;
  const pairs: [number, number][] = [
    [0, 1],
    [0, 2],
    [1, 2],
  ];
  let eligible = 0;
  let complete = 0;
  onsets.forEach((o, k) => {
    const at = voices.map((v) => noteAt(v.notes, o));
    // Stems: never crossed; the same tone only in a final chord.
    const a = noteAt(vHi.notes, o);
    const b = noteAt(vLo.notes, o);
    if (a && b && (startsAt(a, o) || startsAt(b, o))) {
      if (a.pitch < b.pitch)
        issues.push({
          severity: 'fout',
          rule: 'trio-kruisen',
          at: o,
          message: `${names[hiStem]} en ${name(loStem)} kruisen op tel ${fmt(o)}.`,
        });
      else if (a.pitch === b.pitch && !isFinal(a, vHi.notes) && !isFinal(b, vLo.notes))
        issues.push({
          severity: 'fout',
          rule: 'trio-unisono',
          at: o,
          message: `${names[hiStem]} en ${name(loStem)} zingen dezelfde toon op tel ${fmt(o)}.`,
        });
    }
    // Adjacent voices at most an octave apart.
    for (const [i, j] of [
      [0, 1],
      [1, 2],
    ]) {
      const x = at[i];
      const y = at[j];
      if (x && y && (startsAt(x, o) || startsAt(y, o)) && Math.abs(x.pitch - y.pitch) > 12)
        issues.push({
          severity: 'fout',
          rule: 'trio-afstand',
          at: o,
          message: `${names[voices[i].part]} en ${name(voices[j].part)} liggen meer dan een octaaf uit elkaar op tel ${fmt(o)}.`,
        });
    }
    // Consecutive fifths, octaves or unisons in any pair (both voices move, no phrase break).
    if (k > 0) {
      const prev = onsets[k - 1];
      for (const [i, j] of pairs) {
        const x1 = noteAt(voices[i].notes, prev);
        const y1 = noteAt(voices[j].notes, prev);
        const x2 = at[i];
        const y2 = at[j];
        if (!x1 || !y1 || !x2 || !y2) continue;
        if (x1.pitch === x2.pitch || y1.pitch === y2.pitch) continue;
        const gap = Math.max(x2.start - (x1.start + x1.dur), y2.start - (y1.start + y1.dur));
        if (gap >= 1 - EPS) continue;
        const iv1 = mod12(Math.abs(x1.pitch - y1.pitch));
        const iv2 = mod12(Math.abs(x2.pitch - y2.pitch));
        if (iv1 !== iv2 || (iv2 !== 0 && iv2 !== 7)) continue;
        const what =
          iv2 === 7
            ? 'parallelle kwinten'
            : x1.pitch === y1.pitch && x2.pitch === y2.pitch
              ? "parallelle unisono's"
              : 'parallelle octaven';
        issues.push({
          severity: 'fout',
          rule: 'trio-parallel',
          at: o,
          message: `${names[voices[i].part]} en ${name(voices[j].part)}: ${what} op tel ${fmt(o)}.`,
        });
      }
    }
    // The chord on important onsets where the melody sings a chord tone.
    const m = noteAt(melody, o);
    const important =
      at.some((n) => startsAt(n, o) && isImportant(o, n!.dur, ctx.meter)) ||
      isImportant(o, 0, ctx.meter);
    const { info, symbol } = chordInfoAt(ctx.chords, o + EPS);
    if (m && important && info && info.pcs.includes(mod12(m.pitch))) {
      const ess = essentials(info);
      const kk = completeness(
        at.filter((n): n is Note => !!n).map((n) => mod12(n.pitch)),
        ess,
      );
      const chord = chordLabel(symbol, ctx.key);
      eligible++;
      if (!kk.missingRoot && !kk.missingThird) complete++;
      if (kk.missingThird)
        issues.push({
          severity: 'waarschuwing',
          rule: 'trio-akkoord',
          at: o,
          message: `Op tel ${fmt(o)} mist het akkoord ${chord} zijn ${ess.thirdName}.`,
        });
      if (kk.missingRoot)
        issues.push({
          severity: 'waarschuwing',
          rule: 'trio-akkoord',
          at: o,
          message: `Op tel ${fmt(o)} mist het akkoord ${chord} zijn grondtoon.`,
        });
      if (kk.doubledThird)
        issues.push({
          severity: 'waarschuwing',
          rule: 'trio-akkoord',
          at: o,
          message: `Op tel ${fmt(o)} is de ${ess.thirdName} van ${chord} verdubbeld.`,
        });
    }
    const sounding = at.filter((n): n is Note => !!n);
    if (!sounding.length || !info) return;
    const lowest = Math.min(...sounding.map((n) => n.pitch));
    const chord = chordLabel(symbol, ctx.key);
    // A closing chord stands in root position: the root (or slash bass) at the bottom.
    if (m && startsAt(m, o) && ends.has(o) && !rootInBass(lowest, info))
      issues.push({
        severity: 'waarschuwing',
        rule: 'trio-slot',
        at: o,
        message: `Op tel ${fmt(o)} staat het slotakkoord ${chord} niet in grondligging: de ${chordToneFunction(lowest, info) ?? 'vreemde toon'} ligt onderin.`,
      });
    // A non-chord tone a semitone or a major seventh above the lowest voice on an
    // important onset must be a passing tone: approached and left by step.
    if (!important) return;
    const bass = voices[at.findIndex((n) => n?.pitch === lowest)].part;
    for (const part of stems) {
      const notes = voices.find((v) => v.part === part)!.notes;
      const i = notes.findIndex((n) => Math.abs(n.start - o) < EPS);
      const n = notes[i];
      if (!n || n.pitch <= lowest || info.pcs.includes(mod12(n.pitch))) continue;
      const iv = mod12(n.pitch - lowest);
      if (iv !== 1 && iv !== 11) continue;
      const prev = notes[i - 1];
      const next = notes[i + 1];
      const byStep = (x: Note | undefined) => !!x && Math.abs(x.pitch - n.pitch) <= 2;
      if (byStep(prev) && byStep(next)) continue;
      issues.push({
        severity: 'fout',
        rule: 'trio-botsing',
        at: o,
        message: `Op tel ${fmt(o)} botst de ${name(part)} (geen akkoordtoon van ${chord}) met de ${name(bass)} eronder.`,
      });
    }
  });
  issues.sort((x, y) => x.at - y.at);
  return { issues, completeShare: eligible ? complete / eligible : 1 };
}

// ---------------------------------------------------------------- choose

/** A trio can be offered: no rule errors and enough complete chords. */
export function trioOk(t: Trio): boolean {
  return t.errors.length === 0 && t.completeShare >= MIN_COMPLETE_SHARE - EPS;
}

function sungNotes(t: Trio): Note[] {
  return [
    ...t.parts.hoog.notes,
    ...t.parts.laag.notes,
    ...(t.melodyFits ? t.parts.melodie.notes : []),
  ];
}

/** How many sung notes (the melody only when it fits) lie outside the strict range. */
export function sungOutOfRange(t: Trio, range: VoiceRange): number {
  return sungNotes(t).filter((n) => semitonesOut(n.pitch, range) > 0).length;
}

/**
 * The tail of the song page's "zo liggen … erin" for sung notes outside the strict
 * range (D33): "een paar" only up to three, beyond that the count, so the summary
 * never plays down the remarks of the voices below it.
 */
export function outOfRangeTail(count: number): string {
  if (count <= 0) return '';
  if (count === 1) return ', op één noot na';
  return count <= 3 ? ', op een paar noten na' : `, op ${count} noten na`;
}

/** The ranking keys of a trio, compared lexicographically (lower is better). */
function rankKey(t: Trio, range: VoiceRange, preset: StyleId | undefined): number[] {
  const sung = sungNotes(t);
  const centre = (range.lowest + range.highest) / 2;
  const meanDist = sung.length
    ? sung.reduce((s, n) => s + Math.abs(n.pitch - centre), 0) / sung.length
    : 0;
  return [
    t.melodyFits ? 0 : 1,
    sung.reduce((s, n) => s + outCost(semitonesOut(n.pitch, range)), 0),
    Math.abs(t.melodyShift),
    preset && VOICINGS[t.voicing].presets.includes(preset) ? 0 : 1,
    t.warnings.length,
    meanDist,
    VOICING_ORDER.indexOf(t.voicing),
  ];
}

function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-9) return a[i] - b[i];
  return 0;
}

/** @internal Sort trios best first (stable). */
export function rankTrios(trios: Trio[], range: VoiceRange, preset?: StyleId): Trio[] {
  const keyed = trios.map((t) => ({ t, k: rankKey(t, range, preset) }));
  keyed.sort((a, b) => compareKeys(a.k, b.k));
  return keyed.map((x) => x.t);
}

/**
 * Two trios count as the same arrangement when every voice, from high to low,
 * keeps at least this share of its notes. Close harmony and gospel at the same
 * shift agree on 87–100% per voice in both songs (Alt in Amazing Grace: 87% of
 * the middenstem); the duet drops engine lines at 90% (honestLines).
 */
export const SAME_TRIO_SHARE = 0.85;

/** @internal The (nearly) same notes in every voice, from high to low. */
export function sameTrio(a: Trio, b: Trio): boolean {
  for (let i = 0; i < 3; i++) {
    const A = a.parts[a.order[i]].notes;
    const B = b.parts[b.order[i]].notes;
    if (A.length !== B.length) return false;
    if (!A.length) continue;
    const eq = A.filter(
      (n, j) => n.pitch === B[j].pitch && Math.abs(n.start - B[j].start) <= EPS,
    ).length;
    if (eq / A.length < SAME_TRIO_SHARE - EPS) return false;
  }
  return true;
}

/** @internal Drop trios that (nearly) equal a better-ranked one: the same notes to learn. */
export function dedupeTrios(ranked: Trio[]): Trio[] {
  const out: Trio[] = [];
  for (const t of ranked) if (!out.some((o) => sameTrio(o, t))) out.push(t);
  return out;
}

function viewInput(view: SongView): EngineInput {
  return {
    melody: view.melody,
    chords: view.chords,
    key: view.key,
    meter: view.song.meter,
    range: view.range,
    placement: view.placement,
    sections: view.song.sections,
  };
}

/** Every voicing × shift that passes the prefilter, generated (not yet judged). */
function candidates(input: EngineInput, limit?: number): Trio[] {
  const combos: { v: TrioVoicing; s: MelodyShift; out: number }[] = [];
  for (const v of VOICING_ORDER)
    for (const s of TRIO_SHIFTS) {
      const out = nominalOut(input.melody, input.range, v, s);
      if (out <= PREFILTER_OUT) combos.push({ v, s, out });
    }
  if (limit !== undefined) {
    combos.sort(
      (a, b) =>
        a.out - b.out ||
        Math.abs(a.s) - Math.abs(b.s) ||
        VOICING_ORDER.indexOf(a.v) - VOICING_ORDER.indexOf(b.v),
    );
    combos.splice(limit);
  }
  return combos.map(({ v, s }) => generateTrio(input, v, s));
}

function choose(input: EngineInput, preset: StyleId | undefined, limit?: number): Trio[] {
  const ok = candidates(input, limit).filter(trioOk);
  const ranked = rankTrios(ok, input.range, preset);
  // The best shift per voicing, in rank order.
  const perVoicing: Trio[] = [];
  for (const t of ranked) if (!perVoicing.some((p) => p.voicing === t.voicing)) perVoicing.push(t);
  return dedupeTrios(perVoicing);
}

const choiceCache = new WeakMap<SongView, TrioChoice>();

/**
 * Why this view can never have a trio (a warm-up, or no melody yet), without
 * running the search; undefined when a trio may fit. The song page uses it to
 * decide whether to offer Driestemmig at all.
 */
export function trioUnavailable(view: SongView): 'geen-melodie' | 'opwarmer' | undefined {
  if (view.song.id.startsWith('opwarmer:')) return 'opwarmer';
  if (!view.melody.some((n) => n.dur > EPS)) return 'geen-melodie';
  return undefined;
}

/**
 * The trio for this view: the best voicing and melody shift for the singer's
 * range, and the other voicings that fit. Lazy and cached per view (at most
 * 4 voicings × 3 shifts × 3 passes of the search).
 */
export function trioFor(view: SongView): TrioChoice {
  const cached = choiceCache.get(view);
  if (cached) return cached;
  let choice: TrioChoice;
  const unavailable = trioUnavailable(view);
  if (unavailable) choice = { chosen: null, fitting: [], reason: unavailable };
  else {
    const fitting = choose(viewInput(view), presetStyle(view.song));
    choice = fitting.length
      ? { chosen: fitting[0], fitting }
      : { chosen: null, fitting: [], reason: 'past-niet' };
  }
  choiceCache.set(view, choice);
  return choice;
}

const TRIO_ID = /^trio:(close|folk|gospel|boven):(melodie|hoog|laag)$/;

/** The voicing and part of a trio harmony id, or null. */
export function parseTrioId(
  id: string | undefined,
): { voicing: TrioVoicing; part: TrioPart } | null {
  const m = id ? TRIO_ID.exec(id) : null;
  return m ? { voicing: m[1] as TrioVoicing, part: m[2] as TrioPart } : null;
}

/**
 * The trio and part for a stored harmony id (`trio:<voicing>:<part>`). The
 * voicing is used when it still fits, else the chosen one; the melody part
 * resolves to the seed when the melody does not fit. Undefined when the id is no
 * trio id or there is no trio: the caller falls back to `suggestedLine`.
 */
export function trioLineById(
  view: SongView,
  id: string | undefined,
): { trio: Trio; part: TrioPart } | undefined {
  const parsed = parseTrioId(id);
  if (!parsed) return undefined;
  const choice = trioFor(view);
  const trio = choice.fitting.find((t) => t.voicing === parsed.voicing) ?? choice.chosen;
  if (!trio) return undefined;
  const part = parsed.part === 'melodie' && !trio.melodyFits ? trio.seed : parsed.part;
  return { trio, part };
}

/** The engine input of a song in another key (as songView builds it). */
function songInput(song: Song, range: VoiceRange, transpose: number): EngineInput {
  const keyName = transposeKey(song.key, transpose);
  const key = parseKey(keyName);
  return {
    melody: transposeNotes(song.melody, transpose),
    chords: song.chords.map((c) => ({
      ...c,
      symbol: transposeChordSymbol(c.symbol, transpose, key.flats),
    })),
    key,
    meter: song.meter,
    range,
    placement: 'onder',
    sections: song.sections,
  };
}

const suggestCache = new WeakMap<Song, Map<string, ReturnType<typeof suggestTrioTranspose>>>();

/**
 * A transposition (semitones relative to the song's own transposition) where a
 * trio fits, preferring one where the melody fits too; null when none does.
 * Per key the best 3 combinations of the prefilter are solved (at most 108
 * searches); call it lazily, only when Driestemmig is open and needs it.
 */
export function suggestTrioTranspose(
  song: Song,
  range: VoiceRange,
): { transpose: number; melodyFits: boolean } | null {
  if (song.id.startsWith('opwarmer:') || !song.melody.some((n) => n.dur > EPS)) return null;
  const cacheKey = `${song.transpose}|${range.lowest}|${range.highest}|${song.key}`;
  let perSong = suggestCache.get(song);
  if (!perSong) suggestCache.set(song, (perSong = new Map()));
  if (perSong.has(cacheKey)) return perSong.get(cacheKey)!;
  const preset = presetStyle(song);
  let best: { transpose: number; melodyFits: boolean; score: number } | null = null;
  for (let t = -6; t <= 6; t++) {
    if (t === 0) continue;
    const input = songInput(song, range, song.transpose + t);
    const top = choose(input, preset, 3)[0];
    if (!top) continue;
    const score =
      sungNotes(top).reduce((s, n) => s + outCost(semitonesOut(n.pitch, range)), 0) +
      0.1 * Math.abs(t);
    const better =
      !best ||
      (top.melodyFits && !best.melodyFits) ||
      (top.melodyFits === best.melodyFits && score < best.score - 1e-9);
    if (better) best = { transpose: t, melodyFits: top.melodyFits, score };
  }
  const result = best ? { transpose: best.transpose, melodyFits: best.melodyFits } : null;
  perSong.set(cacheKey, result);
  return result;
}

// ---------------------------------------------------------------- roles and labels

/** The voice on the melody bus: the melody, or the seed when you sing the melody. */
export function anchorPart(t: Trio, own: TrioPart): TrioPart {
  return own === 'melodie' ? t.seed : 'melodie';
}

/** The remaining voice (the third bus). */
export function thirdPart(t: Trio, own: TrioPart): TrioPart {
  const anchor = anchorPart(t, own);
  return (['melodie', 'hoog', 'laag'] as TrioPart[]).find((p) => p !== own && p !== anchor)!;
}

/** "Driestemmig folk · onderstem" for a trio harmony id, else null. */
export function trioLabel(harmonyId: string): string | null {
  const parsed = parseTrioId(harmonyId);
  if (!parsed) return null;
  return `Driestemmig ${VOICINGS[parsed.voicing].short} · ${PART_NAME[parsed.voicing][parsed.part].toLowerCase()}`;
}
