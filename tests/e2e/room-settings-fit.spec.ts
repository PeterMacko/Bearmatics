import { expect, test, type Page } from '@playwright/test';
import { ALL_DEVICES } from './support/devices';
import { MOCK_ROOMS, mockRooms, mockSnap, openHub } from './support/duo';
import { mockSignedOut } from './support/mockApi';
import { signedIn } from './support/pexeso';
import { mockRace, openRaceHub, raceSnap } from './support/race';

// SCRUM-457 AC11: the Pexeso waiting room with Pictures + Cards (creator) or the read-only line
// with the card back (others), 1, 2 and 4 players, at every defined device (mocked rooms server,
// any state at once), EN signed in (a 12-character nickname in the bar) and SK signed out:
// nothing sideways, no text cut off, every choice and Start >= 48 px, Start reachable; no page
// scroll except on the smallest landscape phone (568x320: 8 px measured, printed; Start on screen).
// 200% text (320x568, 390x844, 1280x520): usable (nothing sideways, Start reachable, >= 48 px).
// The race waiting room (same block) is checked the same way. Each line prints `FIT {...}`.
// Negative controls (injected CSS, ROOM_NEGATIVE=scroll|target|cut|side) prove the checks fail.

test.describe.configure({ timeout: 240_000 });

const NEGATIVE = process.env.ROOM_NEGATIVE ?? '';
const NEGATIVE_CSS: Record<string, string> = {
  scroll: '.room-settings { margin-bottom: 600px !important; }',
  target: '.room-settings label { min-height: 0 !important; height: 30px !important; }',
  cut: '.room-settings label > span, .card-set-name { white-space: nowrap !important; overflow: hidden !important; max-width: 12px !important; display: block !important; }',
  side: '.room-settings { width: 2000px !important; }',
  // rv-app #2: a narrow pill wraps the line to 3+ lines; the back moved out of the pill.
  lines:
    '.room-settings-read { max-width: 150px !important; } .room-settings-part { white-space: normal !important; }',
  back: '.room-settings-back { position: relative !important; left: -60px !important; }',
};
/** The smallest landscape phone may scroll a little (AC11: "the page may scroll on the smallest"). */
const MAY_SCROLL = new Set(['568x320']);
const BIG = new Set(['320x568', '390x844', '1280x520']);
const seatsOf = (n: number) =>
  [1, 2, 3, 4]
    .slice(0, n)
    .map((seat) => ({ seat, look: null, presence: 'here', pairs: 0, ready: true }));

async function setUp(page: Page, sk: boolean) {
  await page.context().addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
  if (sk) await mockSignedOut(page, '401');
  else await signedIn(page);
}

/** The waiting room's numbers (page scroll, sideways, cut text, small targets, Start). */
const roomFit = (page: Page) =>
  page.evaluate(() => {
    const d = document.documentElement;
    const cut: string[] = [];
    for (const e of document.querySelectorAll<HTMLElement>(
      '.room-settings label > span, .room-settings .card-set-name, .room-settings-line, .duo-room-start',
    )) {
      const r = e.getBoundingClientRect();
      if (r.right > d.clientWidth + 1 || r.left < -1) cut.push(`outside ${e.className}`);
      if (e.scrollWidth > e.clientWidth + 1) cut.push(`clipped ${e.className || e.tagName}`);
    }
    const targets = [
      ...document.querySelectorAll<HTMLElement>('.room-settings label, .duo-room-start'),
    ].map((e) => Math.min(e.offsetWidth, e.offsetHeight));
    const start = document.querySelector('.duo-room-start')?.getBoundingClientRect();
    // SCRUM-457 rv-app #2: the others' read-only line: its text lines (Range rects by top), and
    // whether the card back lies inside the bordered pill.
    const line = document.querySelector('.room-settings-line');
    let readLines: number | null = null;
    let backInside: boolean | null = null;
    if (line) {
      const range = document.createRange();
      range.selectNodeContents(line);
      const tops = [...range.getClientRects()]
        .filter((r) => r.width > 0)
        .map((r) => Math.round(r.top + r.height / 2));
      readLines = tops.filter((t, i) => tops.findIndex((u) => Math.abs(u - t) <= 4) === i).length;
      const read = document.querySelector<HTMLElement>('.room-settings-read');
      const back = document.querySelector('.room-settings-back')?.getBoundingClientRect();
      const pillEl =
        read && parseFloat(getComputedStyle(read).borderTopWidth) > 0
          ? read
          : (line as HTMLElement);
      const pill = pillEl.getBoundingClientRect();
      if (back)
        backInside =
          back.left >= pill.left &&
          back.right <= pill.right &&
          back.top >= pill.top &&
          back.bottom <= pill.bottom;
    }
    // rv-app #3: the smallest option text (px: the options' own text and the set names; the small
    // "pictures" word under the number is the app-wide session-options style) and place rows.
    const fonts = [
      ...document.querySelectorAll<HTMLElement>(
        '.room-settings-edit label > span, .room-settings-edit .card-set-name',
      ),
    ]
      .filter((e) => e.textContent?.trim())
      .map((e) => parseFloat(getComputedStyle(e).fontSize));
    const placeTops = [...document.querySelectorAll('.seat-place')].map((e) =>
      Math.round(e.getBoundingClientRect().top),
    );
    return {
      y: d.scrollHeight - d.clientHeight,
      x: d.scrollWidth - d.clientWidth,
      cut,
      minTarget: targets.length ? Math.min(...targets) : null,
      startBottom: start ? Math.round(start.bottom) : null,
      vh: d.clientHeight,
      readLines,
      backInside,
      minFont: fonts.length ? Math.min(...fonts) : null,
      placeRows: new Set(placeTops).size,
    };
  });

/** The sizes where the Pexeso joiner's line must be one line at 100% (rv-app #2, measured). */
const ONE_LINE = new Set(['320x568', '390x844']);

async function check(
  page: Page,
  where: string,
  mayScroll: boolean,
  big: boolean,
  o: { size?: string; pexeso?: 'creator' | 'joiner' } = {},
) {
  if (NEGATIVE) await page.addStyleTag({ content: NEGATIVE_CSS[NEGATIVE] });
  await page.waitForTimeout(250);
  const m = await roomFit(page);
  expect(m.x, `${where}: sideways`).toBe(0);
  expect(m.cut, `${where}: text cut off`).toEqual([]);
  if (m.minTarget !== null) expect(m.minTarget, `${where}: targets`).toBeGreaterThanOrEqual(48);
  if (!big && !mayScroll) expect(m.y, `${where}: page scroll`).toBeLessThanOrEqual(1);
  // SCRUM-457 rv-app #2: the joiner's line is at most 2 lines (a wrap only at " · "), one line on
  // the defined phones at 100%, and the card back is inside its pill.
  if (o.pexeso === 'joiner') {
    expect.soft(m.readLines, `${where}: read-only line lines`).toBeLessThanOrEqual(2);
    if (!big && ONE_LINE.has(o.size ?? ''))
      expect.soft(m.readLines, `${where}: read-only line on one line`).toBe(1);
    expect.soft(m.backInside, `${where}: card back inside the pill`).toBe(true);
  }
  // rv-app #3: the joiner's places stay in one row at 568x320 (one column, no choices beside);
  // the creator's option text there is >= 13.6 px (0.85rem, as on every other size).
  if (o.pexeso === 'joiner' && !big && o.size === '568x320')
    expect.soft(m.placeRows, `${where}: places in one row`).toBe(1);
  if (o.pexeso === 'creator' && !big)
    expect.soft(m.minFont, `${where}: option text px`).toBeGreaterThanOrEqual(13.6);
  const start = page.locator('.duo-room-start');
  if (await start.count()) {
    await start.scrollIntoViewIfNeeded();
    await expect(start, `${where}: Start reachable`).toBeInViewport({ ratio: 0.98 });
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  return m;
}

for (const d of ALL_DEVICES)
  test(`Pexeso and race waiting rooms fit: ${d.name} ${d.width}x${d.height}`, async ({
    browser,
  }, info) => {
    const size = `${d.width}x${d.height}`;
    for (const sk of [false, true])
      for (const big of BIG.has(size) ? [false, true] : [false]) {
        const tag = `${size} ${sk ? 'SK signed out' : 'EN signed in'}${big ? ' 200%' : ''}`;
        const row: Record<string, unknown> = { engine: info.project.name, d: size, sk, big };
        const ctx = await browser.newContext({ viewport: { width: d.width, height: d.height } });
        const page = await ctx.newPage();
        await setUp(page, sk);
        const r = await mockRooms(page);
        await page.goto(`/?rooms=${encodeURIComponent(MOCK_ROOMS)}${sk ? '&lang=sk' : ''}`);
        if (big) await page.addStyleTag({ content: 'html{font-size:200% !important}' });
        await openHub(page, { rooms: MOCK_ROOMS, sk, goto: false });
        await page.locator('.duo-start-private').click();
        await page.locator('.duo-waiting').waitFor();
        for (const you of [1, 2])
          for (const n of you === 1 ? [1, 2, 4] : [2, 4]) {
            await r.state(
              mockSnap(15, {
                phase: 'waiting',
                board: [],
                open: [],
                you,
                set: 'pokemon',
                seats: seatsOf(n),
              }),
            );
            await expect(page.locator('.seat-place:not([data-empty])')).toHaveCount(n);
            await expect(
              page.locator(you === 1 ? '.room-settings-edit' : '.room-settings-read'),
            ).toBeVisible();
            row[`pexeso_${you === 1 ? 'creator' : 'joiner'}_${n}`] = await check(
              page,
              `${tag} Pexeso ${you === 1 ? 'creator' : 'joiner'} ${n} players`,
              MAY_SCROLL.has(size),
              big,
              { size, pexeso: you === 1 ? 'creator' : 'joiner' },
            );
          }
        await ctx.close();
        const c2 = await browser.newContext({ viewport: { width: d.width, height: d.height } });
        const p2 = await c2.newPage();
        await setUp(p2, sk);
        const m = await mockRace(p2);
        await p2.goto(`/?rooms=${encodeURIComponent(MOCK_ROOMS)}${sk ? '&lang=sk' : ''}`);
        if (big) await p2.addStyleTag({ content: 'html{font-size:200% !important}' });
        await openRaceHub(p2, { goto: false, sk });
        await p2.locator('.duo-start-private').click();
        await p2.locator('.duo-waiting').waitFor();
        for (const you of [1, 2])
          for (const n of you === 1 ? [1, 2, 4] : [2, 4]) {
            await m.state(
              raceSnap({
                you,
                level: 12,
                seats: [1, 2, 3, 4].slice(0, n).map((seat) => ({ seat: seat as 1 | 2 | 3 | 4 })),
              }),
            );
            await expect(p2.locator('.seat-place:not([data-empty])')).toHaveCount(n);
            row[`race_${you === 1 ? 'creator' : 'joiner'}_${n}`] = await check(
              p2,
              `${tag} race ${you === 1 ? 'creator' : 'joiner'} ${n} players`,
              // The race waiting room (unchanged look) never scrolls at 100%.
              false,
              big,
            );
          }
        await c2.close();
        console.log(`FIT ${JSON.stringify(row)}`);
      }
  });
