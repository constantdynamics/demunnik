/**
 * End-to-end: the learning loop with a synthetic singer that runs through the
 * real pipeline (AudioWorklet → Worker → pitch → scoring), briefing §13.7.
 */
import { expect, test } from '@playwright/test';
import { attempt, onboard, watchExternal } from './helpers';

test.describe('leerlus met nep-microfoon', () => {
  test('scenario’s: juiste stem, te laag, melodie, octaaf, stilte, te laat', async ({ page }) => {
    const external = watchExternal(page);
    await onboard(page, 'Tenor');
    const cases: [string, RegExp, RegExp][] = [
      ['doel', /^Raak/, /Raak/],
      ['laag40', /^Bijna/, /te laag/],
      ['melodie', /^Nog eens/, /melodie/],
      ['octaaf', /^Raak/, /octaaf lager/],
      ['stilte', /^Niet gehoord/, /hoorde/],
      ['laat', /^(Bijna|Nog eens)/, /inzet|laat/i],
    ];
    for (const [scenario, verdict, tip] of cases) {
      const text = await attempt(page, scenario);
      expect(text.trim(), scenario).toMatch(verdict);
      expect(text, scenario).toMatch(tip);
      // Never keep looping on silence: no automatic next attempt after "niet gehoord".
      if (scenario === 'stilte') expect(text).not.toMatch(/Volgende poging/);
      else expect(text).toMatch(/Volgende poging/);
    }
    expect(external).toEqual([]);
  });

  test('smoke: oefenen → oordeel → terugluisteren → herladen → voortgang bewaard', async ({
    page,
  }) => {
    const external = watchExternal(page);
    await onboard(page, 'Tenor');
    const text = await attempt(page, 'doel');
    expect(text).toMatch(/^Raak/);
    // The support voice fades after a success.
    expect(text).toMatch(/Steunstem zachter: 60%/);
    await page.getByRole('link', { name: 'Terugluisteren' }).click();
    await expect(page.getByRole('heading', { name: 'Terugluisteren' })).toBeVisible();
    await expect(page.getByText(/beste van de dag/)).toBeVisible();
    await page.getByRole('radio', { name: 'Jij + doelstem' }).click();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Terugluisteren' })).toBeVisible();
    await page.goto('/?dev=1#/voortgang');
    await expect(page.getByRole('heading', { name: 'Amazing Grace' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Dag 1/ })).toBeVisible();
    await page.goto('/?dev=1#/liedjes/amazing-grace');
    await expect(page.getByRole('link', { name: /Frase 1, beste score/ }).first()).toBeVisible();
    expect(external).toEqual([]);
  });

  test('beheersing: drie keer Raak zonder steun', async ({ page }) => {
    await onboard(page, 'Tenor');
    await page.goto('/?dev=1#/instellingen');
    await page.getByRole('radio', { name: '100 → 50 → 0' }).click();
    await page.getByRole('radio', { name: '2× Raak' }).click();
    let last = '';
    for (let i = 0; i < 4; i++) last = await attempt(page, 'doel');
    expect(last).toMatch(/Deze frase zit/);
    await expect(page.getByRole('button', { name: 'Koppelen' })).toBeVisible();
  });

  test('vrije modus en opwarmer', async ({ page }) => {
    await onboard(page, 'Tenor');
    const free = await attempt(
      page,
      'doel',
      '#/oefenen/amazing-grace/couplet-1?eenheid=p0&modus=vrij',
    );
    expect(free).toMatch(/passend \d+ · zuiver \d+ · eigen lijn \d+/);
    const warm = await attempt(page, 'doel', '#/oefenen/opwarmer:kwint/oefening');
    expect(warm).toMatch(/^Raak/);
  });

  test('doorloopmodus met overzicht per frase', async ({ page }) => {
    await onboard(page, 'Tenor');
    await page.goto(
      '/?dev=1#/oefenen/amazing-grace/couplet-1?eenheid=sectie&modus=doorloop&lijn=auteur:gospel',
    );
    await page.evaluate(() => window.__demunnik!.setScenario('doel'));
    await page.getByRole('button', { name: /^(Zing|Start)$/ }).click();
    await expect(page.getByText(/Couplet 1 · frase 4/)).toBeVisible({ timeout: 90_000 });
  });
});
