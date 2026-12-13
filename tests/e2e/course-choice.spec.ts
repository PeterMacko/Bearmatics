import { expect, test, type Page } from '@playwright/test';
import { backHome, openSubject, openTopic, type Subject } from './support/course';
import { COURSE_CHOICE_DEVICES } from './support/devices';
import { setLanguage } from './support/language';

// SCRUM-71: course choice and English home across devices, languages and input methods. The course
// list's scrolling on short windows, at 200% text and signed in or out is in
// course-choice-scroll.spec.ts.

const SIZES = COURSE_CHOICE_DEVICES;
const COPY = {
  en: {
    courses: 'What shall we learn today?',
    math: 'Maths',
    english: 'English',
    // SCRUM-403: the subject screens' title; the topic menus are titled with the topic.
    subjectHeading: 'What shall we try?',
    mathHeading: 'Add & subtract',
    englishHeading: 'Words',
    search: 'Word search',
    searchHeading: 'Word search',
    back: 'Back to courses',
    level3: /^Level 3 /,
  },
  sk: {
    courses: 'Čo sa dnes naučíme?',
    math: 'Matematika',
    english: 'Angličtina',
    subjectHeading: 'Čo skúsime?',
    mathHeading: 'Sčítanie a odčítanie',
    englishHeading: 'Slovíčka',
    search: 'Osemsmerovka',
    searchHeading: 'Osemsmerovka',
    back: 'Späť na kurzy',
    level3: /^Úroveň 3 /,
  },
};

/** Layout invariants for the current menu screen. */
async function checkLayout(page: Page) {
  const r = await page.evaluate(() => {
    const main = document.querySelector('main')!;
    const visible = (e: Element) => {
      const b = e.getBoundingClientRect();
      return b.width > 0 && b.height > 0;
    };
    const texts = [
      ...main.querySelectorAll('h2, .eyebrow, .intro, .level-title, .level-detail'),
      ...main.querySelectorAll('.course-title'),
    ].filter(visible);
    return {
      horizontalScroll: Math.max(
        document.documentElement.scrollWidth - innerWidth,
        // No inner region may scroll sideways either (e.g. an over-wide course list).
        ...[...main.querySelectorAll('*')]
          .filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowX))
          .map((e) => e.scrollWidth - e.clientWidth),
      ),
      clipped: texts
        .filter((e) => {
          // Real clipping only: text hidden by an overflow:hidden/clip ancestor or off-screen.
          const range = document.createRange();
          range.selectNodeContents(e);
          const t = range.getBoundingClientRect();
          if (t.left < -1 || t.right > innerWidth + 1) return true;
          for (let a = e as Element | null; a && a !== document.body; a = a.parentElement) {
            const style = getComputedStyle(a);
            if (!/hidden|clip/.test(style.overflowX + style.overflowY)) continue;
            const b = a.getBoundingClientRect();
            if (t.left < b.left - 1 || t.right > b.right + 1) return true;
            if (
              /hidden|clip/.test(style.overflowY) &&
              (t.top < b.top - 6 || t.bottom > b.bottom + 6)
            )
              return true;
          }
          return false;
        })
        .map((e) => e.textContent),
      offscreen: [...main.querySelectorAll('button, label, .level-option, .menu-heading')]
        .filter(visible)
        .map((e) => [e.getBoundingClientRect(), e.textContent] as const)
        .filter(([b]) => b.left < -1 || b.right > innerWidth + 1)
        .map(([, text]) => text),
      smallTargets: [
        ...main.querySelectorAll('button, label.level-option, .session-options label > span'),
      ]
        .filter(visible)
        .map((e) => e.getBoundingClientRect())
        .filter((b) => b.width < 48 || b.height < 47)
        .map((b) => [b.width, b.height]),
      mode: main.dataset.menuMode,
      headings: document.querySelectorAll('main h2').length,
      listScrolls: (() => {
        const list = main.querySelector<HTMLElement>('.level-options')!;
        return getComputedStyle(list).overflowY;
      })(),
    };
  });
  expect(r.horizontalScroll).toBeLessThanOrEqual(0);
  expect(r.clipped).toEqual([]);
  expect(r.offscreen).toEqual([]);
  expect(r.smallTargets).toEqual([]);
  expect(r.headings).toBe(1);
  if (r.mode === 'contained') expect(r.listScrolls).toBe('auto');
  else expect(r.mode).toBe('flow');
  // Every interactive control in the menu can be reached (by scrolling if needed).
  for (const control of await page.locator('main button, main input').all())
    await control.scrollIntoViewIfNeeded();
}

for (const size of SIZES)
  for (const lang of ['en', 'sk'] as const)
    test(`course screens fit ${size.name} ${size.width}x${size.height} ${lang}`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        hasTouch: size.touch,
      });
      const page = await context.newPage();
      const c = COPY[lang];
      await page.goto('/');
      if (lang === 'sk') await setLanguage(page, 'Slovenčina', { gear: 'name', close: 'button' });
      await expect(page.getByRole('heading', { level: 2 })).toHaveText(c.courses);
      await checkLayout(page);
      await openTopic(page, 'add-subtract');
      await expect(page.getByRole('heading', { level: 2 })).toHaveText(c.mathHeading);
      await expect(page.getByRole('heading', { level: 2 })).toBeFocused();
      await checkLayout(page);
      await backHome(page);
      await expect(page.getByRole('heading', { level: 2 })).toBeFocused();
      await openTopic(page, 'words');
      await expect(page.getByRole('heading', { level: 2 })).toHaveText(c.englishHeading);
      await expect(page.getByRole('heading', { level: 2 })).toBeFocused();
      await checkLayout(page);
      // All three English levels are playable: with level 3 selected the menu still fits.
      await page.getByRole('radio', { name: c.level3 }).click();
      await checkLayout(page);
      await context.close();
    });

// SCRUM-241: the Word search menu (three levels) fits the same way (own test: short under load).
for (const size of SIZES)
  for (const lang of ['en', 'sk'] as const)
    test(`word search menu fits ${size.name} ${size.width}x${size.height} ${lang}`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        hasTouch: size.touch,
      });
      const page = await context.newPage();
      const c = COPY[lang];
      await page.goto(`/${lang}/`);
      await openTopic(page, 'word-search');
      await expect(page.getByRole('heading', { level: 2 })).toHaveText(c.searchHeading);
      await expect(page.getByRole('heading', { level: 2 })).toBeFocused();
      await checkLayout(page);
      await page.getByRole('radio', { name: c.level3 }).click();
      await checkLayout(page);
      await context.close();
    });

// SCRUM-403: every subject screen fits the same way (own test per device: short under load).
for (const size of SIZES)
  for (const lang of ['en', 'sk'] as const)
    test(`subject screens fit ${size.name} ${size.width}x${size.height} ${lang}`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        viewport: { width: size.width, height: size.height },
        hasTouch: size.touch,
      });
      const page = await context.newPage();
      const c = COPY[lang];
      await page.goto(`/${lang}/`);
      for (const subject of ['maths', 'logic', 'memory', 'english'] as Subject[]) {
        await openSubject(page, subject);
        await expect(page.getByRole('heading', { level: 2 })).toHaveText(c.subjectHeading);
        await expect(page.getByRole('heading', { level: 2 })).toBeFocused();
        await checkLayout(page);
        await page.getByRole('button', { name: c.back }).click();
        await expect(page.getByRole('heading', { level: 2 })).toHaveText(c.courses);
      }
      await context.close();
    });

test('keyboard opens each course, Back returns, and focus is visible on cards', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/');
  await page.keyboard.press('Tab'); // Sign in (SCRUM-97), left of the gear
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeFocused();
  await page.keyboard.press('Tab'); // settings gear
  await page.keyboard.press('Tab');
  // SCRUM-309: "Bear picks a game" above the cards comes first.
  await expect(page.getByRole('button', { name: 'Bear picks a game' })).toBeFocused();
  await page.keyboard.press('Tab');
  // SCRUM-403: the subjects Maths, Logic, Memory, English.
  const math = page.getByRole('button', { name: 'Maths', exact: true });
  await expect(math).toBeFocused();
  expect(await math.evaluate((e) => getComputedStyle(e).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'What shall we try?' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Small maths', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  const topic = page.getByRole('button', { name: 'Add & subtract', exact: true });
  await expect(topic).toBeFocused();
  expect(await topic.evaluate((e) => getComputedStyle(e).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Add & subtract' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('radio', { name: /^Level 1 / })).toBeFocused();
  // SCRUM-133: the app bar comes before the screen, in visual order: Back, Sign in, Settings.
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.getByRole('heading', { name: 'What shall we try?' })).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Back to courses' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.getByRole('heading', { name: 'What shall we learn today?' })).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Logic', exact: true })).toBeFocused();
  for (let i = 0; i < 2; i++) await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'English', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Words', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Words' })).toBeFocused();
  const start = page.getByRole('button', { name: /Let’s listen/ });
  await start.focus();
  await page.keyboard.press('Enter');
  // English levels 1-2 start from the keyboard; focus moves to the speaker.
  await expect(page.getByRole('button', { name: 'Play the word again' })).toBeFocused();
});

test('touch taps open Maths and practice still starts from its menu', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  const page = await context.newPage();
  await page.goto('/');
  await openTopic(page, 'add-subtract');
  await page.getByRole('radio', { name: /^Level 2 / }).tap();
  await page.getByRole('button', { name: 'Let’s count' }).tap();
  await expect(page.locator('.practice')).toBeVisible();
  await page.getByRole('button', { name: 'Choose level' }).tap();
  await expect(page.getByRole('heading', { name: 'Add & subtract' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Level 2 / })).toBeChecked();
  await context.close();
});

for (const size of [SIZES[0], SIZES[1], SIZES[2], SIZES[6]])
  test(`200% text stays readable with SCRUM-36 scroll rules on ${size.name}`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      hasTouch: size.touch,
    });
    const page = await context.newPage();
    await page.goto('/');
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    // SCRUM-403: today's menus are topic menus.
    for (const course of ['small-maths', 'add-subtract', 'words', 'word-search', null] as const) {
      if (course) await openTopic(page, course);
      await checkLayout(page);
      // SCRUM-36 rule: fixed heading/controls stay fully visible, otherwise the page scrolls.
      const fit = await page.evaluate(() => {
        const main = document.querySelector('main')!;
        const bottom = (s: string) =>
          document.querySelector(s)?.getBoundingClientRect().bottom ?? 0;
        return {
          mode: main.dataset.menuMode,
          fixedVisible:
            bottom('.menu-heading') <= innerHeight + 1 &&
            bottom('.menu-controls') <= innerHeight + 1,
          pageScrolls: document.scrollingElement!.scrollHeight > innerHeight,
        };
      });
      if (fit.mode === 'contained') expect(fit.fixedVisible).toBe(true);
      else expect(fit).toMatchObject({ mode: 'flow', pageScrolls: true });
      if (course) await backHome(page);
    }
    await context.close();
  });

for (const [width, height] of [
  [733, 500],
  [844, 390],
])
  test(`short ${width}x${height} window: compact heading keeps level list scrolling on both menus`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const workspace = page.locator('.workspace');
    for (const course of ['add-subtract', 'words'] as const) {
      await openTopic(page, course);
      await expect(workspace).toHaveAttribute('data-menu-mode', 'contained');
      // SCRUM-403: a topic menu has at most 5 levels (Maths had 7, English 5): where all its levels
      // fit beside the full heading (733x500) the heading stays full; at 844x390 it compacts.
      const compact = (await workspace.getAttribute('data-menu-compact')) !== null;
      if (width === 844) expect(compact, course).toBe(true);
      if (compact) {
        await expect(page.locator('.menu-heading .intro')).toBeHidden();
        const h2 = await page
          .locator('.menu-heading h2')
          .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
        expect(h2).toBeLessThanOrEqual(24);
      } else await expect(page.locator('.menu-heading .intro')).toBeInViewport({ ratio: 1 });
      // The level list either scrolls inside itself or shows every level in full.
      const list = page.locator('.level-options');
      expect(
        await list.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const cards = [...el.querySelectorAll('label')].map((c) => c.getBoundingClientRect());
          return (
            el.scrollHeight > el.clientHeight + 1 ||
            cards.every((c) => c.top >= box.top - 1 && c.bottom <= box.bottom + 1)
          );
        }),
      ).toBe(true);
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1),
      ).toBe(true);
      const sizes = await page
        .locator('.session-options label')
        .evaluateAll((labels) =>
          labels.map((label) => Math.round(label.getBoundingClientRect().top)),
        );
      expect(new Set(sizes).size).toBe(1);
      await expect(page.locator('.start-button')).toBeInViewport({ ratio: 1 });
      await backHome(page);
    }
  });
