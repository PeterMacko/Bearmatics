import { expect, type Browser, type Page, type WebSocketRoute } from '@playwright/test';
import { ROOMS_PROTOCOL_VERSION } from '../../../shared/roomsProtocol';
import { mockSignedOut } from './mockApi';
import { SETTLE_WAIT_MS, TURN_WAIT_MS } from './timing';

// SCRUM-372/373: Pexeso with friends against the local rooms server (`npm run rooms:dev`,
// started by playwright.developer.config.ts on :8790; E2E_ROOMS points a private run elsewhere).
// SCRUM-434 (protocol 5): every game starts in the waiting room; the creator presses Start
// (`pressStart`); `groupUp` seats 2-4 players in join order.

export const ROOMS = process.env.E2E_ROOMS ?? 'ws://127.0.0.1:8790';
/** A port nothing listens on: "Playing with a friend does not work right now". */
export const DEAD_ROOMS = 'ws://127.0.0.1:9';

/** A page that sees the puzzle at once (no Logic demo) and is signed out (no API on :4186). */
export async function duoPage(
  browser: Browser,
  { viewport = { width: 390, height: 844 }, mockApi = true } = {},
): Promise<Page> {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
  const page = await context.newPage();
  if (mockApi) await mockSignedOut(page, '401');
  return page;
}

/** SCRUM-456/457: the remembered room settings on this device (a new room starts with them). */
export const PEXESO_SIZE_KEY = 'bearmatics-pexeso-size';
export const CARD_SET_KEY = 'bearmatics-pexeso-cards';
export const RACE_LEVEL_KEY = 'bearmatics-race-level';

/** Sets this device's remembered Pexeso size / card set (what the next new room starts with). */
export async function rememberPexeso(page: Page, { size, set }: { size?: number; set?: string }) {
  await page.evaluate(
    ([k1, v1, k2, v2]) => {
      if (v1) localStorage.setItem(k1, v1);
      if (v2) localStorage.setItem(k2, v2);
    },
    [PEXESO_SIZE_KEY, size ? String(size) : '', CARD_SET_KEY, set ? JSON.stringify(set) : ''],
  );
}

/**
 * SCRUM-368: home → Games for two (the game list) → Pexeso: the hub. SCRUM-457: the hub has no
 * Pictures or Cards (Q1): `size` / `set` are stored as this device's remembered values, which a
 * new room starts with (the creator can change them in the waiting room: `chooseSettings`).
 */
export async function openHub(
  page: Page,
  { size, sk = false, rooms = ROOMS, goto = true, set }: OpenHub = {},
) {
  if (goto) await page.goto(`/?rooms=${encodeURIComponent(rooms)}${sk ? '&lang=sk' : ''}`);
  if (size || set) await rememberPexeso(page, { size, set });
  await openGames(page, { sk });
  await page.locator('.duo-game-pexeso').click();
  await expect(page.locator('.duo-hub h2')).toBeFocused();
  await page.waitForTimeout(SETTLE_WAIT_MS);
}
type OpenHub = {
  /** SCRUM-457: stored as the remembered size (else the device's remembered one, 6 if none). */
  size?: 6 | 10 | 15;
  sk?: boolean;
  rooms?: string;
  goto?: boolean;
  /** SCRUM-457: stored as the remembered card set (else the device's remembered one). */
  set?: string;
};

/**
 * SCRUM-457: the creator taps a picture count and/or a card set in the waiting room (the
 * visible option or tile, never the hidden radio) and waits until the server's value is checked.
 * The options ignore taps in the room's first 600 ms and within 500 ms of the last change.
 */
export async function chooseSettings(
  creator: Page,
  { size, set }: { size?: 6 | 10 | 15; set?: string },
) {
  if (size) {
    await creator.waitForTimeout(SETTLE_WAIT_MS);
    const i = size === 6 ? 0 : size === 10 ? 1 : 2;
    await creator.locator('.room-settings .duo-sizes label').nth(i).click();
    await expect(creator.locator('.room-settings .duo-sizes input').nth(i)).toBeChecked();
  }
  if (set) {
    await creator.waitForTimeout(SETTLE_WAIT_MS);
    await creator.locator(`.room-settings .card-set[data-set="${set}"]`).click();
    await expect(creator.locator(`.room-settings input[value="${set}"]`)).toBeChecked();
  }
}

/** Home → the "Games for two" card: the game list, its heading focused. */
export async function openGames(page: Page, { sk = false } = {}) {
  await page.getByRole('button', { name: sk ? /^Hry s kamarátmi/ : /^Games with friends/ }).click();
  await expect(page.locator('.duo-games h2')).toBeFocused();
  await page.waitForTimeout(SETTLE_WAIT_MS);
}

/** Create a game (Private): returns the code read from the tiles' accessible name. */
export async function startGame(page: Page): Promise<string> {
  await page.locator('.duo-start').click();
  const tiles = page.locator('.duo-tiles');
  await expect(tiles).toHaveAttribute('aria-label', /\d.*\d.*\d.*\d/);
  const label = (await tiles.getAttribute('aria-label')) ?? '';
  return (label.match(/\d/g) ?? []).join('');
}

/** Join with `code`: typed on the hardware keyboard or tapped by picture on the keypad. */
export async function joinGame(page: Page, code: string, how: 'keys' | 'pictures' = 'keys') {
  await page.locator('.duo-join').click();
  await expect(page.locator('.duo-keypad')).toBeVisible();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  for (const digit of code) {
    if (how === 'keys') await page.keyboard.press(digit);
    else await page.locator(`.duo-key-${digit}`).click();
  }
}

/** SCRUM-434: the taken places in a waiting room (frames with a bear). */
export const takenPlaces = (page: Page) =>
  page.locator('.seat-places .seat-place:not([data-empty])');

/**
 * SCRUM-434: the creator presses Start in the waiting room once `players` places are taken
 * there (and Start is enabled); then every page in `boards` shows the board.
 */
export async function pressStart(creator: Page, players: number, boards: Page[] = [creator]) {
  await expect(takenPlaces(creator)).toHaveCount(players);
  const start = creator.locator('.duo-room-start');
  await expect(start).not.toHaveAttribute('aria-disabled', 'true');
  await creator.waitForTimeout(SETTLE_WAIT_MS);
  await start.click();
  for (const p of boards) await expect(p.locator('.duo-practice')).toBeVisible();
}

/**
 * SCRUM-434: `n` players (2-4) in one waiting room: the first creates, the others join one
 * after another (each waits until the creator sees it, so seats follow the page order).
 */
export async function groupUp(
  browser: Browser,
  n: number,
  { size = 6 as 6 | 10 | 15, isPublic = false, pages = [] as Page[] } = {},
) {
  const all = [...pages];
  while (all.length < n) all.push(await duoPage(browser));
  const [a, ...others] = all;
  await openHub(a, { size });
  if (isPublic) await a.locator('.duo-start-public').click();
  const code = isPublic ? await readCode(a) : await startGame(a);
  let seated = 1;
  for (const p of others) {
    await openHub(p, { size });
    await joinGame(p, code);
    seated++;
    await expect(takenPlaces(a)).toHaveCount(seated);
    await expect(p.locator('.seat-place[data-mine]')).toHaveAttribute('data-seat', String(seated));
  }
  return { pages: all, code };
}

/** The code on a waiting room's tiles. */
export async function readCode(page: Page): Promise<string> {
  const tiles = page.locator('.duo-tiles');
  await expect(tiles).toHaveAttribute('aria-label', /\d.*\d.*\d.*\d/);
  return ((await tiles.getAttribute('aria-label')) ?? '').match(/\d/g)!.join('');
}

/** Two players in one room (A started, B joined, A pressed Start); both boards shown. */
export async function pairUp(
  browser: Browser,
  { size = 6 as 6 | 10 | 15, how = 'keys' as 'keys' | 'pictures' } = {},
) {
  const a = await duoPage(browser);
  const b = await duoPage(browser);
  await openHub(a, { size });
  const code = await startGame(a);
  await openHub(b, { size });
  await joinGame(b, code, how);
  await pressStart(a, 2, [a, b]);
  await a.waitForTimeout(SETTLE_WAIT_MS);
  return { a, b, code };
}

/** Every card's accessible name. */
export const names = (page: Page) =>
  page
    .locator('.pexeso-card')
    .evaluateAll((cards) => cards.map((c) => c.getAttribute('aria-label') ?? ''));
export const states = (page: Page) =>
  page
    .locator('.pexeso-card')
    .evaluateAll((cards) => cards.map((c) => c.getAttribute('data-state') ?? ''));

const pictureOf = (name: string) =>
  /^(?:Card|Karta) \d+, (.*)$/.exec(name)?.[1] ?? name.split(', ')[0];

/** Waits until one page has its turn (cards take taps) and returns it. */
export async function onTurn(pages: Page[]): Promise<Page | null> {
  for (let i = 0; i < 60; i++) {
    for (const p of pages) {
      if (await p.locator('.summary').count()) return null;
      if (await p.locator('.duo-practice[data-my-turn]').count()) return p;
    }
    await pages[0].waitForTimeout(100);
  }
  throw new Error('nobody got the turn');
}

/**
 * SCRUM-489: a board ignores pointer taps for its first 600 ms (the rest of the tap that opened
 * it), so the first tap on every new board waits for that. The time runs from when this helper
 * first saw the board (never before the board appeared); a new board (next game, reload) starts
 * it again, later taps on the same board do not wait. The app draws a new game's board twice (the
 * second one replaces the first a moment later and has its own 600 ms), so after the wait it
 * looks again whether the board is still the same one.
 */
export async function boardSettled(p: Page) {
  await expect(p.locator('.duo-practice')).toBeVisible();
  await p.evaluate(async (ms) => {
    for (;;) {
      const board = document.querySelector<HTMLElement & { seenAt?: number }>('.duo-practice');
      if (!board) return; // the game ended or the screen changed: the tap itself reports it
      board.seenAt ??= performance.now();
      const left = board.seenAt + ms - performance.now();
      if (left <= 0) return;
      await new Promise((done) => setTimeout(done, left));
    }
  }, SETTLE_WAIT_MS);
}

/** Taps card i on page p and waits until it is face up there. */
export async function tap(p: Page, i: number) {
  await boardSettled(p);
  await p.waitForTimeout(TURN_WAIT_MS);
  await p.locator('.pexeso-card').nth(i).click();
  await expect(p.locator('.pexeso-card').nth(i)).not.toHaveAttribute('data-state', 'down');
}

/**
 * Plays the whole board with both pages from memory (both screens see every turned card).
 * `winner`: that page takes every pair it can and the other always misses when it can.
 */
export async function playToEnd(pages: Page[], { winner }: { winner?: Page } = {}) {
  const known = new Map<number, string>();
  for (let guard = 0; guard < 200; guard++) {
    const p = await onTurn(pages);
    if (!p) return;
    const list = await names(p);
    const st = await states(p);
    list.forEach((n, i) => {
      if (st[i] !== 'down') known.set(i, pictureOf(n));
    });
    const free = st.map((s, i) => i).filter((i) => st[i] === 'down');
    const pairOf = (i: number) =>
      free.find((j) => j !== i && known.has(j) && known.get(j) === known.get(i));
    const wantsPair = !winner || p === winner;
    const knownPair = free.find((i) => known.has(i) && pairOf(i) !== undefined);
    let first: number;
    if (wantsPair && knownPair !== undefined) first = knownPair;
    else first = free.find((i) => !known.has(i)) ?? free[0];
    await tap(p, first);
    known.set(first, pictureOf((await names(p))[first]));
    const st2 = await states(p);
    const free2 = st2.map((s, i) => i).filter((i) => st2[i] === 'down');
    const partner = free2.find((j) => known.get(j) === known.get(first));
    let second: number;
    if (wantsPair && partner !== undefined) second = partner;
    else
      second =
        free2.find((j) => !known.has(j) && j !== partner) ??
        free2.find((j) => j !== partner) ??
        free2[0];
    await p.waitForTimeout(TURN_WAIT_MS);
    await p.locator('.pexeso-card').nth(second).click();
    // rv-app 4: wait for the room's snapshot (the second card up), no fixed sleep; a pair shows
    // as found and keeps the turn, a miss shows 1.5 s, then the turn passes.
    const pair = (await turnedUp(p, second)) === 'found';
    const after = await names(p);
    if (after.length && after[second]) known.set(second, pictureOf(after[second]));
    if (!pair) await p.waitForTimeout(1600);
  }
  throw new Error('game did not end');
}

/**
 * rv-app 4: after the second tap, waits (no fixed sleep) until the room's snapshot turned card
 * `i` up: 'found' (a pair) or 'open' (a miss). The last pair ends the game (the end screen
 * replaces the board): 'found'.
 */
export async function turnedUp(p: Page, i: number): Promise<'found' | 'open'> {
  let state = 'down';
  // Every 100 ms (a miss shows only 1.5 s); a loaded machine can take several seconds to answer.
  // One read of the page (no auto-waiting locator: the last pair replaces the board by the end
  // screen, and a waiting getAttribute on the gone card would hang the poll).
  await expect
    .poll(
      async () => {
        state = await p.evaluate((k) => {
          if (document.querySelector('.summary')) return 'found';
          const card = document.querySelectorAll('.pexeso-card')[k];
          return card?.getAttribute('data-state') ?? 'down';
        }, i);
        return state;
      },
      { timeout: 15_000, intervals: [100] },
    )
    .not.toBe('down');
  return state === 'found' ? 'found' : 'open';
}

/** A board for a mocked room: one pair found by each player and one card open. */
export function mockBoard(size: number) {
  const cards: (null | { p: string; found: boolean; by?: 1 | 2 | 3 | 4 })[] = Array.from(
    { length: size * 2 },
    () => null,
  );
  cards[0] = cards[size] = { p: 'apple', found: true, by: 1 };
  cards[2] = cards[size + 2] = { p: 'fish', found: true, by: 2 };
  cards[4] = { p: 'ball', found: false };
  return cards;
}

type Legacy = Record<string, unknown> & {
  scores?: readonly number[];
  again?: readonly boolean[];
  friend?: 'none' | 'here' | 'away' | 'left';
  result?: null | { winner?: number | null; pairs?: unknown };
};
/**
 * SCRUM-434: a protocol 5 snapshot from the 2-player shorthand the older specs use: `scores`,
 * `again` and `friend` become seats 1 and 2 (`friend: 'none'` = only my seat), `result.winner`
 * the result's pairs; `seats` given = used as is.
 */
export function v5(o: Legacy): Record<string, unknown> {
  const { scores = [0, 0], again, friend = 'here', result = null, ...rest } = o;
  const phase = (rest.phase as string) ?? 'playing';
  const you = (rest.you as number) ?? 1;
  const seat = (n: 1 | 2) => ({
    seat: n,
    look: null,
    presence: n === you || friend === 'none' ? 'here' : friend,
    pairs: phase === 'waiting' ? 0 : (scores[n - 1] ?? 0),
    ready: again ? !!again[n - 1] : phase !== 'ended',
    race: null,
  });
  // SCRUM-448 (protocol v6): every seat has `race` (null in Pexeso), every snapshot its game.
  const given = rest.seats as Record<string, unknown>[] | undefined;
  const seats =
    given?.map((s) => ({ race: null, ...s })) ??
    (friend === 'none' ? [seat(you as 1 | 2)] : [seat(1), seat(2)]);
  const res =
    result && 'winner' in result
      ? {
          pairs: [
            { seat: 1, pairs: scores[0] ?? 0 },
            { seat: 2, pairs: scores[1] ?? 0 },
          ],
        }
      : result;
  // SCRUM-456 (protocol 7): `size` / `set` shorthand → the snapshot's `settings`.
  const { size, set, settings, ...other } = rest as Record<string, unknown>;
  return {
    game: 'pexeso',
    ...other,
    settings: settings ?? { size: size ?? 6, set: set ?? 'classic' },
    seats,
    result: res,
  };
}

/** A room snapshot (protocol 5: seats; the room's card set) for the mocked rooms server. */
export const mockSnap = (size: number, o: Legacy = {}) =>
  v5({
    code: '3061',
    size,
    set: 'classic',
    phase: 'playing',
    you: 1,
    board: mockBoard(size),
    open: [4],
    closing: false,
    turn: 1,
    scores: [1, 1],
    result: null,
    friend: 'here',
    ...o,
  });

/**
 * A mocked rooms server (no rooms:dev needed): `create` answers a waiting room, `state()` sends
 * any snapshot to the open socket. Use with `openHub(page, { rooms: MOCK_ROOMS })`.
 */
export const MOCK_ROOMS = 'ws://127.0.0.1:8799';
export async function mockRooms(page: Page) {
  const m = { sock: null as WebSocketRoute | null };
  await page.routeWebSocket(/\/ws\?/, (ws) => {
    m.sock = ws;
    ws.onMessage((msg) => {
      if (msg === 'hb') ws.send('hb-ok');
    });
    const url = new URL(ws.url());
    const size = Number(url.searchParams.get('size') || 6);
    const set = url.searchParams.get('set') || 'classic';
    if (url.searchParams.get('op') === 'create')
      ws.send(
        JSON.stringify({
          v: ROOMS_PROTOCOL_VERSION,
          t: 'state',
          s: mockSnap(size, {
            set,
            phase: 'waiting',
            board: [],
            open: [],
            scores: [0, 0],
            friend: 'none',
          }),
          now: 0,
        }),
      );
  });
  return {
    /** A snapshot (v5, or the 2-player shorthand that `v5()` converts). */
    state: (s: Legacy, ev?: object) =>
      m.sock!.send(
        JSON.stringify({
          v: ROOMS_PROTOCOL_VERSION,
          t: 'state',
          s: v5(s),
          ...(ev ? { ev } : {}),
          now: 0,
        }),
      ),
    /** Any other message, e.g. `{ t: 'cancelled' }` (SCRUM-434). */
    send: (msg: object) => m.sock!.send(JSON.stringify({ v: ROOMS_PROTOCOL_VERSION, ...msg })),
    /** The address of the last socket (SCRUM-391: the create carries the set). */
    url: () => m.sock?.url() ?? '',
  };
}
