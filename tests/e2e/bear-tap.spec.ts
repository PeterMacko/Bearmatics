import { expect, test, type Page } from '@playwright/test';
import { ALL_DEVICES, DEVICE } from './support/devices';
import { nextFrames } from './support/layout';
import {
  COPY,
  type Lang,
  open,
  startMaths,
  pageScroll,
  bigText,
  messageShown,
} from './support/buttonsBear';

// SCRUM-172: tapping the bear shows its bubble without moving focus or changing the lesson, on
// every defined device in English and Slovak, and the tapped bear hops (none with reduced motion).

async function startEnglish(page: Page, lang: Lang, write: boolean) {
  await page.getByRole('button', { name: COPY[lang].english, exact: true }).click();
  if (write) await page.getByRole('radio', { name: /^(Level|Úroveň) 3 / }).click();
  await page.locator('.start-button').click();
  await expect(page.locator(write ? '.write-input' : '.word-option').first()).toBeVisible();
}

/**
 * QA178-01: every point of the bear's visible box (12x12 grid, clipped to the window) is the
 * bear itself, so a tap anywhere on it reaches it (the English lesson header covered it).
 */
async function bearCovered(page: Page) {
  return page.evaluate(() => {
    const bear = document.querySelector('svg.bear')!.getBoundingClientRect();
    const covered: string[] = [];
    let points = 0;
    for (let i = 1; i < 12; i++)
      for (let j = 1; j < 12; j++) {
        const x = bear.left + (bear.width * i) / 12;
        const y = bear.top + (bear.height * j) / 12;
        if (x < 0 || y < 0 || x > innerWidth - 1 || y > innerHeight - 1) continue;
        points++;
        const hit = document.elementFromPoint(x, y);
        if (!hit?.closest('svg.bear'))
          covered.push(hit ? `${hit.tagName}.${hit.className}` : 'none');
      }
    return { points, covered: [...new Set(covered)], coveredCount: covered.length };
  });
}

/** What the tap bubble covers (eyes, mouth, speaker) or where it leaves the window. */
const bubbleCovers = (page: Page) =>
  page.evaluate(() => {
    const bubble = document.querySelector('.bear-bubble')!.getBoundingClientRect();
    const found: string[] = [];
    if (bubble.left < 0 || bubble.right > document.documentElement.clientWidth)
      found.push(`outside the window ${Math.round(bubble.left)}-${Math.round(bubble.right)}`);
    for (const selector of ['.bear-tap-eyes', '.bear-tap-mouth', '.speaker-button']) {
      const el = document.querySelector(selector);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const w = Math.min(r.right, bubble.right) - Math.max(r.left, bubble.left);
      const h = Math.min(r.bottom, bubble.bottom) - Math.max(r.top, bubble.top);
      if (w > 0 && h > 0) found.push(`${selector} ${Math.round(w)}x${Math.round(h)}`);
    }
    return found;
  });

/** The bear's visible centre (inside the window). */
async function bearCentre(page: Page) {
  return page.evaluate(() => {
    const r = document.querySelector('svg.bear')!.getBoundingClientRect();
    const top = Math.max(r.top, 0);
    const bottom = Math.min(r.bottom, innerHeight);
    return { x: r.left + r.width / 2, y: (top + bottom) / 2 };
  });
}

const LESSON_TEXT: [string, boolean][] = [
  ['100%', false],
  ['200%', true],
];
for (const device of ALL_DEVICES) {
  for (const [textSize, big] of LESSON_TEXT) {
    // 200% text on the phones only (the sizes the Tester measured).
    if (big && ![DEVICE.phone, DEVICE.smallPhone, DEVICE.phone369].includes(device)) continue;
    test(`${device.name} ${device.width}x${device.height} ${textSize}: the bear can be tapped in maths, listen and write lessons`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      for (const lesson of ['maths', 'listen', 'write'] as const) {
        await open(page, device, 'en');
        if (big) await bigText(page);
        if (lesson === 'maths') await startMaths(page, 'en');
        else await startEnglish(page, 'en', lesson === 'write');
        await nextFrames(page);
        await expect(page.locator('svg.bear')).toBeVisible();
        const grid = await bearCovered(page);
        expect(grid.points, `${lesson}: bear inside the window`).toBeGreaterThan(20);
        expect(grid.covered, `${lesson}: points over the bear taken by another element`).toEqual(
          [],
        );
        // A tap shows the bubble beside the head: inside the window, never over the eyes, the
        // mouth or the English speaker button.
        const at0 = await bearCentre(page);
        await page.mouse.click(at0.x, at0.y);
        await expect(page.locator('.bear-bubble')).toHaveText(COPY.en.bubble);
        expect(await bubbleCovers(page), `${lesson}: bubble covers`).toEqual([]);
        await expect(page.locator('.bear-bubble')).toHaveCount(0, { timeout: 3000 });
        if (lesson !== 'write') continue;
        // English write: the tap shows the bubble and keeps the typing focus and the text.
        const input = page.getByRole('textbox');
        await input.fill('ab');
        await input.focus();
        const at = await bearCentre(page);
        await page.mouse.click(at.x, at.y);
        await expect(page.locator('.bear-bubble')).toHaveText(COPY.en.bubble);
        await expect(input).toBeFocused();
        await expect(input).toHaveValue('ab');
      }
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
      const c = COPY[lang];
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

// QA178-04: tapping the bear never moves the page (a bubble wider than the room left of the
// window edge made Chromium's mobile viewport zoom out, which reset the scroll), and the bubble
// never covers the bear's eyes or mouth.
test.describe('bear bubble on a mobile viewport', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'isMobile is Chromium only');
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 320, height: 568 } });
  for (const lang of ['en', 'sk'] as const) {
    test(`320x568 200% ${lang}: tapping the bear in a lesson keeps the scroll; bubble beside the face`, async ({
      page,
    }) => {
      await page.goto('/');
      await bigText(page);
      if (lang === 'sk') {
        await page.locator('.settings-button').tap();
        await page.getByRole('button', { name: 'Slovenčina' }).tap();
        await page.keyboard.press('Escape');
      }
      await startMaths(page, lang);
      await page.evaluate(() => window.scrollTo(0, 24));
      await nextFrames(page);
      const before = await page.evaluate(() => scrollY);
      expect(before).toBeGreaterThan(0);
      const at = await bearCentre(page);
      await page.touchscreen.tap(at.x, at.y);
      await expect(page.locator('.bear-bubble')).toHaveText(COPY[lang].bubble);
      const seen = await page.evaluate(
        () =>
          new Promise<number[]>((done) => {
            const start = performance.now();
            const ys = new Set<number>();
            const tick = () => {
              ys.add(Math.round(scrollY));
              if (performance.now() - start > 1600) done([...ys]);
              else requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          }),
      );
      expect(seen).toEqual([before]);
      await page.touchscreen.tap(at.x, at.y);
      await expect(page.locator('.bear-bubble')).toBeVisible();
      expect(await bubbleCovers(page)).toEqual([]);
    });
  }
});

// Reduced motion: the bubble and the happy face, no hop.
test('reduced motion: the tapped bear does not hop', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.locator('svg.bear').click();
  await expect(page.locator('.bear-bubble')).toBeVisible();
  await expect(page.locator('svg.bear')).toHaveAttribute('data-tapped', 'true');
  await expect(page.locator('svg.bear')).not.toHaveAttribute('data-tap-hop');
  await expect(page.locator('.bear-hop')).toHaveCSS('animation-name', 'none');
});

test('the tapped bear hops about 8 px and comes back within about 1 s', async ({ page }) => {
  await page.goto('/');
  // The hop's own offset in the bear's drawing units (the menu sway moves the whole bear, so
  // screen positions would mix both).
  const lift = () =>
    page.locator('.bear-hop').evaluate((g) => 0 - new DOMMatrix(getComputedStyle(g).transform).m42);
  expect(await lift()).toBe(0);
  await page.locator('svg.bear').click();
  let highest = 0;
  for (let i = 0; i < 20; i++) {
    highest = Math.max(highest, await lift());
    await page.waitForTimeout(25);
  }
  expect(highest).toBeGreaterThan(4);
  expect(highest).toBeLessThanOrEqual(8.01);
  await page.waitForTimeout(1100);
  expect(await lift()).toBe(0);
});
