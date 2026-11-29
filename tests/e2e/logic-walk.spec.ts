import { expect, test } from '@playwright/test';
import { DEMO_MS, openLogic, startLesson, puzzle, rightPath } from './support/logic';

// SCRUM-262: Logic level 1: walking the bear (right and wrong walks, keyboard, double taps, reduced
// motion).

test('right walk: the bear ends on the honey, happy bear, Next; first try counted on the summary', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLogic(page);
  await page.getByRole('radio', { name: '5 exercises' }).check({ force: true });
  await page.locator('.logic-home .start-button').click();
  await expect(page.locator('.logic-board')).toBeVisible({ timeout: DEMO_MS + 3000 });
  for (let i = 0; i < 5; i++) {
    for (const arrow of await rightPath(page)) await page.locator(arrow).click();
    await page.locator('.logic-go').click();
    await expect(page.locator('#answer-feedback')).toHaveText(
      'The bear found the honey! Well done.',
    );
    await expect(page.locator('.logic-bear svg')).toHaveAttribute('data-mood', 'happy');
    const p = await puzzle(page);
    await expect(page.locator('.logic-bear')).toHaveAttribute(
      'style',
      new RegExp(`--row: ${p.honeyRow}; --col: ${p.honeyCol}`),
    );
    await page.getByRole('button', { name: i < 4 ? 'Next exercise' : 'See how you did' }).click();
  }
  await expect(page.getByText('5 / 5')).toBeVisible();
});

test('wrong walk: paw dots, the bear back at the start, arrows kept; a change clears the dots', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startLesson(page, 'sk');
  const p = await puzzle(page);
  // One arrow away from the bear, never to the honey (the honey is 2-4 moves away).
  const arrow = p.bearCol < 3 ? '.arrow-right' : '.arrow-left';
  await page.locator(arrow).click();
  await page.locator('.logic-go').click();
  await expect(page.locator('#answer-feedback')).toHaveText(
    /Medveď nie je pri mede\. Oprav šípky a skús znova\./,
  );
  await expect(page.locator('.logic-cell[data-paw]')).toHaveCount(1);
  await expect(page.locator('.logic-bear')).toHaveAttribute(
    'style',
    new RegExp(`--row: ${p.bearRow}; --col: ${p.bearCol}`),
  );
  await expect(page.locator('.arrow-slot[data-filled]')).toHaveCount(1);
  await page.locator('.logic-remove').click();
  await expect(page.locator('.logic-cell[data-paw]')).toHaveCount(0);
  await expect(page.locator('#answer-feedback')).toHaveText('');
});

test('keyboard: arrow keys plan, Backspace removes, Enter goes; Tab + Enter on Show me stays Show me', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await startLesson(page);
  await expect(page.locator('.logic-board')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Backspace');
  const keys = (await rightPath(page)).map((a) =>
    a === '.arrow-right'
      ? 'ArrowRight'
      : a === '.arrow-left'
        ? 'ArrowLeft'
        : a === '.arrow-up'
          ? 'ArrowUp'
          : 'ArrowDown',
  );
  for (const key of keys) await page.keyboard.press(key);
  await expect(page.locator('.arrow-slot[data-filled]')).toHaveCount(keys.length);
  // No page scroll from the arrow keys.
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.locator('.logic-show-me').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.logic-demo')).toBeVisible();
  await expect(page.locator('.logic-board')).toBeVisible({ timeout: DEMO_MS + 3000 });
  await expect(page.locator('.arrow-slot[data-filled]')).toHaveCount(keys.length);
  await page.locator('.logic-board').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#answer-feedback')).toHaveText(/found the honey/);
  await expect(page.getByRole('button', { name: 'Next exercise' })).toBeFocused();
});

test('a double tap on Go walks once and counts one try', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startLesson(page);
  const p = await puzzle(page);
  await page.locator(p.bearCol < 3 ? '.arrow-right' : '.arrow-left').click();
  await page.locator('.logic-go').dblclick();
  await expect(page.locator('#answer-feedback')).toHaveText(/not at the honey/);
  await expect(page.locator('.logic-cell[data-paw]')).toHaveCount(1);
});

test('QA271-01: right after a wrong walk an arrow tap counts at once and Go walks again', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startLesson(page);
  const p = await puzzle(page);
  const away = p.bearCol < 3 ? '.arrow-right' : '.arrow-left';
  await page.locator(away).click();
  await page.locator('.logic-go').click();
  // Tap an arrow in the same frame the retry text appears (no waiting for the walk back).
  const tapped = await page.evaluate(
    (selector) =>
      new Promise<{ before: number; after: number }>((resolve) => {
        const filled = () => document.querySelectorAll('.arrow-slot[data-filled]').length;
        const poll = () => {
          if (!document.getElementById('answer-feedback')!.textContent) {
            requestAnimationFrame(poll);
            return;
          }
          const before = filled();
          document.querySelector<HTMLButtonElement>(selector)!.click();
          setTimeout(() => resolve({ before, after: filled() }), 50);
        };
        poll();
      }),
    p.bearRow < 3 ? '.arrow-down' : '.arrow-up',
  );
  expect(tapped).toEqual({ before: 1, after: 2 });
  await expect(page.locator('.logic-cell[data-paw]')).toHaveCount(0);
  // The bear is on the start, and Go walks again straight away.
  await expect(page.locator('.logic-bear')).toHaveAttribute(
    'style',
    new RegExp(`--row: ${p.bearRow}; --col: ${p.bearCol}`),
    { timeout: 200 },
  );
  await page.locator('.logic-go').click();
  await expect(page.locator('.logic-practice')).toHaveAttribute('data-walking', 'true', {
    timeout: 300,
  });
  await expect(page.locator('#answer-feedback')).not.toHaveText('');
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
