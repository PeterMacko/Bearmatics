import { expect, test, type Page } from '@playwright/test';
import { setLanguage } from './support/language';
import { nextFrames, bigText } from './support/layout';
import { finishLesson, startMaths } from './support/lessonButtons';
import { mockAccount, mockApi, mockLessonApi } from './support/mockApi';

// QA131-05: the frozen streak's warm-up text never pushes the bar into the page content or a
// second row (200% text, long nickname, 4-digit points). Server answers are mocked.
const signedIn = (page: Page, nickname: string, points: number, streak: number) =>
  mockApi(page, { nickname, points, streak, frozen: true, today: false });

test('200% text on a tablet: the profile screen starts below the frozen streak', async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await signedIn(page, 'Brave Cub', 40, 12);
  await page.goto('/');
  await bigText(page);
  await page.getByRole('button', { name: /^Your profile/ }).click();
  await expect(page.getByRole('heading', { name: 'Brave Cub' }).first()).toBeVisible();
  await nextFrames(page);
  const hit = await page.evaluate(() => {
    const bar = document.querySelector('.app-bar-end')!.getBoundingClientRect();
    return [
      ...document.querySelectorAll('main h1, main h2, main .eyebrow, main .level-pill, main p'),
    ]
      .filter((e) => !e.closest('.sr-only'))
      .flatMap((e) => {
        const range = document.createRange();
        range.selectNodeContents(e);
        return [...range.getClientRects()].filter((r) => r.width > 0);
      })
      .filter((r) => r.top < bar.bottom && r.right > bar.left).length;
  });
  expect(hit).toBe(0);
});

for (const [width, height, language] of [
  [742, 702, 'English'],
  [1280, 520, 'Slovenčina'],
] as const) {
  test(`${width}x${height}: frozen streak, 20-character nickname, 1500 points stay in one row`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await signedIn(page, 'WWWWWWWWWWWWWWWWWWWW', 1500, 365);
    await page.goto('/');
    if (language !== 'English') {
      await setLanguage(page, language, { gear: 'name' });
    }
    await expect(page.locator('.streak-chip')).toBeVisible();
    await nextFrames(page);
    const m = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.app-bar-end > *')].map((e) =>
        e.getBoundingClientRect(),
      );
      const bar = document.querySelector('.app-bar-end')!.getBoundingClientRect();
      const eyebrow = document.querySelector('.menu-shell .eyebrow')?.getBoundingClientRect();
      return {
        rows: Math.max(...items.map((r) => r.top)) - Math.min(...items.map((r) => r.top)),
        eyebrow:
          eyebrow &&
          eyebrow.top < bar.bottom &&
          eyebrow.right > bar.left &&
          eyebrow.left < bar.right,
      };
    });
    expect(m.rows).toBeLessThan(20);
    expect(m.eyebrow).toBeFalsy();
  });
}

// SCRUM-461 h6: the 44 px streak button pushed Back's bar into a second row (60 -> 116 px) on
// the lesson summary and the 2-player end screens at 320x568 signed in (12-character nickname,
// 4-digit points): Back and every item in one row, the bar as high as on main (60 px).
test('320x568 summary with Back, 1234 points, 12-character nickname, EN/SK: one bar row, 60 px high', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 320, height: 568 });
  for (const [sk, streak] of [
    [false, 3],
    [true, 365],
  ] as const) {
    await page.unrouteAll();
    await mockLessonApi(page, {
      account: mockAccount('Medvedik1234', { leaderboard: false }),
      progress: { points: 1234, streak, frozen: false, today: true },
      lessonId: 'd'.repeat(32),
      finish: (body) => ({
        points: 1234 + body.points,
        streak,
        frozen: false,
        today: true,
        added: body.points,
        warmUp: null,
        streakBefore: streak,
      }),
    });
    await page.goto(sk ? '/?lang=sk' : '/');
    await expect(page.locator('.streak-chip')).toBeVisible();
    await startMaths(page, sk ? 'sk' : 'en');
    await finishLesson(page);
    await expect(page.locator('.app-bar .back-button')).toBeVisible();
    await expect(page.locator('.summary-streak')).toBeVisible();
    await nextFrames(page);
    const m = await page.evaluate(() => {
      const tops = [
        ...document.querySelectorAll('.app-bar > :not(.app-bar-end), .app-bar-end > *'),
      ].map((e) => e.getBoundingClientRect().top);
      return {
        rows: Math.max(...tops) - Math.min(...tops),
        bar: document.querySelector('.app-bar')!.getBoundingClientRect().height,
      };
    });
    expect(m.rows, `${sk ? 'sk' : 'en'} ${streak}`).toBeLessThan(20);
    expect(m.bar, `${sk ? 'sk' : 'en'} ${streak}`).toBeLessThanOrEqual(60);
  }
});
