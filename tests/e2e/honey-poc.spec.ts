import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { bigText, nextFrames } from './support/layout';

// SCRUM-464 POC probe (deleted with src/progress/honey/poc before the merge): the honey POC page
// loads, every Replay plays and ends, the full screens fit the defined devices (both engines, 100%
// and 200% text, EN and SK), and reduced motion shows the final frame without any animation.

const POC = '/poc/honey';
const POURS = [6, 14, 30, 40, 60, 80, 120];
const WARMS = ['one', 'three', 'hive'];
const REPLAYS = [...POURS.map((d) => `replay-pour-${d}`), ...WARMS.map((w) => `replay-warm-${w}`)];
/** The defined devices (Peter's list in the brief). */
const DEVICES: [string, number, number][] = [
  ['phone 390x844', 390, 844],
  ['phone 360x640', 360, 640],
  ['small phone 320x568', 320, 568],
  ['phone landscape 844x390', 844, 390],
  ['phone landscape 568x320', 568, 320],
  ['tablet 820x1180', 820, 1180],
  ['tablet 1180x820', 1180, 820],
  ['foldable 884x1004', 884, 1004],
  ['desktop 1366x900', 1366, 900],
];
const FIT_DIR = process.env.HONEY_FIT_DIR ?? 'test-results/honey-fit';

const running = (page: Page) =>
  page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);

/** Measures the open full screen: card and text inside the window, picture height. */
function measure(page: Page) {
  return page.evaluate(() => {
    const layer = document.querySelector<HTMLElement>('.honey-full')!;
    const card = layer.querySelector('.honey-full-card')!.getBoundingClientRect();
    const line = layer.querySelector('.honey-full-line')!;
    const range = document.createRange();
    range.selectNodeContents(line);
    const text = range.getBoundingClientRect();
    const art = layer.querySelector('.honey-full-art')!.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    return {
      vw,
      vh,
      card: [card.left, card.top, card.right, card.bottom].map(Math.round),
      text: [text.left, text.top, text.right, text.bottom].map(Math.round),
      artHeight: Math.round(art.height),
      layerScroll: layer.scrollHeight - layer.clientHeight,
      pageScrollY: scrollY,
    };
  });
}

test('the POC page loads with every still picture', async ({ page }) => {
  await page.goto(POC);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Honey streak');
  // 10 tiers x (3 looks x 4 sizes) + leaderboard rows (normal, frozen).
  expect(await page.locator('.honey-icon').count()).toBeGreaterThanOrEqual(10 * 3 * 4 + 10 * 2);
});

test('the app (not the POC) runs at /', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.poc-page')).toHaveCount(0);
});

test('every Replay plays (moves) and ends by itself', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(POC);
  for (const id of REPLAYS) {
    await page.getByTestId(id).click();
    const full = page.locator('.honey-full');
    await expect(full).toBeVisible();
    await expect(full).not.toHaveAttribute('data-still');
    expect(await running(page), id).toBeGreaterThan(0);
    // POUR_MS 3400 / WARM_UP_MS 3200, plus slack.
    await expect(full, id).toHaveCount(0, { timeout: 6000 });
    // Focus goes back to the Replay button.
    await expect(page.getByTestId(id)).toBeFocused();
  }
  // Drops: move for about 1.2 s, then stop.
  await page.getByTestId('replay-drops').click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .getAnimations()
            .filter((a) => (a.effect as KeyframeEffect).target?.closest('.honey-drops')).length,
      ),
    )
    .toBeGreaterThan(0);
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            document
              .getAnimations()
              .filter(
                (a) =>
                  a.playState === 'running' &&
                  (a.effect as KeyframeEffect).target?.closest('.honey-drops'),
              ).length,
        ),
      { timeout: 3000 },
    )
    .toBe(0);
});

test('a tap skips a full screen, but not the quick second tap of a double tap', async ({
  page,
}) => {
  await page.goto(POC);
  await page.getByTestId('replay-pour-30').click();
  const full = page.locator('.honey-full');
  await expect(full).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(full).toBeVisible();
  await page.waitForTimeout(700);
  await page.mouse.click(5, 5);
  await expect(full).toHaveCount(0, { timeout: 500 });
  await page.getByTestId('replay-warm-hive').click();
  await expect(full).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(full).toHaveCount(0, { timeout: 500 });
});

test('the summary mock runs the real order', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(POC);
  const log = page.getByTestId('summary-log');
  const mock = page.getByTestId('summary-mock');
  // Normal day: fill, fanfare, drops.
  await page.getByTestId('summary-normal').click();
  await expect(mock).toHaveAttribute('data-phase', 'drops', { timeout: 5000 });
  // Milestone: full screen after the fill, then the end.
  await page.getByTestId('summary-milestone').click();
  await expect(page.locator('.honey-full[data-kind="pour"]')).toBeVisible({ timeout: 6000 });
  await expect(mock).toHaveAttribute('data-phase', 'end', { timeout: 6000 });
  const order = (await log.locator('li').allTextContents()).map((l) => l.replace(/^\d+ ms: /, ''));
  expect(order.slice(0, 4)).toEqual([
    'summary shows',
    expect.stringMatching(/^points fill the bar/),
    'fanfare (sound in the app)',
    'milestone full screen',
  ]);
  // Warm-up: full screen, then the bar shrinks by the cost.
  await page.getByTestId('summary-warm').click();
  await expect(page.locator('.honey-full[data-kind="warm-jars"]')).toBeVisible({ timeout: 6000 });
  await expect(mock).toHaveAttribute('data-phase', 'end', { timeout: 6000 });
  await expect(log).toContainText('the bar shrinks by 13');
});

test('reduced motion: final pictures only, no animation anywhere', async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(POC);
  await nextFrames(page);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  for (const id of [...REPLAYS, ...REPLAYS.map((r) => `${r}-reduced`)]) {
    await page.getByTestId(id).click();
    await expect(page.locator('.honey-full')).toHaveAttribute('data-still', 'true');
    await nextFrames(page);
    expect(await page.evaluate(() => document.getAnimations().length), id).toBe(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.honey-full')).toHaveCount(0);
  }
  await page.getByTestId('replay-drops').click();
  await nextFrames(page);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  await page.getByTestId('open-window').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await nextFrames(page);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

for (const [name, width, height] of DEVICES)
  test(`full screens fit ${name} (100% and 200% text, EN and SK)`, async ({ page }, info) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    const rows: Record<string, unknown>[] = [];
    for (const text of [100, 200])
      for (const language of ['EN', 'SK']) {
        await page.goto(POC);
        if (text === 200) await bigText(page);
        await page
          .getByRole('group', { name: 'Language' })
          .last()
          .getByRole('button', { name: language })
          .click();
        // The reduced versions show the final frame at once (same layout as the moving ones).
        for (const id of REPLAYS) {
          await page.getByTestId(`${id}-reduced`).click();
          await expect(page.locator('.honey-full')).toBeVisible();
          await nextFrames(page);
          const m = await measure(page);
          rows.push({ id, textSize: text, language, ...m });
          const where = `${name} ${text}% ${language} ${id}`;
          const [cl, ct, cr, cb] = m.card;
          const [tl, tt, tr, tb] = m.text;
          expect(cl, where).toBeGreaterThanOrEqual(0);
          expect(ct, where).toBeGreaterThanOrEqual(0);
          expect(cr, where).toBeLessThanOrEqual(m.vw + 1);
          expect(cb, where).toBeLessThanOrEqual(m.vh + 1);
          expect(tl, where).toBeGreaterThanOrEqual(cl);
          expect(tr, where).toBeLessThanOrEqual(cr + 1);
          expect(tt, where).toBeGreaterThanOrEqual(ct);
          expect(tb, where).toBeLessThanOrEqual(cb + 1);
          expect(m.layerScroll, where).toBeLessThanOrEqual(0);
          // The picture stays a real picture (not squeezed away by the text).
          expect(m.artHeight, where).toBeGreaterThanOrEqual(80);
          await page.keyboard.press('Escape');
          await expect(page.locator('.honey-full')).toHaveCount(0);
        }
      }
    mkdirSync(FIT_DIR, { recursive: true });
    writeFileSync(
      `${FIT_DIR}/${info.project.name}-${width}x${height}.json`,
      JSON.stringify(rows, null, 1),
    );
  });
