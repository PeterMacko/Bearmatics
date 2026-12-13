import { expect, type Page } from '@playwright/test';
import {
  solveTrail,
  type TrailLevel,
  type TrailPuzzle,
  type Wall,
} from '../../../src/logic/numberTrail';
import { openTopic } from './course';
import { SETTLE_WAIT_MS } from './timing';

/** SCRUM-417: the Number trail demo flag (set it before the page loads to get the puzzle at once). */
export const TRAIL_DEMO_KEY = 'bearmatics-trail-demo-seen';

/** Skips the picture demo on this page (the device has seen it). */
export const skipTrailDemo = (page: Page) =>
  page.addInitScript((key) => localStorage.setItem(key, '1'), TRAIL_DEMO_KEY);

/**
 * Opens Logic → Number trail and starts level `shown` (1-4 = Logic 9-12); waits until the board
 * takes presses (it ignores them for its first 600 ms, the rest of the Start tap).
 */
export async function startTrail(page: Page, shown: 1 | 2 | 3 | 4) {
  await openTopic(page, 'number-trail');
  await page.locator(`.logic-home .level-${shown}`).click();
  await expect(page.locator(`input[name="logic-level"][value="${shown + 8}"]`)).toBeChecked();
  await page.locator('.start-button').click();
  await expect(page.locator('.trail-square').first()).toBeVisible();
  await page.waitForTimeout(SETTLE_WAIT_MS);
}

/** The puzzle on screen, read from the board (numbers and walls as the child sees them). */
export async function readPuzzle(page: Page): Promise<TrailPuzzle> {
  const { size, numbers, walls, level } = await page.locator('.trail-practice').evaluate((el) => ({
    size: Number(el.getAttribute('data-size')),
    level: Number(el.getAttribute('data-level')),
    numbers: [...el.querySelectorAll<HTMLElement>('.trail-square[data-number]')].map((b) => [
      Number(b.dataset.number),
      Number(b.dataset.square),
    ]),
    walls: [...el.querySelectorAll('.trail-wall')].map((w) =>
      w.getAttribute('data-wall')!.split('-').map(Number),
    ),
  }));
  const clues = numbers.sort((a, b) => a[0] - b[0]).map(([, square]) => square);
  return {
    level: level as TrailLevel,
    size: size as 4 | 6,
    clues,
    walls: walls.map(([a, b]) => [a, b] as unknown as Wall),
    solution: [],
  };
}

/** A full line for the puzzle on screen (the engine's solver from the board's "1"). */
export async function solutionOnScreen(page: Page): Promise<number[]> {
  const puzzle = await readPuzzle(page);
  const line = solveTrail(puzzle, [puzzle.clues[0]]);
  if (!line) throw new Error('no solution found for the board on screen');
  return line;
}

/** The page coordinates of a square's centre. */
export async function squareCentre(page: Page, square: number) {
  const box = (await page.locator(`.trail-square[data-square="${square}"]`).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The squares on the line, in board order (the line's order is not in the DOM). */
export const lineSquares = (page: Page) =>
  page
    .locator('.trail-square[data-on]')
    .evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.square)));

/** The line's end square. */
export const endSquare = (page: Page) =>
  page
    .locator('.trail-square[data-end]')
    .evaluate((e) => Number((e as HTMLElement).dataset.square));

/** Draws `squares` (starting where the line is) with the mouse: press, move through, release. */
export async function mouseDraw(page: Page, squares: readonly number[]) {
  const first = await squareCentre(page, squares[0]);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (const square of squares.slice(1)) {
    const { x, y } = await squareCentre(page, square);
    await page.mouse.move(x, y, { steps: 3 });
  }
  await page.mouse.up();
}

/**
 * Draws `squares` with one finger: touch pointer events dispatched on the board (pointerdown,
 * pointermove through every square centre in small steps, pointerup), as a phone sends them.
 */
export async function touchDraw(page: Page, squares: readonly number[]) {
  const points = [];
  for (const square of squares) points.push(await squareCentre(page, square));
  await page.locator('.trail-board').evaluate((board, pts) => {
    const fire = (type: string, x: number, y: number) =>
      board.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: 7,
          pointerType: 'touch',
          isPrimary: true,
          clientX: x - window.scrollX,
          clientY: y - window.scrollY,
          button: type === 'pointermove' ? -1 : 0,
          buttons: type === 'pointerup' ? 0 : 1,
        }),
      );
    fire('pointerdown', pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      for (let k = 1; k <= 4; k++)
        fire('pointermove', a.x + ((b.x - a.x) * k) / 4, a.y + ((b.y - a.y) * k) / 4);
    }
    const last = pts[pts.length - 1];
    fire('pointerup', last.x, last.y);
  }, points);
}
