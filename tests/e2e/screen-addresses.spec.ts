import { expect, test, type Browser, type Page } from '@playwright/test';
import { solveAll } from './support/bearPicks';
import { openMathematics } from './support/course';
import { DEAD_ROOMS } from './support/duo';
import { mockApi, mockSignedOut } from './support/mockApi';
import { SETTLE_WAIT_MS } from './support/timing';

// SCRUM-377 (SCRUM-380): every screen has a web address; opening it shows the screen with the
// level chosen; wrong addresses are fixed in place; browser Back/Forward walk the same screens as
// the app's Back, with focus on the new heading and the page at the top.

type Lang = 'en' | 'sk';
// SCRUM-403: the level menus are per topic, under their subject: /<lang>/<subject>/<topic>.
const COURSES = [
  { slug: 'maths/small-maths', name: { en: 'Small maths', sk: 'Malá matematika' }, levels: 3 },
  {
    slug: 'maths/add-subtract',
    name: { en: 'Add & subtract', sk: 'Sčítanie a odčítanie' },
    levels: 5,
  },
  {
    slug: 'maths/multiply-divide',
    name: { en: 'Multiply & divide', sk: 'Násobenie a delenie' },
    levels: 2,
  },
  { slug: 'logic/honey-hunt', name: { en: 'Honey hunt', sk: 'Cesta k medu' }, levels: 2 },
  {
    slug: 'logic/what-comes-next',
    name: { en: 'What comes next?', sk: 'Čo príde ďalej?' },
    levels: 3,
  },
  { slug: 'logic/word-search', name: { en: 'Word search', sk: 'Osemsmerovka' }, levels: 3 },
  // SCRUM-417 review I4: Number trail (Logic levels 1-4) like the other topics.
  {
    slug: 'logic/number-trail',
    name: { en: 'Number trail', sk: 'Číselná cestička' },
    levels: 4,
  },
  { slug: 'memory/matching-pairs', name: { en: 'Matching pairs', sk: 'Pexeso' }, levels: 3 },
  { slug: 'memory/pokemon-names', name: { en: 'Pokémon names', sk: 'Mená Pokémonov' }, levels: 2 },
  { slug: 'english/words', name: { en: 'Words', sk: 'Slovíčka' }, levels: 3 },
] as const;
const SUBJECTS = [
  { slug: 'maths', name: { en: 'Maths', sk: 'Matematika' } },
  { slug: 'logic', name: { en: 'Logic', sk: 'Logika' } },
  { slug: 'memory', name: { en: 'Memory', sk: 'Pamäť' } },
  { slug: 'english', name: { en: 'English', sk: 'Angličtina' } },
] as const;
const LEVEL = { en: 'Level', sk: 'Úroveň' };
const levelRadio = (page: Page, lang: Lang, n: number) =>
  page.getByRole('radio', { name: new RegExp(`^${LEVEL[lang]} ${n} ·`) });
const path = (page: Page) => page.evaluate(() => location.pathname);
const heading = (page: Page) => page.locator('main h2').first();
/** No history entry added since the page opened (the address was fixed with replaceState). */
const noNewEntry = async (page: Page) =>
  expect(
    await page.evaluate(
      () => history.length - (window as unknown as { openedWith: number }).openedWith,
    ),
  ).toBe(0);

/** A fresh browser (no history, nothing stored), signed out. */
async function fresh(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => {
    localStorage.setItem('bearmatics-logic-demo-seen', '1');
    // The history length the page opened with (about:blank + this page), before the app ran.
    (window as unknown as { openedWith: number }).openedWith = history.length;
  });
  const page = await context.newPage();
  await mockSignedOut(page, '401');
  return page;
}

/** Opens `address` in a fresh browser; it shows `canonical` with no extra history entry. */
async function open(browser: Browser, address: string, canonical: string) {
  const page = await fresh(browser);
  await page.goto(address);
  await expect.poll(() => path(page)).toBe(canonical);
  await expect(heading(page)).toBeVisible();
  await noNewEntry(page);
  // No lesson starts by itself.
  await expect(page.locator('.viewport-progress')).toHaveCount(0);
  return page;
}

async function expectAtTopWithFocus(page: Page) {
  await expect(heading(page)).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
}

/** Every address the app wrote so far must hold only screen names, levels and the language. */
function expectPlain(url: string, secrets: string[], search = '') {
  const { pathname, search: query, hash } = new URL(url);
  expect(pathname).toMatch(
    /^\/(en|sk)\/([a-z-]+(\/[a-z-]+)?(\/[1-9](\/play)?|\/play|\/pexeso)?)?$/,
  );
  // Only the developer query the page was opened with (?rooms=), nothing in the fragment.
  expect(query).toBe(search);
  expect(hash).toBe('');
  for (const secret of secrets) expect(pathname.toLowerCase()).not.toContain(secret.toLowerCase());
}

// Each address opens in its own fresh browser: the loops take a while (Firefox).
test.describe.configure({ timeout: 180_000 });

for (const lang of ['en', 'sk'] as const) {
  // One test per course (they run in parallel; all in one test took ~3 min in Firefox): its menu
  // address, every level address and its last level's lesson address.
  for (const subject of SUBJECTS)
    test(`${lang}: the ${subject.slug} subject address opens its screen with its title`, async ({
      browser,
    }) => {
      const page = await open(browser, `/${lang}/${subject.slug}`, `/${lang}/${subject.slug}`);
      await expect(heading(page)).toHaveText(lang === 'en' ? 'What shall we try?' : 'Čo skúsime?');
      await expect(page).toHaveTitle(`${subject.name[lang]} – Bearmatics`);
      await page.context().close();
    });
  for (const course of COURSES)
    test(`${lang}: ${course.slug} addresses open its menu with the level chosen`, async ({
      browser,
    }) => {
      let opened = 0;
      const menu = await open(browser, `/${lang}/${course.slug}`, `/${lang}/${course.slug}`);
      opened++;
      await expect(levelRadio(menu, lang, 1)).toBeChecked();
      await expect(menu).toHaveTitle(`${course.name[lang]} – Bearmatics`);
      await expect(menu.locator('html')).toHaveAttribute('lang', lang);
      await menu.context().close();
      for (let n = 1; n <= course.levels; n++) {
        const page = await open(
          browser,
          `/${lang}/${course.slug}/${n}`,
          `/${lang}/${course.slug}/${n}`,
        );
        opened++;
        await expect(levelRadio(page, lang, n)).toBeChecked();
        await expect(page).toHaveTitle(
          `${course.name[lang]}, ${lang === 'en' ? 'level' : 'úroveň'} ${n} – Bearmatics`,
        );
        await page.context().close();
      }
      // A lesson address opens the level menu with that level chosen (no lesson).
      const n = course.levels;
      const play = await open(
        browser,
        `/${lang}/${course.slug}/${n}/play`,
        `/${lang}/${course.slug}/${n}`,
      );
      opened++;
      await expect(levelRadio(play, lang, n)).toBeChecked();
      await play.context().close();
      test.info().annotations.push({ type: 'addresses', description: String(opened) });
      expect(opened).toBe(course.levels + 2);
    });

  test(`${lang}: Home, Bear picks, account and Games for two addresses open their screens`, async ({
    browser,
  }) => {
    const sk = lang === 'sk';
    const cases: [string, string, string | RegExp][] = [
      [`/${lang}/`, `/${lang}/`, sk ? 'Čo sa dnes naučíme?' : 'What shall we learn today?'],
      [`/${lang}/bear-picks`, `/${lang}/bear-picks`, sk ? 'Koľko máš rokov?' : 'How old are you?'],
      [
        `/${lang}/bear-picks/play`,
        `/${lang}/bear-picks`,
        sk ? 'Koľko máš rokov?' : 'How old are you?',
      ],
      [`/${lang}/sign-in`, `/${lang}/sign-in`, sk ? 'Prihlásenie' : 'Sign in'],
      [`/${lang}/sign-up`, `/${lang}/sign-up`, sk ? 'Nový účet' : 'Create an account'],
      [`/${lang}/privacy`, `/${lang}/privacy`, sk ? 'Čo ukladáme' : 'What we store'],
      // Signed out: the profile address shows sign-in (replace).
      [`/${lang}/profile`, `/${lang}/sign-in`, sk ? 'Prihlásenie' : 'Sign in'],
      [`/${lang}/games-for-two`, `/${lang}/games-for-two`, sk ? 'Vyber si hru' : 'Choose a game'],
      [
        `/${lang}/games-for-two/pexeso`,
        `/${lang}/games-for-two/pexeso`,
        sk ? 'Hraj s kamarátmi' : 'Play with friends',
      ],
    ];
    for (const [address, canonical, title] of cases) {
      const page = await open(browser, address, canonical);
      await expect(heading(page)).toHaveText(title);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await page.context().close();
    }
  });
}

test('wrong addresses open the nearest valid screen and fix the address in place', async ({
  browser,
}) => {
  const cases: [string, string][] = [
    // SCRUM-403: today's course addresses are wrong addresses now.
    ['/en/logic/6', '/en/logic'],
    ['/en/word-search', '/en/'],
    ['/en/small-maths', '/en/'],
    ['/en/maths/honey-hunt', '/en/maths'],
    ['/sk/memory/pokemon-names/3', '/sk/memory/pokemon-names'],
    ['/en/logic/honey-hunt/99', '/en/logic/honey-hunt'],
    ['/en/logic/honey-hunt/0', '/en/logic/honey-hunt'],
    ['/sk/maths/add-subtract/8/play', '/sk/maths/add-subtract'],
    ['/en/chess', '/en/'],
    ['/xyz', '/en/'],
    ['/de/logic/6', '/en/'],
    ['/en/memory/matching-pairs/3/extra', '/en/memory/matching-pairs/3'],
    ['/en/logic/', '/en/logic'],
    ['/sk', '/sk/'],
    ['/', '/en/'],
    ['/?lang=sk', '/sk/'],
  ];
  for (const [address, canonical] of cases) {
    const page = await open(browser, address, canonical);
    expect(new URL(page.url()).search).toBe('');
    await page.context().close();
  }
  // The About page is not the app: it keeps its own address.
  const about = await fresh(browser);
  await about.goto('/about/sk');
  await expect(about.locator('.about-page, main').first()).toBeVisible();
  expect(await path(about)).toBe('/about/sk');
  await about.context().close();
});

test('Home → subject → topic → level → lesson → summary: Back/Forward walk the app’s screens', async ({
  browser,
}) => {
  const page = await fresh(browser);
  await page.goto('/');
  await expect.poll(() => path(page)).toBe('/en/');
  await expect(page).toHaveTitle('Bearmatics');
  await openMathematics(page);
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract');
  await expect(page).toHaveTitle('Add & subtract – Bearmatics');
  const entries = await page.evaluate(() => history.length);
  // Level radio taps and the language switch add no entries.
  await page.locator('.level-options label').nth(2).click();
  await expect(levelRadio(page, 'en', 3)).toBeChecked();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract/3');
  await page.locator('.level-options label').nth(0).click();
  await expect(levelRadio(page, 'en', 1)).toBeChecked();
  await page.locator('.settings-button').click();
  await page.getByRole('button', { name: 'Slovenčina' }).click();
  await page.getByRole('button', { name: 'Zavrieť nastavenia' }).click();
  await expect.poll(() => path(page)).toBe('/sk/maths/add-subtract');
  await page.locator('.settings-button').click();
  await page.getByRole('button', { name: 'English' }).click();
  await page.getByRole('button', { name: 'Close settings' }).click();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract');
  // Settings had one entry of its own (code review M1), left again when it closed: one Forward
  // entry, never more however often it opens.
  expect(await page.evaluate(() => history.length)).toBe(entries + 1);
  await expect.poll(() => page.evaluate(() => history.state?.window)).toBeUndefined();
  await page.getByRole('radio', { name: '5 exercises', exact: true }).check();
  await page.getByRole('button', { name: 'Let’s count' }).click();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract/1/play');
  await expect(page).toHaveTitle('Add & subtract, level 1 – Bearmatics');
  await solveAll(page);
  await expect(page.locator('.summary')).toBeVisible();
  expect(await path(page)).toBe('/en/maths/add-subtract/1/play');
  // Back from the summary: the level menu, as the app's Back does.
  await page.evaluate(() => window.scrollTo(0, 200));
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract');
  await expect(levelRadio(page, 'en', 1)).toBeChecked();
  await expectAtTopWithFocus(page);
  await expect(page).toHaveTitle('Add & subtract – Bearmatics');
  // Forward into the ended lesson starts nothing (SCRUM-381): its level menu with that level
  // chosen. Code review L1: the app steps back onto the menu's own entry (no second entry for
  // the same menu), so Forward changes nothing.
  const length = await page.evaluate(() => history.length);
  await page.goForward();
  await expect(page.locator('.summary')).toHaveCount(0);
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract');
  await expect(page.getByRole('button', { name: 'Let’s count' })).toBeVisible();
  await expect(levelRadio(page, 'en', 1)).toBeChecked();
  expect(await page.evaluate(() => history.length)).toBe(length);
  await expect
    .poll(() => page.evaluate(() => [history.state?.key, history.state?.depth]))
    .toEqual(['topic:add-subtract', 2]);
  // Back: the Maths subject, then Home; Forward: Maths, Add & subtract again.
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/maths');
  await expectAtTopWithFocus(page);
  await expect(page).toHaveTitle('Maths – Bearmatics');
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/');
  await expectAtTopWithFocus(page);
  await page.goForward();
  await expect.poll(() => path(page)).toBe('/en/maths');
  await page.goForward();
  await expect.poll(() => path(page)).toBe('/en/maths/add-subtract');
  await expectAtTopWithFocus(page);
  // The app's Back goes back to the subject and Home entries (no new entry).
  const before = await page.evaluate(() => history.length);
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect.poll(() => path(page)).toBe('/en/maths');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect.poll(() => path(page)).toBe('/en/');
  expect(await page.evaluate(() => history.length)).toBe(before);
  await page.goForward();
  await expect.poll(() => path(page)).toBe('/en/maths');
});

test('browser Back from a lesson without work leaves to its menu (no question)', async ({
  browser,
}) => {
  const page = await fresh(browser);
  await page.goto('/en/logic/honey-hunt/2');
  await expect(levelRadio(page, 'en', 2)).toBeChecked();
  await page.getByRole('button', { name: 'Let’s plan' }).click();
  await expect.poll(() => path(page)).toBe('/en/logic/honey-hunt/2/play');
  await expect(page.locator('.viewport-progress')).toBeVisible();
  // Opened from a link: the menu entry is the one below the lesson.
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/logic/honey-hunt/2');
  await expect(page.locator('.viewport-progress')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expectAtTopWithFocus(page);
  // Reload on the menu shows the same menu.
  await page.reload();
  await expect(levelRadio(page, 'en', 2)).toBeChecked();
  expect(await path(page)).toBe('/en/logic/honey-hunt/2');
});

test('app Back on a screen opened from a link goes to its parent', async ({ browser }) => {
  const page = await fresh(browser);
  await page.goto('/sk/memory/matching-pairs/2');
  await expect(levelRadio(page, 'sk', 2)).toBeChecked();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  // SCRUM-403: the topic menu's parent is its subject, the subject's is Home.
  await page.getByRole('button', { name: 'Späť', exact: true }).click();
  await expect.poll(() => path(page)).toBe('/sk/memory');
  await expectAtTopWithFocus(page);
  await page.getByRole('button', { name: 'Späť', exact: true }).click();
  await expect.poll(() => path(page)).toBe('/sk/');
  await expectAtTopWithFocus(page);
  // Pushed: browser Back returns to the subject, then the linked menu.
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/sk/memory');
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/sk/memory/matching-pairs/2');
  await expect(levelRadio(page, 'sk', 2)).toBeChecked();
  await expectAtTopWithFocus(page);
});

test('Bear picks and Games for two: Back/Forward with focus; addresses hold nothing private', async ({
  browser,
}) => {
  const page = await fresh(browser);
  const urls: string[] = [];
  page.on('framenavigated', (frame) => frame === page.mainFrame() && urls.push(frame.url()));
  await page.goto(`/?rooms=${encodeURIComponent(DEAD_ROOMS)}`);
  await expect.poll(() => path(page)).toBe('/en/');
  const record = async () => urls.push(page.url());
  await page.getByRole('button', { name: 'Bear picks a game' }).click();
  await expect.poll(() => path(page)).toBe('/en/bear-picks');
  await record();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await page.getByRole('button', { name: /^7/ }).click();
  await expect(heading(page)).toHaveText('The bear picked this game');
  await record();
  expect(await path(page)).toBe('/en/bear-picks');
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/');
  await expectAtTopWithFocus(page);
  await page.goForward();
  await expect.poll(() => path(page)).toBe('/en/bear-picks');
  await expectAtTopWithFocus(page);
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/');
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await page.getByRole('button', { name: /^Games with friends/ }).click();
  await expect.poll(() => path(page)).toBe('/en/games-for-two');
  await record();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await page.locator('.duo-game-pexeso').click();
  await expect.poll(() => path(page)).toBe('/en/games-for-two/pexeso');
  await page.waitForTimeout(SETTLE_WAIT_MS);
  // No rooms server: the message screen keeps the Pexeso address.
  await page.locator('.duo-start').click();
  await expect(page.locator('.duo-message, main h2').first()).toBeVisible();
  await record();
  expect(await path(page)).toBe('/en/games-for-two/pexeso');
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/games-for-two');
  await expect(heading(page)).toHaveText('Choose a game');
  await expectAtTopWithFocus(page);
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/en/');
  await expectAtTopWithFocus(page);
  // (The first one is the opened address itself.)
  for (const url of urls.slice(1))
    expectPlain(url, ['7'], `?rooms=${encodeURIComponent(DEAD_ROOMS)}`);
  // The developer rooms override stays in the query, nothing else.
  expect(new URL(page.url()).search).toBe(`?rooms=${encodeURIComponent(DEAD_ROOMS)}`);
});

test('signed in: the profile address holds no nickname or points', async ({ browser }) => {
  const page = await fresh(browser);
  await page.unrouteAll();
  await mockApi(page, {
    nickname: 'Honeybear',
    points: 4321,
    streak: 3,
    frozen: false,
    today: true,
  });
  await page.goto('/sk/sign-in');
  await expect.poll(() => path(page)).toBe('/sk/profile');
  await expect(page).toHaveTitle('Tvoj profil – Bearmatics');
  await noNewEntry(page);
  expectPlain(page.url(), ['Honeybear', '4321']);
  await expect(page.locator('main h2').first()).toContainText('Honeybear');
});
