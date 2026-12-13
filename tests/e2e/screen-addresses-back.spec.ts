import { expect, test, type Browser, type Page } from '@playwright/test';
import { openTopic } from './support/course';
import { mockApi, mockSignedOut } from './support/mockApi';
import { startPexeso } from './support/pexeso';
import { mockProfileApi, openProfile, stubRandom } from './support/profile';
import { SETTLE_WAIT_MS } from './support/timing';

// SCRUM-377 (SCRUM-381): browser Back in a lesson with work asks the app's leave question; Back
// with a window open closes only that window; after leaving a lesson, Bear picks or an account
// form, walking Back never meets them again; the About link survives the history layer.

const path = (page: Page) => page.evaluate(() => location.pathname);
const entry = (page: Page) =>
  page.evaluate(() => history.state as { key: string; depth: number } | null);
const leaveDialog = (page: Page) => page.getByRole('dialog', { name: 'Leave this trail?' });

/** A fresh browser (no history), signed out, at `address`. */
async function fresh(browser: Browser, address = '/en/') {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => {
    localStorage.setItem('bearmatics-logic-demo-seen', '1');
    if (!localStorage.getItem('bearmatics-bear-picks'))
      localStorage.setItem('bearmatics-bear-picks', JSON.stringify({ age: 9, size: 5 }));
  });
  const page = await context.newPage();
  await mockSignedOut(page, '401');
  await page.goto(address);
  await expect(page.locator('main h2').first()).toBeVisible();
  return page;
}

/** Starts a Maths level 1 lesson from the Maths menu and types an answer (work, not checked). */
async function mathsWithWork(page: Page) {
  await page.getByRole('button', { name: 'Let’s count' }).click();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract/1/play');
  await page.getByRole('textbox').fill('7');
}

/**
 * Browser Back from the app's first entry leaves the app. Chromium goes to the blank page the
 * context opened with; Firefox has no entry before the first page: goBack returns at once and
 * nothing changes (no wait needed, the entry is checked as it is).
 */
async function leavesTheApp(page: Page) {
  await page.goBack();
  if (test.info().project.name === 'firefox') {
    expect(await path(page)).toBe('/en/');
    expect(await entry(page)).toMatchObject({ key: 'home', depth: 0 });
  } else await expect.poll(() => page.url()).toBe('about:blank');
}

/** The browser's Back while the app keeps the screen: the address comes back to `stays`. */
async function backStays(page: Page, stays: string) {
  await page.goBack();
  await expect.poll(() => path(page)).toBe(stays);
}

test('lesson with work: Back asks the leave question; Stay keeps the answer and address; Leave goes to the menu', async ({
  browser,
}) => {
  const page = await fresh(browser, '/en/maths/add-subtract');
  await mathsWithWork(page);
  await page.getByRole('textbox').focus();
  await backStays(page, '/en/maths/add-subtract/1/play');
  await expect(leaveDialog(page)).toBeVisible();
  // The same dialog, copy and focus as the app's Back.
  await expect(leaveDialog(page)).toContainText('Your progress in this session will be lost.');
  await expect(page.getByRole('button', { name: 'Keep practising' })).toBeFocused();
  await page.getByRole('button', { name: 'Keep practising' }).click();
  await expect(leaveDialog(page)).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveValue('7');
  expect(await path(page)).toBe('/en/maths/add-subtract/1/play');
  // Leave question up + Back again: the question stays up (QA383-01).
  await backStays(page, '/en/maths/add-subtract/1/play');
  await expect(leaveDialog(page)).toBeVisible();
  await backStays(page, '/en/maths/add-subtract/1/play');
  await expect(leaveDialog(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Keep practising' })).toBeFocused();
  await expect(page.getByRole('textbox')).toHaveValue('7');
  // Then Leave: the level menu, like the app's Leave.
  await page.getByRole('button', { name: 'Choose a new trail' }).click();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract');
  await expect(page.getByRole('button', { name: 'Let’s count' })).toBeVisible();
  await expect(page.locator('main h2').first()).toBeFocused();
  await expect.poll(async () => (await entry(page))?.depth).toBe(0);
});

test('lesson with work at 200% text: the leave question after Back fits and works', async ({
  browser,
}) => {
  const page = await fresh(browser, '/en/maths/add-subtract');
  await page.addStyleTag({ content: 'html{font-size:200% !important}' });
  await mathsWithWork(page);
  await backStays(page, '/en/maths/add-subtract/1/play');
  const dialog = leaveDialog(page);
  await expect(dialog).toBeVisible();
  // Whole inside the window, across and down: the heading and both buttons.
  await expect(dialog.getByRole('heading', { name: 'Leave this trail?' })).toBeInViewport({
    ratio: 1,
  });
  for (const name of ['Keep practising', 'Choose a new trail']) {
    const button = dialog.getByRole('button', { name });
    await expect(button).toBeInViewport({ ratio: 1 });
    const box = (await button.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
  }
  await dialog.getByRole('button', { name: 'Keep practising' }).click();
  await expect(page.getByRole('textbox')).toHaveValue('7');
});

test('Bear picks lesson with work: Back asks; Leave ends on the first Home entry', async ({
  browser,
}) => {
  const page = await fresh(browser);
  await page.getByRole('button', { name: 'Bear picks a game' }).click();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  // A Maths game (age 9 has four: Add & subtract 4-5, Multiply & divide 1-2; SCRUM-403 shows
  // the topic), so there is a text field to type into.
  const maths = /^(Add & subtract|Multiply & divide)$/;
  for (let i = 0; i < 200; i++) {
    const topic = await page.locator('.pick-game-course').textContent();
    if (maths.test(topic ?? '')) break;
    await page.getByRole('button', { name: 'Choose another' }).press('Enter');
  }
  await expect(page.locator('.pick-game-course')).toHaveText(maths);
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect.poll(() => path(page)).toBe('/en/bear-picks/play');
  await page.getByRole('textbox').fill('7');
  await backStays(page, '/en/bear-picks/play');
  await expect(leaveDialog(page)).toBeVisible();
  await page.getByRole('button', { name: 'Keep practising' }).click();
  await expect(page.getByRole('textbox')).toHaveValue('7');
  await backStays(page, '/en/bear-picks/play');
  await page.getByRole('button', { name: 'Choose a new trail' }).click();
  // Home, on its first entry: no second Home in the history.
  await expect.poll(() => path(page)).toBe('/en/');
  await expect.poll(async () => await entry(page)).toMatchObject({ key: 'home', depth: 0 });
  await expect(page.getByRole('heading', { name: 'What shall we learn today?' })).toBeVisible();
});

test('Bear picks Stop: history reads Home, Bear picks (Back from Home leaves the app)', async ({
  browser,
}) => {
  const page = await fresh(browser);
  await page.getByRole('button', { name: 'Bear picks a game' }).click();
  await expect.poll(() => path(page)).toBe('/en/bear-picks');
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect.poll(() => path(page)).toBe('/en/');
  await expect.poll(async () => await entry(page)).toMatchObject({ key: 'home', depth: 0 });
  // Forward is Bear picks (its first screen again); Back from Home leaves the app.
  await page.goForward();
  await expect.poll(() => path(page)).toBe('/en/bear-picks');
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/');
  await expect.poll(async () => await entry(page)).toMatchObject({ key: 'home', depth: 0 });
  await leavesTheApp(page);
});

test('Settings open: Back closes only Settings (focus on the gear); the next Back changes the screen', async ({
  browser,
}) => {
  const page = await fresh(browser);
  await openTopic(page, 'honey-hunt');
  await expect.poll(() => path(page)).toBe('/en/logic/honey-hunt');
  await page.locator('.settings-button').click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  await backStays(page, '/en/logic/honey-hunt');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.settings-button')).toBeFocused();
  await expect(page.locator('.logic-home, main h2').first()).toBeVisible();
  // SCRUM-403: the topic menu's previous screen is its subject.
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/logic');
  await expect(page.locator('main h2').first()).toBeFocused();
});

test('hint open in a lesson: Back closes the hint, the lesson and its answer stay', async ({
  browser,
}) => {
  const page = await fresh(browser, '/en/maths/add-subtract');
  await mathsWithWork(page);
  await page.getByRole('button', { name: 'Show a hint' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await backStays(page, '/en/maths/add-subtract/1/play');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveValue('7');
  await expect(page.getByRole('button', { name: 'Show a hint' })).toBeFocused();
});

test('Pexeso help open: Back closes the help, the board stays', async ({ browser }) => {
  const page = await fresh(browser);
  await startPexeso(page, 6);
  await page.getByRole('button', { name: 'How to play' }).click();
  await expect(page.getByRole('dialog', { name: 'Matching pairs' })).toBeVisible();
  await backStays(page, '/en/memory/matching-pairs/1/play');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.pexeso-card').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'How to play' })).toBeFocused();
});

test('leaderboard open: Back closes it and keeps the menu', async ({ page }) => {
  await mockApi(page, {
    nickname: 'Honeybear',
    points: 300,
    streak: 3,
    frozen: false,
    today: true,
    leaderboard: { rows: [], gapBefore: 0 },
  });
  await page.goto('/');
  await openTopic(page, 'add-subtract');
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract');
  await page.getByRole('button', { name: /^Leaderboard,/ }).click();
  await expect(page.getByRole('dialog', { name: 'Leaderboard' })).toBeVisible();
  await backStays(page, '/en/maths/add-subtract');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Leaderboard,/ })).toBeFocused();
});

test('dress-up view: Back closes it like the app’s Back (the profile stays)', async ({ page }) => {
  await mockProfileApi(page);
  await openProfile(page);
  await expect.poll(() => path(page)).toBe('/en/profile');
  const dress = page.getByRole('button', { name: 'Dress your bear' });
  await dress.click();
  await expect(dress).toHaveCount(0);
  await backStays(page, '/en/profile');
  await expect(dress).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dress your bear' })).toBeFocused();
});

test('sign in: walking Back never shows the sign-in form again', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  let signedIn = false;
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url()).pathname;
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const account = { kind: 'password', username: 'kid', nickname: 'Honeybear', email: null };
    const look = { fur: 1, background: 1, head: 2, neck: 0, eyes: 0 };
    if (url === '/api/auth/signin') {
      signedIn = true;
      return json({ account: { ...account, look } });
    }
    if (url === '/api/me') return json({ account: signedIn ? { ...account, look } : null });
    if (url === '/api/progress') return json({ points: 0, streak: 0, frozen: false, today: false });
    return json({ available: false });
  });
  await page.goto('/en/');
  await page.getByRole('button', { name: 'Bear picks a game' }).click();
  await expect.poll(() => path(page)).toBe('/en/bear-picks');
  await page.locator('.account-button').click();
  await expect.poll(() => path(page)).toBe('/en/sign-in');
  await page.getByLabel('Username').fill('kid');
  await page.getByLabel('Password', { exact: true }).fill('honeyPot42');
  await page.locator('.account-form button[type="submit"]').click();
  // The password key is derived first (slow under a loaded test machine, Firefox above all).
  await expect.poll(() => path(page), { timeout: 20_000 }).toBe('/en/');
  await expect.poll(async () => await entry(page)).toMatchObject({ key: 'home', depth: 0 });
  // Back leaves the app: the form (and Bear picks under it) are only ahead.
  await leavesTheApp(page);
  await expect(page.locator('.account-form')).toHaveCount(0);
});

test('sign out: Back from sign-in goes Home, never to the profile', async ({ page }) => {
  await stubRandom(page);
  await mockProfileApi(page);
  await openProfile(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  const window = page.getByRole('dialog', { name: 'Sign out' });
  await window.getByRole('textbox').fill('38');
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await window.getByRole('button', { name: 'Sign out' }).click();
  await expect.poll(() => path(page)).toBe('/en/sign-in');
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/');
  await expect(page.locator('.profile-screen')).toHaveCount(0);
});

test('About link: the page leaves for About; Back returns and addresses work again', async ({
  browser,
}) => {
  const page = await fresh(browser, '/en/logic/honey-hunt');
  await page.locator('.settings-button').click();
  await page.getByRole('link', { name: 'About Bearmatics' }).click();
  await expect.poll(() => path(page)).toBe('/about/en');
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/logic/honey-hunt');
  await expect(page.locator('main h2').first()).toBeVisible();
  // A page restored from the browser's cache still shows Settings open: close it.
  if (await page.getByRole('dialog', { name: 'Settings' }).count())
    await page.getByRole('button', { name: 'Close settings' }).click();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect.poll(() => path(page)).toBe('/en/logic');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect.poll(() => path(page)).toBe('/en/');
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await page.getByRole('button', { name: 'Maths', exact: true }).click();
  await expect.poll(() => path(page)).toBe('/en/maths');
});
