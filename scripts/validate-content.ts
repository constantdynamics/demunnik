/**
 * validate:content — checks the built-in songs and warm-ups:
 *  - schema (Zod), valid chord symbols, sections covering the melody;
 *  - hand-written second voices against the harmony rules of §8 (no errors);
 *  - engine lines for every voice type: every note explained, no rule errors;
 *  - Driestemmig (D32–D33): every trio offered to every voice type, see checkTrio.
 * Exits with code 1 on any error. `--trio` also lists the warnings of every trio.
 */
import { BUILTIN_SONGS } from '../src/content/songs';
import { validateLine, type VoiceRange } from '../src/domain/harmony';
import { songView, type SongView } from '../src/domain/songview';
import { barBeats, keyLabel, parseChord, parseKey } from '../src/domain/theory';
import {
  MIN_COMPLETE_SHARE,
  PART_NAME,
  VOICINGS,
  parseTrioId,
  suggestTrioTranspose,
  trioFor,
  trioLineById,
  validateTrio,
  type Trio,
} from '../src/domain/trio';
import type { Song, TrioPart } from '../src/domain/types';
import { WARMUPS, warmupSong } from '../src/domain/warmups';
import { songSchema } from '../src/store/schemas';
import { DEFAULT_PROFILE, VOICE_TYPES } from '../src/store/app';

const TRIO_DETAILS = process.argv.includes('--trio');
/** The e2e trio test sings Amazing Grace as a Tenor: it needs a trio with the melody in the stored key. */
const E2E_TRIO = { song: 'amazing-grace', profile: 'tenor' };

let errors = 0;
let warnings = 0;
const fail = (msg: string) => {
  errors++;
  console.error(`  ✗ ${msg}`);
};
const warn = (msg: string) => {
  warnings++;
  console.warn(`  ! ${msg}`);
};

const PARTS: TrioPart[] = ['melodie', 'hoog', 'laag'];
const EPS = 1e-6;
const semitonesOut = (p: number, r: VoiceRange) =>
  p < r.lowest ? r.lowest - p : p > r.highest ? p - r.highest : 0;
const pct = (x: number) => `${Math.round(x * 100)}%`;
/** "folk", "folk (melodie −12)". */
const trioName = (t: Trio) =>
  VOICINGS[t.voicing].short +
  (t.melodyShift ? ` (melodie ${t.melodyShift > 0 ? '+' : '−'}${Math.abs(t.melodyShift)})` : '');

/**
 * One offered trio, checked on its own notes (not on the engine's verdict):
 *  - validateTrio again, with the singer's range: no `fout` (crossing, parallels in
 *    any pair, stem unisons, more than an octave between neighbours, a stem more
 *    than two semitones out, the duet rules per stem) and enough complete chords;
 *  - the melody part is the song's melody, shifted by whole octaves; the stems
 *    follow its rhythm, one note per melody note, and the voices keep their order;
 *  - every note explained; ids unique, parseable and resolving back to this trio.
 * Returns the number of errors.
 */
function checkTrio(t: Trio, view: SongView, who: string, ids: Set<string>): number {
  const before = errors;
  const range = view.range;
  const label = `${who} · Driestemmig ${trioName(t)}`;
  const { issues, completeShare } = validateTrio(t, {
    chords: view.chords,
    key: view.key,
    meter: view.song.meter,
    range,
    sections: view.song.sections,
  });
  for (const i of issues) if (i.severity === 'fout') fail(`${label}: ${i.message}`);
  if (t.errors.length) fail(`${label}: aangeboden met ${t.errors.length} fouten`);
  if (completeShare < MIN_COMPLETE_SHARE - EPS)
    fail(
      `${label}: maar ${pct(completeShare)} volledige akkoorden (minimaal ${pct(MIN_COMPLETE_SHARE)})`,
    );
  if (Math.abs(completeShare - t.completeShare) > EPS)
    fail(`${label}: het akkoordoordeel is niet reproduceerbaar`);
  if (TRIO_DETAILS)
    issues
      .filter((i) => i.severity === 'waarschuwing')
      .forEach((i) => console.warn(`    ! ${label}: ${i.message}`));

  // The melody part is the song's melody, an octave shift at most.
  const melody = view.melody
    .filter((n) => n.dur > EPS)
    .sort((a, b) => a.start - b.start)
    .map((n) => ({ ...n, pitch: n.pitch + t.melodyShift }));
  const mel = t.parts.melodie.notes;
  if (
    mel.length !== melody.length ||
    mel.some(
      (n, i) =>
        n.pitch !== melody[i].pitch ||
        Math.abs(n.start - melody[i].start) > EPS ||
        Math.abs(n.dur - melody[i].dur) > EPS,
    )
  )
    fail(`${label}: de melodiestem wijkt af van de melodie van het lied`);
  if (t.melodyFits && mel.some((n) => semitonesOut(n.pitch, range) > 2))
    fail(`${label}: de melodie heet in het bereik te liggen, maar ligt erbuiten`);
  // Same rhythm, one note per melody note, and the voices in their order.
  for (const part of ['hoog', 'laag'] as const) {
    const line = t.parts[part];
    const name = PART_NAME[t.voicing][part];
    if (
      line.notes.length !== mel.length ||
      line.notes.some(
        (n, i) => Math.abs(n.start - mel[i].start) > EPS || Math.abs(n.dur - mel[i].dur) > EPS,
      )
    )
      fail(`${label}: de ${name.toLowerCase()} volgt het ritme van de melodie niet`);
    const far = line.notes.filter((n) => semitonesOut(n.pitch, range) > 2).length;
    if (far) fail(`${label} · ${name}: ${far} noten meer dan twee halve tonen buiten het bereik`);
  }
  const unordered = mel.filter((_, i) => {
    const p = t.order.map((part) => t.parts[part].notes[i]?.pitch ?? NaN);
    return !(p[0] >= p[1] && p[1] >= p[2]);
  });
  if (unordered.length)
    fail(`${label}: de stemmen staan ${unordered.length} keer niet op volgorde van hoog naar laag`);
  // Explained, uniquely named, resolvable.
  for (const part of PARTS) {
    const line = t.parts[part];
    const name = PART_NAME[t.voicing][part];
    if (line.name !== name) fail(`${label}: ${part} heet ${line.name ?? 'niets'}, niet ${name}`);
    if (!line.notes.length) fail(`${label}: ${name} is leeg`);
    if (line.notes.some((n) => !n.why)) fail(`${label}: ${name} heeft noten zonder uitleg`);
    if (line.id !== `trio:${t.voicing}:${part}`) fail(`${label}: onverwacht id ${line.id}`);
    if (ids.has(line.id)) fail(`${label}: dubbele lijn ${line.id}`);
    ids.add(line.id);
    const parsed = parseTrioId(line.id);
    const back = trioLineById(view, line.id);
    const wantPart = part === 'melodie' && !t.melodyFits ? t.seed : part;
    if (!parsed || parsed.voicing !== t.voicing || parsed.part !== part)
      fail(`${label}: id ${line.id} is niet te lezen`);
    else if (!back || back.trio !== t || back.part !== wantPart)
      fail(`${label}: ${line.id} leidt niet terug naar dit trio`);
  }
  return errors - before;
}

/**
 * The suggested key where a trio fits (relative to the song's own transposition):
 * the trio chosen there must pass checkTrio, with the melody when promised.
 */
function checkSuggestion(
  song: Song,
  range: VoiceRange,
  who: string,
  sug: { transpose: number; melodyFits: boolean },
): string {
  const view = songView(song, range, { transpose: (song.transpose ?? 0) + sug.transpose });
  const key = keyLabel(view.keyName);
  const chosen = trioFor(view).chosen;
  if (!chosen) {
    fail(`${who}: de voorgestelde toonsoort ${key} heeft geen trio`);
    return key;
  }
  if (sug.melodyFits && !chosen.melodyFits)
    fail(`${who}: in de voorgestelde toonsoort ${key} past de melodie toch niet`);
  checkTrio(chosen, view, `${who} in ${key}`, new Set(view.lines.map((l) => l.id)));
  return key;
}

for (const song of BUILTIN_SONGS) {
  console.log(`• ${song.title}`);
  const parsed = songSchema.safeParse(song);
  if (!parsed.success)
    fail(
      `schema: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    );
  for (const c of song.chords)
    if (!parseChord(c.symbol).valid) fail(`onbekend akkoord ${c.symbol} op tel ${c.start}`);
  const key = parseKey(song.key);
  const bar = barBeats(song.meter);
  for (const n of song.melody) {
    if (!song.sections.some((s) => n.start >= s.start - 1e-6 && n.start < s.end - 1e-6))
      fail(`melodienoot op tel ${n.start} valt buiten de secties`);
  }
  for (const s of song.sections) {
    if (s.end <= s.start) fail(`sectie ${s.label} heeft geen lengte`);
    // A section may start on its pickup note (Auld Lang Syne: "For auld lang syne").
    const onBar = Math.abs(s.start / bar - Math.round(s.start / bar)) < 1e-6;
    const onPickup = song.melody.some((n) => Math.abs(n.start - s.start) < 1e-6);
    if (!onBar && !onPickup) warn(`sectie ${s.label} begint niet op een maatstreep of opmaat`);
  }
  if (song.publicDomain && !song.credits) fail('publiek-domeinlied zonder bronvermelding');
  for (const h of song.harmonies) {
    const issues = validateLine(h, {
      melody: song.melody,
      chords: song.chords,
      key,
      meter: song.meter,
    });
    const errs = issues.filter((i) => i.severity === 'fout');
    errs.forEach((i) => fail(`${h.name}: ${i.message}`));
    issues
      .filter((i) => i.severity === 'waarschuwing')
      .forEach((i) => warn(`${h.name}: ${i.message}`));
    if (h.notes.some((n) => !n.why)) fail(`${h.name}: noot zonder uitleg`);
    console.log(`  ✓ ${h.name}: ${h.notes.length} noten, ${errs.length} fouten`);
  }
  if (song.publicDomain && song.melody.length && song.harmonies.length < 2)
    fail('minder dan twee uitgeschreven tweede stemmen');
  if (!song.melody.length) {
    const reason = trioFor(
      songView(song, { lowest: DEFAULT_PROFILE.lowest, highest: DEFAULT_PROFILE.highest }),
    ).reason;
    if (reason !== 'geen-melodie') fail(`driestemmig zonder melodie geeft ${reason ?? 'een trio'}`);
    console.log('  (geen melodie meegeleverd: sjabloon; driestemmig kan pas met een melodie)');
    continue;
  }
  // Every line as the singer gets it (songView: transposed, fitted, explained), for every
  // voice type and the default profile: rule errors fail; parallel fifths in sided lines
  // and notes more than two semitones outside the range fail too; other warnings are listed.
  const profiles = [
    ...VOICE_TYPES,
    {
      id: 'standaard',
      label: 'Standaardprofiel',
      lowest: DEFAULT_PROFILE.lowest,
      highest: DEFAULT_PROFILE.highest,
    },
  ];
  for (const v of profiles) {
    const range = { lowest: v.lowest, highest: v.highest };
    const view = songView(song, range);
    const ids = new Set<string>();
    for (const line of view.lines) {
      if (ids.has(line.id)) fail(`${v.label}: dubbele lijn ${line.id}`);
      ids.add(line.id);
      if (!line.notes.length) fail(`${v.label}: ${line.name} is leeg`);
      if (line.notes.some((n) => !n.why))
        fail(`${v.label}: ${line.name} heeft noten zonder uitleg`);
      const far = line.notes.filter(
        (n) => n.pitch < v.lowest - 2 || n.pitch > v.highest + 2,
      ).length;
      if (far)
        fail(`${v.label} · ${line.name}: ${far} noten meer dan twee halve tonen buiten het bereik`);
      // A written line that takes the melody along (D37) is checked against that melody.
      const shift = line.melodyShift ?? 0;
      const issues = validateLine(line, {
        melody: shift ? view.melody.map((n) => ({ ...n, pitch: n.pitch + shift })) : view.melody,
        chords: view.chords,
        key: view.key,
        meter: song.meter,
        range,
      });
      for (const i of issues) {
        // Parallels fail for lines with a side; roots and drones that follow a melody
        // singing the roots get a warning from validateLine instead (D26).
        const fifths = i.rule === 'parallel' && !['bordun', 'grondtonen'].includes(line.kind);
        if (i.severity === 'fout' || fifths) fail(`${v.label} · ${line.name}: ${i.message}`);
        else if (i.rule !== 'bereik') warn(`${v.label} · ${line.name}: ${i.message}`);
      }
    }
    // Parallel exercises must not collapse into the same notes.
    const engine = view.lines.filter((l) => l.source === 'engine');
    for (let a = 0; a < engine.length; a++)
      for (let b = a + 1; b < engine.length; b++) {
        const A = engine[a].notes;
        const B = engine[b].notes;
        if (
          A.length &&
          A.length === B.length &&
          A.every((n, i) => n.pitch === B[i].pitch && n.start === B[i].start)
        )
          fail(`${v.label}: ${engine[a].name} en ${engine[b].name} zijn identiek`);
      }
  }
  console.log(`  ✓ alle lijnen voor ${VOICE_TYPES.length} stemsoorten en het standaardprofiel`);

  // Driestemmig: every fitting voicing for every profile passes checkTrio. Without a
  // trio in the stored key the suggested key must pass instead; the e2e profile needs
  // a chosen trio with the melody in the stored key.
  let trios = 0;
  let trioWarnings = 0;
  let minShare = 1;
  let trioMs = 0;
  for (const v of profiles) {
    const range = { lowest: v.lowest, highest: v.highest };
    const view = songView(song, range);
    const t0 = performance.now();
    const choice = trioFor(view);
    const ms = performance.now() - t0;
    trioMs += ms;
    const ids = new Set(view.lines.map((l) => l.id));
    const before = errors;
    for (const t of choice.fitting) {
      checkTrio(t, view, v.label, ids);
      trios++;
      trioWarnings += t.warnings.length;
      minShare = Math.min(minShare, t.completeShare);
    }
    if (choice.chosen !== (choice.fitting[0] ?? null))
      fail(`${v.label}: het gekozen trio is niet het eerste dat past`);
    const key = keyLabel(view.keyName);
    const e2e = song.id === E2E_TRIO.song && v.id === E2E_TRIO.profile;
    if (e2e && !choice.chosen?.melodyFits)
      fail(`${v.label}: geen trio met de melodie in ${key} (nodig voor de e2e-test)`);
    let line: string;
    if (!choice.chosen) {
      // No trio here: the hint "In {toonsoort2} liggen alle drie de stemmen goed" must hold.
      const s0 = performance.now();
      const sug = suggestTrioTranspose(song, range);
      const sms = performance.now() - s0;
      if (!sug) {
        fail(`${v.label}: geen trio in ${key} en ook geen toonsoort waarin het past`);
        line = `geen trio (${Math.round(ms + sms)} ms)`;
      } else {
        const other = checkSuggestion(song, range, v.label, sug);
        line = `geen trio in ${key}; voorstel ${other} (${sug.transpose > 0 ? '+' : ''}${sug.transpose}) · ${Math.round(ms)} + ${Math.round(sms)} ms`;
      }
    } else {
      const c = choice.chosen;
      line =
        `${trioName(c)}${c.melodyFits ? '' : ', zonder melodie'}` +
        ` · ${pct(c.completeShare)} volledig, ${c.warnings.length} waarschuwingen` +
        (choice.fitting.length > 1
          ? ` · past ook: ${choice.fitting.slice(1).map(trioName).join(', ')}`
          : '') +
        ` · ${Math.round(ms)} ms`;
      if (!c.melodyFits) {
        // The hint "In {toonsoort2} kun je ook de melodie zingen" must hold when shown.
        const sug = suggestTrioTranspose(song, range);
        if (sug) line += ` · met melodie: ${checkSuggestion(song, range, v.label, sug)}`;
      }
    }
    console.log(`  ${errors > before ? '✗' : '✓'} ${v.label} driestemmig: ${line}`);
  }
  console.log(
    `  ✓ driestemmig: ${trios} trio's, minimaal ${pct(minShare)} volledige akkoorden, ` +
      `${trioWarnings} waarschuwingen${TRIO_DETAILS ? '' : ' (--trio toont ze)'}, ${Math.round(trioMs)} ms`,
  );
}

console.log('• Opwarmers');
for (const v of VOICE_TYPES) {
  for (const w of WARMUPS) {
    const s = warmupSong(w.id, { lowest: v.lowest, highest: v.highest });
    if (!s) {
      fail(`${w.id} ontbreekt`);
      continue;
    }
    const line = s.harmonies[0];
    const out = line.notes.filter((n) => n.pitch < v.lowest || n.pitch > v.highest).length;
    if (out) fail(`${v.label} · ${w.id}: ${out} noten buiten het bereik`);
    const reason = trioFor(songView(s, { lowest: v.lowest, highest: v.highest })).reason;
    if (reason !== 'opwarmer')
      fail(`${v.label} · ${w.id}: driestemmig geeft ${reason ?? 'een trio'}`);
  }
}
console.log(`  ✓ ${WARMUPS.length} opwarmers voor ${VOICE_TYPES.length} stemsoorten`);

console.log(`\n${errors} fouten, ${warnings} waarschuwingen`);
if (errors) process.exit(1);
