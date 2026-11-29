/**
 * Scoring (briefing §9.3 and §9.4). Pure functions of the stored pitch track
 * and the target: every verdict can be recomputed exactly from a Take.
 *
 * Times: pitch frames and notes are in ms from the unit start, frames already
 * corrected for latency.
 */
import { hzToMidi, mod12 } from './theory';
import type {
  PitchFrame,
  ScoreBreakdown,
  ScoringInput,
  TimedChord,
  TimedNote,
  Tolerance,
  TrioPart,
  Verdict,
} from './types';

export const TOLERANCE_CENTS: Record<Tolerance, { green: number; orange: number }> = {
  streng: { green: 15, orange: 30 },
  normaal: { green: 25, orange: 50 },
  mild: { green: 35, orange: 70 },
};

export const WEIGHTS = { pitch: 0.6, timing: 0.2, stability: 0.2 };
export const VERDICT_THRESHOLDS = { raak: 80, bijna: 60, minComponent: 50 };

const ATTACK_MS = 120; // skip the onset of each note
const RELEASE_MS = 40;
const SMOOTH_MS = 180; // ~ one vibrato cycle at 5.5 Hz
const ONSET_OK_MS = 150;
const ONSET_ZERO_MS = 450;
const MIN_VOICED_RATIO = 0.25;

export interface NoteResult {
  index: number;
  pitch: number; // target midi
  sungMidi: number | null; // median sung pitch over the stable part (after octave shift)
  cents: number | null; // signed deviation of the median
  voicedRatio: number;
  inTuneRatio: number;
  nearRatio: number;
  score: number; // 0–1
  status: 'raak' | 'bijna' | 'mis' | 'stil';
  onsetMs: number | null; // detected onset relative to note start
  wobbleCents: number | null; // stdev of the smoothed deviation
  driftCentsPerSec: number | null;
  melodyCapture: number; // share of the note sung on the melody
  /** extra (D34): highest share of the note sung on one of `input.others`; only with `others`. */
  voiceCapture?: number;
  /** extra (D34): the voice of `others` behind `voiceCapture` (first in array order on a tie). */
  capturedBy?: TrioPart;
  wrongSemitone: number | null; // nearest semitone sung when clearly off
  lyric?: string;
  startMs: number;
  endMs: number;
}

export interface ScoreResult {
  verdict: Verdict;
  score: ScoreBreakdown;
  notes: NoteResult[];
  voicedRatio: number;
  firstOnsetMs: number | null;
  driftCentsPerSec: number | null;
}

export function frameCredit(absCents: number, tol: { green: number; orange: number }): number {
  if (absCents <= tol.green) return 1;
  if (absCents <= tol.orange) return 1 - 0.75 * ((absCents - tol.green) / (tol.orange - tol.green));
  if (absCents >= tol.orange * 1.5) return 0;
  return 0.25 * (1 - (absCents - tol.orange) / (tol.orange * 0.5));
}

export interface VoicedFrame {
  t: number;
  midi: number;
}

export function voicedFrames(track: PitchFrame[], a4: number, minClarity = 0.8): VoicedFrame[] {
  const out: VoicedFrame[] = [];
  for (const f of track) {
    if (f.hz && f.hz > 0 && f.clarity >= minClarity) out.push({ t: f.t, midi: hzToMidi(f.hz, a4) });
  }
  return out;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function std(xs: number[]): number {
  if (xs.length < 2) return 0;
  const mu = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - mu) ** 2, 0) / (xs.length - 1));
}

function slope(ts: number[], ys: number[]): number {
  const n = ts.length;
  if (n < 3) return 0;
  const mt = ts.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (ts[i] - mt) * (ys[i] - my);
    den += (ts[i] - mt) ** 2;
  }
  return den ? num / den : 0;
}

/** Moving average over a time window (removes vibrato). */
export function smooth(frames: VoicedFrame[], windowMs = SMOOTH_MS): VoicedFrame[] {
  const out: VoicedFrame[] = [];
  let lo = 0;
  let sum = 0;
  let hi = 0;
  for (let i = 0; i < frames.length; i++) {
    const t = frames[i].t;
    while (hi < frames.length && frames[hi].t <= t + windowMs / 2) sum += frames[hi++].midi;
    while (frames[lo].t < t - windowMs / 2) sum -= frames[lo++].midi;
    // Do not smooth across gaps or big jumps: fall back to the frame itself.
    const span = frames.slice(lo, hi);
    const jump = span.some((f) => Math.abs(f.midi - frames[i].midi) > 1.5);
    out.push({ t, midi: jump ? frames[i].midi : sum / (hi - lo) });
  }
  return out;
}

function framesIn(frames: VoicedFrame[], from: number, to: number): VoicedFrame[] {
  // frames sorted by t
  let lo = 0;
  let hi = frames.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t < from) lo = mid + 1;
    else hi = mid;
  }
  const out: VoicedFrame[] = [];
  for (let i = lo; i < frames.length && frames[i].t < to; i++) out.push(frames[i]);
  return out;
}

const FRAME_MS_DEFAULT = 10;

function frameStep(track: PitchFrame[]): number {
  if (track.length < 2) return FRAME_MS_DEFAULT;
  const d = (track[track.length - 1].t - track[0].t) / (track.length - 1);
  return d > 0 ? d : FRAME_MS_DEFAULT;
}

function noteAt(notes: TimedNote[], t: number): TimedNote | undefined {
  for (const n of notes) if (n.startMs <= t && n.endMs > t) return n;
  return undefined;
}

/** Octave-insensitive distance in semitones (0–6). */
export function pcDistance(a: number, b: number): number {
  const d = (((a - b) % 12) + 12) % 12;
  return Math.min(d, 12 - d);
}

function stableWindow(n: TimedNote, onsetMs: number | null = null): [number, number] {
  const len = n.endMs - n.startMs;
  // A late entry moves the stable part with it (but always keeps ≥ 40 % of the note).
  const late = onsetMs !== null && onsetMs > 0 ? Math.min(onsetMs, len * 0.6 - ATTACK_MS) : 0;
  if (len < 300) return [n.startMs + Math.max(len * 0.2, late), n.endMs - len * 0.2];
  return [n.startMs + ATTACK_MS + Math.max(0, late), n.endMs - RELEASE_MS];
}

/**
 * Onset of each note that starts after silence or with a pitch change (null otherwise).
 * Timing is measured independently of intonation: after silence the first voiced frame
 * counts; on a pitch change the first frame that has moved toward the new note.
 */
function noteOnsets(frames: VoicedFrame[], target: TimedNote[]): (number | null)[] {
  return target.map((n, i) => {
    const prev = target[i - 1];
    const afterRest = !prev || n.startMs - prev.endMs >= 100;
    const changes = !prev || prev.pitch !== n.pitch;
    if (!afterRest && !changes) return null;
    const win = framesIn(frames, n.startMs - 300, Math.min(n.endMs, n.startMs + 600));
    let hit: VoicedFrame | undefined;
    if (afterRest) hit = win[0];
    else hit = win.find((f) => Math.abs(f.midi - n.pitch) < Math.abs(f.midi - prev.pitch));
    if (!hit) return null;
    let onset = hit.t - n.startMs;
    if (afterRest) {
      // A tone that was already sounding before the window is not an early entry.
      const before = framesIn(frames, n.startMs - 400, n.startMs - 300);
      if (before.length && onset <= -290) onset = 0;
    }
    return onset;
  });
}

export function detectOctave(
  frames: VoicedFrame[],
  target: TimedNote[],
  orange: number,
): -1 | 0 | 1 {
  let best: -1 | 0 | 1 = 0;
  let bestHits = -1;
  const counts: Record<number, number> = { [-1]: 0, 0: 0, 1: 0 };
  for (const n of target) {
    const [a, b] = stableWindow(n);
    for (const f of framesIn(frames, a, b)) {
      for (const k of [-1, 0, 1] as const) {
        if (Math.abs((f.midi - (n.pitch + 12 * k)) * 100) <= orange) counts[k]++;
      }
    }
  }
  for (const k of [0, -1, 1] as const) {
    if (counts[k] > bestHits * (k === 0 ? 1 : 1.15) + (k === 0 ? 0 : 2)) {
      if (k === 0 || counts[k] > counts[0] * 1.3) {
        best = k;
        bestHits = counts[k];
      }
    }
  }
  return best;
}

interface CaptureSource {
  part: TrioPart;
  notes: TimedNote[];
}

/**
 * Capture (D34): the share of a note's frames that sit on another voice instead of the target.
 * Each source counts its own frames (its denominator skips frames where it is silent or shares
 * the target's pitch class). The melody claims a frame first, so its share is exactly what it
 * was before `others` existed. Among the other voices a frame goes to the one it sits on that is
 * nearest in real pitch, the first in `others` on a tie: with two stems an octave apart, a frame
 * on the lower one is the lower one's (D35). `frames` are octave-corrected (detectOctave), so the
 * distance is measured on the pitch you sang: `f.midi + 12 * octave`.
 */
function captureOf(
  frames: VoicedFrame[],
  n: TimedNote,
  sources: CaptureSource[],
  withOthers: boolean,
  octave: number,
): { melodyCapture: number; voice: Pick<NoteResult, 'voiceCapture' | 'capturedBy'> } {
  const cap = sources.map(() => 0);
  const den = sources.map(() => 0);
  for (const f of frames) {
    const onTarget = Math.abs(f.midi - n.pitch) * 100 <= 50;
    let claimed = false;
    let nearest = -1;
    let nearestDist = Infinity;
    sources.forEach((s, k) => {
      const m = noteAt(s.notes, f.t);
      if (!m || pcDistance(m.pitch, n.pitch) < 1) return; // silent, or it coincides with the target
      den[k]++;
      if (claimed || onTarget || pcDistance(f.midi, m.pitch) * 100 > 50) return;
      if (k === 0) {
        cap[0]++;
        claimed = true;
        return;
      }
      const d = Math.abs(f.midi + 12 * octave - m.pitch);
      if (d < nearestDist) [nearest, nearestDist] = [k, d];
    });
    if (!claimed && nearest > 0) cap[nearest]++;
  }
  const share = (k: number) => (den[k] ? cap[k] / den[k] : 0);
  const melodyCapture = share(0);
  if (!withOthers) return { melodyCapture, voice: {} };
  let best = -1;
  for (let k = 1; k < sources.length; k++) if (best < 0 || share(k) > share(best)) best = k;
  const voiceCapture = best < 0 ? 0 : share(best);
  return {
    melodyCapture,
    voice: voiceCapture > 0 ? { voiceCapture, capturedBy: sources[best].part } : { voiceCapture },
  };
}

export function scoreTake(track: PitchFrame[], input: ScoringInput): ScoreResult {
  const tol = TOLERANCE_CENTS[input.tolerance];
  const step = frameStep(track);
  const raw = voicedFrames(track, input.a4);
  const target = [...input.target].sort((a, b) => a.startMs - b.startMs);
  const totalTargetMs = target.reduce(
    (s, n) => s + Math.max(0, stableWindow(n)[1] - stableWindow(n)[0]),
    0,
  );

  // Voiced share inside the target notes (not counting silence between them).
  let voicedInNotes = 0;
  for (const n of target) {
    const [a, b] = stableWindow(n);
    voicedInNotes += framesIn(raw, a, b).length * step;
  }
  const voicedRatio = totalTargetMs > 0 ? Math.min(1, voicedInNotes / totalTargetMs) : 0;

  const empty: ScoreBreakdown = {
    total: 0,
    pitch: 0,
    timing: 0,
    stability: 0,
    inTuneRatio: 0,
    meanCents: 0,
    melodyCaptureRatio: 0,
    ...(input.others ? { voiceCaptureRatio: 0 } : {}),
  };
  if (!target.length || voicedRatio < MIN_VOICED_RATIO) {
    return {
      verdict: 'niet-gehoord',
      score: empty,
      notes: [],
      voicedRatio,
      firstOnsetMs: null,
      driftCentsPerSec: null,
    };
  }

  // Capture sources: the melody first, so its share stays exactly as without `others`.
  const sources: CaptureSource[] = [
    { part: 'melodie', notes: input.melody },
    ...(input.others ?? []).map((o) => ({ part: o.part, notes: o.notes })),
  ];
  const octave = detectOctave(raw, target, tol.orange);
  const shifted = raw.map((f) => ({ t: f.t, midi: f.midi - 12 * octave }));
  const sm = smooth(shifted);
  const onsets = noteOnsets(shifted, target);

  const notes: NoteResult[] = target.map((n, index) => {
    const [a, b] = stableWindow(n, onsets[index]);
    const span = Math.max(1, b - a);
    const rawIn = framesIn(shifted, a, b);
    const smIn = framesIn(sm, a, b);
    const vr = Math.min(1, (rawIn.length * step) / span);
    const { melodyCapture, voice } = captureOf(rawIn, n, sources, !!input.others, octave);
    if (vr < 0.3 || smIn.length < 3) {
      return {
        index,
        pitch: n.pitch,
        sungMidi: null,
        cents: null,
        voicedRatio: vr,
        inTuneRatio: 0,
        nearRatio: 0,
        score: 0,
        status: 'stil',
        onsetMs: null,
        wobbleCents: null,
        driftCentsPerSec: null,
        melodyCapture,
        ...voice,
        wrongSemitone: null,
        lyric: n.lyric,
        startMs: n.startMs,
        endMs: n.endMs,
      };
    }
    const devs = smIn.map((f) => (f.midi - n.pitch) * 100);
    const med = median(rawIn.map((f) => (f.midi - n.pitch) * 100));
    const inTune = devs.filter((d) => Math.abs(d) <= tol.green).length / devs.length;
    const near = devs.filter((d) => Math.abs(d) <= tol.orange).length / devs.length;
    // Frame credit: 1 inside green, falling to 0.25 at orange and to 0 at 1.5× orange.
    const credit = devs.reduce((acc, d) => acc + frameCredit(Math.abs(d), tol), 0) / devs.length;
    const voicedFactor = Math.min(1, vr / 0.7);
    const score = credit * voicedFactor;
    // Wobble and drift only over frames that are near the note (transitions are not wobble).
    const near100 = smIn
      .map((f, k) => ({ t: f.t / 1000, d: devs[k] }))
      .filter((x) => Math.abs(x.d) <= 100);
    const wobble = near100.length >= 3 ? std(near100.map((x) => x.d)) : null;
    const drift =
      n.endMs - n.startMs >= 600 && near100.length >= 10
        ? slope(
            near100.map((x) => x.t),
            near100.map((x) => x.d),
          )
        : null;
    const status: NoteResult['status'] =
      Math.abs(med) <= tol.green && score >= 0.6
        ? 'raak'
        : Math.abs(med) <= tol.orange * 1.4 && score >= 0.3
          ? 'bijna'
          : 'mis';
    const wrong = Math.abs(med) > 70 ? Math.round(n.pitch + med / 100) : null;
    return {
      index,
      pitch: n.pitch,
      sungMidi: n.pitch + med / 100,
      cents: med,
      voicedRatio: vr,
      inTuneRatio: inTune,
      nearRatio: near,
      score,
      status,
      onsetMs: null,
      wobbleCents: wobble,
      driftCentsPerSec: drift,
      melodyCapture,
      ...voice,
      wrongSemitone: wrong,
      lyric: n.lyric,
      startMs: n.startMs,
      endMs: n.endMs,
    };
  });

  // ---- timing: onsets of notes that start after silence or with a pitch change
  const timingScores: number[] = [];
  let firstOnsetMs: number | null = null;
  target.forEach((n, i) => {
    const prev = target[i - 1];
    const afterRest = !prev || n.startMs - prev.endMs >= 100;
    const changes = !prev || prev.pitch !== n.pitch;
    if (!afterRest && !changes) return;
    const onset = onsets[i];
    notes[i].onsetMs = onset;
    if (afterRest && firstOnsetMs === null && onset !== null) firstOnsetMs = onset;
    const err = onset === null ? ONSET_ZERO_MS : Math.abs(onset);
    timingScores.push(
      err <= ONSET_OK_MS
        ? 1
        : err >= ONSET_ZERO_MS
          ? 0
          : 1 - (err - ONSET_OK_MS) / (ONSET_ZERO_MS - ONSET_OK_MS),
    );
  });

  // Nothing usable sung on any note: no score (§9.3 "te weinig zang betekent geen score").
  if (notes.every((r) => r.status === 'stil')) {
    return {
      verdict: 'niet-gehoord',
      score: empty,
      notes,
      voicedRatio,
      firstOnsetMs: null,
      driftCentsPerSec: null,
    };
  }

  // ---- weighted aggregates
  const w = target.map((n) => Math.max(50, n.endMs - n.startMs));
  const wsum = w.reduce((a, b) => a + b, 0);
  const pitch = notes.reduce((s, r, i) => s + r.score * w[i], 0) / wsum;
  const timing = timingScores.length
    ? timingScores.reduce((a, b) => a + b, 0) / timingScores.length
    : 1;
  const longNotes = notes.filter((r) => r.endMs - r.startMs >= 600 && r.wobbleCents !== null);
  const stabNotes = longNotes.length
    ? longNotes
    : notes.filter((r) => r.endMs - r.startMs >= 300 && r.wobbleCents !== null);
  const stability = stabNotes.length
    ? stabNotes.reduce((s, r) => {
        const wob = r.wobbleCents ?? 40;
        const dr = Math.abs(r.driftCentsPerSec ?? 0);
        const st =
          Math.max(0, Math.min(1, 1 - (wob - 10) / 30)) *
          Math.max(0, Math.min(1, 1 - (dr - 15) / 60));
        return s + st;
      }, 0) / stabNotes.length
    : pitch;
  // Weighted by note length, using each note's own weight (silent notes do not count).
  let centsSum = 0;
  let centsW = 0;
  notes.forEach((r, i) => {
    if (r.cents === null) return;
    centsSum += r.cents * w[i];
    centsW += w[i];
  });
  const meanCents = centsW ? centsSum / centsW : 0;
  const capDen = notes.filter((r) => r.voicedRatio > 0).length;
  const melodyCaptureRatio = capDen
    ? notes.reduce((s, r, i) => s + r.melodyCapture * w[i], 0) / wsum
    : 0;
  const voiceCaptureRatio = capDen
    ? notes.reduce((s, r, i) => s + (r.voiceCapture ?? 0) * w[i], 0) / wsum
    : 0;
  let inTuneAll = 0;
  let inTuneDen = 0;
  for (const r of notes) {
    if (r.status === 'stil') continue;
    inTuneAll += r.inTuneRatio * (r.endMs - r.startMs);
    inTuneDen += r.endMs - r.startMs;
  }
  const total = Math.round(
    100 * (WEIGHTS.pitch * pitch + WEIGHTS.timing * timing + WEIGHTS.stability * stability),
  );
  // Raak needs a good total, no weak component (judged on the stored, rounded values) and no
  // clearly wrong note or capture by the melody or another trio voice: a whole phrase sung late,
  // or one note a tone off, is not Raak.
  const rounded = [pitch, timing, stability].map((x) => Math.round(x * 100));
  const weakest = Math.min(...rounded);
  const clearProblem = notes.some(
    (r) =>
      r.endMs - r.startMs >= 250 &&
      ((r.status === 'mis' && r.wrongSemitone !== null) ||
        r.melodyCapture >= 0.5 ||
        (r.voiceCapture ?? 0) >= 0.5),
  );
  const verdict: Verdict =
    total >= VERDICT_THRESHOLDS.raak && weakest >= VERDICT_THRESHOLDS.minComponent && !clearProblem
      ? 'raak'
      : total >= VERDICT_THRESHOLDS.bijna
        ? 'bijna'
        : 'nog-eens';
  // Overall drift across the unit (sinking or rising): trend of in-range note deviations.
  const pts = notes
    .filter((r) => r.cents !== null && Math.abs(r.cents) <= 100)
    .map((r) => ({ t: (r.startMs + r.endMs) / 2000, d: r.cents! }));
  const drift =
    pts.length >= 4
      ? slope(
          pts.map((x) => x.t),
          pts.map((x) => x.d),
        )
      : null;

  return {
    verdict,
    score: {
      total,
      pitch: Math.round(pitch * 100),
      timing: Math.round(timing * 100),
      stability: Math.round(stability * 100),
      inTuneRatio: inTuneDen ? inTuneAll / inTuneDen : 0,
      meanCents: Math.round(meanCents),
      melodyCaptureRatio,
      ...(input.others ? { voiceCaptureRatio } : {}),
      octaveShift: octave,
    },
    notes,
    voicedRatio,
    firstOnsetMs,
    driftCentsPerSec: drift,
  };
}

// ---------------------------------------------------------------- free mode (§9.4)

export type FreeClass = 'passend' | 'doorgang' | 'schurend' | 'melodie';

export interface FreeMoment {
  startMs: number;
  endMs: number;
  kind: 'mooi' | 'schuurt';
  interval: number; // semitones above (+) or below (−) the melody
  lyric?: string;
}

export interface FreeResult {
  passend: number; // 0–100
  zuiver: number;
  eigenLijn: number;
  total: number;
  verdict: Verdict;
  moments: FreeMoment[];
  voicedRatio: number;
  frames: { t: number; cls: FreeClass; inTune: boolean }[];
}

const CONSONANT = new Set([3, 4, 7, 8, 9]);

/** Classify one moment: sung pitch against melody and chord (octave-insensitive). */
export function classifyFree(
  sung: number,
  melody: number | null,
  chord: TimedChord | undefined,
): { cls: FreeClass; interval: number } {
  const chordTone = chord ? chord.pcs.includes(mod12(Math.round(sung))) : false;
  if (melody === null) return { cls: chordTone || !chord ? 'passend' : 'schurend', interval: 0 };
  const iv = Math.round(sung - melody);
  const ic = mod12(iv);
  if (ic === 0) return { cls: 'melodie', interval: iv };
  if (CONSONANT.has(ic)) return { cls: 'passend', interval: iv };
  if (ic === 5 && chordTone) return { cls: 'passend', interval: iv };
  return { cls: 'schurend', interval: iv };
}

export function scoreFree(
  track: PitchFrame[],
  melody: TimedNote[],
  chords: TimedChord[],
  tolerance: Tolerance,
  a4: number,
  durationMs: number,
): FreeResult {
  const tol = TOLERANCE_CENTS[tolerance];
  const step = frameStep(track);
  const raw = voicedFrames(track, a4);
  const sm = smooth(raw);
  const chordAtMs = (t: number) => chords.find((c) => c.startMs <= t && c.endMs > t);
  const frames: FreeResult['frames'] = [];
  for (const f of sm) {
    const m = noteAt(melody, f.t);
    const { cls } = classifyFree(f.midi, m ? m.pitch : null, chordAtMs(f.t));
    const dev = Math.abs(f.midi - Math.round(f.midi)) * 100;
    frames.push({ t: f.t, cls, inTune: dev <= tol.green });
  }
  // Short dissonances that resolve by step count as passing notes.
  let i = 0;
  while (i < frames.length) {
    if (frames[i].cls !== 'schurend') {
      i++;
      continue;
    }
    let j = i;
    while (
      j < frames.length &&
      frames[j].cls === 'schurend' &&
      frames[j].t - frames[Math.max(j - 1, i)].t < 60
    )
      j++;
    const dur = (frames[j - 1]?.t ?? frames[i].t) - frames[i].t + step;
    const next = frames[j];
    if (
      dur <= 250 &&
      next &&
      next.cls === 'passend' &&
      Math.abs(sm[j].midi - sm[j - 1].midi) <= 2.5
    ) {
      for (let k = i; k < j; k++) frames[k].cls = 'doorgang';
    }
    i = j;
  }
  const voiced = frames.length;
  const voicedRatio = durationMs > 0 ? Math.min(1, (voiced * step) / durationMs) : 0;
  if (voiced * step < 1000 || voicedRatio < 0.15) {
    return {
      passend: 0,
      zuiver: 0,
      eigenLijn: 0,
      total: 0,
      verdict: 'niet-gehoord',
      moments: [],
      voicedRatio,
      frames,
    };
  }
  // Long stretches on the melody count against "passend" as "no second voice".
  const passendCount = frames.filter((f) => f.cls === 'passend' || f.cls === 'doorgang').length;
  const melodyCount = frames.filter((f) => f.cls === 'melodie').length;
  const passend = (passendCount + melodyCount * 0.5) / voiced;
  const zuiver = frames.filter((f) => f.inTune).length / voiced;
  const eigenLijn = 1 - melodyCount / voiced;
  const total = Math.round(100 * (0.45 * passend + 0.35 * zuiver + 0.2 * eigenLijn));
  // Same rule as the given line: Raak also needs every part (rounded) at least at the minimum.
  const weakestFree = Math.min(...[passend, zuiver, eigenLijn].map((x) => Math.round(x * 100)));
  const verdict: Verdict =
    total >= VERDICT_THRESHOLDS.raak && weakestFree >= VERDICT_THRESHOLDS.minComponent
      ? 'raak'
      : total >= VERDICT_THRESHOLDS.bijna
        ? 'bijna'
        : 'nog-eens';

  // Moments: consonant, in-tune stretches ≥ 500 ms on a third or sixth; dissonant stretches ≥ 300 ms.
  const moments: FreeMoment[] = [];
  let s = 0;
  while (s < frames.length) {
    const f = frames[s];
    const m = noteAt(melody, f.t);
    const iv = m ? Math.round(sm[s].midi - m.pitch) : 0;
    const good = f.cls === 'passend' && f.inTune && [3, 4, 8, 9].includes(mod12(iv));
    const bad = f.cls === 'schurend';
    if (!good && !bad) {
      s++;
      continue;
    }
    let e = s;
    while (
      e + 1 < frames.length &&
      frames[e + 1].t - frames[e].t < 60 &&
      (good
        ? frames[e + 1].cls === 'passend' && frames[e + 1].inTune
        : bad
          ? frames[e + 1].cls === 'schurend'
          : frames[e + 1].cls === f.cls)
    )
      e++;
    const dur = frames[e].t - f.t + step;
    if (good && dur >= 500)
      moments.push({
        startMs: f.t,
        endMs: frames[e].t + step,
        kind: 'mooi',
        interval: iv,
        lyric: m?.lyric,
      });
    if (bad && dur >= 300)
      moments.push({
        startMs: f.t,
        endMs: frames[e].t + step,
        kind: 'schuurt',
        interval: iv,
        lyric: m?.lyric,
      });
    s = e + 1;
  }
  const best = moments
    .filter((m) => m.kind === 'mooi')
    .sort((a, b) => b.endMs - b.startMs - (a.endMs - a.startMs))
    .slice(0, 3);
  const worst = moments
    .filter((m) => m.kind === 'schuurt')
    .sort((a, b) => b.endMs - b.startMs - (a.endMs - a.startMs))
    .slice(0, 3);
  return {
    passend: Math.round(passend * 100),
    zuiver: Math.round(zuiver * 100),
    eigenLijn: Math.round(eigenLijn * 100),
    total,
    verdict,
    moments: [...best, ...worst].sort((a, b) => a.startMs - b.startMs),
    voicedRatio,
    frames,
  };
}

/** Live colour for the free mode: classification of the most recent smoothed frame. */
export function liveFreeClass(
  midi: number,
  melody: number | null,
  chord: TimedChord | undefined,
  tolerance: Tolerance,
): { cls: FreeClass; inTune: boolean } {
  const { cls } = classifyFree(midi, melody, chord);
  const dev = Math.abs(midi - Math.round(midi)) * 100;
  return { cls, inTune: dev <= TOLERANCE_CENTS[tolerance].green };
}
