import { expect, test, type Browser, type Page } from '@playwright/test';
import { createAccount, hideFromLeaderboard, uniqueName } from '../e2e/support/account';
import { duoPage, joinGame, readCode, takenPlaces } from '../e2e/support/duo';
import { drawByKeys, openRaceHub, raceSolution, solveRace, startRace } from '../e2e/support/race';
import { SETTLE_WAIT_MS } from '../e2e/support/timing';

// SCRUM-449 (AC10): Trail race points for signed-in players on the real server + local database
// and the real local rooms server: the fastest (whole seconds) 2, the other finisher 1, a player
// who didn't finish (short-limit rooms server, E2E_ROOMS_SHORT) 1; each total changes once per
// round (the recap and Next game save nothing more).

test.describe.configure({ timeout: 240_000 });

const ROOMS = process.env.E2E_ROOMS ?? 'ws://127.0.0.1:8790';

/** A signed-in page with a new account (hidden from the leaderboard) on rooms server `rooms`. */
async function account(browser: Browser, name: string, rooms: string) {
  const page = await duoPage(browser, { mockApi: false });
  await page.goto(`/?rooms=${encodeURIComponent(rooms)}`);
  await createAccount(page, uniqueName(name));
  await hideFromLeaderboard(page);
  await expect(
    page.getByRole('navigation', { name: 'Main controls' }).getByRole('button', { name: /badge/ }),
  ).toBeVisible();
  const finishes: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/progress/lessons/finish')) finishes.push(r.postData() ?? '');
  });
  return { page, finishes };
}

const total = (p: Page) =>
  p.evaluate(async () => (await (await fetch('/api/progress')).json()).points as number);

/** Two signed-in players in one race (A created it), started. */
async function race(browser: Browser, rooms: string) {
  const A = await account(browser, 'racea', rooms);
  const B = await account(browser, 'raceb', rooms);
  await openRaceHub(A.page, { goto: false });
  await A.page.locator('.duo-start-private').click();
  const code = await readCode(A.page);
  await openRaceHub(B.page, { goto: false });
  await joinGame(B.page, code);
  await expect(takenPlaces(A.page)).toHaveCount(2);
  const before = { a: await total(A.page), b: await total(B.page) };
  await startRace(A.page, [A.page, B.page]);
  return { A, B, before };
}

async function expectSaved(
  p: Page,
  finishes: string[],
  points: 1 | 2,
  before: number,
): Promise<void> {
  await expect(p.locator('.summary .points-added')).toHaveText(
    points === 2 ? '+2 points' : '+1 point',
    { timeout: 15_000 },
  );
  expect(finishes).toHaveLength(1);
  expect(JSON.parse(finishes[0])).toMatchObject({ kind: 'duo', size: 6, points });
  expect(await total(p)).toBe(before + points);
}

test('2 signed-in players: the fastest gets 2, the other 1; each total changes once (Next game saves nothing more)', async ({
  browser,
}) => {
  const { A, B, before } = await race(browser, ROOMS);
  const a = A.page;
  const b = B.page;
  const lineB = await raceSolution(b);
  await drawByKeys(b, lineB.slice(0, -1));
  await solveRace(a);
  // B finishes more than a whole second after A: different whole seconds.
  await b.waitForTimeout(1_200);
  await drawByKeys(b, lineB.slice(-2));
  for (const p of [a, b]) await expect(p.locator('.race-end')).toBeVisible({ timeout: 10_000 });
  await expectSaved(a, A.finishes, 2, before.a);
  await expectSaved(b, B.finishes, 1, before.b);
  // Next game on both: back in the waiting room; nothing more saved.
  for (const p of [b, a]) {
    await p.waitForTimeout(SETTLE_WAIT_MS);
    await p.getByRole('button', { name: 'Next game' }).click();
    await expect(p.locator('.duo-waiting')).toBeVisible();
  }
  await a.waitForTimeout(1_000);
  expect(A.finishes).toHaveLength(1);
  expect(B.finishes).toHaveLength(1);
  expect(await total(a)).toBe(before.a + 2);
  expect(await total(b)).toBe(before.b + 1);
});

test('time limit: the finisher gets 2, the player who didn’t finish 1', async ({ browser }) => {
  const short = process.env.E2E_ROOMS_SHORT;
  test.skip(!short, 'needs a rooms server with a short time limit (E2E_ROOMS_SHORT)');
  const { A, B, before } = await race(browser, short!);
  await solveRace(A.page);
  await expect(B.page.locator('.race-end')).toBeVisible({ timeout: 40_000 });
  await expect(B.page.locator('.race-end-row[data-seat="2"]')).toHaveAttribute('data-state', 'dnf');
  await expectSaved(A.page, A.finishes, 2, before.a);
  await expectSaved(B.page, B.finishes, 1, before.b);
});
