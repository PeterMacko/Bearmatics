import { expect, test, type Browser, type Page } from '@playwright/test';
import { POKEMON_PICTURES } from '../../src/logic/pexeso';
import { pokemonNames } from '../../src/i18n/logic';
import { DEVICE, type Device } from './support/devices';
import { mockApi } from './support/mockApi';

// SCRUM-399: English levels 4-5 "Pokémon names" (AC1-AC3, AC6). The real name files are played
// (review I4); a route only aborts them where a failed play is the point.

type Lang = 'en' | 'sk';
const COPY = {
  en: {
    course: 'English',
    level: 'Level',
    start: 'Let’s listen',
    picture: 'Which Pokémon is this?',
  },
  sk: {
    course: 'Angličtina',
    level: 'Úroveň',
    start: 'Poďme počúvať',
    picture: 'Ktorý Pokémon je to?',
  },
} as const;
// SCRUM-403: today's English 4-5 are Memory → Pokémon names 1-2, renamed "2 names" / "4 names";
// English 1 is English → Words 1. `level` below stays today's English level.
const TITLES = {
  en: { 4: '2 names', 5: '4 names' },
  sk: { 4: '2 mená', 5: '4 mená' },
} as const;
const ADDRESS = { 1: 'english/words', 4: 'memory/pokemon-names', 5: 'memory/pokemon-names' };
const SHOWN = { 1: 1, 4: 1, 5: 2 } as const;
const NAMES = POKEMON_PICTURES.map((id) => pokemonNames[id]);

/** Every defined device (Peter's test scope, SCRUM-71) plus the foldable with browser bars. */
const DEVICES: Device[] = [
  DEVICE.phone,
  DEVICE.phone360,
  DEVICE.smallPhone,
  DEVICE.phoneLandscape,
  DEVICE.smallPhoneLandscape,
  DEVICE.tablet,
  DEVICE.tabletLandscape,
  DEVICE.foldable,
  DEVICE.foldableBrowserBar,
  DEVICE.foldableVivaldi,
  DEVICE.wideShort,
  DEVICE.wideShortSmall,
  DEVICE.desktop,
];

/**
 * A page on `device`: plays are recorded (`window.played`, paths), and so are the HTTP statuses of
 * the name files (`statuses`); the files are the real ones, aborted only while `state.fail`.
 */
async function lessonPage(browser: Browser, device: Device, signedIn = false) {
  const context = await browser.newContext({
    viewport: { width: device.width, height: device.height },
    hasTouch: device.touch,
  });
  await context.addInitScript(() => {
    const w = window as unknown as { played: string[] };
    w.played = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      w.played.push(new URL(this.src).pathname);
      return play.call(this);
    };
  });
  const page = await context.newPage();
  if (signedIn)
    await mockApi(page, {
      nickname: 'Abcdefghijkl',
      points: 1234,
      streak: 5,
      frozen: false,
      today: true,
    });
  const state = { fail: false };
  await page.route('**/audio/**/*.mp3', (route) =>
    state.fail && route.request().resourceType() === 'media' ? route.abort() : route.continue(),
  );
  const statuses = new Map<string, number[]>();
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname;
    if (path.startsWith('/audio/pokemon/'))
      statuses.set(path, [...(statuses.get(path) ?? []), response.status()]);
  });
  return { page, state, statuses };
}

/** Review I4: every played name file came back from the server (200; media ranges 206). */
async function expectServed(statuses: Map<string, number[]>, paths: string[]) {
  for (const path of paths) {
    await expect.poll(() => statuses.get(path) ?? [], path).toContain(200);
    expect(
      statuses.get(path)!.every((s) => s === 200 || s === 206),
      path,
    ).toBe(true);
  }
}

const played = (page: Page) =>
  page.evaluate(() => (window as unknown as { played: string[] }).played);

/** Opens the level (today's English 1 / 4 / 5, by its new address) and starts a lesson (5 questions when `five`). */
async function start(page: Page, lang: Lang, level: 1 | 4 | 5, five = false) {
  await page.goto(`/${lang}/${ADDRESS[level]}/${SHOWN[level]}`);
  await expect(
    page.getByRole('radio', { name: new RegExp(`^${COPY[lang].level} ${SHOWN[level]} ·`) }),
  ).toBeChecked();
  if (five) {
    await page.locator('.session-options label').first().click();
    await expect(page.locator('.session-options input').first()).toBeChecked();
  }
  await page.getByRole('button', { name: COPY[lang].start }).click();
  await expect(page.locator('.word-option').first()).toBeVisible();
}

const target = (page: Page) => page.locator('.names-picture').getAttribute('data-picture');
const ids = (page: Page) =>
  page
    .locator('.name-options .word-option')
    .evaluateAll((els) => els.map((b) => b.getAttribute('data-name')));

/** Layout numbers of the lesson on screen (AC6): page scroll, box/text overlaps, sizes, lines. */
function measure(page: Page) {
  return page.evaluate(() => {
    const de = document.documentElement;
    const shown = (el: Element | null): el is HTMLElement => {
      if (!el) return false;
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return (
        s.display !== 'none' &&
        s.visibility !== 'hidden' &&
        r.width > 1 &&
        r.height > 1 &&
        !s.clipPath.includes('inset(50%)')
      );
    };
    type Item = { name: string; r: DOMRect };
    const boxes: Item[] = [];
    const texts: Item[] = [];
    const box = (el: Element | null, name: string) =>
      shown(el) && boxes.push({ name, r: el.getBoundingClientRect() });
    const text = (el: Element | null, name: string) => {
      if (!shown(el)) return;
      const range = document.createRange();
      range.selectNodeContents(el);
      for (const r of range.getClientRects())
        if (r.width > 0.5 && r.height > 0.5) texts.push({ name, r });
    };
    box(document.querySelector('.names-picture'), 'picture');
    box(document.querySelector('.speaker-button'), 'speaker');
    box(document.querySelector('.companion .bear'), 'bear');
    document.querySelectorAll('.word-option').forEach((b, i) => box(b, `button${i}`));
    box(document.querySelector('.answer-actions .answer-button'), 'check');
    document
      .querySelectorAll('.app-bar > :not(.app-bar-end), .app-bar-end > *')
      .forEach((b, i) => box(b, `bar${i}`));
    text(document.querySelector('.exercise-position'), 'position');
    text(document.querySelector('.feedback'), 'feedback');
    text(document.querySelector('.practice h2'), 'heading');
    const hit = (a: DOMRect, b: DOMRect) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    // Each overlapping pair with its depth (vertical, px; the deepest of its boxes).
    const overlaps = new Map<string, number>();
    const all = [...boxes, ...texts];
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++)
        if (all[i].name !== all[j].name && hit(all[i].r, all[j].r)) {
          const pair = `${all[i].name}/${all[j].name}`;
          const depth =
            Math.min(all[i].r.bottom, all[j].r.bottom) - Math.max(all[i].r.top, all[j].r.top);
          overlaps.set(pair, Math.max(depth, overlaps.get(pair) ?? 0));
        }
    const buttons = [...document.querySelectorAll<HTMLElement>('.word-option')];
    const check = document.querySelector('.answer-actions .answer-button')!.getBoundingClientRect();
    const picture = document.querySelector('.names-picture')?.getBoundingClientRect();
    return {
      scroll: de.scrollHeight - de.clientHeight,
      sideScroll: de.scrollWidth - de.clientWidth,
      overlaps: [...overlaps].map(([pair, depth]) => ({ pair, depth })),
      smallest: Math.min(...buttons.map((b) => Math.min(b.offsetWidth, b.offsetHeight))),
      oneLine: buttons.every((b) => {
        const range = document.createRange();
        range.selectNodeContents(b);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size <= 1;
      }),
      checkInView: check.top + scrollY >= 0 && check.bottom + scrollY <= de.clientHeight + 0.5,
      picture: picture ? Math.round(Math.min(picture.width, picture.height)) : 0,
      bear: Math.round(
        document.querySelector('.companion .bear')?.getBoundingClientRect().width ?? 0,
      ),
    };
  });
}
type Layout = Awaited<ReturnType<typeof measure>>;

/**
 * What is wrong with a names lesson's layout, compared with level 1 at the same device (`bear`:
 * level 1's bear size, the picture's minimum on upright phones and wide screens, review I5).
 */
function problems(
  layout: Layout,
  level1Scroll: number,
  { bigText = false, bear }: { bigText?: boolean; bear?: number } = {},
) {
  const out: string[] = [];
  if (layout.scroll > level1Scroll)
    out.push(`page scroll ${layout.scroll} > level 1 ${level1Scroll}`);
  if (bear !== undefined && layout.picture < bear)
    out.push(`picture ${layout.picture} px < level 1 bear ${bear} px`);
  if (layout.sideScroll > 0) out.push(`side scroll ${layout.sideScroll}`);
  // At 200% text the position line's taller line box touches the parts above and below it by
  // 1-3 px on level 1 too (Firefox); only such shallow touches are allowed (review I2).
  const overlaps = layout.overlaps
    .filter((o) => !(bigText && o.pair.includes('position') && o.depth <= 3))
    .map((o) => o.pair);
  if (overlaps.length) out.push(`overlaps ${overlaps.join(', ')}`);
  if (layout.smallest < 48) out.push(`button ${layout.smallest} px`);
  // Long words may wrap at 200% text, as on levels 1-2.
  if (!bigText && !layout.oneLine) out.push('a name wraps');
  if (!bigText && !layout.checkInView) out.push('Check below the fold');
  return out;
}

const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 200))),
      ),
  );

/** Level 1 at this device: the reference (levels 1-3 are unchanged): page scroll and bear size. */
async function level1(browser: Browser, device: Device, lang: Lang, big = false) {
  const { page } = await lessonPage(browser, device);
  await start(page, lang, 1);
  if (big) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await settle(page);
  const { scroll, bear } = await measure(page);
  await page.context().close();
  return { scroll, bear };
}
const level1Scroll = async (browser: Browser, device: Device, lang: Lang, big = false) =>
  (await level1(browser, device, lang, big)).scroll;

test.describe('AC1 menu and addresses', () => {
  for (const lang of ['en', 'sk'] as const)
    test(`the Pokémon names menu shows levels 1 and 2 (${lang}); their addresses open them`, async ({
      page,
    }) => {
      await page.goto(`/${lang}/memory/pokemon-names`);
      for (const level of [4, 5] as const)
        await expect(
          page.getByRole('radio', { name: new RegExp(`^${COPY[lang].level} ${SHOWN[level]} ·`) }),
        ).toHaveAccessibleName(
          new RegExp(`^${COPY[lang].level} ${SHOWN[level]} · ${TITLES[lang][level]}`),
        );
      const n = lang === 'sk' ? 1 : 2;
      await page.goto(`/${lang}/memory/pokemon-names/${n}`);
      await expect(
        page.getByRole('radio', { name: new RegExp(`^${COPY[lang].level} ${n} ·`) }),
      ).toBeChecked();
      await page.goto(`/${lang}/memory/pokemon-names/3`);
      await expect
        .poll(() => page.evaluate(() => location.pathname))
        .toBe(`/${lang}/memory/pokemon-names`);
    });
});

test.describe('AC2 name buttons', () => {
  for (const level of [4, 5] as const)
    test(`level ${level}: every question shows ${level === 4 ? 2 : 4} different names, one is the Pokémon shown`, async ({
      browser,
    }) => {
      const { page } = await lessonPage(browser, DEVICE.phone);
      await start(page, 'en', level, true);
      for (let i = 0; i < 5; i++) {
        const shown = await target(page);
        const names = await ids(page);
        expect(names).toHaveLength(level === 4 ? 2 : 4);
        expect(new Set(names).size).toBe(names.length);
        expect(names).toContain(shown);
        for (const id of names) expect(POKEMON_PICTURES).toContain(id);
        await page.locator(`.word-option[data-name="${shown}"]`).click();
        await page.locator('.answer-button').click();
        await page.locator('.answer-button').click(); // Next / See how you did
      }
      await expect(page.locator('.summary')).toBeVisible();
      await page.context().close();
    });
});

test.describe('AC3 sound and answers', () => {
  test('nothing plays on Start; a tapped name plays its own file; Next is quiet', async ({
    browser,
  }) => {
    const { page, statuses } = await lessonPage(browser, DEVICE.phone);
    await start(page, 'en', 5);
    expect(await played(page)).toEqual([]);
    const [first, second] = await ids(page);
    await page.locator(`.word-option[data-name="${first}"]`).click();
    await page.locator(`.word-option[data-name="${second}"]`).click();
    expect(await played(page)).toEqual([
      `/audio/pokemon/${first}.mp3`,
      `/audio/pokemon/${second}.mp3`,
    ]);
    await expectServed(statuses, [`/audio/pokemon/${first}.mp3`, `/audio/pokemon/${second}.mp3`]);
    await expect(page.locator(`.word-option[data-name="${second}"]`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.locator(`.word-option[data-name="${await target(page)}"]`).click();
    await page.locator('.answer-button').click();
    const before = (await played(page)).length;
    await page.locator('.answer-button').click(); // Next name
    await expect(page.locator('.exercise-position')).toContainText('2');
    expect(await played(page)).toHaveLength(before);
    await page.context().close();
  });

  test('a failed play shows the could-not-play line; Try again plays the name again', async ({
    browser,
  }) => {
    const { page, state, statuses } = await lessonPage(browser, DEVICE.smallPhone);
    await start(page, 'en', 5);
    state.fail = true;
    const [, tapped] = await ids(page);
    await page.locator(`.word-option[data-name="${tapped}"]`).click();
    await expect(page.getByRole('alert')).toContainText('The name could not play.');
    state.fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect((await played(page)).slice(-2)).toEqual([
      `/audio/pokemon/${tapped}.mp3`,
      `/audio/pokemon/${tapped}.mp3`,
    ]);
    await expectServed(statuses, [`/audio/pokemon/${tapped}.mp3`]);
    await page.context().close();
  });

  test('a wrong name can be tried again; the right one then counts', async ({ browser }) => {
    const { page } = await lessonPage(browser, DEVICE.phone);
    await start(page, 'en', 4);
    const shown = await target(page);
    const wrong = (await ids(page)).find((id) => id !== shown)!;
    await page.locator(`.word-option[data-name="${wrong}"]`).click();
    await page.locator('.answer-button').click();
    await expect(page.locator(`.word-option[data-name="${wrong}"]`)).toHaveAttribute(
      'data-state',
      'incorrect',
    );
    await expect(page.getByRole('status')).toContainText('Not quite');
    await page.locator(`.word-option[data-name="${shown}"]`).click();
    await page.locator('.answer-button').click();
    await expect(page.locator(`.word-option[data-name="${shown}"]`)).toHaveAttribute(
      'data-state',
      'correct',
    );
    await page.context().close();
  });
});

test.describe('AC6 picture and layout', () => {
  test('the picture is named neutrally; no Pokémon name outside the name buttons', async ({
    browser,
  }) => {
    const { page } = await lessonPage(browser, DEVICE.phone);
    /** The Pokémon names (any letter case, review I11) outside the name buttons' group. */
    const leaks = async () => {
      const withoutGroup = await page.evaluate(() => {
        const main = document.querySelector('main')!.cloneNode(true) as HTMLElement;
        main.querySelector('.name-options')?.remove();
        return [
          main.textContent,
          ...[...main.querySelectorAll('*')].flatMap((el) => [
            el.getAttribute('aria-label'),
            el.getAttribute('alt'),
            el.getAttribute('title'),
          ]),
        ].join(' ');
      });
      return NAMES.filter((name) => withoutGroup.toLowerCase().includes(name.toLowerCase()));
    };
    for (const lang of ['en', 'sk'] as const) {
      await start(page, lang, 5);
      await expect(page.getByRole('img', { name: COPY[lang].picture, exact: true })).toBeVisible();
      // Text and accessible names of everything but the name buttons' group say no name.
      expect(await leaks(), lang).toEqual([]);
    }
    // Negative control: an id-based lower-case label (Slovak page) is caught.
    await page.locator('.practice h2').evaluate((h) => h.setAttribute('aria-label', 'pikachu'));
    expect(await leaks()).toEqual(['Pikachu']);
    await page.context().close();
  });

  for (const device of DEVICES)
    test(`fits ${device.name} ${device.width}x${device.height}: no new scroll, no overlap, names on one line (EN/SK, failed play, wrong and right answer)`, async ({
      browser,
    }) => {
      test.setTimeout(150_000);
      // Landscape phones have their own picture targets; elsewhere at least level 1's bear.
      const landscapePhone =
        device === DEVICE.phoneLandscape || device === DEVICE.smallPhoneLandscape;
      for (const lang of ['en', 'sk'] as const) {
        const { scroll: reference, bear } = await level1(browser, device, lang);
        const check = { bear: landscapePhone ? undefined : bear };
        for (const level of [4, 5] as const) {
          const { page, state } = await lessonPage(browser, device);
          await start(page, lang, level);
          await settle(page);
          const layout = await measure(page);
          expect(problems(layout, reference, check), `${lang} L${level} start`).toEqual([]);
          // Targets of the layout proposal: the picture is the main element.
          if (device === DEVICE.phoneLandscape) expect(layout.picture).toBeGreaterThanOrEqual(150);
          if (device === DEVICE.smallPhoneLandscape)
            expect(layout.picture).toBeGreaterThanOrEqual(120);
          // The failed-play line with Try again (after a tap on a name).
          state.fail = true;
          await page.locator('.word-option').nth(1).click();
          await expect(page.getByRole('alert')).toBeVisible();
          await settle(page);
          expect(
            problems(await measure(page), reference, check),
            `${lang} L${level} failed play`,
          ).toEqual([]);
          state.fail = false;
          // Review I5: after a wrong answer (feedback line) and after the right one (Next).
          const shown = (await target(page))!;
          const wrong = (await ids(page)).find((id) => id !== shown)!;
          await page.locator(`.word-option[data-name="${wrong}"]`).click();
          await page.locator('.answer-button').click();
          await expect(page.locator(`.word-option[data-name="${wrong}"]`)).toHaveAttribute(
            'data-state',
            'incorrect',
          );
          await settle(page);
          expect(
            problems(await measure(page), reference, check),
            `${lang} L${level} wrong answer`,
          ).toEqual([]);
          await page.locator(`.word-option[data-name="${shown}"]`).click();
          await page.locator('.answer-button').click();
          await expect(page.locator(`.word-option[data-name="${shown}"]`)).toHaveAttribute(
            'data-state',
            'correct',
          );
          await settle(page);
          expect(
            problems(await measure(page), reference, check),
            `${lang} L${level} right answer`,
          ).toEqual([]);
          await page.context().close();
        }
      }
    });

  /**
   * Review I1: every name into the buttons (the longest first, then all 15 in groups), refit, and
   * which ones break onto two lines or out of their square (deterministic, like the 111-word check
   * on levels 1-2). `css` injects a defect first (negative control).
   */
  async function brokenNames(page: Page, level: 4 | 5, css?: string) {
    if (css) await page.addStyleTag({ content: css });
    const count = level === 4 ? 2 : 4;
    const groups = [['Jigglypuff', 'Charmander', 'Bulbasaur', 'Dragonite'].slice(0, count)];
    for (let i = 0; i < NAMES.length; i += count) groups.push(NAMES.slice(i, i + count));
    const broken: string[] = [];
    for (const group of groups)
      broken.push(
        ...(await page.evaluate(async (group) => {
          const buttons = [...document.querySelectorAll<HTMLElement>('.name-options .word-option')];
          buttons.forEach((b, i) => (b.textContent = group[i % group.length]));
          window.dispatchEvent(new Event('resize'));
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          return buttons
            .filter((b) => {
              const range = document.createRange();
              range.selectNodeContents(b);
              return range.getClientRects().length !== 1 || b.scrollWidth > b.clientWidth;
            })
            .map((b) => b.textContent ?? '');
        }, group)),
      );
    return [...new Set(broken)];
  }

  for (const device of DEVICES)
    test(`review I1: all 15 names stay on one line at ${device.name} ${device.width}x${device.height} (L4/L5, EN/SK)`, async ({
      browser,
    }) => {
      test.setTimeout(120_000);
      for (const lang of ['en', 'sk'] as const)
        for (const level of [4, 5] as const) {
          const { page } = await lessonPage(browser, device);
          await start(page, lang, level);
          await settle(page);
          expect(await brokenNames(page, level), `${lang} L${level}`).toEqual([]);
          await page.context().close();
        }
    });

  test('review I1: the one-line check catches names without the 0.75rem font floor (320x568, 884x600 in Firefox)', async ({
    browser,
    browserName,
  }) => {
    // Without the floor Charmander breaks at 320x568 in both engines and at 884x600 in Firefox
    // (Chromium's narrower text still fits there).
    const devices = [
      DEVICE.smallPhone,
      ...(browserName === 'firefox' ? [DEVICE.foldableVivaldi] : []),
    ];
    for (const device of devices) {
      const { page } = await lessonPage(browser, device);
      await start(page, 'en', 5);
      await settle(page);
      const broken = await brokenNames(page, 5, '.name-options { --word-font-min: 1 !important; }');
      expect(broken, `${device.width}x${device.height}`).not.toEqual([]);
      await page.context().close();
    }
  });

  for (const device of [DEVICE.smallPhone, DEVICE.wideShort])
    test(`signed in with a 12-character nickname, ${device.name}: no new scroll or overlap`, async ({
      browser,
    }) => {
      const reference = await (async () => {
        const { page } = await lessonPage(browser, device, true);
        await start(page, 'sk', 1);
        await settle(page);
        const { scroll } = await measure(page);
        await page.context().close();
        return scroll;
      })();
      for (const level of [4, 5] as const) {
        const { page } = await lessonPage(browser, device, true);
        await start(page, 'sk', level);
        await expect(page.locator('.app-bar')).toContainText('Abcdefghijkl');
        await settle(page);
        expect(problems(await measure(page), reference), `L${level}`).toEqual([]);
        await page.context().close();
      }
    });

  for (const device of [DEVICE.smallPhone, DEVICE.phone, DEVICE.wideShort])
    test(`200% text at ${device.name}: no more scroll than level 1, boxes never overlap`, async ({
      browser,
    }) => {
      test.setTimeout(90_000);
      for (const lang of ['en', 'sk'] as const) {
        const reference = await level1Scroll(browser, device, lang, true);
        const { page } = await lessonPage(browser, device);
        await start(page, lang, 5);
        await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
        await settle(page);
        expect(problems(await measure(page), reference, { bigText: true }), lang).toEqual([]);
        await page.context().close();
      }
    });

  test('review I2: at 200% text a deep overlap with the position line is still reported', async ({
    browser,
  }) => {
    const device = DEVICE.smallPhone;
    const reference = await level1Scroll(browser, device, 'en', true);
    const { page } = await lessonPage(browser, device);
    await start(page, 'en', 5);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await settle(page);
    const big = { bigText: true };
    expect(problems(await measure(page), reference, big), 'clean before').toEqual([]);
    await page.addStyleTag({
      content: '.exercise-position { position: relative; top: 40px !important; }',
    });
    await settle(page);
    expect(problems(await measure(page), reference, big).join(' | ')).toMatch(
      /overlaps .*position/,
    );
    await page.context().close();
  });

  // Negative controls: each layout check above fails on an injected defect (CSS with !important).
  test('the layout checks catch an overlap, extra scroll, small buttons and a wrapped name', async ({
    browser,
  }) => {
    const device = DEVICE.smallPhone;
    const reference = await level1Scroll(browser, device, 'en');
    const cases: [string, string, RegExp][] = [
      ['.names-picture { top: 150px !important; }', 'overlap', /overlaps .*picture/],
      ['.names-practice form { padding-bottom: 160px !important; }', 'scroll', /page scroll/],
      [
        '.name-options { width: 100px !important; min-width: 0 !important; }',
        'small buttons',
        /button \d+ px/,
      ],
      ['.name-options .word-option { font-size: 40px !important; }', 'wrap', /a name wraps/],
    ];
    for (const [css, what, expected] of cases) {
      const { page } = await lessonPage(browser, device);
      await start(page, 'en', 5);
      await settle(page);
      expect(problems(await measure(page), reference), `clean before ${what}`).toEqual([]);
      await page.addStyleTag({ content: css });
      await settle(page);
      expect(problems(await measure(page), reference).join(' | '), what).toMatch(expected);
      await page.context().close();
    }
  });

  test('review I5: the picture check catches a picture smaller than the level 1 bear (390x844)', async ({
    browser,
  }) => {
    const { scroll, bear } = await level1(browser, DEVICE.phone, 'en');
    const { page } = await lessonPage(browser, DEVICE.phone);
    await start(page, 'en', 5);
    await settle(page);
    expect(problems(await measure(page), scroll, { bear }), 'clean before').toEqual([]);
    await page.addStyleTag({ content: '.names-picture { width: 100px !important; }' });
    await settle(page);
    expect(problems(await measure(page), scroll, { bear }).join(' | ')).toMatch(
      /picture \d+ px < level 1 bear/,
    );
    await page.context().close();
  });
});

test.describe('code review fixes', () => {
  test('review M1: after Next a picture still loading never shows the previous Pokémon', async ({
    browser,
  }) => {
    const { page } = await lessonPage(browser, DEVICE.phone);
    // A slow connection: every Pokémon picture file arrives 3 s late.
    const art = new RegExp(`/assets/(${POKEMON_PICTURES.join('|')})-[^/]*\\.(webp|png|svg)$`);
    await page.route(art, async (route) => {
      await new Promise((done) => setTimeout(done, 3000));
      await route.continue();
    });
    await start(page, 'en', 4);
    const image = page.locator('.names-picture img');
    await expect
      .poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), {
        timeout: 10_000,
      })
      .toBe(true);
    const first = (await target(page))!;
    const before = await page.locator('.names-picture').screenshot();
    await page.locator(`.word-option[data-name="${first}"]`).click();
    await page.locator('.answer-button').click();
    await page.locator('.answer-button').click(); // Next name
    await expect(page.locator('.names-picture')).not.toHaveAttribute('data-picture', first);
    // What the picture paints right after Next (within the 3 s delay): never the old file.
    const after = await page.locator('.names-picture').screenshot();
    expect(after.equals(before), 'the picture right after Next looks like question 1').toBe(false);
    for (let i = 0; i < 5; i++) {
      const painted = await image.evaluate((el: HTMLImageElement) => el.currentSrc);
      expect(painted, `sample ${i}`).not.toMatch(new RegExp(`/${first}-`));
      await page.waitForTimeout(200);
    }
    await page.context().close();
  });

  test('review M3: on a short landscape phone the picture does not shrink for overflow the name column causes', async ({
    browser,
  }) => {
    const { page } = await lessonPage(browser, DEVICE.smallPhoneLandscape);
    await start(page, 'en', 5);
    await settle(page);
    expect((await measure(page)).picture).toBeGreaterThanOrEqual(120);
    // The name column, not the picture, now makes the page scroll; the page is scrolled down.
    await page.addStyleTag({ content: '.name-options { min-height: 130vh !important; }' });
    await settle(page);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => window.dispatchEvent(new Event('resize')));
      await settle(page);
    }
    expect((await measure(page)).picture).toBeGreaterThanOrEqual(120);
    await page.context().close();
  });
});
