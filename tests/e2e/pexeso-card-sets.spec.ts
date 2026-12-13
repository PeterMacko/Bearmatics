import { expect, test, type Page } from '@playwright/test';
import { backHome, openTopic } from './support/course';
import { copy } from '../../src/i18n';
import { CARD_SET_KEY } from '../../src/logic/cardSet';
import { CLASSIC_ART_MAIN } from '../../src/logic/classicArtMain.fixture';
import { PEXESO_SETS, SET_PICTURES, type PexesoSet } from '../../src/logic/pexeso';
import { expectNoImageHit, signedOut, tapCard } from './support/pexeso';
import { SETTLE_WAIT_MS } from './support/timing';

// SCRUM-390 (SCRUM-386 one player): the Cards choice in the Logic menu (levels 6-8), the
// remembered set, the board of the chosen set, blocked storage, Bear picks, keyboard and screen
// reader names, and no layout shift when a Pexeso level is chosen or left. Set-agnostic: sets,
// pictures and names come from the app's own tables, tiles are found by `data-set` and cards by
// `data-set` / `data-picture` and accessible names, so the tests pass with the second set's
// placeholders and with its image files alike.

/** The set that is not Classic (whatever it is called). */
const OTHER = PEXESO_SETS.find((s) => s !== 'classic')!;
const PAIRS = { 6: 6, 7: 10, 8: 15 } as const;
const t = (sk: boolean) => (sk ? copy.sk : copy.en);

/** SCRUM-403: Memory → Matching pairs (today's Logic 6-8 as its levels 1-3). */
// The page's language is already set; `sk` is kept for the callers.
async function openLogic(page: Page, _sk = false) {
  await openTopic(page, 'matching-pairs');
  await expect(page.locator('.logic-home .level-option').first()).toBeVisible();
}
/** Chooses a level by its row (a label), like a child's tap: today's Logic 6-8 = rows 1-3. */
async function chooseLevel(page: Page, level: number) {
  await page.locator(`.logic-home .level-${level - 5}`).click();
  await expect(page.locator(`input[name="logic-level"][value="${level}"]`)).toBeChecked();
}
/** A reload: the address keeps the Logic menu open (SCRUM-377), which reads the set anew. */
async function reload(page: Page) {
  await page.reload();
  await expect(page.locator('.logic-home .level-option').first()).toBeVisible();
}
const setRadio = (page: Page, set: PexesoSet) =>
  page.locator(`.card-sets .card-set[data-set="${set}"] input`);
/** Chooses a card set by its tile. */
async function chooseSet(page: Page, set: PexesoSet) {
  await page.locator(`.card-sets .card-set[data-set="${set}"]`).click();
  await expect(setRadio(page, set)).toBeChecked();
}
async function start(page: Page) {
  await page.locator('.start-button').click();
  await expect(page.locator('.pexeso-card').first()).toBeVisible();
  await page.waitForTimeout(SETTLE_WAIT_MS);
}
/** The markup of a set's back as its menu tile shows it (file or placeholder alike). */
const tileBack = (page: Page, set: PexesoSet) =>
  page.locator(`.card-set[data-set="${set}"] .pexeso-face`).innerHTML();
const faces = (page: Page) => page.locator('.pexeso-board .pexeso-face');

/** Turns every card once, in order; returns each card's set, picture and accessible name. */
async function revealAll(page: Page) {
  const cards = page.locator('.pexeso-card');
  const total = await cards.count();
  const seen: { set: string; picture: string; name: string }[] = [];
  for (let i = 0; i < total; i++) {
    await tapCard(page, i);
    const face = cards.nth(i).locator('.pexeso-face');
    await expect(face).toHaveAttribute('data-picture', /./);
    seen.push({
      set: (await face.getAttribute('data-set'))!,
      picture: (await face.getAttribute('data-picture'))!,
      name: (await cards.nth(i).getAttribute('aria-label'))!,
    });
  }
  return seen;
}

test.beforeEach(async ({ page }) => {
  await signedOut(page);
});

for (const level of [6, 7, 8] as const)
  test(`second set: Level ${level} deals ${PAIRS[level]} distinct pictures of the set, each twice, with the set's back`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.goto('/');
    await openLogic(page);
    await chooseLevel(page, level);
    await chooseSet(page, OTHER);
    const back = await tileBack(page, OTHER);
    await start(page);
    const pairs = PAIRS[level];
    await expect(page.locator('.pexeso-card')).toHaveCount(pairs * 2);
    // Face down: every card shows the set's back (the same markup as its menu tile).
    for (const face of await faces(page).all()) {
      await expect(face).toHaveAttribute('data-set', OTHER);
      expect(await face.innerHTML()).toBe(back);
    }
    // Nothing tells a face-down card's picture.
    await expect(page.locator('.pexeso-board [data-picture]')).toHaveCount(0);
    const seen = await revealAll(page);
    expect(new Set(seen.map((s) => s.set))).toEqual(new Set([OTHER]));
    const pictures = seen.map((s) => s.picture);
    expect(new Set(pictures).size).toBe(pairs);
    for (const picture of new Set(pictures)) {
      expect(SET_PICTURES[OTHER]).toContain(picture);
      expect(pictures.filter((p) => p === picture)).toHaveLength(2);
    }
    // Screen readers hear the set's picture names.
    seen.forEach(({ picture, name }) =>
      expect(name).toContain(copy.en.pexeso.names[picture as keyof typeof copy.en.pexeso.names]),
    );
  });

test('long press on the second set: a finger on a card, a menu tile or the help cards hits the button or label, never an image', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await openLogic(page);
  await chooseLevel(page, 6);
  for (const set of PEXESO_SETS)
    await expectNoImageHit(
      page.locator(`.card-sets .card-set[data-set="${set}"] .card-set-back`),
      '.card-set',
      `menu tile ${set}`,
    );
  await chooseSet(page, OTHER);
  await start(page);
  const card = (i: number) => page.locator('.pexeso-card').nth(i);
  for (const i of [0, 5]) await expectNoImageHit(card(i), '.pexeso-card', `face-down card ${i}`);
  await tapCard(page, 0);
  await expect(faces(page).first()).toHaveAttribute('data-picture', /./);
  await expectNoImageHit(card(0), '.pexeso-card', 'face-up card');
  // The tap still turns a card (the finger lands in the button).
  await tapCard(page, 5);
  await expect(faces(page).nth(5)).toHaveAttribute('data-picture', /./);
  await page.waitForTimeout(1700);
  await page.locator('.pexeso-help-button').click();
  const help = page.locator('.pexeso-help-card');
  await expect(help).toHaveCount(3);
  await page.waitForTimeout(SETTLE_WAIT_MS);
  for (let i = 0; i < 3; i++)
    await expectNoImageHit(help.nth(i), '.pexeso-help-card', `help card ${i}`);
  // Image files in the help cards keep their proportions (scaled to fit, as on the board).
  const fits = await help
    .locator('img')
    .evaluateAll((images) => images.map((image) => getComputedStyle(image).objectFit));
  for (const fit of fits) expect(fit).toBe('contain');
});

test('Classic board as before: a fresh device plays Classic with the paw back and Classic pictures', async ({
  page,
}) => {
  await page.goto('/');
  await openLogic(page);
  await chooseLevel(page, 6);
  await expect(setRadio(page, 'classic')).toBeChecked();
  const paw = await tileBack(page, 'classic');
  await start(page);
  await expect(page.locator('.pexeso-card')).toHaveCount(12);
  for (const face of await faces(page).all()) {
    await expect(face).toHaveAttribute('data-set', 'classic');
    expect(await face.innerHTML()).toBe(paw);
  }
  // The Classic paw back is the plain svg (not a set's own back).
  expect(paw).not.toContain('pexeso-set-back');
  // SCRUM-386 review: pinned to main 3ed28e4's markup (face down and up), ignoring only the
  // agreed data-set / data-picture of the face wrapper.
  const againstMain = (i: number, main: string) =>
    faces(page)
      .nth(i)
      .evaluate((el, main) => {
        const clone = el.cloneNode(true) as HTMLElement;
        clone.removeAttribute('data-set');
        clone.removeAttribute('data-picture');
        const template = document.createElement('template');
        template.innerHTML = `<span class="pexeso-face">${main}</span>`;
        return { head: clone.outerHTML, main: template.innerHTML };
      }, main);
  for (const i of [0, 5, 11]) {
    const { head, main } = await againstMain(i, CLASSIC_ART_MAIN.back);
    expect(head, `card ${i} face down`).toBe(main);
  }
  for (const i of [0, 1, 2]) {
    await tapCard(page, i);
    const picture = await faces(page).nth(i).getAttribute('data-picture');
    expect(SET_PICTURES.classic).toContain(picture);
    const { head, main } = await againstMain(
      i,
      CLASSIC_ART_MAIN.faces[picture as keyof typeof CLASSIC_ART_MAIN.faces],
    );
    expect(head, `card ${i}: ${picture}`).toBe(main);
  }
});

test('the choice is remembered: a reload keeps it; Classic chosen again is kept too', async ({
  page,
}) => {
  await page.goto('/');
  await openLogic(page);
  await chooseLevel(page, 7);
  await chooseSet(page, OTHER);
  expect(await page.evaluate((key) => localStorage.getItem(key), CARD_SET_KEY)).toBe(
    JSON.stringify(OTHER),
  );
  await reload(page);
  await chooseLevel(page, 6);
  await expect(setRadio(page, OTHER)).toBeChecked();
  await expect(setRadio(page, 'classic')).not.toBeChecked();
  await chooseSet(page, 'classic');
  await reload(page);
  await chooseLevel(page, 8);
  await expect(setRadio(page, 'classic')).toBeChecked();
});

test('blocked storage: Classic, no error; the menu’s choice still plays; Classic after a reload', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // The browser refuses storage entirely (the getter throws, as in some privacy modes).
  await page.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    }),
  );
  await page.goto('/');
  await openLogic(page);
  await chooseLevel(page, 6);
  await expect(setRadio(page, 'classic')).toBeChecked();
  await chooseSet(page, OTHER);
  await start(page);
  await expect(faces(page).first()).toHaveAttribute('data-set', OTHER);
  await expect(page.locator(`.pexeso-face:not([data-set="${OTHER}"])`)).toHaveCount(0);
  await reload(page);
  await chooseLevel(page, 6);
  await expect(setRadio(page, 'classic')).toBeChecked();
  expect(errors).toEqual([]);
});

test('Bear picks: its Pexeso plays the remembered set, with no Cards choice on its screens', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(
    ([key, set]) => {
      localStorage.setItem('bearmatics-bear-picks', JSON.stringify({ age: 9, size: 20 }));
      localStorage.setItem(key, JSON.stringify(set));
      // SCRUM-403: at 9 Memory (index 2 of 4) has only Matching pairs, Levels 1-3 -> Level 2
      // (index 1 of 3), a Pexeso.
      Math.random = () => 0.55;
    },
    [CARD_SET_KEY, OTHER] as const,
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Bear picks a game' }).click();
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await expect(page.locator('.pick-game-course')).toHaveText('Matching pairs');
  await expect(page.locator('.pick-game-level')).toHaveText('Level 2 · 10 pictures');
  await expect(page.locator('.card-sets')).toHaveCount(0);
  await expect(page.getByRole('group', { name: copy.en.pexeso.cardSets })).toHaveCount(0);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.pexeso-card')).toHaveCount(20);
  for (const face of await faces(page).all()) await expect(face).toHaveAttribute('data-set', OTHER);
});

for (const sk of [false, true])
  test(`keyboard and screen readers: the Cards radios between the level and Start, arrows switch (${sk ? 'sk' : 'en'})`, async ({
    page,
  }) => {
    await page.goto(sk ? '/?lang=sk' : '/');
    const p = t(sk).pexeso;
    const focusedName = () =>
      page.evaluate(() => {
        const e = document.activeElement as HTMLInputElement | null;
        return e?.matches('input') ? `${e.name}=${e.value}` : 'start';
      });
    // Another level (SCRUM-403: Honey hunt 2, a Logic topic): level radio -> count radio -> Start.
    await openTopic(page, 'honey-hunt');
    await page.locator('.logic-home .level-2').click();
    await page.locator('input[name="logic-level"][value="2"]').focus();
    const before = [];
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press('Tab');
      before.push((await focusedName()).split('=')[0]);
    }
    expect(before).toEqual(['logic-size', 'start']);
    await backHome(page);
    await openLogic(page, sk);
    // A Pexeso level: the Cards group takes the count's place in the order, nothing else.
    await chooseLevel(page, 6);
    await page.locator('input[name="logic-level"][value="6"]').focus();
    await page.keyboard.press('Tab');
    const group = page.getByRole('group', { name: p.cardSets });
    await expect(group.getByRole('radio', { name: p.setNames.classic })).toBeFocused();
    await expect(group.getByRole('radio', { name: p.setNames.classic })).toBeChecked();
    await page.keyboard.press('ArrowRight');
    await expect(group.getByRole('radio', { name: p.setNames[OTHER] })).toBeFocused();
    await expect(group.getByRole('radio', { name: p.setNames[OTHER] })).toBeChecked();
    expect(await page.evaluate((key) => localStorage.getItem(key), CARD_SET_KEY)).toBe(
      JSON.stringify(OTHER),
    );
    await page.keyboard.press('ArrowLeft');
    await expect(group.getByRole('radio', { name: p.setNames.classic })).toBeChecked();
    await page.keyboard.press('Tab');
    expect(await focusedName()).toBe('start');
    await page.keyboard.press('Shift+Tab');
    await expect(group.getByRole('radio', { name: p.setNames.classic })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    expect(await focusedName()).toBe('logic-level=6');
  });

/** Page-coordinate boxes of the menu parts that must not move, and the choice's fit. */
const menuBoxes = (page: Page) =>
  page.evaluate(() => {
    const box = (sel: string) => {
      const r = document.querySelector(sel)?.getBoundingClientRect();
      return r
        ? [r.left + scrollX, r.top + scrollY, r.width, r.height].map((v) => Math.round(v * 2) / 2)
        : null;
    };
    const ws = document.querySelector<HTMLElement>('.workspace')!;
    const count = document.querySelector('.session-options')!.getBoundingClientRect();
    const cards = document.querySelector('.card-sets')?.getBoundingClientRect();
    let out = 0;
    if (cards) {
      out = Math.max(
        count.left - cards.left,
        cards.right - count.right,
        count.top - cards.top,
        cards.bottom - count.bottom,
      );
      for (const e of document.querySelectorAll('.card-sets *')) {
        const r = e.getBoundingClientRect();
        if (r.width === 0) continue;
        out = Math.max(
          out,
          cards.left - r.left,
          r.right - cards.right,
          cards.top - r.top,
          r.bottom - cards.bottom,
        );
      }
    }
    const tiles = [...document.querySelectorAll<HTMLElement>('.card-set')].map((e) =>
      Math.min(e.offsetWidth, e.offsetHeight),
    );
    return {
      fixed: {
        start: box('.start-button'),
        controls: box('.menu-controls'),
        count: box('.session-options'),
        list: box('.level-options'),
        heading: box('.menu-heading'),
        mode: ws.dataset.menuMode ?? null,
        compact: ws.hasAttribute('data-menu-compact'),
        tight: ws.hasAttribute('data-menu-tight'),
        page: document.documentElement.scrollHeight,
        side: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      },
      out: Math.round(out * 10) / 10,
      tiles,
      cards: !!cards,
    };
  });

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [1280, 800],
  [844, 390],
] as const)
  test(`no layout shift ${width}x${height}: switching Matching pairs levels moves nothing, and its Cards choice takes the count's room of What comes next? (EN, SK, 100% and 200% text)`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    const compared: string[] = [];
    for (const sk of [false, true])
      for (const big of [false, true]) {
        const where = `${sk ? 'sk' : 'en'} ${big ? '200%' : '100%'}`;
        await page.goto(sk ? '/?lang=sk' : '/');
        if (big) await page.addStyleTag({ content: 'html{font-size:200% !important}' });
        await openLogic(page, sk);
        // SCRUM-403: every Matching pairs level has the Cards choice: levels 2 and 3 instead of
        // a Logic level without it.
        await chooseLevel(page, 7);
        // The menu layout hook measures a frame later: wait until it settled.
        await page.waitForTimeout(300);
        const other = await menuBoxes(page);
        await chooseLevel(page, 6);
        await page.waitForTimeout(300);
        const pexeso = await menuBoxes(page);
        await chooseLevel(page, 8);
        await page.waitForTimeout(300);
        const back = await menuBoxes(page);
        expect(other.cards, where).toBe(true); // SCRUM-403: all Matching pairs levels have it
        expect(pexeso.cards, where).toBe(true);
        expect(pexeso.fixed, where).toEqual(other.fixed);
        expect(back.fixed, where).toEqual(other.fixed);
        // The choice lies inside the hidden count's box, nothing in it sticks out; tiles >= 48 px.
        expect(pexeso.out, where).toBeLessThanOrEqual(0.5);
        expect(Math.min(...pexeso.tiles), where).toBeGreaterThanOrEqual(48);
        expect(pexeso.fixed.side, where).toBeLessThanOrEqual(0);
        // SCRUM-408 (code review L3): main compared a Logic level with a count against a Pexeso
        // level; the menus are split now, so the same parity is checked across them: the
        // controls (count or Cards, then Start) of What comes next? (3 levels with a count) and
        // of Matching pairs have the same size, with Start at the same place in them.
        const controls = () =>
          page.evaluate(() => {
            const size = (sel: string) => {
              const r = document.querySelector(sel)!.getBoundingClientRect();
              return [r.width, r.height].map((v) => Math.round(v * 2) / 2);
            };
            const c = document.querySelector('.menu-controls')!.getBoundingClientRect();
            const s = document.querySelector('.start-button')!.getBoundingClientRect();
            const ws = document.querySelector<HTMLElement>('.workspace')!;
            return {
              // Same layout state of the shared menu hook (else the controls differ by design).
              state: `${ws.dataset.menuMode}:${'menuCompact' in ws.dataset}:${'menuTight' in ws.dataset}`,
              controls: size('.menu-controls'),
              count: size('.session-options'),
              start: size('.start-button'),
              startAt: [s.left - c.left, s.top - c.top].map((v) => Math.round(v * 2) / 2),
            };
          });
        const pairs = await controls();
        await page.goto(sk ? '/sk/' : '/en/');
        if (big) await page.addStyleTag({ content: 'html{font-size:200% !important}' });
        await openTopic(page, 'what-comes-next');
        await page.waitForTimeout(300);
        const next = await controls();
        if (next.state === pairs.state) {
          compared.push(where);
          expect(next, `${where}: What comes next? vs Matching pairs`).toEqual(pairs);
        }
      }
    // At least one language/text size per window has both menus in the same layout state (not
    // every one: one menu can compact its heading where the other does not).
    expect(compared.length, 'compared states').toBeGreaterThan(0);
  });
