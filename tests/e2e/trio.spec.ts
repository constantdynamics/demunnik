/**
 * End-to-end: Driestemmig (D32–D35). The song page offers the trio for the
 * onboarding default Tenor; you listen to the whole trio first, then sing your
 * own voice through the real pipeline (synthetic singer), switch the third
 * voice off and on, sing another voice by mistake, and sing the melody.
 */
import { expect, test, type Page } from '@playwright/test';
import { AG, attempt, onboard, watchExternal } from './helpers';

const SONG = '/?dev=1#/liedjes/amazing-grace';

/** The parts in pitch order (high to low) per voicing, keyed by the card heading. */
const ORDER: Record<string, string[]> = {
  'Close harmony': ['Melodie', 'Middenstem', 'Onderstem'],
  Folk: ['Bovenstem', 'Melodie', 'Onderstem'],
  Gospel: ['Melodie', 'Middenstem', 'Onderstem'],
  'Twee stemmen boven': ['Bovenstem', 'Middenstem', 'Melodie'],
};

const kinds = (page: Page) => page.evaluate(() => window.__demunnik!.lastKinds());
const resetKinds = (page: Page) => page.evaluate(() => window.__demunnik!.resetKinds());
const thirdMuted = (page: Page) => page.evaluate(() => window.__demunnik!.busMuted('third'));
/** The streak of Raak without support in the open practice unit (mastery, D35). */
const streak = (page: Page) =>
  page.evaluate(() => window.__demunnik!.session?.getState().progress?.streak ?? -1);

async function driestemmig(page: Page) {
  const radio = page.getByRole('radio', { name: 'Driestemmig' });
  await radio.click();
  await expect(radio).toHaveAttribute('aria-checked', 'true');
  return page.getByRole('heading', { name: /^Driestemmig · / });
}

/** Wait for the verdict of the attempt that is running now. */
async function verdict(page: Page): Promise<string> {
  const panel = page.locator('[data-result-panel]');
  await expect(panel).toContainText(/Raak|Bijna|Nog eens|Niet gehoord/, { timeout: 60_000 });
  return (await panel.innerText()).trim();
}

test('driestemmig: kiezen, luisteren, zingen, derde stem, melodie, speakermodus', async ({
  page,
}) => {
  test.setTimeout(420_000);
  const external = watchExternal(page);
  await onboard(page, 'Tenor');

  // The duet stays as it was: no switch, and its listening example has no third voice.
  await page.goto(`/?dev=1${AG}`);
  await expect(page.getByRole('button', { name: /^(Zing|Start)$/ })).toBeVisible();
  await expect(page.getByRole('switch')).toHaveCount(0);
  await page.goto(SONG);
  await page.getByRole('button', { name: /^Luister naar / }).click();
  await expect.poll(() => kinds(page)).toContain('support');
  expect(await kinds(page)).not.toContain('third');

  // 1. Driestemmig: the card heading names the voicing, the parts are in pitch order.
  const heading = await driestemmig(page);
  await expect(heading).toBeVisible();
  const label = ((await heading.innerText()).split(' · ')[1] ?? '').trim();
  const order = ORDER[label];
  expect(order, `onbekende ligging "${label}"`).toBeDefined();
  const parts = page.getByRole('list', { name: 'Jij zingt' }).getByRole('button');
  await expect(parts).toHaveCount(3);
  for (const [i, name] of order.entries())
    await expect(parts.nth(i)).toHaveAccessibleName(new RegExp(`^${name}`));
  // The chosen part is marked by text and aria-pressed, never by colour alone.
  const chosen = parts.filter({ hasText: 'Gekozen' });
  await expect(chosen).toHaveCount(1);
  await expect(chosen).toHaveAttribute('aria-pressed', 'true');
  const chosenText = (await chosen.innerText()).trim();
  const own = order.find((n) => chosenText.startsWith(n))!;
  expect(own).not.toBe('Melodie');
  const third = order.find((n) => n !== own && n !== 'Melodie')!;
  await expect(page.locator('body')).not.toContainText('✓');

  // 2. Listening to the trio plays the anchor, your voice and the third voice.
  await page.getByRole('button', { name: 'Luister naar het trio' }).click();
  await expect
    .poll(() => kinds(page))
    .toEqual(expect.arrayContaining(['melody', 'support', 'third']));
  // "Andere ligging" offers the other fitting voicings; you can switch and come back.
  const ligging = page.locator('details', { hasText: 'Andere ligging' });
  await ligging.locator('summary').click();
  const altButton = ligging.getByRole('button').first();
  const alt = (await altButton.innerText()).trim();
  expect(Object.keys(ORDER)).toContain(alt);
  await altButton.click();
  await expect(heading).toHaveText(`Driestemmig · ${alt}`);
  await expect(parts.filter({ hasText: 'Gekozen' })).toHaveCount(1);
  await ligging.getByRole('button', { name: label, exact: true }).click();
  await expect(heading).toHaveText(`Driestemmig · ${label}`);
  await expect(parts.filter({ hasText: 'Gekozen' })).toHaveAccessibleName(new RegExp(`^${own}`));

  // 3. Open the harmony part: first the whole trio as an example, then you sing. Raak.
  await page.getByRole('link', { name: 'Frase 1', exact: true }).first().click();
  await expect(page).toHaveURL(/lijn=trio(%3A|:)/);
  const practice = new URL(page.url()).hash;
  await expect(
    page.getByText(new RegExp(`^Driestemmig .+ · jij: ${own.toLowerCase()}$`)),
  ).toBeVisible();
  const start = page.getByRole('button', { name: 'Start', exact: true });
  await expect(start).toBeVisible();
  const sw = page.getByRole('switch', { name: third, exact: true });
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await page.evaluate(() => window.__demunnik!.setScenario('doel'));
  // Switched off before the start, and nothing played since: the example must prove itself.
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  expect(await thirdMuted(page)).toBe(true);
  await resetKinds(page);
  expect(await kinds(page)).toEqual([]);
  await start.click();
  const listen = page.getByText('Luister: alle drie de stemmen', { exact: true });
  await expect(listen).toBeVisible();
  await expect(sw).toHaveCount(0);
  // The whole trio, whatever the switch says: read during the example itself, where the
  // first play since the reset is the example's (the take's comes second).
  const example = await page.evaluate(() => ({
    phase: window.__demunnik!.session?.getState().phase,
    plays: window.__demunnik!.playedKinds(),
    muted: window.__demunnik!.busMuted('third'),
  }));
  expect(example.phase).toBe('voorbeeld');
  expect(example.plays).toHaveLength(1);
  expect(example.plays[0]).toEqual(expect.arrayContaining(['melody', 'support', 'third']));
  expect(example.muted).toBe(false);
  // The screen reader hears it too.
  await expect(
    page.getByRole('status').filter({ hasText: 'Luister: alle drie de stemmen.' }),
  ).toHaveCount(1);
  // The label sits apart from the pause button, in the switch's place.
  const laneImg = page.getByRole('img', { name: /^Notenbaan/ });
  const pause = (await page.getByRole('button', { name: 'Tik om te pauzeren' }).boundingBox())!;
  const overlay = (await listen.boundingBox())!;
  const laneAtExample = (await laneImg.boundingBox())!;
  expect(overlay.y).toBeGreaterThanOrEqual(pause.y + pause.height);
  // After the example the switch is back, still off; switched on again, it sounds.
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  // The band of the switch is the one the lane keeps free of notes (reserveBottom): the
  // example's label lay inside it, so it never covered a note of the top voice.
  const band = (await sw.boundingBox())!;
  expect(await laneImg.boundingBox()).toEqual(laneAtExample);
  expect(overlay.y).toBeGreaterThanOrEqual(band.y - 0.5);
  expect(overlay.y + overlay.height).toBeLessThanOrEqual(band.y + band.height + 0.5);
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  expect(await thirdMuted(page)).toBe(false);
  expect(await verdict(page)).toMatch(/^Raak/);

  // 4. Pause the automatic next attempt and switch the third voice off.
  await page.getByRole('button', { name: /Volgende poging over \d+ s · pauzeer/ }).click();
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  expect(await thirdMuted(page)).toBe(true);
  await expect(page.getByRole('img', { name: /staat uit\.$/ })).toBeVisible();
  // Without support, so the take would count for mastery if the third voice sounded.
  const steun = page.getByRole('button', { name: /^Steunstem: / });
  for (let i = 0; i < 4; i++) {
    const was = (await steun.getAttribute('aria-label')) ?? '';
    if (/: 0 procent/.test(was)) break;
    await steun.click();
    await expect(steun).not.toHaveAttribute('aria-label', was);
  }
  await expect(steun).toHaveAttribute('aria-label', /: 0 procent/);
  const s0 = await streak(page);
  expect(s0).toBeGreaterThanOrEqual(0);
  const again = page.getByRole('button', { name: /^(Nog eens|Verder)$/ });
  await again.click();
  await expect(page.getByRole('img', { name: /^Notenbaan: zing .+ staat uit\.$/ })).toBeVisible();
  expect(await thirdMuted(page)).toBe(true);
  const off = await verdict(page);
  expect(off).toMatch(/^Raak/);
  // Raak, but with the third voice off it does not count towards mastery.
  expect(off).toContain(`Zet de ${third.toLowerCase()} weer aan`);
  expect(await streak(page)).toBe(s0);
  // Switched on again, the same take counts.
  await page.getByRole('button', { name: /Volgende poging over \d+ s · pauzeer/ }).click();
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await again.click();
  await expect(page.getByRole('img', { name: /^Notenbaan: zing .+ klinkt mee\.$/ })).toBeVisible();
  expect(await thirdMuted(page)).toBe(false);
  const on = await verdict(page);
  expect(on).toMatch(/^Raak/);
  expect(on).toMatch(/zonder steun/);
  expect(await streak(page)).toBe(s0 + 1);

  // 4b. While singing: Space on the focused switch toggles it and does not pause (D35).
  await page.getByRole('button', { name: /Volgende poging over \d+ s · pauzeer/ }).click();
  await again.click();
  await expect(page.getByRole('img', { name: /^Notenbaan: zing / })).toBeVisible();
  const pauseButton = page.getByRole('button', { name: 'Tik om te pauzeren' });
  await sw.focus();
  await page.keyboard.press(' ');
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await expect(pauseButton).toBeVisible();
  expect(await thirdMuted(page)).toBe(true);
  await page.keyboard.press(' ');
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await expect(pauseButton).toBeVisible();
  expect(await thirdMuted(page)).toBe(false);
  // Off for a moment: this Raak does not count, and the tip knows the voice is on again.
  const brief = await verdict(page);
  expect(brief).toMatch(/^Raak/);
  expect(brief).toContain(`De ${third.toLowerCase()} stond even uit`);
  expect(brief).not.toContain('weer aan');
  expect(await streak(page)).toBe(s0 + 1);

  // 4c. Off, then on again during the count-in: the third voice sounds for the whole unit,
  // so this Raak without support counts (D35). Phase check and click in one step, so the
  // click lands in the count-in for certain.
  await page.getByRole('button', { name: /Volgende poging over \d+ s · pauzeer/ }).click();
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await again.click();
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          if (window.__demunnik!.session?.getState().phase !== 'aftellen') return 'wacht';
          (document.querySelector('[role="switch"]') as HTMLElement).click();
          return window.__demunnik!.session?.getState().phase;
        }),
      { intervals: [20] },
    )
    .toBe('aftellen');
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  const countIn = await verdict(page);
  expect(countIn).toMatch(/^Raak/);
  expect(countIn).not.toContain('weer aan');
  expect(countIn).not.toContain('stond even uit');
  expect(await streak(page)).toBe(s0 + 2);

  // 5. Singing the third voice instead of your own: not Raak, and the tip names that voice.
  const wrong = await attempt(page, 'derde', practice);
  expect(wrong.trim()).not.toMatch(/^Raak/);
  expect(wrong).toMatch(/stem/);
  expect(wrong).toContain(`de ${third.toLowerCase()}`);

  // 5b. Learn the other harmony voice: choose it under "Jij zingt" in the practice sheet.
  await page.getByRole('button', { name: 'Instellingen voor oefenen' }).click();
  const sheet = page.getByRole('dialog');
  // On the way: the "Derde stem" slider at 0 % says what that means, in a live region and
  // as the slider's description (WCAG 4.1.3); at 5 % the hint is gone.
  const volume = sheet.getByRole('slider', { name: 'Derde stem' });
  await volume.focus();
  await page.keyboard.press('Home');
  await expect(volume).toHaveAttribute('aria-valuetext', '0%');
  const quiet = 'Zo zacht telt de derde stem als uit: een Raak telt dan niet mee voor beheersen.';
  await expect(sheet.getByRole('status').filter({ hasText: quiet })).toHaveCount(1);
  await expect(volume).toHaveAccessibleDescription(quiet);
  await page.keyboard.press('ArrowRight');
  await expect(volume).toHaveAttribute('aria-valuetext', '5%');
  await expect(sheet.getByText(quiet)).toHaveCount(0);
  await expect(volume).toHaveAccessibleDescription('');
  await sheet.getByRole('button', { name: new RegExp(`^${third}`) }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/lijn=trio(%3A|:)\w+(%3A|:)(hoog|laag)/);
  await expect(page.getByText(new RegExp(` · jij: ${third.toLowerCase()}$`))).toBeVisible();
  await expect(page.getByRole('switch', { name: own, exact: true })).toBeVisible();
  const otherUrl = new URL(page.url()).hash;
  expect(otherUrl).not.toBe(practice);
  expect(await attempt(page, 'doel', otherUrl)).toMatch(/^Raak/);

  // 6. Choose the melody under "Jij zingt": the other two voices sing along. Raak.
  await page.goto(SONG);
  await driestemmig(page);
  const melodie = page.getByRole('list', { name: 'Jij zingt' }).getByRole('button', {
    name: /^Melodie/,
  });
  await melodie.click();
  await expect(melodie).toHaveAttribute('aria-pressed', 'true');
  const melodyLink = page.getByRole('link', { name: 'Frase 1', exact: true }).first();
  await expect(melodyLink).toHaveAttribute('href', /lijn=trio%3A\w+%3Amelodie/);
  const melodyUrl = (await melodyLink.getAttribute('href'))!;
  expect(await attempt(page, 'doel', melodyUrl)).toMatch(/^Raak/);
  await expect(page.getByText(/ · jij: melodie$/)).toBeVisible();
  await expect(page.getByRole('switch', { name: third, exact: true })).toBeVisible();

  // 7. Speaker mode: the other voices are silent while you sing, so there is no switch.
  await page.goto('/?dev=1#/instellingen');
  await page.getByRole('radio', { name: 'Geen koptelefoon' }).click();
  await page.goto('/?dev=1#/');
  await page.goto(`/?dev=1${practice}`);
  await expect(page.getByRole('button', { name: /^(Zing|Start)$/ })).toBeVisible();
  await expect(page.getByText(/^Driestemmig .+ · jij: /)).toBeVisible();
  await expect(page.getByRole('switch')).toHaveCount(0);
  await expect(page.getByRole('img', { name: /klinkt mee|staat uit/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Instellingen voor oefenen' }).click();
  await expect(
    page.getByText('In speakermodus zwijgen de andere stemmen tijdens het zingen.'),
  ).toBeVisible();
  // The "Derde stem" slider at 0 changes nothing here: no hint, and a Raak without support
  // still counts towards mastery (nothing sounds while you sing, and there is no switch).
  const slider = page.getByRole('dialog').getByRole('slider', { name: 'Derde stem' });
  await slider.focus();
  await page.keyboard.press('Home');
  await expect(slider).toHaveAttribute('aria-valuetext', '0%');
  await expect(page.getByText(/^Zo zacht telt/)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  for (let i = 0; i < 4; i++) {
    const was = (await steun.getAttribute('aria-label')) ?? '';
    if (/: 0 procent/.test(was)) break;
    await steun.click();
    await expect(steun).not.toHaveAttribute('aria-label', was);
  }
  await expect(steun).toHaveAttribute('aria-label', /: 0 procent/);
  const before = await streak(page);
  expect(before).toBeGreaterThanOrEqual(0);
  await page.evaluate(() => window.__demunnik!.setScenario('doel'));
  await page.getByRole('button', { name: /^(Zing|Start)$/ }).click();
  const zingNu = page.getByText('Zing nu · begeleiding zwijgt', { exact: true });
  await expect(zingNu).toBeVisible({ timeout: 60_000 });
  // Its label lies in the same note-free band as the switch (step 3), never over your notes.
  const lane = (await laneImg.boundingBox())!;
  const sung = (await zingNu.boundingBox())!;
  const shift = lane.y + lane.height - (laneAtExample.y + laneAtExample.height);
  expect(sung.y).toBeGreaterThanOrEqual(band.y + shift - 0.5);
  expect(sung.y + sung.height).toBeLessThanOrEqual(band.y + band.height + shift + 0.5);
  const spk = await verdict(page);
  expect(spk).toMatch(/^Raak/);
  expect(spk).not.toContain('weer aan');
  expect(await streak(page)).toBe(before + 1);

  // 8. Nothing leaves the device.
  expect(external).toEqual([]);
});

test('driestemmig doorlopen: overzicht per frase', async ({ page }) => {
  const external = watchExternal(page);
  await onboard(page, 'Tenor');
  await page.goto(SONG);
  await driestemmig(page);
  await page.getByRole('link', { name: 'Doorlopen', exact: true }).first().click();
  await expect(page).toHaveURL(/modus=doorloop.*lijn=trio|lijn=trio.*modus=doorloop/);
  await expect(page.getByText(/^Driestemmig .+ · jij: /)).toBeVisible();
  await page.evaluate(() => window.__demunnik!.setScenario('doel'));
  await page.getByRole('button', { name: /^(Zing|Start)$/ }).click();
  await expect(page.getByText(/Couplet 1 · frase 4/)).toBeVisible({ timeout: 90_000 });
  expect(external).toEqual([]);
});
