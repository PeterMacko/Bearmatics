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
// scroll except on the two smallest windows (320x568, 568x320: a few px, measured and printed).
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
};
/** The two smallest windows may scroll a little (AC11: "the page may scroll on the smallest"). */
const MAY_SCROLL = new Set(['320x568', '568x320']);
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
    return {
      y: d.scrollHeight - d.clientHeight,
      x: d.scrollWidth - d.clientWidth,
      cut,
      minTarget: targets.length ? Math.min(...targets) : null,
      startBottom: start ? Math.round(start.bottom) : null,
      vh: d.clientHeight,
    };
  });

async function check(page: Page, where: string, mayScroll: boolean, big: boolean) {
  if (NEGATIVE) await page.addStyleTag({ content: NEGATIVE_CSS[NEGATIVE] });
  await page.waitForTimeout(250);
  const m = await roomFit(page);
  expect(m.x, `${where}: sideways`).toBe(0);
  expect(m.cut, `${where}: text cut off`).toEqual([]);
  if (m.minTarget !== null) expect(m.minTarget, `${where}: targets`).toBeGreaterThanOrEqual(48);
  if (!big && !mayScroll) expect(m.y, `${where}: page scroll`).toBeLessThanOrEqual(1);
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
              // The race waiting room had no scroll on main at 568x320 either: the same rule.
              size === '320x568',
              big,
            );
          }
        await c2.close();
        console.log(`FIT ${JSON.stringify(row)}`);
      }
  });
