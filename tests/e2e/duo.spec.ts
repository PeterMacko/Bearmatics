import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { startPexeso } from './support/pexeso';
import { mockSignedOut } from './support/mockApi';
import { signedIn } from './support/pexeso';
import {
  DEAD_ROOMS,
  MOCK_ROOMS,
  mockBoard,
  mockRooms,
  mockSnap,
  duoPage,
  joinGame,
  names,
  openGames,
  openHub,
  pairUp,
  playToEnd,
  pressStart,
  startGame,
  v5,
  states,
  tap,
  turnedUp,
} from './support/duo';
import { SETTLE_WAIT_MS, TURN_WAIT_MS } from './support/timing';
import { ROOMS_PROTOCOL_VERSION } from '../../shared/roomsProtocol';

// SCRUM-372/373: Pexeso with a friend, two browser contexts against the local rooms server
// (rooms:dev on :8790, started by the developer config). Device sweeps and the preview latency
// probe are the proof helper's.

test.describe.configure({ timeout: 90_000 });

test('Logic Pexeso is single-player as on main: the board starts as before, no rooms connection', async ({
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
  // SCRUM-457: no picture count on the hub; a new room starts with 6 on a fresh device.
  await openHub(a);
  const code = await startGame(a);
  expect(code).toMatch(/^\d{4}$/);
  await expect(a.locator('.duo-tile')).toHaveCount(4);
  // SCRUM-434: the waiting room: Start waits for a friend.
  await expect(a.locator('.duo-room-start')).toHaveAttribute('aria-disabled', 'true');
  await expect(a.locator('.duo-start-hint')).toHaveText('Wait for at least one friend');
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
  // SCRUM-434: the joiner waits in the waiting room until the creator presses Start.
  await expect(b.locator('.duo-wait-line')).toHaveText('Waiting for the creator to start…');
  await pressStart(a, 2, [a, b]);
  await expect(a.locator('.pexeso-card')).toHaveCount(12);
  await expect(b.locator('.pexeso-card')).toHaveCount(12);
  await expect(a.locator('.duo-turn')).toHaveText('Your turn');
  await expect(b.locator('.duo-turn')).toHaveText('Red player is playing');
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
  await expect(b.locator('.duo-turn')).toHaveText('Red player is playing');
  await expect(b.locator('.duo-turn')).toHaveText('Your turn', { timeout: 2500 });
  await expect(a.locator('.duo-turn')).toHaveText('Blue player is playing');
  expect((await states(b)).filter((s) => s === 'open')).toHaveLength(0);
});

test('a reload keeps the seat and the state; a 3rd device gets "already full"', async ({
  browser,
}) => {
  const { a, b, code } = await pairUp(browser);
  await tap(a, 0);
  const before = await names(b);
  expect(before[0]).not.toMatch(/face down/);
  await a.reload();
  await expect(a.locator('.pexeso-card')).toHaveCount(12);
  // SCRUM-434 (rooms v5): the player on turn going away (here: the reload) passes the turn at
  // once and his open card closes; back in his seat he sees the same board as the friend.
  await expect(b.locator('.duo-turn')).toHaveText('Your turn');
  await expect(a.locator('.duo-turn')).toHaveText('Blue player is playing');
  await expect
    .poll(async () => JSON.stringify(await names(a)))
    .toBe(JSON.stringify(await names(b)));
  expect((await names(a))[0]).toBe('Card 1, face down');
  const c = await duoPage(browser);
  await openHub(c);
  await joinGame(c, code);
  await expect(c.getByRole('heading', { level: 2 })).toHaveText('This game is already full');
});

test('SCRUM-490: a new board is drawn once: at Start on both devices and after a reload', async ({
  browser,
}) => {
  const a = await duoPage(browser);
  const b = await duoPage(browser);
  for (const p of [a, b])
    await p.addInitScript(() => {
      const w = window as unknown as { boards: Element[] };
      w.boards = [];
      new MutationObserver(() => {
        const board = document.querySelector('.duo-practice');
        if (board && !w.boards.includes(board)) w.boards.push(board);
      }).observe(document, { childList: true, subtree: true });
    });
  const boards = (p: Page) =>
    p.evaluate(() => (window as unknown as { boards: Element[] }).boards.length);
  await openHub(a);
  const code = await startGame(a);
  await openHub(b);
  await joinGame(b, code);
  await pressStart(a, 2, [a, b]);
  await a.waitForTimeout(SETTLE_WAIT_MS);
  for (const p of [a, b]) {
    expect(await boards(p)).toBe(1);
    await expect(p.locator('.pexeso-title')).toBeFocused();
  }
  await a.locator('.pexeso-card').first().click();
  await expect(a.locator('.pexeso-card').first()).not.toHaveAttribute('data-state', 'down');
  await b.reload();
  await expect(b.locator('.pexeso-card')).toHaveCount(12);
  await b.waitForTimeout(SETTLE_WAIT_MS);
  expect(await boards(b)).toBe(1);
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
  await openHub(page, { rooms: DEAD_ROOMS, size: 15 });
  await page.locator('.duo-start').click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(
    'Playing with friends doesn’t work right now',
    { timeout: 15_000 },
  );
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await page.getByRole('button', { name: 'Play alone' }).click();
  await expect(page.locator('.pexeso-card')).toHaveCount(30);
  await expect(page.locator('.duo-practice')).toHaveCount(0);
});

test('end: both counts; Play again goes back to the waiting room, the creator starts a new board; leaving tells the friend', async ({
  browser,
}) => {
  const { a, b } = await pairUp(browser);
  await playToEnd([a, b], { winner: a });
  // SCRUM-439: the ranking (seat, shared place, pairs) instead of the counts line.
  const rank = (p: Page) =>
    p.locator('.duo-rank').evaluateAll((els) =>
      els.map((e) => ({
        seat: Number(e.getAttribute('data-seat')),
        place: Number(e.getAttribute('data-place')),
        pairs: Number(/(\d+) pairs?$/.exec(e.querySelector('.sr-only')?.textContent ?? '')?.[1]),
      })),
    );
  for (const p of [a, b]) await expect(p.locator('.summary')).toBeVisible();
  const ra = await rank(a);
  expect(ra).toHaveLength(2);
  expect(ra[0].pairs + ra[1].pairs).toBe(6);
  expect(await rank(b)).toEqual(ra);
  const tie = ra[0].pairs === ra[1].pairs;
  const aTop = ra.find((r) => r.seat === 1)!.place === 1;
  await expect(a.locator('.duo-end-head')).toHaveText(
    tie
      ? 'Same number at the top: you win together!'
      : aTop
        ? 'You found the most pairs!'
        : 'Well played, everyone!',
  );
  // SCRUM-434: the creator's Play again: his waiting room, the friend not back yet, Start waits.
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await a.getByRole('button', { name: 'Play again' }).click();
  await expect(a.locator('.duo-waiting')).toBeVisible();
  await expect(a.getByRole('img', { name: 'Blue player, not back yet' })).toBeVisible();
  await expect(a.locator('.duo-room-start')).toHaveAttribute('aria-disabled', 'true');
  // The friend still sees the end screen until he presses.
  await expect(b.locator('.summary')).toBeVisible();
  await b.getByRole('button', { name: 'Play again' }).click();
  await expect(b.locator('.duo-wait-line')).toHaveText('Waiting for the creator to start…');
  await pressStart(a, 2, [a, b]);
  for (const p of [a, b]) {
    await expect(p.locator('.pexeso-card')).toHaveCount(12);
    expect(await states(p)).toEqual(Array(12).fill('down'));
  }
  // Seat 1 (the creator) starts every game.
  await expect(a.locator('.duo-turn')).toHaveText('Your turn');
  await expect(b.locator('.duo-turn')).toHaveText('Red player is playing');
  // Leaving uses the leave question; the friend sees "Your friend left" with Play alone.
  await a.getByRole('navigation').getByRole('button', { name: 'Choose a game' }).click();
  await a.getByRole('dialog').getByRole('button', { name: 'Choose a new trail' }).click();
  await expect(b.getByRole('heading', { level: 2 })).toHaveText('Everyone else left');
  await expect(b.getByRole('button', { name: 'Play alone' })).toBeVisible();
});

test('code review: the creator leaving the END screen (cancelled) keeps the friend’s result; no level pill on the board', async ({
  browser,
}) => {
  const { a, b } = await pairUp(browser);
  // A3: the 2-player board shows no "Level N" pill (it is not a Logic level).
  for (const p of [a, b]) await expect(p.locator('.level-pill')).toHaveCount(0);
  await playToEnd([a, b], { winner: a });
  const scores = await b.locator('.duo-ranking').textContent();
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await a.locator('.summary').getByRole('button', { name: 'Choose a game' }).click();
  await expect(a.getByRole('heading', { level: 2 })).toHaveText('Choose a game');
  // A2: B keeps its ranking; a polite line says why there is no Play again (SCRUM-434: the
  // creator's leave cancels the room for everyone; SCRUM-439: the creator-left note, Play again
  // hidden, Back to menu is the primary button).
  await expect(b.locator('.duo-again-wait')).toHaveText(
    'The creator left. A new game is not possible here.',
  );
  await expect(b.locator('.duo-ranking')).toHaveText(scores!);
  await expect(b.getByRole('button', { name: 'Play again' })).toHaveCount(0);
  const menu = b.locator('.summary').getByRole('button', { name: 'Back to menu' });
  await expect(menu).toHaveClass(/primary/);
  await expect(menu).toHaveAccessibleDescription(
    'The creator left. A new game is not possible here.',
  );
  await b.waitForTimeout(SETTLE_WAIT_MS);
  await menu.click();
  await expect(b.getByRole('heading', { level: 2 })).toHaveText('Choose a game');
});

// SCRUM-368 proof: connecting again, sounds and Mute, reduced motion, keyboard only, screen-reader
// names and the polite turn messages.

test('connecting again: a calm note over the inert board, the status keeps one row; gone after the reconnect', async ({
  browser,
}) => {
  const page = await duoPage(browser);
  // A mocked rooms server: the friend is here, then the connection drops and comes back.
  const board = Array.from({ length: 12 }, () => null);
  const snap = {
    code: '3061',
    size: 6,
    set: 'classic',
    phase: 'playing',
    you: 1,
    board,
    open: [],
    closing: false,
  };
  const playing = { ...snap, turn: 1, scores: [0, 0], again: [false, false], result: null };
  let down = false;
  let sockets = 0;
  let current: WebSocketRoute | null = null;
  const send = (ws: WebSocketRoute, s: Record<string, unknown>) =>
    ws.send(JSON.stringify({ v: ROOMS_PROTOCOL_VERSION, t: 'state', s: v5(s), now: 0 }));
  await page.routeWebSocket(/\/ws\?/, (ws) => {
    if (down) return void ws.close({ code: 1011, reason: 'down' });
    sockets++;
    current = ws;
    ws.onMessage((m) => {
      if (m === 'hb') ws.send('hb-ok');
    });
    if (new URL(ws.url()).searchParams.get('op') === 'create') {
      send(ws, { ...playing, phase: 'waiting', board: [], friend: 'none' });
      setTimeout(() => send(ws, { ...playing, friend: 'here' }), 300);
    } else send(ws, { ...playing, friend: 'here' });
  });
  await openHub(page, { rooms: 'ws://127.0.0.1:8799' });
  await page.locator('.duo-start').click();
  await expect(page.locator('.duo-practice[data-my-turn]')).toBeVisible();
  const height = () =>
    page.locator('.pexeso-status').evaluate((e) => (e as HTMLElement).offsetHeight);
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await expect.poll(height).toBeGreaterThan(0);
  const statusHeight = await height();
  down = true;
  current!.close({ code: 1011, reason: 'down' });
  const note = page.locator('.duo-wait-banner');
  await expect(note).toHaveText('Connecting again…');
  await expect(page.locator('.pexeso-message')).toHaveText('Connecting again…');
  await expect(page.locator('.duo-practice')).not.toHaveAttribute('data-my-turn');
  await expect(page.locator('.pexeso-card').first()).toHaveAttribute('aria-disabled', 'true');
  // Over the board: inside the stage, the status line does not grow.
  const fit = await page.evaluate(() => {
    const n = document.querySelector('.duo-wait-banner')!.getBoundingClientRect();
    const st = document.querySelector('.pexeso-stage')!.getBoundingClientRect();
    return {
      inside: n.top >= st.top && n.bottom <= st.bottom && n.left >= st.left && n.right <= st.right,
      status: (document.querySelector('.pexeso-status') as HTMLElement).offsetHeight,
    };
  });
  expect(fit.inside).toBe(true);
  expect(fit.status).toBe(statusHeight);
  down = false;
  await expect(note).toHaveCount(0, { timeout: 5000 });
  await expect(page.locator('.duo-practice[data-my-turn]')).toBeVisible();
  expect(sockets).toBeGreaterThanOrEqual(2);
});

/** Counts every Web Audio note the page schedules (oscillators started). */
const countNotes = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { notes: number[] };
    w.notes = [];
    const create = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      const node = create.call(this);
      const set = node.frequency.setValueAtTime.bind(node.frequency);
      node.frequency.setValueAtTime = (value, time) => {
        w.notes.push(value);
        return set(value, time);
      };
      return node;
    };
  });
const notes = (page: Page) =>
  page.evaluate(() => (window as unknown as { notes: number[] }).notes.slice());

test('sounds follow Mute: the muted device schedules no sound in a whole game, the other plays flips, a chime per pair and the end fanfare', async ({
  browser,
}) => {
  const a = await duoPage(browser);
  const b = await duoPage(browser);
  await countNotes(a);
  await countNotes(b);
  await openHub(a);
  // B mutes in Settings (the gear) before joining.
  await openHub(b);
  await b.getByRole('button', { name: 'Settings', exact: true }).click();
  await b.getByRole('button', { name: 'Sound requested' }).click();
  await expect(b.getByRole('button', { name: 'Sound off' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await b.getByRole('button', { name: 'Close settings' }).click();
  const code = await startGame(a);
  await joinGame(b, code);
  await pressStart(a, 2, [a, b]);
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await playToEnd([a, b]);
  await expect(a.locator('.summary')).toBeVisible();
  await expect(b.locator('.summary')).toBeVisible();
  await a.waitForTimeout(500);
  const heard = await notes(a);
  // Every card turned (the friend's turns too) ticks: at least 12 flips; the end has the 2 s
  // fanfare (C E G C) as single-player.
  expect(heard.filter((f) => f === 1100).length).toBeGreaterThanOrEqual(12);
  expect(heard.join(' ')).toContain('523.25 659.25 783.99 1046.5');
  // SCRUM-368 review: every found pair rings the correct chime (C E G) as single-player, the
  // friend's pairs too; the last pair has the fanfare instead: 6 pictures = 5 chimes + 1 fanfare.
  const chimes = heard.join(' ').split('523.25 659.25 783.99').length - 1;
  expect(chimes).toBe(5 + 1);
  expect(await notes(b)).toEqual([]);
});

test('reduced motion: cards turn without animation on both screens (the check sees the turn animation otherwise)', async ({
  browser,
}) => {
  const motion = async (reduce: boolean) => {
    const make = async () => {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: reduce ? 'reduce' : 'no-preference',
      });
      await context.addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
      const page = await context.newPage();
      await mockSignedOut(page, '401');
      return page;
    };
    const a = await make();
    const b = await make();
    await openHub(a);
    const code = await startGame(a);
    await openHub(b);
    await joinGame(b, code);
    await pressStart(a, 2, [a, b]);
    await expect(a.locator('.duo-practice[data-my-turn]')).toBeVisible();
    await a.waitForTimeout(SETTLE_WAIT_MS);
    // The turned card's face animation on the tapping and the other screen (computed style:
    // independent of how long the 0.22 s animation already ran on a loaded machine).
    const animation = (p: Page) =>
      p
        .locator('.pexeso-card')
        .nth(0)
        .locator('.pexeso-face')
        .evaluate((face) => getComputedStyle(face).animationName);
    await a.locator('.pexeso-card').nth(0).click();
    await expect(a.locator('.pexeso-card').nth(0)).not.toHaveAttribute('data-state', 'down');
    const mine = await animation(a);
    await expect(b.locator('.pexeso-card').nth(0)).not.toHaveAttribute('data-state', 'down');
    const theirs = await animation(b);
    return { mine, theirs };
  };
  expect(await motion(true)).toEqual({ mine: 'none', theirs: 'none' });
  expect(await motion(false)).toEqual({ mine: 'pexeso-flip', theirs: 'pexeso-flip' });
});

/** Moves keyboard focus to card i with Tab / Shift+Tab only and turns it with Enter or Space. */
async function keyTap(p: Page, i: number, key: 'Enter' | ' ') {
  await p.waitForTimeout(TURN_WAIT_MS);
  const where = () =>
    p.evaluate(() =>
      [...document.querySelectorAll('.pexeso-card')].indexOf(document.activeElement!),
    );
  for (let k = 0; k < 40; k++) {
    const at = await where();
    if (at === i) break;
    await p.keyboard.press(at === -1 || at < i ? 'Tab' : 'Shift+Tab');
  }
  expect(await where()).toBe(i);
  await p.keyboard.press(key === ' ' ? 'Space' : 'Enter');
}

test('keyboard only: Start/Join by Tab and Enter, the code by number keys, a whole 6-picture game by Tab and Enter/Space; names and polite turn messages', async ({
  browser,
}) => {
  const a = await duoPage(browser);
  const b = await duoPage(browser);
  const press = async (p: Page, selector: string) => {
    for (let k = 0; k < 30; k++) {
      if (await p.locator(selector).evaluate((e) => e === document.activeElement)) break;
      await p.keyboard.press('Tab');
    }
    await expect(p.locator(selector)).toBeFocused();
    await p.keyboard.press('Enter');
  };
  await openHub(a);
  await press(a, '.duo-start');
  const tiles = a.locator('.duo-tiles');
  await expect(tiles).toHaveAttribute('aria-label', /\d.*\d.*\d.*\d/);
  const code = ((await tiles.getAttribute('aria-label')) ?? '').match(/\d/g)!.join('');
  await openHub(b);
  await press(b, '.duo-join');
  await expect(b.locator('.duo-keypad')).toBeVisible();
  // Screen-reader names: every key is "<number>, <picture>".
  await expect(b.getByRole('button', { name: '3, frog', exact: true })).toBeVisible();
  await expect(b.getByRole('button', { name: '0, cat', exact: true })).toBeVisible();
  await expect(b.locator('.duo-keypad .duo-key:not(.duo-key-erase)')).toHaveCount(10);
  await b.waitForTimeout(SETTLE_WAIT_MS);
  for (const d of code) await b.keyboard.press(d);
  // SCRUM-434: Start by keyboard (Tab to it, Enter) once the friend is in the waiting room.
  await expect(a.locator('.seat-places .seat-place:not([data-empty])')).toHaveCount(2);
  await expect(a.locator('.duo-room-start')).not.toHaveAttribute('aria-disabled', 'true');
  await press(a, '.duo-room-start');
  await expect(a.locator('.duo-practice')).toBeVisible();
  await expect(b.locator('.duo-practice')).toBeVisible();
  // Polite messages: whose turn after the start.
  for (const [p, text] of [
    [a, 'The game starts. You begin.'],
    [b, 'The game starts. Red player begins.'],
  ] as const) {
    const live = p.locator('.duo-practice [role="status"]');
    await expect(live).toHaveAttribute('aria-live', 'polite');
    await expect(live).toHaveText(text);
  }
  await expect(a.locator('.pexeso-card').first()).toHaveAccessibleName('Card 1, face down');
  await a.waitForTimeout(SETTLE_WAIT_MS);
  // The whole game by keyboard: both players remember every turned card.
  const known = new Map<number, string>();
  const pic = (n: string) => /^Card \d+, (.*)$/.exec(n)?.[1] ?? n.split(', ')[0];
  let useSpace = false;
  let sawMiss = false;
  for (let guard = 0; guard < 60; guard++) {
    if (await a.locator('.summary').count()) break;
    const p = (await a.locator('.duo-practice[data-my-turn]').count())
      ? a
      : (await b.locator('.duo-practice[data-my-turn]').count())
        ? b
        : null;
    if (!p) {
      await a.waitForTimeout(100);
      continue;
    }
    const other = p === a ? b : a;
    const st = await states(p);
    const free = st.map((_, i) => i).filter((i) => st[i] === 'down');
    const pairFirst = free.find((i) =>
      free.some((j) => j !== i && known.has(i) && known.get(j) === known.get(i)),
    );
    const first = pairFirst ?? free.find((i) => !known.has(i)) ?? free[0];
    useSpace = !useSpace;
    await keyTap(p, first, useSpace ? ' ' : 'Enter');
    await expect(p.locator('.pexeso-card').nth(first)).not.toHaveAttribute('data-state', 'down');
    known.set(first, pic((await names(p))[first]));
    // The card's name says its picture once it is up.
    await expect(other.locator('.pexeso-card').nth(first)).toHaveAccessibleName(
      new RegExp(`${known.get(first)}`),
    );
    const partner = free.find((j) => j !== first && known.get(j) === known.get(first));
    const second =
      partner ?? free.find((j) => j !== first && !known.has(j)) ?? free.find((j) => j !== first)!;
    useSpace = !useSpace;
    await keyTap(p, second, useSpace ? ' ' : 'Enter');
    // SCRUM-489: wait for the server's answer (a late one made a pair look like a miss here).
    await turnedUp(p, second);
    if (await p.locator('.summary').count()) break;
    const n2 = (await names(p))[second];
    if (n2) known.set(second, pic(n2));
    if (known.get(second) !== known.get(first)) {
      // A miss: the other player hears it is their turn now (polite, not an alert).
      await expect(other.locator('.duo-practice [role="status"]')).toHaveText(
        /did not find a pair\.|Your turn/,
        { timeout: 2500 },
      );
      sawMiss = true;
      await p.waitForTimeout(1600);
    }
  }
  await expect(a.locator('.summary')).toBeVisible();
  await expect(b.locator('.summary')).toBeVisible();
  expect(sawMiss).toBe(true);
  // SCRUM-439: the ranking, one readable sentence per player.
  await expect(a.locator('.duo-rank')).toHaveCount(2);
  await expect(a.locator('.duo-ranking')).toContainText(
    /1st place: (you, red|blue) player, \d+ pairs?/,
  );
});

// SCRUM-368 proof: fit fixes at the defined devices (failing before the duo.css fixes): the
// keypad and the end screen with the Play again note never make the page scroll where
// single-player Pexeso does not; at 200% text the landscape status stays inside the window and
// the upright status is not under the bear.
const FIT_CASES = [
  { w: 320, h: 568 },
  { w: 360, h: 640 },
  { w: 568, h: 320 },
  { w: 844, h: 390 },
];
for (const sk of [false, true])
  test(`fit (${sk ? 'sk' : 'en'}, signed in): keypad, hub and the Play again note without page scroll; 200% status clear of the bear and the window edge`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const scroll = (p: Page) =>
      p.evaluate(() => ({
        y: document.documentElement.scrollHeight - document.documentElement.clientHeight,
        x: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }));
    for (const { w, h } of FIT_CASES) {
      const where = `${w}x${h}`;
      const context = await browser.newContext({
        viewport: { width: w, height: h },
        hasTouch: true,
      });
      await context.addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
      const page = await context.newPage();
      await signedIn(page);
      const rooms = await mockRooms(page);
      const go = async () => {
        await openHub(page, { rooms: MOCK_ROOMS, sk });
      };
      await go();
      expect(await scroll(page), `${where} hub`).toEqual({ x: 0, y: 0 });
      await page.locator('.duo-join').click();
      await expect(page.locator('.duo-keypad')).toBeVisible();
      await page.keyboard.press('3');
      await page.keyboard.press('0');
      expect(await scroll(page), `${where} keypad`).toEqual({ x: 0, y: 0 });
      // The end screen with the Play again note (single-player's end has no scroll here
      // except at 568x320, where the note may add no more than its own line).
      await go();
      await page.locator('.duo-start').click();
      await expect(page.locator('.duo-tile').first()).toBeVisible();
      const found = mockBoard(6).map((_, i) => ({ p: 'ball', found: true, by: i < 8 ? 1 : 2 }));
      const ended = {
        phase: 'ended',
        board: found,
        open: [],
        scores: [3, 3],
        result: { winner: null },
      };
      rooms.state(mockSnap(6, ended), { k: 'end' });
      await expect(page.locator('.summary')).toBeVisible();
      // SCRUM-434: the note line now says why Play again went away (the room was cancelled).
      rooms.send({ t: 'cancelled' });
      await expect(page.locator('.duo-again-wait')).not.toBeEmpty();
      const end = await scroll(page);
      expect(end.x, `${where} end`).toBe(0);
      if (h > 320) expect(end.y, `${where} end`).toBe(0);
      else expect(end.y, `${where} end`).toBeLessThanOrEqual(101 + 22);
      await context.close();
    }
    // 200% text: the landscape status column inside the window, the upright status under the bear.
    // QA375-01/02: at 320x568 (the app bar wraps to two rows when signed in) the You/Friend text
    // is clear of the lesson bear and of every app-bar element, and 15 pictures fit without page
    // scroll at cards of 48 px or more.
    for (const { w, h, size } of [
      { w: 844, h: 390, size: 6 },
      { w: 390, h: 844, size: 6 },
      { w: 320, h: 568, size: 15 },
    ]) {
      const context = await browser.newContext({
        viewport: { width: w, height: h },
        hasTouch: true,
      });
      await context.addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
      const page = await context.newPage();
      await signedIn(page);
      const rooms = await mockRooms(page);
      await page.goto(`/?rooms=${encodeURIComponent(MOCK_ROOMS)}${sk ? '&lang=sk' : ''}`);
      await page.addStyleTag({ content: 'html{font-size:200% !important}' });
      await openHub(page, { rooms: MOCK_ROOMS, sk, goto: false, size: size === 15 ? 15 : 6 });
      await page.locator('.duo-start').click();
      await expect(page.locator('.duo-tile').first()).toBeVisible();
      rooms.state(mockSnap(size, { turn: 2, open: [] }), { k: 'turn', seat: 2 });
      await expect(page.locator('.duo-practice')).toBeVisible();
      await page.waitForTimeout(SETTLE_WAIT_MS);
      const fit = await page.evaluate(() => {
        const bear = document.querySelector('.companion .bear-scene')!.getBoundingClientRect();
        const bar = [...document.querySelectorAll('.app-bar, .app-bar *')]
          .map((e) => e.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height > 0);
        const texts = [
          ...document.querySelectorAll(
            '.duo-status .seat-bear-you, .duo-status .duo-bear-pairs, .duo-turn',
          ),
        ];
        const over = (r: DOMRect, b: DOMRect) =>
          r.left < b.right - 2 &&
          b.left < r.right - 2 &&
          r.top < b.bottom - 2 &&
          b.top < r.bottom - 2;
        let underBear = 0;
        let underBar = 0;
        let outside = 0;
        for (const el of texts) {
          const range = document.createRange();
          range.selectNodeContents(el);
          for (const r of range.getClientRects()) {
            if (r.right > document.documentElement.clientWidth + 1) outside++;
            if (over(r, bear)) underBear++;
            underBar += bar.filter((b) => over(r, b)).length;
          }
        }
        const cards = [...document.querySelectorAll('.pexeso-card')].map(
          (c) => c.getBoundingClientRect().width,
        );
        return {
          underBear,
          underBar,
          outside,
          x: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          y: document.documentElement.scrollHeight - document.documentElement.clientHeight,
          card: Math.floor(Math.min(...cards)),
        };
      });
      const where = `${w}x${h} 200%`;
      const { y, card, ...clear } = fit;
      expect(clear, where).toEqual({ underBear: 0, underBar: 0, outside: 0, x: 0 });
      if (size === 15) {
        expect(y, `${where} page scroll`).toBe(0);
        expect(card, `${where} smallest card`).toBeGreaterThanOrEqual(48);
      }
      await context.close();
    }
  });

// SCRUM-368 review (Peter): Back in the 2-player game and on its end screen goes to the game list,
// so it says "Choose a game" / "Vyber si hru". The app-bar Back is the arrow with that name; the
// end screen's button shows the words: one line inside its button, no sideways scroll, at the
// small phones, 100% and 200% text, EN and SK, against the old label in the same button.
for (const sk of [false, true])
  test(`Back label "${sk ? 'Vyber si hru' : 'Choose a game'}": app bar and end screen, fits at 320x568 and 360x640, 100% and 200% text`, async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const label = sk ? 'Vyber si hru' : 'Choose a game';
    for (const { w, h } of [
      { w: 320, h: 568 },
      { w: 360, h: 640 },
    ])
      for (const big of [false, true]) {
        const where = `${w}x${h}${big ? ' 200%' : ''}`;
        const context = await browser.newContext({
          viewport: { width: w, height: h },
          hasTouch: true,
        });
        await context.addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
        const page = await context.newPage();
        await signedIn(page);
        const rooms = await mockRooms(page);
        await page.goto(`/?rooms=${encodeURIComponent(MOCK_ROOMS)}${sk ? '&lang=sk' : ''}`);
        if (big) await page.addStyleTag({ content: 'html{font-size:200% !important}' });
        await openHub(page, { rooms: MOCK_ROOMS, sk, goto: false });
        await page.locator('.duo-start').click();
        await expect(page.locator('.duo-tile').first()).toBeVisible();
        rooms.state(mockSnap(6, { turn: 1, open: [] }), { k: 'turn', seat: 1 });
        await expect(page.locator('.duo-practice')).toBeVisible();
        const barBack = page.getByRole('navigation').getByRole('button', { name: label });
        await expect(barBack, where).toBeVisible();
        await expect(barBack).toHaveAttribute('title', label);
        const box = await barBack.boundingBox();
        expect(box!.width, `${where} bar Back`).toBeGreaterThanOrEqual(44);
        expect(box!.height, `${where} bar Back`).toBeGreaterThanOrEqual(44);
        const found = mockBoard(6).map((_, i) => ({ p: 'ball', found: true, by: i < 8 ? 1 : 2 }));
        rooms.state(
          mockSnap(6, {
            phase: 'ended',
            board: found,
            open: [],
            scores: [3, 3],
            result: { winner: null },
          }),
          { k: 'end' },
        );
        await expect(page.locator('.summary')).toBeVisible();
        const back = page.locator('.summary').getByRole('button', { name: label });
        await expect(back, where).toHaveText(label);
        await expect(
          page.getByRole('navigation').getByRole('button', { name: label }),
        ).toBeVisible();
        // The same button with the old label ("Choose level" / "Vybrať úroveň") as the yardstick:
        // the new words take no more lines and no more page height than the old ones did.
        const measure = (old: string | null) =>
          back.evaluate((el, old) => {
            const text = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE)!;
            const shown = text.textContent;
            if (old) text.textContent = old;
            const b = el.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(text);
            // The words only (the icon is an svg beside them): lines and inside the button.
            const rects = [...range.getClientRects()].filter((r) => r.width > 1);
            const result = {
              lines: new Set(rects.map((r) => Math.round(r.top))).size,
              outside: rects.filter((r) => r.left < b.left - 1 || r.right > b.right + 1).length,
              clipped: el.scrollWidth > el.clientWidth + 1,
              x: document.documentElement.scrollWidth - document.documentElement.clientWidth,
              y: document.documentElement.scrollHeight - document.documentElement.clientHeight,
            };
            text.textContent = shown;
            return result;
          }, old);
        const now = await measure(null);
        const before = await measure(sk ? 'Vybrať úroveň' : 'Choose level');
        console.log(JSON.stringify({ probe: where, sk, now, before }));
        expect({ outside: now.outside, clipped: now.clipped, x: now.x }, where).toEqual({
          outside: 0,
          clipped: false,
          x: 0,
        });
        // At 100% text one line, as before. At 200% text the page already scrolls (accessible
        // overflow); English "Choose a game" wraps to a 2nd line inside its button at 360x640
        // where "Choose level" did not (measured +39 px Chromium, +39 px Firefox page height,
        // reported to Peter); never more than one extra line.
        if (!big) expect(now, where).toEqual({ ...before, lines: 1 });
        expect(now.lines, `${where} lines (old label: ${before.lines})`).toBeLessThanOrEqual(2);
        expect(now.y - before.y, `${where} page growth (old: ${before.y})`).toBeLessThanOrEqual(48);
        await context.close();
      }
  });

// SCRUM-368: "Games for two" is the last home card (not a course): its game list leads to the
// hub; Back goes hub → game list → home; a reload on the list or the hub shows home (like a
// reload on a level menu). The game list fits every defined device without page scroll.
test('Games for two: home card → game list → hub, Back paths, reload stays (SCRUM-377)', async ({
  browser,
}) => {
  const page = await duoPage(browser);
  await page.goto(`/?rooms=${encodeURIComponent(DEAD_ROOMS)}`);
  await expect(page.locator('.course-option').last()).toHaveClass(/course-duo/);
  await openGames(page);
  // SCRUM-448: Pexeso and Trail race.
  await expect(page.locator('.duo-game-list .course-option')).toHaveCount(2);
  // SCRUM-377: a reload shows the same screen (its address), without any room.
  await page.reload();
  await expect(page.locator('.duo-games h2')).toBeVisible();
  // By keyboard (the tap guard lets it through at once after the reload): no fixed wait.
  await page.locator('.duo-game-pexeso').press('Enter');
  await expect(page.locator('.duo-hub h2')).toBeFocused();
  await page.reload();
  // SCRUM-381: like every screen opened from an address, no heading focus on load.
  await expect(page.locator('.duo-hub h2')).toBeVisible();
  await expect(page.locator('.duo-hub h2')).not.toBeFocused();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.locator('.duo-games h2')).toBeFocused();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.locator('.course-choice h2')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Back' })).toHaveCount(0);
  for (const [w, h] of [
    [390, 844],
    [360, 640],
    [320, 568],
    [844, 390],
    [568, 320],
    [820, 1180],
    [1180, 820],
    [884, 1004],
    [884, 838],
    [884, 600],
    [1280, 520],
    [733, 500],
    [1366, 900],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await openGames(page);
    const fit = await page.evaluate(() => {
      const d = document.documentElement;
      const card = document.querySelector<HTMLElement>('.duo-game-pexeso')!;
      return {
        page: d.scrollHeight - innerHeight,
        side: d.scrollWidth - d.clientWidth,
        bottom: card.getBoundingClientRect().bottom,
        height: card.offsetHeight,
      };
    });
    expect(fit.page, `${w}x${h} page scroll`).toBeLessThanOrEqual(0);
    expect(fit.side, `${w}x${h} side scroll`).toBeLessThanOrEqual(0);
    expect(fit.bottom, `${w}x${h} card in view`).toBeLessThanOrEqual(h);
    expect(fit.height, `${w}x${h} card target`).toBeGreaterThanOrEqual(48);
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.locator('.course-choice h2')).toBeFocused();
  }
});
