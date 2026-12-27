import { appendFileSync, mkdirSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  boardSettled,
  duoPage,
  groupUp,
  MOCK_ROOMS,
  mockBoard,
  mockRooms,
  mockSnap,
  names,
  openHub,
  playToEnd,
  pressStart,
  states,
  turnedUp,
} from './support/duo';
import { ALL_DEVICES, DEVICE, type Device } from './support/devices';
import { signedIn, signedOut } from './support/pexeso';
import { SETTLE_WAIT_MS, TURN_WAIT_MS } from './support/timing';

// SCRUM-439: the game with friends for 3-4 players: the bear row with the turn glow, the turns
// in seat order with away and left players, the end screen's ranking and Play again, against the
// REAL local rooms server (3-4 browser contexts); and the game screen's layout at the defined
// devices (a mocked rooms server: any number of seats and any board at once).

test.describe.configure({ timeout: 240_000 });
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

/** How long a change may take to show on the other devices. */
const SHOW_MS = 2000;

const COLOURS = ['red', 'blue', 'yellow', 'green'];
const SHAPES = ['circle', 'triangle', 'square', 'star'];

/** The bear row of a page as data. */
const row = (page: Page) =>
  page.locator('.duo-bears .seat-place').evaluateAll((els) =>
    els.map((e) => ({
      seat: e.getAttribute('data-seat'),
      colour: e.getAttribute('data-colour'),
      shape: e.getAttribute('data-shape'),
      badge: e.querySelector('.seat-shape')?.getAttribute('data-shape') ?? null,
      turn: e.hasAttribute('data-turn'),
      presence: e.getAttribute('data-presence'),
      word: e.querySelector('.seat-bear-you')?.textContent ?? null,
    })),
  );
/** The seat glowing on a page (null: none). */
const glowing = (page: Page) =>
  page
    .locator('.duo-bears .seat-place[data-turn]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-seat')));
/** This page's seat (its frame with the word). */
const mySeat = async (page: Page) =>
  Number(await page.locator('.duo-bears .seat-place[data-mine]').getAttribute('data-seat'));

/** Every page shows `seat` glowing (and only it), within SHOW_MS. */
async function glowEverywhere(pages: Page[], seat: number) {
  for (const p of pages)
    await expect.poll(() => glowing(p), { timeout: SHOW_MS }).toEqual([String(seat)]);
}

/** The page whose turn it is (its cards take taps). */
async function turnPage(pages: Page[]): Promise<Page> {
  for (let i = 0; i < 80; i++) {
    for (const p of pages) if (await p.locator('.duo-practice[data-my-turn]').count()) return p;
    await pages[0].waitForTimeout(100);
  }
  throw new Error('nobody got the turn');
}

const pictureOf = (name: string) =>
  /^(?:Card|Karta) \d+, (.*)$/.exec(name)?.[1] ?? name.split(', ')[0];

/**
 * One move of the page on turn. `pair`: take a known pair when there is one (else a miss);
 * otherwise a miss whenever the cards seen so far allow one. Returns whether it found a pair.
 */
async function move(p: Page, known: Map<number, string>, { pair = false } = {}) {
  const learn = async () => {
    const list = await names(p);
    const st = await states(p);
    list.forEach((n, i) => {
      if (st[i] !== 'down') known.set(i, pictureOf(n));
    });
    return st;
  };
  const st = await learn();
  const free = st.map((_, i) => i).filter((i) => st[i] === 'down');
  const partnerOf = (i: number) =>
    free.find((j) => j !== i && known.has(j) && known.get(j) === known.get(i));
  const knownPair = free.find((i) => known.has(i) && partnerOf(i) !== undefined);
  const first =
    pair && knownPair !== undefined ? knownPair : (free.find((i) => !known.has(i)) ?? free[0]);
  await boardSettled(p);
  await p.waitForTimeout(TURN_WAIT_MS);
  await p.locator('.pexeso-card').nth(first).click();
  await expect(p.locator('.pexeso-card').nth(first)).not.toHaveAttribute('data-state', 'down');
  await learn();
  const partner = free.find((j) => j !== first && known.get(j) === known.get(first));
  const second = pair
    ? (partner ?? free.find((j) => j !== first && !known.has(j))!)
    : (free.find((j) => j !== first && known.has(j) && known.get(j) !== known.get(first)) ??
      free.find((j) => j !== first && j !== partner && !known.has(j)) ??
      free.find((j) => j !== first && j !== partner) ??
      free.find((j) => j !== first)!);
  await p.waitForTimeout(TURN_WAIT_MS);
  await p.locator('.pexeso-card').nth(second).click();
  // rv-app 4: no fixed sleep: the room's snapshot turns the second card up (found = a pair,
  // open = a miss), however slow the server is.
  const found = (await turnedUp(p, second)) === 'found';
  await learn();
  // A miss shows 1.5 s, then the turn passes.
  if (!found) await p.waitForTimeout(1700);
  return found;
}

test('AC 3, 4: 4 players: the same colour, shape and glow for a seat on every device; the word only in my own frame; found cards marked alike', async ({
  browser,
}) => {
  const { pages } = await groupUp(browser, 4, { size: 10 });
  await pressStart(pages[0], 4, pages);
  for (const [i, p] of pages.entries()) {
    const r = await row(p);
    expect(r.map((x) => [x.seat, x.colour, x.shape, x.badge])).toEqual(
      [0, 1, 2, 3].map((k) => [String(k + 1), COLOURS[k], SHAPES[k], SHAPES[k]]),
    );
    expect(r.filter((x) => x.word).map((x) => [x.seat, x.word])).toEqual([[String(i + 1), 'You']]);
  }
  // The creator begins; the glow follows the turn on all four after every change.
  await glowEverywhere(pages, 1);
  const known = new Map<number, string>();
  let changes = 0;
  let pairs = 0;
  for (let k = 0; k < 14 && (changes < 4 || pairs < 1); k++) {
    const p = await turnPage(pages);
    const seat = await mySeat(p);
    await glowEverywhere(pages, seat);
    const found = await move(p, known, { pair: changes >= 3 });
    if (found) {
      pairs++;
      // Pair = again: the same seat still glows on every device.
      await glowEverywhere(pages, seat);
      const marks = (q: Page) =>
        q
          .locator('.pexeso-card[data-by]')
          .evaluateAll((els) =>
            els.map(
              (e) =>
                `${e.getAttribute('data-by')}:${e.querySelector('.duo-mark')?.getAttribute('data-shape')}`,
            ),
          );
      const mine = await marks(p);
      expect(mine.filter((m) => m.startsWith(`${seat}:`)).length).toBeGreaterThanOrEqual(2);
      for (const q of pages) await expect.poll(() => marks(q), { timeout: SHOW_MS }).toEqual(mine);
    } else {
      changes++;
      await glowEverywhere(pages, (seat % 4) + 1);
    }
  }
  expect(changes).toBeGreaterThanOrEqual(4);
});

test('AC 5: 3 players: turns 1 → 2 → 3 → 1; an away player is skipped on all devices and plays again once back (same tab); a leaver’s cards keep his mark', async ({
  browser,
}) => {
  const { pages } = await groupUp(browser, 3, { size: 15 });
  const [a, b, c] = pages;
  await pressStart(a, 3, pages);
  const known = new Map<number, string>();
  const seq: number[] = [];
  // Rotation with misses (a pair keeps the turn: it is not counted).
  while (seq.length < 4) {
    const p = await turnPage(pages);
    const seat = await mySeat(p);
    await glowEverywhere(pages, seat);
    if (seq.at(-1) !== seat) seq.push(seat);
    await move(p, known);
  }
  expect(seq).toEqual([1, 2, 3, 1]);
  // Blue (seat 2) goes away while red has the turn (its tab leaves the page: the socket closes).
  let p = await turnPage(pages);
  for (let k = 0; k < 20 && (await mySeat(p)) !== 1; k++) {
    await move(p, known);
    p = await turnPage(pages);
  }
  expect(await mySeat(p)).toBe(1);
  const url = b.url();
  await b.goto('about:blank');
  for (const q of [a, c])
    await expect(q.locator('.duo-bears .seat-place[data-seat="2"]')).toHaveAttribute(
      'data-presence',
      'away',
      { timeout: 4000 },
    );
  await expect(c.locator('.duo-bears .seat-place[data-seat="2"] .seat-bear-wait')).toBeVisible();
  await expect(c.locator('.duo-bears .seat-place[data-seat="2"]')).toHaveAttribute(
    'aria-label',
    /^Blue player, \d+ pairs?, away$/,
  );
  // Red misses → yellow (blue skipped), yellow misses → red.
  for (const next of [3, 1]) {
    p = await turnPage([a, c]);
    if (await move(p, known)) continue;
    await glowEverywhere([a, c], next);
  }
  // Blue comes back in the same tab: the same seat, in the rotation again.
  await b.goto(url);
  await expect(b.locator('.duo-practice')).toBeVisible({ timeout: 8000 });
  await expect(b.locator('.duo-bears .seat-place[data-mine]')).toHaveAttribute('data-seat', '2');
  for (const q of pages)
    await expect(q.locator('.duo-bears .seat-place[data-seat="2"]')).toHaveAttribute(
      'data-presence',
      'here',
      { timeout: SHOW_MS },
    );
  // Red misses → blue again.
  for (let k = 0; k < 30; k++) {
    p = await turnPage(pages);
    const seat = await mySeat(p);
    if (seat !== 1) {
      // A pair kept someone else's turn: let them miss until red is on turn.
      await move(p, known);
      continue;
    }
    if (!(await move(p, known))) break;
  }
  await glowEverywhere(pages, 2);
  // Yellow finds a pair (once one is known), then leaves; its cards keep the yellow mark.
  let yellowPairs = 0;
  for (let k = 0; k < 40 && yellowPairs === 0; k++) {
    p = await turnPage(pages);
    const seat = await mySeat(p);
    const found = await move(p, known, { pair: seat === 3 });
    if (found && seat === 3) yellowPairs++;
  }
  expect(yellowPairs).toBe(1);
  const marked = () =>
    a
      .locator('.pexeso-card[data-by="3"]')
      .evaluateAll((els) =>
        els.map((e) => e.querySelector('.duo-mark')?.getAttribute('data-shape')),
      );
  const before = await marked();
  expect(before.length).toBeGreaterThanOrEqual(2);
  // Yellow leaves the game (Back, then Leave).
  await c.waitForTimeout(SETTLE_WAIT_MS);
  await c.getByRole('navigation').getByRole('button', { name: 'Choose a game' }).click();
  await c.getByRole('dialog').getByRole('button', { name: 'Choose a new trail' }).click();
  for (const q of [a, b]) {
    await expect(q.locator('.duo-bears .seat-place[data-seat="3"]')).toHaveAttribute(
      'data-presence',
      'left',
      { timeout: SHOW_MS },
    );
    await expect(q.locator('.duo-bears .seat-place[data-seat="3"] .seat-bear-note')).toHaveText(
      'left',
    );
  }
  expect(await marked()).toEqual(before);
  // Yellow gets no more turns: the next misses go red ↔ blue only.
  const after: number[] = [];
  while (after.length < 3) {
    p = await turnPage([a, b]);
    const seat = await mySeat(p);
    if (after.at(-1) !== seat) after.push(seat);
    await move(p, known);
  }
  expect(after).not.toContain(3);
});

test('AC 5: 3 players, 2 leave: the last one sees "Everyone else left" + Back to menu', async ({
  browser,
}) => {
  const { pages } = await groupUp(browser, 3);
  const [a, b, c] = pages;
  await pressStart(a, 3, pages);
  await a.waitForTimeout(SETTLE_WAIT_MS);
  for (const q of [b, c]) {
    await q.getByRole('navigation').getByRole('button', { name: 'Choose a game' }).click();
    await q.getByRole('dialog').getByRole('button', { name: 'Choose a new trail' }).click();
  }
  await expect(a.getByRole('heading', { level: 2 })).toHaveText('Everyone else left', {
    timeout: SHOW_MS + 1000,
  });
  await expect(a.getByRole('button', { name: 'Back to menu' })).toBeVisible();
});

/** The end screen's ranking as data (seat, place, pairs read from the spoken sentence). */
const ranking = (page: Page) =>
  page.locator('.duo-ranking:not(.duo-leavers) .duo-rank').evaluateAll((els) =>
    els.map((e) => ({
      seat: Number(e.getAttribute('data-seat')),
      place: Number(e.getAttribute('data-place')),
      pairs: Number(/(\d+) pairs?$/.exec(e.querySelector('.sr-only')?.textContent ?? '')?.[1]),
      mine: e.hasAttribute('data-mine'),
      shape: e.querySelector('.seat-place')?.getAttribute('data-shape'),
    })),
  );

test('AC 7: 3 players to the end: the same ranking on every device (places shared for ties), Play again → waiting room → Start → a second game', async ({
  browser,
}) => {
  const { pages } = await groupUp(browser, 3);
  const [a, b, c] = pages;
  await pressStart(a, 3, pages);
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await playToEnd(pages);
  for (const p of pages) await expect(p.locator('.summary')).toBeVisible({ timeout: 4000 });
  const first = await ranking(a);
  expect(first).toHaveLength(3);
  expect(first.reduce((n, r) => n + r.pairs, 0)).toBe(6);
  // Competition ranking from the pairs (1, 1, 3 for a tie at the top).
  for (const r of first) expect(r.place).toBe(1 + first.filter((q) => q.pairs > r.pairs).length);
  expect(first.map((r) => r.shape)).toEqual(first.map((r) => SHAPES[r.seat - 1]));
  for (const [i, p] of pages.entries()) {
    const r = await ranking(p);
    const same = (x: { seat: number; place: number; pairs: number; shape?: string | null }) => [
      x.seat,
      x.place,
      x.pairs,
      x.shape,
    ];
    expect(r.map(same)).toEqual(first.map(same));
    expect(r.filter((x) => x.mine).map((x) => x.seat)).toEqual([i + 1]);
  }
  // Play again: the others press first (waiting for the creator), then the creator: the waiting
  // room for everyone, the creator starts a second game.
  for (const p of [b, c]) {
    await p.waitForTimeout(SETTLE_WAIT_MS);
    await p.getByRole('button', { name: 'Play again' }).click();
    await expect(p.getByText('Waiting for the creator to start…')).toBeVisible();
  }
  await expect(a.locator('.summary')).toBeVisible();
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await a.getByRole('button', { name: 'Play again' }).click();
  await pressStart(a, 3, pages);
  for (const p of pages) {
    await expect(p.locator('.pexeso-card[data-state="down"]')).toHaveCount(12);
    expect((await row(p)).map((x) => x.seat)).toEqual(['1', '2', '3']);
  }
});

test('AC 7: the others are in the waiting room: a player who did not press yet keeps the end screen with that line', async ({
  browser,
}) => {
  const { pages } = await groupUp(browser, 3);
  const [a, b, c] = pages;
  await pressStart(a, 3, pages);
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await playToEnd(pages);
  for (const p of pages) await expect(p.locator('.summary')).toBeVisible({ timeout: 4000 });
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await a.getByRole('button', { name: 'Play again' }).click();
  await expect(a.locator('.seat-places')).toBeVisible();
  await expect(c.locator('.duo-again-wait')).toHaveText('The others are in the waiting room.', {
    timeout: SHOW_MS,
  });
  await expect(c.getByRole('button', { name: 'Play again' })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await b.waitForTimeout(SETTLE_WAIT_MS);
  await b.getByRole('button', { name: 'Play again' }).click();
  await expect(b.locator('.seat-places')).toBeVisible();
  // rv-app 1: the creator starts with the two who are back: yellow's seat is freed. Yellow's end
  // screen keeps the ranking (as the game ended), says why and offers only Back to menu (no
  // "already full", no "Type the code again").
  const before = await ranking(c);
  await pressStart(a, 3, [a, b]);
  await expect(c.locator('.duo-again-wait')).toHaveText('The others started a new game.', {
    timeout: SHOW_MS,
  });
  expect(await ranking(c)).toEqual(before);
  await expect(c.getByRole('button', { name: 'Play again' })).toHaveCount(0);
  await expect(c.getByText('This game is already full')).toHaveCount(0);
  const menu = c.locator('.summary button.primary');
  await expect(menu).toHaveText(/Back to menu/);
  await c.waitForTimeout(SETTLE_WAIT_MS);
  await menu.click();
  await expect(c.getByRole('heading', { level: 2 })).toHaveText('Choose a game');
  // The new game goes on for the two others.
  for (const p of [a, b]) expect((await row(p)).map((x) => x.seat)).toEqual(['1', '2']);
});

test('rv-app 6: a reload on the end screen: not pressed yet → the end screen (ranking); pressed → the waiting room "Waiting for the creator…"', async ({
  browser,
}) => {
  const { pages } = await groupUp(browser, 2);
  const [a, b] = pages;
  await pressStart(a, 2, pages);
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await playToEnd(pages);
  for (const p of pages) await expect(p.locator('.summary')).toBeVisible({ timeout: 4000 });
  const first = await ranking(b);
  // Ended, not pressed: the end screen again with the same ranking (same tab = same seat).
  await b.reload();
  await expect(b.locator('.summary .duo-ranking')).toBeVisible({ timeout: 8000 });
  expect(await ranking(b)).toEqual(first);
  await expect(b.getByRole('button', { name: 'Play again' })).toBeVisible();
  // Ended, pressed: the waiting room, waiting for the creator.
  await b.waitForTimeout(SETTLE_WAIT_MS);
  await b.getByRole('button', { name: 'Play again' }).click();
  await expect(b.getByText('Waiting for the creator to start…')).toBeVisible();
  await b.reload();
  await expect(b.locator('.seat-places')).toBeVisible({ timeout: 8000 });
  await expect(b.getByText('Waiting for the creator to start…')).toBeVisible();
  await expect(b.locator('.summary')).toHaveCount(0);
});

test('AC 7 (mocked, deterministic): a tie at the top of 3 shares 1st place (1, 1, 3); headlines per device; the creator left: no Play again, the note, Back to menu', async ({
  browser,
}) => {
  const end = (you: number, o: object = {}) => ({
    code: '3061',
    size: 6,
    set: 'classic',
    phase: 'ended',
    you,
    seats: [1, 2, 3].map((seat) => ({
      seat,
      look: null,
      presence: 'here',
      pairs: [3, 3, 0][seat - 1],
      ready: false,
    })),
    board: mockBoard(6).map(() => ({ p: 'ball', found: true, by: 1 })),
    open: [],
    closing: false,
    turn: 1,
    result: { pairs: [1, 2, 3].map((seat) => ({ seat, pairs: [3, 3, 0][seat - 1] })) },
    ...o,
  });
  for (const [you, head] of [
    [1, 'Same number at the top: you win together!'],
    [3, 'Well played, everyone!'],
  ] as const) {
    const page = await duoPage(browser);
    const rooms = await mockRooms(page);
    await openHub(page, { rooms: MOCK_ROOMS });
    await page.locator('.duo-start').click();
    await expect(page.locator('.seat-places')).toBeVisible();
    rooms.state(
      { ...end(you), phase: 'playing', result: null, board: mockBoard(6) },
      { k: 'start' },
    );
    await expect(page.locator('.duo-practice')).toBeVisible();
    rooms.state(end(you), { k: 'end' });
    await expect(page.locator('.summary')).toBeVisible();
    expect((await ranking(page)).map((r) => [r.seat, r.place, r.pairs])).toEqual([
      [1, 1, 3],
      [2, 1, 3],
      [3, 3, 0],
    ]);
    await expect(page.locator('.duo-end-head')).toHaveText(head);
    if (you === 3) {
      // The creator leaves the end screen (the server marks seat 1 left).
      const left = end(3);
      left.seats[0].presence = 'left';
      rooms.state(left, { k: 'left', seat: 1 });
      await expect(page.locator('.duo-again-wait')).toHaveText(
        'The creator left. A new game is not possible here.',
      );
      await expect(page.getByRole('button', { name: 'Play again' })).toHaveCount(0);
      await expect(page.locator('.summary button.primary')).toHaveText(/Back to menu/);
      // The ranking stays.
      expect((await ranking(page)).map((r) => r.place)).toEqual([1, 1, 3]);
    }
  }
});

// ---- Layout at the defined devices (mocked rooms) ----

type GameProbe = {
  scrollX: number;
  scrollY: number;
  viewW: number;
  viewH: number;
  board: { x: number; y: number; r: number; b: number };
  row: { x: number; y: number; r: number; b: number };
  frames: { x: number; y: number; r: number; b: number }[];
  bear: number;
  card: number;
  overBoard: boolean;
  overCompanion: boolean;
  overBar: boolean;
  words: number;
};

const probeGame = (page: Page): Promise<GameProbe> =>
  page.evaluate(() => {
    const d = document.documentElement;
    const box = (e: Element) => {
      const b = e.getBoundingClientRect();
      return { x: b.left, y: b.top, r: b.right, b: b.bottom };
    };
    const over = (a: { x: number; y: number; r: number; b: number }, b: typeof a) =>
      a.x < b.r - 1 && b.x < a.r - 1 && a.y < b.b - 1 && b.y < a.b - 1;
    const board = box(document.querySelector('.pexeso-board')!);
    const row = box(document.querySelector('.duo-bears')!);
    // The frames and their pairs (the badges stick out of the frames on purpose).
    const frames = [...document.querySelectorAll('.duo-bears .seat-place')].map(box);
    const items = [...document.querySelectorAll('.duo-bears .duo-bear')].map(box);
    const companion = document.querySelector('.companion .bear-scene');
    const bar = [...document.querySelectorAll('.app-bar > *')]
      .map(box)
      .filter((b) => b.r > b.x && b.b > b.y);
    return {
      scrollX: d.scrollWidth - d.clientWidth,
      scrollY: d.scrollHeight - d.clientHeight,
      viewW: d.clientWidth,
      viewH: d.clientHeight,
      board,
      row,
      frames,
      bear: Math.min(
        ...[...document.querySelectorAll<HTMLElement>('.duo-bears .bear-icon')].map(
          (e) => e.getBoundingClientRect().width,
        ),
      ),
      card: Math.min(
        ...[...document.querySelectorAll<HTMLElement>('.pexeso-card')].map((c) => c.offsetWidth),
      ),
      overBoard: items.some((i) => over(i, board)),
      overCompanion: !!companion && items.some((i) => over(i, box(companion))),
      overBar: items.some((i) => bar.some((b) => over(i, b))),
      words: document.querySelectorAll('.duo-bears .seat-bear-you').length,
    };
  });

/** Short landscape phones and windows: the bear row is a column beside the board. */
const sideColumn = (d: { width: number; height: number }) =>
  d.height <= 500 && d.width >= 480 && d.width <= 950;

/** What is wrong with a game screen at 100% text (empty = fits). */
function problems(p: GameProbe, d: { width: number; height: number }): string[] {
  const out: string[] = [];
  if (p.scrollX > 0) out.push(`sideways ${p.scrollX}`);
  if (p.scrollY > 0) out.push(`page scroll ${p.scrollY}`);
  if (p.board.b > p.viewH + 0.5 || p.board.y < 0 || p.board.r > p.viewW + 0.5)
    out.push('board not fully in view');
  if (p.row.r > p.viewW + 0.5 || p.row.b > p.viewH + 0.5) out.push('bear row outside the window');
  if (p.bear < 40) out.push(`bear ${p.bear}`);
  if (p.card < 48) out.push(`card ${p.card}`);
  if (p.overBoard) out.push('bear row over the board');
  if (p.overCompanion) out.push('bear row over the lesson bear');
  if (p.overBar) out.push('bear row over the app bar');
  if (p.words !== 1) out.push(`words ${p.words}`);
  const lines = new Set(p.frames.map((f) => Math.round(sideColumn(d) ? f.x : f.y)));
  if (sideColumn(d) ? lines.size !== 1 : lines.size !== 1)
    out.push(sideColumn(d) ? 'frames not in one column' : 'frames not in one row');
  return out;
}

/** A game snapshot: `n` players, `size` pairs; seat 3 away and seat 4 left (when there). */
const gameState = (n: number, size: number, o: object = {}) => ({
  code: '3061',
  size,
  set: 'classic',
  phase: 'playing',
  you: 1,
  seats: Array.from({ length: n }, (_, i) => ({
    seat: i + 1,
    look: i === 1 ? { fur: 1, background: 1, head: 2, neck: 0, eyes: 0 } : null,
    presence: i === 2 && n === 4 ? 'away' : i === 3 ? 'left' : 'here',
    pairs: i < 2 ? 1 : 0,
    ready: true,
  })),
  board: mockBoard(size),
  open: [4],
  closing: false,
  turn: 2,
  result: null,
  ...o,
});

/** A page in the game screen (mocked rooms): returns a function that shows a game state. */
async function gamePage(
  browser: Browser,
  d: { width: number; height: number; touch?: boolean },
  { sk = false, account = 'out' as 'out' | 'in', pct = 100 } = {},
) {
  const context = await browser.newContext({
    viewport: { width: d.width, height: d.height },
    hasTouch: d.touch ?? false,
  });
  await context.addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
  const page = await context.newPage();
  if (account === 'in') await signedIn(page);
  else await signedOut(page);
  const rooms = await mockRooms(page);
  await page.goto(`/?rooms=${encodeURIComponent(MOCK_ROOMS)}${sk ? '&lang=sk' : ''}`);
  if (pct !== 100) await page.addStyleTag({ content: `html{font-size:${pct}% !important}` });
  await openHub(page, { rooms: MOCK_ROOMS, sk, goto: false });
  await page.locator('.duo-start').click();
  await expect(page.locator('.seat-places')).toBeVisible();
  const show = async (n: number, size: number, o: object = {}) => {
    // SCRUM-456: a room's settings change only in its waiting room (the app drops a snapshot
    // whose settings changed during a round as a server fault): another size goes through one.
    rooms.state(mockSnap(size, { phase: 'waiting', board: [], open: [], scores: [0, 0] }));
    rooms.state(gameState(n, size, o), { k: 'turn', seat: 2 });
    await expect(
      page.locator(`.duo-practice[data-pairs="${size}"][data-players="${n}"]`),
    ).toBeVisible();
    await page.waitForTimeout(250);
  };
  return { page, rooms, show };
}

const OUT = 'test-results/duo-game-layout.jsonl';
const record = (row: object) => {
  mkdirSync('test-results', { recursive: true });
  appendFileSync(OUT, `${JSON.stringify(row)}\n`);
};

const LAYOUT_DEVICES: Device[] = ALL_DEVICES.filter(
  (d) => d !== DEVICE.phone369 && d !== DEVICE.foldableNarrow,
);

for (const device of LAYOUT_DEVICES)
  test(`layout at ${device.name} ${device.width}x${device.height}: 2 and 4 players, 6/10/15 pictures, EN/SK, signed out/in: no page scroll, board in view, bear row clear of board, bear and bar, bears >= 40, cards >= 48`, async ({
    browser,
  }, info) => {
    for (const account of ['out', 'in'] as const)
      for (const sk of [false, true]) {
        const { page, show } = await gamePage(browser, device, { sk, account });
        for (const n of [2, 4])
          for (const size of [6, 10, 15]) {
            await show(n, size);
            const p = await probeGame(page);
            const where = `${device.name} ${sk ? 'sk' : 'en'} signed ${account}, ${n} players, ${size} pictures`;
            record({
              engine: info.project.name,
              device: device.name,
              w: device.width,
              h: device.height,
              sk,
              account,
              n,
              size,
              scrollY: p.scrollY,
              scrollX: p.scrollX,
              bear: p.bear,
              card: p.card,
              row: p.row,
              boardBottom: p.board.b,
              problems: problems(p, device),
            });
            expect(problems(p, device), where).toEqual([]);
          }
        await page.context().close();
      }
  });

test('200% text (320x568, 390x844, 1280x520), 4 players, 6 and 15 pictures, EN/SK, signed in: usable (nothing sideways, every frame inside the window, the whole board reachable by scrolling)', async ({
  browser,
}, info) => {
  for (const d of [DEVICE.smallPhone, DEVICE.phone, DEVICE.wideShort])
    for (const sk of [false, true]) {
      const { page, show } = await gamePage(browser, d, { sk, account: 'in', pct: 200 });
      for (const size of [6, 15]) {
        await show(4, size);
        const p = await probeGame(page);
        const where = `${d.name} 200% ${sk ? 'sk' : 'en'}, ${size} pictures`;
        record({ engine: info.project.name, device: d.name, pct: 200, sk, size, ...p });
        expect(p.scrollX, `${where}: sideways`).toBe(0);
        for (const f of p.frames)
          expect(f.r, `${where}: frame inside`).toBeLessThanOrEqual(p.viewW);
        expect(p.bear, `${where}: bear`).toBeGreaterThanOrEqual(40);
        expect(p.overBoard, `${where}: row over the board`).toBe(false);
        // Scrolled to the end, the board's last row is in the window.
        const bottom = await page.evaluate(() => {
          window.scrollTo(0, document.documentElement.scrollHeight);
          return document.querySelector('.pexeso-board')!.getBoundingClientRect().bottom;
        });
        expect(bottom, `${where}: board reachable`).toBeLessThanOrEqual(p.viewH + 0.5);
        await page.evaluate(() => window.scrollTo(0, 0));
      }
      await page.context().close();
    }
});

test('negative control: the layout checks catch a stacked row, small bears, a row over the board, a board pushed out of view, two words and a wrapped side column', async ({
  browser,
}) => {
  const cases: [typeof DEVICE.phone, string, RegExp][] = [
    [DEVICE.phone, '.duo-bears{flex-direction:column !important}', /one row|page scroll|board/],
    [
      DEVICE.phone,
      '.duo-bears .duo-bear .seat-bear-pic .bear-icon{width:30px !important;height:30px !important}',
      /bear 3/,
    ],
    [DEVICE.phone, '.duo-bears{margin-bottom:-140px !important}', /over the board/],
    [
      DEVICE.phone,
      '.duo-status{padding-top:420px !important}',
      /board not fully in view|page scroll/,
    ],
    [DEVICE.phone, '.seat-bear-you{display:none !important}', /words 0/],
    [
      DEVICE.smallPhoneLandscape,
      '.compact-practice .duo-practice .duo-bears{flex-direction:row !important;flex-wrap:nowrap !important}',
      /one column|outside|over/,
    ],
  ];
  for (const [d, css, expected] of cases) {
    const { page, show } = await gamePage(browser, d);
    await show(4, 6);
    expect(problems(await probeGame(page), d), 'before').toEqual([]);
    await page.addStyleTag({ content: css });
    if (css.includes('seat-bear-you')) {
      // A hidden word still counts as an element: hide it by removing it.
      await page.evaluate(() =>
        document.querySelectorAll('.seat-bear-you').forEach((e) => e.remove()),
      );
    }
    await page.waitForTimeout(300);
    const found = problems(await probeGame(page), d).join('; ');
    expect(found, css).toMatch(expected);
    await page.context().close();
  }
});

/**
 * rv-app 5: h3's measured end-screen page scroll per device (signed in, 2/4 players, both
 * engines, EN/SK: the largest value), the budget it must not exceed. Other devices: none.
 */
const END_SCROLL_MAX: Record<string, number> = {
  '360x640': 54,
  '320x568': 67,
  '844x390': 17,
  '568x320': 146,
};

type EndProbe = {
  scrollX: number;
  scrollY: number;
  viewH: number;
  rows: number;
  bear: number;
  buttons: number[];
  /** Play again's top in page coordinates (null: no Play again shown). */
  againTop: number | null;
};

const probeEnd = (page: Page): Promise<EndProbe> =>
  page.evaluate(() => {
    const doc = document.documentElement;
    const ranks = [...document.querySelectorAll('.duo-ranking .seat-place')].map((e) =>
      e.getBoundingClientRect(),
    );
    const buttons = [...document.querySelectorAll<HTMLElement>('.summary button')];
    const again = buttons.find((b) =>
      /^(Play again|Hrať znova)$/.test(b.textContent?.trim() ?? ''),
    );
    return {
      scrollX: doc.scrollWidth - doc.clientWidth,
      scrollY: doc.scrollHeight - doc.clientHeight,
      viewH: doc.clientHeight,
      rows: new Set(ranks.map((r) => Math.round(r.top))).size,
      bear: Math.min(
        ...[...document.querySelectorAll('.duo-ranking .bear-icon')].map(
          (e) => e.getBoundingClientRect().width,
        ),
      ),
      buttons: buttons.map((b) => b.offsetHeight),
      againTop: again ? again.getBoundingClientRect().top + window.scrollY : null,
    };
  });

/** What is wrong with an end screen (empty = fine); rv-app 5: these can fail. */
function endProblems(p: EndProbe, d: { width: number; height: number }): string[] {
  const out: string[] = [];
  const budget = END_SCROLL_MAX[`${d.width}x${d.height}`] ?? 0;
  if (p.scrollX > 0) out.push(`sideways ${p.scrollX}`);
  if (p.scrollY > budget) out.push(`page scroll ${p.scrollY} > ${budget}`);
  if (p.rows !== 1) out.push(`ranking rows ${p.rows}`);
  if (p.bear < 40) out.push(`bear ${p.bear}`);
  if (p.buttons.some((h) => h < 48)) out.push(`button ${Math.min(...p.buttons)}`);
  // At 320x568 Play again starts inside the window (h3: Back may be below it).
  if (d.width === 320 && d.height === 568 && (p.againTop === null || p.againTop >= p.viewH))
    out.push(`Play again top ${p.againTop} outside ${p.viewH}`);
  return out;
}

/** The end screen of a mocked game: `n` players (2: 4/2 pairs; 4: 2/2/1/1). */
async function showEnd(page: Page, rooms: Awaited<ReturnType<typeof mockRooms>>, n: number) {
  const pairs = n === 4 ? [2, 2, 1, 1] : [4, 2];
  rooms.state(
    {
      ...gameState(n, 6),
      phase: 'ended',
      seats: pairs.map((x, i) => ({
        seat: i + 1,
        look: null,
        presence: 'here',
        pairs: x,
        ready: false,
      })),
      board: mockBoard(6).map(() => ({ p: 'ball', found: true, by: 1 })),
      open: [],
      result: { pairs: pairs.map((x, i) => ({ seat: i + 1, pairs: x })) },
    },
    { k: 'end' },
  );
  await expect(page.locator('.summary .duo-ranking')).toBeVisible();
  await page.waitForTimeout(250);
}

test('end screen at the defined devices, 2 and 4 players, EN/SK, signed out/in: nothing sideways, ranking one row (4 players at 100%), bears >= 40, buttons >= 48, page scroll within h3’s measured budget, Play again starts in the window at 320x568', async ({
  browser,
}, info) => {
  // 11 devices x 4 contexts x 2 games: Firefox on a loaded 2-CPU machine needs ~250 s.
  test.setTimeout(480_000);
  for (const d of LAYOUT_DEVICES)
    for (const account of ['out', 'in'] as const)
      for (const sk of [false, true]) {
        const { page, rooms, show } = await gamePage(browser, d, { sk, account });
        for (const n of [2, 4]) {
          await show(n, 6);
          await showEnd(page, rooms, n);
          const p = await probeEnd(page);
          const where = `${d.name} ${sk ? 'sk' : 'en'} signed ${account}, ${n} players`;
          record({
            engine: info.project.name,
            screen: 'end',
            device: d.name,
            w: d.width,
            h: d.height,
            sk,
            account,
            n,
            ...p,
          });
          expect(endProblems(p, d), where).toEqual([]);
          // Back to a board for the next case.
          rooms.state(gameState(n, 6), { k: 'start' });
          await expect(page.locator('.duo-practice')).toBeVisible();
        }
        await page.context().close();
      }
});

test('rv-app 5 negative control: the end-screen checks fail when the screen grows (page scroll over budget, Play again below the window at 320x568)', async ({
  browser,
}) => {
  for (const [d, css, expected] of [
    [
      DEVICE.smallPhone,
      '.duo-ranking-box{margin-bottom:400px !important}',
      /page scroll .*Play again top/,
    ],
    [DEVICE.smallPhoneLandscape, '.duo-end-head{padding-top:60px !important}', /page scroll/],
  ] as const) {
    const { page, rooms, show } = await gamePage(browser, d, { account: 'in' });
    await show(4, 6);
    await showEnd(page, rooms, 4);
    expect(endProblems(await probeEnd(page), d), 'before').toEqual([]);
    await page.addStyleTag({ content: css });
    await page.waitForTimeout(250);
    expect(endProblems(await probeEnd(page), d).join('; '), css).toMatch(expected);
    await page.context().close();
  }
});
