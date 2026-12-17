import { expect, type Browser, type Page, type WebSocketRoute } from '@playwright/test';
import { ROOMS_PROTOCOL_VERSION } from '../../../shared/roomsProtocol';
import { solveTrail } from '../../../src/logic/numberTrail';
import { duoPage, joinGame, openGames, readCode, ROOMS, takenPlaces } from './duo';
import { readPuzzle } from './numberTrail';
import { SETTLE_WAIT_MS } from './timing';

// SCRUM-448: Trail race with friends in e2e: open the race's create screen, seat 2-4 players
// (real local rooms server, limits off), choose the level, start, read and solve the puzzle on
// screen; and a mocked rooms server for the layout probes (any race state at once).

/** Home → Games with friends → Trail race: the race's create screen (its heading focused). */
export async function openRaceHub(
  page: Page,
  { sk = false, rooms = ROOMS, goto = true }: { sk?: boolean; rooms?: string; goto?: boolean } = {},
) {
  if (goto) await page.goto(`/?rooms=${encodeURIComponent(rooms)}${sk ? '&lang=sk' : ''}`);
  await openGames(page, { sk });
  await page.locator('.duo-game-race').click();
  await expect(page.locator('.duo-race-hub h2')).toBeFocused();
  await page.waitForTimeout(SETTLE_WAIT_MS);
}

/**
 * `n` players (2-4) in one race waiting room: the first creates (Private, or Public), the others
 * open the race screen and join with the code, one after another (seats follow the page order).
 */
export async function raceGroup(
  browser: Browser,
  n: number,
  {
    isPublic = false,
    pages = [] as Page[],
    viewport,
  }: { isPublic?: boolean; pages?: Page[]; viewport?: { width: number; height: number } } = {},
) {
  const all = [...pages];
  while (all.length < n) all.push(await duoPage(browser, viewport ? { viewport } : {}));
  const [a, ...others] = all;
  await openRaceHub(a);
  await a.locator(isPublic ? '.duo-start-public' : '.duo-start-private').click();
  const code = await readCode(a);
  let seated = 1;
  for (const p of others) {
    await openRaceHub(p);
    await joinGame(p, code);
    seated++;
    await expect(takenPlaces(a)).toHaveCount(seated);
    await expect(p.locator('.seat-place[data-mine]')).toHaveAttribute('data-seat', String(seated));
  }
  return { pages: all, code };
}

/**
 * The creator taps level `shown` (1-4) in the waiting room (the visible option, not the radio).
 * SCRUM-449: the options ignore taps in the waiting room's first 600 ms (rv-app #3) and a new
 * choice within 500 ms of the last one (rv-app #7): a deliberate tap waits first.
 */
export async function chooseLevel(creator: Page, shown: 1 | 2 | 3 | 4) {
  await creator.waitForTimeout(SETTLE_WAIT_MS);
  await creator
    .locator('.race-level-option')
    .nth(shown - 1)
    .click();
  await expect(creator.locator('input[name="race-level"]').nth(shown - 1)).toBeChecked();
}

/** The creator presses Start; every page shows the race board after the countdown. */
export async function startRace(creator: Page, pages: Page[]) {
  const start = creator.locator('.duo-room-start');
  await expect(start).not.toHaveAttribute('aria-disabled', 'true');
  await creator.waitForTimeout(SETTLE_WAIT_MS);
  await start.click();
  for (const p of pages)
    await expect(p.locator('.race-practice[data-phase="playing"] .trail-board')).toBeVisible({
      timeout: 10_000,
    });
}

/** The puzzle a race page shows, as data (size, clues, walls) for comparing devices. */
export const racePuzzleData = (page: Page) =>
  page.locator('.race-practice').evaluate((el) => ({
    size: el.getAttribute('data-size'),
    clues: el.getAttribute('data-clues'),
    walls: el.getAttribute('data-walls'),
  }));

/** A full line for the race puzzle on screen (the engine's solver). */
export async function raceSolution(page: Page): Promise<number[]> {
  const puzzle = await readPuzzle(page);
  const line = solveTrail(puzzle, [puzzle.clues[0]]);
  if (!line) throw new Error('no solution for the race board on screen');
  return line;
}

/** Draws `line` from its first square with the arrow keys (the line starts on the "1"). */
export async function drawByKeys(page: Page, line: readonly number[]) {
  for (let i = 1; i < line.length; i++) {
    const d = line[i] - line[i - 1];
    await page.keyboard.press(
      d === 1 ? 'ArrowRight' : d === -1 ? 'ArrowLeft' : d > 0 ? 'ArrowDown' : 'ArrowUp',
    );
  }
}

/** Solves the race on this page (keys); the board freezes once the server accepted it. */
export async function solveRace(page: Page) {
  await drawByKeys(page, await raceSolution(page));
  await expect(page.locator('.race-practice[data-finished]')).toBeVisible({ timeout: 10_000 });
}

/** The race state of every seat on a page: `[seat, state, text under the bear]`. */
export const raceRow = (page: Page) =>
  page
    .locator('.race-bear')
    .evaluateAll((items) =>
      items.map((li) => [
        (li as HTMLElement).dataset.seat,
        (li as HTMLElement).dataset.race ?? '',
        li.querySelector('.race-bear-state')?.textContent ?? '',
      ]),
    );

// ---------------------------------------------------------------- mocked race (layout probes)

/** A snake puzzle (every row in turn) with the numbers on it: valid and the same every time. */
export function snakePuzzle(size: 4 | 6) {
  const line: number[] = [];
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++) line.push(r * size + (r % 2 ? size - 1 - c : c));
  const count = size === 4 ? 5 : 8;
  const at = Array.from({ length: count }, (_, k) =>
    Math.round((k * (line.length - 1)) / (count - 1)),
  );
  return { size, clues: at.map((i) => line[i]), walls: [] as [number, number][], line };
}

export type MockSeat = { seat: 1 | 2 | 3 | 4; race?: unknown; presence?: string; ready?: boolean };
/** A race snapshot for the mocked server (protocol 7: `level` shorthand → `settings`). */
export const raceSnap = ({
  level = 9,
  ...o
}: Record<string, unknown> & { seats?: MockSeat[] } = {}) => ({
  game: 'trail',
  code: '4711',
  phase: 'waiting',
  you: 1,
  settings: { level },
  goAt: null,
  limitMs: 180_000,
  puzzle: null,
  mine: null,
  result: null,
  ...o,
  seats: (o.seats ?? [{ seat: 1 }]).map((s) => ({
    look: null,
    presence: 'here',
    pairs: 0,
    ready: true,
    race: null,
    ...s,
  })),
});

/**
 * A mocked rooms server for one page: a race create answers a waiting room (seat 1); `state()`
 * sends any race snapshot. The lobby answers an empty list. Use with `openRaceHub(page, {
 * rooms: MOCK_ROOMS })` (duo.ts).
 */
export async function mockRace(page: Page) {
  const m = { sock: null as WebSocketRoute | null };
  const send = (o: object) =>
    m.sock!.send(JSON.stringify({ v: ROOMS_PROTOCOL_VERSION, now: Date.now(), ...o }));
  await page.routeWebSocket(/\/lobby/, (ws) => {
    ws.onMessage((msg) => {
      if (msg === 'hb') ws.send('hb-ok');
    });
    ws.send(JSON.stringify({ v: ROOMS_PROTOCOL_VERSION, t: 'lobby', games: [] }));
  });
  await page.routeWebSocket(/\/ws\?/, (ws) => {
    m.sock = ws;
    ws.onMessage((msg) => {
      if (msg === 'hb') ws.send('hb-ok');
      else {
        const c = JSON.parse(String(msg)) as { t: string; c?: number };
        if (c.t === 'ping') send({ t: 'pong', c: c.c });
      }
    });
    if (new URL(ws.url()).searchParams.get('op') === 'create') send({ t: 'state', s: raceSnap() });
  });
  return {
    state: (s: object, ev?: object) => send({ t: 'state', s, ...(ev ? { ev } : {}) }),
  };
}
