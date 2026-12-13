import { expect, test } from '@playwright/test';
import { openMathematics, openMultiplyDivide } from './support/course';

test('renumbered content retains its level badge palette', async ({ page }) => {
  await page.goto('/');
  await openMathematics(page);
  await expect(page.locator('.level-5 .level-number')).toHaveCSS(
    'background-color',
    'rgb(255, 231, 168)',
  );
  // SCRUM-403: today's Maths 6-7 are Multiply & divide 1-2; a level's badge colour follows the
  // number it shows (like every topic menu), so they share Add & subtract 1-2's colours.
  const colour = (n: number) =>
    page.locator(`.level-${n} .level-number`).evaluate((e) => getComputedStyle(e).backgroundColor);
  const addSubtract = [await colour(1), await colour(2)];
  await page.goto('/');
  await openMultiplyDivide(page);
  expect([await colour(1), await colour(2)]).toEqual(addSubtract);
  expect(addSubtract[0]).not.toBe(addSubtract[1]);
});
