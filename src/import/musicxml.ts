/**
 * MusicXML import (briefing §10.2 c): uncompressed .musicxml/.xml and
 * compressed .mxl (unzipped with fflate). Choose a part (and voice) for the
 * melody and optionally one for a second voice. Chords come from <harmony>.
 */
import { unzipSync, strFromU8 } from 'fflate';
import { keyName, mod12 } from '../domain/theory';
import type { ChordEvent, Note } from '../domain/types';

export interface XmlTrack {
  id: string; // 'P1' or 'P1:v2'
  name: string;
  noteCount: number;
}

export interface ParsedXml {
  title: string;
  composer?: string;
  key: string;
  meter: [number, number];
  bpm: number;
  chords: ChordEvent[];
  tracks: XmlTrack[];
  notesOf(id: string): Note[];
}

const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

const KIND_SUFFIX: Record<string, string> = {
  major: '',
  minor: 'm',
  dominant: '7',
  'dominant-seventh': '7',
  'major-seventh': 'maj7',
  'minor-seventh': 'm7',
  diminished: 'dim',
  'diminished-seventh': 'dim7',
  augmented: 'aug',
  'half-diminished': 'm7b5',
  'suspended-fourth': 'sus4',
  'suspended-second': 'sus2',
  'major-sixth': '6',
  'minor-sixth': 'm6',
  'dominant-ninth': '9',
  power: '5',
};

export function xmlFromFile(name: string, buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  if (/\.mxl$/i.test(name) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) {
    const files = unzipSync(bytes);
    const container = files['META-INF/container.xml'];
    let path: string | undefined;
    if (container) {
      const m = /full-path="([^"]+)"/.exec(strFromU8(container));
      path = m?.[1];
    }
    path ??= Object.keys(files).find(
      (f) => /\.(musicxml|xml)$/i.test(f) && !f.startsWith('META-INF'),
    );
    if (!path || !files[path]) throw new Error('Geen MusicXML gevonden in dit .mxl-bestand.');
    return strFromU8(files[path]);
  }
  return new TextDecoder().decode(bytes);
}

function text(el: Element | null | undefined, sel: string): string | undefined {
  const x = el?.querySelector(sel);
  return x?.textContent?.trim() || undefined;
}

export function parseMusicXml(xml: string, parser: DOMParser = new DOMParser()): ParsedXml {
  const doc = parser.parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Dit is geen geldig MusicXML-bestand.');
  const root = doc.querySelector('score-partwise');
  if (!root) throw new Error('Alleen "score-partwise" MusicXML wordt ondersteund.');
  const title = text(root, 'work > work-title') ?? text(root, 'movement-title') ?? '';
  const composer = text(root, 'identification > creator[type="composer"]');
  const partNames = new Map<string, string>();
  root
    .querySelectorAll('part-list > score-part')
    .forEach((sp) =>
      partNames.set(
        sp.getAttribute('id') ?? '',
        text(sp, 'part-name') ?? sp.getAttribute('id') ?? '',
      ),
    );

  let fifths = 0;
  let mode: 'major' | 'minor' = 'major';
  let meter: [number, number] = [4, 4];
  let bpm = 100;
  const chords: ChordEvent[] = [];
  const voices = new Map<string, Note[]>();
  let first = true;

  root.querySelectorAll(':scope > part').forEach((part) => {
    const pid = part.getAttribute('id') ?? 'P';
    let divisions = 1;
    let t = 0; // beats
    let lastStart = 0;
    const ties = new Map<string, Note>(); // pitch|voice → open tied note
    part.querySelectorAll(':scope > measure').forEach((measure) => {
      for (const el of Array.from(measure.children)) {
        const tag = el.tagName;
        if (tag === 'attributes') {
          const d = text(el, 'divisions');
          if (d) divisions = Number(d) || 1;
          if (first) {
            const f = text(el, 'key > fifths');
            if (f !== undefined) fifths = Number(f);
            const m = text(el, 'key > mode');
            if (m === 'minor') mode = 'minor';
            const beats = text(el, 'time > beats');
            const bt = text(el, 'time > beat-type');
            if (beats && bt) meter = [Number(beats), Number(bt)];
          }
        } else if (tag === 'sound' || tag === 'direction') {
          const s = tag === 'sound' ? el : el.querySelector('sound');
          const tempo = s?.getAttribute('tempo');
          if (tempo && first) bpm = Math.round(Number(tempo));
          const pm = text(el, 'metronome > per-minute');
          if (pm && first) bpm = Math.round(Number(pm));
        } else if (tag === 'harmony' && first) {
          const step = text(el, 'root > root-step');
          if (!step) continue;
          const alter = Number(text(el, 'root > root-alter') ?? 0);
          const kind = el.querySelector('kind');
          const suffix =
            kind?.getAttribute('text') ?? KIND_SUFFIX[kind?.textContent?.trim() ?? 'major'] ?? '';
          const bassStep = text(el, 'bass > bass-step');
          const bassAlter = Number(text(el, 'bass > bass-alter') ?? 0);
          const name = (s: string, a: number) => s + (a > 0 ? '#' : a < 0 ? 'b' : '');
          const off = Number(text(el, 'offset') ?? 0) / divisions;
          const symbol =
            name(step, alter) + suffix + (bassStep ? `/${name(bassStep, bassAlter)}` : '');
          if (chords[chords.length - 1]?.symbol !== symbol) chords.push({ start: t + off, symbol });
        } else if (tag === 'backup') {
          t -= Number(text(el, 'duration') ?? 0) / divisions;
        } else if (tag === 'forward') {
          t += Number(text(el, 'duration') ?? 0) / divisions;
        } else if (tag === 'note') {
          const dur = Number(text(el, 'duration') ?? 0) / divisions;
          const isChord = !!el.querySelector('chord');
          const isGrace = !!el.querySelector('grace');
          if (isGrace) continue;
          const voice = text(el, 'voice') ?? '1';
          const id = voice === '1' ? pid : `${pid}:v${voice}`;
          const start = isChord ? lastStart : t;
          if (!isChord) {
            lastStart = t;
            t += dur;
          }
          if (el.querySelector('rest')) continue;
          const step = text(el, 'pitch > step');
          if (!step) continue;
          const octave = Number(text(el, 'pitch > octave') ?? 4);
          const alter = Number(text(el, 'pitch > alter') ?? 0);
          const pitch = (octave + 1) * 12 + STEP[step] + Math.round(alter);
          const list = voices.get(id) ?? [];
          voices.set(id, list);
          const tieStop = el.querySelector('tie[type="stop"]');
          const tieStart = el.querySelector('tie[type="start"]');
          const tieKey = `${pitch}|${id}`;
          if (tieStop && ties.has(tieKey)) {
            const open = ties.get(tieKey)!;
            open.dur += dur;
            if (!tieStart) ties.delete(tieKey);
            continue;
          }
          if (isChord) {
            // Keep the top note of a chord within one voice (melody).
            const prev = list[list.length - 1];
            if (prev && Math.abs(prev.start - start) < 1e-6) {
              if (pitch > prev.pitch) prev.pitch = pitch;
              continue;
            }
          }
          const lyricText = el.querySelector('lyric > text')?.textContent?.trim();
          const syllabic = el.querySelector('lyric > syllabic')?.textContent?.trim();
          const lyric = lyricText
            ? syllabic === 'begin' || syllabic === 'middle'
              ? `${lyricText}-`
              : lyricText
            : undefined;
          const n: Note = { pitch, start, dur, ...(lyric ? { lyric } : {}) };
          list.push(n);
          if (tieStart) ties.set(tieKey, n);
        }
      }
    });
    first = false;
  });
  const MAJOR_FROM_FIFTHS = (f: number) => mod12(f * 7);
  const tonic = mode === 'major' ? MAJOR_FROM_FIFTHS(fifths) : mod12(MAJOR_FROM_FIFTHS(fifths) - 3);
  const tracks: XmlTrack[] = [...voices.entries()].map(([id, list]) => {
    const [pid, v] = id.split(':');
    return {
      id,
      name: `${partNames.get(pid) ?? pid}${v ? ` (stem ${v.slice(1)})` : ''}`,
      noteCount: list.length,
    };
  });
  return {
    title,
    composer,
    key: keyName(tonic, mode, fifths < 0),
    meter,
    bpm: bpm > 20 && bpm < 320 ? bpm : 100,
    chords,
    tracks,
    notesOf: (id) => [...(voices.get(id) ?? [])].sort((a, b) => a.start - b.start),
  };
}
