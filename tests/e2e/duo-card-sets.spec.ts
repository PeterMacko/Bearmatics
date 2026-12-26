import { expect, test, type Page } from '@playwright/test';
import { copy } from '../../src/i18n';
import { CARD_SET_KEY } from '../../src/logic/cardSet';
import { PEXESO_SETS, SET_PICTURES, type PexesoPicture } from '../../src/logic/pexeso';
import {
  chooseSettings,
  duoPage,
  joinGame,
  pressStart,
  mockRooms,
  MOCK_ROOMS,
  onTurn,
  openHub,
  playToEnd,
  startGame,
  tap,
} from './support/duo';
import { expectNoImageHit, signedIn, signedOut } from './support/pexeso';
import { SETTLE_WAIT_MS } from './support/timing';

// SCRUM-391 (feature SCRUM-386): Pexeso with a friend - the room's card set on both boards
// (local rooms server from the developer config). SCRUM-457: the Cards choice moved from the hub
// to the creator's waiting room (the room starts with this device's remembered set).
// Set-agnostic: the second set is PEXESO_SETS[1]; cards are identified by the face wrapper's
// data-set / data-picture and by accessible names, backs by comparing with the hub tile's back
// (whatever PexesoBack draws: a file or a placeholder).

test.describe.configure({ timeout: 120_000 });

const SECOND = PEXESO_SETS[1];
const stored = (page: Page) => page.evaluate((key) => localStorage.getItem(key), CARD_SET_KEY);
const faces = (page: Page) =>
  page.locator('.pexeso-card .pexeso-face').evaluateAll((els) =>
    els.map((e) => ({
      set: e.getAttribute('data-set'),
      picture: e.getAttribute('data-picture'),
    })),
  );
/** The back a set's waiting-room tile shows (the same component the board uses). */
const tileBack = (page: Page, set: string) =>
  page.locator(`.room-settings .card-set[data-set="${set}"] .pexeso-face`).innerHTML();
const downBacks = (page: Page) =>
  page
    .locator('.pexeso-card[data-state="down"] .pexeso-face')
    .evaluateAll((els) => [...new Set(els.map((e) => e.innerHTML))]);

test('the creator picks the second set: both boards show its backs and faces, Play again keeps it; the joiner keeps its own choice', async ({
  browser,
}) => {
  const a = await duoPage(browser);
  const b = await duoPage(browser);
  // The joiner remembered Classic on its device.
  await openHub(b);
  await b.evaluate((key) => localStorage.setItem(key, JSON.stringify('classic')), CARD_SET_KEY);
  await openHub(a);
  const code = await startGame(a);
  // SCRUM-457: the creator picks the second set in the waiting room (remembered on its device).
  await chooseSettings(a, { set: SECOND });
  expect(await stored(a)).toBe(JSON.stringify(SECOND));
  const back = await tileBack(a, SECOND);
  const classicBack = await tileBack(a, 'classic');
  expect(back).not.toBe(classicBack);
  await openHub(b);
  await joinGame(b, code);
  await expect(b.locator('.room-settings-back')).toHaveAttribute('data-set', SECOND);
  await pressStart(a, 2, [a, b]);
  for (const p of [a, b]) {
    await expect(p.locator('.duo-practice')).toBeVisible();
    await expect(p.locator('.pexeso-card')).toHaveCount(12);
    expect(await faces(p)).toEqual(Array(12).fill({ set: SECOND, picture: null }));
    expect(await downBacks(p)).toEqual([back]);
  }
  await a.waitForTimeout(SETTLE_WAIT_MS);
  // A face turned on A shows on B too: a picture of the second set, named by its name.
  await tap(a, 0);
  await expect(b.locator('.pexeso-card').first()).not.toHaveAttribute('data-state', 'down');
  for (const p of [a, b]) {
    const picture = (await faces(p))[0].picture as PexesoPicture;
    expect(SET_PICTURES[SECOND]).toContain(picture);
    await expect(p.locator('.pexeso-card').first()).toHaveAccessibleName(
      `Card 1, ${copy.en.pexeso.names[picture]}`,
    );
  }
  // A finishes the turn (playToEnd starts at a turn with no card open).
  await tap(a, 1);
  await a.waitForTimeout(1700);
  await playToEnd([a, b]);
  for (const p of [a, b]) await expect(p.locator('.summary')).toBeVisible();
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await a.getByRole('button', { name: 'Play again' }).click();
  await b.getByRole('button', { name: 'Play again' }).click();
  // SCRUM-434: both back in the waiting room; the creator starts the new board.
  await expect(b.locator('.duo-waiting')).toBeVisible();
  await pressStart(a, 2, [a, b]);
  for (const p of [a, b]) {
    await expect(p.locator('.pexeso-card')).toHaveCount(12);
    await expect.poll(() => faces(p)).toEqual(Array(12).fill({ set: SECOND, picture: null }));
    expect(await downBacks(p)).toEqual([back]);
  }
  // The new board's pictures are the same set.
  const first = (await onTurn([a, b]))!;
  const other = first === a ? b : a;
  await first.waitForTimeout(SETTLE_WAIT_MS);
  await tap(first, 5);
  await expect(other.locator('.pexeso-card').nth(5)).not.toHaveAttribute('data-state', 'down');
  expect(SET_PICTURES[SECOND]).toContain((await faces(other))[5].picture);
  // Nothing about the room's set reached the joiner's own choice.
  expect(await stored(b)).toBe(JSON.stringify('classic'));
  expect(await stored(a)).toBe(JSON.stringify(SECOND));
});

test('SCRUM-472: a room of the second set deals from all 60 characters: a new one shows on both boards', async ({
  browser,
}) => {
  const a = await duoPage(browser);
  const b = await duoPage(browser);
  await openHub(a, { size: 15, set: SECOND });
  const code = await startGame(a);
  await openHub(b);
  await joinGame(b, code);
  await pressStart(a, 2, [a, b]);
  await a.waitForTimeout(SETTLE_WAIT_MS);
  // Until SCRUM-472 the set had only the first 15 pictures. 15 of 60 are dealt, so nearly every
  // card shows a newer one (all 15 old ones: 1 in 5 x 10^13 boards).
  const older = SET_PICTURES[SECOND].slice(0, 15);
  let found: PexesoPicture | null = null;
  for (let i = 0; i < 29 && !found; i += 2) {
    const p = (await onTurn([a, b]))!;
    const other = p === a ? b : a;
    for (const card of [i, i + 1]) {
      await tap(p, card);
      await expect(other.locator('.pexeso-card').nth(card)).not.toHaveAttribute(
        'data-state',
        'down',
      );
      const [mine, theirs] = [(await faces(p))[card], (await faces(other))[card]];
      expect(theirs).toEqual(mine);
      const picture = mine.picture as PexesoPicture;
      expect(SET_PICTURES[SECOND]).toContain(picture);
      if (older.includes(picture)) continue;
      found = picture;
      await expect(other.locator('.pexeso-card').nth(card)).toHaveAccessibleName(
        new RegExp(copy.en.pexeso.names[picture]),
      );
      break;
    }
    if (!found) await p.waitForTimeout(1700);
  }
  expect(found, 'a character that is not one of the first 15').not.toBeNull();
});

test('a Classic room: both boards show the Classic back and pictures; Start sends the set in the address', async ({
  browser,
}) => {
  const page = await duoPage(browser);
  const rooms = await mockRooms(page);
  await page.goto(`/?rooms=${encodeURIComponent(MOCK_ROOMS)}`);
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify('classic')), CARD_SET_KEY);
  await openHub(page, { rooms: MOCK_ROOMS, goto: false, size: 10 });
  await page.locator('.duo-start').click();
  await expect(page.locator('.duo-tile').first()).toBeVisible();
  const back = await tileBack(page, 'classic');
  const url = new URL(rooms.url());
  expect(url.searchParams.get('set')).toBe('classic');
  expect(url.searchParams.get('size')).toBe('10');
  rooms.state({
    code: '3061',
    size: 10,
    set: 'classic',
    phase: 'playing',
    you: 1,
    board: Array.from({ length: 20 }, (_, i) => (i === 3 ? { p: 'apple', found: false } : null)),
    open: [3],
    closing: false,
    turn: 1,
    scores: [0, 0],
    again: [false, false],
    result: null,
    friend: 'here',
  });
  await expect(page.locator('.pexeso-card')).toHaveCount(20);
  expect(await downBacks(page)).toEqual([back]);
  expect((await faces(page))[3]).toEqual({ set: 'classic', picture: 'apple' });
  await expect(page.locator('.pexeso-card').nth(3)).toHaveAccessibleName('Card 4, apple');
});

test('long press on the second set: a finger on a waiting-room tile or on a duo card (face down and up) hits the label or button, never an image', async ({
  browser,
}) => {
  const page = await duoPage(browser);
  const rooms = await mockRooms(page);
  await openHub(page, { rooms: MOCK_ROOMS, set: SECOND });
  await page.locator('.duo-start').click();
  await expect(page.locator('.duo-tile').first()).toBeVisible();
  // SCRUM-457: the tiles are in the creator's waiting room now.
  for (const set of PEXESO_SETS)
    await expectNoImageHit(
      page.locator(`.room-settings .card-set[data-set="${set}"] .card-set-back`),
      '.card-set',
      `waiting-room tile ${set}`,
    );
  const picture = SET_PICTURES[SECOND][0];
  rooms.state({
    code: '3061',
    size: 6,
    set: SECOND,
    phase: 'playing',
    you: 1,
    board: Array.from({ length: 12 }, (_, i) => (i === 3 ? { p: picture, found: false } : null)),
    open: [3],
    closing: false,
    turn: 1,
    scores: [0, 0],
    again: [false, false],
    result: null,
    friend: 'here',
  });
  const card = (i: number) => page.locator('.pexeso-card').nth(i);
  await expect(card(3).locator('.pexeso-face')).toHaveAttribute('data-picture', picture);
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await expectNoImageHit(card(0), '.pexeso-card', 'face-down duo card');
  await expectNoImageHit(card(3), '.pexeso-card', 'face-up duo card');
});

for (const sk of [false, true])
  test(`keyboard (${sk ? 'sk' : 'en'}): in the waiting room Tab reaches the Cards radios after the picture count, arrows switch the set (the server's value), names and group are announced`, async ({
    browser,
  }) => {
    const page = await duoPage(browser);
    await openHub(page, { sk });
    await startGame(page);
    const t = copy[sk ? 'sk' : 'en'];
    const group = page.getByRole('group', { name: t.pexeso.cardSets, exact: true });
    await expect(group).toBeVisible();
    await expect(group.getByRole('radio')).toHaveCount(PEXESO_SETS.length);
    for (const set of PEXESO_SETS)
      await expect(
        group.getByRole('radio', { name: t.pexeso.setNames[set], exact: true }),
      ).toHaveAttribute('value', set);
    // From the checked picture count, Tab moves into the Cards group (to its checked radio).
    await page.locator('.room-settings .duo-sizes input:checked').focus();
    await page.keyboard.press('Tab');
    const classic = group.getByRole('radio', { name: t.pexeso.setNames.classic, exact: true });
    await expect(classic).toBeFocused();
    await expect(classic).toBeChecked();
    await page.keyboard.press('ArrowRight');
    const second = group.getByRole('radio', { name: t.pexeso.setNames[SECOND], exact: true });
    // SCRUM-457: checked when the server's settings come (focus goes with it).
    await expect(second).toBeChecked();
    await expect(second).toBeFocused();
    expect(await stored(page)).toBe(JSON.stringify(SECOND));
    await page.waitForTimeout(600); // the 500 ms gap between two changes
    await page.keyboard.press('ArrowLeft');
    await expect(classic).toBeChecked();
    await page.waitForTimeout(600);
    await page.keyboard.press('ArrowDown');
    await expect(second).toBeChecked();
    // The focus ring is on the tile (visible), and the next Tab reaches Start.
    const ring = await page
      .locator(`.room-settings .card-set[data-set="${SECOND}"]`)
      .evaluate((e) => getComputedStyle(e).outlineStyle);
    expect(ring).not.toBe('none');
    await page.keyboard.press('Tab');
    await expect(page.locator('.duo-room-start')).toBeFocused();
  });

// AC 9: the hub at the defined sizes, 100% and 200% text, SK and EN, signed in and out:
// nothing outside the window or overlapping, no text cut off, Start reachable; at 100% text no
// page scroll at all (Start and Join in view). SCRUM-457: no Pictures or Cards on the hub (the
// waiting room's fit: room-settings-fit.spec.ts).
const SIZES = [
  [320, 568],
  [360, 640],
  [390, 844],
  [568, 320],
  [844, 390],
  [1280, 800],
];
for (const sk of [false, true])
  test(`hub fit without Pictures and Cards (${sk ? 'sk' : 'en'}): defined sizes, 100% and 200% text, signed in and out`, async ({
    browser,
  }) => {
    test.setTimeout(300_000);
    for (const account of ['in', 'out'] as const)
      for (const [w, h] of SIZES)
        for (const big of [false, true]) {
          const where = `${w}x${h} ${big ? 200 : 100}% signed ${account}`;
          const context = await browser.newContext({
            viewport: { width: w, height: h },
            hasTouch: true,
          });
          await context.addInitScript(() =>
            localStorage.setItem('bearmatics-logic-demo-seen', '1'),
          );
          const page = await context.newPage();
          await (account === 'in' ? signedIn(page) : signedOut(page));
          await mockRooms(page);
          await page.goto(`/?rooms=${encodeURIComponent(MOCK_ROOMS)}${sk ? '&lang=sk' : ''}`);
          if (big) await page.addStyleTag({ content: 'html{font-size:200% !important}' });
          await openHub(page, { rooms: MOCK_ROOMS, sk, goto: false });
          await page.waitForTimeout(300);
          const m = await page.evaluate(() => {
            const d = document.documentElement;
            const box = (s: string) => {
              const e = document.querySelector(s);
              if (!e) return null;
              const r = e.getBoundingClientRect();
              return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
            };
            const parts = ['.duo-hub h2', '.duo-start', '.duo-join']
              .concat(document.querySelector('.duo-points-note') ? ['.duo-points-note'] : [])
              .concat(['.app-bar']);
            const boxes = parts.map((s) => [s, box(s)!] as const);
            const overlaps: string[] = [];
            for (let i = 0; i < boxes.length; i++)
              for (let j = i + 1; j < boxes.length; j++) {
                const [na, a] = boxes[i];
                const [nb, b] = boxes[j];
                if (
                  a.left < b.right - 1 &&
                  b.left < a.right - 1 &&
                  a.top < b.bottom - 1 &&
                  b.top < a.bottom - 1
                )
                  overlaps.push(`${na} / ${nb}`);
              }
            // Text cut off or outside the window (screen-reader-only legends excluded).
            const cut: string[] = [];
            for (const e of document.querySelectorAll<HTMLElement>(
              '.duo-hub h2, .duo-hub label, .duo-hub button, .card-set-name, .duo-hub legend',
            )) {
              // a legend moved off screen for small windows (still read by screen readers)
              if (e.matches('legend') && getComputedStyle(e).clipPath !== 'none') continue;
              const r = e.getBoundingClientRect();
              if (r.right > d.clientWidth + 1 || r.left < -1) cut.push(`outside ${e.className}`);
              if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible')
                cut.push(`clipped ${e.className}`);
            }
            return {
              overlaps,
              cut,
              choices: document.querySelectorAll('.duo-hub fieldset, .duo-hub input[type=radio]')
                .length,
              x: d.scrollWidth - d.clientWidth,
              y: d.scrollHeight - d.clientHeight,
            };
          });
          expect(m.overlaps, `${where} overlaps`).toEqual([]);
          expect(m.cut, `${where} text cut`).toEqual([]);
          expect(m.choices, `${where} no Pictures or Cards`).toBe(0);
          expect(m.x, `${where} side scroll`).toBe(0);
          if (!big) {
            expect(m.y, `${where} page scroll`).toBe(0);
            await expect(page.locator('.duo-start'), where).toBeInViewport({ ratio: 1 });
            await expect(page.locator('.duo-join'), where).toBeInViewport({ ratio: 1 });
          }
          // Start is reachable (scrolled to at 200%) and still works as a button.
          // (ratio 0.98: at 200% text Chromium leaves a sub-pixel of the 70 px button below)
          await page.locator('.duo-start').scrollIntoViewIfNeeded();
          await expect(page.locator('.duo-start'), where).toBeInViewport({ ratio: 0.98 });
          await context.close();
        }
  });
