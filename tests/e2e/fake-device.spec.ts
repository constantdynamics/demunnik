/**
 * The real Chromium fake microphone (--use-file-for-fake-audio-capture):
 * getUserMedia → AudioWorklet → Worker → scoring, with a steady D4 held
 * against a G3 drone (warm-up "Kwint boven een bordun" for a tenor).
 */
import { expect, test } from '@playwright/test';
import { onboard } from './helpers';

test('nepmicrofoon: kwint boven de bordun wordt Raak', async ({ page }) => {
  await onboard(page, 'Tenor', true);
  await page.goto('/?dev=1#/oefenen/opwarmer:kwint/oefening');
  await page.getByRole('button', { name: /^(Zing|Start)$/ }).click();
  const panel = page.locator('[data-result-panel]');
  await expect(panel).toContainText(/Raak|Bijna|Nog eens|Niet gehoord/, { timeout: 60_000 });
  const text = await panel.innerText();
  expect(text.trim()).toMatch(/^Raak/);
  const state = await page.evaluate(() => window.__demunnik!.micState());
  expect(state.test).toBe(false); // the real getUserMedia path was used
});
