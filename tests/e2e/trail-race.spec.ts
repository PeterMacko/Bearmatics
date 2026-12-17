import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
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
  // B's socket goes through the test (to send a wrong full line as a broken app would; the
  // server's replies are passed on to the page and the test's own pongs are noted).
  let bServer: { send: (m: string) => void } | null = null;
  const bPongs: { c: number; seat2: string }[] = [];
  /** Seat 2's race state in the last snapshot the server sent B (before each pong). */
  let bSeat2 = '';
  await pages[1].routeWebSocket(/\/ws\?/, (ws) => {
    const server = ws.connectToServer();
    bServer = server;
    server.onMessage((m) => {
      ws.send(m);
      try {
        const o = JSON.parse(String(m)) as {
          t?: string;
          c?: number;
          s?: { seats?: { seat: number; race?: { state?: string } | null }[] };
        };
        if (o.t === 'state') bSeat2 = o.s?.seats?.find((v) => v.seat === 2)?.race?.state ?? bSeat2;
        if (o.t === 'pong' && typeof o.c === 'number') bPongs.push({ c: o.c, seat2: bSeat2 });
      } catch {
        // 'hb-ok' and the like
      }
    });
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
  // SCRUM-449 (rv-app #5): a positive round trip on the same socket after it (the server
  // handles a socket's messages in order): its pong proves the line was handled, and the last
  // snapshot B got before that pong still says B is solving.
  bServer!.send(JSON.stringify({ v: ROOMS_PROTOCOL_VERSION, t: 'ping', c: 4449 }));
  await expect.poll(() => bPongs.find((p) => p.c === 4449), { timeout: 5000 }).toBeTruthy();
  expect(bPongs.find((p) => p.c === 4449)?.seat2).toBe('solving');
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

test('SCRUM-449 (rv-app #1): the solved line lost in a drop is sent again after the reconnect: the child still finishes with a time', async ({
  browser,
}) => {
  const a = await duoPage(browser);
  // A's socket goes through the test: the socket `dead` passes nothing either way (half-open:
  // the page still thinks it is connected) until the test closes it (the heartbeat's job).
  let dead: WebSocketRoute | null = null;
  const sockets: WebSocketRoute[] = [];
  const toServer: string[] = [];
  await a.routeWebSocket(/\/ws\?/, (ws) => {
    const server = ws.connectToServer();
    sockets.push(ws);
    ws.onMessage((m) => {
      if (dead === ws) return;
      toServer.push(String(m));
      server.send(m);
    });
    server.onMessage((m) => {
      if (dead !== ws) ws.send(m);
    });
  });
  const b = await duoPage(browser);
  const { pages } = await raceGroup(browser, 2, { pages: [a, b] });
  await startRace(a, pages);
  const line = await raceSolution(a);
  await drawByKeys(a, line.slice(0, -1));
  await expect.poll(() => lineSquares(a)).toHaveLength(line.length - 1);
  // The last step while the socket is silently dead: the line is sent into nothing.
  dead = sockets.at(-1)!;
  await drawByKeys(a, line.slice(-2));
  await expect.poll(() => lineSquares(a)).toHaveLength(line.length);
  expect(toServer.filter((m) => m.includes('"t":"line"'))).toHaveLength(0);
  // The dead socket is closed; the page connects again.
  await dead.close({ code: 3000, reason: 'test drop' });
  // The first snapshot on the new socket says A is still solving: the line goes again.
  await expect(a.locator('.race-practice[data-finished]')).toBeVisible({ timeout: 15_000 });
  expect(sockets.length).toBeGreaterThanOrEqual(2);
  expect(toServer.filter((m) => m.includes('"t":"line"'))).toHaveLength(1);
  await expect(a.locator('.race-my-time-value')).toHaveText(/^\d+:\d\d$/);
  await expect(b.locator('.race-bear[data-seat="1"]')).toHaveAttribute('data-race', 'finished');
  await expect(b.locator('.race-bear[data-seat="1"] .race-bear-state')).toHaveText(/^✓ \d+:\d\d$/);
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
