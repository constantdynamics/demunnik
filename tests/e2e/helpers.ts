import { expect, type Page } from '@playwright/test';

export const AG = '#/oefenen/amazing-grace/couplet-1?eenheid=p0&modus=oefen&lijn=auteur:gospel';

/** Collects requests that leave the app's own origin. */
export function watchExternal(page: Page): string[] {
  const ext: string[] = [];
  page.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith('http://localhost:4173') && !u.startsWith('data:') && !u.startsWith('blob:'))
      ext.push(u);
  });
  return ext;
}

/** First run: skip the microphone step, pick a voice type, no listening example. */
export async function onboard(page: Page, voice = 'Tenor', withMic = false) {
  await page.goto('/?dev=1#/welkom');
  if (withMic) await page.getByRole('button', { name: /Microfoon en geluid aanzetten/ }).click();
  else await page.getByRole('button', { name: 'Later' }).click();
  await page.getByRole('button', { name: 'Verder' }).click();
  await page.getByRole('radio', { name: voice }).click();
  await page.getByRole('button', { name: 'Verder' }).click();
  await page.getByRole('button', { name: 'Begin' }).click();
  await expect(page.getByRole('heading', { name: 'De Munnik' })).toBeVisible();
  await page.goto('/?dev=1#/instellingen');
  await page.getByRole('radio', { name: 'Geen', exact: true }).click();
}

export async function attempt(page: Page, scenario: string | null, url = AG): Promise<string> {
  // Leave the practice screen first, so a new session starts (same-URL navigation keeps it).
  await page.goto('/?dev=1#/');
  await expect(page.getByRole('heading', { name: 'De Munnik' })).toBeVisible();
  await page.goto(`/?dev=1${url}`);
  await expect(page.getByRole('button', { name: /^(Zing|Start)$/ })).toBeVisible();
  if (scenario) await page.evaluate((s) => window.__demunnik!.setScenario(s), scenario);
  await page.getByRole('button', { name: /^(Zing|Start)$/ }).click();
  const panel = page.locator('[data-result-panel]');
  await expect(panel).toContainText(/Raak|Bijna|Nog eens|Niet gehoord/, { timeout: 60_000 });
  return panel.innerText();
}
