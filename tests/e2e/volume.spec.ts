import { expect, test, type Page } from '@playwright/test';
import { AG, onboard, watchExternal } from './helpers';

/**
 * The volume panel while practising (D36): under the lane (on the right in
 * landscape) while the app plays, per voice a switch, big minus and plus and,
 * opened, a slider. A change is heard at once and never pauses; Escape still
 * pauses. Your own voice switched off while singing keeps that level for the
 * next attempt. Stored for all songs.
 */

const phase = (page: Page) =>
  page.evaluate(() => window.__demunnik!.session?.getState().phase ?? null);
const bus = (page: Page, name: string) =>
  page.evaluate((n) => window.__demunnik!.busVolume(n), name);

/** The whole first verse: long enough for several panel steps while it plays. */
const VERSE = AG.replace('eenheid=p0', 'eenheid=sectie');

async function start(page: Page, url = AG) {
  await page.goto('/?dev=1#/');
  await page.goto(`/?dev=1${url}`);
  await expect(page.getByRole('button', { name: /^(Zing|Start)$/ })).toBeVisible();
  await page.evaluate(() => window.__demunnik!.setScenario('doel'));
  await page.getByRole('button', { name: /^(Zing|Start)$/ }).click();
  await expect(page.getByRole('region', { name: 'Volume' })).toBeVisible();
}

test('volume tijdens het oefenen: live, zonder pauze, en jouw stem uit', async ({ page }) => {
  const external = watchExternal(page);
  await onboard(page);
  await start(page);
  const panel = page.getByRole('region', { name: 'Volume' });
  const melodie = panel.getByRole('switch', { name: 'Melodie', exact: true });
  const jouw = panel.getByRole('switch', { name: 'Jouw stem', exact: true });
  await expect(melodie).toHaveAttribute('aria-checked', 'true');
  await expect(jouw).toHaveAttribute('aria-checked', 'true');
  // Two voices at first, without sliders; big targets (2.5.8 asks 24 px, we give 48).
  await expect(panel.getByRole('slider')).toHaveCount(0);
  for (const name of [
    'Melodie zachter',
    'Melodie luider',
    'Jouw stem zachter',
    'Jouw stem luider',
  ]) {
    const box = (await panel.getByRole('button', { name, exact: true }).boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(48);
    expect(box.height).toBeGreaterThanOrEqual(48);
  }

  // Softer melody while it plays: heard at once, and the take goes on.
  await panel.getByRole('button', { name: 'Melodie zachter', exact: true }).click();
  await expect.poll(() => bus(page, 'melody')).toBeCloseTo(0.7, 5);
  expect(['aftellen', 'zingen']).toContain(await phase(page));
  // Space on a panel button is that button, not "pause".
  await panel.getByRole('button', { name: 'Melodie luider', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect.poll(() => bus(page, 'melody')).toBeCloseTo(0.8, 5);
  expect(['aftellen', 'zingen']).toContain(await phase(page));

  // Your own voice off while singing: silent at once; this attempt keeps "off".
  await expect.poll(() => phase(page), { timeout: 30_000 }).toBe('zingen');
  await jouw.click();
  await expect(jouw).toHaveAttribute('aria-checked', 'false');
  await expect(panel.getByText('uit · Uit: je zingt alleen')).toBeVisible();
  expect(await bus(page, 'support')).toBe(0);
  expect(await phase(page)).toBe('zingen');
  const result = page.locator('[data-result-panel]');
  await expect(result).toContainText(/Raak|Bijna|Nog eens/, { timeout: 60_000 });
  const after = await page.evaluate(() => window.__demunnik!.session!.getState().progress);
  expect(after?.support).toBe(0);
  await expect(result).not.toContainText('Steunstem zachter');
  // Not playing: no panel, and the support bus is back at its volume for listening.
  await expect(page.getByRole('region', { name: 'Volume' })).toHaveCount(0);
  expect(await bus(page, 'support')).toBeCloseTo(0.8, 5);

  // All voices: opened it stays open (stored), with a slider per voice.
  await start(page, VERSE);
  await panel.getByRole('button', { name: 'Alle stemmen' }).click();
  await expect(panel.getByRole('button', { name: 'Minder' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  for (const name of ['Melodie', 'Jouw stem', 'Inzetnoot en tik', 'Totaal'])
    await expect(panel.getByRole('slider', { name, exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Totaal luider', exact: true }).click();
  await expect.poll(() => bus(page, 'master')).toBeCloseTo(0.95, 5);
  // Escape still pauses.
  await page.keyboard.press('Escape');
  await expect.poll(() => phase(page)).toBe('pauze');
  await start(page, VERSE);
  await expect(panel.getByRole('slider', { name: 'Totaal', exact: true })).toBeVisible();
  await expect(panel.getByRole('slider', { name: 'Totaal', exact: true })).toHaveAttribute(
    'aria-valuetext',
    '95%',
  );
  // Louder than before is possible (up to 150 %). At the top the plus says it is
  // disabled but keeps the focus, so Space there does not pause the take.
  const louder = panel.getByRole('button', { name: 'Totaal luider', exact: true });
  for (let i = 0; i < 6; i++) await louder.click();
  await expect(louder).toHaveAttribute('aria-disabled', 'true');
  await expect.poll(() => bus(page, 'master')).toBeCloseTo(1.5, 5);
  await louder.focus();
  await page.keyboard.press('Space');
  await expect(louder).toBeFocused();
  expect(['aftellen', 'zingen']).toContain(await phase(page));
  // "Totaal" has no switch: the app never goes silent as a whole.
  await expect(panel.getByRole('switch', { name: 'Totaal', exact: true })).toHaveCount(0);
  // Melody off with one tap, and back at the volume it had.
  await panel.getByRole('switch', { name: 'Melodie', exact: true }).click();
  await expect.poll(() => bus(page, 'melody')).toBe(0);
  await panel.getByRole('switch', { name: 'Melodie', exact: true }).click();
  await expect.poll(() => bus(page, 'melody')).toBeCloseTo(0.8, 5);
  // Escape pauses from a focused panel slider too.
  await panel.getByRole('slider', { name: 'Melodie', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect.poll(() => phase(page)).toBe('pauze');

  // The same panel in the settings sheet (paused), stored for all songs.
  await page.getByRole('button', { name: 'Instellingen voor oefenen' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('slider', { name: 'Totaal', exact: true })).toHaveAttribute(
    'aria-valuetext',
    '150%',
  );
  await expect(sheet.getByRole('switch', { name: 'Jouw stem', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  // The practice mix stays in practice: after leaving, every bus is at its plain volume
  // (listening, playback and the calibration use them).
  await page.goto('/?dev=1#/liedjes/amazing-grace');
  await expect(page.getByRole('heading', { name: 'Tweede stemmen' })).toBeVisible();
  expect(await bus(page, 'master')).toBeCloseTo(0.85, 5);
  expect(await bus(page, 'melody')).toBeCloseTo(0.8, 5);
  expect(await bus(page, 'support')).toBeCloseTo(0.8, 5);
  expect(external).toEqual([]);
});

test('driestemmig: in het voorbeeld toont het paneel de derde stem zoals je hem hoort', async ({
  page,
}) => {
  await onboard(page);
  await page.goto('/?dev=1#/liedjes/amazing-grace');
  await page.getByRole('radio', { name: 'Driestemmig' }).click();
  const href = (await page
    .getByRole('link', { name: 'Frase 1', exact: true })
    .first()
    .getAttribute('href'))!;
  await page.goto('/?dev=1#/');
  await page.goto(`/?dev=1${href}`);
  await expect(page.getByRole('button', { name: /^(Zing|Start)$/ })).toBeVisible();
  // The third voice turned down to "off" (0 %) in the settings.
  await page.getByRole('button', { name: 'Instellingen voor oefenen' }).click();
  const slider = page.getByRole('dialog').getByRole('slider', { name: 'Derde stem' });
  await slider.focus();
  await page.keyboard.press('Home');
  await expect(slider).toHaveAttribute('aria-valuetext', '0%');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // A new trio voice starts with the whole trio as an example, at 70 % for that voice.
  await page.evaluate(() => window.__demunnik!.setScenario('doel'));
  await page.getByRole('button', { name: /^(Zing|Start)$/ }).click();
  await expect.poll(() => phase(page)).toBe('voorbeeld');
  const panel = page.getByRole('region', { name: 'Volume' });
  await panel.getByRole('button', { name: 'Alle stemmen' }).click();
  // No switch during the example (the example always plays the whole trio), the level
  // you hear, and "luider" goes up from there.
  await expect(panel.getByRole('switch', { name: 'Derde stem', exact: true })).toHaveCount(0);
  await expect(panel.getByRole('slider', { name: 'Derde stem', exact: true })).toHaveAttribute(
    'aria-valuetext',
    '70%',
  );
  expect(await bus(page, 'third')).toBeCloseTo(0.7, 5);
  await panel.getByRole('button', { name: 'Derde stem luider', exact: true }).click();
  await expect.poll(() => bus(page, 'third')).toBeCloseTo(0.8, 5);
  await expect(page.getByText('Luister: alle drie de stemmen', { exact: true })).toBeVisible();
  // Your own line off for this example: the label says what still plays.
  await panel.getByRole('switch', { name: 'Jouw stem', exact: true }).click();
  await expect(page.getByText('Luister: het voorbeeld', { exact: true })).toBeVisible();
  expect(await bus(page, 'support')).toBe(0);
  await page.keyboard.press('Escape');
});

test('liggend: het volume staat rechts van de notenbaan en past op het scherm', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await onboard(page);
  await start(page);
  const panel = page.getByRole('region', { name: 'Volume' });
  const lane = (await page.getByRole('img', { name: /^Notenbaan/ }).boundingBox())!;
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(lane.x + lane.width - 1);
  expect(box.x + box.width).toBeLessThanOrEqual(844 + 0.5);
  for (const name of [
    'Melodie zachter',
    'Melodie luider',
    'Jouw stem zachter',
    'Jouw stem luider',
  ]) {
    const b = (await panel.getByRole('button', { name, exact: true }).boundingBox())!;
    expect(b.y + b.height).toBeLessThanOrEqual(390 + 0.5);
    expect(b.x + b.width).toBeLessThanOrEqual(844 + 0.5);
  }
  await expect(panel.getByText('Jouw stem', { exact: true })).toBeVisible();
});
