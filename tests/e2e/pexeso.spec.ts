import { expect, test, type Page } from '@playwright/test';
import { ALL_DEVICES, DEVICE, type Device } from './support/devices';
import { startPexeso, tapCard, signedIn, signedOut } from './support/pexeso';

// SCRUM-324: Pexeso (memory game), Logic Levels 6-8, on the defined devices: the menu and the
// boards' fit (with negative controls for the fit check). Turns and whole games are in
// pexeso-play.spec.ts.

const LEVELS = [
  { level: 6, pairs: 6, portrait: '3x4', landscape: '4x3' },
  { level: 7, pairs: 10, portrait: '4x5', landscape: '5x4' },
  { level: 8, pairs: 15, portrait: '5x6', landscape: '6x5' },
] as const;

/** Fit numbers of the board. */
const boardFit = (page: Page) =>
  page.evaluate(() => {
    const d = document.documentElement;
    const cards = [...document.querySelectorAll<HTMLElement>('.pexeso-card')];
    const rects = cards.map((c) => c.getBoundingClientRect());
    let overlaps = 0;
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        if (
          a.left < b.right - 0.5 &&
          b.left < a.right - 0.5 &&
          a.top < b.bottom - 0.5 &&
          b.top < a.bottom - 0.5
        )
          overlaps++;
      }
    const controls = [...document.querySelectorAll<HTMLElement>('.pexeso-practice button')];
    const bar = [...document.querySelectorAll('.app-bar > :not(.app-bar-end), .app-bar-end > *')]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 0);
    // The status (counter, chip, hearts, help) never sits on an app bar item.
    const status = document.querySelector('.pexeso-status')!.getBoundingClientRect();
    const statusOnBar = bar.some(
      (r) =>
        r.left < status.right &&
        status.left < r.right &&
        r.top < status.bottom &&
        status.top < r.bottom,
    );
    return {
      shape: (document.querySelector('.pexeso-practice') as HTMLElement).dataset.shape,
      count: cards.length,
      card: Math.min(...cards.map((c) => Math.min(c.offsetWidth, c.offsetHeight))),
      overlaps,
      cut: rects.filter((r) => r.left < -0.5 || r.right > d.clientWidth + 0.5 || r.top < -0.5)
        .length,
      sideScroll: d.scrollWidth - d.clientWidth,
      pageScroll: d.scrollHeight - d.clientHeight,
      smallestControl: Math.min(...controls.map((b) => Math.min(b.offsetWidth, b.offsetHeight))),
      statusOnBar,
    };
  });

function checkFit(
  fit: Awaited<ReturnType<typeof boardFit>>,
  d: Device,
  pairs: number,
  where: string,
) {
  expect(fit.count, where).toBe(pairs * 2);
  expect(fit.overlaps, where).toBe(0);
  expect(fit.cut, where).toBe(0);
  expect(fit.sideScroll, where).toBeLessThanOrEqual(0);
  expect(fit.card, where).toBeGreaterThanOrEqual(48);
  expect(fit.smallestControl, where).toBeGreaterThanOrEqual(44);
  expect(fit.statusOnBar, where).toBe(false);
  // At 100% text no board makes the page scroll on the defined devices.
  expect(fit.pageScroll, where).toBeLessThanOrEqual(0);
}

test.describe('menu (AC 1)', () => {
  for (const sk of [false, true])
    test(`Logic Levels 6-8: names, detail lines, ages 5-9+, no count choice (${sk ? 'sk' : 'en'})`, async ({
      page,
    }) => {
      await signedOut(page);
      await page.goto(sk ? '/?lang=sk' : '/');
      await page
        .getByRole('button', { name: sk ? /^Logika/ : /^Logic/ })
        .first()
        .click();
      const levels = page.locator('input[name="logic-level"]');
      await expect(levels).toHaveCount(8);
      for (const { level, pairs } of LEVELS) {
        const row = page.locator(`.level-option.level-${level}`);
        await expect(row.locator('.level-title')).toHaveText(
          `${sk ? 'Úroveň' : 'Level'} ${level} · ${sk ? 'Pexeso' : 'Matching pairs'}`,
        );
        await expect(row.locator('.level-detail')).toHaveText(
          sk
            ? `${pairs} obrázkov: otoč dve karty a nájdi dvojice`
            : `${pairs} pictures: turn two cards and find the pairs`,
        );
        await expect(row.locator('.level-age')).toHaveText('5–9');
        await row.locator('input').check({ force: true });
        // SCRUM-372: the count's place shows Alone / With a friend instead (same room: the menu
        // does not move).
        // The count stays only as invisible, inert room under the players choice.
        await expect(
          page.locator(
            '.selection .session-options:not(.players-options):not(.session-options-off)',
          ),
        ).toHaveCount(0);
        await expect(page.locator('.selection .players-options')).toBeVisible();
        await expect(page.getByRole('radio', { name: /(exercises|príkladov)$/ })).toHaveCount(0);
      }
      await page.locator('.level-option.level-2 input').check({ force: true });
      await expect(page.locator('.selection .session-options')).toBeVisible();
      await expect(page.locator('.selection .players-options')).toHaveCount(0);
    });
});

test.describe('boards fit the defined devices (AC 2, 3)', () => {
  for (const d of ALL_DEVICES)
    test(`${d.name} ${d.width}x${d.height}: 12 / 20 / 30 cards, shape, >= 48 px, no overlap or sideways scroll`, async ({
      browser,
    }) => {
      test.setTimeout(120_000);
      for (const sk of [false, true]) {
        const context = await browser.newContext({
          viewport: { width: d.width, height: d.height },
          hasTouch: d.touch,
        });
        const page = await context.newPage();
        // EN signed in (chip, hearts, long nickname), SK signed out.
        if (sk) await signedOut(page);
        else await signedIn(page);
        await page.goto(sk ? '/?lang=sk' : '/');
        if (!sk) await expect(page.getByRole('button', { name: /Medvedik1234/ })).toBeVisible();
        for (const { level, pairs, portrait, landscape } of LEVELS) {
          await startPexeso(page, level, sk);
          const where = `${d.name} ${sk ? 'sk out' : 'en in'} L${level}`;
          const before = await boardFit(page);
          expect(before.shape, where).toBe(d.width > d.height ? landscape : portrait);
          checkFit(before, d, pairs, where);
          await tapCard(page, 0);
          await tapCard(page, 1);
          checkFit(await boardFit(page), d, pairs, `${where} (2 open)`);
          await page.locator('.back-button').click();
          const leave = page.locator('.leave-dialog .secondary');
          if (await leave.isVisible()) await leave.click();
          await expect(page.locator('.logic-home')).toBeVisible();
          await page.locator('.back-button').click();
        }
        await context.close();
      }
    });

  for (const d of [DEVICE.phone, DEVICE.smallPhone])
    test(`200% text ${d.width}x${d.height}: cards >= 48 px, no sideways scroll, bar clear of the board (EN and SK, signed in)`, async ({
      browser,
    }) => {
      test.setTimeout(90_000);
      for (const sk of [false, true]) {
        const context = await browser.newContext({
          viewport: { width: d.width, height: d.height },
          hasTouch: true,
        });
        const page = await context.newPage();
        await signedIn(page);
        await page.goto(sk ? '/?lang=sk' : '/');
        await page.addStyleTag({ content: 'html{font-size:200% !important}' });
        for (const { level, pairs } of LEVELS) {
          await startPexeso(page, level, sk);
          const fit = await boardFit(page);
          const where = `${sk ? 'sk' : 'en'} L${level}`;
          expect(fit.count, where).toBe(pairs * 2);
          expect(fit.card, where).toBeGreaterThanOrEqual(48);
          expect(fit.sideScroll, where).toBeLessThanOrEqual(0);
          expect(fit.overlaps, where).toBe(0);
          // The app bar keeps its usual lesson layout at 200% (as in the other Logic lessons);
          // none of its items covers the status or the board.
          expect(fit.statusOnBar, where).toBe(false);
          const barOnBoard = await page.evaluate(() => {
            const board = document.querySelector('.pexeso-board')!.getBoundingClientRect();
            return [...document.querySelectorAll('.app-bar > :not(.app-bar-end), .app-bar-end > *')]
              .map((e) => e.getBoundingClientRect())
              .some(
                (r) =>
                  r.width > 0 &&
                  r.bottom > board.top + 0.5 &&
                  r.left < board.right &&
                  board.left < r.right,
              );
          });
          expect(barOnBoard, where).toBe(false);
          await page.locator('.back-button').click();
          await page.locator('.back-button').click();
        }
        await context.close();
      }
    });
});

test('negative controls: the fit check sees small cards, overlaps, cut cards and the status on the bar', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
  });
  const page = await context.newPage();
  await signedIn(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Medvedik1234/ })).toBeVisible();
  await startPexeso(page, 8);
  const clean = await boardFit(page);
  expect([clean.card >= 48, clean.overlaps, clean.cut, clean.statusOnBar]).toEqual([
    true,
    0,
    0,
    false,
  ]);
  const controls: [string, (f: typeof clean) => boolean][] = [
    ['.pexeso-practice{--card:40px !important}', (f) => f.card < 48],
    ['.pexeso-card:nth-child(2){transform:translateX(-20px) !important}', (f) => f.overlaps > 0],
    [
      '.pexeso-board{grid-template-columns:repeat(var(--cols),90px) !important}',
      (f) => f.cut > 0 && f.sideScroll > 0,
    ],
    [
      '.pexeso-status{position:fixed !important;top:4px !important;left:4px !important}',
      (f) => f.statusOnBar,
    ],
  ];
  for (const [css, caught] of controls) {
    const tag = await page.addStyleTag({ content: css });
    await page.waitForTimeout(100);
    expect(caught(await boardFit(page)), css).toBe(true);
    await tag.evaluate((el) => (el as Element).remove());
  }
  await context.close();
});
