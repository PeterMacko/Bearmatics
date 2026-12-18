import { expect, test, type Page } from '@playwright/test';
import { ALL_DEVICES } from './support/devices';
import { expectNoHorizontalScroll, bigText } from './support/layout';
import { ABOUT_COPY, type AboutLang, LANGS, expectAboutPage } from './support/about';

// SCRUM-218: the About page layout on every defined device and at 200% text, its bar, its
// screenshots, and keyboard focus (screenshots: SCRUM-222).

const headings = (page: Page) =>
  page
    .locator('h1, h2, h3, h4, h5, h6')
    .evaluateAll((list) => list.map((h) => `${h.tagName} ${h.textContent}`));

/** The page headings. */
const HEADINGS: Record<AboutLang, readonly string[]> = {
  en: ABOUT_COPY.en.headings,
  sk: ABOUT_COPY.sk.headings,
};

/**
 * The fixed top bar (Peter's design round 2): logo + Bearmatics on the left, the language switch on
 * the right, one row inside the window, every link a comfortable target; EN/SK on small bars.
 */
async function expectBar(page: Page, short?: boolean) {
  const bar = page.getByRole('banner');
  const home = bar.getByRole('link', { name: 'Bearmatics', exact: true });
  const nav = bar.getByRole('navigation', { name: 'Language / Jazyk' });
  const width = page.viewportSize()!.width;
  const homeBox = (await home.boundingBox())!;
  const navBox = (await nav.boundingBox())!;
  expect(homeBox.x).toBeGreaterThanOrEqual(0);
  expect(homeBox.x + homeBox.width).toBeLessThanOrEqual(navBox.x);
  expect(navBox.x + navBox.width).toBeLessThanOrEqual(width + 1);
  // One row: both halves share the same middle line.
  expect(
    Math.abs(homeBox.y + homeBox.height / 2 - (navBox.y + navBox.height / 2)),
  ).toBeLessThanOrEqual(4);
  for (const link of await bar.getByRole('link').all()) {
    const box = (await link.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
  // The logo is the favicon, decorative next to its word.
  await expect(home.locator('img')).toHaveAttribute('src', '/favicon.svg');
  await expect(home.locator('img')).toHaveAttribute('alt', '');
  // Visible labels: full names, or EN / SK on small bars; the accessible names stay full.
  const visible = await nav.getByRole('link').evaluateAll((links) =>
    links.map((link) =>
      // The text a sighted user sees: spans wider than the 1 px visually hidden ones.
      [...link.querySelectorAll('span')]
        .filter((span) => span.getBoundingClientRect().width > 2)
        .map((span) => span.textContent)
        .join(''),
    ),
  );
  if (short !== undefined)
    expect(visible).toEqual(short ? ['SK', 'EN'] : ['Slovenčina', 'English']);
  await expect(nav.getByRole('link', { name: 'Slovenčina', exact: true })).toHaveAttribute(
    'lang',
    'sk',
  );
  await expect(nav.getByRole('link', { name: 'English', exact: true })).toHaveAttribute(
    'lang',
    'en',
  );
}

/** Scrolls to the end: the bar stays at the top of the window and nothing slides under it. */
async function expectBarStaysAfterScroll(page: Page) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  const box = (await page.getByRole('banner').boundingBox())!;
  expect(Math.abs(box.y)).toBeLessThanOrEqual(1);
  await expect(page.getByRole('banner').getByRole('link').first()).toBeInViewport();
  // The topmost element under the bar's middle is the bar itself.
  expect(
    await page.evaluate(() => {
      const bar = document.querySelector('header')!.getBoundingClientRect();
      const hit = document.elementFromPoint(bar.left + bar.width / 2, bar.top + bar.height / 2);
      return !!hit?.closest('header');
    }),
  ).toBe(true);
}

/** The focused link is fully below the fixed bar (scroll-padding + AboutBar's focus handler). */
async function expectClearOfBar(page: Page) {
  const bar = (await page.getByRole('banner').boundingBox())!;
  const box = (await page.locator(':focus').boundingBox())!;
  const barBottom = bar.y + bar.height;
  const height = page.viewportSize()!.height;
  expect(box.y).toBeGreaterThanOrEqual(barBottom - 1);
  // QA224-04: a link that fits below the bar is fully visible (Firefox left it at the bottom
  // edge); QA224-05: a taller one (a screenshot on a short screen) starts right below the bar.
  if (box.height <= height - barBottom) expect(box.y + box.height).toBeLessThanOrEqual(height + 1);
  else expect(box.y).toBeLessThanOrEqual(barBottom + 16);
}

/** Headings and captions wrap only between words (QA224-01): no word is split over two lines. */
async function expectNoWordBreaks(page: Page) {
  const broken = await page.locator('main :is(h1, h2, h3, figcaption)').evaluateAll((elements) =>
    elements.flatMap((element) => {
      const found: string[] = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const match of node.textContent!.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
          // A word split over two lines has boxes on two different lines.
          const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
          if (tops.size > 1) found.push(match[0]);
        }
      }
      return found;
    }),
  );
  expect(broken).toEqual([]);
}

/** Screenshots large enough to read (O1): 260-300 px wide on phones, one per row there. */
async function expectReadableShots(page: Page, oneRow: boolean) {
  const boxes = await page
    .locator('main figure img')
    .evaluateAll((images) => images.map((image) => image.getBoundingClientRect().toJSON()));
  // SCRUM-309: Bear picks a game; SCRUM-324: Pexeso; SCRUM-403: subject, Matching pairs menu;
  // SCRUM-418: Number trail; SCRUM-426: the Pexeso-with-a-friend hub, compact button, window;
  // SCRUM-434: the waiting room, a 4-player game, the end with a tie; SCRUM-444: the game
  // choice and Trail race (waiting room, race, frozen board, recap); SCRUM-468: the streak window.
  expect(boxes).toHaveLength(27);
  for (const box of boxes) {
    expect(box.width).toBeGreaterThanOrEqual(260);
    expect(box.width).toBeLessThanOrEqual(300);
  }
  // One per row: every picture starts at the same left edge.
  if (oneRow) for (const box of boxes) expect(box.x).toBe(boxes[0].x);
}

/** Scrolls every screenshot into view (they load lazily) and waits until each has loaded. */
async function expectImagesLoaded(page: Page, lang: AboutLang) {
  const images = page.locator('main img');
  await expect(images).toHaveCount(27);
  for (const image of await images.all()) {
    await image.scrollIntoViewIfNeeded();
    // SCRUM-426: the compact hub and its window are 320 x 568 small-phone shots.
    const small = /\/duo-(compact|public-games)\.webp$/.test((await image.getAttribute('src'))!);
    await expect
      .poll(() => image.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth))
      .toBe(small ? 320 : 390);
    expect(await image.getAttribute('src')).toMatch(new RegExp(`^/about/${lang}/[a-z-]+\\.webp$`));
    expect((await image.getAttribute('alt'))!.length).toBeGreaterThan(30);
  }
}

for (const device of ALL_DEVICES)
  for (const lang of LANGS)
    test(`About page ${lang} on ${device.name} ${device.width}x${device.height}: direct open, reload, headings, images, no sideways scroll`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: device.width, height: device.height });
      await page.goto(`/about/${lang}`);
      await expectAboutPage(page, lang, `/about/${lang}`);
      expect(await headings(page)).toEqual(HEADINGS[lang]);
      await expectNoHorizontalScroll(page);
      // EN / SK on phones (bars narrower than 24em), full names from the landscape phone up.
      await expectBar(page, device.width < 420);
      // The page title starts below the bar, not under it.
      const barBottom = (await page.getByRole('banner').boundingBox())!;
      const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
      expect(title.y).toBeGreaterThanOrEqual(barBottom.y + barBottom.height);
      // No other way back to the app than the bar (the old "Open Bearmatics" links are gone).
      await expect(page.getByRole('contentinfo')).toHaveCount(0);
      await expect(page.getByRole('link', { name: /open bearmatics|otvoriť/i })).toHaveCount(0);
      await expectImagesLoaded(page, lang);
      await expectNoHorizontalScroll(page);
      await expectNoWordBreaks(page);
      await expectReadableShots(page, device.width <= 620);
      await expectBarStaysAfterScroll(page);
      await page.reload();
      await expectAboutPage(page, lang, `/about/${lang}`);
    });

for (const lang of LANGS)
  for (const size of [
    { width: 320, height: 568 },
    { width: 360, height: 640 },
    { width: 390, height: 844 },
    { width: 568, height: 320 },
  ])
    test(`200% text fits without sideways scroll ${lang} ${size.width}x${size.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto(`/about/${lang}`);
      await page.getByRole('heading', { level: 1 }).waitFor();
      // After the document exists (an init script cannot style <html> in Chromium).
      await bigText(page);
      await expectNoHorizontalScroll(page);
      // Phones and the small landscape phone show EN / SK; the bar stays one row in the window.
      await expectBar(page, true);
      for (const link of await page.locator('a').all()) {
        const box = (await link.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(size.width + 1);
      }
      for (const image of await page.locator('main img').all()) {
        const box = (await image.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(size.width + 1);
      }
      // Images load lazily: scroll through so every layout is final, then check the words.
      await expectImagesLoaded(page, lang);
      await expectNoWordBreaks(page);
      await expectBarStaysAfterScroll(page);
      await expectNoHorizontalScroll(page);
    });

for (const lang of LANGS)
  test(`every link is reachable with the keyboard in page order, with visible focus ${lang}`, async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/about/${lang}`);
    await page.getByRole('heading', { level: 1 }).waitFor();
    const links = await page
      .locator('a[href]')
      .evaluateAll((list) => list.map((a) => a.getAttribute('href')));
    // Bearmatics, Slovenčina, English, play (bar), the 27 full-size screenshots (SCRUM-241: Word
    // search; SCRUM-309: Bear picks a game; SCRUM-324: Pexeso; SCRUM-403: a subject screen, the
    // Matching pairs menu; SCRUM-418: Number trail; SCRUM-426: the Pexeso-with-a-friend hub, its
    // compact button and the public games window; SCRUM-434: the waiting room, a 4-player game,
    // the end with a tie; SCRUM-444: the game choice, the race waiting room, a race, the frozen
    // board, the recap), What we store, e-mail.
    const shots = [
      'course',
      'subject',
      'small-maths',
      'take-away',
      'logic',
      'patterns',
      'matching-pairs-menu',
      'pexeso',
      'english',
      'wordsearch',
      'number-trail',
      'bear-picks',
      'summary',
      'app-bar',
    ];
    expect(links).toEqual([
      `/?lang=${lang}`,
      '/about/sk',
      '/about/en',
      `/?lang=${lang}`,
      ...[
        ...shots,
        'streak-window',
        'leaderboard',
        'friends-games',
        'duo-hub',
        'duo-compact',
        'duo-public-games',
        'duo-waiting',
        'duo-game',
        'duo-end',
        'race-waiting',
        'race-game',
        'race-frozen',
        'race-end',
      ].map((shot) => `/about/${lang}/${shot}.webp`),
      '#about-store',
      links[32],
    ]);
    expect(links[32]).toMatch(/^mailto:/);
    const reached: (string | null)[] = [];
    // WebKit-style "Tab skips links" does not apply to Chromium/Firefox on Linux.
    for (let i = 0; i < links.length; i++) {
      await page.keyboard.press('Tab');
      const focused = page.locator(':focus');
      reached.push(await focused.getAttribute('href'));
      // Visible focus ring, and the focused link is not hidden under the fixed bar.
      const ring = await focused.evaluate((a) => {
        const style = getComputedStyle(a);
        return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
      });
      expect(ring.style).not.toBe('none');
      expect(ring.width).toBeGreaterThanOrEqual(2);
      await expect(focused).toBeInViewport();
      if (i >= 4) await expectClearOfBar(page);
    }
    expect(reached, browserName).toEqual(links);
    // From the end of the page, Shift+Tab walks back up into the bar; every link on the way
    // stays clear of the bar.
    for (let i = links.length - 2; i >= 2; i--) {
      await page.keyboard.press('Shift+Tab');
      const focused = page.locator(':focus');
      await expect(focused).toHaveAttribute('href', links[i]!);
      if (i >= 4) await expectClearOfBar(page);
    }
    await expect(page.locator(':focus')).toHaveAttribute('href', '/about/en');
    await expect(page.locator(':focus')).toBeInViewport();
    // "Full details" jumps to the list, which lands below the bar.
    await page.goto(`/about/${lang}`);
    await page.locator('a[href="#about-store"]').click();
    await expect(page).toHaveURL(new RegExp(`/about/${lang}#about-store$`));
    // Lands below the fixed bar (scroll-margin-top) and focus moves to the heading (O3).
    const store = page.getByRole('heading', { level: 3 });
    await expect(store).toBeFocused();
    await expect(store).toHaveAttribute('id', 'about-store');
    const barHeight = (await page.getByRole('banner').boundingBox())!.height;
    await expect.poll(async () => (await store.boundingBox())!.y).toBeGreaterThanOrEqual(barHeight);
    await expect(store).toBeInViewport();
    expect((await store.boundingBox())!.y).toBeLessThan(barHeight + 40);
    // Tab continues from there: the e-mail link in the list below.
    await page.keyboard.press('Tab');
    await expect(page.locator(':focus')).toHaveAttribute('href', /^mailto:/);
    // Enter follows the focused link (the second bar link: Slovenčina).
    await page.goto(`/about/${lang}`);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expectAboutPage(page, 'sk', '/about/sk');
  });

// QA224-04/05: keyboard focus on the tall screenshot links stays fully usable on short screens
// and with 200% text, both directions.
for (const [width, height, zoom] of [
  [390, 844, 1],
  [320, 568, 1],
  [844, 390, 1],
  [390, 844, 2],
] as const) {
  test(`screenshot links keep clear of the bar and the window edge ${width}x${height}${zoom === 2 ? ' 200%' : ''}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/about/en');
    if (zoom === 2) await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    await page.getByRole('heading', { level: 1 }).waitFor();
    const shots = page.locator('a.about-shot-link');
    await page.locator('a[href^="/about/sk"]').first().focus();
    await page.keyboard.press('Tab'); // English
    await page.keyboard.press('Tab'); // play
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      await expect(page.locator(':focus')).toHaveClass(/about-shot-link/);
      await expect
        .poll(() => page.evaluate(() => document.activeElement!.getBoundingClientRect().top))
        .toBeGreaterThan(0);
      await expectClearOfBar(page);
    }
    for (let i = 6; i >= 0; i--) {
      await page.keyboard.press('Shift+Tab');
      await expect(page.locator(':focus')).toHaveAttribute(
        'href',
        (await shots.nth(i).getAttribute('href'))!,
      );
      await expectClearOfBar(page);
    }
  });
}
