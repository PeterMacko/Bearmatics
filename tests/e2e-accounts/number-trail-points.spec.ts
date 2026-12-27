import { expect, test, type Page } from '@playwright/test';
import { createAccount, hideFromLeaderboard, uniqueName } from '../e2e/support/account';
import { openTopic } from '../e2e/support/course';
import {
  lineSquares,
  mouseDraw,
  skipTrailDemo,
  solutionOnScreen,
} from '../e2e/support/numberTrail';
import { SETTLE_WAIT_MS } from '../e2e/support/timing';

// SCRUM-417: Number trail points against the real server (local database): one puzzle per
// lesson, size 5 (levels 1-2) / 10 (levels 3-4), 3 / 5 after Next step, plays 3-4 of a level on
// one day half points, and leaving mid-puzzle saves nothing.

test.setTimeout(150_000);

/** Plays Number trail level `shown` from its menu to the summary (mouse), optionally with Next step. */
async function play(page: Page, shown: 1 | 2 | 3 | 4, helped = false) {
  await page.locator(`.level-option.level-${shown}`).click();
  await page.locator('.start-button').click();
  await expect(page.locator('.trail-square').first()).toBeVisible();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  if (helped) await page.getByRole('button', { name: 'Next step' }).click();
  await mouseDraw(page, await solutionOnScreen(page));
  await expect(page.locator('.summary')).toBeVisible({ timeout: 6000 });
}
async function backToLevels(page: Page) {
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await page.locator('.summary .secondary').click();
  await expect(page.locator('.level-options')).toBeVisible();
  await page.waitForTimeout(SETTLE_WAIT_MS); // the menu ignores the rest of the tap that left
}

test.beforeEach(async ({ page }) => {
  await skipTrailDemo(page);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/');
  await createAccount(page, uniqueName('trail'));
  await hideFromLeaderboard(page);
  await openTopic(page, 'number-trail');
});

test('without help: 5 (level 1) and 10 (level 3); plays 3-4 of a level give half', async ({
  page,
}) => {
  await play(page, 1);
  await expect(page.locator('.points-added')).toHaveText('+5 points');
  await expect(page.locator('.summary')).not.toContainText('You used Next step');
  await backToLevels(page);
  await play(page, 1);
  await expect(page.locator('.points-added')).toHaveText('+5 points');
  await backToLevels(page);
  await expect(page.locator('.level-1 .next-play')).toHaveText('1/2');
  await play(page, 1);
  await expect(page.locator('.points-added')).toHaveText('Half points: 5 × 1/2 = 3 points');
  await backToLevels(page);
  await play(page, 1);
  await expect(page.locator('.points-added')).toHaveText('Half points: 5 × 1/2 = 3 points');
  await backToLevels(page);
  await expect(page.locator('.level-1 .next-play')).toHaveText('1/4');
  await play(page, 3);
  await expect(page.locator('.points-added')).toHaveText('+10 points');
});

test('with Next step: 3 (level 1) and 5 (level 3), and the summary says why', async ({ page }) => {
  await play(page, 1, true);
  await expect(page.locator('.points-added')).toHaveText('+3 points');
  await expect(page.locator('.summary')).toContainText('You used Next step: fewer points.');
  await backToLevels(page);
  await play(page, 3, true);
  await expect(page.locator('.points-added')).toHaveText('+5 points');
});

test('review M1: leaving in the solved moment keeps the play and its points', async ({ page }) => {
  await page.locator('.level-option.level-2').click();
  await page.locator('.start-button').click();
  await expect(page.locator('.trail-square').first()).toBeVisible();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await mouseDraw(page, await solutionOnScreen(page));
  // The line glows for 1.6 s before the summary: Back now asks nothing and loses nothing.
  await expect(page.locator('.trail-board[data-solved]')).toBeVisible();
  await page.getByRole('button', { name: 'Choose level' }).first().click();
  await expect(page.locator('.level-options')).toBeVisible();
  await expect(page.locator('.leave-dialog')).toHaveCount(0);
  await expect(page.locator('.summary')).toHaveCount(0);
  // It was saved as a play: the next full play is the second (still +5), and then the level
  // shows the 1/2 sign (two saved plays today).
  await play(page, 2);
  await expect(page.locator('.points-added')).toHaveText('+5 points');
  await backToLevels(page);
  await expect(page.locator('.level-2 .next-play')).toHaveText('1/2');
});

test('leaving mid-puzzle saves nothing', async ({ page }) => {
  await page.locator('.level-option.level-2').click();
  await page.locator('.start-button').click();
  await expect(page.locator('.trail-square').first()).toBeVisible();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  const line = await solutionOnScreen(page);
  await mouseDraw(page, line.slice(0, 8));
  expect(await lineSquares(page)).toHaveLength(8);
  await page.getByRole('button', { name: 'Choose level' }).first().click();
  await page.locator('.leave-dialog .secondary').click();
  await expect(page.locator('.level-options')).toBeVisible();
  // The left puzzle was not a play: a full play afterwards gives +5, and after it the level has
  // one saved play only (no 1/2 sign yet; a counted leave would make this the second).
  await play(page, 2);
  await expect(page.locator('.points-added')).toHaveText('+5 points');
  await backToLevels(page);
  await expect(page.locator('.level-2 .next-play')).toHaveCount(0);
  await play(page, 2);
  await expect(page.locator('.points-added')).toHaveText('+5 points');
  await backToLevels(page);
  await expect(page.locator('.level-2 .next-play')).toHaveText('1/2');
});
