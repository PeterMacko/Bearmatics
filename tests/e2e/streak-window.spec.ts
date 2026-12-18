import { expect, test, type Page } from '@playwright/test';
import { DEVICE } from './support/devices';
import { setLanguage } from './support/language';
import { bigText, nextFrames } from './support/layout';
import { mockApi } from './support/mockApi';

// SCRUM-466: the streak in the bar opens the streak window (tap and keyboard), which fits the
// defined devices at 100% and 200% text; reduce motion shows the still picture.

const signedIn = (page: Page, streak: number, frozen = false, today = true) =>
  mockApi(page, { nickname: 'Brave Cub', points: 135, streak, frozen, today });

const chip = (page: Page) =>
  page.getByRole('navigation', { name: /Main controls|Hlavné ovládanie/ }).locator('.streak-chip');

test('tap and keyboard open the window; Escape and X close it, focus back on the streak', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signedIn(page, 31);
  await page.goto('/');
  const button = page.getByRole('button', { name: 'Streak 31 days' });
  await button.click();
  const dialog = page.getByRole('dialog', { name: 'Streak' });
  await expect(dialog.getByText('9 more days to the next jar!')).toBeVisible();
  // The idle animation runs in the window.
  expect(await dialog.evaluate((d) => d.getAnimations({ subtree: true }).length)).toBeGreaterThan(
    0,
  );
  // Live (no streak setter: the mocked server answers "not available"): no test form.
  await expect(dialog.getByRole('form')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close streak' }).press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
  await page.keyboard.press('Space');
  await expect(dialog).toBeVisible();
  // Browser Back closes only the window.
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
});

test('reduce motion: the window shows the still picture', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signedIn(page, 150);
  await page.goto('/');
  await page.getByRole('button', { name: 'Streak 150 days' }).click();
  const dialog = page.getByRole('dialog', { name: 'Streak' });
  await expect(dialog.getByText('Your hive is full!')).toBeVisible();
  await expect(dialog.locator('.honey-scene .honey-hive')).toHaveCount(1);
  expect(await dialog.evaluate((d) => d.getAnimations({ subtree: true }).length)).toBe(0);
});

const DEVICES = [
  DEVICE.phone,
  DEVICE.phone360,
  DEVICE.smallPhone,
  DEVICE.phoneLandscape,
  DEVICE.smallPhoneLandscape,
  DEVICE.tablet,
  DEVICE.tabletLandscape,
  DEVICE.foldable,
  DEVICE.desktop,
];

for (const d of DEVICES)
  test(`${d.name} ${d.width}x${d.height}: the streak button is a 48 px target and the window fits (100%/200%, EN/SK)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: d.width, height: d.height });
    for (const [language, big, streak, frozen, today] of [
      ['English', false, 31, false, false],
      ['English', true, 31, false, false],
      ['Slovenčina', true, 85, false, false],
      ['English', true, 120, true, false],
    ] as const) {
      await page.unrouteAll();
      await signedIn(page, streak, frozen, today);
      await page.goto('/');
      if (language !== 'English') await setLanguage(page, language, { gear: 'name' });
      if (big) await bigText(page);
      await expect(chip(page)).toBeVisible();
      await nextFrames(page);
      const before = await page.evaluate(
        () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
      );
      // The tap target: points 23.5 px left/right/up/down of the centre still hit it.
      const target = await page.evaluate(() => {
        const button = document.querySelector<HTMLElement>('.streak-chip')!;
        const r = button.getBoundingClientRect();
        const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
        const hits = [
          [x - 23.5, y],
          [x + 23.5, y],
          [x, y - 23.5],
          [x, y + 23.5],
        ].every(([px, py]) => document.elementFromPoint(px, py)?.closest('.streak-chip'));
        return hits ? 48 : Math.min(button.offsetWidth, button.offsetHeight);
      });
      await chip(page).click();
      const dialog = page.getByRole('dialog', { name: /^(Streak|Séria)$/ });
      await expect(dialog).toBeVisible();
      await nextFrames(page);
      const m = await page.evaluate((target) => {
        const box = document.querySelector('.hint-dialog')!.getBoundingClientRect();
        const content = document.querySelector('.hint-dialog-content')!;
        const scene = document
          .querySelector('.streak-window .honey-scene')!
          .getBoundingClientRect();
        const root = document.documentElement;
        return {
          inside:
            box.left >= -1 &&
            box.top >= -1 &&
            box.right <= root.clientWidth + 1 &&
            box.bottom <= root.clientHeight + 1,
          scroll: root.scrollHeight - root.clientHeight,
          inner: content.scrollHeight - content.clientHeight,
          scene: Math.round(scene.height),
          target,
          lines: [...document.querySelectorAll('.streak-window p')].map((p) => p.textContent),
        };
      }, target);
      const where = `${language} big=${big} ${streak}`;
      console.log(`FIT ${d.width}x${d.height} ${where} ${JSON.stringify(m)}`);
      expect(m.target, where).toBeGreaterThanOrEqual(48);
      expect(m.inside, where).toBe(true);
      // Opening the window adds no page scroll.
      expect(m.scroll, where).toBeLessThanOrEqual(Math.max(0, before));
      expect(m.scene, where).toBeGreaterThanOrEqual(56);
      // The picture shrinks first; only at its minimum may the window's content scroll.
      if (m.scene > 56) expect(m.inner, where).toBeLessThanOrEqual(1);
      expect(m.lines.join(' '), where).not.toMatch(/undefined|NaN/);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  });
