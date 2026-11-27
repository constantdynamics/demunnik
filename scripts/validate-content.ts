/**
 * validate:content — checks the built-in songs and warm-ups:
 *  - schema (Zod), valid chord symbols, sections covering the melody;
 *  - hand-written second voices against the harmony rules of §8 (no errors);
 *  - engine lines for every voice type: every note explained, no rule errors.
 * Exits with code 1 on any error.
 */
import { BUILTIN_SONGS } from '../src/content/songs';
import { ENGINE_KINDS, generateLine, validateLine } from '../src/domain/harmony';
import { songView } from '../src/domain/songview';
import { barBeats, parseChord, parseKey } from '../src/domain/theory';
import { WARMUPS, warmupSong } from '../src/domain/warmups';
import { songSchema } from '../src/store/schemas';
import { VOICE_TYPES } from '../src/store/app';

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
    if (Math.abs(s.start / bar - Math.round(s.start / bar)) > 1e-6)
      warn(`sectie ${s.label} begint niet op een maatstreep`);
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
  for (const v of VOICE_TYPES) {
    const view = songView(song, { lowest: v.lowest, highest: v.highest });
    for (const kind of ENGINE_KINDS) {
      const line = generateLine(kind, {
        melody: view.melody,
        chords: view.chords,
        key: view.key,
        meter: song.meter,
        range: { lowest: v.lowest, highest: v.highest },
        placement: view.placement,
        sections: song.sections,
      });
      if (!line.notes.length) fail(`${v.label}: ${kind} is leeg`);
      if (line.notes.some((n) => !n.why)) fail(`${v.label}: ${kind} heeft noten zonder uitleg`);
      const errs = validateLine(line, {
        melody: view.melody,
        chords: view.chords,
        key: view.key,
        meter: song.meter,
      }).filter((i) => i.severity === 'fout');
      errs.forEach((i) => fail(`${v.label} · ${kind}: ${i.message}`));
    }
  }
  console.log(`  ✓ engine-lijnen voor ${VOICE_TYPES.length} stemsoorten`);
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
