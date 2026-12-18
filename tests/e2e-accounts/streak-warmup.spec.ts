import { expect, test, type Page } from '@playwright/test';
import { createAccount, uniqueName } from '../e2e/support/account';
import { badge } from '../e2e/support/bar';
import { openTopic } from '../e2e/support/course';
import { answerFor } from '../e2e/support/maths';

// SCRUM-467: a frozen streak warms up by itself on the next finished lesson (real server + local
// database). The preview-only streak setter (POST /api/test/streak, on in the local test server)
// makes the streak frozen; the next day's +1 is covered by the server tests (no faked clock here).

/** Calls the streak setter from the page (same origin: the session cookie and Origin go along). */
const setStreak = (page: Page, body: Record<string, unknown>) =>
  page.evaluate(async (sent) => {
    const response = await fetch('/api/test/streak', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(sent),
    });
    return { status: response.status, body: await response.json() };
  }, body);

const progress = (page: Page) => page.evaluate(async () => (await fetch('/api/progress')).json());

/** The points in the bar's badge name ("Bear badge 6, 185 points" / "No bear badge yet, 4 points"). */
async function barPoints(page: Page): Promise<number> {
  const name = (await badge(page).getAttribute('aria-label')) ?? '';
  const match = /, (\d+) points?$/.exec(name);
  expect(match, name).not.toBeNull();
  return Number(match![1]);
}

async function playFive(page: Page) {
  await openTopic(page, 'add-subtract');
  await page.getByRole('radio', { name: '5 exercises', exact: true }).check();
  await page.getByRole('button', { name: 'Let\u2019s count' }).click();
  for (let i = 0; i < 5; i++) {
    await page.getByRole('textbox').fill(String(await answerFor(page)));
    await page.getByRole('button', { name: 'Check answer', exact: true }).click();
    await page.getByRole('button', { name: /^(Next exercise|See how you did)$/ }).click();
  }
  await expect(page.getByRole('heading', { name: 'Look how far you\u2019ve come!' })).toBeVisible();
}

test('SCRUM-467: a lesson on a frozen streak warms it up without a question: full screen −N, streak stays, bar drops by the cost', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/');
  await createAccount(page, uniqueName('warm'));
  // Streak 10 with 2 missed days and 200 points: frozen.
  const set = await setStreak(page, { streak: 10, missed: 2, points: 200 });
  expect(set).toEqual({
    status: 200,
    body: expect.objectContaining({ points: 200, streak: 10, frozen: true, today: false }),
  });
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main controls' });
  await expect(
    nav.getByRole('button', {
      name: 'Streak 10 days, frozen. Finish one lesson to warm up your streak',
    }),
  ).toBeVisible();
  await expect(badge(page)).toHaveAccessibleName(/, 200 points$/);
  const finishes: Record<string, unknown>[] = [];
  page.on('response', async (response) => {
    if (response.url().endsWith('/api/progress/lessons/finish'))
      finishes.push(await response.json());
  });
  await playFive(page);
  const summaryStreak = page.getByRole('main').locator('.summary-streak');
  await expect(summaryStreak).toHaveAccessibleName('Streak 10 days');
  await expect(summaryStreak.locator('.summary-streak-days')).toHaveText('10');
  // SCRUM-467: the frozen honey stays on the summary until the warm-up's full screen.
  await expect(summaryStreak).toHaveClass(/frozen/);
  await expect.poll(() => finishes.length).toBe(1);
  const reply = finishes[0] as { added: number; points: number; warmUp: unknown };
  const { added } = reply;
  expect(added).toBeGreaterThan(0);
  // Points = before + added - cost, cost = min(10 x 2, 10% of the points after the lesson).
  const cost = Math.min(20, Math.floor((200 + added) / 10));
  expect(reply).toMatchObject({
    streak: 10,
    today: true,
    warmUp: { cost, missed: 2 },
    streakBefore: 10,
  });
  // After the points fill: the full screen with "−N points"; the bar shows before + added.
  const full = page.getByRole('dialog', { name: `Honey warmed up! −${cost} points` });
  await expect(full).toBeVisible({ timeout: 8000 });
  await expect(full).toContainText(`Honey warmed up! −${cost} points`);
  await expect(page.locator('.app-bar .bar-progress-points')).toHaveText(String(200 + added));
  await expect(page.locator('main')).toHaveAttribute('inert', '');
  await expect(page.locator('.honey-drops')).toHaveCount(0);
  // It closes by itself; the bar drops by the cost; focus on the summary's main button.
  await expect(full).toHaveCount(0, { timeout: 6000 });
  await expect(page.getByRole('button', { name: 'Play again' })).toBeFocused();
  await expect(page.locator('.app-bar .bar-progress-points')).toHaveText(
    String(200 + added - cost),
  );
  await expect(summaryStreak).toHaveClass(/normal/);
  await expect(nav.getByRole('button', { name: 'Streak 10 days' })).toBeVisible();
  await expect.poll(() => barPoints(page)).toBe(200 + added - cost);
  expect(await progress(page)).toMatchObject({
    points: 200 + added - cost,
    streak: 10,
    frozen: false,
    today: true,
  });
  // A second lesson the same day: no second payment, still 10, no window.
  await page.getByRole('button', { name: 'Play again' }).click();
  for (let i = 0; i < 5; i++) {
    await page.getByRole('textbox').fill(String(await answerFor(page)));
    await page.getByRole('button', { name: 'Check answer', exact: true }).click();
    await page.getByRole('button', { name: /^(Next exercise|See how you did)$/ }).click();
  }
  await page.waitForTimeout(5000);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.honey-drops')).toHaveCount(0);
  expect(finishes).toHaveLength(2);
  expect(finishes[1]).toMatchObject({ streak: 10, warmUp: null, streakBefore: 10 });
  const second = (finishes[1] as { added: number }).added;
  await expect.poll(() => barPoints(page)).toBe(200 + added - cost + second);
});

// SCRUM-467 review (fails on dc5fed3: the summary said "New badge!" for badge 6 although the
// payment took the bar back to badge 5): the fill crosses badge 6 (205 points), the cost takes
// it back below; the summary never claims the lost badge.
test('SCRUM-467 review: a warm-up whose cost falls back below a badge reached by the fill shows no "New badge!"', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await createAccount(page, uniqueName('lost'));
  // 204 points, one below badge 6; 2 missed days: cost = min(20, 10% of the total) = 20.
  const set = await setStreak(page, { streak: 10, missed: 2, points: 204 });
  expect(set.body).toMatchObject({ points: 204, frozen: true });
  await page.goto('/');
  await expect(badge(page)).toHaveAccessibleName('Bear badge 5, 204 points');
  const finishes: { added: number; warmUp: { cost: number } | null }[] = [];
  page.on('response', async (response) => {
    if (response.url().endsWith('/api/progress/lessons/finish'))
      finishes.push(await response.json());
  });
  // Records every "New badge" item that ever shows (the summary is rebuilt during the lesson).
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { newBadges: string[] }).newBadges = seen;
    new MutationObserver(() => {
      for (const item of document.querySelectorAll('.new-badge'))
        seen.push(item.getAttribute('aria-label') ?? '');
    }).observe(document.body, { childList: true, subtree: true });
  });
  await playFive(page);
  await expect.poll(() => finishes.length).toBe(1);
  const { added, warmUp } = finishes[0];
  // The fill crosses 205 and the payment takes the total back below it.
  expect(added).toBeGreaterThan(0);
  expect(added).toBeLessThan(21);
  expect(warmUp).toEqual({ cost: 20, missed: 2 });
  const full = page.getByRole('dialog', { name: 'Honey warmed up! −20 points' });
  await expect(full).toBeVisible({ timeout: 8000 });
  await expect(page.locator('.app-bar .bar-progress-points')).toHaveText(String(204 + added));
  await expect(full).toHaveCount(0, { timeout: 6000 });
  await expect.poll(() => barPoints(page)).toBe(184 + added);
  await expect(badge(page)).toHaveAccessibleName(`Bear badge 5, ${184 + added} points`);
  // The fanfare + chime moment (~2.2 s) and the end of the shrink are over.
  await page.waitForTimeout(1500);
  await expect(page.locator('.new-badge')).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as unknown as { newBadges: string[] }).newBadges),
  ).toEqual([]);
});

test('SCRUM-467: the old unlock answer route is gone (404) and changes nothing', async ({
  page,
}) => {
  await page.goto('/');
  await createAccount(page, uniqueName('old'));
  await setStreak(page, { streak: 4, missed: 1, points: 100 });
  const old = await page.evaluate(async () => {
    const response = await fetch('/api/progress/streak', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ unlock: true, cost: 10 }),
    });
    return { status: response.status, body: await response.json() };
  });
  expect(old).toEqual({ status: 404, body: { error: 'not_found' } });
  expect(await progress(page)).toMatchObject({ points: 100, streak: 4, frozen: true });
});

// SCRUM-468: a milestone day opens the full-screen pour once, after the points fill.
for (const reduced of [false, true])
  test(`SCRUM-468: streak 29 played yesterday -> lesson -> pour "30 days in a row!" closes by itself${reduced ? ' (reduce motion)' : ''}`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await createAccount(page, uniqueName(reduced ? 'still' : 'pour'));
    const set = await setStreak(page, { streak: 29, missed: 0, points: 120 });
    expect(set.body).toMatchObject({ streak: 29, frozen: false, today: false });
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Main controls' });
    await expect(nav.getByRole('button', { name: /^Streak 29 days\./ })).toBeVisible();
    await playFive(page);
    const full = page.getByRole('dialog', { name: '30 days in a row!' });
    await expect(full).toBeVisible({ timeout: 8000 });
    await expect(full).toHaveAttribute('data-kind', 'pour');
    await expect(page.locator('main')).toHaveAttribute('inert', '');
    await expect(page.locator('.summary-streak .summary-streak-days')).toHaveText('30');
    await expect(page.locator('.honey-drops')).toHaveCount(0);
    const moving = await page.evaluate(() => document.getAnimations().length);
    if (reduced) {
      await expect(full).toHaveAttribute('data-still', 'true');
      expect(moving).toBe(0);
    } else expect(moving).toBeGreaterThan(0);
    // Said once: the full screen's name; no live region repeats it.
    expect(
      await page.evaluate(
        () =>
          [...document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')].filter(
            (el) => el.textContent?.includes('days in a row'),
          ).length,
      ),
    ).toBe(0);
    await expect(full).toHaveCount(0, { timeout: 6000 });
    await expect(page.getByRole('button', { name: 'Play again' })).toBeFocused();
    await expect(nav.getByRole('button', { name: 'Streak 30 days' })).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

// AC13: the preview-only Test streak form in the streak window (the account test server has
// the setter, like the previews).
test('AC13: the Test streak form in the streak window sets the streak, frozen and points', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await createAccount(page, uniqueName('form'));
  const nav = page.getByRole('navigation', { name: 'Main controls' });
  await nav.getByRole('button', { name: /^No streak yet/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Streak' });
  const form = dialog.getByRole('form', { name: 'Test streak' });
  await expect(form).toBeVisible();
  await form.getByLabel('Streak', { exact: true }).fill('120');
  await form.getByLabel('Played today').check();
  await form.getByLabel('Points').fill('300');
  await form.getByRole('button', { name: 'Apply' }).click();
  await expect(form.getByText('Applied.')).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Streak 120 days' })).toBeAttached();
  await expect(dialog.getByText('Your hive is full!')).toBeVisible();
  await expect(dialog.locator('.honey-scene .honey-hive')).toHaveCount(1);
  expect(await progress(page)).toMatchObject({ streak: 120, today: true, points: 300 });
  // Frozen: 2 missed days.
  await form.getByLabel('Missed days').fill('2');
  await form.getByLabel('Played today').uncheck();
  await form.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog.getByText('Finish a lesson to warm up your honey.')).toBeVisible();
  expect(await progress(page)).toMatchObject({ streak: 120, frozen: true, points: 300 });
  await page.keyboard.press('Escape');
  await expect(nav.getByRole('button', { name: /^Streak 120 days, frozen/ })).toBeFocused();
});
