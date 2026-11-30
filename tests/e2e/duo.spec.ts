import { expect, test } from '@playwright/test';
import { startPexeso } from './support/pexeso';
import { mockSignedOut } from './support/mockApi';
import {
  DEAD_ROOMS,
  duoPage,
  joinGame,
  names,
  openHub,
  pairUp,
  playToEnd,
  startGame,
  states,
  tap,
} from './support/duo';
import { SETTLE_WAIT_MS, TURN_WAIT_MS } from './support/timing';

// SCRUM-372/373: Pexeso with a friend, two browser contexts against the local rooms server
// (rooms:dev on :8790, started by the developer config). Device sweeps and the preview latency
// probe are the proof helper's.

test.describe.configure({ timeout: 90_000 });

test('Alone keeps today’s game: the Pexeso board starts as before, no rooms connection', async ({
  page,
}) => {
  await mockSignedOut(page, '401');
  await page.addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
  const sockets: string[] = [];
  page.on('websocket', (ws) => sockets.push(ws.url()));
  await page.goto('/');
  await startPexeso(page, 6);
  await expect(page.locator('.pexeso-card')).toHaveCount(12);
  await expect(page.locator('.duo-practice')).toHaveCount(0);
  expect(sockets).toEqual([]);
});

test('Start shows 4 code tiles; Join by pictures and by number: the same board on both', async ({
  browser,
}) => {
  const a = await duoPage(browser);
  const b = await duoPage(browser);
  await openHub(a, { level: 7 });
  // The starter picks the picture count (the level's is preselected).
  await expect(a.getByRole('radio', { name: /^10 pictures/ })).toBeChecked();
  await a.locator('.duo-sizes label').first().click();
  const code = await startGame(a);
  expect(code).toMatch(/^\d{4}$/);
  await expect(a.locator('.duo-tile')).toHaveCount(4);
  await expect(a.getByRole('status')).toHaveText('Waiting for your friend to join…');
  await openHub(b);
  await b.locator('.duo-join').click();
  await b.waitForTimeout(SETTLE_WAIT_MS);
  // Two digits by picture, two on the keyboard.
  await b.locator(`.duo-key-${code[0]}`).click();
  await b.locator(`.duo-key-${code[1]}`).click();
  await expect(b.locator('.duo-tiles')).toHaveAttribute(
    'aria-label',
    new RegExp(`${code[0]}, .*; ${code[1]}, `),
  );
  await b.keyboard.press(code[2]);
  await b.keyboard.press(code[3]);
  await expect(a.locator('.pexeso-card')).toHaveCount(12);
  await expect(b.locator('.pexeso-card')).toHaveCount(12);
  await expect(a.locator('.duo-turn')).toHaveText('Your turn');
  await expect(b.locator('.duo-turn')).toHaveText('Friend’s turn');
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await tap(a, 0);
  await expect.poll(() => names(b).then((n) => n[0])).toBe((await names(a))[0]);
});

test('turn lock: taps on the other device change nothing; a miss passes the turn after 1.5 s', async ({
  browser,
}) => {
  const { a, b } = await pairUp(browser);
  await b.waitForTimeout(SETTLE_WAIT_MS);
  await expect(b.locator('.pexeso-card').first()).toHaveAttribute('aria-disabled', 'true');
  // aria-disabled (not disabled): a real tap still reaches the button and must change nothing.
  await b.locator('.pexeso-card').nth(3).click({ force: true });
  await b.waitForTimeout(500);
  expect(await states(a)).toEqual(Array(12).fill('down'));
  expect(await states(b)).toEqual(Array(12).fill('down'));
  // A finds a miss (or a pair; then plays again until a miss).
  for (let i = 0; i < 6; i++) {
    const free = (await states(a)).map((s, k) => (s === 'down' ? k : -1)).filter((k) => k >= 0);
    await tap(a, free[0]);
    await a.waitForTimeout(TURN_WAIT_MS);
    await a
      .locator('.pexeso-card')
      .nth(free[free.length - 1])
      .click();
    await a.waitForTimeout(200);
    if ((await states(a)).filter((s) => s === 'open').length === 2) break;
  }
  await expect(b.locator('.duo-turn')).toHaveText('Friend’s turn');
  await expect(b.locator('.duo-turn')).toHaveText('Your turn', { timeout: 2500 });
  await expect(a.locator('.duo-turn')).toHaveText('Friend’s turn');
  expect((await states(b)).filter((s) => s === 'open')).toHaveLength(0);
});

test('a reload keeps the seat and the state; a 3rd device gets "already full"', async ({
  browser,
}) => {
  const { a, b, code } = await pairUp(browser);
  await tap(a, 0);
  const before = await names(b);
  await a.reload();
  await expect(a.locator('.pexeso-card')).toHaveCount(12);
  await expect.poll(() => names(a)).toEqual(before);
  await expect(a.locator('.duo-turn')).toHaveText('Your turn');
  await expect(b.locator('.duo-turn')).toHaveText('Friend’s turn');
  const c = await duoPage(browser);
  await openHub(c);
  await joinGame(c, code);
  await expect(c.getByRole('heading', { level: 2 })).toHaveText('This game is already full');
});

test('a wrong code: "No game with this code"; type again', async ({ browser }) => {
  const page = await duoPage(browser);
  await openHub(page, { sk: true });
  await page.locator('.duo-join').click();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  // 4 random digits are very unlikely to be a waiting room on the local server.
  for (const d of '9876') await page.keyboard.press(d);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('Hra s týmto kódom neexistuje');
  await expect(page.getByRole('heading', { level: 2 })).toBeFocused();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await page.getByRole('button', { name: 'Napísať kód znova' }).click();
  await expect(page.locator('.duo-keypad')).toBeVisible();
});

test('cannot connect (rooms server down): the message, then Play alone starts a board', async ({
  browser,
}) => {
  const page = await duoPage(browser);
  await openHub(page, { rooms: DEAD_ROOMS, level: 8 });
  await page.locator('.duo-start').click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(
    'Playing with a friend doesn’t work right now',
    { timeout: 15_000 },
  );
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await page.getByRole('button', { name: 'Play alone' }).click();
  await expect(page.locator('.pexeso-card')).toHaveCount(30);
  await expect(page.locator('.duo-practice')).toHaveCount(0);
});

test('end: both counts; Play again needs both and gives a new board; leaving tells the friend', async ({
  browser,
}) => {
  const { a, b } = await pairUp(browser);
  await playToEnd([a, b], { winner: a });
  for (const p of [a, b]) {
    await expect(p.locator('.summary')).toBeVisible();
    await expect(p.locator('.duo-end-scores')).toHaveText(/^You found \d+, Friend found \d+$/);
  }
  const mine = (await a.locator('.duo-end-scores').textContent())!.match(/\d+/g)!.map(Number);
  expect(mine[0] + mine[1]).toBe(6);
  const theirs = (await b.locator('.duo-end-scores').textContent())!.match(/\d+/g)!.map(Number);
  expect(theirs).toEqual([mine[1], mine[0]]);
  await expect(a.locator('.duo-end-praise')).toHaveText(
    mine[0] === mine[1] ? 'Same number, you both win!' : 'Well played, both of you!',
  );
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await a.getByRole('button', { name: 'Play again' }).click();
  await expect(a.locator('.duo-again-wait')).toHaveText(
    'Waiting for your friend to press Play again',
  );
  await expect(a.getByRole('button', { name: 'Play again' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await b.getByRole('button', { name: 'Play again' }).click();
  for (const p of [a, b]) {
    await expect(p.locator('.pexeso-card')).toHaveCount(12);
    expect(await states(p)).toEqual(Array(12).fill('down'));
  }
  // The loser starts (a draw: the joiner).
  await expect(b.locator('.duo-turn')).toHaveText(
    mine[0] >= mine[1] ? 'Your turn' : 'Friend’s turn',
  );
  // Leaving uses the leave question; the friend sees "Your friend left" with Play alone.
  await a
    .getByRole('navigation')
    .getByRole('button', { name: /Choose level/ })
    .click();
  await a.getByRole('dialog').getByRole('button', { name: 'Choose a new trail' }).click();
  await expect(b.getByRole('heading', { level: 2 })).toHaveText('Your friend left');
  await expect(b.getByRole('button', { name: 'Play alone' })).toBeVisible();
});
