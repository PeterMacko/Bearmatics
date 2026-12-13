import { expect, test, type Browser, type Page } from '@playwright/test';
import { openTopic } from './support/course';
import { mockApi, mockSignedOut } from './support/mockApi';
import { mockProfileApi } from './support/profile';
import { SETTLE_WAIT_MS } from './support/timing';

// SCRUM-377 code review fixes: a window opened by a tap has one history entry of its own, so
// browser Back closes it even on the first page of a visit (M1); browser Back/Forward never adds
// an entry, the app undoes the move instead (M2); a reload in a lesson leaves one entry for its
// menu (L1); signing in on a sign-in page opened from a link replaces it (L2); a Back/Forward
// that keeps the screen leaves no scroll-to-top for the next lesson start (L6).

const path = (page: Page) => page.evaluate(() => location.pathname);
const entry = (page: Page) =>
  page.evaluate(
    () => history.state as { key: string; depth: number; window?: number; mark?: number } | null,
  );
const leaveDialog = (page: Page) => page.getByRole('dialog', { name: 'Leave this trail?' });
/** Marks the entry the page is on (the app never writes `mark`): a new entry has none. */
const markEntry = (page: Page) =>
  page.evaluate(() => history.replaceState({ ...history.state, mark: 1 }, ''));

/** A fresh browser tab (no history before the app) at `address`, signed out. */
async function fresh(
  browser: Browser,
  address: string,
  { viewport = { width: 390, height: 844 }, api = 'signed-out' as 'signed-out' | 'profile' } = {},
) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
  const page = await context.newPage();
  if (api === 'profile') await mockProfileApi(page);
  else await mockSignedOut(page, '401');
  await page.goto(address);
  await expect(page.locator('main h2').first()).toBeVisible();
  return page;
}

/**
 * Browser Back from the app's first entry leaves the app. Chromium goes to the blank page the
 * context opened with; Firefox has no entry before the first page (nothing changes).
 */
async function leavesTheApp(page: Page, from: string) {
  await page.goBack();
  if (test.info().project.name === 'firefox') {
    expect(await path(page)).toBe(from);
    expect((await entry(page))?.depth).toBe(0);
  } else await expect.poll(() => page.url()).toBe('about:blank');
}

test('M1: fresh tab on Home, Settings open: Back closes only Settings; the next Back leaves', async ({
  browser,
}) => {
  const page = await fresh(browser, '/en/');
  await page.locator('.settings-button').click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await path(page)).toBe('/en/');
  await expect(page.locator('.settings-button')).toBeFocused();
  await expect(page.getByRole('heading', { name: 'What shall we learn today?' })).toBeVisible();
  // Forward never opens the window again.
  await page.goForward();
  await expect.poll(async () => (await entry(page))?.window).toBeUndefined();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await leavesTheApp(page, '/en/');
});

test('M1: fresh tab on the profile, Dress your bear: Back closes it; the next Back leaves', async ({
  browser,
}) => {
  const page = await fresh(browser, '/en/profile', { api: 'profile' });
  await expect(page.locator('.profile-screen')).toBeVisible();
  const dress = page.getByRole('button', { name: 'Dress your bear' });
  await dress.click();
  await expect(dress).toHaveCount(0);
  await page.goBack();
  await expect(dress).toBeVisible();
  await expect(dress).toBeFocused();
  expect(await path(page)).toBe('/en/profile');
  await leavesTheApp(page, '/en/profile');
});

test('M1: a window closed by its own button leaves no entry: Back then leaves at once', async ({
  browser,
}) => {
  const page = await fresh(browser, '/en/logic/honey-hunt');
  await page.locator('.settings-button').click();
  await page.getByRole('button', { name: 'Close settings' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(async () => (await entry(page))?.window).toBeUndefined();
  await page.goForward(); // its old entry is stepped over, the window stays closed
  await expect.poll(async () => (await entry(page))?.window).toBeUndefined();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await leavesTheApp(page, '/en/logic/honey-hunt');
});

test('M1: level-age popup on a fresh menu: Back closes it; Start from under it leaves no window entry', async ({
  browser,
}) => {
  const page = await fresh(browser, '/en/logic/honey-hunt');
  const badge = page.locator('.level-option.level-2 .level-age');
  await badge.click();
  await expect(page.locator('.level-age-popup')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.level-age-popup')).toHaveCount(0);
  await expect.poll(() => path(page)).toBe('/en/logic/honey-hunt/2');
  await expect(page.getByRole('radio', { name: /Level 2/ })).toBeChecked();
  // Open it again, then start the lesson: the lesson's entry sits right on the menu's.
  await page.waitForTimeout(SETTLE_WAIT_MS); // the tap guard after the popup closed
  await badge.click();
  await expect(page.locator('.level-age-popup')).toBeVisible();
  await page.getByRole('button', { name: 'Let’s plan' }).click();
  await expect.poll(() => path(page)).toBe('/en/logic/honey-hunt/2/play');
  await expect
    .poll(async () => {
      const e = await entry(page);
      return [e?.key, e?.depth, e?.window];
    })
    .toEqual(['lesson:honey-hunt', 1, undefined]);
});

test('M2: Back in a lesson with work undoes the move (same entry, no new one); Stay and Back again keep it', async ({
  browser,
}) => {
  const page = await fresh(browser, '/en/maths/add-subtract');
  await page.getByRole('button', { name: 'Let’s count' }).click();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract/1/play');
  await page.getByRole('textbox').fill('7');
  await markEntry(page);
  const length = await page.evaluate(() => history.length);
  await page.goBack();
  await expect(leaveDialog(page)).toBeVisible();
  // Back on the lesson's own entry (not a copy pushed on top of the menu).
  await expect.poll(async () => (await entry(page))?.mark).toBe(1);
  expect(await path(page)).toBe('/en/maths/add-subtract/1/play');
  expect(await page.evaluate(() => history.length)).toBe(length);
  // The leave question up + Back again: it stays up, again on the same entry (QA383-01).
  await page.goBack();
  await expect.poll(async () => (await entry(page))?.mark).toBe(1);
  await expect(leaveDialog(page)).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveValue('7');
  expect(await page.evaluate(() => history.length)).toBe(length);
  // Then Leave: the same end as the app's Leave (the menu's own entry, the first one).
  await page.getByRole('button', { name: 'Choose a new trail' }).click();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract');
  await expect
    .poll(async () => {
      const e = await entry(page);
      return [e?.key, e?.depth];
    })
    .toEqual(['topic:add-subtract', 0]);
  await expect(page.locator('main h2').first()).toBeFocused();
});

test('M2: Back with Settings open over a menu returns to the menu’s own entry', async ({
  browser,
}) => {
  const page = await fresh(browser, '/en/');
  await openTopic(page, 'honey-hunt');
  await expect.poll(() => path(page)).toBe('/en/logic/honey-hunt');
  await markEntry(page);
  await page.locator('.settings-button').click();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(async () => (await entry(page))?.mark).toBe(1);
  // SCRUM-403: the menu's previous entry is its subject screen.
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/logic');
});

test('L1: a reload in a lesson leaves one entry for its menu', async ({ browser }) => {
  const page = await fresh(browser, '/en/');
  await openTopic(page, 'honey-hunt');
  await expect.poll(() => path(page)).toBe('/en/logic/honey-hunt');
  await page.getByRole('button', { name: 'Let’s plan' }).click();
  await expect.poll(() => path(page)).toBe('/en/logic/honey-hunt/1/play');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Let’s plan' })).toBeVisible();
  await expect
    .poll(async () => {
      const e = await entry(page);
      return [e?.key, e?.depth];
    })
    .toEqual(['topic:honey-hunt', 2]);
  // SCRUM-403: Back walks the subject screen, then Home.
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/logic');
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/');
  await expect(page.getByRole('heading', { name: 'What shall we learn today?' })).toBeVisible();
});

test('L2: signing in on a sign-in page opened from a link replaces it; Back leaves', async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  let signedIn = false;
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url()).pathname;
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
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
  await page.goto('/en/sign-in');
  await page.getByLabel('Username').fill('kid');
  await page.getByLabel('Password', { exact: true }).fill('honeyPot42');
  await page.locator('.account-form button[type="submit"]').click();
  // The password key is derived first (slow under a loaded test machine, Firefox above all).
  await expect.poll(() => path(page), { timeout: 20_000 }).toBe('/en/');
  await expect
    .poll(async () => {
      const e = await entry(page);
      return [e?.key, e?.depth];
    })
    .toEqual(['home', 0]);
  await leavesTheApp(page, '/en/');
  await expect(page.locator('.profile-screen')).toHaveCount(0);
});

/** Starts a lesson from a menu scrolled halfway down and returns the page's scrollY after. */
async function startFromScrolled(page: Page) {
  const room = await page.evaluate(
    () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
  );
  expect(room).toBeGreaterThan(40); // the menu must scroll for this check to mean anything
  const y = Math.floor(room / 2);
  await page.evaluate((to) => window.scrollTo(0, to), y);
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(y);
  await page.getByRole('button', { name: 'Let’s plan' }).click();
  await expect.poll(() => path(page)).toBe('/en/logic/honey-hunt/1/play');
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))));
  return page.evaluate(() => Math.round(window.scrollY));
}

test('L6: a Back/Forward that keeps the screen leaves the next lesson start as without it', async ({
  browser,
}) => {
  const size = { width: 320, height: 400 };
  // As main: the menu, scrolled, then the lesson starts.
  const plain = await fresh(browser, '/en/logic/honey-hunt', { viewport: size });
  const expected = await startFromScrolled(plain);
  // The same after Back from a lesson without work and Forward into that ended lesson (the
  // menu stays, nothing changes on screen).
  const page = await fresh(browser, '/en/logic/honey-hunt', { viewport: size });
  await page.getByRole('button', { name: 'Let’s plan' }).click();
  await expect.poll(() => path(page)).toBe('/en/logic/honey-hunt/1/play');
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Let’s plan' })).toBeVisible();
  await page.goForward();
  await expect.poll(() => path(page)).toBe('/en/logic/honey-hunt');
  await expect(page.getByRole('button', { name: 'Let’s plan' })).toBeVisible();
  await page.waitForTimeout(SETTLE_WAIT_MS); // the menu's tap guard after the screen change
  expect(await startFromScrolled(page)).toBe(expected);
  test.info().annotations.push({ type: 'lesson-start scrollY', description: String(expected) });
});

test('leaderboard on a fresh menu address: Back closes it, the next Back leaves', async ({
  browser,
}) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await mockApi(page, {
    nickname: 'Honeybear',
    points: 300,
    streak: 3,
    frozen: false,
    today: true,
    leaderboard: { rows: [], gapBefore: 0 },
  });
  await page.goto('/en/maths/add-subtract');
  await page.getByRole('button', { name: /^Leaderboard,/ }).click();
  await expect(page.getByRole('dialog', { name: 'Leaderboard' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Leaderboard,/ })).toBeFocused();
  await leavesTheApp(page, '/en/maths/add-subtract');
});
