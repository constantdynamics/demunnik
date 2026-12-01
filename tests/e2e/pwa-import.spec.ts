/**
 * PWA (offline after the first visit), import routes, export, and the
 * measured pipeline delay from singing to a visible pitch frame.
 */
import { expect, test } from '@playwright/test';
import ToneMidi from '@tonejs/midi';

const { Midi } = ToneMidi;
import { onboard, watchExternal } from './helpers';

test('offline na het eerste bezoek', async ({ page, context }) => {
  await onboard(page, 'Bariton');
  await page.goto('/#/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'De Munnik' })).toBeVisible();
  await page.goto('/#/liedjes/amazing-grace');
  await expect(page.getByRole('heading', { name: 'Amazing Grace' })).toBeVisible();
  await context.setOffline(false);
});

test('akkoordenblad plakken maakt een eigen liedje', async ({ page }) => {
  const external = watchExternal(page);
  await onboard(page, 'Bariton');
  await page.goto('/?dev=1#/liedjes/nieuw');
  await page.getByRole('button', { name: /Akkoordenblad plakken/ }).click();
  await page.getByLabel('Titel').fill('Mijn testlied');
  await page
    .getByLabel('Akkoordenblad of ChordPro')
    .fill('[Couplet]\nG        C        D\nHier staat de tekst\n[Refrein]\nG  D  Em  C');
  await page.getByRole('button', { name: 'Lees het blad' }).click();
  await expect(page.getByText(/akkoordwisselingen in 7 maten, toonsoort G/)).toBeVisible();
  await page.getByRole('button', { name: 'Bewaren en melodie inzingen' }).click();
  await expect(page.getByRole('heading', { name: 'Bewerken: Mijn testlied' })).toBeVisible();
  await page.getByRole('tab', { name: 'akkoorden' }).click();
  await expect(page.getByRole('button', { name: /^1\s*G$/ })).toBeVisible();
  await page.goto('/?dev=1#/liedjes');
  await expect(page.getByRole('link', { name: /Mijn testlied/ })).toBeVisible();
  expect(external).toEqual([]);
});

test('MIDI-bestand importeren met spoorkeuze', async ({ page }) => {
  await onboard(page, 'Bariton');
  const m = new Midi();
  m.header.setTempo(96);
  const mel = m.addTrack();
  mel.name = 'Melodie';
  [67, 69, 71, 72, 74, 72, 71, 69].forEach((p, i) =>
    mel.addNote({ midi: p, ticks: i * m.header.ppq, durationTicks: m.header.ppq }),
  );
  const pad = m.addTrack();
  pad.name = 'Piano';
  [43, 55, 59, 62].forEach((p) =>
    pad.addNote({ midi: p, ticks: 0, durationTicks: m.header.ppq * 8 }),
  );
  await page.goto('/?dev=1#/liedjes/nieuw');
  await page.getByRole('button', { name: /MIDI of MusicXML/ }).click();
  await page.getByLabel('Titel').fill('MIDI-lied');
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'lied.mid', mimeType: 'audio/midi', buffer: Buffer.from(m.toArray()) });
  await expect(page.getByLabel('Melodie')).toHaveValue('0');
  await page.getByRole('button', { name: 'Liedje maken' }).click();
  await expect(page.getByRole('heading', { name: 'Bewerken: MIDI-lied' })).toBeVisible();
  await page.getByRole('button', { name: 'Bewaar' }).click();
  await page.goto('/?dev=1#/liedjes');
  await page.getByRole('link', { name: /MIDI-lied/ }).click();
  await expect(page.getByRole('heading', { name: 'Tweede stemmen' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Terts onder/ }).first()).toBeVisible();
});

test('exporteren levert één back-upbestand', async ({ page }) => {
  await onboard(page, 'Bariton');
  await page.goto('/?dev=1#/instellingen');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporteren' }).click();
  expect((await download).suggestedFilename()).toMatch(/^demunnik-backup-\d{4}-\d{2}-\d{2}\.json$/);
  await expect(page.getByText(/bevat opnames van je stem/)).toBeVisible();
});

test('vertraging van zingen tot zichtbare toonhoogte ≤ 100 ms', async ({ page }) => {
  await onboard(page, 'Bariton');
  await page.goto('/?dev=1#/');
  await page.getByRole('heading', { name: 'De Munnik' }).click();
  const ms = await page.evaluate(() => window.__demunnik!.pipelineLatency());
  console.log(`Pijplijnvertraging (worklet → worker → hoofdthread): ${ms} ms`);
  expect(ms).toBeLessThanOrEqual(100);
});

test('latentiekalibratie: gemeten vertraging binnen ±30 ms', async ({ page }) => {
  await onboard(page, 'Bariton');
  await page.goto('/?dev=1#/');
  await page.getByRole('heading', { name: 'De Munnik' }).click();
  for (const real of [80, 220]) {
    const measured = await page.evaluate((ms) => window.__demunnik!.calibrationCheck(ms), real);
    console.log(`Kalibratie: echt ${real} ms, gemeten ${measured} ms`);
    expect(Math.abs(measured - real)).toBeLessThanOrEqual(30);
  }
});

test('MusicXML met meerdere stemmen: elk spoor een eigen tweede stem (D37)', async ({ page }) => {
  await onboard(page, 'Bariton');
  // A small test song: a melody G4–A4 and two voices, one above (to C5), one below.
  const notes = (part: number[]) =>
    part
      .map(
        (p) =>
          `<note><pitch><step>${'C D EF G A B'[p % 12]}</step><octave>${Math.floor(p / 12) - 1}</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>`,
      )
      .join('');
  const part = (id: string, ps: number[], first = false) =>
    `<part id="${id}"><measure number="1">${
      first
        ? '<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes><harmony><root><root-step>C</root-step></root><kind>major</kind></harmony>'
        : '<attributes><divisions>1</divisions></attributes>'
    }${notes(ps)}</measure></part>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><work><work-title>Stemmenlied</work-title></work>
<part-list><score-part id="P1"><part-name>Melodie</part-name></score-part>
<score-part id="P2"><part-name>Hoge stem</part-name></score-part>
<score-part id="P3"><part-name>Lage stem</part-name></score-part></part-list>
${part('P1', [67, 69, 67, 69], true)}${part('P2', [71, 72, 71, 72])}${part('P3', [64, 65, 64, 65])}
</score-partwise>`;
  await page.goto('/?dev=1#/liedjes/nieuw');
  await page.getByRole('button', { name: /MIDI of MusicXML/ }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'stemmen.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(xml),
  });
  const voices = page.getByRole('group', { name: 'Stemmen om te oefenen' });
  await expect(voices.getByRole('checkbox', { name: 'Hoge stem' })).toBeChecked();
  await expect(voices.getByRole('checkbox', { name: 'Lage stem' })).toBeChecked();
  await expect(voices.getByRole('checkbox', { name: 'Melodie' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Liedje maken' }).click();
  await expect(page.getByRole('heading', { name: 'Bewerken: Stemmenlied' })).toBeVisible();
  await page.getByRole('button', { name: 'Bewaar' }).click();
  await page.goto('/?dev=1#/liedjes');
  await page.getByRole('link', { name: /Stemmenlied/ }).click();
  const lines = page
    .getByRole('region', { name: 'Tweede stemmen' })
    .or(page.locator('section[aria-labelledby="lijnen"]'));
  const high = lines.getByRole('button', { name: /^Hoge stem/ });
  const low = lines.getByRole('button', { name: /^Lage stem/ });
  await expect(high).toBeVisible();
  await expect(low).toBeVisible();
  await expect(high).toContainText('Geïmporteerd.');
  // For a baritone the high voice goes an octave down and takes the melody along (D37).
  await expect(high).toContainText(
    'Deze stem en de melodie klinken een octaaf lager: zo ligt hij in je bereik en blijft hij boven de melodie.',
  );
  await expect(low).not.toContainText('melodie klinken');
});
