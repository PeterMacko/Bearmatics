import { expect, test, type Browser, type Page } from '@playwright/test';
import { openMathematics } from './support/course';
import { mockSignedOut } from './support/mockApi';
import { SETTLE_WAIT_MS } from './support/timing';

// SCRUM-377 QA fixes (QA SCRUM-383):
// - QA383-01: Back (or Forward) while the leave question is up keeps it up, focus unchanged;
// - QA383-02: Back and Forward over an ended lesson, then the app's Back on the menu: one Home
//   entry (the app's Back goes back to it);
// - QA383-03: a corrected address keeps no query but the developer `?rooms=` override.

const path = (page: Page) => page.evaluate(() => location.pathname);
const entry = (page: Page) =>
  page.evaluate(
    () => history.state as { key: string; prevKey: string | null; depth: number } | null,
  );
const leaveDialog = (page: Page) => page.getByRole('dialog', { name: 'Leave this trail?' });
const length = (page: Page) => page.evaluate(() => history.length);

/** A fresh browser (no history), signed out, at `address`. */
async function fresh(browser: Browser, address = '/en/') {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await mockSignedOut(page, '401');
  await page.goto(address);
  await expect(page.locator('main h2').first()).toBeVisible();
  return page;
}

/** Browser Back from the app's first entry leaves the app (Firefox: nothing to go back to). */
async function leavesTheApp(page: Page) {
  await page.goBack();
  if (test.info().project.name === 'firefox') {
    expect(await path(page)).toBe('/en/');
    expect(await entry(page)).toMatchObject({ key: 'home', depth: 0 });
  } else await expect.poll(() => page.url()).toBe('about:blank');
}

test('QA383-01: Back and Forward while the leave question is up keep it up; Escape is Stay', async ({
  browser,
}) => {
  const page = await fresh(browser, '/en/maths/add-subtract');
  await page.getByRole('button', { name: 'Let’s count' }).click();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract/1/play');
  await page.getByRole('textbox').fill('7');
  const entries = await length(page);
  await page.goBack();
  await expect(leaveDialog(page)).toBeVisible();
  await expect.poll(async () => (await entry(page))?.key).toBe('lesson:add-subtract');
  // Focus moved by the child stays where it is.
  const leave = page.getByRole('button', { name: 'Choose a new trail' });
  await leave.focus();
  await page.goBack();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await expect(leaveDialog(page)).toBeVisible();
  await expect(leave).toBeFocused();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract/1/play');
  await page.goForward();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await expect(leaveDialog(page)).toBeVisible();
  await expect(leave).toBeFocused();
  expect(await path(page)).toBe('/en/maths/add-subtract/1/play');
  expect(await length(page)).toBe(entries);
  // Escape is still Stay.
  await page.keyboard.press('Escape');
  await expect(leaveDialog(page)).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveValue('7');
  // The question from the app's Back (its own entry): Back keeps it up as well; Leave leaves.
  await page.getByRole('button', { name: 'Choose level' }).click();
  await expect(leaveDialog(page)).toBeVisible();
  await page.goBack();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await expect(leaveDialog(page)).toBeVisible();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract/1/play');
  await leave.click();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract');
  await expect
    .poll(async () => {
      const e = await entry(page);
      return [e?.key, e?.depth];
    })
    .toEqual(['topic:add-subtract', 0]);
});

for (const slovak of [false, true])
  test(`QA383-02: Back, Back, Forward, Forward over an ended lesson, then the app's Back: one Home entry${slovak ? ' (Slovak switch)' : ''}`, async ({
    browser,
  }) => {
    const lang = slovak ? 'sk' : 'en';
    const page = await fresh(browser);
    await openMathematics(page);
    await expect.poll(() => path(page)).toBe('/en/maths/add-subtract');
    await page.locator('.level-options label').nth(2).click();
    await expect.poll(() => path(page)).toBe('/en/maths/add-subtract/3');
    if (slovak) {
      await page.locator('.settings-button').click();
      await page.getByRole('button', { name: 'Slovenčina' }).click();
      await page.getByRole('button', { name: 'Zavrieť nastavenia' }).click();
      await expect.poll(() => path(page)).toBe('/sk/maths/add-subtract/3');
      await expect.poll(async () => (await entry(page))?.depth).toBe(2);
    }
    await page.waitForTimeout(SETTLE_WAIT_MS);
    await page.getByRole('button', { name: slovak ? 'Začať počítať' : 'Let’s count' }).click();
    await expect.poll(() => path(page)).toBe(`/${lang}/maths/add-subtract/3/play`);
    await page.goBack();
    await expect.poll(() => path(page)).toBe(`/${lang}/maths/add-subtract/3`);
    // SCRUM-403: Home → Maths → Add & subtract: two Backs to Home, two Forwards back.
    await page.goBack();
    await expect.poll(() => path(page)).toBe(`/${lang}/maths`);
    await page.goBack();
    await expect.poll(() => path(page)).toBe(`/${lang}/`);
    await page.goForward();
    await expect.poll(() => path(page)).toBe(`/${lang}/maths`);
    await page.goForward();
    await expect.poll(() => path(page)).toBe(`/${lang}/maths/add-subtract/3`);
    await page.goForward();
    await expect.poll(async () => (await entry(page))?.key).toBe('topic:add-subtract');
    await expect
      .poll(async () => {
        const e = await entry(page);
        return [e?.prevKey, e?.depth];
      })
      .toEqual(['subject:maths', 2]);
    await page.waitForTimeout(SETTLE_WAIT_MS);
    await page.locator('.app-bar button').first().click();
    await expect.poll(() => path(page)).toBe(`/${lang}/maths`);
    await page.locator('.app-bar button').first().click();
    await expect.poll(() => path(page)).toBe(`/${lang}/`);
    await expect
      .poll(async () => {
        const e = await entry(page);
        return [e?.key, e?.depth];
      })
      .toEqual(['home', 0]);
    if (!slovak) await leavesTheApp(page);
  });

test('QA383-02: from a menu opened by a link, Back and Forward over a lesson leave the app’s Back as it was', async ({
  browser,
}) => {
  const page = await fresh(browser, '/en/maths/add-subtract/3');
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await page.getByRole('button', { name: 'Let’s count' }).click();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract/3/play');
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract/3');
  await page.goForward();
  await expect.poll(async () => (await entry(page))?.key).toBe('topic:add-subtract');
  await page.waitForTimeout(SETTLE_WAIT_MS);
  // SCRUM-403: the topic menu's parent is its subject (pushed on top of the linked menu).
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect.poll(() => path(page)).toBe('/en/maths');
  await expect.poll(async () => (await entry(page))?.prevKey).toBe('topic:add-subtract');
  // Browser Back: the menu it came from (no second subject screen).
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract/3');
  await expect.poll(async () => (await entry(page))?.depth).toBe(0);
});

test('QA383-03: corrected addresses drop the query except the developer ?rooms= override', async ({
  browser,
}) => {
  const rooms = encodeURIComponent('ws://127.0.0.1:9');
  const cases: [string, string][] = [
    ['/?lang=xx', '/en/'],
    ['/?account=', '/en/'],
    ['/?lang=sk&x=1', '/sk/'],
    ['/en/logic?utm_source=mail', '/en/logic'],
    [`/?lang=sk&rooms=${rooms}&account=`, `/sk/?rooms=${rooms}`],
  ];
  for (const [address, corrected] of cases) {
    const page = await fresh(browser, address);
    await expect
      .poll(() => page.evaluate(() => location.pathname + location.search))
      .toBe(corrected);
    await page.context().close();
  }
});
