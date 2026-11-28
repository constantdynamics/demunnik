/**
 * Music theory helpers: keys, scales, chords, intervals and note names.
 * Pure and deterministic. Tonal (MIT) parses chord symbols; the rest is ours.
 */
import { get as getChord } from '@tonaljs/chord';
import { chroma as noteChroma, midi as noteMidi } from '@tonaljs/note';
import type { Midi } from './types';

export type Mode = 'major' | 'minor';

export interface KeyInfo {
  tonic: number; // pitch class 0–11
  mode: Mode;
  name: string; // 'G', 'Am'
  flats: boolean; // prefer flat spelling
  scale: number[]; // 7 pitch classes, degree 1 first
}

const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10];

const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLAT_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const ASCII_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const ASCII_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** Keys that are conventionally written with flats. */
const FLAT_MAJOR = new Set([5, 10, 3, 8, 1, 6]); // F Bb Eb Ab Db Gb
const FLAT_MINOR = new Set([2, 7, 0, 5, 10, 3]); // Dm Gm Cm Fm Bbm Ebm

export const mod12 = (n: number): number => ((n % 12) + 12) % 12;

export function pcFromName(name: string): number | null {
  const clean = name.replace('♯', '#').replace('♭', 'b').trim();
  const c = noteChroma(clean);
  return typeof c === 'number' && !Number.isNaN(c) ? c : null;
}

export function parseKey(key: string): KeyInfo {
  const m = /^([A-Ga-g])([#b♯♭]?)(m|min|mineur|minor)?$/.exec(key.trim());
  if (!m) return parseKey('C');
  const tonicName = m[1].toUpperCase() + (m[2] ?? '');
  const tonic = pcFromName(tonicName) ?? 0;
  const mode: Mode = m[3] ? 'minor' : 'major';
  const flats =
    tonicName.includes('b') || tonicName.includes('♭')
      ? true
      : tonicName.includes('#') || tonicName.includes('♯')
        ? false
        : mode === 'major'
          ? FLAT_MAJOR.has(tonic)
          : FLAT_MINOR.has(tonic);
  const steps = mode === 'major' ? MAJOR_STEPS : MINOR_STEPS;
  return {
    tonic,
    mode,
    name: keyName(tonic, mode, flats),
    flats,
    scale: steps.map((s) => mod12(tonic + s)),
  };
}

export function keyName(tonic: number, mode: Mode, flats?: boolean): string {
  const useFlats = flats ?? (mode === 'major' ? FLAT_MAJOR.has(tonic) : FLAT_MINOR.has(tonic));
  const names = useFlats ? ASCII_FLAT : ASCII_SHARP;
  // Conventional spellings: F# major rather than Gb, C# minor rather than Db minor.
  let n = names[tonic];
  if (mode === 'major' && tonic === 6) n = 'F#';
  if (mode === 'major' && tonic === 1) n = 'Db';
  if (mode === 'minor' && tonic === 1) n = 'C#';
  if (mode === 'minor' && tonic === 8) n = 'G#';
  if (mode === 'minor' && tonic === 6) n = 'F#';
  if (mode === 'minor' && tonic === 3) n = 'Eb';
  if (mode === 'minor' && tonic === 10) n = 'Bb';
  return mode === 'minor' ? `${n}m` : n;
}

export function transposeKey(key: string, semitones: number): string {
  const k = parseKey(key);
  return keyName(mod12(k.tonic + semitones), k.mode);
}

/** Pretty key name for display: 'G groot', 'A klein'. */
export function keyLabel(key: string): string {
  const k = parseKey(key);
  const n = pcName(k.tonic, k.flats);
  return `${n} ${k.mode === 'major' ? 'groot' : 'klein'}`;
}

export function pcName(pc: number, flats = false): string {
  return (flats ? FLAT_NAMES : SHARP_NAMES)[mod12(pc)];
}

export function noteName(midi: Midi, flats = false, withOctave = false): string {
  const n = pcName(mod12(Math.round(midi)), flats);
  if (!withOctave) return n;
  return `${n}${Math.floor(Math.round(midi) / 12) - 1}`;
}

const SOLFA = ['do', 're', 'mi', 'fa', 'sol', 'la', 'si'];

/** Movable-do name relative to the key (do = tonic). Chromatic notes get ♯/♭. */
export function solfaName(midi: Midi, key: KeyInfo): string {
  const pc = mod12(Math.round(midi) - key.tonic);
  const steps = key.mode === 'major' ? MAJOR_STEPS : MINOR_STEPS;
  const idx = steps.indexOf(pc);
  if (idx >= 0) return SOLFA[key.mode === 'major' ? idx : (idx + 5) % 7];
  const below = steps.indexOf(mod12(pc - 1));
  return `${SOLFA[key.mode === 'major' ? below : (below + 5) % 7]}♯`;
}

export function displayNote(
  midi: Midi,
  key: KeyInfo,
  style: 'letters' | 'solmisatie' = 'letters',
  withOctave = false,
): string {
  return style === 'solmisatie' ? solfaName(midi, key) : noteName(midi, key.flats, withOctave);
}

export function parseNoteName(name: string): Midi | null {
  const m = noteMidi(name.replace('♯', '#').replace('♭', 'b'));
  return typeof m === 'number' ? m : null;
}

export const midiToHz = (m: number, a4 = 440): number => a4 * 2 ** ((m - 69) / 12);
export const hzToMidi = (hz: number, a4 = 440): number => 69 + 12 * Math.log2(hz / a4);

// ---------------------------------------------------------------- intervals

const INTERVAL_NAMES = [
  'unisono',
  'kleine secunde',
  'grote secunde',
  'kleine terts',
  'grote terts',
  'reine kwart',
  'tritonus',
  'reine kwint',
  'kleine sext',
  'grote sext',
  'kleine septiem',
  'grote septiem',
];

export function intervalName(semitones: number): string {
  const s = Math.abs(Math.round(semitones));
  if (s === 12) return 'octaaf';
  if (s > 12) {
    const base = s % 12;
    const oct = Math.floor(s / 12);
    if (base === 0) return `${oct} octaven`;
    return `${INTERVAL_NAMES[base]} (+ ${oct === 1 ? 'octaaf' : `${oct} octaven`})`;
  }
  return INTERVAL_NAMES[s];
}

/** Short family name: 'terts', 'sext', 'kwint' … for tips and explanations. */
export function intervalFamily(semitones: number): string {
  const s = mod12(Math.abs(Math.round(semitones)));
  return (
    [
      'unisono',
      'secunde',
      'secunde',
      'terts',
      'terts',
      'kwart',
      'tritonus',
      'kwint',
      'sext',
      'sext',
      'septiem',
      'septiem',
    ][s] ?? 'interval'
  );
}

// ---------------------------------------------------------------- scales

/** Index of the pitch class in the scale, or −1 if chromatic. */
export function scaleDegree(midi: Midi, key: KeyInfo): number {
  return key.scale.indexOf(mod12(Math.round(midi)));
}

export function inScale(midi: Midi, key: KeyInfo): boolean {
  return scaleDegree(midi, key) >= 0;
}

/** Nearest scale tone (ties resolved toward `prefer` direction). */
export function snapToScale(midi: Midi, key: KeyInfo, prefer: 1 | -1 = 1): Midi {
  const m = Math.round(midi);
  if (inScale(m, key)) return m;
  if (inScale(m + prefer, key)) return m + prefer;
  return m - prefer;
}

/**
 * Move `steps` scale steps from `midi` within the key (diatonic). A chromatic
 * start note is first snapped to the scale. In minor keys a raised leading
 * tone in the source is respected by snapping, which keeps lines diatonic.
 */
const LETTERS = 'CDEFGAB';

/**
 * The scale degree a chromatic note belongs to, by its spelling: F♯ in a D
 * chord is a raised F, B♭ in C7 a lowered B. Without a chord: sharps in sharp
 * keys, flats in flat keys.
 */
export function snapChromatic(midi: Midi, key: KeyInfo, chord?: ChordInfo): Midi {
  const m = Math.round(midi);
  if (inScale(m, key)) return m;
  const pc = mod12(m);
  let letter: string | undefined;
  const spelled = chord?.spelled.find((n) => pcFromName(n) === pc);
  if (spelled) letter = spelled[0].toUpperCase();
  if (!letter) return snapToScale(m, key, key.flats ? 1 : -1);
  const tonicLetter = key.name[0].toUpperCase();
  const degree = (LETTERS.indexOf(letter) - LETTERS.indexOf(tonicLetter) + 7) % 7;
  const target = key.scale[degree];
  for (const d of [0, -1, 1, -2, 2]) if (mod12(m + d) === target) return m + d;
  return snapToScale(m, key, key.flats ? 1 : -1);
}

export function diatonicShift(midi: Midi, steps: number, key: KeyInfo, chord?: ChordInfo): Midi {
  let m = inScale(Math.round(midi), key)
    ? Math.round(midi)
    : chord
      ? snapChromatic(midi, key, chord)
      : snapToScale(midi, key, steps >= 0 ? 1 : -1);
  const dir = steps >= 0 ? 1 : -1;
  let remaining = Math.abs(steps);
  while (remaining > 0) {
    m += dir;
    while (!inScale(m, key)) m += dir;
    remaining--;
  }
  return chord ? alterToChord(m, key, chord) : m;
}

/**
 * A scale tone whose letter is an altered tone of the chord becomes that tone:
 * F over D7 in C becomes F♯, B over C7 becomes B♭.
 */
export function alterToChord(midi: Midi, key: KeyInfo, chord: ChordInfo): Midi {
  if (chord.pcs.includes(mod12(midi))) return midi;
  const letter = spellLetter(midi, key);
  for (const name of chord.spelled) {
    if (name[0].toUpperCase() !== letter) continue;
    const pc = pcFromName(name);
    if (pc === null) continue;
    for (const d of [-1, 1, -2, 2]) if (mod12(midi + d) === pc) return midi + d;
  }
  return midi;
}

const NATURAL_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/**
 * The letter a note is written with: its scale letter in the key, otherwise
 * as spelled in the chord, otherwise sharps in sharp keys and flats in flat keys.
 */
export function spellLetter(midi: Midi, key: KeyInfo, chord?: ChordInfo): string {
  const m = Math.round(midi);
  const tonicLetter = LETTERS.indexOf(key.name[0].toUpperCase());
  const deg = scaleDegree(m, key);
  if (deg >= 0) return LETTERS[(tonicLetter + deg) % 7];
  const pc = mod12(m);
  const spelled = chord?.spelled.find((n) => pcFromName(n) === pc);
  if (spelled) return spelled[0].toUpperCase();
  const natural = LETTERS.split('').find((L) => NATURAL_PC[L] === pc);
  if (natural) return natural;
  // Minor: raised sixth and seventh (F♯ and G♯ in A minor).
  if (key.mode === 'minor')
    for (const d of [6, 5])
      if (mod12(key.scale[d] + 1) === pc) return LETTERS[(tonicLetter + d) % 7];
  for (let d = 0; d < 7; d++) {
    const diff = mod12(pc - key.scale[d] + 6) - 6;
    if (key.flats ? diff === -1 : diff === 1) return LETTERS[(tonicLetter + d) % 7];
  }
  return LETTERS[tonicLetter];
}

/**
 * Signed distance in letter names (scale steps) between two notes, using
 * their spelling: F→G♯ is one step (an augmented second), A♭→B is two.
 */
export function letterDistance(
  a: Midi,
  b: Midi,
  key: KeyInfo,
  chordA?: ChordInfo,
  chordB?: ChordInfo,
): number {
  const num = (m: Midi, chord?: ChordInfo) => {
    const L = spellLetter(m, key, chord);
    const acc = mod12(Math.round(m) - NATURAL_PC[L] + 6) - 6;
    const natural = Math.round(m) - acc;
    return Math.floor(natural / 12) * 7 + LETTERS.indexOf(L);
  };
  return num(b, chordB) - num(a, chordA);
}

/** Diatonic step distance between two scale tones (signed), approximate for chromatic notes. */
export function diatonicDistance(a: Midi, b: Midi, key: KeyInfo): number {
  if (a === b) return 0;
  const dir = b > a ? 1 : -1;
  let m = snapToScale(a, key, dir as 1 | -1);
  let steps = 0;
  const target = snapToScale(b, key, -dir as 1 | -1);
  let guard = 0;
  while ((dir > 0 ? m < target : m > target) && guard++ < 200) {
    m += dir;
    while (!inScale(m, key)) m += dir;
    steps += dir;
  }
  return steps;
}

// ---------------------------------------------------------------- chords

export interface ChordInfo {
  symbol: string;
  root: number;
  bass: number;
  pcs: number[]; // chord tones, root first
  quality: 'majeur' | 'mineur' | 'verminderd' | 'overmatig' | 'sus' | 'anders';
  seventh: boolean;
  valid: boolean;
  spelled: string[]; // chord tones as spelled by the symbol ('D', 'F#', 'A', 'C')
}

const chordCache = new Map<string, ChordInfo>();

export function normalizeChordSymbol(raw: string): string {
  return raw
    .trim()
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .replace(/^([A-G][#b]?)mi(?!n)/, '$1m')
    .replace(/^([A-G][#b]?)-(?=\d|$)/, '$1m')
    .replace(/Δ/g, 'maj')
    .replace(/[()]/g, '');
}

export function parseChord(symbolRaw: string): ChordInfo {
  const key = symbolRaw;
  const cached = chordCache.get(key);
  if (cached) return cached;
  const symbol = normalizeChordSymbol(symbolRaw);
  const [main, bassName] = symbol.split('/');
  const c = getChord(main);
  let info: ChordInfo;
  if (c.empty || !c.tonic) {
    info = {
      symbol: symbolRaw,
      root: 0,
      bass: 0,
      pcs: [],
      quality: 'anders',
      seventh: false,
      valid: false,
      spelled: [],
    };
  } else {
    const root = pcFromName(c.tonic) ?? 0;
    const pcs = c.notes.map((n) => pcFromName(n) ?? 0);
    // Root first, unique.
    const ordered = [root, ...pcs.filter((p) => p !== root)].filter(
      (p, i, arr) => arr.indexOf(p) === i,
    );
    const ints = ordered.map((p) => mod12(p - root));
    const quality: ChordInfo['quality'] = ints.includes(4)
      ? ints.includes(8) && !ints.includes(7)
        ? 'overmatig'
        : 'majeur'
      : ints.includes(3)
        ? ints.includes(6) && !ints.includes(7)
          ? 'verminderd'
          : 'mineur'
        : ints.includes(5) || ints.includes(2)
          ? 'sus'
          : 'anders';
    const bass = bassName ? (pcFromName(bassName) ?? root) : root;
    info = {
      symbol: symbolRaw,
      root,
      bass,
      pcs: ordered,
      quality,
      seventh:
        ints.includes(10) || ints.includes(11) || (quality === 'verminderd' && ints.includes(9)),
      valid: true,
      spelled: c.notes,
    };
  }
  chordCache.set(key, info);
  return info;
}

export function isChordSymbol(token: string): boolean {
  const t = token.trim();
  if (!/^[A-G]/.test(t)) return false;
  if (t.length > 12) return false;
  return parseChord(t).valid;
}

/** Function of a pitch class within a chord, in Dutch. */
export function chordToneFunction(pc: number, chord: ChordInfo): string | null {
  if (!chord.valid) return null;
  if (!chord.pcs.includes(mod12(pc))) return null;
  const iv = mod12(pc - chord.root);
  switch (iv) {
    case 0:
      return 'grondtoon';
    case 3:
    case 4:
      return 'terts';
    case 7:
    case 6:
    case 8:
      return 'kwint';
    case 10:
    case 11:
      return 'septiem';
    case 9:
      return chord.quality === 'verminderd' ? 'septiem' : 'sext';
    case 2:
      return 'noon';
    case 5:
      return 'kwart';
    default:
      return 'akkoordtoon';
  }
}

export function chordDisplay(symbol: string): string {
  return symbol.replace(/#/g, '♯').replace(/(?<=[A-G])b/g, '♭');
}

export function transposeChordSymbol(symbol: string, semitones: number, flats: boolean): string {
  if (!semitones) return symbol;
  const t = (name: string) => {
    const pc = pcFromName(name);
    if (pc === null) return name;
    return (flats ? ASCII_FLAT : ASCII_SHARP)[mod12(pc + semitones)];
  };
  const [main, bass] = normalizeChordSymbol(symbol).split('/');
  const m = /^([A-G][#b]?)(.*)$/.exec(main);
  if (!m) return symbol;
  const out = t(m[1]) + m[2];
  return bass ? `${out}/${t(bass)}` : out;
}

/** Diatonic triads of the key, for the chord picker ("akkoorden van de toonsoort bovenaan"). */
export function diatonicChords(key: KeyInfo): string[] {
  const names = key.flats ? ASCII_FLAT : ASCII_SHARP;
  const qualities =
    key.mode === 'major' ? ['', 'm', 'm', '', '', 'm', 'dim'] : ['m', 'dim', '', 'm', 'm', '', ''];
  const triads = key.scale.map((pc, i) => names[pc] + qualities[i]);
  // Add the dominant seventh, and in minor the major V.
  const v = names[key.scale[4]];
  const extra = key.mode === 'major' ? [`${v}7`] : [`${v}7`, `${v}`];
  return [...triads.filter((c) => !c.endsWith('dim')), ...extra].filter(
    (c, i, a) => a.indexOf(c) === i,
  );
}

/**
 * Estimate the key from chords (and optionally melody pitch classes) by
 * scoring each of the 24 keys. First and last chord weigh extra.
 */
export function estimateKey(chords: string[], melodyPcs: number[] = []): string {
  let best = 'C';
  let bestScore = -Infinity;
  const parsed = chords.map(parseChord).filter((c) => c.valid);
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const mode of ['major', 'minor'] as const) {
      const key = parseKey(keyName(tonic, mode));
      let score = 0;
      parsed.forEach((c, i) => {
        const fit = c.pcs.filter((p) => key.scale.includes(p)).length / Math.max(1, c.pcs.length);
        let w = 1;
        if (i === 0) w += 0.5;
        if (i === parsed.length - 1) w += 1;
        score += (fit === 1 ? 1 : fit - 0.6) * w;
        if (c.root === tonic) score += 0.5 * w;
        if (mode === 'major' && c.root === tonic && c.quality === 'majeur') score += 0.3 * w;
        if (mode === 'minor' && c.root === tonic && c.quality === 'mineur') score += 0.3 * w;
        // A dominant seventh points strongly at its tonic.
        if (c.seventh && c.quality === 'majeur' && c.root === key.scale[4]) score += 0.9 * w;
      });
      for (const pc of melodyPcs) if (key.scale.includes(pc)) score += 0.15;
      if (mode === 'minor') score -= 0.05; // tie-break toward major
      if (score > bestScore) {
        bestScore = score;
        best = keyName(tonic, mode);
      }
    }
  }
  return best;
}

/** Krumhansl–Kessler key profiles for key estimation from melody notes. */
const KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export function estimateKeyFromNotes(notes: { pitch: number; dur: number }[]): string {
  const hist = new Array(12).fill(0);
  for (const n of notes) hist[mod12(Math.round(n.pitch))] += n.dur;
  let best = 'C';
  let bestR = -Infinity;
  const corr = (a: number[], b: number[]) => {
    const ma = a.reduce((s, x) => s + x, 0) / 12;
    const mb = b.reduce((s, x) => s + x, 0) / 12;
    let num = 0;
    let da = 0;
    let db = 0;
    for (let i = 0; i < 12; i++) {
      num += (a[i] - ma) * (b[i] - mb);
      da += (a[i] - ma) ** 2;
      db += (b[i] - mb) ** 2;
    }
    return num / Math.sqrt(da * db || 1);
  };
  for (let t = 0; t < 12; t++) {
    const rot = (p: number[]) => p.map((_, i) => p[mod12(i - t)]);
    const rM = corr(hist, rot(KK_MAJOR));
    const rm = corr(hist, rot(KK_MINOR)) - 0.02;
    if (rM > bestR) {
      bestR = rM;
      best = keyName(t, 'major');
    }
    if (rm > bestR) {
      bestR = rm;
      best = keyName(t, 'minor');
    }
  }
  return best;
}

// ---------------------------------------------------------------- meter

/** Length of one bar in quarter-note beats. 6/8 → 3. */
export function barBeats(meter: [number, number]): number {
  return (meter[0] * 4) / meter[1];
}

/**
 * Metric weight of a position: 2 = downbeat, 1 = other strong beat, 0 = weak.
 * 4/4: beats 1 and 3 strong. 3/4: beat 1. 6/8: both dotted quarters.
 */
export function metricWeight(beat: number, meter: [number, number]): number {
  const bar = barBeats(meter);
  const pos = ((beat % bar) + bar) % bar;
  const eps = 1e-6;
  if (pos < eps || bar - pos < eps) return 2;
  if (meter[1] === 8 && meter[0] % 3 === 0) {
    const group = 1.5;
    return Math.abs(pos / group - Math.round(pos / group)) < eps ? 1 : 0;
  }
  if (meter[0] === 4 && Math.abs(pos - 2) < eps) return 1;
  if (meter[0] === 2 && Math.abs(pos - 1) < eps) return 1;
  if (meter[0] === 6 && meter[1] === 4 && Math.abs(pos - 3) < eps) return 1;
  return 0;
}
