import { existsSync, readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  familyOf,
  GROUP_CHARACTERS,
  GROUP_PICTURE,
  NAME_GROUPS,
  type NameGroup,
} from '../../src/english/nameGroups';
import { copy } from '../../src/i18n';
import { POKEMON_PICTURES, type PokemonPicture } from '../../src/logic/pexeso';
import { pokemonNames } from '../../src/i18n/logic';
import { DEVICE, type Device } from './support/devices';
import { mockApi } from './support/mockApi';

// SCRUM-399: English levels 4-5 "Pokémon names" (AC1-AC3, AC6). The real name files are played
// (review I4); a route only aborts them where a failed play is the point. SCRUM-472: a name whose
// file is not in the repo yet is answered with a word's file (the asked URL is still checked).
// The lesson is only measured, never photographed (the owner's character pictures).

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
const WORD_FILE = readFileSync('public/audio/words/apple.mp3');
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
  await page.route('**/audio/**/*.mp3', (route) => {
    if (state.fail && route.request().resourceType() === 'media') return route.abort();
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith('/audio/pokemon/') && !existsSync(`public${path}`))
      return route.fulfill({ contentType: 'audio/mpeg', body: WORD_FILE });
    return route.continue();
  });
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
   * Review I1: every name into the buttons (the longest first, then all 60 in groups), refit, and
   * which ones break onto two lines or out of their square (deterministic, like the 111-word check
   * on levels 1-2). `css` injects a defect first (negative control).
   */
  async function brokenNames(page: Page, level: 4 | 5, css?: string) {
    if (css) await page.addStyleTag({ content: css });
    const count = level === 4 ? 2 : 4;
    const groups = [
      ['Jigglypuff', 'Charmander', 'Bulbasaur', 'Dragonite'].slice(0, count),
      ['Wigglytuff', 'Nidoqueen', 'Tentacruel', 'Wobbuffet'].slice(0, count),
    ];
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
    test(`review I1: all 60 names stay on one line at ${device.name} ${device.width}x${device.height} (L4/L5, EN/SK)`, async ({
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
    // The file's image, or the numbered placeholder when the repo has no file (then nothing loads).
    const image = page.locator('.names-picture > *');
    const source = () =>
      image.evaluate((el) => (el instanceof HTMLImageElement ? el.currentSrc : ''));
    await expect
      .poll(
        () =>
          image.evaluate(
            (el) => !(el instanceof HTMLImageElement) || (el.complete && el.naturalWidth > 0),
          ),
        { timeout: 10_000 },
      )
      .toBe(true);
    const first = (await target(page))!;
    await image.evaluate((el) => el.setAttribute('data-question', '1'));
    await page.locator(`.word-option[data-name="${first}"]`).click();
    await page.locator('.answer-button').click();
    await page.locator('.answer-button').click(); // Next name
    await expect(page.locator('.names-picture')).not.toHaveAttribute('data-picture', first);
    // Question 1's element is gone (a reused image keeps painting the old file while the new one
    // loads), and within the 3 s delay the new one never points at the old file.
    await expect(page.locator('.names-picture [data-question]')).toHaveCount(0);
    for (let i = 0; i < 5; i++) {
      expect(await source(), `sample ${i}`).not.toMatch(new RegExp(`/${first}-`));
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

/** The Characters tiles of the names menu (SCRUM-472), by their whole accessible name. */
const tile = (page: Page, group: NameGroup, lang: Lang = 'en') =>
  page
    .getByRole('group', { name: copy[lang].nameGroups, exact: true })
    .getByRole('radio', { name: copy[lang].nameGroupNames[group], exact: true });
const tapTile = (page: Page, group: NameGroup) =>
  page.locator(`.name-group[data-group="${group}"]`).click();
const GROUP_KEY = 'bearmatics-names-group';
const storedGroup = (page: Page) => page.evaluate((key) => localStorage.getItem(key), GROUP_KEY);

test.describe('SCRUM-472 character groups', () => {
  for (const lang of ['en', 'sk'] as const)
    test(`three tiles, Favourites first; a choice is remembered after a reload; a broken value is Favourites (${lang})`, async ({
      browser,
    }) => {
      const { page } = await lessonPage(browser, DEVICE.phone);
      await page.goto(`/${lang}/memory/pokemon-names`);
      await expect(tile(page, 'favourites', lang)).toBeChecked();
      expect(
        await page
          .locator('.name-group-picture > *')
          .evaluateAll((els) => els.map((e) => e.getAttribute('src') ?? e.textContent)),
      ).toEqual(
        // The group's character: its file, or the placeholder with its number.
        NAME_GROUPS.map((group) => {
          const id = GROUP_PICTURE[group];
          return existsSync(`src/logic/pokemon-cards/${id}.webp`)
            ? expect.stringMatching(new RegExp(`/${id}-[^/]*\\.webp$|^data:`))
            : String(POKEMON_PICTURES.indexOf(id) + 1);
        }),
      );
      for (const group of ['jungle', 'mewtwo'] as const) {
        await tapTile(page, group);
        await expect(tile(page, group, lang)).toBeChecked();
        expect(await storedGroup(page)).toBe(`"${group}"`);
        await page.reload();
        await expect(tile(page, group, lang)).toBeChecked();
      }
      for (const broken of ['"legendary"', '{']) {
        await page.evaluate(([key, raw]) => localStorage.setItem(key, raw), [GROUP_KEY, broken]);
        await page.reload();
        await expect(tile(page, 'favourites', lang), broken).toBeChecked();
      }
      expect(await played(page), 'a tile makes no sound').toEqual([]);
      await page.context().close();
    });

  test('keyboard: Tab reaches the chosen tile after the levels, arrows choose, Tab goes on to the count', async ({
    browser,
  }) => {
    const { page } = await lessonPage(browser, DEVICE.desktop);
    await page.goto('/en/memory/pokemon-names');
    await page.getByRole('radio', { name: /^Level 1 ·/ }).focus();
    await page.keyboard.press('Tab');
    await expect(tile(page, 'favourites')).toBeFocused();
    // The focus ring is drawn on the tile.
    expect(
      await page
        .locator('.name-group[data-group="favourites"]')
        .evaluate((el) => parseFloat(getComputedStyle(el).outlineWidth)),
    ).toBeGreaterThanOrEqual(3);
    await page.keyboard.press('ArrowRight');
    await expect(tile(page, 'jungle')).toBeFocused();
    await expect(tile(page, 'jungle')).toBeChecked();
    await page.keyboard.press('ArrowRight');
    await expect(tile(page, 'mewtwo')).toBeChecked();
    expect(await storedGroup(page)).toBe('"mewtwo"');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('radio', { name: '10 exercises' })).toBeFocused();
    await page.context().close();
  });

  for (const group of ['jungle', 'mewtwo'] as const)
    test(`a 20-question lesson from ${group}: no repeats, every name of the group, no wrong name of the shown one’s family, each file asked`, async ({
      browser,
    }) => {
      test.setTimeout(120_000);
      const { page, statuses } = await lessonPage(browser, DEVICE.phone);
      await page.goto('/en/memory/pokemon-names/2');
      await tapTile(page, group);
      await page.locator('.session-options label').nth(2).click();
      await expect(page.locator('.session-options input').nth(2)).toBeChecked();
      await page.getByRole('button', { name: COPY.en.start }).click();
      const shown: string[] = [];
      for (let i = 0; i < 20; i++) {
        await expect(page.locator('.exercise-position')).toHaveText(`Name ${i + 1} of 20`);
        const id = (await target(page)) as PokemonPicture;
        const options = (await ids(page)) as PokemonPicture[];
        expect(options).toContain(id);
        expect(new Set(options).size).toBe(4);
        for (const option of options) {
          expect(GROUP_CHARACTERS[group]).toContain(option);
          if (option !== id)
            expect(familyOf(option), `${option} with ${id}`).not.toBe(familyOf(id));
        }
        shown.push(id);
        await page.locator(`.word-option[data-name="${id}"]`).click();
        await page.locator('.answer-button').click();
        await page.locator('.answer-button').click(); // Next / See how you did
      }
      await expect(page.locator('.summary')).toBeVisible();
      expect(new Set(shown).size).toBe(20);
      expect(await played(page)).toEqual(shown.map((id) => `/audio/pokemon/${id}.mp3`));
      await expectServed(statuses, [`/audio/pokemon/${shown[0]}.mp3`]);
      // Play again: the same group.
      await page.waitForTimeout(700);
      await page.getByRole('button', { name: 'Play again' }).click();
      await expect(page.locator('.exercise-position')).toHaveText('Name 1 of 20');
      expect(GROUP_CHARACTERS[group]).toContain(await target(page));
      await page.context().close();
    });
});

// Code review M1: the way out of a lesson shows the names menu under the finger. The second tap
// goes exactly to the Jungle tile (not to the old button's place, so a moved layout cannot hide
// the defect): the rest of a double click after ~80 ms, or a fresh tap after ~250 ms.
test.describe('SCRUM-472 code review M1: a double tap out of a lesson keeps the group', () => {
  for (const exit of ['summary', 'leave question'] as const)
    for (const [second, ms, detail] of [
      ['a double click', 80, 2],
      ['a fresh tap', 250, 1],
    ] as const)
      test(`${exit}, second tap as ${second} after ${ms} ms (360x640)`, async ({ browser }) => {
        const { page } = await lessonPage(browser, DEVICE.phone360);
        await page.addInitScript(() => {
          const w = window as unknown as { taps: { at: number; detail: number; on: string }[] };
          w.taps = [];
          // The presses (their click has the same `detail`); a label's own click on its radio is none.
          document.addEventListener(
            'mousedown',
            (event) => {
              const el = event.target as Element;
              const on = el.closest<HTMLElement>('.name-group')?.dataset.group;
              w.taps.push({
                at: performance.now(),
                detail: event.detail,
                on: on ?? el.closest('button')?.className ?? '',
              });
            },
            true,
          );
        });
        await page.goto('/en/memory/pokemon-names');
        await settle(page);
        const jungle = (await page.locator('.name-group[data-group="jungle"]').boundingBox())!;
        await tapTile(page, 'mewtwo');
        await page.locator('.session-options label').first().click();
        await expect(page.locator('.session-options input').first()).toBeChecked();
        await page.getByRole('button', { name: COPY.en.start }).click();
        for (let i = 0; i < (exit === 'summary' ? 5 : 1); i++) {
          await expect(page.locator('.exercise-position')).toHaveText(`Name ${i + 1} of 5`);
          await page.locator(`.word-option[data-name="${await target(page)}"]`).click();
          if (exit !== 'summary') break;
          await page.locator('.answer-button').click();
          await page.locator('.answer-button').click(); // Next / See how you did
        }
        if (exit === 'leave question')
          await page.locator('.app-bar').getByRole('button', { name: 'Choose level' }).click();
        const out = page.locator(
          exit === 'summary' ? '.summary button.secondary' : '.leave-dialog button.secondary',
        );
        await page.waitForTimeout(700);
        const from = (await out.boundingBox())!;
        await page.mouse.click(from.x + from.width / 2, from.y + from.height / 2);
        await page.waitForTimeout(ms);
        await page.mouse.move(jungle.x + jungle.width / 2, jungle.y + jungle.height / 2);
        await page.mouse.down({ clickCount: detail });
        await page.mouse.up({ clickCount: detail });
        // Both taps landed where they should, inside the settle time.
        const [first, repeat] = await page.evaluate(() =>
          (window as unknown as { taps: { at: number; detail: number; on: string }[] }).taps.slice(
            -2,
          ),
        );
        expect(first).toMatchObject({ detail: 1, on: 'secondary' });
        expect(repeat).toMatchObject({ detail, on: 'jungle' });
        expect(repeat.at - first.at).toBeLessThan(600);
        await expect(tile(page, 'mewtwo')).toBeChecked();
        expect(await storedGroup(page)).toBe('"mewtwo"');
        // A deliberate tap after the settle time chooses.
        await page.waitForTimeout(700);
        await expect(tile(page, 'mewtwo')).toBeChecked();
        await tapTile(page, 'jungle');
        await expect(tile(page, 'jungle')).toBeChecked();
        expect(await storedGroup(page)).toBe('"jungle"');
        await page.context().close();
      });
});

/** Layout numbers of the names menu (SCRUM-472). */
function measureMenu(page: Page) {
  return page.evaluate(() => {
    const de = document.documentElement;
    const rows = (range: Range) =>
      new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    const box = (el: Element) => el.getBoundingClientRect();
    const tiles = [...document.querySelectorAll('.name-group')].map((el) => {
      const name = el.querySelector('.name-group-name')!;
      const text = name.firstChild as Text;
      const range = document.createRange();
      range.selectNodeContents(name);
      const t = box(el);
      const n = range.getBoundingClientRect();
      const p = box(el.querySelector('.name-group-picture')!);
      const words = [...text.data.matchAll(/\S+/g)].map((m) => {
        const word = document.createRange();
        word.setStart(text, m.index);
        word.setEnd(text, m.index + m[0].length);
        return rows(word);
      });
      const inside = (r: DOMRect) =>
        r.left >= t.left - 0.5 &&
        r.right <= t.right + 0.5 &&
        r.top >= t.top - 0.5 &&
        r.bottom <= t.bottom + 0.5;
      return {
        height: t.height,
        picture: Math.min(p.width, p.height),
        lines: rows(range),
        brokenWord: words.some((n) => n > 1),
        inside: inside(n) && inside(p),
        apart: n.top >= p.bottom - 3 || n.left >= p.right - 0.5, // name under or beside the picture
      };
    });
    // The menu's parts, top to bottom: none may cover the next one.
    const parts = [
      '.menu-heading',
      '.level-options',
      '.name-groups',
      '.session-options',
      '.start-button',
    ];
    const boxes = parts.map((selector) => box(document.querySelector(selector)!));
    const covered: string[] = [];
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        if (
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
        )
          covered.push(`${parts[i]} ${parts[j]}`);
      }
    const card = box(document.querySelector('.level-option:has(input:checked)')!);
    const list = box(document.querySelector('.level-options')!);
    return {
      mode: document.querySelector<HTMLElement>('.workspace')!.dataset.menuMode,
      scroll: de.scrollHeight - de.clientHeight,
      sideScroll: de.scrollWidth - de.clientWidth,
      startInView: box(document.querySelector('.start-button')!).bottom <= de.clientHeight + 0.5,
      /** Landscape phones: both levels whole in the list (side by side). */
      levelsInView: [...document.querySelectorAll('.level-option')].every(
        (el) => box(el).top >= list.top - 1 && box(el).bottom <= list.bottom + 1,
      ),
      levelInView: card.top >= list.top - 1 && card.bottom <= list.bottom + 1,
      tiles,
      covered,
    };
  });
}

/** What is wrong with the names menu; `flow`: page scroll is accepted (enlarged text only). */
function menuProblems(m: Awaited<ReturnType<typeof measureMenu>>, flow = false) {
  const out: string[] = [];
  if (m.tiles.length !== 3) out.push(`${m.tiles.length} tiles`);
  for (const [i, tile] of m.tiles.entries()) {
    if (tile.height < 48) out.push(`tile ${i} ${tile.height} px high`);
    if (tile.picture < 40) out.push(`picture ${i} ${tile.picture} px`);
    if (tile.lines > 2) out.push(`name ${i} on ${tile.lines} lines`);
    if (tile.brokenWord) out.push(`name ${i} broken inside a word`);
    if (!tile.inside) out.push(`tile ${i} cut`);
    if (!tile.apart) out.push(`name ${i} over its picture`);
  }
  if (m.covered.length) out.push(`covered: ${m.covered.join(', ')}`);
  if (m.sideScroll > 0) out.push(`side scroll ${m.sideScroll}`);
  if (!m.levelInView) out.push('chosen level not whole');
  if (m.mode !== 'contained' && !flow) out.push(`mode ${m.mode}`);
  if (m.mode === 'contained') {
    if (m.scroll > 0) out.push(`page scroll ${m.scroll}`);
    if (!m.startInView) out.push('Start below the fold');
  }
  return out;
}

test.describe('SCRUM-472 names menu fit', () => {
  for (const device of DEVICES)
    test(`the Characters tiles and Start fit ${device.name} ${device.width}x${device.height} (EN/SK, signed out/in)`, async ({
      browser,
    }) => {
      test.setTimeout(60_000);
      for (const signedIn of [false, true]) {
        const { page } = await lessonPage(browser, device, signedIn);
        for (const lang of ['en', 'sk'] as const) {
          await page.goto(`/${lang}/memory/pokemon-names`);
          if (signedIn) await expect(page.locator('.app-bar')).toContainText('Abcdefghijkl');
          await settle(page);
          const menu = await measureMenu(page);
          expect(menuProblems(menu), `${lang} ${signedIn}`).toEqual([]);
          expect(menu.levelsInView, `both levels in view ${lang} ${signedIn}`).toBe(true);
        }
        await page.context().close();
      }
    });

  for (const device of [DEVICE.smallPhone, DEVICE.phone, DEVICE.wideShort])
    test(`200% text at ${device.name}: whole tiles, nothing covered or cut (EN/SK)`, async ({
      browser,
    }) => {
      const { page } = await lessonPage(browser, device);
      for (const lang of ['en', 'sk'] as const) {
        await page.goto(`/${lang}/memory/pokemon-names`);
        await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
        await settle(page);
        // The upright phone still shows everything without page scroll, as before the tiles.
        expect(menuProblems(await measureMenu(page), device !== DEVICE.phone), lang).toEqual([]);
      }
      await page.context().close();
    });

  test('the check for both levels catches levels under each other on a landscape phone', async ({
    browser,
  }) => {
    const { page } = await lessonPage(browser, DEVICE.phoneLandscape);
    await page.goto('/en/memory/pokemon-names');
    await settle(page);
    expect((await measureMenu(page)).levelsInView).toBe(true);
    await page.addStyleTag({
      content: '.level-options { grid-template-columns: minmax(0, 1fr) !important; }',
    });
    await settle(page);
    expect((await measureMenu(page)).levelsInView).toBe(false);
    await page.context().close();
  });

  // Negative controls: each check above fails on an injected defect (CSS with !important).
  test('the menu checks catch low tiles, small pictures, long or cut names, a covered count and page scroll', async ({
    browser,
  }) => {
    const { page } = await lessonPage(browser, DEVICE.smallPhone);
    const cases: [string, RegExp][] = [
      [
        '.name-group { min-height: 0 !important; height: 40px !important; overflow: hidden !important; }',
        /tile 0 40 px high.*tile 1 cut/,
      ],
      [
        '.name-group-picture { width: 30px !important; height: 30px !important; }',
        /picture 0 30 px/,
      ],
      ['.name-group-name { font-size: 18px !important; }', /name \d on 3 lines|tile \d cut/],
      [
        '.name-group-name { font-size: 20px !important; overflow-wrap: anywhere !important; min-width: 0 !important; width: 60px !important; }',
        /broken inside a word/,
      ],
      ['.name-group-name { margin-top: -20px !important; }', /name 0 over its picture/],
      [
        '.name-groups { margin-bottom: -30px !important; }',
        /covered: \.name-groups \.session-options/,
      ],
      ['.name-groups { margin-top: 420px !important; }', /mode flow/],
      ['.workspace { margin-bottom: 40px !important; }', /page scroll/],
      ['.name-groups { width: 400px !important; }', /side scroll|tile \d cut/],
    ];
    for (const [css, expected] of cases) {
      await page.goto('/en/memory/pokemon-names');
      await settle(page);
      expect(menuProblems(await measureMenu(page)), `clean before ${css}`).toEqual([]);
      await page.addStyleTag({ content: css });
      await settle(page);
      expect(menuProblems(await measureMenu(page)).join(' | '), css).toMatch(expected);
    }
    await page.context().close();
  });
});
