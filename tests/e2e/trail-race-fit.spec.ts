import { expect, test, type Page } from '@playwright/test';
import { ALL_DEVICES, DEVICE, type Device } from './support/devices';
import { MOCK_ROOMS, mockRooms, mockSnap, openHub } from './support/duo';
import { bigText } from './support/layout';
import { mockSignedOut } from './support/mockApi';
import { skipTrailDemo, startTrail } from './support/numberTrail';
import { signedIn } from './support/pexeso';
import { mockRace, openRaceHub, raceSnap, snakePuzzle } from './support/race';

// SCRUM-448 AC12: the race screens fit the defined devices (mocked rooms server, any state at
// once). Race screen with 4 bears (one finished) and the clock: 6×6 and 4×4 boards keep the
// one-player cell size, no page scroll, nothing sideways, the clock, the bears and Start again
// on screen and >= 48 px, the bears beside the board on short landscape phones. The race waiting
// room (1, 2, 4 players) adds no page scroll where the Pexeso one has none. EN signed in (a
// 12-character nickname in the bar), SK signed out. 200% text (320x568, 390x844, 1280x520):
// usable (nothing sideways, squares and buttons >= 48 px; the page may scroll).
// SCRUM-449 (rv-app #2): the frozen race (6×6, 4 players, my seat finished) on every defined
// device, EN and SK: no page scroll, "Waiting for the others…", the stopped clock, the bears and
// the board on screen (RACE_NEGATIVE=mytime shows the separate "Your time" row again: 320x568
// scrolls 47 px and fails).
// Negative controls (injected CSS, RACE_NEGATIVE=scroll|cell|side|mytime) prove the checks fail.

test.describe.configure({ timeout: 120_000 });

const NEGATIVE = process.env.RACE_NEGATIVE ?? '';
const NEGATIVE_CSS: Record<string, string> = {
  scroll: '.race-side { margin-bottom: 400px !important; }',
  cell: '.race-practice .trail-square { width: 40px !important; height: 40px !important; }',
  side: '.race-side { display: none !important; }',
  // SCRUM-449 (rv-app #2): the frozen view's "Your time" row shown again (as before the fix).
  mytime:
    '.race-side > .race-my-time { position: static !important; width: auto !important; height: auto !important; clip-path: none !important; }',
};
/** SCOPE AC12's devices: 320x568, 390x844, 568x320, the unfolded foldable, desktop. */
const SCOPE_DEVICES = new Set(['320x568', '390x844', '568x320', '884x1004', '1366x900']);
const SHORT_LANDSCAPE = (d: Device) => d.height <= 500 && d.width <= 950 && d.width >= 480;
const solving = { state: 'solving', ms: null };
const seats4 = [1, 2, 3, 4].map((seat) => ({ seat: seat as 1 | 2 | 3 | 4 }));

const scrollY = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
  );

async function setUp(page: Page, sk: boolean) {
  await page.context().addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
  await skipTrailDemo(page);
  if (sk) await mockSignedOut(page, '401');
  else await signedIn(page);
}

/** The race screen's numbers: page scroll, square size, where the parts are, target sizes. */
const raceFit = (page: Page) =>
  page.evaluate(() => {
    const box = (s: string) => document.querySelector(s)?.getBoundingClientRect() ?? null;
    const board = box('.trail-board')!;
    const bears = box('.race-bears')!;
    const visible = (r: DOMRect | null) =>
      !!r && r.width > 0 && r.top >= 0 && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1;
    const targets = [
      ...document.querySelectorAll<HTMLElement>('.race-clock-button, .trail-start-again'),
    ];
    return {
      scroll: document.documentElement.scrollHeight - document.documentElement.clientHeight,
      xScroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      cell: document.querySelector<HTMLElement>('.trail-square')!.offsetWidth,
      bearsBeside: bears.left >= board.right - 1,
      bearsVisible: visible(bears),
      clockVisible: visible(box('.race-clock')),
      startVisible: visible(box('.trail-start-again')),
      minTarget: Math.min(...targets.map((t) => Math.min(t.offsetWidth, t.offsetHeight))),
    };
  });

/** One-player Number trail's square size at this window (level 3 = 6×6, level 1 = 4×4). */
async function onePlayerCell(page: Page, shown: 1 | 3) {
  // Leave the mocked room first: a stored room code would come back on load.
  await page.evaluate(() => sessionStorage.clear());
  await page.goto('/');
  await startTrail(page, shown);
  await page.waitForTimeout(300);
  return page
    .locator('.trail-square')
    .first()
    .evaluate((e) => (e as HTMLElement).offsetWidth);
}

async function showRace(page: Page, size: 4 | 6, sk: boolean, frozen = false) {
  const m = await mockRace(page);
  if (page.url().startsWith('http')) await page.evaluate(() => sessionStorage.clear());
  await page.goto(`/?rooms=${encodeURIComponent(MOCK_ROOMS)}${sk ? '&lang=sk' : ''}`);
  await openRaceHub(page, { goto: false, sk });
  await page.locator('.duo-start-private').click();
  await page.locator('.duo-waiting').waitFor();
  const p = snakePuzzle(size);
  // SCRUM-449 (rv-app #2): frozen = my seat finished (my solved trail, the stopped clock).
  const mine = frozen ? { state: 'finished', ms: 83_000 } : solving;
  await m.state(
    raceSnap({
      phase: 'playing',
      level: size === 6 ? 11 : 9,
      limitMs: size === 6 ? 360_000 : 180_000,
      goAt: Date.now() - 83_000,
      puzzle: { size, clues: p.clues, walls: [] },
      mine: frozen ? p.line : null,
      seats: seats4.map((s) => ({
        ...s,
        race: s.seat === 2 ? { state: 'finished', ms: 61_000 } : s.seat === 1 ? mine : solving,
      })),
    }),
    { k: 'go' },
  );
  await expect(page.locator('.trail-board')).toBeVisible();
  if (frozen) await expect(page.locator('.race-practice[data-finished]')).toBeVisible();
  if (NEGATIVE) await page.addStyleTag({ content: NEGATIVE_CSS[NEGATIVE] });
  await page.waitForTimeout(600);
}

for (const d of ALL_DEVICES)
  for (const sk of [false, true])
    test(`race screen fits: ${d.name} ${d.width}x${d.height} ${sk ? 'SK signed out' : 'EN signed in'}`, async ({
      browser,
    }, info) => {
      const ctx = await browser.newContext({ viewport: { width: d.width, height: d.height } });
      const page = await ctx.newPage();
      await setUp(page, sk);
      const row: Record<string, unknown> = { engine: info.project.name, d: d.name, sk };
      for (const size of [6, 4] as const) {
        await showRace(page, size, sk);
        const fit = await raceFit(page);
        const one = await onePlayerCell(page, size === 6 ? 3 : 1);
        row[`race${size}`] = { ...fit, one };
        expect(fit.scroll, `page scroll ${size}x${size}`).toBeLessThanOrEqual(1);
        expect(fit.xScroll, `sideways ${size}x${size}`).toBe(0);
        // AC12: on the scope's devices the race square is at least one-player's. On the other
        // defined short-wide windows (884x600, 1280x520) the 48 px clock row costs a few px
        // (>= 85% there, measured 86-95%, reported); every square stays >= 48 px.
        if (SCOPE_DEVICES.has(`${d.width}x${d.height}`))
          expect(fit.cell, `cell >= one-player's (${size}x${size})`).toBeGreaterThanOrEqual(one);
        else
          expect(fit.cell, `cell ~ one-player's (${size}x${size})`).toBeGreaterThanOrEqual(
            Math.max(48, Math.floor(one * 0.85)),
          );
        expect(fit.bearsVisible && fit.clockVisible && fit.startVisible).toBe(true);
        expect(fit.minTarget).toBeGreaterThanOrEqual(48);
        if (SHORT_LANDSCAPE(d)) expect(fit.bearsBeside, 'bears beside the board').toBe(true);
      }
      console.log(`FIT ${JSON.stringify(row)}`);
      await ctx.close();
    });

for (const d of ALL_DEVICES)
  test(`race waiting room adds no scroll where Pexeso's has none: ${d.name} ${d.width}x${d.height}`, async ({
    browser,
  }, info) => {
    const row: Record<string, unknown> = { engine: info.project.name, d: d.name, wait: true };
    for (const sk of [false, true]) {
      const ctx = await browser.newContext({ viewport: { width: d.width, height: d.height } });
      const page = await ctx.newPage();
      await setUp(page, sk);
      const m = await mockRace(page);
      await page.goto(`/?rooms=${encodeURIComponent(MOCK_ROOMS)}${sk ? '&lang=sk' : ''}`);
      await openRaceHub(page, { goto: false, sk });
      await page.locator('.duo-start-private').click();
      await page.locator('.duo-waiting').waitFor();
      const race: number[] = [];
      for (const n of [1, 2, 4]) {
        await m.state(raceSnap({ seats: seats4.slice(0, n) }));
        await expect(page.locator('.seat-place:not([data-empty])')).toHaveCount(n);
        if (NEGATIVE === 'scroll')
          await page.addStyleTag({ content: '.race-level { margin-bottom: 600px !important; }' });
        await page.waitForTimeout(250);
        race.push(await scrollY(page));
      }
      await ctx.close();
      const ctx2 = await browser.newContext({ viewport: { width: d.width, height: d.height } });
      const p2 = await ctx2.newPage();
      await setUp(p2, sk);
      const r = await mockRooms(p2);
      await openHub(p2, { rooms: MOCK_ROOMS, sk });
      await p2.locator('.duo-start-private').click();
      await p2.locator('.duo-waiting').waitFor();
      const pexeso: number[] = [];
      for (const n of [1, 2, 4]) {
        await r.state(
          mockSnap(6, {
            phase: 'waiting',
            board: [],
            open: [],
            seats: [1, 2, 3, 4]
              .slice(0, n)
              .map((seat) => ({ seat, look: null, presence: 'here', pairs: 0, ready: true })),
          }),
        );
        await expect(p2.locator('.seat-place:not([data-empty])')).toHaveCount(n);
        await p2.waitForTimeout(250);
        pexeso.push(await scrollY(p2));
      }
      await ctx2.close();
      row[sk ? 'sk' : 'en'] = { race, pexeso };
      race.forEach((v, i) => {
        if (pexeso[i] <= 1)
          expect(v, `${sk ? 'SK' : 'EN'} ${[1, 2, 4][i]} players`).toBeLessThanOrEqual(1);
      });
    }
    console.log(`FIT ${JSON.stringify(row)}`);
  });

for (const d of ALL_DEVICES)
  test(`frozen race 6x6, 4 players fits (SCRUM-449 rv-app #2): ${d.name} ${d.width}x${d.height}, EN signed in + SK signed out`, async ({
    browser,
  }, info) => {
    for (const sk of [false, true]) {
      const ctx = await browser.newContext({ viewport: { width: d.width, height: d.height } });
      const page = await ctx.newPage();
      await setUp(page, sk);
      await showRace(page, 6, sk, true);
      const fit = await frozenFit(page);
      console.log(
        `FIT ${JSON.stringify({ engine: info.project.name, d: d.name, sk, frozen: true, ...fit })}`,
      );
      expect(fit.scroll, 'page scroll (frozen 6x6, 4 players)').toBeLessThanOrEqual(1);
      expect(fit.xScroll, 'sideways').toBe(0);
      expect(fit.wait, '"Waiting for the others…" on screen').toBe(
        sk ? 'Čakáme na ostatných…' : 'Waiting for the others…',
      );
      expect(fit.waitVisible, '"Waiting for the others…" without scrolling').toBe(true);
      expect(fit.clock, 'the stopped clock shows my time').toBe('1:23');
      expect(fit.clockVisible && fit.bearsVisible && fit.boardVisible).toBe(true);
      // My time stays heard (the clock, and "Your time 1:23" for screen readers).
      expect(fit.myTime).toBe('1:23');
      await ctx.close();
    }
  });

/** The frozen race screen's numbers: page scroll and whether the wait line is on screen. */
const frozenFit = (page: Page) =>
  page.evaluate(() => {
    const box = (s: string) => document.querySelector(s)?.getBoundingClientRect() ?? null;
    const visible = (r: DOMRect | null) =>
      !!r &&
      r.width > 0 &&
      r.top >= 0 &&
      r.bottom <= document.documentElement.clientHeight + 1 &&
      r.right <= document.documentElement.clientWidth + 1;
    return {
      scroll: document.documentElement.scrollHeight - document.documentElement.clientHeight,
      xScroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      cell: document.querySelector<HTMLElement>('.trail-square')!.offsetWidth,
      wait: document.querySelector('#answer-feedback')?.textContent?.trim() ?? '',
      waitVisible: visible(box('#answer-feedback')),
      waitBottom: Math.round(box('#answer-feedback')?.bottom ?? -1),
      clock: document.querySelector('.race-clock-time')?.textContent ?? '',
      clockVisible: visible(box('.race-clock')),
      bearsVisible: visible(box('.race-bears')),
      boardVisible: visible(box('.trail-board')),
      myTime: document.querySelector('.race-my-time-value')?.textContent ?? '',
      myTimeShown: (box('.race-my-time')?.height ?? 0) > 2,
    };
  });

for (const d of [DEVICE.smallPhone, DEVICE.phone, DEVICE.wideShort])
  test(`200% text usable: race screen 6x6, ${d.width}x${d.height}, EN/SK signed in`, async ({
    browser,
  }, info) => {
    for (const sk of [false, true]) {
      const ctx = await browser.newContext({ viewport: { width: d.width, height: d.height } });
      const page = await ctx.newPage();
      await page
        .context()
        .addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
      await signedIn(page);
      await showRace(page, 6, sk);
      await bigText(page);
      await page.waitForTimeout(600);
      const fit = await raceFit(page);
      console.log(
        `FIT ${JSON.stringify({ engine: info.project.name, d: `${d.name} 200%`, sk, ...fit })}`,
      );
      expect(fit.xScroll).toBe(0);
      expect(fit.cell).toBeGreaterThanOrEqual(48);
      expect(fit.minTarget).toBeGreaterThanOrEqual(48);
      await ctx.close();
    }
  });
