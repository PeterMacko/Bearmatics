import { expect, test, type Page } from '@playwright/test';
import { ROOMS_PROTOCOL_VERSION } from '../../shared/roomsProtocol';
import { duoPage, joinGame, openHub, readCode, takenPlaces } from './support/duo';
import { lineSquares } from './support/numberTrail';
import {
  chooseLevel,
  drawByKeys,
  openRaceHub,
  raceGroup,
  racePuzzleData,
  raceRow,
  raceSolution,
  solveRace,
  startRace,
} from './support/race';
import { SETTLE_WAIT_MS } from './support/timing';

// SCRUM-448: Trail race with friends against the REAL local rooms server (protocol v6, limits
// off): the game choice, the race waiting room with the level choice (creator radios, the others
// read-only, the public row with its level), the countdown on every device within 1 s and the
// same puzzle, drawing and the server's check (a wrong full line is refused), the frozen view,
// the others' ✓ + time within 2 s, no help in the race, Start again, Back mid-race and a reload.
// The time limit needs a rooms server with a short limit (E2E_ROOMS_SHORT, helper 1's
// ROOMS_LOCAL_TRAIL_LIMIT_MS switch): skipped without it (unit tests cover the screen).

test.describe.configure({ timeout: 90_000 });

/** Records (in the page) the moment its countdown first shows "Go!". */
const recordGo = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { __goSeen?: number };
    new MutationObserver(() => {
      if (w.__goSeen === undefined && document.querySelector('.race-countdown[data-value="go"]'))
        w.__goSeen = Date.now();
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
const goSeen = (page: Page) =>
  page.evaluate(() => (window as unknown as { __goSeen?: number }).__goSeen ?? null);

test('AC1: the game choice, the race waiting room with the level (creator chooses, others read it), the public row', async ({
  browser,
}) => {
  const a = await duoPage(browser);
  await a.goto(`/?rooms=${encodeURIComponent(process.env.E2E_ROOMS ?? 'ws://127.0.0.1:8790')}`);
  await a.getByRole('button', { name: /^Games with friends/ }).click();
  const list = a.getByRole('list', { name: 'Games with friends' });
  await expect(list.getByRole('button')).toHaveText([/Matching pairs/, /Trail race/]);
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await a.locator('.duo-game-race').click();
  await expect(a.locator('.duo-race-hub h2')).toBeFocused();
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await expect(a).toHaveURL(/\/en\/games-for-two\/trail-race/);
  await expect(a.locator('.duo-sizes, .duo-card-sets')).toHaveCount(0);
  await a.locator('.duo-start-public').click();
  const code = await readCode(a);
  // Creator: four radios, L1 chosen.
  const radios = a.locator('input[name="race-level"]');
  await expect(radios).toHaveCount(4);
  await expect(radios.first()).toBeChecked();
  // A friend sees the race in the public list (its level), joins from it: read-only level.
  const b = await duoPage(browser);
  await openRaceHub(b);
  const row = b.locator(`.duo-public-row[data-code="${code}"]`);
  if (await b.locator('.duo-public-open').count()) await b.locator('.duo-public-open').click();
  await expect(row).toHaveAttribute('aria-label', /Trail race, level 1, 1 of 4 players/);
  await expect(row.locator('.duo-public-size')).toHaveText('L1');
  await b.waitForTimeout(SETTLE_WAIT_MS);
  await row.click();
  await expect(takenPlaces(a)).toHaveCount(2);
  await expect(b.locator('input[name="race-level"]')).toHaveCount(0);
  await expect(b.locator('.race-level-line')).toHaveText('Level 1 · 4×4');
  // The creator chooses L3: the friend sees it (and hears it), a third hub sees L3 in the list.
  await chooseLevel(a, 3);
  await expect(b.locator('.race-level-line')).toHaveText('Level 3 · 6×6');
  await expect(b.locator('.race-level-news')).toHaveText('Level 3 chosen');
  const c = await duoPage(browser);
  await openRaceHub(c);
  if (await c.locator('.duo-public-open').count()) await c.locator('.duo-public-open').click();
  await expect(c.locator(`.duo-public-row[data-code="${code}"] .duo-public-size`)).toHaveText('L3');
  // A Pexeso hub lists the race too (one list, both games).
  const d = await duoPage(browser);
  await openHub(d);
  if (await d.locator('.duo-public-open').count()) await d.locator('.duo-public-open').click();
  await expect(d.locator(`.duo-public-row[data-code="${code}"]`)).toHaveAttribute(
    'data-game',
    'trail',
  );
});

test('AC2-AC5: 3 players: countdown within 1 s, the same puzzle, no help, Start again, a wrong line refused, the solver freezes, the others see ✓ + time within 2 s', async ({
  browser,
}) => {
  const pages = [await duoPage(browser), await duoPage(browser), await duoPage(browser)];
  for (const p of pages) await recordGo(p);
  // B's socket goes through the test (to send a wrong full line as a broken app would).
  let bServer: { send: (m: string) => void } | null = null;
  await pages[1].routeWebSocket(/\/ws\?/, (ws) => {
    bServer = ws.connectToServer();
  });
  const { pages: all } = await raceGroup(browser, 3, { pages });
  const [a, b, c] = all;
  await startRace(a, all);
  // The countdown said "Go!" on every device within 1 s of each other.
  const seen = await Promise.all(all.map(goSeen));
  expect(seen.every((t) => t !== null)).toBe(true);
  const times = seen as number[];
  console.log(
    `SYNC ${test.info().project.name} go spread ${Math.max(...times) - Math.min(...times)} ms`,
  );
  expect(Math.max(...times) - Math.min(...times)).toBeLessThanOrEqual(1000);
  // The identical puzzle everywhere.
  const puzzles = await Promise.all(all.map(racePuzzleData));
  expect(puzzles[1]).toEqual(puzzles[0]);
  expect(puzzles[2]).toEqual(puzzles[0]);
  // No help in the race.
  for (const p of all) {
    await expect(p.locator('.trail-next-step, .trail-show-me')).toHaveCount(0);
    await expect(p.getByRole('button', { name: /next step|show me/i })).toHaveCount(0);
  }
  // Start again works (as one-player).
  const line = await raceSolution(c);
  await drawByKeys(c, line.slice(0, 3));
  await expect.poll(() => lineSquares(c)).toHaveLength(3);
  await c.locator('.trail-start-again').click();
  await expect.poll(() => lineSquares(c)).toHaveLength(1);
  // A wrong full line (every square in reading order) is never accepted.
  const n = Number(puzzles[0].size);
  const wrong = Array.from({ length: n * n }, (_, i) => i);
  bServer!.send(JSON.stringify({ v: ROOMS_PROTOCOL_VERSION, t: 'line', line: wrong }));
  await a.waitForTimeout(1500);
  expect((await raceRow(a)).find(([seat]) => seat === '2')?.[1]).toBe('solving');
  // A solves: frozen with the time and the wait line; B and C see ✓ + time within 2 s.
  await solveRace(a);
  const solvedAt = Date.now();
  await expect(a.locator('.race-my-time-value')).toHaveText(/^\d+:\d\d$/);
  await expect(a.locator('.race-practice')).toContainText('Waiting for the others…');
  await expect(a.locator('.trail-start-again')).toHaveCount(0);
  for (const sq of await a.locator('.trail-square').all())
    await expect(sq).toHaveAttribute('aria-disabled', 'true');
  for (const p of [b, c]) {
    await expect(p.locator('.race-bear[data-seat="1"] .race-bear-state')).toHaveText(
      /^✓ \d+:\d\d$/,
      { timeout: 2000 },
    );
    await expect(p.locator('.race-said')).toContainText('Red player finished:');
  }
  expect(Date.now() - solvedAt).toBeLessThan(4000);
});

test('AC7: Back mid-race shows "left" on the others; a reload comes back with the line and the clock', async ({
  browser,
}) => {
  const { pages } = await raceGroup(browser, 3);
  const [a, b, c] = pages;
  await startRace(a, pages);
  // B draws a few steps, then reloads: same seat, same line, the clock not restarted.
  const line = await raceSolution(b);
  await drawByKeys(b, line.slice(0, 5));
  await expect.poll(() => lineSquares(b)).toHaveLength(5);
  await b.waitForTimeout(2200);
  await b.reload();
  await expect(b.locator('.race-practice[data-phase="playing"] .trail-board')).toBeVisible();
  await expect(b.locator('.seat-place[data-mine]')).toHaveAttribute('data-seat', '2');
  await expect.poll(() => lineSquares(b)).toHaveLength(5);
  const seconds = Number(await b.locator('.race-clock').getAttribute('data-ms'));
  expect(seconds).toBeGreaterThanOrEqual(2);
  // C presses Back mid-race: the leave question, then the others see "left".
  await c.getByRole('button', { name: 'Choose a game' }).first().click();
  const dialog = c.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await c.waitForTimeout(SETTLE_WAIT_MS);
  await dialog.getByRole('button').last().click();
  for (const p of [a, b])
    await expect(p.locator('.race-bear[data-seat="3"]')).toHaveAttribute('data-race', 'left');
  // The round ends as soon as A and B finished (C is not waited for).
  await solveRace(a);
  await drawByKeys(b, line.slice(4));
  await expect(a.locator('.race-end')).toBeVisible({ timeout: 10_000 });
  await expect(b.locator('.race-end')).toBeVisible();
});

test('AC6: the time limit ends the round; who still solves did not finish', async ({ browser }) => {
  const short = process.env.E2E_ROOMS_SHORT;
  test.skip(!short, 'needs a rooms server with a short time limit (E2E_ROOMS_SHORT)');
  const a = await duoPage(browser);
  const b = await duoPage(browser);
  await openRaceHub(a, { rooms: short });
  await a.locator('.duo-start-private').click();
  const code = await readCode(a);
  await openRaceHub(b, { rooms: short });
  await joinGame(b, code);
  await expect(takenPlaces(a)).toHaveCount(2);
  await startRace(a, [a, b]);
  await solveRace(a);
  // B keeps solving until the limit: the round ends for both, B "didn't finish".
  await expect(b.locator('.race-end')).toBeVisible({ timeout: 40_000 });
  await expect(a.locator('.race-end-row[data-seat="2"]')).toHaveAttribute('data-state', 'dnf');
  await expect(b.locator('.race-end-row[data-seat="2"]')).toContainText('didn’t finish');
});
