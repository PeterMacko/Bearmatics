import { expect, type Page } from '@playwright/test';
import { openTopic } from './course';
import { setLanguage } from './language';

// SCRUM-262 Logic e2e specs (logic-fit, logic-walk, logic-level2, logic-demo-balloon): open Logic,
// start a lesson after the demo, read the puzzle, and the lesson screen's layout numbers.

export const LOGIC_DEMO_MS = 3200;

export async function openLogic(page: Page, lang: 'en' | 'sk' = 'en') {
  await page.goto('/');
  if (lang === 'sk') await setLanguage(page, 'Slovenčina');
  await openTopic(page, 'honey-hunt');
  await expect(page.locator('.logic-home')).toBeVisible();
}

/** Starts a lesson and waits until the demo has given way to the board. */
export async function startLesson(page: Page, lang: 'en' | 'sk' = 'en') {
  await openLogic(page, lang);
  await page.locator('.logic-home .start-button').click();
  await expect(page.locator('.logic-demo')).toBeVisible();
  await expect(page.locator('.logic-board')).toBeVisible({ timeout: LOGIC_DEMO_MS + 3000 });
}

/** Bear and honey (0-based) from the board's accessible name ("Bear: row 2, column 1. ..."). */
export async function puzzle(page: Page) {
  const label = (await page.locator('.logic-board').getAttribute('aria-label'))!;
  const [bearRow, bearCol, honeyRow, honeyCol] = label.match(/\d+/g)!.map((n) => Number(n) - 1);
  return { bearRow, bearCol, honeyRow, honeyCol };
}

/** The right arrows for the current puzzle: across first, then up or down. */
export async function rightPath(page: Page) {
  const p = await puzzle(page);
  const across = p.honeyCol > p.bearCol ? '.arrow-right' : '.arrow-left';
  const down = p.honeyRow > p.bearRow ? '.arrow-down' : '.arrow-up';
  return [
    ...Array<string>(Math.abs(p.honeyCol - p.bearCol)).fill(across),
    ...Array<string>(Math.abs(p.honeyRow - p.bearRow)).fill(down),
  ];
}

/** Layout numbers of the lesson screen. */
export const lessonLayout = (page: Page) =>
  page.evaluate(() => {
    const d = document.documentElement;
    // (On phones the arrow pad hides once the puzzle is solved: Next takes its row.)
    const parts = [
      '.logic-board',
      '.arrow-slots',
      '.arrow-pad',
      '.logic-actions .answer-button',
      '.logic-show-me',
    ]
      .map((s) => document.querySelector<HTMLElement>(s)!)
      .filter((el) => el.offsetParent || getComputedStyle(el).display === 'contents');
    const boxes = parts
      .filter((el) => getComputedStyle(el).display !== 'contents')
      .concat(
        [...document.querySelectorAll<HTMLElement>('.logic-practice button')].filter(
          (b) => b.offsetParent,
        ),
      )
      .map((el) => el.getBoundingClientRect());
    const buttons = [...document.querySelectorAll<HTMLElement>('.logic-practice button')].filter(
      (b) => b.offsetParent,
    );
    return {
      pageScroll: d.scrollHeight - d.clientHeight,
      sideScroll: d.scrollWidth - d.clientWidth,
      inView: boxes.every(
        (r) =>
          r.top >= 0 &&
          r.left >= 0 &&
          r.bottom <= d.clientHeight + 1 &&
          r.right <= d.clientWidth + 1,
      ),
      cell: Math.min(
        ...[...document.querySelectorAll<HTMLElement>('.logic-cell')].map((c) =>
          Math.min(c.offsetWidth, c.offsetHeight),
        ),
      ),
      smallestTarget: Math.min(...buttons.map((b) => Math.min(b.offsetWidth, b.offsetHeight))),
    };
  });
