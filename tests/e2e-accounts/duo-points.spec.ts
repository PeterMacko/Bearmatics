import { expect, test } from '@playwright/test';
import { createAccount, hideFromLeaderboard, uniqueName } from '../e2e/support/account';
import { duoPage, joinGame, openHub, playToEnd, pressStart, startGame } from '../e2e/support/duo';
import { SETTLE_WAIT_MS } from '../e2e/support/timing';

// SCRUM-373: a finished 2-player game saves points for the signed-in device only (real server +
// local database; rooms:dev on :8790): win or draw 2, loss 1, once; it counts for the streak and
// is not a play of Logic 6-8. The signed-out friend saves nothing and sees the sign-in hint.

test.describe.configure({ timeout: 120_000 });

test('signed in: a finished game saves 2 (win/draw) or 1 (loss) once; signed out saves nothing', async ({
  browser,
}) => {
  const a = await duoPage(browser, { mockApi: false });
  await a.goto('/?rooms=ws%3A%2F%2F127.0.0.1%3A8790');
  await createAccount(a, uniqueName('duo'));
  await hideFromLeaderboard(a);
  const badge = a
    .getByRole('navigation', { name: 'Main controls' })
    .getByRole('button', { name: /badge/ });
  await expect(badge).toBeVisible();
  const saves: string[] = [];
  a.on('request', (r) => {
    if (r.url().includes('/api/progress/lessons')) saves.push(`${r.url()} ${r.postData()}`);
  });
  await openHub(a, { goto: false });
  await expect(a.locator('.duo-points-note')).toBeVisible();
  const code = await startGame(a);

  const b = await duoPage(browser, { mockApi: false });
  const bApi: string[] = [];
  b.on('request', (r) => {
    if (r.url().includes('/api/progress')) bApi.push(r.url());
  });
  await openHub(b);
  await expect(b.locator('.duo-points-note')).toHaveCount(0);
  await joinGame(b, code);
  // SCRUM-434: the friend sees the creator's own dressed bear (the app bar's look) in seat 1.
  const look = await a.locator('.account-button .bear-icon').getAttribute('data-look');
  await expect(b.locator('.seat-place[data-seat="1"] .bear-icon')).toHaveAttribute(
    'data-look',
    look!,
  );
  await pressStart(a, 2, [a, b]);
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await playToEnd([a, b], { winner: a });

  const [mine, theirs] = (await a.locator('.duo-end-scores').textContent())!
    .match(/\d+/g)!
    .map(Number);
  const points = mine >= theirs ? 2 : 1;
  await expect(a.locator('.summary .points-added')).toHaveText(
    points === 2 ? '+2 points' : '+1 point',
  );
  // The total (bar, leaderboard) holds the game's points.
  const total = await a.evaluate(async () => (await (await fetch('/api/progress')).json()).points);
  expect(total).toBe(points);
  // The streak counts the game.
  await expect(a.locator('.summary .summary-streak')).toHaveAttribute('aria-label', /1/);
  expect(saves.filter((s) => s.includes('/finish'))).toHaveLength(1);
  expect(saves.find((s) => s.includes('/finish'))).toContain('"kind":"duo"');
  expect(saves.find((s) => !s.includes('/finish'))).toContain('"kind":"duo"');
  // Not a play of Logic 6 (its repeat penalty counts single-player games only).
  expect(await a.evaluate(() => localStorage.getItem('bearmatics-plays'))).toBeNull();
  // The signed-out friend: nothing saved, the usual sign-in invitation.
  await expect(b.locator('.summary .points-hint')).toBeVisible();
  await expect(b.locator('.summary .points-added')).toHaveCount(0);
  expect(bApi).toEqual([]);
});
