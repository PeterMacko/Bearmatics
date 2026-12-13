import { expect, test, type Page } from '@playwright/test';
import { backHome, openSubject, openTopic, type Subject, type Topic } from './support/course';
import { ALL_DEVICES } from './support/devices';
import { setLanguage } from './support/language';
import { mockAccount } from './support/mockApi';

// SCRUM-71 follow-ups: the course heading, the contained menus (the page never scrolls), the course
// cards on short windows and at 200% text, signed in and signed out (SCRUM-77, SCRUM-141,
// SCRUM-333).

/** SCRUM-333: the course intro (signed out: the sign-in note) stays fully visible, and every
 * course card can be scrolled fully into view inside the card list (the page itself never
 * scrolls). Returns how much of the list is hidden. */
async function cardsReachable(page: Page) {
  await expect(page.locator('.course-choice .menu-heading .intro')).toBeInViewport({ ratio: 1 });
  const cards = page.locator('.course-option');
  // SCRUM-403: the four subjects and "Games for two" (SCRUM-368).
  await expect(cards).toHaveCount(5);
  const hidden = await page
    .locator('.course-options')
    .evaluate((list) => list.scrollHeight - list.clientHeight);
  for (const card of await cards.all()) {
    await card.evaluate((c) => c.scrollIntoView({ block: 'nearest' }));
    await expect(card).toBeInViewport({ ratio: 1 });
    expect((await card.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
  ).toBeLessThanOrEqual(1);
  await page.locator('.course-options').evaluate((list) => (list.scrollTop = 0));
  return hidden;
}

/** SCRUM-403: today's course menus are topic menus (Maths = Add & subtract, Logic = Honey hunt). */
const TOPIC_OF: Record<string, Topic> = {
  'Small maths': 'small-maths',
  Logic: 'honey-hunt',
  Maths: 'add-subtract',
  English: 'words',
  'Word search': 'word-search',
};

test('tall window keeps the full heading with its intro', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/');
  for (const course of ['Maths', 'English']) {
    await openTopic(page, TOPIC_OF[course]);
    await expect(page.locator('.workspace')).not.toHaveAttribute('data-menu-compact');
    await expect(page.locator('.menu-heading .intro')).toBeVisible();
    await backHome(page);
  }
});

// SCRUM-77 QA D1/D2: while the menu is "contained", the page itself never scrolls
// (course choice, Small maths, Logic, Maths, English and Word search), including the sizes that
// used to break.
for (const [width, height] of [
  [1280, 520],
  [1280, 400],
  [1000, 440],
  [820, 460],
  [733, 640],
  [640, 720],
  [844, 390],
])
  test(`no page scroll while contained at ${width}x${height} on every menu screen`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    for (const course of [null, 'Small maths', 'Logic', 'Maths', 'English', 'Word search']) {
      if (course) await openTopic(page, TOPIC_OF[course]);
      const workspace = page.locator('.workspace');
      await expect(workspace).toHaveAttribute('data-menu-mode', /contained|flow/);
      const state = await page.evaluate(() => ({
        mode: document.querySelector<HTMLElement>('.workspace')!.dataset.menuMode,
        overflow: document.documentElement.scrollHeight - innerHeight,
      }));
      if (state.mode === 'contained')
        expect(state.overflow, `${course ?? 'courses'}`).toBeLessThanOrEqual(1);
      if (course) await backHome(page);
    }
  });

// SCRUM-403: the subject screens, at the same sizes (own tests: short under full-suite load).
for (const [width, height] of [
  [1280, 520],
  [1280, 400],
  [1000, 440],
  [820, 460],
  [733, 640],
  [640, 720],
  [844, 390],
])
  test(`no page scroll while contained at ${width}x${height} on every subject screen`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    for (const subject of ['maths', 'logic', 'memory', 'english'] as Subject[]) {
      await openSubject(page, subject);
      const state = await page.evaluate(() => ({
        mode: document.querySelector<HTMLElement>('.workspace')!.dataset.menuMode,
        overflow: document.documentElement.scrollHeight - innerHeight,
      }));
      if (state.mode === 'contained') expect(state.overflow, subject).toBeLessThanOrEqual(1);
      await page.locator('.app-bar .back-button').click();
      await expect(page.locator('.course-choice')).toBeVisible();
    }
  });

// SCRUM-77 QA D3: very short wide windows keep list-only scrolling wherever a level fits
// (the tall decorative bear must not force page flow). Narrower columns at 320 px high
// legitimately need page flow for the maths/English lists, so only the QA cases are listed.
for (const [width, height, screens] of [
  [1280, 320, ['courses', 'Maths', 'English']],
  [1366, 300, ['courses', 'Maths', 'English']],
  [1100, 320, ['courses', 'Maths']],
  [1000, 320, ['courses']],
  [820, 320, ['courses']],
] as const)
  test(`very short wide ${width}x${height} keeps the level list scrolling (${screens.join(', ')})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    for (const screen of screens) {
      if (screen !== 'courses') await openTopic(page, TOPIC_OF[screen]);
      await expect(page.locator('.workspace'), screen).toHaveAttribute(
        'data-menu-mode',
        'contained',
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
      ).toBeLessThanOrEqual(1);
      if (screen !== 'courses') {
        await expect(page.locator('.start-button')).toBeInViewport({ ratio: 1 });
        await backHome(page);
      }
    }
  });

// SCRUM-141 QA146-01: on short landscape phones all course cards (five since SCRUM-241) were
// fully visible without scrolling the card list. SCRUM-333 (Peter): the intro line (signed out:
// the sign-in note) now stays visible there too, and the cards may scroll inside their list:
// every card is reachable in full, the page never scrolls.
for (const [width, height] of [
  [844, 390],
  [568, 320],
  [733, 500],
] as const)
  for (const lang of ['en', 'sk'])
    test(`intro visible and all five cards reachable at ${width}x${height} ${lang}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      if (lang === 'sk') await setLanguage(page, 'Slovenčina', { gear: 'name', close: 'button' });
      await cardsReachable(page);
    });

// QA271-03: at 200% text on the phone the course detail runs under the icon (full card width),
// so the cards are shorter: with four cards the list hid at most 200 px (277-351 px before the
// fix). SCRUM-241 adds a fifth card (about 150 px at 200%): the list may hide that card more,
// at most 200 px plus the fifth card's height and gap. SCRUM-309 puts the "Bear picks a game"
// button above the list: it may hide that button's height and gap more. At normal text the
// cards keep the detail beside the icon.
for (const lang of ['en', 'sk'])
  test(`200% text ${lang} at 390x844: course cards use the full width for the detail`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    if (lang === 'sk') await setLanguage(page, 'Slovenčina', { gear: 'name', close: 'button' });
    const layout = () =>
      page.evaluate(() => {
        const list = document.querySelector<HTMLElement>('.course-options')!;
        const cards = [...list.querySelectorAll<HTMLElement>('.course-option')].map((card) => {
          const box = (s: string) => card.querySelector(s)!.getBoundingClientRect();
          return {
            detailUnderIcon: box('.level-detail').left < box('.course-icon').right,
            detailBelowTitle: box('.level-detail').top >= box('.course-title').bottom - 1,
            height: card.offsetHeight,
          };
        });
        const d = document.documentElement;
        return {
          hidden: list.scrollHeight - list.clientHeight,
          pageScroll: d.scrollHeight - d.clientHeight,
          sideScroll: d.scrollWidth - d.clientWidth,
          cards,
        };
      });
    const normal = await layout();
    expect(normal.cards.every((c) => !c.detailUnderIcon)).toBe(true);
    await page.addStyleTag({ content: 'html{font-size:200% !important}' });
    await expect(page.locator('.workspace')).toHaveAttribute('data-menu-mode', 'contained');
    // SCRUM-403: four subject cards and Games for two (one card fewer than the five courses and
    // Games for two before): the same allowance with the last two cards.
    const fifth = await page
      .locator('.course-option')
      .nth(3)
      .evaluate((card) => (card as HTMLElement).offsetHeight + 8);
    const sixth = await page
      .locator('.course-option')
      .nth(4)
      .evaluate((card) => (card as HTMLElement).offsetHeight + 8);
    const pick = await page
      .locator('.bear-picks-button')
      .evaluate((button) => (button as HTMLElement).offsetHeight + 8);
    // SCRUM-333: the intro stays visible: the list may hide its height and margins more.
    const intro = await page
      .locator('.course-choice .menu-heading .intro')
      .evaluate((p) => (p as HTMLElement).offsetHeight + 16);
    await expect
      .poll(async () => (await layout()).hidden)
      .toBeLessThanOrEqual(200 + fifth + sixth + pick + intro);
    const large = await layout();
    expect(large.cards.every((c) => c.detailUnderIcon && c.detailBelowTitle)).toBe(true);
    expect(large.pageScroll).toBeLessThanOrEqual(1);
    expect(large.sideScroll).toBeLessThanOrEqual(0);
    expect(Math.min(...large.cards.map((c) => c.height))).toBeGreaterThanOrEqual(48);
  });

// SCRUM-241: five course cards, signed in (badge, points, frozen streak and a 12-character
// nickname in the bar): every card is fully visible at every defined device and the menu
// layout settles (it used to switch the compact heading on and off at 884x600, and cut a card
// at 742x702 and 1280x520). SCRUM-309: at 320x568 the "Bear picks a game" button above the
// cards takes the room of the last card: there the list scrolls inside by at most the button's
// height and gap (no page scroll); every other device still shows all five cards. SCRUM-333:
// windows up to 568 px high keep the intro and their cards may scroll inside the list (every
// card reachable in full, no page scroll); taller devices still show all five cards.
// SCRUM-368: a sixth card, "Games for two". Every device that showed all five cards shows all
// six (shorter card minimum on 390x844, 1366x900, 1180x820 and 884x838), except 360x640: its
// slim cards already filled the list, so there the last card scrolls inside the list too
// (reachable in full, no page scroll).
for (const device of ALL_DEVICES)
  for (const lang of ['en', 'sk'] as const)
    test(`signed in: five cards visible and the layout settles at ${device.width}x${device.height} ${lang}`, async ({
      page,
    }) => {
      await page.route('**/api/**', async (route) => {
        const path = new URL(route.request().url()).pathname;
        const json = (body: unknown) =>
          route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
        if (path === '/api/me')
          return json({
            account: mockAccount(lang === 'en' ? 'Brave Cub' : 'Honeybear123', {
              leaderboard: true,
            }),
          });
        if (path === '/api/progress')
          return json({ points: 135, streak: 12, frozen: true, today: false });
        return json({ available: false });
      });
      await page.setViewportSize({ width: device.width, height: device.height });
      await page.goto('/');
      await page.locator('.badge-button').waitFor();
      if (lang === 'sk') await setLanguage(page, 'Slovenčina', { gear: 'name', close: 'button' });
      await page.waitForTimeout(300);
      const changes = await page.evaluate(async () => {
        const workspace = document.querySelector('.workspace')!;
        let count = 0;
        const observer = new MutationObserver((list) => (count += list.length));
        observer.observe(workspace, { attributes: true });
        await new Promise((done) => setTimeout(done, 800));
        observer.disconnect();
        return count;
      });
      expect(changes).toBe(0);
      const cards = page.locator('.course-option');
      await expect(cards).toHaveCount(5);
      const hidden = await page
        .locator('.course-options')
        .evaluate((list) => list.scrollHeight - list.clientHeight);
      await expect(page.locator('.bear-picks-button')).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
      ).toBeLessThanOrEqual(0);
      if (device.height <= 568 || (device.width === 360 && device.height === 640)) {
        await cardsReachable(page);
        return;
      }
      for (const card of await cards.all()) await expect(card).toBeInViewport({ ratio: 1 });
      expect(hidden).toBeLessThanOrEqual(1);
    });

// SCRUM-333 (Peter): signed out, the sign-in note under the heading is visible on every defined
// device (it used to be hidden on short windows), and every course card stays reachable.
for (const device of ALL_DEVICES)
  for (const lang of ['en', 'sk'] as const)
    test(`signed out: sign-in note visible at ${device.width}x${device.height} ${lang}`, async ({
      page,
    }) => {
      await page.route('**/api/**', (route) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify(
            new URL(route.request().url()).pathname === '/api/me'
              ? { account: null }
              : { available: false },
          ),
        }),
      );
      await page.setViewportSize({ width: device.width, height: device.height });
      await page.goto('/');
      if (lang === 'sk') await setLanguage(page, 'Slovenčina', { gear: 'name', close: 'button' });
      await expect(page.locator('.course-choice .menu-heading .intro')).toHaveText(
        lang === 'en'
          ? 'Sign in to collect points and compare with other players.'
          : 'Prihlás sa, zbieraj body a porovnaj sa s ostatnými hráčmi.',
      );
      await cardsReachable(page);
      await expect(page.locator('.bear-picks-button')).toBeInViewport({ ratio: 1 });
    });
