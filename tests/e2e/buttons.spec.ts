import { expect, test, type Locator, type Page } from '@playwright/test';
import { ALL_DEVICES, DEVICE, type Device } from './support/devices';
import { fillAnswer } from './support/maths';
import { nextFrames, pageScroll, bigText } from './support/layout';
import {
  BUTTON_COPY,
  open,
  pickFive,
  startMaths,
  startEnglish,
  finishLesson,
  signedInFrozenStreak,
  messageShown,
} from './support/lessonButtons';

// SCRUM-172 on every defined device, in English and Slovak: the former text buttons are bordered
// secondary buttons with a decorative icon before an unchanged name, the screens that fitted before
// still fit (no page scroll), and at 200% text every icon stays on the first line of its button
// (QA178-05).

/** The summary already scrolled here before SCRUM-172 (c26d448: 55 px signed out, 96 px in). */
const SUMMARY_SCROLLED_BEFORE: Device[] = [DEVICE.smallPhoneLandscape];

/**
 * Icon first (decorative), name unchanged; secondary: 2 px solid border, transparent, >= 48 px,
 * border >= 3:1 and text >= 4.5:1 against the colour behind the button.
 */
async function expectButton(button: Locator, icon: string, secondary: boolean) {
  await expect(button).toBeVisible();
  // Not hovered (the pointer may rest where the previous screen's button was).
  await button.page().mouse.move(0, 0);
  const m = await button.evaluate((b) => {
    const style = getComputedStyle(b);
    const first = b.firstElementChild;
    const rgba = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    // The colour behind the button: its ancestors' backgrounds blended from the page down.
    const layers: number[][] = [];
    for (let e: Element | null = b.parentElement; e; e = e.parentElement) {
      const [r, g, bl, a = 1] = rgba(getComputedStyle(e).backgroundColor);
      if (a > 0) layers.unshift([r, g, bl, a]);
      if (a >= 1) break;
    }
    const behind = layers.reduce(
      (acc, [r, g, bl, a]) => [
        r * a + acc[0] * (1 - a),
        g * a + acc[1] * (1 - a),
        bl * a + acc[2] * (1 - a),
      ],
      [255, 255, 255],
    );
    const lum = ([r, g, bl]: number[]) => {
      const lin = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(bl);
    };
    const ratio = (c: number[]) => {
      const [hi, lo] = [lum(c), lum(behind)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    return {
      contrastText: ratio(rgba(style.color)) >= 4.5,
      contrastBorder: ratio(rgba(style.borderTopColor)) >= 3,
      icon: first?.tagName.toLowerCase() === 'svg' ? first.getAttribute('data-icon') : null,
      hidden: first?.getAttribute('aria-hidden'),
      iconFirst: b.firstChild === first,
      border: `${style.borderTopWidth} ${style.borderTopStyle}`,
      background: style.backgroundColor,
      color: style.color,
      borderColor: style.borderTopColor,
      tall: (b as HTMLElement).offsetHeight >= 48,
    };
  });
  expect(m.icon).toBe(icon);
  expect(m.hidden).toBe('true');
  expect(m.iconFirst).toBe(true);
  if (secondary)
    expect({ ...m, icon: undefined, hidden: undefined, iconFirst: undefined }).toEqual({
      contrastText: true,
      contrastBorder: true,
      border: '2px solid',
      background: 'rgba(0, 0, 0, 0)',
      color: 'rgb(49, 87, 131)',
      borderColor: 'rgb(49, 87, 131)',
      tall: true,
    });
}

/** A summary button (the app bar's Back has the same name as Choose level). */
const summaryButton = (page: Page, name: string) =>
  page.locator('.summary').getByRole('button', { name, exact: true });

for (const device of ALL_DEVICES) {
  const size = `${device.width}x${device.height}`;
  for (const lang of ['en', 'sk'] as const) {
    const c = BUTTON_COPY[lang];

    test(`${device.name} ${size} ${lang}: bear tap, leave dialog and summary`, async ({ page }) => {
      test.setTimeout(90_000);
      await open(page, device, lang);
      await page.getByRole('button', { name: c.maths, exact: true }).click();
      // Menu: the bubble appears beside the bear without side scroll.
      await page.locator('svg.bear').click();
      await expect(page.locator('.bear-bubble')).toHaveText(c.bubble);
      expect((await pageScroll(page)).x).toBe(0);
      await expect(page.locator('.bear-bubble')).toHaveCount(0, { timeout: 3000 });
      await pickFive(page);
      await page.locator('.start-button').click();
      // Lesson: the tap keeps focus and the typed answer.
      await fillAnswer(page, '7');
      const input = page.getByRole('textbox');
      await input.focus();
      const before = await page.locator('.practice').textContent();
      await page.locator('svg.bear').click();
      await expect(page.locator('.bear-bubble')).toHaveText(c.bubble);
      await expect(page.locator('.bear-bubble')).toHaveAttribute('aria-hidden', 'true');
      await expect(input).toBeFocused();
      await expect(input).toHaveValue('7');
      expect(await page.locator('.practice').textContent()).toBe(before);
      expect((await pageScroll(page)).x).toBe(0);
      // Leave dialog.
      await page.locator('.app-bar button').first().click();
      const dialog = page.getByRole('dialog');
      await expectButton(dialog.getByRole('button', { name: c.stay, exact: true }), 'play', false);
      await expectButton(dialog.getByRole('button', { name: c.leave, exact: true }), 'door', true);
      await expect(dialog.getByRole('button', { name: c.leave, exact: true })).toBeInViewport({
        ratio: 1,
      });
      await dialog.getByRole('button', { name: c.stay, exact: true }).click();
      // Summary (signed out): both buttons, and the page does not scroll.
      await finishLesson(page);
      await expectButton(summaryButton(page, c.again), 'replay', false);
      await expectButton(summaryButton(page, c.back), 'list', true);
      await nextFrames(page);
      if (!SUMMARY_SCROLLED_BEFORE.includes(device))
        expect(await pageScroll(page)).toEqual({ x: 0, y: 0 });
      // The bear on the summary answers too (after its cheer).
      await page.waitForTimeout(800);
      await page.locator('svg.bear').click();
      await expect(page.locator('.bear-bubble')).toHaveText(c.bubble);
    });

    test(`${device.name} ${size} ${lang}: streak offer, signed-in summary, leaderboard Try again`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      await signedInFrozenStreak(page);
      await open(page, device, lang);
      await expect(page.locator('.badge-button')).toBeVisible();
      await startMaths(page, lang);
      await finishLesson(page);
      const offer = page.getByRole('dialog', { name: c.offer });
      await expect(offer).toBeVisible({ timeout: 8000 });
      await expectButton(
        offer.getByRole('button', { name: c.unlock, exact: true }),
        'unlock',
        false,
      );
      await expectButton(
        offer.getByRole('button', { name: c.noThanks, exact: true }),
        'cross',
        true,
      );
      for (const name of [c.unlock, c.noThanks])
        await expect(offer.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
      await page.waitForTimeout(700);
      await offer.getByRole('button', { name: c.unlock, exact: true }).click();
      await expectButton(offer.getByRole('button', { name: c.yes, exact: true }), 'tick', false);
      await expectButton(
        offer.getByRole('button', { name: c.offerBack, exact: true }),
        'back',
        true,
      );
      for (const name of [c.yes, c.offerBack])
        await expect(offer.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Escape');
      await expect(offer).toHaveCount(0);
      // Signed-in summary: still no page scroll.
      await expectButton(summaryButton(page, c.back), 'list', true);
      await nextFrames(page);
      if (!SUMMARY_SCROLLED_BEFORE.includes(device))
        expect(await pageScroll(page)).toEqual({ x: 0, y: 0 });
      // Leaderboard that cannot load: Try again.
      await page.waitForTimeout(700);
      await page.getByRole('button', { name: c.board }).click();
      const board = page.getByRole('dialog');
      await expectButton(
        board.getByRole('button', { name: c.tryAgain, exact: true }),
        'replay',
        true,
      );
    });

    test(`${device.name} ${size} ${lang}: English word failure Try again`, async ({ page }) => {
      await page.route('**/audio/words/*.mp3', (route) => route.abort());
      await open(page, device, lang);
      await page.getByRole('button', { name: c.english, exact: true }).click();
      await page.locator('.start-button').click();
      await expect(page.getByRole('alert')).toBeVisible();
      await expectButton(
        page.getByRole('alert').getByRole('button', { name: c.tryAgain, exact: true }),
        'replay',
        true,
      );
      // 100% text: the message stays visible beside or above the button (QA178-02).
      await expect(page.getByRole('alert')).toContainText(c.wordFailed);
      expect(await messageShown(page)).toBe(true);
      await nextFrames(page);
      expect(await pageScroll(page)).toEqual({ x: 0, y: 0 });
    });
  }
}

// QA178-02: at 200% text on small phones the 'could not play' line shows only Try again (the
// message stays in the alert for screen readers), Try again is on screen without the child
// scrolling, and the write lesson does not scroll (it did not before SCRUM-172).
for (const device of [DEVICE.smallPhone, DEVICE.phone360, DEVICE.phone369]) {
  for (const lang of ['en', 'sk'] as const) {
    test(`${device.name} ${device.width}x${device.height} 200% ${lang}: word failure shows Try again on screen`, async ({
      page,
    }) => {
      const c = BUTTON_COPY[lang];
      for (const write of [false, true]) {
        await page.route('**/audio/words/*.mp3', (route) => route.abort());
        await open(page, device, lang);
        await bigText(page);
        await startEnglish(page, lang, write);
        const alert = page.getByRole('alert');
        await expect(alert).toBeVisible();
        await expect(alert).toContainText(c.wordFailed);
        const retry = alert.getByRole('button', { name: c.tryAgain, exact: true });
        await nextFrames(page);
        await expect(retry).toBeInViewport({ ratio: 1 });
        expect(await messageShown(page)).toBe(false);
        if (write) expect((await pageScroll(page)).y).toBe(0);
      }
    });
  }
}

/**
 * QA178-05: every button icon sits before the text on its first line (it wrapped onto a line of
 * its own at 200% text in Slovak).
 */
async function expectIconsInline(page: Page) {
  const misplaced = await page.evaluate(() =>
    Array.from(document.querySelectorAll('button'))
      .filter((b) => b.querySelector(':scope > .button-icon') && b.getClientRects().length)
      .map((b) => {
        const icon = b.querySelector(':scope > .button-icon')!.getBoundingClientRect();
        const texts = Array.from(b.childNodes).filter(
          (n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim(),
        );
        const range = document.createRange();
        range.setStart(texts[0], 0);
        range.setEnd(texts[texts.length - 1], texts[texts.length - 1].textContent!.length);
        const line = Array.from(range.getClientRects()).find((r) => r.width > 0)!;
        const middle = icon.top + icon.height / 2;
        const inline = middle >= line.top && middle <= line.bottom && icon.right <= line.left + 1;
        return inline
          ? null
          : `${b.textContent}: icon ${Math.round(icon.left)},${Math.round(icon.top)} first line ${Math.round(line.left)},${Math.round(line.top)}-${Math.round(line.bottom)}`;
      })
      .filter(Boolean),
  );
  expect(misplaced).toEqual([]);
}

for (const device of [DEVICE.smallPhone, DEVICE.phone]) {
  for (const lang of ['en', 'sk'] as const) {
    test(`${device.name} ${device.width}x${device.height} 200% ${lang}: icons stay on the first line of their button`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      const c = BUTTON_COPY[lang];
      await signedInFrozenStreak(page);
      await open(page, device, lang);
      await bigText(page);
      await expect(page.locator('.badge-button')).toBeVisible();
      await startMaths(page, lang);
      await fillAnswer(page, '7');
      await page.locator('.app-bar button').first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectIconsInline(page);
      await page.getByRole('dialog').getByRole('button', { name: c.stay, exact: true }).click();
      await finishLesson(page);
      const offer = page.getByRole('dialog', { name: c.offer });
      await expect(offer).toBeVisible({ timeout: 8000 });
      await expectIconsInline(page);
      await page.waitForTimeout(700);
      await offer.getByRole('button', { name: c.unlock, exact: true }).click();
      await expect(offer.getByRole('button', { name: c.yes, exact: true })).toBeVisible();
      await expectIconsInline(page);
      await page.keyboard.press('Escape');
      await expect(offer).toHaveCount(0);
      await expectIconsInline(page);
      await page.waitForTimeout(700);
      await page.getByRole('button', { name: c.board }).click();
      await expect(
        page.getByRole('dialog').getByRole('button', { name: c.tryAgain }),
      ).toBeVisible();
      await expectIconsInline(page);
    });
  }
}
