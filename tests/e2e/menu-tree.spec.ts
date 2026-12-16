import { expect, test, type Page } from '@playwright/test';
import { backHome, openSubject, openTopic, type Subject, type Topic } from './support/course';
import { ALL_DEVICES, DEVICE, type Device } from './support/devices';
import { setLanguage } from './support/language';
import { mockApi } from './support/mockApi';
import { SETTLE_WAIT_MS } from './support/timing';

// SCRUM-403 (SCRUM-408): the menu tree. Home → 4 subjects → their topics → each topic's level
// menu (levels from 1) → today's games. Chromium + Firefox. The Matching pairs board and the
// Pokémon names lesson are only measured here, never photographed.

const SUBJECTS = {
  en: ['Maths', 'Logic', 'Memory', 'English'],
  sk: ['Matematika', 'Logika', 'Pamäť', 'Angličtina'],
};
const TOPICS: Record<Subject, { id: Topic; en: string; sk: string; levels: [string, string][] }[]> =
  {
    maths: [
      {
        id: 'small-maths',
        en: 'Small maths',
        sk: 'Malá matematika',
        levels: [
          ['Count the pictures', ''],
          ['Take away', ''],
          ['Up to 12', 'Sčítame do 12'],
        ],
      },
      {
        id: 'add-subtract',
        en: 'Add & subtract',
        sk: 'Sčítanie a odčítanie',
        levels: [
          ['Hello, addition!', 'Ahoj, sčítanie!'],
          ['First steps', ''],
          ['Find the result', 'Hľadáme výsledok'],
          ['Find the missing number', 'Hľadáme chýbajúce číslo'],
          ['Big number adventure', ''],
        ],
      },
      {
        id: 'multiply-divide',
        en: 'Multiply & divide',
        sk: 'Násobenie a delenie',
        levels: [
          ['Equal groups', ''],
          ['Multiply & share', 'Násobíme a delíme'],
        ],
      },
    ],
    logic: [
      {
        id: 'honey-hunt',
        en: 'Honey hunt',
        sk: 'Cesta k medu',
        levels: [
          ['Bear goes to the honey', ''],
          ['Around the stones', ''],
        ],
      },
      {
        id: 'what-comes-next',
        en: 'What comes next?',
        sk: 'Čo príde ďalej?',
        levels: [
          ['Taking turns', 'Striedanie'],
          ['What is missing?', 'Čo chýba?'],
          ['Growing and turning', 'Rastie a otáča sa'],
        ],
      },
      {
        id: 'word-search',
        en: 'Word search',
        sk: 'Osemsmerovka',
        levels: [
          ['', ''],
          ['', ''],
          ['', ''],
        ],
      },
      // SCRUM-413: Number trail, Logic's 4th topic.
      {
        id: 'number-trail',
        en: 'Number trail',
        sk: 'Číselná cestička',
        levels: [
          ['4×4', '4×4'],
          ['4×4 with walls', '4×4 so stenami'],
          ['6×6', '6×6'],
          ['6×6 with walls', '6×6 so stenami'],
        ],
      },
    ],
    memory: [
      {
        id: 'matching-pairs',
        en: 'Matching pairs',
        sk: 'Pexeso',
        levels: [
          ['6 pictures', '6 obrázkov'],
          ['10 pictures', '10 obrázkov'],
          ['15 pictures', '15 obrázkov'],
        ],
      },
      {
        id: 'pokemon-names',
        en: 'Pokémon names',
        sk: 'Mená Pokémonov',
        levels: [
          ['2 names', '2 mená'],
          ['4 names', '4 mená'],
        ],
      },
    ],
    english: [
      {
        id: 'words',
        en: 'Words',
        sk: 'Slovíčka',
        levels: [
          ['Listen and choose', ''],
          ['Listen and choose: similar-sounding words', ''],
          ['Listen and write', ''],
        ],
      },
    ],
  };
const SUBJECT_IDS = Object.keys(TOPICS) as Subject[];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('bearmatics-logic-demo-seen', '1');
    localStorage.setItem('bearmatics-pattern-demo-seen', '1');
    localStorage.setItem('bearmatics-trail-demo-seen', '1');
  });
  await page.route('**/api/**', (r) =>
    r.fulfill({ contentType: 'application/json', body: '{"account":null,"available":false}' }),
  );
});

const cardNames = (page: Page) =>
  page
    .locator('.course-options .course-title')
    .evaluateAll((titles) => titles.map((t) => t.firstChild!.textContent));

test.describe('AC1-AC2: Home, subjects, topics, levels', () => {
  for (const lang of ['en', 'sk'] as const) {
    test(`Home order (${lang})`, async ({ page }) => {
      await page.goto(`/${lang}/`);
      await expect(page.locator('.bear-picks-button')).toBeVisible();
      expect(await cardNames(page)).toEqual([
        ...SUBJECTS[lang],
        lang === 'en' ? 'Games with friends' : 'Hry s kamarátmi',
      ]);
      // Bear picks comes first in the DOM (and keyboard) order.
      const order = await page
        .locator('.workspace button')
        .evaluateAll((b) => b.map((e) => e.getAttribute('aria-labelledby')));
      expect(order.slice(0, 6)).toEqual([
        'bear-picks-title',
        'subject-maths-title',
        'subject-logic-title',
        'subject-memory-title',
        'subject-english-title',
        'course-duo-title',
      ]);
    });
    // One test per subject keeps each short under full-suite load (macs4-runner.md).
    for (const subject of SUBJECT_IDS)
      test(`${subject}: its topics and each topic's levels (${lang})`, async ({ page }) => {
        await page.goto(`/${lang}/`);
        await openSubject(page, subject);
        expect(await cardNames(page)).toEqual(TOPICS[subject].map((t) => t[lang]));
        for (const topic of TOPICS[subject]) {
          await page.goto(`/${lang}/${subject}`);
          const card = page.locator(`.topic-${topic.id}`);
          await card.focus();
          await card.press('Enter');
          await expect(page.locator('.menu-heading h2')).toHaveText(topic[lang]);
          await expect(page.locator('.menu-heading .eyebrow')).toHaveText(
            SUBJECTS[lang][SUBJECT_IDS.indexOf(subject)],
          );
          const titles = await page
            .locator('.selection .level-option .level-title')
            .allTextContents();
          const word = lang === 'en' ? 'Level' : 'Úroveň';
          expect(titles.map((x) => x.split(' · ')[0])).toEqual(
            topic.levels.map((_, i) => `${word} ${i + 1}`),
          );
          topic.levels.forEach(([en, sk], i) => {
            const name = lang === 'en' ? en : sk;
            if (name) expect(titles[i]).toBe(`${word} ${i + 1} · ${name}`);
          });
        }
      });
  }
});

// Level names: EN = the table; SK checked where given ('' = numbering only).

/** What today's specs use to tell the lesson kind and its engine level. */
type Game = { topic: Topic; level: number; check: (page: Page) => Promise<void> };
const pill = (page: Page, level: number) =>
  expect(page.locator('.level-pill')).toHaveText(new RegExp(`Level ${level}\\b`));
const operators = async (page: Page, allowed: RegExp) => {
  const ops = await page.locator('.equation .operator, .practice .operator').allTextContents();
  expect(ops.length).toBeGreaterThan(0);
  for (const op of ops) if (op.trim() !== '=') expect(op.trim()).toMatch(allowed);
};
const GAMES: Record<Subject, Game[]> = {
  maths: [
    {
      topic: 'small-maths',
      level: 1,
      check: (p) => expect(p.locator('.practice--pictures')).toBeVisible(),
    },
    ...[2, 3].map((level) => ({
      topic: 'small-maths' as const,
      level,
      check: async (p: Page) => {
        await expect(p.locator('section.practice')).toBeVisible();
        await operators(p, /^[+−-]$/);
      },
    })),
    ...[1, 2, 3, 4, 5].map((level) => ({
      topic: 'add-subtract' as const,
      level,
      check: (p: Page) => operators(p, /^[+−-]$/),
    })),
    ...[1, 2].map((level) => ({
      topic: 'multiply-divide' as const,
      level,
      check: (p: Page) => operators(p, level === 1 ? /^×$/ : /^[×÷]$/),
    })),
  ],
  logic: [
    ...[1, 2].map((level) => ({
      topic: 'honey-hunt' as const,
      level,
      check: (p: Page) =>
        expect(p.locator('.logic-practice')).toHaveAttribute(
          'data-arrows',
          level === 1 ? '4' : '6',
        ),
    })),
    ...[1, 2, 3].map((level) => ({
      topic: 'what-comes-next' as const,
      level,
      check: (p: Page) =>
        expect(p.locator('.pattern-practice')).toHaveAttribute('data-level', String(level + 2)),
    })),
    ...[1, 2, 3].map((level) => ({
      topic: 'word-search' as const,
      level,
      check: (p: Page) =>
        expect(p.locator('.wordsearch-practice')).toHaveAttribute('data-level', String(level)),
    })),
    ...[1, 2, 3, 4].map((level) => ({
      topic: 'number-trail' as const,
      level,
      check: (p: Page) =>
        expect(p.locator('.trail-practice')).toHaveAttribute('data-level', String(level + 8)),
    })),
  ],
  memory: [
    ...[1, 2, 3].map((level) => ({
      topic: 'matching-pairs' as const,
      level,
      check: (p: Page) =>
        expect(p.locator('.pexeso-practice')).toHaveAttribute(
          'data-pairs',
          ['6', '10', '15'][level - 1],
        ),
    })),
    ...[1, 2].map((level) => ({
      topic: 'pokemon-names' as const,
      level,
      check: (p: Page) =>
        expect(p.locator('.names-practice .name-options')).toHaveAttribute(
          'data-count',
          level === 1 ? '2' : '4',
        ),
    })),
  ],
  english: [1, 2, 3].map((level) => ({
    topic: 'words' as const,
    level,
    check: async (p: Page) => {
      await expect(p.locator('.english-practice:not(.names-practice)')).toBeVisible();
      if (level === 3) await expect(p.getByRole('textbox')).toBeVisible();
      else await expect(p.locator('.english-practice .word-option').first()).toBeVisible();
    },
  })),
};

/**
 * SCRUM-408 (code review L1): the engine game each tree game starts (main's course and its menu
 * level, the lesson's `data-engine-level`), a literal copy of the approved table. Tells apart
 * games the lesson screen alone cannot (Add & subtract 1-5, Words 1/2, Small maths 2/3).
 */
const ENGINE: Record<string, string> = {
  'small-maths 1': 'small:1',
  'small-maths 2': 'small:2',
  'small-maths 3': 'small:3',
  'add-subtract 1': 'math:1',
  'add-subtract 2': 'math:2',
  'add-subtract 3': 'math:3',
  'add-subtract 4': 'math:4',
  'add-subtract 5': 'math:5',
  'multiply-divide 1': 'math:6',
  'multiply-divide 2': 'math:7',
  'honey-hunt 1': 'logic:1',
  'honey-hunt 2': 'logic:2',
  'what-comes-next 1': 'logic:3',
  'what-comes-next 2': 'logic:4',
  'what-comes-next 3': 'logic:5',
  'word-search 1': 'wordsearch:1',
  'word-search 2': 'wordsearch:2',
  'word-search 3': 'wordsearch:3',
  'number-trail 1': 'logic:9',
  'number-trail 2': 'logic:10',
  'number-trail 3': 'logic:11',
  'number-trail 4': 'logic:12',
  'matching-pairs 1': 'logic:6',
  'matching-pairs 2': 'logic:7',
  'matching-pairs 3': 'logic:8',
  'pokemon-names 1': 'english:4',
  'pokemon-names 2': 'english:5',
  'words 1': 'english:1',
  'words 2': 'english:2',
  'words 3': 'english:3',
};

test.describe('AC3: every game starts from its new place into the right engine', () => {
  test('the engine table has the 30 games (SCRUM-413: + Number trail 1-4)', () => {
    expect(Object.keys(ENGINE)).toHaveLength(30);
    expect(new Set(Object.values(ENGINE)).size).toBe(30);
  });
  for (const subject of SUBJECT_IDS)
    test(`${subject}: ${GAMES[subject].length} games`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.route('**/audio/**', (r) => r.fulfill({ status: 204 }));
      for (const game of GAMES[subject]) {
        const where = `${game.topic} ${game.level}`;
        await page.goto('/en/');
        await openTopic(page, game.topic);
        await page.locator(`.selection .level-option.level-${game.level}`).click();
        const counts = page.locator('.selection .session-options:not(.session-options-off) label');
        const cards = page.locator('.selection .card-sets');
        if (game.topic === 'matching-pairs') {
          // Cards choice on all 3 levels, no exercise-count choice (today's Logic 6-8).
          await expect(cards, where).toBeVisible();
          await expect(counts, where).toHaveCount(0);
        } else if (game.topic === 'number-trail') {
          // SCRUM-413: one puzzle per lesson, no count and no Cards choice.
          await expect(cards, where).toHaveCount(0);
          await expect(counts, where).toHaveCount(0);
        } else {
          await expect(cards, where).toHaveCount(0);
          await expect(counts, where).toHaveCount(3);
          await counts.first().click();
        }
        await page.locator('.selection .start-button').click();
        await pill(page, game.level);
        await expect(page.locator('main.workspace'), where).toHaveAttribute(
          'data-engine-level',
          ENGINE[where],
        );
        await game.check(page);
        // The progress bar's max: exercises; Number trail counts its squares (SCRUM-417 review I4:
        // 16 on the 4x4 boards of levels 1-2, 36 on the 6x6 boards of levels 3-4).
        if (game.topic === 'number-trail')
          await expect(page.locator('progress.viewport-progress'), where).toHaveAttribute(
            'max',
            game.level <= 2 ? '16' : '36',
          );
        else if (game.topic !== 'matching-pairs')
          await expect(page.locator('progress.viewport-progress'), where).toHaveAttribute(
            'max',
            '5',
          );
        expect(new URL(page.url()).pathname, where).toBe(
          `/en/${subject}/${game.topic}/${game.level}/play`,
        );
      }
    });
});

// ---- SCRUM-408 (code review M3, L2): real pointer taps, as a child uses the menus ----

/** The centre of an element in the viewport. */
async function centreOf(page: Page, selector: string) {
  const box = (await page.locator(selector).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Negative control (run with TAP_NEGATIVE=1): a guard that swallows every pointer tap on the
 * menu cards and level rows; the tap tests below must then fail.
 */
async function negativeControl(page: Page) {
  if (!process.env.TAP_NEGATIVE) return;
  await page.addInitScript(() =>
    document.addEventListener(
      'click',
      (e) => {
        const target = e.target as Element;
        if (e.detail > 0 && target.closest('.course-option, .level-option')) {
          e.stopImmediatePropagation();
          e.preventDefault();
        }
      },
      true,
    ),
  );
}

test.describe('pointer taps open the next screen (M3)', () => {
  test.use({ hasTouch: true });
  for (const subject of SUBJECT_IDS)
    test(`touch taps: Home → ${subject} → each topic → a level`, async ({ page }) => {
      await negativeControl(page);
      await page.setViewportSize({ width: DEVICE.phone.width, height: DEVICE.phone.height });
      for (const topic of TOPICS[subject]) {
        await page.goto('/en/');
        const s = await centreOf(page, `.subject-${subject}`);
        await page.touchscreen.tap(s.x, s.y);
        await expect(page.locator('.subject-choice'), topic.id).toBeVisible();
        // Taps after the settle time (> 600 ms) are deliberate and work.
        await page.waitForTimeout(SETTLE_WAIT_MS);
        const c = await centreOf(page, `.topic-${topic.id}`);
        await page.touchscreen.tap(c.x, c.y);
        await expect(page.locator('.menu-heading h2'), topic.id).toHaveText(topic.en);
        await page.waitForTimeout(SETTLE_WAIT_MS);
        const l = await centreOf(page, '.selection .level-option.level-2');
        await page.touchscreen.tap(l.x, l.y);
        await expect(
          page.locator('.selection .level-option.level-2 input'),
          topic.id,
        ).toBeChecked();
        await expect(page).toHaveURL(new RegExp(`/en/${subject}/${topic.id}/2$`));
      }
    });
});

test.describe('a double tap on a topic card chooses nothing in its menu (L2)', () => {
  test('trusted double click on a subject card: the topic card under the finger stays shut', async ({
    page,
  }) => {
    await page.setViewportSize({ width: DEVICE.phone.width, height: DEVICE.phone.height });
    await page.goto('/en/');
    const s = await centreOf(page, '.subject-logic');
    await page.mouse.move(s.x, s.y);
    await page.mouse.down({ clickCount: 1 });
    await page.mouse.up({ clickCount: 1 });
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
    await expect(page.locator('.subject-choice')).toBeVisible();
    await page.waitForTimeout(300);
    await expect(page.locator('.subject-choice')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/en/logic');
  });
  test('trusted double click: the second click lands on a level row of the new menu', async ({
    page,
  }) => {
    await negativeControl(page);
    await page.setViewportSize({ width: DEVICE.phone.width, height: DEVICE.phone.height });
    // Find a topic card whose centre lies over a level row (not level 1) or Start in its menu.
    let found: { topic: Topic; subject: Subject; at: string } | null = null;
    for (const subject of SUBJECT_IDS)
      for (const topic of TOPICS[subject]) {
        if (found) break;
        await page.goto(`/en/${subject}`);
        const c = await centreOf(page, `.topic-${topic.id}`);
        await page.goto(`/en/${subject}/${topic.id}`);
        await page.locator('.selection .start-button').waitFor();
        await page.waitForTimeout(150);
        const at = await page.evaluate(
          ({ x, y }) => {
            const el = document.elementFromPoint(x, y);
            const row = el?.closest('.level-option');
            if (row && !row.classList.contains('level-1')) return `row ${row.className}`;
            if (el?.closest('.start-button')) return 'start';
            return null;
          },
          { x: c.x, y: c.y },
        );
        if (at) found = { topic: topic.id, subject, at };
      }
    expect(found, 'a topic card over a level row or Start').not.toBeNull();
    const { topic, subject, at } = found!;
    await page.goto(`/en/${subject}`);
    await page.waitForTimeout(SETTLE_WAIT_MS);
    const c = await centreOf(page, `.topic-${topic}`);
    const details: number[] = [];
    await page.exposeFunction('recordDetail', (d: number) => details.push(d));
    await page.evaluate(() =>
      document.addEventListener(
        'click',
        (e) => (window as unknown as { recordDetail: (d: number) => void }).recordDetail(e.detail),
        true,
      ),
    );
    await page.mouse.move(c.x, c.y);
    await page.mouse.down({ clickCount: 1 });
    await page.mouse.up({ clickCount: 1 });
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
    await expect(page.locator('.menu-heading h2')).toHaveText(
      TOPICS[subject].find((t) => t.id === topic)!.en,
    );
    await page.waitForTimeout(300);
    expect(details.slice(0, 2), `${topic}: clicks (second over ${at})`).toEqual([1, 2]);
    // Nothing chosen, nothing started: level 1 still chosen, the menu's own address.
    await expect(page.locator('.selection .level-option.level-1 input')).toBeChecked();
    await expect(page.locator('.viewport-progress')).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(`/en/${subject}/${topic}`);
    // A deliberate tap after the settle time chooses as usual.
    await page.waitForTimeout(SETTLE_WAIT_MS);
    await page.locator('.selection .level-option.level-2').click();
    await expect(page.locator('.selection .level-option.level-2 input')).toBeChecked();
  });
});

test.describe('AC6: addresses, titles, Back/Forward, reload, wrong addresses', () => {
  test('taps write the addresses and titles; app Back walks topic → subject → Home', async ({
    page,
  }) => {
    await page.goto('/en/');
    await openSubject(page, 'logic');
    await expect(page).toHaveURL(/\/en\/logic$/);
    await expect(page).toHaveTitle('Logic – Bearmatics');
    const card = page.locator('.topic-word-search');
    await card.focus();
    await card.press('Enter');
    await expect(page).toHaveURL(/\/en\/logic\/word-search$/);
    await expect(page).toHaveTitle('Word search – Bearmatics');
    await page.locator('.selection .level-option.level-2').click();
    await expect(page).toHaveURL(/\/en\/logic\/word-search\/2$/);
    await expect(page).toHaveTitle('Word search, level 2 – Bearmatics');
    await page.reload();
    await expect(page.locator('.selection input[value="2"]')).toBeChecked();
    await expect(page).toHaveTitle('Word search, level 2 – Bearmatics');
    // App Back: subject, then Home; headings focused, page at the top.
    await page.locator('.app-bar .back-button').click();
    await expect(page).toHaveURL(/\/en\/logic$/);
    await expect(page.locator('.menu-heading h2')).toBeFocused();
    await page.locator('.app-bar .back-button').click();
    await expect(page).toHaveURL(/\/en\/$/);
    await expect(page.locator('.menu-heading h2')).toBeFocused();
    // Slovak: the same address words, Slovak titles.
    await setLanguage(page, 'Slovenčina');
    await expect(page).toHaveURL(/\/sk\/$/);
    await openTopic(page, 'pokemon-names');
    await expect(page).toHaveURL(/\/sk\/memory\/pokemon-names$/);
    await expect(page).toHaveTitle('Mená Pokémonov – Bearmatics');
    await page.locator('.selection .level-option.level-2').click();
    await expect(page).toHaveTitle('Mená Pokémonov, úroveň 2 – Bearmatics');
    await page.goto('/sk/memory');
    await expect(page).toHaveTitle('Pamäť – Bearmatics');
  });

  test('browser Back and Forward walk the tree; a lesson goes back to its topic menu', async ({
    page,
  }) => {
    await page.goto('/en/');
    await openTopic(page, 'add-subtract');
    await page.locator('.selection .level-option.level-3').click();
    await page.locator('.selection .session-options label').first().click();
    await page.locator('.selection .start-button').click();
    await expect(page).toHaveURL(/\/en\/maths\/add-subtract\/3\/play$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/en\/maths\/add-subtract\/3$/);
    await expect(page.locator('.selection input[value="3"]')).toBeChecked();
    await page.goBack();
    await expect(page).toHaveURL(/\/en\/maths$/);
    await expect(page.locator('.topic-add-subtract')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/en\/$/);
    await expect(page.locator('.subject-maths')).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(/\/en\/maths$/);
    await page.goForward();
    await expect(page).toHaveURL(/\/en\/maths\/add-subtract\/3$/);
    await expect(page.locator('.selection input[value="3"]')).toBeChecked();
    await backHome(page);
    await expect(page).toHaveURL(/\/en\/$/);
  });

  for (const [address, path, heading] of [
    ['/en/logic/6', '/en/logic', 'What shall we try?'],
    ['/en/word-search', '/en/', 'What shall we learn today?'],
    ['/en/small-maths', '/en/', 'What shall we learn today?'],
    ['/en/maths/honey-hunt', '/en/maths', 'What shall we try?'],
    ['/sk/memory/pokemon-names/3', '/sk/memory/pokemon-names', 'Mená Pokémonov'],
    ['/en/memory/matching-pairs/3/play', '/en/memory/matching-pairs/3', 'Matching pairs'],
  ])
    test(`wrong or lesson address ${address} → ${path} (fixed in place)`, async ({ page }) => {
      await page.goto(address);
      await expect(page.locator('.menu-heading h2')).toHaveText(heading);
      await expect.poll(() => new URL(page.url()).pathname).toBe(path);
      // Fixed in place: Back leaves the app's entries (about:blank), not to the wrong address.
      expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(2);
    });
});

// ---- AC7: targets, names, icons, fit ----

const MENU_SCREENS = [
  '',
  'maths',
  'logic',
  'memory',
  'english',
  'maths/add-subtract',
  'memory/matching-pairs',
];

/** Layout problems of the menu screen shown (empty = fine). Real element positions. */
async function fitProblems(page: Page, zoomed: boolean) {
  return page.evaluate((zoomed) => {
    const out: string[] = [];
    const doc = document.documentElement;
    const ws = document.querySelector<HTMLElement>('.workspace')!;
    const subject = !!ws.querySelector('.subject-choice');
    const home = !!ws.querySelector('.course-choice');
    if (doc.scrollWidth > doc.clientWidth)
      out.push(`horizontal scroll ${doc.scrollWidth - doc.clientWidth}`);
    if (!zoomed) {
      if (ws.dataset.menuMode === 'flow') out.push('flow at 100% text');
      const scroll = doc.scrollHeight - doc.clientHeight;
      if (scroll > 0) out.push(`page scroll ${scroll}`);
      if (subject) {
        // Whole inside the list, the workspace and the window (no clipped or hidden card).
        const list = ws.querySelector('.level-options')!.getBoundingClientRect();
        const box = ws.getBoundingClientRect();
        const bottom = Math.min(list.bottom, box.bottom, window.innerHeight);
        for (const c of ws.querySelectorAll('.level-option')) {
          const r = c.getBoundingClientRect();
          if (r.top < list.top - 1 || r.bottom > bottom + 1) out.push('topic card cut off');
        }
      }
    }
    const targets = [
      ...ws.querySelectorAll<HTMLElement>('.level-option, .course-option, .bear-picks-button'),
    ];
    for (const t of targets) {
      const r = t.getBoundingClientRect();
      if (Math.min(r.width, r.height) < 48) out.push(`target ${Math.round(r.height)} px`);
    }
    if (subject || home)
      for (const t of ws.querySelectorAll('.course-title')) {
        const name = t.firstChild!;
        const range = document.createRange();
        range.selectNodeContents(name);
        const lines = () => new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
        const tag = t.querySelector<HTMLElement>('.course-tag');
        if (!tag) continue;
        const withTag = lines();
        tag.style.setProperty('display', 'none', 'important');
        const without = lines();
        tag.style.removeProperty('display');
        if (withTag > without) out.push(`tag wraps ${name.textContent}`);
      }
    return out;
  }, zoomed);
}

/**
 * At 200% text: every card can be brought into view and is not covered there. The check waits
 * for the layout to settle (the menu hook re-measures a frame after the text grows; macs4 once
 * hit card 1 before that, a probe never found a real overlap) and gives up after ~1.5 s.
 */
async function unreachable(page: Page) {
  const cards = page.locator('.workspace .level-option');
  const out: string[] = [];
  for (let i = 0; i < (await cards.count()); i++) {
    const card = cards.nth(i);
    const miss = await card.evaluate(async (c) => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)));
      let last = '';
      let seen = '';
      for (let tries = 0; tries < 30; tries++) {
        c.scrollIntoView({ block: 'center' });
        await frame();
        await frame();
        const r = c.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + Math.min(r.height / 2, 20);
        const place = `${Math.round(r.top)},${Math.round(r.left)}`;
        const inView = y >= 0 && y <= window.innerHeight && x >= 0 && x <= window.innerWidth;
        const at = inView ? document.elementFromPoint(x, y) : null;
        if (at && c.contains(at)) {
          if (place === last) return null;
        } else {
          seen = at ? `${at.tagName.toLowerCase()}.${at.className}` : 'outside the window';
          await new Promise((r) => setTimeout(r, 50));
        }
        last = place;
      }
      return seen || 'still moving';
    });
    if (miss !== null) out.push(`card ${i + 1} (${miss})`);
  }
  return out;
}

const DEVICES = ALL_DEVICES.filter((d) => d.name !== 'phone 369');

test.describe('AC7: accessible names, icons, targets', () => {
  for (const lang of ['en', 'sk'] as const)
    test(`names equal the visible names, icons decorative (${lang})`, async ({ page }) => {
      for (const screen of MENU_SCREENS.slice(0, 5)) {
        await page.goto(`/${lang}/${screen}`);
        await page.locator('.course-options').waitFor();
        const names = await cardNames(page);
        for (const name of names)
          await expect(page.getByRole('button', { name: name!, exact: true })).toHaveCount(1);
        for (const svg of await page.locator('.course-icon svg').all())
          await expect(svg).toHaveAttribute('aria-hidden', 'true');
        await expect(page.locator('.course-tag[aria-hidden="true"]')).toHaveCount(
          screen ? names.length : 0,
        );
      }
    });
});

const fitOn = (d: Device, signedIn: boolean, lang: 'en' | 'sk') =>
  test(`fit ${d.name} ${d.width}x${d.height} ${lang}${signedIn ? ' signed in' : ''}`, async ({
    page,
  }) => {
    if (signedIn)
      await mockApi(page, {
        nickname: 'Abcdefghijkl',
        points: 1234,
        streak: 12,
        frozen: false,
        today: true,
      });
    await page.setViewportSize({ width: d.width, height: d.height });
    const problems: string[] = [];
    for (const screen of MENU_SCREENS) {
      await page.goto(`/${lang}/${screen}`);
      await page.locator('.menu-heading h2').waitFor();
      if (signedIn) await page.locator('.account-button.signed-in').waitFor();
      await page.waitForTimeout(80);
      for (const p of await fitProblems(page, false)) problems.push(`${lang}/${screen}: ${p}`);
    }
    expect(problems).toEqual([]);
  });

test.describe('AC7: fit at the defined devices (EN/SK)', () => {
  for (const lang of ['en', 'sk'] as const) {
    for (const d of DEVICES) fitOn(d, false, lang);
    // SCRUM-408 (code review L2): signed in (12-character nickname) at every defined device too.
    for (const d of DEVICES) fitOn(d, true, lang);
  }
});

test.describe('AC7: 200% text keeps the scroll fallback', () => {
  for (const lang of ['en', 'sk'] as const)
    for (const d of [DEVICE.smallPhone, DEVICE.phone, DEVICE.phoneLandscape, DEVICE.wideShort])
      test(`200% ${d.name} ${lang}`, async ({ page }) => {
        test.setTimeout(60_000);
        await page.setViewportSize({ width: d.width, height: d.height });
        const problems: string[] = [];
        for (const screen of MENU_SCREENS) {
          await page.goto(`/${lang}/${screen}`);
          await page.locator('.menu-heading h2').waitFor();
          await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
          await page.waitForTimeout(80);
          for (const p of [...(await fitProblems(page, true)), ...(await unreachable(page))])
            problems.push(`${lang}/${screen}: ${p}`);
        }
        expect(problems).toEqual([]);
      });
});

test.describe('negative controls: each layout check fails on a broken layout', () => {
  test('page scroll / flow, cut topic cards, small targets, a wrapping tag, unreachable cards', async ({
    page,
  }) => {
    await page.setViewportSize({ width: DEVICE.phone.width, height: DEVICE.phone.height });
    const broken = async (address: string, css: string, zoomed = false) => {
      await page.goto(address);
      await page.locator('.menu-heading h2').waitFor();
      await page.addStyleTag({ content: css });
      await page.waitForTimeout(150);
      return [...(await fitProblems(page, zoomed)), ...(zoomed ? await unreachable(page) : [])];
    };
    expect(await broken('/en/', '.workspace { min-height: 1600px !important }')).toContainEqual(
      expect.stringMatching(/page scroll|flow/),
    );
    expect(
      await broken('/en/memory', '.subject-choice .level-option { min-height: 600px !important }'),
    ).toContainEqual(expect.stringMatching(/cut off|page scroll|flow/));
    expect(
      await broken(
        '/en/maths/add-subtract',
        '.level-option { min-height: 0 !important; height: 30px !important; padding: 0 !important }',
      ),
    ).toContainEqual(expect.stringMatching(/^target /));
    expect(
      await broken(
        '/en/maths',
        '.course-title { display: flex !important } .course-tag { flex: 0 0 75% !important }',
      ),
    ).toContainEqual(expect.stringMatching(/^tag wraps /));
    await page.setViewportSize({
      width: DEVICE.smallPhone.width,
      height: DEVICE.smallPhone.height,
    });
    expect(
      await broken(
        '/en/maths/add-subtract',
        'html { font-size: 200% !important } html, body, .workspace, .level-options { overflow: clip !important; max-height: 100vh !important }',
        true,
      ),
    ).toContainEqual(expect.stringMatching(/^card /));
  });
});
