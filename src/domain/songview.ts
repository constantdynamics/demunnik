/**
 * The practice view of a song for one singer: transposed, with all second
 * voices (authored + engine) fitted to the singer's range.
 */
import { explainLine } from './explain';
import {
  choosePlacement,
  effectivePlacement,
  generateLine,
  ENGINE_KINDS,
  intervalFamilyShare,
  outCost as rangeOutCost,
  KIND_LABEL,
  KIND_LEVEL,
  type VoiceRange,
} from './harmony';
import { phrasesFor, type PhraseLength } from './phrasing';
import { parseKey, transposeChordSymbol, transposeKey, type KeyInfo } from './theory';
import { songEnd, transposeNotes } from './timeline';
import type {
  HarmonyKind,
  HarmonyLine,
  Note,
  Phrase,
  Placement,
  Section,
  Song,
  StyleId,
} from './types';

export interface SongView {
  song: Song;
  key: KeyInfo;
  keyName: string;
  melody: Note[];
  chords: Song['chords'];
  placement: Placement;
  lines: HarmonyLine[];
  end: number;
  range: VoiceRange; // extra (D32): the singer's range this view was fitted to
}

export const STYLE_PRESETS: Record<
  string,
  { style: StyleId; label: string; levels: [number, number]; explain: string }
> = {
  'folk-boven': {
    style: 'folk-boven',
    label: 'Folk boven',
    levels: [2, 4],
    explain: 'Terts boven de melodie, vooral waar het lied opengaat (het refrein).',
  },
  'duet-parallel': {
    style: 'duet-parallel',
    label: 'Duet parallel',
    levels: [2, 3],
    explain: 'Doorlopend tweestemmig, zacht en dicht bij elkaar, grotendeels parallel.',
  },
  'pop-backing': {
    style: 'pop-backing',
    label: 'Pop-backing',
    levels: [3, 4],
    explain: 'Akkoordtonen met langere noten; afwisselend solo en samen.',
  },
  close: {
    style: 'close',
    label: 'Close harmony',
    levels: [3, 4],
    explain: 'Krap tegen de melodie, binnen een terts tot een sext.',
  },
  // Presets for the PO's own songs (bijlage A).
  'country-roads': {
    style: 'folk-boven',
    label: 'Country Roads · folk boven',
    levels: [2, 4],
    explain:
      'Invallen waar het lied opengaat, vooral in het refrein; een terts boven vasthouden; luisteren naar de samenklank.',
  },
  'somethin-stupid': {
    style: 'duet-parallel',
    label: "Somethin' Stupid · duet parallel",
    levels: [2, 3],
    explain: 'Een heel lied tweestemmig volhouden zonder naar de melodie getrokken te worden.',
  },
  'when-youre-gone': {
    style: 'pop-backing',
    label: "When You're Gone · pop-backing",
    levels: [3, 4],
    explain: 'Wisselen tussen melodie en tweede stem; invallen; harmonie in een ander octaaf.',
  },
};

export function presetStyle(song: Song): StyleId | undefined {
  return song.stylePreset ? STYLE_PRESETS[song.stylePreset]?.style : undefined;
}

/**
 * Shift a fixed line by whole octaves so it fits the range best. One or two
 * semitones over the edge are tolerated; drifting far from the melody or
 * crossing to the other side of it is avoided (it would change the line).
 */
export function fitLineToRange(
  line: HarmonyLine,
  range: VoiceRange,
  melody: Note[] = [],
): HarmonyLine {
  if (!line.notes.length) return line;
  let best = 0;
  let bestScore = Infinity;
  const center = (range.lowest + range.highest) / 2;
  const melAvg = melody.length ? melody.reduce((s, n) => s + n.pitch, 0) / melody.length : null;
  const design = line.placement ?? effectivePlacement(line.notes, melody, 'onder');
  const outOf = (p: number) =>
    p < range.lowest ? range.lowest - p : p > range.highest ? p - range.highest : 0;
  const shifts = [0, -12, 12, -24, 24];
  // Leaving the tolerance band (more than two semitones out) is never chosen when avoidable.
  const inBand = shifts.filter((k) => line.notes.every((n) => outOf(n.pitch + k) <= 2));
  for (const k of inBand.length ? inBand : shifts) {
    let outCost = 0;
    let sum = 0;
    for (const n of line.notes) {
      const p = n.pitch + k;
      outCost += rangeOutCost(outOf(p));
      sum += p;
    }
    const avg = sum / line.notes.length;
    const melDist = melAvg === null ? 0 : Math.abs(avg - melAvg);
    const shifted = line.notes.map((n) => ({ ...n, pitch: n.pitch + k }));
    const flipped = melody.length > 0 && effectivePlacement(shifted, melody, design) !== design;
    const score =
      outCost +
      Math.abs(avg - center) * 0.3 +
      Math.max(0, melDist - 12) * 2.5 +
      (Math.abs(k) / 12) * 2 +
      (flipped ? 4 : 0);
    if (score < bestScore - 1e-9) {
      best = k;
      bestScore = score;
    }
  }
  if (!best) return line;
  const notes = line.notes.map((n) => ({ ...n, pitch: n.pitch + best }));
  // A written or imported line keeps its side of the melody (D37): when the octave that
  // fits your range would put it on the other side, the melody moves along with it.
  // Only one octave: a melody two octaves away would no longer sound like the song.
  if (
    line.source !== 'engine' &&
    Math.abs(best) === 12 &&
    melody.length > 0 &&
    effectivePlacement(notes, melody, design) !== design
  ) {
    return {
      ...line,
      notes,
      octaveShift: (line.octaveShift ?? 0) + best,
      placement: design,
      melodyShift: best,
      remarks: [
        ...(line.remarks ?? []),
        `Deze stem en de melodie klinken een octaaf ${best < 0 ? 'lager' : 'hoger'}: zo ligt hij in je bereik en blijft hij ${design} de melodie.`,
      ],
    };
  }
  return {
    ...line,
    notes,
    octaveShift: (line.octaveShift ?? 0) + best,
    placement: effectivePlacement(notes, melody, line.placement ?? 'onder'),
    remarks: [
      ...(line.remarks ?? []),
      `${Math.abs(best) === 12 ? 'Een octaaf' : 'Twee octaven'} ${best < 0 ? 'lager' : 'hoger'} gelegd, zodat hij in je bereik ligt.`,
    ],
  };
}

const NOMINAL: Partial<Record<HarmonyKind, { fam: string; side: Placement }>> = {
  'terts-boven': { fam: 'terts', side: 'boven' },
  'terts-onder': { fam: 'terts', side: 'onder' },
  'sext-onder': { fam: 'sext', side: 'onder' },
};

/**
 * Name parallel lines by what they sound like after an octave shift
 * ("Terts boven" an octave lower sounds as a sixth below), and drop engine
 * lines that became (nearly) identical to another one.
 */
function honestLines(lines: HarmonyLine[], melody: Note[]): HarmonyLine[] {
  const named = lines.map((l) => {
    const nominal = NOMINAL[l.kind];
    // Only a line that was really moved by octaves gets a new name.
    if (l.source !== 'engine' || !nominal || !l.notes.length || !l.octaveShift) return l;
    const { fam, share } = intervalFamilyShare(l.notes, melody);
    const dominant = share >= 0.5 ? fam : undefined;
    const side = l.placement ?? nominal.side;
    if (dominant === nominal.fam && side === nominal.side) return l;
    if (!dominant && side === nominal.side) return l;
    const label = KIND_LABEL[l.kind].toLowerCase();
    const moved = Math.abs(l.octaveShift) >= 24 ? 'twee octaven' : 'een octaaf';
    const sounding = dominant
      ? `${dominant.charAt(0).toUpperCase()}${dominant.slice(1)} ${side}`
      : side === 'boven'
        ? 'Boven'
        : 'Onder';
    return {
      ...l,
      name: `${sounding} (${label}, verplaatst)`,
      explain: dominant
        ? `Een ${label}, ${moved} verplaatst voor je bereik: klinkt als een ${dominant} ${side} de melodie.`
        : `Een ${label}, ${moved} verplaatst voor je bereik: ligt nu ${side} de melodie.`,
    };
  });
  const same = (a: HarmonyLine, b: HarmonyLine) => {
    if (!a.notes.length || a.notes.length !== b.notes.length) return false;
    let eq = 0;
    a.notes.forEach((n, i) => {
      if (b.notes[i].pitch === n.pitch && Math.abs(b.notes[i].start - n.start) < 1e-6) eq++;
    });
    return eq / a.notes.length >= 0.9;
  };
  const out: HarmonyLine[] = [];
  for (const l of named) {
    const twin = out.find((o) => o.source === 'engine' && l.source === 'engine' && same(o, l));
    if (!twin) {
      out.push(l);
      continue;
    }
    // Keep the line whose name matches what it sounds like.
    if (twin.explain && !l.explain) out[out.indexOf(twin)] = l;
  }
  return out;
}

const viewCache = new Map<string, SongView>();

export function songView(
  song: Song,
  range: VoiceRange,
  opts: { transpose?: number; placement?: Placement } = {},
): SongView {
  const t = opts.transpose ?? song.transpose ?? 0;
  const cacheKey = JSON.stringify([
    song.id,
    song.createdAt,
    song.melody.length,
    song.harmonies.length,
    song.chords.length,
    (song as { updatedAt?: string }).updatedAt,
    t,
    range,
    opts.placement ?? song.placement,
    song.stylePreset,
    song.key,
    song.sections.map((s) => [s.start, s.end, s.label, s.together]),
  ]);
  const cached = viewCache.get(cacheKey);
  if (cached && cached.song === song) return cached;
  const keyName = transposeKey(song.key, t);
  const key = parseKey(keyName);
  const melody = transposeNotes(song.melody, t);
  const chords = song.chords.map((c) => ({
    ...c,
    symbol: transposeChordSymbol(c.symbol, t, key.flats),
  }));
  const style = presetStyle(song);
  const preferred: Placement | undefined = style === 'folk-boven' ? 'boven' : undefined;
  const placement = opts.placement ?? song.placement ?? choosePlacement(melody, range, preferred);
  const input = {
    melody,
    chords,
    key,
    meter: song.meter,
    range,
    placement,
    sections: song.sections,
  };
  // Explanations are recomputed for the sounding key and octave (never stale).
  const authored = song.harmonies.map((h) => {
    const fitted = fitLineToRange({ ...h, notes: transposeNotes(h.notes, t) }, range, melody);
    // Explained against the melody as it sounds with this line (D37: moved along or not).
    const shift = fitted.melodyShift ?? 0;
    const heard = shift ? melody.map((n) => ({ ...n, pitch: n.pitch + shift })) : melody;
    return { ...fitted, notes: explainLine(fitted.notes, heard, chords) };
  });
  // Warm-ups bring their own exercise line; no engine lines there.
  const engine =
    melody.length && !song.id.startsWith('opwarmer:')
      ? ENGINE_KINDS.map((k) =>
          generateLine(k, input, {
            style:
              k === 'akkoordtonen' && (style === 'pop-backing' || style === 'close')
                ? style
                : undefined,
          }),
        )
      : [];
  // A style line for the preset (e.g. folk-boven: third above only in the chorus).
  if (melody.length && style === 'folk-boven' && engine.length) {
    engine.push({
      ...generateLine('terts-boven', input, { style }),
      name: 'Terts boven · refrein',
    });
  }
  if (melody.length && style === 'duet-parallel' && engine.length) {
    const kind = placement === 'boven' ? 'terts-boven' : 'terts-onder';
    engine.push({ ...generateLine(kind, input, { style }), name: `${KIND_LABEL[kind]} · samen` });
  }
  const view: SongView = {
    song,
    key,
    keyName,
    melody,
    chords,
    placement,
    lines: honestLines([...authored, ...engine], melody).sort(
      (a, b) => (a.level ?? KIND_LEVEL[a.kind]) - (b.level ?? KIND_LEVEL[b.kind]),
    ),
    end: songEnd(song),
    range: { lowest: range.lowest, highest: range.highest },
  };
  if (viewCache.size > 30) viewCache.clear();
  viewCache.set(cacheKey, view);
  return view;
}

export function lineById(view: SongView, id: string | undefined): HarmonyLine | undefined {
  if (!id) return undefined;
  return view.lines.find((l) => l.id === id);
}

/** The line the coach suggests for this song (preset style first, then by level). */
export function suggestedLine(view: SongView, level?: number): HarmonyLine | undefined {
  const lines = view.lines.filter((l) => l.notes.length);
  if (level !== undefined) {
    const at = lines.filter((l) => (l.level ?? 0) === level);
    if (at.length) return at.find((l) => l.source === 'auteur') ?? at[0];
  }
  const style = presetStyle(view.song);
  if (style) {
    const styled = lines.find((l) => l.style === style);
    if (styled) return styled;
  }
  const placementKind = view.placement === 'boven' ? 'terts-boven' : 'terts-onder';
  return lines.find((l) => l.id === `engine:${placementKind}`) ?? lines[0];
}

// ---------------------------------------------------------------- units

/** A practice unit: one phrase, a pair of phrases, a section or the whole song. */
export interface Unit {
  key: string; // 'p3', 'p2-3', 'sectie', 'lied'
  sectionId: string;
  span: Phrase;
  phraseIndex?: number;
  label: string;
}

export function sectionPhrases(view: SongView, section: Section, length: PhraseLength): Phrase[] {
  return phrasesFor(view.song, section, length);
}

export function unitFor(
  view: SongView,
  sectionId: string,
  unitKey: string,
  length: PhraseLength,
): Unit | null {
  if (unitKey === 'lied') {
    const first = view.song.sections[0];
    const notes = view.melody;
    const start = notes.length ? Math.min(...notes.map((n) => n.start)) : 0;
    return {
      key: 'lied',
      sectionId: first?.id ?? 'heel',
      span: { start, end: view.end },
      label: 'Hele lied',
    };
  }
  const section = view.song.sections.find((s) => s.id === sectionId) ?? view.song.sections[0];
  if (!section) return null;
  const phrases = sectionPhrases(view, section, length);
  if (unitKey === 'sectie') {
    const start = phrases[0]?.start ?? section.start;
    const end = phrases[phrases.length - 1]?.end ?? section.end;
    return { key: 'sectie', sectionId: section.id, span: { start, end }, label: section.label };
  }
  const m = /^p(\d+)(?:-(\d+))?$/.exec(unitKey);
  if (!m) return null;
  const a = Math.min(Number(m[1]), phrases.length - 1);
  const b = m[2] !== undefined ? Math.min(Number(m[2]), phrases.length - 1) : a;
  if (a < 0 || !phrases[a]) return null;
  return {
    key: a === b ? `p${a}` : `p${a}-${b}`,
    sectionId: section.id,
    span: { start: phrases[a].start, end: phrases[b].end },
    phraseIndex: a === b ? a : undefined,
    label: a === b ? `Frase ${a + 1}` : `Frase ${a + 1}–${b + 1}`,
  };
}
