import { expect, test, type Browser, type Page } from '@playwright/test';
import { createAccount, hideFromLeaderboard, uniqueName } from '../e2e/support/account';
import { duoPage, joinGame, openHub, playToEnd, pressStart, startGame } from '../e2e/support/duo';
import { SETTLE_WAIT_MS } from '../e2e/support/timing';

// SCRUM-373/439: a finished game with friends saves points for the signed-in devices only (real
// server + local database; rooms:dev on :8790): the most pairs (a shared top too) 2, everyone
// else 1, once per game; a second game after Play again saves again. It counts for the streak
// and is not a play of Logic 6-8. The signed-out player saves nothing and sees the sign-in hint.

test.describe.configure({ timeout: 240_000 });

const ROOMS = '/?rooms=ws%3A%2F%2F127.0.0.1%3A8790';

/** A signed-in page with a new account (hidden from the leaderboard); records its saves. */
async function account(browser: Browser, name: string) {
  const page = await duoPage(browser, { mockApi: false });
  await page.goto(ROOMS);
  await createAccount(page, uniqueName(name));
  await hideFromLeaderboard(page);
  await expect(
    page.getByRole('navigation', { name: 'Main controls' }).getByRole('button', { name: /badge/ }),
  ).toBeVisible();
  const saves: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/progress/lessons')) saves.push(`${r.url()} ${r.postData()}`);
  });
  return { page, saves };
}

/** This device's place on the end screen (1 = the top, shared or not). */
const myPlace = async (p: Page) =>
  Number(await p.locator('.duo-rank[data-mine]').getAttribute('data-place'));

const total = (p: Page) =>
  p.evaluate(async () => (await (await fetch('/api/progress')).json()).points as number);

test('signed in, 3 players: the top (ties too) saves 2, the others 1, once per game; a second game saves again; signed out saves nothing', async ({
  browser,
}) => {
  const A = await account(browser, 'duoa');
  const B = await account(browser, 'duob');
  const a = A.page;
  const b = B.page;
  await openHub(a, { goto: false });
  await expect(a.locator('.duo-points-note')).toBeVisible();
  const code = await startGame(a);
  await openHub(b, { goto: false });
  await joinGame(b, code);
  await expect(a.locator('.seat-places .seat-place:not([data-empty])')).toHaveCount(2);
  const c = await duoPage(browser, { mockApi: false });
  const cApi: string[] = [];
  c.on('request', (r) => {
    if (r.url().includes('/api/progress')) cApi.push(r.url());
  });
  await openHub(c);
  await expect(c.locator('.duo-points-note')).toHaveCount(0);
  await joinGame(c, code);
  // SCRUM-434: the others see the creator's own dressed bear (the app bar's look) in seat 1.
  const look = await a.locator('.account-button .bear-icon').getAttribute('data-look');
  for (const p of [b, c])
    await expect(p.locator('.seat-place[data-seat="1"] .bear-icon')).toHaveAttribute(
      'data-look',
      look!,
    );
  const pages = [a, b, c];
  const expected = { a: 0, b: 0 };
  for (const round of [1, 2]) {
    await pressStart(a, 3, pages);
    await a.waitForTimeout(SETTLE_WAIT_MS);
    await playToEnd(pages, { winner: round === 1 ? a : b });
    for (const p of pages) await expect(p.locator('.summary')).toBeVisible();
    for (const [key, p, saves] of [
      ['a', a, A.saves],
      ['b', b, B.saves],
    ] as const) {
      const points = (await myPlace(p)) === 1 ? 2 : 1;
      expected[key] += points;
      await expect(p.locator('.summary .points-added')).toHaveText(
        points === 2 ? '+2 points' : '+1 point',
      );
      await expect.poll(() => saves.filter((s) => s.includes('/finish')).length).toBe(round);
      expect(saves.filter((s) => s.includes('/finish')).at(-1)).toContain(`"points":${points}`);
      // The total (bar, leaderboard) holds every game's points.
      expect(await total(p)).toBe(expected[key]);
    }
    if (round === 1) {
      // The streak counts the game; not a play of Logic 6 (single-player games only).
      await expect(a.locator('.summary .summary-streak')).toHaveAttribute('aria-label', /1/);
      expect(await a.evaluate(() => localStorage.getItem('bearmatics-plays'))).toBeNull();
      // Play again: everyone back in the waiting room (the others first, then the creator).
      for (const p of [b, c, a]) {
        await p.waitForTimeout(SETTLE_WAIT_MS);
        await p.getByRole('button', { name: 'Play again' }).click();
      }
    }
  }
  // Once per game: one start and one finish per game and device, both of kind duo.
  for (const saves of [A.saves, B.saves]) {
    expect(saves.filter((s) => s.includes('/finish'))).toHaveLength(2);
    expect(saves.filter((s) => !s.includes('/finish'))).toHaveLength(2);
    for (const s of saves) expect(s).toContain('"kind":"duo"');
  }
  // The signed-out player: nothing saved, the usual sign-in invitation.
  await expect(c.locator('.summary .points-hint')).toBeVisible();
  await expect(c.locator('.summary .points-added')).toHaveCount(0);
  expect(cApi).toEqual([]);
});
