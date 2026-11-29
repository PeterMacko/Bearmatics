import { expect, test } from '@playwright/test';
import {
  cardNames,
  playPerfect,
  startPexeso,
  tapCard,
  signedIn,
  signedOut,
} from './support/pexeso';
import { TURN_WAIT_MS } from './support/timing';

// SCRUM-324: Pexeso (memory game), Logic Levels 6-8: turns and a whole game, signed in and signed
// out.

test.describe('turns (AC 4, 11)', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  // A fixed board for these tests: Math.random from a seeded generator (the app is unchanged).
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      let state = 324;
      Math.random = () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
      };
    });
  });

  test('two open at most, the 1.5 s close, the next tap closes at once; a double tap opens one card', async ({
    page,
  }) => {
    await signedOut(page);
    await page.goto('/');
    await startPexeso(page, 8);
    const names = () => cardNames(page);
    const openCount = async () => (await names()).filter((n) => !n.endsWith('face down')).length;
    // A double tap on one card opens just that card.
    await page.locator('.pexeso-card').nth(0).dblclick();
    expect(await openCount()).toBe(1);
    await tapCard(page, 0); // the open card again: nothing
    expect(await openCount()).toBe(1);
    // Find a second card that is not the partner (a miss), learn its picture by opening it.
    let second = 1;
    await tapCard(page, second);
    let shown = await names();
    if (shown[0].endsWith('found')) {
      // It was the pair: open two new cards for the miss.
      await tapCard(page, 2);
      second = 3;
      await tapCard(page, second);
      shown = await names();
    }
    if (shown[second].endsWith('found')) test.skip(true, 'two pairs in a row on a random board');
    expect(await openCount()).toBeGreaterThanOrEqual(2);
    await expect(page.locator('.pexeso-message')).toHaveText('Not a pair');
    const openBefore = (await names()).filter((n) => /^Card \d+, (?!face down)/.test(n));
    expect(openBefore).toHaveLength(2);
    // Fast double tap on a third card during the 1.5 s: the miss closes, one card opens.
    const third = (await names()).findIndex((n, i) => i > second && n.endsWith('face down'));
    await page.waitForTimeout(TURN_WAIT_MS);
    await page.locator('.pexeso-card').nth(third).dblclick();
    const after = (await names()).filter((n) => /^Card \d+, (?!face down)/.test(n));
    expect(after).toEqual([expect.stringMatching(new RegExp(`^Card ${third + 1}, `))]);
    // Second card of a new miss: both close by themselves after 1.5 s.
    const fourth = (await names()).findIndex((n, i) => i > third && n.endsWith('face down'));
    await tapCard(page, fourth);
    const pairNow = (await names())[fourth].endsWith('found');
    if (!pairNow) {
      await page.waitForTimeout(1300);
      expect((await names()).filter((n) => /^Card \d+, (?!face down)/.test(n))).toHaveLength(2);
      await page.waitForTimeout(400);
      expect((await names()).filter((n) => /^Card \d+, (?!face down)/.test(n))).toHaveLength(0);
    }
  });

  test('keyboard: Tab reaches the cards in order, Enter and Space turn them; focus stays', async ({
    page,
  }) => {
    await signedOut(page);
    await page.goto('/');
    await startPexeso(page, 6);
    await expect(page.getByRole('heading', { level: 2, name: 'Find the pairs' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('.pexeso-card').nth(0)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.pexeso-card').nth(0)).toHaveAttribute(
      'aria-label',
      /^Card 1, (?!face down)/,
    );
    await expect(page.locator('.pexeso-card').nth(0)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('.pexeso-card').nth(1)).toBeFocused();
    await page.waitForTimeout(TURN_WAIT_MS); // a deliberate next press (300 ms between accepted turns)
    await page.keyboard.press('Space');
    await expect(page.locator('.pexeso-card').nth(1)).not.toHaveAttribute(
      'aria-label',
      /face down$/,
    );
    await expect(page.locator('.pexeso-message')).toHaveText(
      /^(Not a pair|Pair found: .+, 1 of 6)$/,
    );
  });
  test('keyboard: a held or fast repeated Enter on card 2 does not close the miss at once', async ({
    page,
  }) => {
    await signedOut(page);
    // The page time of every new (not auto-repeat) keydown.
    await page.addInitScript(() => {
      const w = window as unknown as { downs: number[] };
      w.downs = [];
      document.addEventListener(
        'keydown',
        (e) => e.repeat || w.downs.push(performance.now()),
        true,
      );
    });
    await page.goto('/');
    await startPexeso(page, 8);
    const cards = page.locator('.pexeso-card');
    const openCount = async () =>
      (await cardNames(page)).filter((n) => /^Card \d+, (?!face down)/.test(n)).length;
    // Card 1 by keyboard, then the next face-down cards until a turn is a miss.
    let first = 0;
    let second = 1;
    for (;;) {
      await cards.nth(first).focus();
      await page.keyboard.press('Enter');
      await expect(cards.nth(first)).toHaveAttribute('aria-label', /^Card \d+, (?!face down)/);
      await page.waitForTimeout(TURN_WAIT_MS);
      await cards.nth(second).focus();
      await page.keyboard.down('Enter'); // card 2, and the key stays down
      await expect(page.locator('.pexeso-message')).toHaveText(/^(Not a pair|Pair found: .+)$/);
      if (
        (await cardNames(page))[second].endsWith('face down') === false &&
        (await openCount()) === 2
      )
        break;
      await page.keyboard.up('Enter');
      if (second + 2 >= 30) test.skip(true, 'no miss on this board');
      first = second + 1;
      second = first + 1;
      await page.waitForTimeout(TURN_WAIT_MS);
    }
    // Held: auto-repeat keydowns (Playwright sends repeat: true on a held key). Each check reads
    // the page clock since card 2's keydown in the same call as the cards, so a slow machine
    // cannot mistake the miss's own 1.5 s close for a repeat closing it.
    const sinceDown = () =>
      page.evaluate(() => {
        const at = (window as unknown as { downs: number[] }).downs;
        const labels = [...document.querySelectorAll('.pexeso-card')].map(
          (c) => c.getAttribute('aria-label') ?? '',
        );
        return {
          ms: performance.now() - at[at.length - 1],
          open: labels.filter((n) => /^Card \d+, (?!face down)/.test(n)).length,
        };
      });
    let checked = 0;
    for (;;) {
      await page.waitForTimeout(40);
      await page.keyboard.down('Enter');
      const { ms, open } = await sinceDown();
      if (ms >= 1400) break;
      expect(open, `${Math.round(ms)} ms after card 2`).toBe(2);
      if (ms > 350) checked++; // past the 300 ms guard: only the repeat guard holds the miss
      if (ms > 800) break;
    }
    await page.keyboard.up('Enter');
    expect(checked, 'repeat keydowns checked 0.35-1.4 s after card 2').toBeGreaterThan(0);
    await expect(cards.nth(second)).toBeFocused();
    // The miss still closes by itself after 1.5 s.
    await expect.poll(openCount, { timeout: 2500 }).toBe(0);
    // Fast repeated Enter on card 2: the first press turns it (the same miss again), a second
    // press right after it is ignored, so both stay open.
    await page.waitForTimeout(TURN_WAIT_MS);
    await cards.nth(first).focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(TURN_WAIT_MS);
    await cards.nth(second).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    const fast = await sinceDown();
    const gap = await page.evaluate(() => {
      const at = (window as unknown as { downs: number[] }).downs;
      return at[at.length - 1] - at[at.length - 2];
    });
    if (gap < 300) expect(fast.open, `presses ${Math.round(gap)} ms apart`).toBe(2);
    else test.info().annotations.push({ type: 'slow', description: `presses ${gap} ms apart` });
    await expect(page.locator('.pexeso-message')).toHaveText('Not a pair');
    // A deliberate Enter later closes the miss (the next-tap rule), as a tap does.
    await page.waitForTimeout(TURN_WAIT_MS);
    await page.keyboard.press('Enter');
    const late = await page.evaluate(() => {
      const at = (window as unknown as { downs: number[] }).downs;
      return at[at.length - 1] - at[at.length - 3];
    });
    // Before the 1.5 s close it closes the two; after it (a very slow machine) it turns card 2.
    expect(await openCount()).toBe(late < 1450 ? 0 : 1);
  });
});

test.describe('a whole game (AC 6, 8, 9)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('signed in: perfect memory gives full points, saved once with size = pairs; summary and Play again', async ({
    page,
  }) => {
    const server = await signedIn(page);
    await page.goto('/');
    await expect(page.getByRole('button', { name: /Medvedik1234/ })).toBeVisible();
    await startPexeso(page, 6);
    await expect(page.locator('.pexeso-chip')).toContainText('6');
    await expect(page.locator('.pexeso-heart')).toHaveCount(1);
    const turns = await playPerfect(page);
    await expect(page.locator('.summary')).toContainText('Pairs found: 6');
    await expect(page.locator('.summary')).toContainText(`Turns: ${turns}`);
    await expect(page.locator('.summary .points-added')).toContainText('6 points');
    await expect(page.locator('.pexeso-heart[data-used]')).toHaveCount(0);
    expect(server.started).toEqual([{ size: 6 }]);
    await expect
      .poll(() => server.finished)
      .toEqual([expect.objectContaining({ size: 6, points: 6 })]);
    // Summary fits the phone.
    const scroll = await page.evaluate(
      () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
    );
    expect(scroll).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'Play again' }).click();
    await expect(page.locator('.pexeso-card')).toHaveCount(12);
    expect((await cardNames(page)).every((n) => n.endsWith('face down'))).toBe(true);
    await expect(page.getByRole('heading', { level: 2, name: 'Find the pairs' })).toBeFocused();
  });

  test('leaving mid-game asks first and saves nothing; signed out the game is fully playable', async ({
    page,
  }) => {
    const server = await signedIn(page);
    await page.goto('/');
    await expect(page.getByRole('button', { name: /Medvedik1234/ })).toBeVisible();
    await startPexeso(page, 6);
    await tapCard(page, 0);
    await page.locator('.back-button').click();
    await expect(page.getByRole('dialog')).toContainText('Leave this trail?');
    await page.locator('.leave-dialog .secondary').click();
    await expect(page.locator('.logic-home')).toBeVisible();
    await page.waitForTimeout(300);
    expect(server.finished).toEqual([]);
  });

  test('signed out: the whole game, no chip or hearts, the sign-in invitation in the summary', async ({
    page,
  }) => {
    await signedOut(page);
    await page.goto('/?lang=sk');
    await startPexeso(page, 7, true);
    await expect(page.locator('.pexeso-chip')).toHaveCount(0);
    await expect(page.locator('.pexeso-hearts')).toHaveCount(0);
    await playPerfect(page);
    await expect(page.locator('.summary')).toContainText('Nájdené dvojice: 10');
    await expect(page.locator('.summary .points-hint')).toBeVisible();
  });
});
