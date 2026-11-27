/**
 * Chord sheet parser (briefing §10.2 b): "chords above lyrics" text as copied
 * from anywhere, or ChordPro. Extracts chords, sections ([Refrein], {soc}) and
 * a bar layout. Lyrics are optional ("alleen akkoorden bewaren").
 */
import { barBeats, estimateKey, isChordSymbol } from '../domain/theory';
import type { ChordEvent, Section } from '../domain/types';

export interface ChordSheetOptions {
  meter: [number, number];
  chordsPerBar: 1 | 2;
  keepLyrics: boolean;
}

export interface ChordSheetResult {
  format: 'akkoorden-boven-tekst' | 'chordpro';
  title?: string;
  artist?: string;
  key: string;
  bpm?: number;
  meter: [number, number];
  chords: ChordEvent[];
  sections: Section[];
  lyrics: { sectionId: string; text: string }[];
  bars: number;
  warnings: string[];
}

const SECTION_WORDS: [RegExp, string][] = [
  [/^(pre-?chorus|pre-?refrein|voorrefrein)/i, 'Voorrefrein'],
  [/^(chorus|refrein|refrain)/i, 'Refrein'],
  [/^(verse|couplet|vers|strofe)/i, 'Couplet'],
  [/^(bridge|brug)/i, 'Brug'],
  [/^intro/i, 'Intro'],
  [/^(outro|coda|ending|slot)/i, 'Slot'],
  [/^(instrumental|instrumentaal|solo|interlude|tussenspel)/i, 'Instrumentaal'],
];

function sectionLabel(raw: string): string | null {
  const t = raw
    .trim()
    .replace(/^[[(]|[\])]$/g, '')
    .replace(/:$/, '')
    .trim();
  for (const [re, label] of SECTION_WORDS) {
    const m = re.exec(t);
    if (m) {
      const num = /(\d+)/.exec(t.slice(m[0].length));
      return num ? `${label} ${num[1]}` : label;
    }
  }
  return null;
}

function headerOf(line: string): string | null {
  const t = line.trim();
  if (!t) return null;
  if (
    /^\[[^\]]+\]$/.test(t) ||
    /^\([^)]+\)$/.test(t) ||
    /^[A-Za-z][A-Za-z -]*\d*:$/.test(t) ||
    /^[A-Za-z][A-Za-z -]*\d*$/.test(t)
  ) {
    return sectionLabel(t);
  }
  return null;
}

const IGNORE = /^(\||\|\||-+|\/|\.|x\d+|\(x\d+\)|\d+x|n\.?c\.?|%|:\|\||\|\|:)$/i;

function chordTokens(line: string): string[] | null {
  const tokens = line.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;
  let chords = 0;
  for (const tok of tokens) {
    const clean = tok.replace(/^[|(]+|[|)]+$/g, '');
    if (!clean || IGNORE.test(tok) || IGNORE.test(clean)) continue;
    if (isChordSymbol(clean)) chords++;
    else return null;
  }
  return chords ? tokens : null;
}

interface BarItem {
  symbols: (string | null)[]; // null = continue previous chord (beat placeholder)
}

/** Turn one chord line into bars. With '|' the bars are explicit. */
function lineToBars(tokens: string[], chordsPerBar: 1 | 2): BarItem[] {
  const repeat = tokens.map((t) => /^\(?x(\d+)\)?$|^\(?(\d+)x\)?$/i.exec(t)).find(Boolean);
  const times = repeat ? Number(repeat[1] ?? repeat[2]) : 1;
  const hasBars = tokens.some((t) => t.includes('|'));
  let bars: BarItem[] = [];
  if (hasBars) {
    const joined = tokens.join(' ').replace(/\|\|:|:\|\||\|\|/g, '|');
    for (const part of joined.split('|')) {
      const ts = part
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .filter((t) => !/^\(?x\d+\)?$|^\(?\d+x\)?$/i.test(t));
      if (!ts.length) continue;
      const symbols = ts.map((t) =>
        t === '.' || t === '/' || t === '-' ? null : t === '%' ? null : t,
      );
      bars.push({ symbols });
    }
  } else {
    const chords = tokens
      .filter((t) => isChordSymbol(t.replace(/^[(]+|[)]+$/g, '')))
      .map((t) => t.replace(/^[(]+|[)]+$/g, ''));
    if (chordsPerBar === 1) bars = chords.map((c) => ({ symbols: [c] }));
    else for (let i = 0; i < chords.length; i += 2) bars.push({ symbols: chords.slice(i, i + 2) });
  }
  const out: BarItem[] = [];
  for (let i = 0; i < times; i++) out.push(...bars);
  return out;
}

function isChordPro(text: string): boolean {
  return (
    /\{(title|t|soc|start_of_chorus|sov|start_of_verse|c|comment|key|artist|subtitle|st)\s*[:}]/i.test(
      text,
    ) || /\[[A-G][^\]\s]{0,10}\][a-z]/i.test(text)
  );
}

export function parseChordSheet(text: string, opts: ChordSheetOptions): ChordSheetResult {
  return isChordPro(text) ? parseChordPro(text, opts) : parseChordsOverLyrics(text, opts);
}

interface Builder {
  sections: { label: string; bars: BarItem[]; lyrics: string[] }[];
}

function finish(
  b: Builder,
  opts: ChordSheetOptions,
  format: ChordSheetResult['format'],
  meta: Partial<ChordSheetResult>,
  warnings: string[],
): ChordSheetResult {
  const meter = meta.meter ?? opts.meter;
  const bar = barBeats(meter);
  const chords: ChordEvent[] = [];
  const sections: Section[] = [];
  const lyrics: { sectionId: string; text: string }[] = [];
  const counts: Record<string, number> = {};
  const totals: Record<string, number> = {};
  for (const s of b.sections) totals[s.label] = (totals[s.label] ?? 0) + 1;
  let t = 0;
  let prevSymbol: string | null = null;
  // Sections without chords repeat the last section with the same label.
  const byLabel = new Map<string, BarItem[]>();
  b.sections.forEach((s, idx) => {
    let bars = s.bars;
    if (!bars.length && byLabel.has(s.label)) bars = byLabel.get(s.label)!;
    if (!bars.length) return;
    byLabel.set(s.label, bars);
    counts[s.label] = (counts[s.label] ?? 0) + 1;
    const label =
      totals[s.label] > 1 && !/\d$/.test(s.label) ? `${s.label} ${counts[s.label]}` : s.label;
    const id = `${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${idx}`;
    const start = t;
    for (const barItem of bars) {
      const n = barItem.symbols.length;
      barItem.symbols.forEach((sym, i) => {
        const at = t + (i * bar) / n;
        const symbol = sym ?? prevSymbol;
        if (symbol && symbol !== prevSymbol) chords.push({ start: at, symbol });
        if (symbol) prevSymbol = symbol;
      });
      t += bar;
    }
    sections.push({ id, label, start, end: t, phrases: [], together: undefined });
    if (opts.keepLyrics && s.lyrics.length)
      lyrics.push({ sectionId: id, text: s.lyrics.join('\n') });
  });
  if (!chords.length)
    warnings.push('Ik vond geen akkoorden. Staan de akkoorden op een eigen regel boven de tekst?');
  const key = meta.key ?? estimateKey(chords.map((c) => c.symbol));
  return {
    format,
    title: meta.title,
    artist: meta.artist,
    key,
    bpm: meta.bpm,
    meter,
    chords,
    sections,
    lyrics,
    bars: Math.round(t / bar),
    warnings,
  };
}

function parseChordsOverLyrics(text: string, opts: ChordSheetOptions): ChordSheetResult {
  const lines = text.replace(/\r/g, '').split('\n');
  const b: Builder = { sections: [] };
  const warnings: string[] = [];
  const current = () => {
    if (!b.sections.length) b.sections.push({ label: 'Heel lied', bars: [], lyrics: [] });
    return b.sections[b.sections.length - 1];
  };
  let title: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const header = headerOf(line);
    if (header) {
      b.sections.push({ label: header, bars: [], lyrics: [] });
      continue;
    }
    const tokens = chordTokens(line);
    if (tokens) {
      current().bars.push(...lineToBars(tokens, opts.chordsPerBar));
      continue;
    }
    if (!title && !b.sections.length && i < 3 && !/[.,]/.test(line) && line.trim().length < 60) {
      title = line.trim();
      continue;
    }
    current().lyrics.push(line.trimEnd());
  }
  // A leading "Heel lied" with nothing in it is dropped.
  b.sections = b.sections.filter(
    (s, i) => !(i === 0 && s.label === 'Heel lied' && !s.bars.length && !s.lyrics.length),
  );
  return finish(b, opts, 'akkoorden-boven-tekst', { title }, warnings);
}

function parseChordPro(text: string, opts: ChordSheetOptions): ChordSheetResult {
  const lines = text.replace(/\r/g, '').split('\n');
  const b: Builder = { sections: [] };
  const warnings: string[] = [];
  const meta: Partial<ChordSheetResult> = {};
  let inside: string | null = null;
  const current = () => {
    if (!b.sections.length) b.sections.push({ label: inside ?? 'Couplet', bars: [], lyrics: [] });
    return b.sections[b.sections.length - 1];
  };
  const open = (label: string) => {
    inside = label;
    b.sections.push({ label, bars: [], lyrics: [] });
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const dir = /^\{([a-z_]+)\s*(?::\s*(.*))?\}$/i.exec(line);
    if (dir) {
      const name = dir[1].toLowerCase();
      const val = (dir[2] ?? '').trim();
      if (name === 'title' || name === 't') meta.title = val;
      else if (name === 'artist' || name === 'subtitle' || name === 'st') meta.artist = val;
      else if (name === 'key')
        meta.key = val.replace(/\s*(major|maj)$/i, '').replace(/\s*minor$/i, 'm');
      else if (name === 'tempo') meta.bpm = Number(val) || undefined;
      else if (name === 'time') {
        const m = /(\d+)\s*\/\s*(\d+)/.exec(val);
        if (m) meta.meter = [Number(m[1]), Number(m[2])];
      } else if (name === 'soc' || name === 'start_of_chorus')
        open(val ? (sectionLabel(val) ?? 'Refrein') : 'Refrein');
      else if (name === 'sov' || name === 'start_of_verse')
        open(val ? (sectionLabel(val) ?? 'Couplet') : 'Couplet');
      else if (name === 'sob' || name === 'start_of_bridge') open('Brug');
      else if (/^(eoc|eov|eob|end_of_\w+)$/.test(name)) {
        inside = null;
        b.sections.push({ label: 'Couplet', bars: [], lyrics: [] });
      } else if (name === 'chorus') b.sections.push({ label: 'Refrein', bars: [], lyrics: [] });
      else if (name === 'c' || name === 'comment' || name === 'ci') {
        const l = sectionLabel(val);
        if (l) open(l);
      }
      continue;
    }
    const inline = [...line.matchAll(/\[([^\]]+)\]/g)]
      .map((m) => m[1])
      .filter((c) => isChordSymbol(c));
    const lyric = line.replace(/\[[^\]]*\]/g, '').trim();
    if (inline.length) {
      const bars: BarItem[] = [];
      if (opts.chordsPerBar === 1) inline.forEach((c) => bars.push({ symbols: [c] }));
      else
        for (let i = 0; i < inline.length; i += 2) bars.push({ symbols: inline.slice(i, i + 2) });
      current().bars.push(...bars);
    } else {
      const tokens = chordTokens(line);
      if (tokens) {
        current().bars.push(...lineToBars(tokens, opts.chordsPerBar));
        continue;
      }
    }
    if (lyric) current().lyrics.push(lyric);
  }
  b.sections = b.sections.filter((s) => s.bars.length || s.lyrics.length || s.label === 'Refrein');
  return finish(b, opts, 'chordpro', meta, warnings);
}
