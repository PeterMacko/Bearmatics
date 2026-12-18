import { expect, test } from '@playwright/test';
import { openMathematics } from './support/course';
import { ABOUT_COPY, LANGS, expectAboutPage } from './support/about';

// SCRUM-218: the About page at /about, /about/sk and /about/en: which language it opens in, the
// links between the page and the app, and loading (screenshots: SCRUM-222). Layout and keyboard
// checks are in about-layout.spec.ts.

test.describe('bare /about with a Slovak browser', () => {
  test.use({ locale: 'sk-SK' });
  test('shows Slovak and keeps the address; unknown /about/xx behaves the same', async ({
    page,
  }) => {
    for (const path of ['/about', '/about/', '/about/xx']) {
      await page.goto(path);
      await expectAboutPage(page, 'sk', path);
      await page.reload();
      await expectAboutPage(page, 'sk', path);
    }
    // An explicit address wins over the browser language.
    await page.goto('/about/en');
    await expectAboutPage(page, 'en', '/about/en');
  });
});

for (const locale of ['en-US', 'de-DE'])
  test.describe(`bare /about with a ${locale} browser`, () => {
    test.use({ locale });
    test('shows English', async ({ page }) => {
      for (const path of ['/about', '/about/xx']) {
        await page.goto(path);
        await expectAboutPage(page, 'en', path);
      }
      await page.goto('/about/sk');
      await expectAboutPage(page, 'sk', '/about/sk');
    });
  });

test('the language switch changes the address and the page, and Back returns', async ({ page }) => {
  await page.goto('/about/en');
  const switcher = page.getByRole('navigation', { name: 'Language / Jazyk' });
  await expect(switcher.getByRole('link', { name: 'English', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await switcher.getByRole('link', { name: 'Slovenčina' }).click();
  await expectAboutPage(page, 'sk', '/about/sk');
  await expect(switcher.getByRole('link', { name: 'Slovenčina' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await switcher.getByRole('link', { name: 'English' }).click();
  await expectAboutPage(page, 'en', '/about/en');
  await page.goBack();
  await expectAboutPage(page, 'sk', '/about/sk');
});

for (const lang of LANGS)
  test(`Settings opens the About page in the app language and the bar's Bearmatics opens the app in that language ${lang}`, async ({
    page,
  }) => {
    await page.goto('/');
    await page.locator('.course-option').first().waitFor();
    await page.locator('.settings-button').click();
    if (lang === 'sk') await page.getByRole('button', { name: 'Slovenčina' }).click();
    await page.getByRole('link', { name: ABOUT_COPY[lang].settingsItem }).click();
    await expectAboutPage(page, lang, `/about/${lang}`);
    const home = page.getByRole('banner').getByRole('link', { name: 'Bearmatics', exact: true });
    await expect(home).toHaveAttribute('href', `/?lang=${lang}`);
    await home.click();
    // The app opens in the page's language and the parameter leaves the address (SCRUM-377:
    // the language is in the path now). SCRUM-403: Home = 4 subjects + Games for two.
    await expect(page.locator('.course-option')).toHaveCount(5);
    await expect(page).toHaveURL(`/${lang}/`);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.getByRole('button', { name: ABOUT_COPY[lang].appSettings })).toBeVisible();
    await expect(page.locator('.app-bar')).toBeVisible();
    // ... and the app's own Settings About link still follows the app language.
    await page.locator('.settings-button').click();
    await expect(page.getByRole('link', { name: ABOUT_COPY[lang].settingsItem })).toHaveAttribute(
      'href',
      `/about/${lang}`,
    );
    // replaceState, not a new entry: Back closes Settings (its own entry, SCRUM-377 review M1),
    // the next Back returns to the About page.
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(`/${lang}/`);
    await page.goBack();
    await expectAboutPage(page, lang, `/about/${lang}`);
  });

for (const other of LANGS)
  test(`the About page in ${other} opens the app in ${other}, also after switching the page language`, async ({
    page,
  }) => {
    const first = other === 'sk' ? 'en' : 'sk';
    await page.goto(`/about/${first}`);
    await page
      .getByRole('navigation', { name: 'Language / Jazyk' })
      .getByRole('link', { name: other === 'sk' ? 'Slovenčina' : 'English', exact: true })
      .click();
    await expectAboutPage(page, other, `/about/${other}`);
    await page.getByRole('link', { name: 'Bearmatics', exact: true }).click();
    // SCRUM-403: Home = 4 subjects + Games for two.
    await expect(page.locator('.course-option')).toHaveCount(5);
    await expect(page).toHaveURL(`/${other}/`);
    await expect(page.locator('html')).toHaveAttribute('lang', other);
  });

test('the app start without a language, or with an unknown one, stays English as before', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('.course-option').first().waitFor();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
  for (const query of ['?lang=de', '?lang=SK', '?lang=']) {
    await page.goto(`/${query}`);
    await page.locator('.course-option').first().waitFor();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    // Ignored values leave the address too (QA383-03): English Home, no query.
    await expect.poll(() => new URL(page.url()).search).toBe('');
    expect(new URL(page.url()).pathname).toBe('/en/');
  }
  // A Slovak browser does not change the start either (only the About page follows it).
});

test('the About link in a lesson with work asks first; leaving opens the page', async ({
  page,
}) => {
  await page.goto('/');
  await openMathematics(page);
  await page.getByRole('button', { name: 'Let’s count' }).click();
  await page.getByRole('textbox').pressSequentially('7');
  await page.locator('.settings-button').click();
  await page.getByRole('link', { name: 'About Bearmatics' }).click();
  await expect(page.getByRole('dialog', { name: 'Leave this trail?' })).toBeVisible();
  await expect(page).toHaveURL('/en/maths/add-subtract/1/play');
  await page.getByRole('button', { name: 'Keep practising' }).click();
  await expect(page.getByRole('textbox')).toHaveValue('7');
  await page.locator('.settings-button').click();
  await page.getByRole('link', { name: 'About Bearmatics' }).click();
  await page.getByRole('button', { name: 'Choose a new trail' }).click();
  await expectAboutPage(page, 'en', '/about/en');
});

test('a screenshot opens its full-size file in a new tab (O1)', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/about/sk');
  // The 16th screenshot (SCRUM-309 added Bear picks a game, SCRUM-324 Pexeso,
  // SCRUM-403 a subject screen and the Matching pairs menu, SCRUM-418 Number trail; SCRUM-426
  // added three Pexeso-with-a-friend shots after it, SCRUM-434 three more; SCRUM-468 the streak
  // window right before it).
  const link = page.getByRole('link', { name: /otvorí sa na novej karte/ }).nth(15);
  await expect(link).toHaveAttribute('href', '/about/sk/leaderboard.webp');
  await link.scrollIntoViewIfNeeded();
  const [tab] = await Promise.all([context.waitForEvent('page'), link.click()]);
  await tab.waitForLoadState();
  expect(new URL(tab.url()).pathname).toBe('/about/sk/leaderboard.webp');
  await expect(page).toHaveURL('/about/sk');
});

test('the app start does not load the About page code or screenshots', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(new URL(request.url()).pathname));
  await page.goto('/');
  await page.locator('.course-option').first().waitFor();
  await openMathematics(page);
  await page.waitForLoadState('networkidle');
  expect(requests.filter((path) => /about/i.test(path))).toEqual([]);
  // The About page loads its own chunk.
  requests.length = 0;
  await page.goto('/about/en');
  await page.getByRole('heading', { level: 1 }).waitFor();
  expect(requests.some((path) => /\/assets\/AboutPage-.*\.js$/.test(path))).toBe(true);
});
