import { expect, test, type Page } from '@playwright/test';
import { canStep } from '../../src/logic/numberTrail';
import { ALL_DEVICES, DEVICE, type Device } from './support/devices';
import { bigText, pageScroll } from './support/layout';
import { finishLesson, startMaths } from './support/lessonButtons';
import { mockAccount, mockLessonApi, mockSignedOut } from './support/mockApi';
import {
  endSquare,
  lineSquares,
  mouseDraw,
  readPuzzle,
  skipTrailDemo,
  solutionOnScreen,
} from './support/numberTrail';
import { SETTLE_WAIT_MS } from './support/timing';

// SCRUM-417 QA P1 (SCRUM-420): the Number trail board never lies under another element (the app
// bar's Back / profile / Settings rail or the bear column on short landscape phones): at every
// defined device every square's centre and its 4 inner corners hit the square itself, and a
// real tap (Chromium: touch, Firefox: mouse) on the first column's squares, the "1" first,
// keeps or extends the line and never opens Settings or leaves the lesson.
// Negative control (injected CSS): TRAIL_NEGATIVE=rail pushes the board 120 px to the left.

const NEGATIVE = process.env.TRAIL_NEGATIVE ?? '';
const FIT_DEVICES: Device[] = ALL_DEVICES.filter(
  (d) => d !== DEVICE.phone369 && d !== DEVICE.foldableNarrow,
);
/** Short windows (the app bar is a left rail or the page is tight): Slovak too. */
const short = (d: Device) => d.height <= 600;

/** Squares (data-square) whose centre or an inner corner (15% in) hits something else. */
const coveredSquares = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const square of document.querySelectorAll<HTMLElement>('.trail-square')) {
      square.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const r = square.getBoundingClientRect();
      for (const [fx, fy] of [
        [0.5, 0.5],
        [0.15, 0.15],
        [0.85, 0.15],
        [0.15, 0.85],
        [0.85, 0.85],
      ]) {
        const hit = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
        if (!hit || !square.contains(hit)) {
          const name =
            hit instanceof HTMLElement ? hit.className || hit.tagName : String(hit?.nodeName);
          out.push(`square ${square.dataset.square} at ${fx},${fy} hits ${name}`);
          break;
        }
      }
    }
    return out;
  });

/**
 * What the board's box overlaps (it may lie on top of them, so elementFromPoint misses it): the
 * app bar's buttons, the bear picture and the position line ("n of N squares").
 */
const boardOverlaps = (page: Page) =>
  page.evaluate(() => {
    const board = document.querySelector('.trail-board')!.getBoundingClientRect();
    const others = [
      ...document.querySelectorAll<HTMLElement>(
        '.app-bar button, .app-bar a, .companion .bear-scene, .exercise-position',
      ),
    ].filter((e) => e.offsetParent !== null);
    return others
      .filter((e) => {
        const r = e.getBoundingClientRect();
        const apart =
          r.right <= board.left ||
          board.right <= r.left ||
          r.bottom <= board.top ||
          board.bottom <= r.top;
        return r.width > 0 && r.height > 0 && !apart;
      })
      .map((e) => e.className || e.tagName);
  });

test.describe('the board is never under other elements (QA P1)', () => {
  test.use({ hasTouch: true });

  for (const device of FIT_DEVICES)
    test(`${device.name} ${device.width}x${device.height}: every square is reachable, a tap on the first column draws`, async ({
      page,
      browserName,
    }) => {
      test.setTimeout(90_000);
      await mockSignedOut(page, '401');
      await skipTrailDemo(page);
      // Math.random always 0: the "1" is the top left square (in the first column) at every
      // level, the square that lay under Back at 568x320.
      await page.addInitScript(() => {
        Math.random = () => 0;
      });
      await page.setViewportSize({ width: device.width, height: device.height });
      for (const lang of short(device) ? (['en', 'sk'] as const) : (['en'] as const))
        for (const shown of [1, 4] as const) {
          const where = `${lang} L${shown}`;
          await page.goto(`/${lang}/logic/number-trail/${shown}`);
          await page.locator('.start-button').click();
          await expect(page.locator('.trail-square').first()).toBeVisible();
          if (NEGATIVE === 'rail')
            await page.addStyleTag({ content: '.trail-board { margin-left: -120px !important; }' });
          await page.waitForTimeout(SETTLE_WAIT_MS);
          expect.soft(await coveredSquares(page), `${where}: squares under something`).toEqual([]);
          expect
            .soft(await boardOverlaps(page), `${where}: the board over the bar, bear or position`)
            .toEqual([]);

          const puzzle = await readPuzzle(page);
          const play = page.url();
          let line = [puzzle.clues[0]];
          expect(puzzle.clues[0] % puzzle.size, `${where}: the 1 in the first column`).toBe(0);
          // The first column top to bottom, starting with the "1" (keeps the line), then each
          // square below it: extends the line when it is a legal step, else nothing changes.
          for (let row = 0; row < puzzle.size; row++) {
            const square = row * puzzle.size;
            const target = page.locator(`.trail-square[data-square="${square}"]`);
            await target.scrollIntoViewIfNeeded();
            const box = (await target.boundingBox())!;
            const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
            if (browserName === 'chromium') await page.touchscreen.tap(x, y);
            else await page.mouse.click(x, y);
            await page.waitForTimeout(80);
            if (square !== line[line.length - 1] && canStep(puzzle, line, square))
              line = [...line, square];
            const tag = `${where}: tap on square ${square}`;
            await expect.soft(page.getByRole('dialog'), `${tag} opens no dialog`).toHaveCount(0);
            expect.soft(page.url(), `${tag} stays in the lesson`).toBe(play);
            if ((await page.getByRole('dialog').count()) > 0 || page.url() !== play) break;
            expect
              .soft(await endSquare(page), `${tag}: the line's end`)
              .toBe(line[line.length - 1]);
            expect.soft((await lineSquares(page)).sort(), tag).toEqual([...line].sort());
          }
          // The puzzle (Math.random 0) lets the line go down from the "1": a tap did draw.
          expect.soft(line.length, `${where}: taps extended the line`).toBeGreaterThan(1);
        }
    });
});

/** Pairs of the bear picture, the position line and the lesson buttons whose boxes overlap. */
const headerOverlaps = (page: Page) =>
  page.evaluate(() => {
    const parts: [string, DOMRect][] = [
      ['bear', document.querySelector('.companion .bear-scene')!.getBoundingClientRect()],
      ['position', document.querySelector('.exercise-position')!.getBoundingClientRect()],
      ...[...document.querySelectorAll<HTMLElement>('.trail-actions button')].map(
        (b) => [b.textContent!.trim(), b.getBoundingClientRect()] as [string, DOMRect],
      ),
    ];
    const out: string[] = [];
    for (let i = 0; i < parts.length; i++)
      for (let j = i + 1; j < parts.length; j++) {
        const [a, b] = [parts[i][1], parts[j][1]];
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
          out.push(`${parts[i][0]} / ${parts[j][0]}`);
      }
    return out;
  });

// SCRUM-417 QA P4: at 200% text the bear, the position line ("n of N squares") and Show me /
// Next step / Start again never overlap (Show me leaves the corner beside the bear, as in Honey
// hunt). Negative control: TRAIL_NEGATIVE=header pulls the position line up under the bear.
test.describe('200% text: bear, position line and buttons apart (QA P4)', () => {
  for (const device of [DEVICE.phone, DEVICE.smallPhone])
    test(`${device.width}x${device.height}`, async ({ page }) => {
      await mockSignedOut(page, '401');
      await skipTrailDemo(page);
      await page.setViewportSize({ width: device.width, height: device.height });
      for (const lang of ['en', 'sk'] as const)
        for (const shown of [1, 4] as const) {
          await page.goto(`/${lang}/logic/number-trail/${shown}`);
          await bigText(page);
          await page.locator('.start-button').click();
          await expect(page.locator('.trail-square').first()).toBeVisible();
          if (NEGATIVE === 'header')
            await page.addStyleTag({
              content: '.exercise-position { transform: translateY(-6px) !important; }',
            });
          await page.waitForTimeout(SETTLE_WAIT_MS);
          expect.soft(await headerOverlaps(page), `${lang} L${shown}`).toEqual([]);
        }
    });
});

// SCRUM-417 QA P5: at 568x320 the Number trail summary scrolls no more than the Maths summary
// (the shared summary; it scrolled there before, buttons.spec SUMMARY_SCROLLED_BEFORE) with the
// same account answers: signed out, and signed in with Next step used (its extra line).
// Negative control: TRAIL_NEGATIVE=summary makes the solved line 60 px taller.
test.describe('summary at 568x320: no more scroll than the Maths summary (QA P5)', () => {
  for (const account of ['out', 'in'] as const)
    for (const lang of ['en', 'sk'] as const)
      test(`signed ${account} ${lang}`, async ({ page }) => {
        test.setTimeout(90_000);
        const view = { points: 1234, streak: 5, frozen: false, today: true };
        if (account === 'out') await mockSignedOut(page, '401');
        else
          await mockLessonApi(page, {
            account: mockAccount('Abcdefghijkl'),
            progress: view,
            lessonId: 'a'.repeat(32),
            lessonStatus: 201,
            finish: { ...view, points: 1244, added: 10, warmUp: null, streakBefore: view.streak },
          });
        await skipTrailDemo(page);
        await page.setViewportSize({ width: 568, height: 320 });
        const settledScroll = async () => {
          await expect(page.locator('.summary')).toBeVisible({ timeout: 8000 });
          await page.waitForTimeout(2500); // the points count up, streak and time lines settle
          return (await pageScroll(page)).y;
        };
        await page.goto(`/${lang}/`);
        if (account === 'in')
          await expect(page.locator('.account-button')).toContainText('Abcdefghijkl');
        await startMaths(page, lang);
        await finishLesson(page);
        const maths = await settledScroll();

        await page.goto(`/${lang}/logic/number-trail/3`);
        await page.locator('.start-button').click();
        await expect(page.locator('.trail-square').first()).toBeVisible();
        await page.waitForTimeout(SETTLE_WAIT_MS);
        if (account === 'in') await page.locator('.trail-next-step').click();
        await mouseDraw(page, await solutionOnScreen(page));
        await expect(page.locator('.summary')).toBeVisible({ timeout: 8000 });
        if (NEGATIVE === 'summary')
          await page.addStyleTag({
            content: '.trail-summary-done { margin-bottom: 60px !important; }',
          });
        if (account === 'in') await expect(page.locator('.trail-helped')).toBeVisible();
        const trail = await settledScroll();
        console.log(
          `SUMMARY 568x320 ${account} ${lang}: Maths ${maths} px, Number trail ${trail} px`,
        );
        expect(trail).toBeLessThanOrEqual(maths);
      });
});
