/**
 * Phrase and section detection from the data itself (briefing §4.2): phrases
 * from rests and long notes in the melody, sized to the chosen phrase length;
 * sections from repetition when no chord sheet or import provided them.
 */
import { barBeats, metricWeight } from './theory';
import { msPerBeat, songEnd } from './timeline';
import type { Note, Phrase, Section, Song } from './types';

export type PhraseLength = 'kort' | 'regel' | 'couplet';

export const PHRASE_TARGET_SECONDS: Record<PhraseLength, number> = {
  kort: 3,
  regel: 9,
  couplet: Infinity,
};

interface Boundary {
  index: number; // note index where a new phrase starts
  strength: number;
}

function boundaryCandidates(notes: Note[], meter: [number, number]): Boundary[] {
  const durs = notes.map((n) => n.dur).sort((a, b) => a - b);
  const median = durs[Math.floor(durs.length / 2)] ?? 1;
  const out: Boundary[] = [];
  for (let i = 1; i < notes.length; i++) {
    const prev = notes[i - 1];
    const gap = notes[i].start - (prev.start + prev.dur);
    let s = 0;
    if (gap >= 1 - 1e-6) s += 4;
    else if (gap >= 0.5 - 1e-6) s += 3;
    else if (gap > 1e-6) s += 2;
    if (prev.dur >= 2 - 1e-6 || prev.dur >= median * 3) s += 2;
    else if (prev.dur >= 1.5 - 1e-6 && prev.dur >= median * 2) s += 1;
    if (prev.lyric && /[.,;:!?]$/.test(prev.lyric)) s += 1.5;
    const w = metricWeight(notes[i].start, meter);
    if (w === 2) s += 0.5;
    // A pickup (short note just before a downbeat) is a natural phrase start.
    const bar = barBeats(meter);
    const toNextBar = bar - (((notes[i].start % bar) + bar) % bar);
    if (toNextBar <= 1 + 1e-6 && toNextBar > 1e-6 && notes[i].dur <= 1 + 1e-6 && s > 0) s += 0.5;
    if (s > 0) out.push({ index: i, strength: s });
  }
  return out;
}

/**
 * Split the melody notes inside a section into phrases whose duration is
 * close to the target length, preferring strong boundaries.
 */
export function splitPhrases(
  melody: Note[],
  span: { start: number; end: number },
  meter: [number, number],
  bpm: number,
  length: PhraseLength = 'regel',
): Phrase[] {
  const notes = melody
    .filter((n) => n.start >= span.start - 1e-6 && n.start < span.end - 1e-6)
    .sort((a, b) => a.start - b.start);
  if (!notes.length) return [{ start: span.start, end: span.end }];
  const target = PHRASE_TARGET_SECONDS[length];
  const lastEnd = (j: number) => Math.min(span.end, notes[j].start + notes[j].dur);
  if (!Number.isFinite(target)) return [{ start: notes[0].start, end: lastEnd(notes.length - 1) }];

  const mpb = msPerBeat(bpm) / 1000;
  const cands = boundaryCandidates(notes, meter);
  const strengthAt = new Map(cands.map((c) => [c.index, c.strength]));
  // Positions where a phrase may start: 0 plus candidates; also bar lines as weak fallback.
  const starts = [0, ...cands.map((c) => c.index)];
  for (let i = 1; i < notes.length; i++) {
    if (!strengthAt.has(i) && metricWeight(notes[i].start, meter) === 2) {
      strengthAt.set(i, 0.25);
      starts.push(i);
    }
  }
  starts.sort((a, b) => a - b);
  const pos = [...new Set(starts), notes.length];

  const n = pos.length;
  const dp = new Array<number>(n).fill(Infinity);
  const prevIdx = new Array<number>(n).fill(-1);
  dp[0] = 0;
  for (let k = 1; k < n; k++) {
    for (let j = 0; j < k; j++) {
      if (!Number.isFinite(dp[j])) continue;
      const a = pos[j];
      const b = pos[k] - 1;
      const sec = (lastEnd(b) - notes[a].start) * mpb;
      let cost = 4 * ((sec - target) / target) ** 2;
      if (b - a < 1 && sec < target * 0.6) cost += 2; // lone short note
      const bonus = k < n - 1 ? 0.06 * (strengthAt.get(pos[k]) ?? 0) : 0;
      const weakPenalty = k < n - 1 && (strengthAt.get(pos[k]) ?? 0) < 2 ? 0.4 : 0;
      const total = dp[j] + cost - bonus + weakPenalty;
      if (total < dp[k]) {
        dp[k] = total;
        prevIdx[k] = j;
      }
    }
  }
  const cuts: number[] = [];
  let k = n - 1;
  while (k > 0) {
    cuts.push(pos[k]);
    k = prevIdx[k];
  }
  cuts.reverse();
  const phrases: Phrase[] = [];
  let from = 0;
  for (const c of cuts) {
    phrases.push({ start: notes[from].start, end: lastEnd(c - 1) });
    from = c;
  }
  return phrases;
}

export function rephraseSong(song: Song, length: PhraseLength): Song {
  return {
    ...song,
    sections: song.sections.map((s) =>
      s.manualPhrases
        ? s
        : { ...s, phrases: splitPhrases(song.melody, s, song.meter, song.bpm, length) },
    ),
  };
}

/** Phrases for a section at the requested length (manual phrases win). */
export function phrasesFor(song: Song, section: Section, length: PhraseLength): Phrase[] {
  if (section.manualPhrases && section.phrases.length) return section.phrases;
  return splitPhrases(song.melody, section, song.meter, song.bpm, length);
}

// ---------------------------------------------------------------- sections

function phraseSignature(notes: Note[], phrase: Phrase): string {
  const inside = notes.filter((n) => n.start >= phrase.start - 1e-6 && n.start < phrase.end - 1e-6);
  if (!inside.length) return '';
  const p0 = inside[0].pitch;
  return inside.map((n) => `${n.pitch - p0}:${Math.round(n.dur * 4)}`).join(',');
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const A = a.split(',');
  const B = b.split(',');
  const len = Math.max(A.length, B.length);
  let same = 0;
  for (let i = 0; i < Math.min(A.length, B.length); i++) if (A[i] === B[i]) same++;
  return same / len;
}

/**
 * Automatic sections when nothing else is known: group 'regel' phrases into
 * blocks at the strongest rests, then label blocks by melodic repetition.
 * The most repeated block becomes 'Refrein' when it repeats at least twice.
 */
export function autoSections(
  song: Pick<Song, 'melody' | 'chords' | 'sections' | 'meter' | 'bpm'>,
): Section[] {
  const end = songEnd(song);
  const all = { start: 0, end };
  const phrases = splitPhrases(song.melody, all, song.meter, song.bpm, 'regel');
  if (phrases.length <= 2) {
    return [{ id: 'heel', label: 'Heel lied', start: 0, end, phrases }];
  }
  // Blocks of 2–4 phrases, cut where the gap between phrases is largest.
  const blocks: Phrase[][] = [];
  let current: Phrase[] = [];
  for (let i = 0; i < phrases.length; i++) {
    current.push(phrases[i]);
    const gap = i + 1 < phrases.length ? phrases[i + 1].start - phrases[i].end : Infinity;
    const bar = barBeats(song.meter);
    if (
      current.length >= 4 ||
      (current.length >= 2 && gap >= bar - 1e-6) ||
      i === phrases.length - 1
    ) {
      blocks.push(current);
      current = [];
    }
  }
  if (current.length) blocks.push(current);
  const sigs = blocks.map((b) => b.map((p) => phraseSignature(song.melody, p)).join('|'));
  const labels: number[] = [];
  const reps: string[] = [];
  for (const s of sigs) {
    let found = -1;
    reps.forEach((r, i) => {
      if (found < 0 && similarity(r.replace(/\|/g, ','), s.replace(/\|/g, ',')) >= 0.8) found = i;
    });
    if (found < 0) {
      reps.push(s);
      found = reps.length - 1;
    }
    labels.push(found);
  }
  const counts = labels.reduce<Record<number, number>>(
    (acc, l) => ({ ...acc, [l]: (acc[l] ?? 0) + 1 }),
    {},
  );
  const chorus = Object.entries(counts).find(([l, c]) => c >= 2 && Number(l) > 0)?.[0];
  const counters: Record<string, number> = {};
  return blocks.map((b, i) => {
    const letter = labels[i];
    let label: string;
    if (chorus !== undefined && String(letter) === chorus) label = 'Refrein';
    else if (reps.length <= 2 && chorus !== undefined) label = 'Couplet';
    else label = `Deel ${String.fromCharCode(65 + letter)}`;
    counters[label] = (counters[label] ?? 0) + 1;
    const total = labels.filter((l, j) => j <= i && blocks[j] && l === letter).length;
    const shown = labels.filter((l) => l === letter).length > 1 ? `${label} ${total}` : label;
    const start = i === 0 ? 0 : b[0].start;
    const stop = i + 1 < blocks.length ? blocks[i + 1][0].start : end;
    return { id: `s${i + 1}`, label: shown, start, end: stop, phrases: b };
  });
}
