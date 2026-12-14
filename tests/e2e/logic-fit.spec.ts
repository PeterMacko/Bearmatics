import { expect, test, type Page } from '@playwright/test';
import { ALL_DEVICES, DEVICE } from './support/devices';
import { LOGIC_DEMO_MS, openLogic, startLesson, lessonLayout } from './support/logic';

// SCRUM-262: Logic course, level 1 "Bear goes to the honey": the lesson and the Logic menu fit the
// defined devices.

for (const { name, width, height } of ALL_DEVICES)
  for (const lang of ['en', 'sk'] as const)
    test(`Logic lesson fits ${name} ${width}x${height} ${lang}: board, slots, arrows and Go on screen, no page scroll`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await startLesson(page, lang);
      for (const arrow of ['.arrow-right', '.arrow-right', '.arrow-down'])
        await page.locator(arrow).click();
      // Plan state, then after Go (the feedback line filled, right or wrong).
      for (const state of ['plan', 'after Go']) {
        if (state === 'after Go') {
          await page.locator('.logic-go').click();
          await expect(page.locator('#answer-feedback')).not.toHaveText('', { timeout: 5000 });
          await expect(page.locator('.logic-practice')).not.toHaveAttribute('data-walking');
          // The board fit re-measures one frame after the result line fills (input opens at
          // once since QA271-01): judge the settled layout.
          await expect
            .poll(async () => (await lessonLayout(page)).pageScroll, { timeout: 2000 })
            .toBeLessThanOrEqual(1);
        }
        const layout = await lessonLayout(page);
        expect(layout.pageScroll, `${state}: page scroll`).toBeLessThanOrEqual(1);
        expect(layout.sideScroll, `${state}: side scroll`).toBeLessThanOrEqual(0);
        expect(layout.inView, `${state}: board, slots, pad, Go/Next, Show me on screen`).toBe(true);
        expect(layout.cell, `${state}: grid cell`).toBeGreaterThanOrEqual(56);
        expect(layout.smallestTarget, `${state}: smallest button`).toBeGreaterThanOrEqual(48);
      }
    });

/** Menu mode, page scroll and the smallest control of the Logic menu. */
const menuState = (page: Page) =>
  page.evaluate(() => {
    const d = document.documentElement;
    const controls = [
      ...document.querySelectorAll<HTMLElement>(
        '.logic-home .start-button, .logic-home .session-options label > span, .logic-home .level-option',
      ),
    ];
    return {
      mode: document.querySelector<HTMLElement>('.workspace')!.dataset.menuMode,
      overflow: d.scrollHeight - d.clientHeight,
      smallestTarget: Math.min(...controls.map((c) => Math.min(c.offsetWidth, c.offsetHeight))),
    };
  });

// QA271-02: the Logic menu stays contained (no page scroll, Start on screen) like the other
// menus, at every defined device in EN and SK.
for (const { name, width, height } of ALL_DEVICES)
  for (const lang of ['en', 'sk'] as const)
    test(`Logic menu: contained with no page scroll at ${name} ${width}x${height} ${lang}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openLogic(page, lang);
      await expect(page.locator('.workspace')).toHaveAttribute('data-menu-mode', 'contained');
      const state = await menuState(page);
      expect(state.overflow, 'page scroll').toBeLessThanOrEqual(1);
      expect(state.smallestTarget, 'smallest control').toBeGreaterThanOrEqual(48);
      await expect(page.locator('.logic-home .start-button')).toBeInViewport({ ratio: 1 });
    });

// 200% text (set after the document exists, so both engines really enlarge it).
for (const { name, width, height } of [DEVICE.phone, DEVICE.smallPhone])
  for (const lang of ['en', 'sk'] as const)
    test(`200% text ${lang} at ${name} ${width}x${height}: lesson and menu stay usable`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openLogic(page, lang);
      await page.addStyleTag({ content: 'html{font-size:200% !important}' });
      // QA420 P3: the menu re-measures after the text grows (it reads "contained" with the old
      // fit for a moment): wait for the settled layout, a contained menu without page scroll or
      // page flow, before judging it.
      await expect
        .poll(
          async () => {
            const state = await menuState(page);
            return state.mode !== 'contained' || state.overflow <= 1;
          },
          { timeout: 3000 },
        )
        .toBe(true);
      // Menu: SCRUM-36 rule (contained = no page scroll, otherwise the page scrolls). The phone
      // keeps it contained like the other menus (QA271-02); the smallest phone uses page flow
      // at 200% text on every menu.
      if (width >= 390)
        await expect(page.locator('.workspace')).toHaveAttribute('data-menu-mode', 'contained');
      const menu = await menuState(page);
      if (menu.mode === 'contained') {
        expect(menu.overflow).toBeLessThanOrEqual(1);
        await expect(page.locator('.logic-home .start-button')).toBeInViewport({ ratio: 1 });
      }
      expect(menu.smallestTarget).toBeGreaterThanOrEqual(48);
      await page.locator('.logic-home .start-button').click();
      await expect(page.locator('.logic-board')).toBeVisible({ timeout: LOGIC_DEMO_MS + 3000 });
      for (const arrow of ['.arrow-right', '.arrow-down']) await page.locator(arrow).click();
      const layout = await lessonLayout(page);
      expect(layout.sideScroll).toBeLessThanOrEqual(0);
      expect(layout.cell).toBeGreaterThanOrEqual(56);
      expect(layout.smallestTarget).toBeGreaterThanOrEqual(48);
      // The phone fits without scrolling; the smallest phone cannot hold a 56 px grid plus
      // the controls at 200% text, so there the page scrolls and Go stays reachable.
      if (width >= 390) expect(layout.pageScroll).toBeLessThanOrEqual(1);
      await page.locator('.logic-go').scrollIntoViewIfNeeded();
      await expect(page.locator('.logic-go')).toBeInViewport({ ratio: 1 });
    });
