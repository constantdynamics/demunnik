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
