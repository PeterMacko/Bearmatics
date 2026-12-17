import { expect, test, type Page } from '@playwright/test';
import { clockText } from '../../src/duo/raceTime';
import { duoPage, joinGame, readCode, takenPlaces } from './support/duo';
import {
  chooseLevel,
  drawByKeys,
  openRaceHub,
  raceGroup,
  racePuzzleData,
  raceSolution,
  solveRace,
  startRace,
} from './support/race';
import { SETTLE_WAIT_MS } from './support/timing';

// SCRUM-449 (AC8, AC9) against the REAL local rooms server (protocol v6, limits off): a full
// round of 3 → the recap ranks by the server's times (whole seconds, read from the recap equal
// the server's), Next game → the waiting room on all 3, a level change and round 2 with another
// puzzle; the creator leaves mid-race → the others' recap says so, no Next game; leaving down to
// 1 player → "Everyone else left"; the frozen board keeps the solved line unbroken (5a); with a
// short time limit (E2E_ROOMS_SHORT) finished, didn't finish and left in that order.

test.describe.configure({ timeout: 120_000 });

type Time = { seat: number; state: string; ms: number | null };

/** Records the `result.times` of every ended snapshot this page receives from the server. */
function serverTimes(page: Page) {
  const seen: Time[][] = [];
  page.on('websocket', (ws) => {
    if (!ws.url().includes('/ws?')) return;
    ws.on('framereceived', ({ payload }) => {
      try {
        const m = JSON.parse(String(payload)) as {
          t?: string;
          s?: { phase?: string; result?: { times?: Time[] } | null };
        };
        if (m.t === 'state' && m.s?.phase === 'ended' && m.s.result?.times)
          seen.push(m.s.result.times);
      } catch {
        // heartbeats
      }
    });
  });
  return seen;
}

/** The recap rows as `[seat, state, place, shown time]`. */
const recapRows = (page: Page) =>
  page
    .locator('.race-end-row')
    .evaluateAll((rows) =>
      rows.map((li) => [
        (li as HTMLElement).dataset.seat,
        (li as HTMLElement).dataset.state,
        (li as HTMLElement).dataset.place ?? null,
        li.querySelector('.race-end-time')?.textContent ?? '',
      ]),
    );

/** The last solver: the round ends at once, so the recap shows (not the frozen board). */
async function solveLast(page: Page) {
  await drawByKeys(page, await raceSolution(page));
  await expect(page.locator('.race-end')).toBeVisible({ timeout: 10_000 });
}

async function leaveRace(page: Page) {
  await page.getByRole('button', { name: 'Choose a game' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await dialog.getByRole('button').last().click();
}

test('AC8: 3 players race to the end: the recap ranks the server times (whole seconds); Next game → waiting room on all 3; level change; round 2 has another puzzle', async ({
  browser,
}) => {
  const pages = [await duoPage(browser), await duoPage(browser), await duoPage(browser)];
  const times = serverTimes(pages[0]);
  const { pages: all } = await raceGroup(browser, 3, { pages });
  const [a, b, c] = all;
  await startRace(a, all);
  const round1 = await racePuzzleData(a);
  // 5a: a key-drawn solve freezes the board with the focus off the squares, and a square
  // focused by keyboard later is not raised over the solved line.
  await solveRace(b);
  await expect(b.locator('.trail-board .trail-square:focus')).toHaveCount(0);
  await b.keyboard.press('Tab');
  await b.locator('.trail-square[tabindex="0"]').focus();
  expect(
    await b
      .locator('.trail-square[tabindex="0"]')
      .evaluate((e) => [e.matches(':focus-visible'), getComputedStyle(e).zIndex]),
  ).toEqual([true, 'auto']);
  await solveRace(a);
  await solveLast(c);
  for (const p of all) await expect(p.locator('.race-end')).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => times.length).toBeGreaterThan(0);
  const server = times.at(-1)!;
  expect(server.map((t) => t.state)).toEqual(['finished', 'finished', 'finished']);
  for (const p of all) {
    const rows = await recapRows(p);
    // The recap's times equal the server's in whole seconds; places follow them (ties shared).
    for (const t of server) {
      const row = rows.find((r) => r[0] === String(t.seat))!;
      expect(row[3]).toBe(clockText(t.ms!));
      const secs = (ms: number) => Math.floor(ms / 1000);
      const place = 1 + server.filter((o) => secs(o.ms!) < secs(t.ms!)).length;
      expect(row[2]).toBe(String(place));
    }
    // Sorted by place.
    const order = rows.map((r) => Number(r[2]));
    expect(order).toEqual([...order].sort((x, y) => x - y));
    await expect(p.locator('.race-ranking')).toHaveAttribute('aria-label', 'Ranking');
  }
  // Next game on all 3 (a joiner first: it waits for the creator) → the waiting room.
  for (const p of [b, a, c]) {
    await p.waitForTimeout(SETTLE_WAIT_MS);
    await p.getByRole('button', { name: 'Next game' }).click();
    await expect(p.locator('.duo-waiting')).toBeVisible();
  }
  await expect(takenPlaces(a)).toHaveCount(3);
  // The creator changes the level (the others see it) and starts round 2.
  await chooseLevel(a, 2);
  for (const p of [b, c]) await expect(p.locator('.race-level-line')).toHaveText(/^Level 2/);
  await startRace(a, all);
  const round2 = await racePuzzleData(a);
  expect(await a.locator('.race-practice').getAttribute('data-level')).toBe('10');
  expect(round2).not.toEqual(round1);
  expect(await racePuzzleData(b)).toEqual(round2);
  expect(await racePuzzleData(c)).toEqual(round2);
});

test('AC9: the creator leaves mid-race: the others finish, their recap says the creator left, no Next game, Back to menu', async ({
  browser,
}) => {
  const { pages } = await raceGroup(browser, 3);
  const [a, b, c] = pages;
  await startRace(a, pages);
  await leaveRace(a);
  for (const p of [b, c])
    await expect(p.locator('.race-bear[data-seat="1"]')).toHaveAttribute('data-race', 'left');
  await solveRace(b);
  await solveLast(c);
  for (const p of [b, c]) {
    await expect(p.locator('.race-end')).toBeVisible({ timeout: 10_000 });
    await expect(p.locator('.duo-again-wait')).toHaveText(
      'The creator left. A new game is not possible here.',
    );
    await expect(p.getByRole('button', { name: 'Next game' })).toHaveCount(0);
    await expect(p.locator('.summary').getByRole('button', { name: 'Back to menu' })).toHaveClass(
      /primary/,
    );
    const rows = await recapRows(p);
    expect(rows.map((r) => r[1])).toEqual(['finished', 'finished', 'left']);
    expect(rows[2][0]).toBe('1');
  }
});

test('AC9: leaving down to 1 player mid-race: the last one sees "Everyone else left"', async ({
  browser,
}) => {
  const { pages } = await raceGroup(browser, 3);
  const [a, b, c] = pages;
  await startRace(a, pages);
  await leaveRace(b);
  await expect(a.locator('.race-bear[data-seat="2"]')).toHaveAttribute('data-race', 'left');
  await leaveRace(c);
  await expect(a.getByRole('heading', { level: 2 })).toHaveText('Everyone else left');
});

test('SCRUM-449 QA F2: both finish, the friend leaves the recap: the creator sees "Everyone else left" and Next game unavailable', async ({
  browser,
}) => {
  const { pages } = await raceGroup(browser, 2);
  const [a, b] = pages;
  await startRace(a, pages);
  await solveRace(a);
  await solveLast(b);
  await expect(a.locator('.race-end')).toBeVisible({ timeout: 10_000 });
  const next = a.locator('.summary').getByRole('button', { name: 'Next game' });
  await expect(next).not.toHaveAttribute('aria-disabled', 'true');
  // The friend goes Back from the recap (no question: the round is over).
  await b.waitForTimeout(SETTLE_WAIT_MS);
  await b.locator('.summary').getByRole('button', { name: 'Choose a game' }).click();
  await expect(b.locator('.race-end')).toHaveCount(0);
  await expect(a.locator('.duo-again-wait')).toHaveText('Everyone else left');
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  await expect(next).toHaveAccessibleDescription('Everyone else left');
  // A tap does nothing (forced: Playwright waits for aria-disabled buttons): the recap stays.
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await next.click({ force: true });
  await a.waitForTimeout(1_000);
  await expect(a.locator('.race-end')).toBeVisible();
  await expect(a.locator('.duo-waiting')).toHaveCount(0);
  await expect(a.locator('.summary').getByRole('button', { name: 'Choose a game' })).toBeVisible();
});

test('AC6/AC8: time limit: finished, then didn’t finish, then left (no place, no time)', async ({
  browser,
}) => {
  const short = process.env.E2E_ROOMS_SHORT;
  test.skip(!short, 'needs a rooms server with a short time limit (E2E_ROOMS_SHORT)');
  const a = await duoPage(browser);
  const b = await duoPage(browser);
  const c = await duoPage(browser);
  await openRaceHub(a, { rooms: short });
  await a.locator('.duo-start-private').click();
  const code = await readCode(a);
  for (const [p, n] of [
    [b, 2],
    [c, 3],
  ] as const) {
    await openRaceHub(p, { rooms: short });
    await joinGame(p, code);
    await expect(takenPlaces(a)).toHaveCount(n);
  }
  await startRace(a, [a, b, c]);
  await leaveRace(c);
  await solveRace(a);
  await expect(b.locator('.race-end')).toBeVisible({ timeout: 40_000 });
  for (const p of [a, b]) {
    const rows = await recapRows(p);
    expect(rows.map((r) => [r[0], r[1], r[2]])).toEqual([
      ['1', 'finished', '1'],
      ['2', 'dnf', null],
      ['3', 'left', null],
    ]);
    expect(rows[1][3]).toBe('didn’t finish');
    expect(rows[2][3]).toBe('');
  }
  await expect(b.locator('.race-place-said')).toHaveText('You didn’t finish this time');
});
