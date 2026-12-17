import { appendFileSync, mkdirSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  duoPage,
  groupUp,
  joinGame,
  MOCK_ROOMS,
  mockRooms,
  openHub,
  pressStart,
  startGame,
  takenPlaces,
} from './support/duo';
import { ALL_DEVICES, DEVICE, type Device } from './support/devices';
import { ROOMS_PROTOCOL_VERSION } from '../../shared/roomsProtocol';
import { ACCOUNT_LOOK } from './support/mockApi';
import { signedIn, signedOut } from './support/pexeso';
import { SETTLE_WAIT_MS } from './support/timing';

// SCRUM-434/438: Pexeso with friends for 2-4 players: the waiting room with the seat bears and
// Start, against the REAL local rooms server (3-5 browser contexts), and the waiting room's
// layout at the defined devices (a mocked rooms server: any number of seats at once).

test.describe.configure({ timeout: 150_000 });
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

/** How long a join may take to show on the other devices (AC 1: within 2 s). */
const SHOW_MS = 2000;

const SEATS = [
  { seat: '1', colour: 'red', shape: 'circle' },
  { seat: '2', colour: 'blue', shape: 'triangle' },
  { seat: '3', colour: 'yellow', shape: 'square' },
  { seat: '4', colour: 'green', shape: 'star' },
];

/** The 4 places of a waiting room as data: seat, colour, shape, look, mine, empty. */
const places = (page: Page) =>
  page.locator('.seat-places .seat-place').evaluateAll((els) =>
    els.map((e) => ({
      seat: e.getAttribute('data-seat'),
      colour: e.getAttribute('data-colour'),
      shape: e.getAttribute('data-shape'),
      badge: e.querySelector('.seat-shape')?.getAttribute('data-shape') ?? null,
      look: e.querySelector('.bear-icon')?.getAttribute('data-look') ?? null,
      mine: e.hasAttribute('data-mine'),
      word: e.querySelector('.seat-bear-you')?.textContent ?? null,
      empty: e.getAttribute('data-empty') === 'true',
      name: e.getAttribute('aria-label'),
    })),
  );

async function signedInPage(browser: Browser) {
  const page = await duoPage(browser, { mockApi: false });
  await signedIn(page);
  return page;
}

test('AC 1, 3: seats in join order with colour, shape and look on every device (signed-in bear, guests plain); a 5th device gets "already full"', async ({
  browser,
}) => {
  // Seat 2 is signed in (a stubbed account answer: its look goes to the real rooms server).
  const a = await duoPage(browser);
  const b = await signedInPage(browser);
  const c = await duoPage(browser);
  const d = await duoPage(browser);
  await openHub(a);
  const code = await startGame(a);
  expect(await places(a)).toEqual([
    expect.objectContaining({ seat: '1', mine: true, word: 'You', look: '0.0.0.0.0' }),
    expect.objectContaining({ seat: '2', empty: true }),
    expect.objectContaining({ seat: '3', empty: true }),
    expect.objectContaining({ seat: '4', empty: true }),
  ]);
  let n = 1;
  for (const p of [b, c, d]) {
    await openHub(p);
    const t0 = Date.now();
    await joinGame(p, code);
    n++;
    // Appears on every device already in the room within 2 s.
    for (const q of [a, b, c, d].slice(0, n))
      await expect(takenPlaces(q)).toHaveCount(n, { timeout: SHOW_MS });
    console.log(`[AC1] seat ${n} shown everywhere after ${Date.now() - t0} ms (incl. typing)`);
  }
  const look = Object.values(ACCOUNT_LOOK).join('.');
  for (const [i, p] of [a, b, c, d].entries()) {
    const got = await places(p);
    expect(got.map(({ seat, colour, shape, badge }) => ({ seat, colour, shape, badge }))).toEqual(
      SEATS.map((s) => ({ ...s, badge: s.shape })),
    );
    expect(got.map((g) => g.look)).toEqual(['0.0.0.0.0', look, '0.0.0.0.0', '0.0.0.0.0']);
    // Only my own frame holds the word, on every device.
    expect(got.map((g) => g.word)).toEqual(got.map((_, k) => (k === i ? 'You' : null)));
    expect(got[i].name).toBe(`You, ${SEATS[i].colour} player`);
  }
  // A 5th device: "already full".
  const e = await duoPage(browser);
  await openHub(e);
  await joinGame(e, code);
  await expect(e.getByRole('heading', { level: 2 })).toHaveText('This game is already full');
  await expect(e.getByText('All places are taken or the game has started.')).toBeVisible();
  // AC 3: the same colour + shape per seat in the game's bear row on every device (SCRUM-439).
  await pressStart(a, 4, [a, b, c, d]);
  for (const p of [a, b, c, d])
    expect(
      await p
        .locator('.duo-bears .seat-place')
        .evaluateAll((els) =>
          els.map(
            (x) =>
              `${x.getAttribute('data-seat')}:${x.querySelector('.seat-shape')?.getAttribute('data-shape')}`,
          ),
        ),
    ).toEqual(['1:circle', '2:triangle', '3:square', '4:star']);
});

test('AC 2: Start is aria-disabled with 1 player (not disabled: focus stays); a tap does nothing', async ({
  browser,
}) => {
  const a = await duoPage(browser);
  await openHub(a);
  await startGame(a);
  const start = a.locator('.duo-room-start');
  await expect(start).toHaveAttribute('aria-disabled', 'true');
  await expect(start).not.toHaveAttribute('disabled');
  await expect(a.locator('.duo-start-hint')).toHaveText('Wait for at least one friend');
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await start.click({ force: true });
  await a.waitForTimeout(500);
  await expect(a.locator('.duo-waiting')).toBeVisible();
  await expect(start).toBeFocused();
});

test('AC 2: Start with 3 players, then a join gets "already full"', async ({ browser }) => {
  const { pages, code } = await groupUp(browser, 3);
  const [a, b, c] = pages;
  await expect(a.locator('.duo-start-hint')).toHaveText('');
  await pressStart(a, 3, [a, b, c]);
  for (const p of pages) await expect(p.locator('.pexeso-card')).toHaveCount(12);
  const late = await duoPage(browser);
  await openHub(late);
  await joinGame(late, code);
  await expect(late.getByRole('heading', { level: 2 })).toHaveText('This game is already full');
});

test('AC 6 (Peter, rv-app 2): the creator’s Back with friends seated asks first: Stay keeps everyone; "Cancel the game" cancels the waiting room for everyone ("The game was cancelled", Back to menu → hub)', async ({
  browser,
}) => {
  const { pages } = await groupUp(browser, 3);
  const [a, b, c] = pages;
  await a.waitForTimeout(SETTLE_WAIT_MS);
  const back = a.getByRole('navigation').getByRole('button', { name: 'Back' });
  await back.click();
  const dialog = a.getByRole('dialog', { name: 'Cancel the game for everyone?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Stay' })).toBeFocused();
  // Stay: nothing changes for anyone; focus goes back to Back.
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await dialog.getByRole('button', { name: 'Stay' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(back).toBeFocused();
  for (const p of pages) await expect(takenPlaces(p)).toHaveCount(3);
  await expect(b.locator('.seat-places')).toBeVisible();
  // Escape is Stay too.
  await back.click();
  await expect(dialog).toBeVisible();
  await a.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  // Cancel the game: the hub for the creator, "cancelled" for the others.
  await back.click();
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await dialog.getByRole('button', { name: 'Cancel the game' }).click();
  await expect(a.locator('.duo-hub')).toBeVisible();
  for (const p of [b, c]) {
    await expect(p.getByRole('heading', { level: 2 })).toHaveText('The game was cancelled');
    await p.waitForTimeout(SETTLE_WAIT_MS);
    await p.getByRole('button', { name: 'Back to menu' }).click();
    await expect(p.locator('.duo-hub h2')).toHaveText('Play with friends');
  }
});

test('AC 6 (Peter, rv-app 2): browser Back in the creator’s waiting room with a friend asks the same question: Stay keeps the room (and its address); confirm cancels it for the friend', async ({
  browser,
}) => {
  const { pages } = await groupUp(browser, 2);
  const [a, b] = pages;
  await a.waitForTimeout(SETTLE_WAIT_MS);
  const url = a.url();
  await a.goBack();
  const dialog = a.getByRole('dialog', { name: 'Cancel the game for everyone?' });
  await expect(dialog).toBeVisible();
  await expect(a).toHaveURL(url);
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await dialog.getByRole('button', { name: 'Stay' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(a.locator('.seat-places')).toBeVisible();
  await expect(takenPlaces(b)).toHaveCount(2);
  // Back again, then confirm: the creator's hub, the friend's "cancelled".
  await a.goBack();
  await expect(dialog).toBeVisible();
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await dialog.getByRole('button', { name: 'Cancel the game' }).click();
  await expect(a.locator('.duo-hub')).toBeVisible();
  await expect(b.getByRole('heading', { level: 2 })).toHaveText('The game was cancelled');
});

test('AC 6: a non-creator’s Back frees his seat ("Blue player left"); the next joiner gets that seat and colour', async ({
  browser,
}) => {
  const { pages, code } = await groupUp(browser, 3);
  const [a, b, c] = pages;
  await b.waitForTimeout(SETTLE_WAIT_MS);
  await b.getByRole('navigation').getByRole('button', { name: 'Back' }).click();
  await expect(b.locator('.duo-hub')).toBeVisible();
  for (const p of [a, c]) {
    await expect(takenPlaces(p)).toHaveCount(2, { timeout: SHOW_MS });
    await expect(p.locator('.seat-place[data-seat="2"]')).toHaveAttribute('data-empty', 'true');
    await expect(p.locator('.duo-seat-news')).toHaveText('Blue player left');
  }
  const d = await duoPage(browser);
  await openHub(d);
  await joinGame(d, code);
  await expect(d.locator('.seat-place[data-mine]')).toHaveAttribute('data-seat', '2');
  await expect(d.locator('.seat-place[data-mine]')).toHaveAttribute('data-colour', 'blue');
  for (const p of [a, c])
    await expect(p.locator('.duo-seat-news')).toHaveText('Blue player joined');
});

// ---------------------------------------------------------------- layout (mocked rooms server)

type Probe = {
  scrollY: number;
  scrollX: number;
  oneRow: boolean;
  frames: number;
  startBottom: number | null;
  tilesBottom: number;
  viewport: number;
  bear: number;
  start: { w: number; h: number } | null;
};

/**
 * A waiting room on `page` (mocked rooms server) with `n` taken seats (mine = `you`); the
 * returned `show(n)` sends the same room with another number of seats.
 */
async function waitingRoom(
  page: Page,
  { n, you = 1, sk = false }: { n: number; you?: 1 | 2 | 3 | 4; sk?: boolean },
) {
  const rooms = await mockRooms(page);
  await page.goto(`/?rooms=${encodeURIComponent(MOCK_ROOMS)}${sk ? '&lang=sk' : ''}`);
  await openHub(page, { rooms: MOCK_ROOMS, goto: false, sk });
  await page.locator('.duo-start-private').click();
  await expect(page.locator('.duo-tile').first()).toBeVisible();
  const show = async (count: number, notBack: number[] = []) => {
    if (you > count) throw new Error('my seat must be taken');
    rooms.state({
      code: '3061',
      size: 6,
      set: 'classic',
      phase: 'waiting',
      you,
      seats: Array.from({ length: count }, (_, i) => ({
        seat: i + 1,
        look: i === 1 ? ACCOUNT_LOOK : null,
        presence: 'here',
        pairs: 0,
        ready: !notBack.includes(i + 1),
      })),
      board: [],
      open: [],
      closing: false,
      turn: 1,
      result: null,
    });
    await expect(takenPlaces(page)).toHaveCount(count);
  };
  await show(n);
  return show;
}

const probe = (page: Page): Promise<Probe> =>
  page.evaluate(() => {
    const doc = document.documentElement;
    const frames = [...document.querySelectorAll<HTMLElement>('.seat-places .seat-place')];
    const tops = frames.map((f) => Math.round(f.getBoundingClientRect().top));
    const start = document.querySelector<HTMLElement>('.duo-room-start');
    const tiles = document.querySelector<HTMLElement>('.duo-tiles')!;
    const bear = document.querySelector<SVGElement>('.seat-place .bear-icon');
    return {
      scrollY: doc.scrollHeight - doc.clientHeight,
      scrollX: doc.scrollWidth - doc.clientWidth,
      oneRow: new Set(tops).size === 1,
      frames: frames.length,
      startBottom: start ? Math.round(start.getBoundingClientRect().bottom) : null,
      tilesBottom: Math.round(tiles.getBoundingClientRect().bottom),
      viewport: doc.clientHeight,
      bear: bear ? Math.round(bear.getBoundingClientRect().width) : 0,
      start: start ? { w: start.offsetWidth, h: start.offsetHeight } : null,
    };
  });

const OUT = 'test-results/waiting-room-layout.jsonl';
const record = (row: object) => {
  mkdirSync('test-results', { recursive: true });
  appendFileSync(OUT, `${JSON.stringify(row)}\n`);
};

const LAYOUT_DEVICES: Device[] = ALL_DEVICES.filter(
  (d) => d !== DEVICE.phone369 && d !== DEVICE.foldableNarrow,
);

for (const device of LAYOUT_DEVICES)
  test(`layout at ${device.name} ${device.width}x${device.height}: 1/2/4 players, EN/SK, signed out/in: no page scroll, Start and code visible, 4 frames one row, bears >= 40 px, Start >= 48 px`, async ({
    browser,
  }, info) => {
    for (const account of ['out', 'in'] as const)
      for (const sk of [false, true]) {
        const context = await browser.newContext({
          viewport: { width: device.width, height: device.height },
          hasTouch: device.touch,
        });
        await context.addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
        const page = await context.newPage();
        if (account === 'in') await signedIn(page);
        else await signedOut(page);
        const show = await waitingRoom(page, { n: 1, sk });
        for (const n of [1, 2, 4]) {
          await show(n);
          await page.waitForTimeout(150);
          const p = await probe(page);
          record({
            engine: info.project.name,
            device: device.name,
            w: device.width,
            h: device.height,
            sk,
            account,
            n,
            ...p,
          });
          const where = `${device.name} ${sk ? 'sk' : 'en'} signed ${account}, ${n} players`;
          expect(p.scrollX, `${where}: sideways`).toBe(0);
          // SCRUM-457 (AC11): Pictures and Cards in the creator's waiting room; the smallest
          // landscape phone may scroll a little (measured 8 px; Start stays on screen, below).
          if (device === DEVICE.smallPhoneLandscape)
            expect(p.scrollY, `${where}: page scroll`).toBeLessThanOrEqual(10);
          else expect(p.scrollY, `${where}: page scroll`).toBe(0);
          // SCRUM-457: at 568x320 the creator's Pictures and Cards take the right column, so the
          // 4 places wrap to two rows there (beside the choices; reported to the owner).
          if (device !== DEVICE.smallPhoneLandscape)
            expect(p.oneRow, `${where}: frames in one row`).toBe(true);
          expect(p.bear, `${where}: bear`).toBeGreaterThanOrEqual(40);
          expect(p.startBottom!, `${where}: Start visible`).toBeLessThanOrEqual(p.viewport);
          expect(p.tilesBottom, `${where}: code visible`).toBeLessThanOrEqual(p.viewport);
          expect(p.start!.h, `${where}: Start height`).toBeGreaterThanOrEqual(48);
        }
        await context.close();
      }
    // SCRUM-457 rv-app #3: a joiner (no choices, no Start) keeps the 4 places in one row and no
    // page scroll on every device, 568x320 too (one column there).
    for (const sk of [false, true]) {
      const context = await browser.newContext({
        viewport: { width: device.width, height: device.height },
        hasTouch: device.touch,
      });
      await context.addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
      const page = await context.newPage();
      await signedOut(page);
      await waitingRoom(page, { n: 4, you: 2, sk });
      await page.waitForTimeout(150);
      const p = await probe(page);
      const where = `${device.name} ${sk ? 'sk' : 'en'} joiner, 4 players`;
      expect(p.scrollX, `${where}: sideways`).toBe(0);
      expect(p.scrollY, `${where}: page scroll`).toBe(0);
      expect(p.oneRow, `${where}: frames in one row`).toBe(true);
      expect(p.tilesBottom, `${where}: code visible`).toBeLessThanOrEqual(p.viewport);
      await context.close();
    }
  });

test('200% text (320x568, 390x844, 1280x520), 4 players, EN/SK, signed in: usable (Start reachable by scroll, nothing sideways, frames wrap but stay whole)', async ({
  browser,
}, info) => {
  for (const { width, height } of [DEVICE.smallPhone, DEVICE.phone, DEVICE.wideShort])
    for (const sk of [false, true]) {
      const context = await browser.newContext({ viewport: { width, height } });
      await context.addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
      const page = await context.newPage();
      await signedIn(page);
      await waitingRoom(page, { n: 4, sk });
      await page.addStyleTag({ content: 'html{font-size:200% !important}' });
      await page.waitForTimeout(200);
      const p = await probe(page);
      record({
        engine: info.project.name,
        device: `${width}x${height} 200%`,
        sk,
        account: 'in',
        n: 4,
        ...p,
      });
      expect(p.scrollX, `${width}x${height} ${sk}`).toBe(0);
      // Every frame wholly inside the page width.
      const out = await page
        .locator('.seat-place')
        .evaluateAll(
          (els) =>
            els.filter(
              (e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5,
            ).length,
        );
      expect(out).toBe(0);
      await page.locator('.duo-room-start').scrollIntoViewIfNeeded();
      await expect(page.locator('.duo-room-start')).toBeInViewport();
      await context.close();
    }
});

test('AC 4: 4 frames with the word fit one row at 320 px in EN and SK for every seat of mine; the word is inside my frame', async ({
  browser,
}) => {
  for (const sk of [false, true])
    for (const you of [1, 2, 3, 4] as const) {
      const page = await duoPage(browser, { viewport: { width: 320, height: 568 } });
      await waitingRoom(page, { n: 4, you, sk });
      const p = await probe(page);
      expect(p.oneRow, `${sk ? 'sk' : 'en'} seat ${you}`).toBe(true);
      const inside = await page.locator('.seat-place[data-mine]').evaluate((place) => {
        const frame = place.querySelector('.seat-bear')!.getBoundingClientRect();
        const word = place.querySelector('.seat-bear-you')!.getBoundingClientRect();
        const bear = place.querySelector('.bear-icon')!.getBoundingClientRect();
        return (
          word.left >= frame.left &&
          word.right <= frame.right &&
          word.top >= frame.top &&
          word.bottom <= frame.bottom &&
          word.left >= bear.right
        );
      });
      expect(inside).toBe(true);
      await page.context().close();
    }
});

test('negative control: the layout checks catch a taller waiting room, wrapped frames and a hidden word', async ({
  browser,
}) => {
  const page = await duoPage(browser, { viewport: { width: 320, height: 568 } });
  await waitingRoom(page, { n: 4 });
  expect((await probe(page)).oneRow).toBe(true);
  await page.addStyleTag({ content: '.seat-places{flex-direction:column !important}' });
  expect((await probe(page)).oneRow).toBe(false);
  await page.addStyleTag({
    content:
      '.seat-places{flex-direction:row !important} .seat-bear{margin-bottom:400px !important}',
  });
  const tall = await probe(page);
  expect(tall.scrollY).toBeGreaterThan(0);
  expect(tall.startBottom!).toBeGreaterThan(tall.viewport);
  await page.addStyleTag({
    content:
      '.seat-bear{margin-bottom:0 !important} .seat-bear-you{position:absolute !important; left:400px !important}',
  });
  const inside = await page.locator('.seat-place[data-mine]').evaluate((place) => {
    const frame = place.querySelector('.seat-bear')!.getBoundingClientRect();
    const word = place.querySelector('.seat-bear-you')!.getBoundingClientRect();
    return word.right <= frame.right;
  });
  expect(inside).toBe(false);
  // Smaller bears, a lower Start and the code pushed below the window are caught too.
  await page.addStyleTag({
    content:
      '.seat-bear-you{position:static !important} .seat-places{--seat-bear:30px !important} .duo-room-start{min-height:30px !important;height:30px !important} .duo-tiles{margin-top:900px !important}',
  });
  const bad = await probe(page);
  expect(bad.bear).toBeLessThan(40);
  expect(bad.start!.h).toBeLessThan(48);
  expect(bad.tilesBottom).toBeGreaterThan(bad.viewport);
});

test('the public row with "2/4" keeps its height (the count removed from the same row for comparison)', async ({
  browser,
}, info) => {
  for (const { width, height } of [DEVICE.phone, DEVICE.smallPhone])
    for (const sk of [false, true]) {
      const page = await duoPage(browser, { viewport: { width, height } });
      await page.routeWebSocket(/\/lobby/, (ws) => {
        ws.onMessage((m) => {
          if (m === 'hb') ws.send('hb-ok');
        });
        ws.send(
          JSON.stringify({
            v: ROOMS_PROTOCOL_VERSION,
            t: 'lobby',
            games: [
              { code: '3701', game: 'pexeso', settings: { size: 10, set: 'classic' }, players: 2 },
            ],
          }),
        );
      });
      await openHub(page, { sk });
      if (await page.locator('.duo-public-open').count())
        await page.locator('.duo-public-open').click();
      const row = page.locator('.duo-public-row').first();
      await expect(row.locator('.duo-public-players')).toHaveText('2/4');
      const withCount = (await row.boundingBox())!;
      await row.evaluate((r) =>
        r.querySelector('.duo-public-players')!.replaceWith(document.createComment('')),
      );
      const without = (await row.boundingBox())!;
      record({
        engine: info.project.name,
        row: `${width}x${height}`,
        sk,
        withCount: withCount.height,
        without: without.height,
      });
      expect(withCount.height, `${width}x${height} ${sk ? 'sk' : 'en'}`).toBeCloseTo(
        without.height,
        0,
      );
      await page.context().close();
    }
});

test('after a game: a place "not back yet" (its words under the frame) keeps the 4 places in one row (320x568, 390x844, EN/SK)', async ({
  browser,
}) => {
  for (const { width, height } of [DEVICE.smallPhone, DEVICE.phone])
    for (const sk of [false, true]) {
      const page = await duoPage(browser, { viewport: { width, height } });
      const show = await waitingRoom(page, { n: 3, sk });
      await show(3, [2, 3]);
      await expect(page.locator('.seat-place[data-not-back]')).toHaveCount(2);
      const p = await probe(page);
      expect(p.oneRow, `${width}x${height} ${sk ? 'sk' : 'en'}`).toBe(true);
      // SCRUM-457 (AC11): with Pictures and Cards the smallest phone may scroll a little: rv-app
      // note on assertion 9: pinned as an upper bound (measured 35/27 px EN/SK Chromium, 36/42
      // px Firefox, + 8 px); Start reachable.
      if (width === DEVICE.smallPhone.width) {
        expect(p.scrollY, `${width}x${height} ${sk ? 'sk' : 'en'} page scroll`).toBeLessThanOrEqual(
          50,
        );
        await page.locator('.duo-room-start').scrollIntoViewIfNeeded();
        await expect(page.locator('.duo-room-start')).toBeInViewport({ ratio: 0.98 });
      } else expect(p.scrollY).toBe(0);
      await page.context().close();
    }
});
