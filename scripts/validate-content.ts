/**
 * validate:content — checks the built-in songs and warm-ups:
 *  - schema (Zod), valid chord symbols, sections covering the melody;
 *  - hand-written second voices against the harmony rules of §8 (no errors);
 *  - engine lines for every voice type: every note explained, no rule errors.
 * Exits with code 1 on any error.
 */
import { BUILTIN_SONGS } from '../src/content/songs';
import { validateLine } from '../src/domain/harmony';
import { songView } from '../src/domain/songview';
import { barBeats, parseChord, parseKey } from '../src/domain/theory';
import { WARMUPS, warmupSong } from '../src/domain/warmups';
import { songSchema } from '../src/store/schemas';
import { DEFAULT_PROFILE, VOICE_TYPES } from '../src/store/app';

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
    console.log('  (geen melodie meegeleverd: sjabloon)');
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
      const issues = validateLine(line, {
        melody: view.melody,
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
  }
}
console.log(`  ✓ ${WARMUPS.length} opwarmers voor ${VOICE_TYPES.length} stemsoorten`);

console.log(`\n${errors} fouten, ${warnings} waarschuwingen`);
if (errors) process.exit(1);
