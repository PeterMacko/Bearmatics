import { expect, test, type Page } from '@playwright/test';
import { canStep, solveTrail } from '../../src/logic/numberTrail';
import { openSubject, openTopic } from './support/course';
import { ALL_DEVICES, DEVICE, type Device } from './support/devices';
import { bigText } from './support/layout';
import { mockApi, mockSignedOut } from './support/mockApi';
import {
  endSquare,
  lineSquares,
  mouseDraw,
  readPuzzle,
  skipTrailDemo,
  solutionOnScreen,
  squareCentre,
  startTrail,
  touchDraw,
  TRAIL_DEMO_KEY,
} from './support/numberTrail';
import { SETTLE_WAIT_MS } from './support/timing';

// SCRUM-413 / SCRUM-417: Number trail (Logic topic, levels 1-4 = Logic 9-12): the menu (AC1),
// drawing by finger, mouse and keys (AC4, AC7), no page scroll while drawing, Next step (AC6),
// reduced motion (AC8), the demo once per device, and the fit at the defined devices (AC5).
// Negative controls (injected CSS): TRAIL_NEGATIVE=small|scroll|touch for the layout checks,
// TRAIL_NEGATIVE=motion for the reduced-motion check.

const NEGATIVE = process.env.TRAIL_NEGATIVE ?? '';
const NICK = 'Abcdefghijkl'; // 12 characters (the widest app bar)

async function signedIn(page: Page) {
  await mockApi(page, { nickname: NICK, points: 1234, streak: 3, frozen: false, today: true });
}
async function injectNegative(page: Page) {
  if (NEGATIVE === 'small')
    await page.addStyleTag({ content: '.trail-practice { --cell: 40px !important; }' });
  if (NEGATIVE === 'scroll')
    await page.addStyleTag({ content: '.trail-actions { margin-bottom: 400px !important; }' });
  if (NEGATIVE === 'touch')
    await page.addStyleTag({
      content: '.trail-board, .trail-square { touch-action: auto !important; }',
    });
  // Review I4: an animation that ignores reduced motion; the reduced-motion test must fail.
  if (NEGATIVE === 'motion')
    await page.addStyleTag({
      content:
        '@media (prefers-reduced-motion: reduce) { .trail-square[data-hint]::after, .trail-board[data-solved] .trail-line { animation: trail-hint 1.2s ease-in-out infinite alternate !important; } }',
    });
}

const summary = (page: Page) => page.locator('.summary');

test.describe('menu (AC1)', () => {
  for (const [lang, name, line, levels, start] of [
    [
      'en',
      'Number trail',
      'Draw one line through the numbers',
      ['4×4', '4×4 with walls', '6×6', '6×6 with walls'],
      'Level',
    ],
    [
      'sk',
      'Číselná cestička',
      'Nakresli jednu čiaru cez čísla',
      ['4×4', '4×4 so stenami', '6×6', '6×6 so stenami'],
      'Úroveň',
    ],
  ] as const)
    test(`${lang}: Logic shows Number trail, 4 levels named and aged, no count or Cards`, async ({
      page,
    }) => {
      await mockSignedOut(page, '401');
      await page.goto(`/${lang}/`);
      await openSubject(page, 'logic');
      const card = page.locator('.topic-number-trail');
      await expect(card).toContainText(name);
      await expect(card).toContainText(line);
      await expect(card).toContainText('5–9');
      await card.focus();
      await card.press('Enter');
      await expect(page.locator('.menu-heading')).toContainText(name);
      const rows = page.locator('.level-option');
      await expect(rows).toHaveCount(4);
      for (let i = 0; i < 4; i++)
        await expect(rows.nth(i).locator('.level-title')).toHaveText(
          `${start} ${i + 1} · ${levels[i]}`,
        );
      await expect(page.locator('.level-age')).toHaveText(['5–6', '5–7', '5–8', '6–9']);
      await expect(page.locator('.session-options')).toHaveClass(/session-options-off/);
      await expect(page.locator('.card-sets')).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(`/${lang}/logic/number-trail`));
    });
});

test.describe('drawing', () => {
  test.beforeEach(async ({ page }) => {
    await mockSignedOut(page, '401');
    await skipTrailDemo(page);
  });

  test('mouse: draw the whole line, the solved moment, the summary, Play again', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto('/en/');
    await startTrail(page, 2);
    const line = await solutionOnScreen(page);
    await mouseDraw(page, line);
    await expect(page.locator('.trail-board')).toHaveAttribute('data-solved', 'true');
    await expect(page.locator('#answer-feedback')).toHaveText('The trail is done!');
    await expect(summary(page)).toContainText('The trail is done!', { timeout: 5000 });
    await expect(summary(page)).toContainText('Sign in to collect points');
    await expect(page.locator('.trail-square')).toHaveCount(0);
    await page.waitForTimeout(SETTLE_WAIT_MS);
    await page.getByRole('button', { name: 'Play again' }).click();
    await expect(page.locator('.trail-square')).toHaveCount(16);
    await expect(page.locator('.trail-square[data-on]')).toHaveCount(1);
  });

  test('mouse: back-drag removes the end, pressing on the line cuts it back', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto('/en/');
    await startTrail(page, 3);
    const line = await solutionOnScreen(page);
    // Draw 6 steps, then drag back over the last 2 in the same drag.
    const first = await squareCentre(page, line[0]);
    await page.mouse.move(first.x, first.y);
    await page.mouse.down();
    for (const s of [...line.slice(1, 7), line[5], line[4]]) {
      const { x, y } = await squareCentre(page, s);
      await page.mouse.move(x, y, { steps: 3 });
    }
    await page.mouse.up();
    expect(await endSquare(page)).toBe(line[4]);
    expect((await lineSquares(page)).sort()).toEqual(line.slice(0, 5).sort());
    // A press on an earlier square of the line cuts it back there.
    const cut = await squareCentre(page, line[2]);
    await page.mouse.click(cut.x, cut.y);
    expect(await endSquare(page)).toBe(line[2]);
    expect(await lineSquares(page)).toHaveLength(3);
    // A press far away does nothing (no error state).
    const far = await squareCentre(page, line[30]);
    await page.mouse.click(far.x, far.y);
    expect(await lineSquares(page)).toHaveLength(3);
    await expect(page.locator('#answer-feedback')).toHaveText('');
    // Start again: just the "1".
    await page.getByRole('button', { name: 'Start again' }).click();
    expect(await lineSquares(page)).toEqual([line[0]]);
  });

  test('keyboard: one Tab stop, arrows draw from the end, Backspace steps back, solves', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto('/en/');
    await startTrail(page, 1);
    const line = await solutionOnScreen(page);
    const puzzle = await readPuzzle(page);
    await expect(page.locator('.trail-square[tabindex="0"]')).toHaveCount(1);
    await page.locator(`.trail-square[data-square="${line[0]}"]`).focus();
    const key = (a: number, b: number) =>
      b === a + 1 ? 'ArrowRight' : b === a - 1 ? 'ArrowLeft' : b > a ? 'ArrowDown' : 'ArrowUp';
    await page.keyboard.press(key(line[0], line[1]));
    await page.keyboard.press(key(line[1], line[2]));
    await expect(page.locator(`.trail-square[data-square="${line[2]}"]`)).toBeFocused();
    await expect(page.locator('.exercise-position')).toHaveText(`3 of ${puzzle.size ** 2} squares`);
    await expect(page.locator(`.trail-square[data-square="${line[2]}"]`)).toHaveAccessibleName(
      /end of the line/,
    );
    await page.keyboard.press('Backspace');
    expect(await endSquare(page)).toBe(line[1]);
    for (let i = 1; i < line.length - 1; i++) await page.keyboard.press(key(line[i], line[i + 1]));
    await expect(page.locator('#answer-feedback')).toHaveText('The trail is done!');
    await expect(summary(page)).toBeVisible({ timeout: 5000 });
  });

  test('Next step trims a known dead end and the glowing square leads to a finished board', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en/');
    await startTrail(page, 2);
    const puzzle = await readPuzzle(page);
    // Review I4: a known dead end. The shortest allowed line (at least 3 squares) from the "1"
    // that the solver cannot finish (4x4: the search is quick).
    const n = puzzle.size;
    const steps = (s: number) =>
      [s - n, s + n, s % n ? s - 1 : -1, (s + 1) % n ? s + 1 : -1].filter(
        (t) => t >= 0 && t < n * n,
      );
    let line: number[] | null = null;
    const queue: number[][] = [[puzzle.clues[0]]];
    while (queue.length > 0 && !line) {
      const now = queue.shift()!;
      if (now.length >= 3 && solveTrail(puzzle, now) === null) line = now;
      else if (now.length < 9)
        for (const t of steps(now[now.length - 1]))
          if (canStep(puzzle, now, t)) queue.push([...now, t]);
    }
    expect(line, 'a dead end within 9 squares').not.toBeNull();
    for (const s of line!.slice(1)) {
      const { x, y } = await squareCentre(page, s);
      await page.mouse.click(x, y);
    }
    expect([...(await lineSquares(page))].sort()).toEqual([...line!].sort());
    await page.getByRole('button', { name: 'Next step' }).click();
    const kept = await lineSquares(page);
    // The line got shorter: the dead part went.
    expect(kept.length).toBeLessThan(line!.length);
    const prefix = line!.slice(0, kept.length);
    expect([...kept].sort()).toEqual([...prefix].sort());
    const hint = await page
      .locator('.trail-square[data-hint]')
      .evaluate((e) => Number((e as HTMLElement).dataset.square));
    expect(canStep(puzzle, prefix, hint)).toBe(true);
    expect(solveTrail(puzzle, [...prefix, hint])).not.toBeNull();
    await expect(page.locator('.trail-said')).toHaveText(/^Next square: row \d, column \d/);
  });

  test('reduced motion: no glowing or moving animation (Next step glow, solved line)', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.goto('/en/');
    await startTrail(page, 1);
    await injectNegative(page);
    const animations = () =>
      page.evaluate(
        () =>
          document
            .querySelector('.trail-practice')!
            .getAnimations({ subtree: true })
            .filter((a) => a.playState === 'running').length,
      );
    await page.getByRole('button', { name: 'Next step' }).click();
    await expect(page.locator('.trail-square[data-hint]')).toHaveCount(1);
    expect(await animations()).toBe(0);
    const line = await solutionOnScreen(page);
    await page.getByRole('button', { name: 'Start again' }).click();
    await mouseDraw(page, line);
    await expect(page.locator('.trail-board')).toHaveAttribute('data-solved', 'true');
    expect(await animations()).toBe(0);
  });
});

test.describe('finger drawing, no page scroll while drawing', () => {
  test.use({ hasTouch: true });

  test('touch: draw the whole line; the page stays put during the drag', async ({
    page,
    browserName,
  }) => {
    await mockSignedOut(page, '401');
    await skipTrailDemo(page);
    // A page that could scroll (tall spacer), so a scroll during the drag would show.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en/');
    await startTrail(page, 3);
    await page.addStyleTag({ content: 'body { padding-bottom: 1200px; }' });
    await injectNegative(page);
    const line = await solutionOnScreen(page);
    const before = await page.evaluate(() => [scrollY, visualViewport!.offsetTop]);
    if (browserName === 'chromium') {
      // Real touch input (CDP): with touch-action other than none the browser would pan.
      const cdp = await page.context().newCDPSession(page);
      const points = [];
      for (const s of line) points.push(await squareCentre(page, s));
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }],
        });
      await touch('touchStart', points[0].x, points[0].y);
      const seen: number[][] = [];
      for (let i = 1; i < points.length; i++) {
        for (let k = 1; k <= 3; k++) {
          const x = points[i - 1].x + ((points[i].x - points[i - 1].x) * k) / 3;
          const y = points[i - 1].y + ((points[i].y - points[i - 1].y) * k) / 3;
          await touch('touchMove', x, y);
        }
        if (i % 6 === 0) seen.push(await page.evaluate(() => [scrollY, visualViewport!.offsetTop]));
      }
      await touch('touchEnd', 0, 0);
      for (const s of seen) expect(s).toEqual(before);
    } else {
      // Firefox: no real touch input from Playwright; touch pointer events on the board, plus
      // the board's own touch-action (what keeps the browser from panning).
      await touchDraw(page, line);
      expect(
        await page.locator('.trail-board').evaluate((b) => getComputedStyle(b).touchAction),
      ).toBe('none');
    }
    expect(await page.evaluate(() => [scrollY, visualViewport!.offsetTop])).toEqual(before);
    await expect(page.locator('.trail-board')).toHaveAttribute('data-solved', 'true');
  });
});

test.describe('picture demo (once per device)', () => {
  test('a fresh device sees the demo, then the board; the next lesson starts at once; Show me replays it', async ({
    page,
  }) => {
    await mockSignedOut(page, '401');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en/');
    await openTopic(page, 'number-trail');
    await page.locator('.start-button').click();
    await expect(page.getByRole('img', { name: /^Demo: a finger draws/ })).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), TRAIL_DEMO_KEY)).toBeNull();
    await expect(page.locator('.trail-board')).toBeVisible({ timeout: 6000 });
    expect(await page.evaluate((k) => localStorage.getItem(k), TRAIL_DEMO_KEY)).toBe('1');
    await page.getByRole('button', { name: 'Show me' }).click();
    await expect(page.getByRole('img', { name: /^Demo:/ })).toBeVisible();
    await expect(page.locator('.trail-board')).toBeVisible({ timeout: 6000 });
    // A new lesson: no demo.
    await page.goto('/en/logic/number-trail');
    await page.locator('.start-button').click();
    await expect(page.locator('.trail-board')).toBeVisible();
    await expect(page.getByRole('img', { name: /^Demo:/ })).toHaveCount(0);
  });
});

/** The fit numbers of the board screen. */
const boardFit = (page: Page) =>
  page.evaluate(() => {
    const d = document.documentElement;
    const squares = [...document.querySelectorAll<HTMLElement>('.trail-square')];
    const buttons = [...document.querySelectorAll<HTMLElement>('.trail-practice button')];
    const rects = buttons.map((b) => b.getBoundingClientRect());
    return {
      scroll: d.scrollHeight - d.clientHeight,
      hscroll: d.scrollWidth - d.clientWidth,
      square: Math.min(...squares.map((s) => Math.min(s.offsetWidth, s.offsetHeight))),
      lowest: Math.max(...rects.map((r) => r.bottom)),
      rightmost: Math.max(...rects.map((r) => r.right)),
      viewport: [d.clientWidth, d.clientHeight],
    };
  });

const FIT_DEVICES: Device[] = ALL_DEVICES.filter(
  (d) => d !== DEVICE.phone369 && d !== DEVICE.foldableNarrow,
);

test.describe('fit at the defined devices (AC5, no page scroll)', () => {
  for (const device of FIT_DEVICES)
    test(`${device.name} ${device.width}x${device.height}: Logic, the menu and both boards, EN/SK, signed out/in`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await skipTrailDemo(page);
      await page.setViewportSize({ width: device.width, height: device.height });
      const rows: string[] = [];
      for (const account of ['out', 'in'] as const) {
        await page.unrouteAll();
        if (account === 'in') await signedIn(page);
        else await mockSignedOut(page, '401');
        for (const lang of ['en', 'sk'] as const) {
          // The Logic subject screen (4 topic cards) and the Number trail menu: no page scroll.
          await page.goto(`/${lang}/logic`);
          if (account === 'in') await expect(page.locator('.account-button')).toContainText(NICK);
          await page.waitForTimeout(200);
          const subject = await page.evaluate(
            () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
          );
          await page.goto(`/${lang}/logic/number-trail`);
          await expect(page.locator('.start-button')).toBeVisible();
          await page.waitForTimeout(200);
          const menu = await page.evaluate(
            () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
          );
          for (const shown of [1, 4] as const) {
            await page.goto(`/${lang}/logic/number-trail/${shown}`);
            await page.locator('.start-button').click();
            await expect(page.locator('.trail-square').first()).toBeVisible();
            await injectNegative(page);
            await page.waitForTimeout(300);
            const fit = await boardFit(page);
            rows.push(
              `${account} ${lang} L${shown}: subject ${subject} menu ${menu} board scroll ${fit.scroll} square ${fit.square}`,
            );
            expect.soft(subject, `${account} ${lang} Logic subject screen`).toBeLessThanOrEqual(0);
            expect.soft(menu, `${account} ${lang} level menu`).toBeLessThanOrEqual(0);
            expect
              .soft(fit.square, `${account} ${lang} L${shown} square`)
              .toBeGreaterThanOrEqual(48);
            expect
              .soft(fit.hscroll, `${account} ${lang} L${shown} side scroll`)
              .toBeLessThanOrEqual(0);
            expect
              .soft(fit.scroll, `${account} ${lang} L${shown} page scroll while playing`)
              .toBeLessThanOrEqual(0);
            expect
              .soft(fit.lowest, `${account} ${lang} L${shown} buttons on screen`)
              .toBeLessThanOrEqual(fit.viewport[1] + 0.5);
          }
        }
      }
      console.log(`FIT ${device.name} ${device.width}x${device.height}\n  ${rows.join('\n  ')}`);
    });

  for (const device of [DEVICE.smallPhone, DEVICE.phone, DEVICE.wideShort])
    test(`200% text at ${device.width}x${device.height}: squares stay >= 48 px, everything reachable by scrolling`, async ({
      page,
    }) => {
      await skipTrailDemo(page);
      await signedIn(page);
      await page.setViewportSize({ width: device.width, height: device.height });
      for (const lang of ['en', 'sk'] as const)
        for (const shown of [1, 4] as const) {
          await page.goto(`/${lang}/logic/number-trail/${shown}`);
          await bigText(page);
          await page.locator('.start-button').click();
          await expect(page.locator('.trail-square').first()).toBeVisible();
          await page.waitForTimeout(300);
          const fit = await boardFit(page);
          expect.soft(fit.square, `${lang} L${shown}`).toBeGreaterThanOrEqual(48);
          expect.soft(fit.hscroll, `${lang} L${shown} side scroll`).toBeLessThanOrEqual(0);
          for (const name of lang === 'en'
            ? ['Next step', 'Start again', 'Show me']
            : ['Ďalší krok', 'Začať znova', 'Ukáž mi']) {
            const b = page.getByRole('button', { name });
            await b.scrollIntoViewIfNeeded();
            await expect(b).toBeInViewport();
          }
          console.log(
            `BIG ${device.width}x${device.height} ${lang} L${shown}: ${JSON.stringify(fit)}`,
          );
        }
    });
});
