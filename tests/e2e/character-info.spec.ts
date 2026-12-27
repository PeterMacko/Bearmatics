import { expect, test, type Browser, type Page } from '@playwright/test';
import { CHARACTER_INFO, CHARACTER_TYPES } from '../../src/english/characterInfo';
import type { NameGroup } from '../../src/english/nameGroups';
import { generateNameSession, pokemonName } from '../../src/english/pokemonNames';
import { copy } from '../../src/i18n';
import { POKEMON_PICTURES, type PokemonPicture } from '../../src/logic/pexeso';
import { DEVICE, type Device } from './support/devices';
import { bigText } from './support/layout';
import { mockApi } from './support/mockApi';

// SCRUM-481: the i button of the names game and the character info window. Everything here is
// measured, never photographed (the owner's character pictures).

type Lang = 'en' | 'sk';
const START = { en: 'Let’s listen', sk: 'Poďme počúvať' } as const;

/** Every defined device (Peter's test scope). */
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

/** A constant Math.random that makes `character` the first question of its group's lesson. */
function randomFor(character: PokemonPicture, group: NameGroup): number {
  for (let i = 0; i < 1000; i++) {
    const c = i / 1000;
    if (generateNameSession(5, 5, group, () => c)[0].target === character) return c;
  }
  throw new Error(`no constant for ${character}`);
}

/** A level 2 lesson of 5 names whose first character is `character`. */
async function lesson(
  browser: Browser,
  device: Device,
  {
    lang = 'en',
    character = 'pikachu',
    group = 'favourites',
    signedIn = false,
    big = false,
  }: {
    lang?: Lang;
    character?: PokemonPicture;
    group?: NameGroup;
    signedIn?: boolean;
    big?: boolean;
  } = {},
) {
  const context = await browser.newContext({
    viewport: { width: device.width, height: device.height },
    hasTouch: device.touch,
  });
  await context.addInitScript(
    ([random, chosen]) => {
      Math.random = () => random as number;
      localStorage.setItem('bearmatics-names-group', JSON.stringify(chosen));
    },
    [randomFor(character, group), group],
  );
  const page = await context.newPage();
  if (signedIn)
    await mockApi(page, {
      nickname: 'Abcdefghijkl',
      points: 1234,
      streak: 5,
      frozen: false,
      today: true,
    });
  await page.goto(`/${lang}/memory/pokemon-names/2`);
  if (signedIn) await expect(page.locator('.app-bar')).toContainText('Abcdefghijkl');
  await page.locator('.session-options label').first().click();
  await expect(page.locator('.session-options input').first()).toBeChecked();
  await page.getByRole('button', { name: START[lang] }).click();
  await expect(page.locator('.names-picture')).toHaveAttribute('data-picture', character);
  if (big) await bigText(page);
  await settle(page);
  return page;
}

const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 200))),
      ),
  );
const shown = async (page: Page) =>
  (await page.locator('.names-picture').getAttribute('data-picture')) as PokemonPicture;
const info = (page: Page) => page.locator('.names-info');
const dialog = (page: Page) => page.getByRole('dialog');

async function choose(page: Page, id: string) {
  await page.locator(`.word-option[data-name="${id}"]`).click();
  await page.locator('.answer-button').click();
}
async function solve(page: Page) {
  await choose(page, await shown(page));
  await expect(info(page)).toBeVisible();
}
/** Opens the window with a deliberate tap (after the 600 ms guard of the button). */
async function openInfo(page: Page) {
  await page.waitForTimeout(650);
  await info(page).click();
  await expect(dialog(page)).toBeVisible();
  await settle(page);
}
async function wrongName(page: Page) {
  const target = await shown(page);
  const ids = await page
    .locator('.word-option')
    .evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.name!));
  return ids.find((id) => id !== target)!;
}

test.describe('the i button', () => {
  test('only after the right answer, first pass and review; Enter still means Next', async ({
    browser,
  }) => {
    const page = await lesson(browser, DEVICE.desktop);
    const missed = await shown(page);
    await expect(info(page)).toHaveCount(0);
    await choose(page, await wrongName(page));
    await expect(page.locator('.word-option[data-state="incorrect"]')).toBeVisible();
    await expect(info(page)).toHaveCount(0);
    for (let i = 1; i <= 5; i++) {
      await expect(page.locator('.exercise-position')).toHaveText(`Name ${i} of 5`);
      const id = await shown(page);
      await choose(page, id);
      await expect(info(page)).toHaveAccessibleName(`About ${pokemonName(id)}`);
      await expect(page.locator('.answer-button')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(info(page)).toHaveCount(0);
      await expect(dialog(page)).toHaveCount(0);
    }
    // The review shows the missed one again.
    await expect(page.locator('.names-picture')).toHaveAttribute('data-picture', missed);
    await choose(page, await wrongName(page));
    await expect(info(page)).toHaveCount(0);
    await choose(page, missed);
    await expect(info(page)).toHaveAccessibleName(`About ${pokemonName(missed)}`);
    await page.context().close();
  });

  test('keyboard: Shift+Tab from Next reaches it, Enter opens, Tab stays inside, Esc returns to it', async ({
    browser,
  }) => {
    const page = await lesson(browser, DEVICE.desktop);
    await solve(page);
    await page.keyboard.press('Shift+Tab');
    await expect(info(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toHaveAccessibleName('Pikachu');
    await expect(page.getByRole('button', { name: 'Close' })).toBeFocused();
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab');
      expect(await dialog(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(info(page)).toBeFocused();
    await expect(page.locator('.exercise-position')).toHaveText('Name 1 of 5');
    await page.context().close();
  });

  test('× and a tap outside close it and return focus; browser Back closes only the window', async ({
    browser,
  }) => {
    const page = await lesson(browser, DEVICE.phone);
    await solve(page);
    for (const close of ['x', 'shade', 'back'] as const) {
      await openInfo(page);
      await page.waitForTimeout(650);
      if (close === 'x') await page.getByRole('button', { name: 'Close' }).click();
      if (close === 'shade') await page.mouse.click(5, 838);
      if (close === 'back') await page.evaluate(() => history.back());
      await expect(dialog(page), close).toHaveCount(0);
      await expect(info(page), close).toBeFocused();
      await expect(page.locator('.exercise-position')).toHaveText('Name 1 of 5');
    }
    await page.context().close();
  });

  test('opening the window asks nothing of another site and loads nothing new', async ({
    browser,
  }) => {
    const page = await lesson(browser, DEVICE.phone, { character: 'gyarados', group: 'mewtwo' });
    await solve(page);
    await settle(page);
    const asked: string[] = [];
    page.on('request', (request) => {
      if (!request.url().startsWith('data:')) asked.push(request.url());
    });
    await openInfo(page);
    await page.waitForTimeout(500);
    const own = new URL(page.url()).origin;
    expect(asked.filter((url) => new URL(url).origin !== own)).toEqual([]);
    // At most the character's own picture again, from the app itself.
    for (const url of asked) expect(url).toMatch(/\/assets\/gyarados-/);
    await expect(dialog(page).locator('a')).toHaveCount(0);
    // The listener does see a foreign request.
    await page.evaluate(() => fetch('http://127.0.0.1:4242/x').catch(() => {}));
    expect(asked.some((url) => new URL(url).origin !== own)).toBe(true);
    await page.context().close();
  });
});

/** The lesson page with the i button: its box, what it covers, page scroll and every other box. */
function measureLesson(page: Page) {
  return page.evaluate(() => {
    const de = document.documentElement;
    const boxOf = (el: Element) => {
      const r = el.getBoundingClientRect();
      return [r.left, r.top + scrollY, r.width, r.height].map((n) => Math.round(n * 2) / 2);
    };
    const parts = [
      ...document.querySelectorAll(
        '.names-picture, .companion .bear, .exercise-position, .practice h2, .word-options, .word-option, .feedback, .answer-button, .app-bar > :not(.app-bar-end), .app-bar-end > *',
      ),
    ];
    const el = document.querySelector<HTMLElement>('.names-info');
    const box = el?.getBoundingClientRect();
    const picture = document.querySelector('.names-picture')!.getBoundingClientRect();
    const covers = box
      ? parts
          .filter((p) => !p.matches('.names-picture'))
          .filter((p) => {
            const r = p.getBoundingClientRect();
            return (
              r.width > 1 &&
              Math.min(box.right, r.right) - Math.max(box.left, r.left) > 0.5 &&
              Math.min(box.bottom, r.bottom) - Math.max(box.top, r.top) > 0.5
            );
          })
          .map((p) => p.getAttribute('class') ?? p.tagName)
      : [];
    // How near the button comes to the picture's middle: 0 = on it, 1 = at the picture's edge.
    const [cx, cy] = [picture.left + picture.width / 2, picture.top + picture.height / 2];
    const middle = box
      ? Math.hypot(
          Math.max(box.left - cx, 0, cx - box.right),
          Math.max(box.top - cy, 0, cy - box.bottom),
        ) /
        (picture.width / 2)
      : 1;
    return {
      scroll: de.scrollHeight - de.clientHeight,
      side: de.scrollWidth - de.clientWidth,
      boxes: parts.map(boxOf),
      button: box && {
        width: box.width,
        height: box.height,
        inside: box.left >= 0 && box.right <= de.clientWidth && box.top + scrollY >= 0,
      },
      covers,
      middle,
    };
  });
}

/** What is wrong with the i button: compared with the same screen without it. */
async function buttonProblems(page: Page) {
  const withIt = await measureLesson(page);
  await info(page).evaluate((el) => ((el as HTMLElement).style.display = 'none'));
  await settle(page);
  const without = await measureLesson(page);
  await info(page).evaluate((el) => ((el as HTMLElement).style.display = ''));
  const out: string[] = [];
  const { button, covers, middle } = withIt;
  if (button?.width !== 48 || button.height !== 48)
    out.push(`button ${button?.width} x ${button?.height}`);
  if (!button?.inside) out.push('button outside the page');
  if (covers.length) out.push(`covers ${covers.join(', ')}`);
  if (middle < 0.6) out.push(`on the picture's middle (${middle.toFixed(2)})`);
  if (withIt.scroll > without.scroll) out.push(`scroll ${withIt.scroll} > ${without.scroll}`);
  if (withIt.side > 0) out.push(`side scroll ${withIt.side}`);
  if (JSON.stringify(withIt.boxes) !== JSON.stringify(without.boxes)) out.push('something moved');
  return out;
}

/** What is wrong with the open window: size, scroll, ×, and the "How big?" drawing. */
function windowProblems(page: Page) {
  return page.evaluate(async () => {
    const out: string[] = [];
    const de = document.documentElement;
    const el = document.querySelector<HTMLElement>('.hint-dialog')!;
    const content = el.querySelector<HTMLElement>('.hint-dialog-content')!;
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.left < 0 || r.right > de.clientWidth || r.bottom > de.clientHeight + 0.5)
      out.push('window outside the screen');
    if (de.scrollWidth > de.clientWidth) out.push('page scrolls sideways');
    if (el.scrollWidth > el.clientWidth || content.scrollWidth > content.clientWidth)
      out.push('window scrolls sideways');
    const closeReached = () => {
      const x = el.querySelector('.dialog-close')!;
      const b = x.getBoundingClientRect();
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return b.width >= 48 && b.height >= 48 && x.contains(hit);
    };
    if (!closeReached()) out.push('× not reachable');
    content.scrollTop = content.scrollHeight;
    if (!closeReached()) out.push('× not reachable at the end');
    const last = content.lastElementChild!.getBoundingClientRect();
    if (last.bottom > content.getBoundingClientRect().bottom + 1) out.push('end not reachable');
    content.scrollTop = 0;
    // Texts for screen readers lie in the scrolled content too: where a reader goes, it scrolls,
    // and nothing around it can (review L4).
    for (const node of el.querySelectorAll('.sr-only')) {
      const part = node.closest('section, li')!.getBoundingClientRect();
      const own = node.getBoundingClientRect();
      if (
        own.top < part.top - 2 ||
        own.bottom > part.bottom + 2 ||
        !content.contains((node as HTMLElement).offsetParent)
      )
        out.push(`hidden text outside the content: ${node.textContent}`);
    }
    for (const box of [el, el.parentElement!])
      if (box.scrollHeight > box.clientHeight)
        out.push(`${box.classList[0]} ${box.scrollHeight} > ${box.clientHeight}`);

    const text = (node: Element) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };
    const drawing = el.querySelector('.size-drawing')!;
    const floor = drawing.getBoundingClientRect();
    const items = [
      ...[...drawing.querySelectorAll('.size-label')].map((e, i) => [`label ${i}`, text(e)]),
      ...[...drawing.querySelectorAll('.size-measure svg')].map((e, i) => [
        `line ${i}`,
        e.getBoundingClientRect(),
      ]),
      ...[...drawing.querySelectorAll<HTMLElement>('[data-figure]')].map((e) => [
        e.dataset.figure,
        e.getBoundingClientRect(),
      ]),
    ] as [string, DOMRect][];
    if (items.length !== 6) out.push(`${items.length} parts in the drawing`);
    items.forEach(([name, a], i) => {
      if (a.left < floor.left - 0.5 || a.right > floor.right + 0.5) out.push(`${name} cut`);
      for (const [other, b] of items.slice(i + 1))
        if (
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5
        )
          out.push(`${name} over ${other}`);
      if (/character|child/.test(name)) {
        if (a.height < 23.5) out.push(`${name} ${a.height} px`);
        // Both stand on the floor line (3 px thick).
        if (Math.abs(a.bottom - (floor.bottom - 3)) > 1) out.push(`${name} not on the floor`);
      }
      if (name.startsWith('label') && a.height < 13) out.push(`${name} too small`);
    });
    return out;
  });
}

/** Every name, type word and strength name in the open window that breaks or is cut. */
const brokenTexts = (page: Page, names: string[], types: string[]) =>
  page.evaluate(
    ([allNames, allTypes]) => {
      const out: string[] = [];
      const lines = (el: Element) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.bottom / 4))).size;
      };
      const title = document.querySelector('.hint-dialog h2')!;
      for (const name of allNames) {
        title.textContent = name;
        if (title.getClientRects()[0].height > parseFloat(getComputedStyle(title).fontSize) * 1.8)
          out.push(name);
      }
      const chip = document.querySelector('.character-types li')!;
      for (const type of allTypes) {
        chip.lastChild!.textContent = type;
        if (chip.scrollWidth > chip.clientWidth) out.push(type);
      }
      for (const row of document.querySelectorAll('.character-stat')) {
        const top = (s: string) => row.querySelector(s)!.getBoundingClientRect();
        const [name, paws] = [top('.character-stat-name'), top('.character-paws')];
        if (paws.top >= name.bottom) out.push(`${row.textContent} on two lines`);
        if (lines(row.querySelector('.character-stat-name')!) > 1) out.push('strength wraps');
      }
      return out;
    },
    [names, types],
  );
const NAMES = POKEMON_PICTURES.map(pokemonName);
const typeWords = (lang: Lang) => CHARACTER_TYPES.map((type) => copy[lang].character.types[type]);

test.describe('fit', () => {
  for (const device of DEVICES)
    test(`${device.name} ${device.width}x${device.height}: nothing moves for the i button, the window fits (EN/SK, signed out/in)`, async ({
      browser,
    }) => {
      test.setTimeout(90_000);
      for (const lang of ['en', 'sk'] as const)
        for (const signedIn of [false, true]) {
          const page = await lesson(browser, device, { lang, signedIn });
          await solve(page);
          await settle(page);
          expect(await buttonProblems(page), `button ${lang} ${signedIn}`).toEqual([]);
          await openInfo(page);
          expect(await windowProblems(page), `window ${lang} ${signedIn}`).toEqual([]);
          await page.context().close();
        }
    });

  // Small landscape windows that no media query for the button covers (review L3): its default
  // place must take no room either.
  for (const [width, height] of [
    [600, 550],
    [470, 400],
  ])
    test(`small window ${width}x${height}: nothing moves for the i button, the window fits (EN/SK)`, async ({
      browser,
    }) => {
      const device = { name: 'small window', width, height, touch: false };
      for (const lang of ['en', 'sk'] as const) {
        const page = await lesson(browser, device, { lang });
        await solve(page);
        await settle(page);
        expect(await buttonProblems(page), `button ${lang}`).toEqual([]);
        await openInfo(page);
        expect(await windowProblems(page), `window ${lang}`).toEqual([]);
        await page.context().close();
      }
    });

  for (const device of [DEVICE.smallPhone, DEVICE.phone, DEVICE.wideShort])
    test(`200% text at ${device.name}: the window scrolls inside itself, × stays (EN/SK, signed out/in)`, async ({
      browser,
    }) => {
      test.setTimeout(90_000);
      for (const lang of ['en', 'sk'] as const)
        for (const signedIn of [false, true]) {
          const page = await lesson(browser, device, { lang, signedIn, big: true });
          await solve(page);
          await settle(page);
          expect(await buttonProblems(page), `button ${lang} ${signedIn}`).toEqual([]);
          await openInfo(page);
          expect(await windowProblems(page), `window ${lang} ${signedIn}`).toEqual([]);
          await page.context().close();
        }
    });

  for (const [character, group] of [
    ['diglett', 'favourites'],
    ['pikachu', 'favourites'],
    ['snorlax', 'favourites'],
    ['gyarados', 'mewtwo'],
    ['falinks', 'jungle'],
    ['dedenne', 'jungle'],
    // As tall as the child: the widest drawing.
    ['seadra', 'mewtwo'],
  ] as const)
    test(`How big? at 320x568: ${character} and the child, both labels apart (EN/SK, 100% and 200%)`, async ({
      browser,
    }) => {
      test.setTimeout(60_000);
      for (const lang of ['en', 'sk'] as const)
        for (const big of [false, true]) {
          const page = await lesson(browser, DEVICE.smallPhone, { lang, character, group, big });
          await solve(page);
          await openInfo(page);
          await expect(dialog(page).locator('.size-label')).toHaveText([
            `${CHARACTER_INFO[character].heightCm} cm`,
            '120 cm',
          ]);
          expect(await windowProblems(page), `${lang} ${big}`).toEqual([]);
          await page.context().close();
        }
    });

  for (const device of [DEVICE.smallPhone, DEVICE.smallPhoneLandscape])
    test(`${device.width}x${device.height}: a screen reader that goes to the hidden heights text scrolls only the content (100% and 200%)`, async ({
      browser,
    }) => {
      for (const big of [false, true]) {
        const page = await lesson(browser, device, { big });
        await solve(page);
        await openInfo(page);
        expect(await windowProblems(page), `${big}`).toEqual([]);
        const found = await page.evaluate(() => {
          const el = document.querySelector<HTMLElement>('.hint-dialog')!;
          const content = el.querySelector<HTMLElement>('.hint-dialog-content')!;
          const heights = content.querySelector<HTMLElement>('p.sr-only')!;
          const x = () => el.querySelector('.dialog-close')!.getBoundingClientRect().top;
          const before = x();
          heights.scrollIntoView({ block: 'start' });
          const [view, own] = [content.getBoundingClientRect(), heights.getBoundingClientRect()];
          return {
            contentScrolled: content.scrollTop > 0,
            textInView: own.top >= view.top - 2 && own.bottom <= view.bottom + 2,
            xMoved: x() - before,
            aroundScrolled: el.scrollTop + el.parentElement!.scrollTop,
          };
        });
        expect(found, `${big}`).toEqual({
          contentScrolled: true,
          textInView: true,
          xMoved: 0,
          aroundScrolled: 0,
        });
        await page.context().close();
      }
    });

  test('320x568: every name on one line, every type word whole, each strength on one line (EN/SK)', async ({
    browser,
  }) => {
    for (const lang of ['en', 'sk'] as const) {
      const page = await lesson(browser, DEVICE.smallPhone, { lang });
      await solve(page);
      await openInfo(page);
      expect(await brokenTexts(page, NAMES, typeWords(lang)), lang).toEqual([]);
      await page.context().close();
    }
  });

  test('320x568 at 200% text: every name on one line and every type word whole (EN/SK)', async ({
    browser,
  }) => {
    for (const lang of ['en', 'sk'] as const) {
      const page = await lesson(browser, DEVICE.smallPhone, { lang, big: true });
      await solve(page);
      await openInfo(page);
      // The paws may go under the strength's name here.
      const broken = await brokenTexts(page, NAMES, typeWords(lang));
      expect(
        broken.filter((text) => !text.endsWith('on two lines')),
        lang,
      ).toEqual([]);
      await page.context().close();
    }
  });
});

// Negative controls: each check above fails on an injected defect (CSS with !important).
test.describe('the checks catch defects', () => {
  test('i button: moved lesson, page scroll, on the bear, on the picture, small', async ({
    browser,
  }) => {
    const page = await lesson(browser, DEVICE.smallPhone);
    await solve(page);
    await settle(page);
    for (const [css, expected] of [
      ['.names-info { position: static !important; }', /something moved/],
      ['.names-info { top: 700px !important; }', /scroll \d+ > /],
      ['.names-info { right: 40px !important; }', /covers .*bear/],
      ['.names-info { right: 45% !important; top: 50px !important; }', /picture's middle/],
      ['.names-info { width: 40px !important; }', /button 40 x 48/],
      ['.names-info { right: 300px !important; }', /outside the page/],
    ] as const) {
      expect(await buttonProblems(page), `clean before ${css}`).toEqual([]);
      const style = await page.addStyleTag({ content: css });
      await settle(page);
      expect((await buttonProblems(page)).join(' | '), css).toMatch(expected);
      await style.evaluate((el) => (el as Element).remove());
      await settle(page);
    }
    await page.context().close();
  });

  test('window: too tall or wide, × away, label over a figure, tiny figure, off the floor, wraps', async ({
    browser,
  }) => {
    const page = await lesson(browser, DEVICE.smallPhone, { character: 'diglett' });
    await solve(page);
    await openInfo(page);
    const both = async () => [
      ...(await windowProblems(page)),
      ...(await brokenTexts(page, ['Diglett'], ['Ground'])),
    ];
    for (const [css, expected] of [
      ['.hint-dialog { max-height: none !important; }', /window outside|× not reachable/],
      ['.hint-dialog-content { position: static !important; }', /hidden text outside/],
      ['.character-stats { width: 400px !important; }', /window scrolls sideways/],
      ['.hint-dialog-header { margin-top: -80px !important; }', /× not reachable/],
      ['.size-label { font-size: 40px !important; }', /cut|over/],
      ['.size-measure { margin-right: -30px !important; }', /over/],
      ['.size-figure { height: 12px !important; }', /character 12 px/],
      ['.size-figure { margin-bottom: 10px !important; }', /character not on the floor/],
      ['.hint-dialog h2 { font-size: 60px !important; }', /Diglett/],
      ['.character-types li { width: 60px !important; }', /Ground/],
      ['.character-stat-name { flex-basis: 100% !important; }', /on two lines/],
    ] as const) {
      expect(await both(), `clean before ${css}`).toEqual([]);
      const style = await page.addStyleTag({ content: css });
      await settle(page);
      expect((await both()).join(' | '), css).toMatch(expected);
      await style.evaluate((el) => (el as Element).remove());
      await settle(page);
    }
    await page.context().close();
  });
});
