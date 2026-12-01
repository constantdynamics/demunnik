/**
 * Screenshots of the main screens (briefing §18): practice screen in portrait
 * 390×844, landscape and tablet 820×1180, plus the other screens. Written to
 * docs/screenshots for review.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { AG, onboard } from './helpers';

const DIR = 'docs/screenshots';
test.skip(!process.env.SCREENSHOTS, 'Alleen met SCREENSHOTS=1');
test.use({ deviceScaleFactor: 2 });

async function shot(page: Page, name: string) {
  // Lazy routes show "Laden…" until their chunk is in; wait for the real screen.
  await expect(page.getByText('Laden…')).toHaveCount(0, { timeout: 15_000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${DIR}/${name}.png` });
}

/** Scroll an element to the top of the screen, just below the sticky page header. */
async function scrollToTop(target: Locator) {
  await target.evaluate((el) => {
    const header = document.querySelector('header');
    (el as HTMLElement).style.scrollMarginTop = `${(header?.offsetHeight ?? 0) + 8}px`;
    el.scrollIntoView({ block: 'start' });
  });
}

async function sing(page: Page, url: string, scenario = 'doel', midwayShot?: string) {
  await page.goto('/?dev=1&schoon=1#/');
  await page.goto(`/?dev=1&schoon=1${url}`);
  await page.evaluate((s) => window.__demunnik!.setScenario(s), scenario);
  await page.getByRole('button', { name: /^(Zing|Start)$/ }).click();
  if (midwayShot) {
    await page.waitForTimeout(6500);
    await shot(page, midwayShot);
  }
  await expect(page.locator('[data-result-panel]')).toContainText(/Raak|Bijna|Nog eens/, {
    timeout: 60_000,
  });
  await page.getByRole('button', { name: /pauzeer/ }).click();
}

test('schermen', async ({ page }) => {
  await page.goto('/?dev=1&schoon=1#/welkom');
  await shot(page, '01-welkom');
  await onboard(page, 'Tenor');
  await page.goto(
    '/?dev=1&schoon=1#/oefenen/amazing-grace/couplet-1?eenheid=p0&modus=oefen&lijn=auteur:gospel',
  );
  await expect(page.getByRole('button', { name: /^(Zing|Start)$/ })).toBeVisible();
  await shot(page, '02-oefenen-klaar');
  await sing(page, AG, 'laag40', '03-oefenen-zingen');
  await shot(page, '04-oefenen-oordeel');
  expect(await page.evaluate(() => window.__demunnik!.testTakes())).toBe(4);
  await page.setViewportSize({ width: 844, height: 390 });
  await shot(page, '05-oefenen-landschap');
  await page.setViewportSize({ width: 820, height: 1180 });
  await shot(page, '06-oefenen-tablet');
  await page.setViewportSize({ width: 390, height: 844 });
  await sing(
    page,
    '#/oefenen/amazing-grace/couplet-1?eenheid=p0&modus=vrij',
    'doel',
    '07-vrij-zingen',
  );
  await shot(page, '08-vrij-oordeel');
  await page.goto('/?dev=1&schoon=1#/');
  await shot(page, '09-vandaag');
  await page.goto('/?dev=1&schoon=1#/liedjes');
  await shot(page, '10-liedjes');
  await page.goto('/?dev=1&schoon=1#/liedjes/amazing-grace');
  await shot(page, '11-lied');
  await page.goto('/?dev=1&schoon=1#/voortgang');
  await shot(page, '12-voortgang');
  await page.getByRole('link', { name: /Dag 1/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Terugluisteren' })).toBeVisible();
  await page.locator('canvas').click({ position: { x: 200, y: 300 } });
  await shot(page, '13-terugluisteren');
  await page.goto('/?dev=1&schoon=1#/liedjes/nieuw');
  await page.getByRole('button', { name: /Akkoordenblad plakken/ }).click();
  await page
    .getByLabel('Akkoordenblad of ChordPro')
    .fill(
      '[Refrein]\nF        F       G7\nGuantanamera, guajira\nC        F       G7\nGuantanamera\n\n[Couplet]\nC       F        G7\nYo soy un hombre sincero',
    );
  await page.getByRole('button', { name: 'Lees het blad' }).click();
  await shot(page, '14-nieuw-akkoordenblad');
  await page.goto('/?dev=1&schoon=1#/instellingen');
  await shot(page, '15-instellingen');
  await page.goto('/?dev=1&schoon=1#/opwarmen');
  await shot(page, '16-opwarmen');
});

/** Driestemmig (D32–D35): the song page's trio card, and singing a trio voice. */
test('driestemmig', async ({ page }) => {
  test.setTimeout(240_000);
  await onboard(page, 'Tenor');
  await page.goto('/?dev=1&schoon=1#/liedjes/amazing-grace');
  await page.getByRole('radio', { name: 'Driestemmig' }).click();
  const heading = page.getByRole('heading', { name: /^Driestemmig · / });
  await expect(heading).toBeVisible();
  await scrollToTop(page.getByRole('radiogroup', { name: 'Samenzang' }));
  await shot(page, '17-lied-trio');
  await page.setViewportSize({ width: 844, height: 390 });
  await scrollToTop(heading);
  await shot(page, '17-lied-trio-landschap');
  await page.setViewportSize({ width: 390, height: 844 });
  const href = await page
    .getByRole('link', { name: 'Frase 1', exact: true })
    .first()
    .getAttribute('href');
  // A new trio voice: first the whole trio, then you sing (shot while singing).
  await page.goto('/?dev=1&schoon=1#/');
  await page.goto(`/?dev=1&schoon=1${href}`);
  await page.evaluate(() => window.__demunnik!.setScenario('doel'));
  await page.getByRole('button', { name: /^(Zing|Start)$/ }).click();
  const singing = page.getByRole('img', { name: /^Notenbaan: zing / });
  const panel = page.locator('[data-result-panel]');
  await expect(singing).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(3000);
  await shot(page, '18-oefenen-trio');
  await expect(panel).toContainText(/Raak|Bijna|Nog eens/, { timeout: 60_000 });
  await page.getByRole('button', { name: /pauzeer/ }).click();
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByRole('button', { name: /^(Nog eens|Verder)$/ }).click();
  await expect(singing).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(3000);
  await shot(page, '18-oefenen-trio-landschap');
  await expect(panel).toContainText(/Raak|Bijna|Nog eens/, { timeout: 60_000 });
  await page.getByRole('button', { name: /pauzeer/ }).click();
});

test('volume', async ({ page }) => {
  test.setTimeout(180_000);
  await onboard(page, 'Tenor');
  await page.goto('/?dev=1&schoon=1#/');
  await page.goto(`/?dev=1&schoon=1${AG.replace('eenheid=p0', 'eenheid=sectie')}`);
  await expect(page.getByRole('button', { name: /^(Zing|Start)$/ })).toBeVisible();
  await page.evaluate(() => window.__demunnik!.setScenario('doel'));
  await page.getByRole('button', { name: /^(Zing|Start)$/ }).click();
  const panel = page.getByRole('region', { name: 'Volume' });
  await expect(panel).toBeVisible();
  await page.waitForTimeout(3000);
  await shot(page, '19-oefenen-volume');
  await panel.getByRole('button', { name: 'Alle stemmen' }).click();
  await shot(page, '19-oefenen-volume-alle');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByRole('button', { name: /^(Verder|Nog eens)$/ }).click();
  await expect(panel).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(3000);
  await shot(page, '19-oefenen-volume-landschap');
  await page.keyboard.press('Escape');
});
