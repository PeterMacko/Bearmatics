import { expect, test, type Page } from '@playwright/test';
import { LOGIC_DEMO_MS, openLogic, puzzle } from './support/logic';
import { SETTLE_WAIT_MS } from './support/timing';

// SCRUM-289 / SCRUM-294: the Logic demo once per device (three still steps with reduced motion,
// SCRUM-262) and the "?" balloon.

const DEMO_SEEN_KEY = 'bearmatics-logic-demo-seen';
const demoFlag = (page: Page) => page.evaluate((key) => localStorage.getItem(key), DEMO_SEEN_KEY);

test('demo once per device: fresh device sees it; after it finished the next lesson starts with the puzzle; Show me still plays it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLogic(page);
  expect(await demoFlag(page)).toBeNull();
  await page.locator('.logic-home .start-button').click();
  await expect(page.locator('.logic-demo')).toBeVisible();
  await expect(page.locator('.logic-board')).toBeVisible({ timeout: LOGIC_DEMO_MS + 3000 });
  expect(await demoFlag(page)).toBe('1');
  await page.locator('.back-button').click();
  await page.waitForTimeout(SETTLE_WAIT_MS); // the menu ignores the rest of the tap that left
  await page.locator('.logic-home .level-2').click();
  await expect(page.locator('.logic-home .level-2 input')).toBeChecked();
  await page.locator('.logic-home .start-button').click();
  // Straight to the puzzle: the demo never shows (not even for a frame).
  await expect(page.locator('.logic-board')).toBeVisible();
  await expect(page.locator('.logic-board')).toBeFocused();
  await expect(page.locator('.logic-demo')).toHaveCount(0);
  // A new visit (reload) on this device too. SCRUM-377: the reload shows the Logic menu again
  // (the lesson's address opens its level menu); level 1 as before.
  await page.reload();
  await page.locator('.logic-home .level-1').click();
  await page.locator('.logic-home .start-button').click();
  await expect(page.locator('.logic-board')).toBeVisible();
  await expect(page.locator('.logic-demo')).toHaveCount(0);
  await page.locator('.logic-show-me').click();
  await expect(page.locator('.logic-demo')).toBeVisible();
  await expect(page.locator('.logic-board')).toBeVisible({ timeout: LOGIC_DEMO_MS + 3000 });
});

test('demo once per device: leaving during the demo is not "seen"', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLogic(page);
  await page.locator('.logic-home .start-button').click();
  await expect(page.locator('.logic-demo')).toBeVisible();
  await page.locator('.back-button').click();
  await expect(page.locator('.logic-home')).toBeVisible();
  await page.waitForTimeout(LOGIC_DEMO_MS + 300);
  expect(await demoFlag(page)).toBeNull();
  await page.locator('.logic-home .start-button').click();
  await expect(page.locator('.logic-demo')).toBeVisible();
});

test('demo once per device: blocked storage plays the demo at every lesson (as before)', async ({
  page,
}) => {
  await page.addInitScript(() => {
    for (const name of ['getItem', 'setItem'] as const)
      Storage.prototype[name] = () => {
        throw new DOMException('blocked', 'SecurityError');
      };
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await openLogic(page);
  for (let lesson = 0; lesson < 2; lesson++) {
    await page.locator('.logic-home .start-button').click();
    await expect(page.locator('.logic-demo')).toBeVisible();
    await expect(page.locator('.logic-board')).toBeVisible({ timeout: LOGIC_DEMO_MS + 3000 });
    await page.locator('.back-button').click();
    await expect(page.locator('.logic-home')).toBeVisible();
  }
});

test('reduced motion: the demo is three still steps, then the puzzle', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await openLogic(page);
  await page.locator('.logic-home .start-button').click();
  await expect(page.locator('.logic-demo-still .demo-frame')).toHaveCount(3);
  const animations = await page
    .locator('.logic-demo')
    .evaluate((el) => el.getAnimations({ subtree: true }).length);
  expect(animations).toBe(0);
  await expect(page.locator('.logic-board')).toBeVisible({ timeout: 8000 });
  // The bear jumps from cell to cell: no transition.
  expect(
    await page.locator('.logic-bear').evaluate((el) => getComputedStyle(el).transitionDuration),
  ).toMatch(/^0s/);
  await context.close();
});

/** The balloon's box, the board's box and what a tap at the balloon's centre would hit. */
const balloonState = (page: Page) =>
  page.evaluate(() => {
    const balloon = document.querySelector<HTMLElement>('.logic-balloon');
    if (!balloon) return null;
    const b = balloon.getBoundingClientRect();
    const board = document.querySelector('.logic-board')!.getBoundingClientRect();
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return {
      inside:
        b.left >= board.left - 0.5 &&
        b.right <= board.right + 0.5 &&
        b.top >= board.top - 0.5 &&
        b.bottom <= board.bottom + 0.5,
      hitsBalloon: !!hit?.closest('.logic-balloon'),
      hidden: balloon.getAttribute('aria-hidden'),
      animations: balloon.getAnimations({ subtree: true }).length,
    };
  });

test('balloon: pops in on the first puzzle when the bear appears, inside the board, takes no taps, fades after 3 s', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openLogic(page);
  await page.locator('.logic-home .start-button').click();
  await expect(page.locator('.logic-demo')).toBeVisible();
  await expect(page.locator('.logic-balloon')).toHaveCount(0);
  await expect(page.locator('.logic-balloon')).toBeVisible({ timeout: LOGIC_DEMO_MS + 3000 });
  await page.waitForTimeout(400); // the pop in (0.3 s)
  const state = await balloonState(page);
  expect(state).toMatchObject({ inside: true, hitsBalloon: false, hidden: 'true' });
  await expect(page.locator('.logic-balloon')).toHaveCount(0, { timeout: 4000 });
});

for (const width of [320, 1366])
  test(`balloon stays inside the board on every bear column (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 900 });
    await page.addInitScript((key) => localStorage.setItem(key, '1'), DEMO_SEEN_KEY);
    await openLogic(page);
    const columns = new Set<number>();
    for (let tries = 0; tries < 40 && columns.size < 4; tries++) {
      await page.locator('.logic-home .start-button').click();
      await expect(page.locator('.logic-balloon')).toBeVisible();
      const { bearCol } = await puzzle(page);
      if (!columns.has(bearCol)) {
        columns.add(bearCol);
        await expect(page.locator('.logic-balloon')).toHaveAttribute(
          'data-side',
          bearCol === 3 ? 'left' : 'right',
        );
        await page.waitForTimeout(400);
        expect((await balloonState(page))!.inside, `bear column ${bearCol + 1}`).toBe(true);
      }
      await page.locator('.back-button').click();
      await expect(page.locator('.logic-home')).toBeVisible();
    }
    expect(columns.size).toBe(4);
  });

test('balloon, reduced motion: appears without growing (no animation)', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  await context.addInitScript((key) => localStorage.setItem(key, '1'), DEMO_SEEN_KEY);
  const page = await context.newPage();
  await openLogic(page);
  await page.locator('.logic-home .start-button').click();
  await expect(page.locator('.logic-balloon')).toBeVisible();
  expect((await balloonState(page))!.animations).toBe(0);
  await context.close();
});
