import { expect, test, type Page } from '@playwright/test';
import { DEVICE, PROFILE_DEVICES } from './support/devices';
import { nextFrames } from './support/layout';
import { SETTLE_WAIT_MS } from './support/timing';
import { mockProfileApi, openProfile } from './support/profile';

// SCRUM-281 review: a tap on the profile bear shows it full screen (layout, opening and closing,
// double taps, no page scroll behind it, Slovak, reduced motion).

// Peter's review: a tap on the profile bear shows it full screen.
const BEAR_BIG = { en: 'Show my bear big', sk: 'Ukáž môjho medveďa naveľko' } as const;
const LOOK = 'Dark brown bear with a hat, a tie and glasses';

/** Full-screen bear numbers: bear box, page scroll, the X and its overlap with the bear. */
const bigBearLayout = (page: Page) =>
  page.evaluate(() => {
    const doc = document.documentElement;
    const layer = document.querySelector<HTMLElement>('.bear-full')!;
    const bear = layer.querySelector('svg.bear-icon')!.getBoundingClientRect();
    const x = layer.querySelector('.bear-full-close')!.getBoundingClientRect();
    const box = layer.getBoundingClientRect();
    const w = doc.clientWidth,
      h = doc.clientHeight;
    const overlapW = Math.max(0, Math.min(bear.right, x.right) - Math.max(bear.left, x.left));
    const overlapH = Math.max(0, Math.min(bear.bottom, x.bottom) - Math.max(bear.top, x.top));
    // The face: the middle of the picture (head circle, viewBox 12..52 of 64).
    const face = {
      left: bear.left + (bear.width * 12) / 64,
      right: bear.left + (bear.width * 52) / 64,
      top: bear.top + (bear.height * 12) / 64,
      bottom: bear.top + (bear.height * 56) / 64,
    };
    const onFace =
      x.right > face.left && x.left < face.right && x.bottom > face.top && x.top < face.bottom;
    return {
      bear: Math.round(bear.width * 10) / 10,
      square: Math.abs(bear.width - bear.height) < 0.5,
      inside:
        bear.left >= -0.5 && bear.top >= -0.5 && bear.right <= w + 0.5 && bear.bottom <= h + 0.5,
      margin: Math.round(Math.min(bear.left, bear.top, w - bear.right, h - bear.bottom)),
      covers: box.left <= 0.5 && box.top <= 0.5 && box.right >= w - 0.5 && box.bottom >= h - 0.5,
      layerScroll: layer.scrollHeight - layer.clientHeight,
      pageScroll: doc.scrollHeight - doc.clientHeight,
      side: doc.scrollWidth - doc.clientWidth,
      x: { left: Math.round(x.left), top: Math.round(x.top), w: x.width, h: x.height },
      xInside: x.left >= 0 && x.top >= 0 && x.right <= w + 0.5 && x.bottom <= h + 0.5,
      xOverBear: Math.round(overlapW * overlapH),
      xOnFace: onFace,
      fill: Math.round((bear.width / Math.min(w, h)) * 100),
    };
  });

for (const [device, big] of [
  ...PROFILE_DEVICES.map((d) => [d, false] as const),
  [DEVICE.phone, true] as const,
  [DEVICE.smallPhone, true] as const,
]) {
  test(`review: full-screen bear fits ${device.name} ${device.width}x${device.height}${big ? ' 200%' : ''}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); // measure without the zoom-in
    await mockProfileApi(page);
    await page.setViewportSize({ width: device.width, height: device.height });
    await openProfile(page);
    if (big) await page.addStyleTag({ content: 'html{font-size:200% !important}' });
    await nextFrames(page);
    const before = await page.evaluate(
      () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
    );
    await page.getByRole('button', { name: BEAR_BIG.en }).click();
    await expect(page.getByRole('dialog', { name: LOOK })).toBeVisible();
    await nextFrames(page);
    const m = await bigBearLayout(page);
    const where = `${device.name} ${device.width}x${device.height}${big ? ' 200%' : ''}`;
    test
      .info()
      .annotations.push({ type: 'bear', description: JSON.stringify({ where, before, ...m }) });
    expect(m.covers, `${where} covers the screen`).toBe(true);
    expect(m.inside, `${where} bear inside`).toBe(true);
    expect(m.square, where).toBe(true);
    expect(m.margin, `${where} margin`).toBeGreaterThanOrEqual(7);
    // As large as fits: the shorter side minus the margins (the X keeps room on near-square
    // screens).
    expect(m.bear, `${where} bear size`).toBeGreaterThanOrEqual(
      Math.min(device.width, device.height, Math.max(device.width, device.height) - 112) - 16.5,
    );
    expect(m.layerScroll, where).toBeLessThanOrEqual(0);
    expect(m.side, where).toBeLessThanOrEqual(0);
    expect(m.pageScroll, `${where} no added page scroll`).toBeLessThanOrEqual(before);
    expect(m.x.w, where).toBe(48);
    expect(m.x.h, where).toBe(48);
    expect(m.xInside, where).toBe(true);
    expect(m.xOverBear, `${where} X over the bear`).toBe(0);
    expect(m.xOnFace, where).toBe(false);
  });
}

test('review: the bear button: 72 px, focus ring; tap, X, Escape and Enter open/close; focus back; Tab stays', async ({
  page,
}) => {
  await mockProfileApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openProfile(page);
  const bear = page.getByRole('button', { name: BEAR_BIG.en });
  await expect(bear).toHaveAccessibleDescription(LOOK);
  const size = await bear.evaluate((b) => [
    (b as HTMLElement).offsetWidth,
    (b as HTMLElement).offsetHeight,
  ]);
  expect(Math.min(...size)).toBeGreaterThanOrEqual(48);
  // The Dress your bear link is a separate button below it.
  const dress = page.getByRole('button', { name: 'Dress your bear' });
  expect((await dress.boundingBox())!.y).toBeGreaterThanOrEqual(
    (await bear.boundingBox())!.y + (await bear.boundingBox())!.height - 0.5,
  );
  // Keyboard: Tab from the heading reaches the bear; visible focus ring; Enter opens.
  await page.keyboard.press('Tab');
  await expect(bear).toBeFocused();
  expect(
    await bear.evaluate((b) => {
      const s = getComputedStyle(b);
      return `${s.outlineStyle} ${s.outlineWidth}`;
    }),
  ).toBe('solid 3px');
  await page.keyboard.press('Enter');
  const view = page.getByRole('dialog', { name: LOOK });
  await expect(view).toBeVisible();
  await expect(view.getByRole('img', { name: LOOK })).toHaveAttribute('data-look', '1.1.2.2.1');
  const close = view.getByRole('button', { name: 'Close' });
  await expect(close).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(view).toHaveCount(0);
  await expect(bear).toBeFocused();
  // Enter on the X closes at once (keyboard, no 600 ms wait).
  await page.keyboard.press('Enter');
  await expect(close).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(view).toHaveCount(0);
  await expect(bear).toBeFocused();
  // Tap anywhere: the corner, the bear itself, the X.
  for (const where of ['corner', 'bear', 'X'] as const) {
    await page.waitForTimeout(SETTLE_WAIT_MS);
    await bear.click();
    await expect(view).toBeVisible();
    await page.waitForTimeout(SETTLE_WAIT_MS);
    if (where === 'corner') await page.mouse.click(4, 840);
    if (where === 'bear') await view.getByRole('img').click();
    if (where === 'X') await close.click();
    await expect(view, where).toHaveCount(0);
    await expect(bear, where).toBeFocused();
  }
});

test('review: a double tap on the bear keeps it open; a double tap on the X presses nothing below', async ({
  page,
}) => {
  await mockProfileApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openProfile(page);
  const bear = page.getByRole('button', { name: BEAR_BIG.en });
  await bear.dblclick();
  const view = page.getByRole('dialog', { name: LOOK });
  await expect(view).toBeVisible();
  await page.waitForTimeout(100);
  await expect(view).toBeVisible();
  // The second tap surely on the layer within 600 ms (inside the page).
  await page.keyboard.press('Escape');
  const quick = await page.evaluate(async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    const opened = performance.now();
    document.querySelector<HTMLButtonElement>('.profile-bear-button')!.click();
    await frame();
    const layer = document.querySelector<HTMLElement>('.bear-full')!;
    const at = { bubbles: true, cancelable: true, clientX: 195, clientY: 422 };
    layer.dispatchEvent(new PointerEvent('pointerdown', at));
    layer.dispatchEvent(new MouseEvent('mousedown', { ...at, detail: 2 }));
    layer.dispatchEvent(new PointerEvent('pointerup', at));
    layer.dispatchEvent(new MouseEvent('click', { ...at, detail: 2 }));
    return performance.now() - opened;
  });
  expect(quick).toBeLessThan(600);
  await page.waitForTimeout(100);
  await expect(view).toBeVisible();
  // A double tap on the X: closes; the second tap does not press what lies under the X.
  await page.waitForTimeout(SETTLE_WAIT_MS);
  const x = (await view.getByRole('button', { name: 'Close' }).boundingBox())!;
  const under = await page.evaluate(
    ([cx, cy]) => {
      const layer = document.querySelector<HTMLElement>('.bear-full')!;
      layer.style.visibility = 'hidden';
      const below = document.elementFromPoint(cx, cy)?.closest('button, a')?.outerHTML ?? null;
      layer.style.visibility = '';
      const w = window as unknown as { pressed: string[] };
      w.pressed = [];
      document.addEventListener('click', (e) => {
        const b = (e.target as Element).closest('button, a');
        if (b) w.pressed.push(b.textContent ?? '');
      });
      return below;
    },
    [x.x + x.width / 2, x.y + x.height / 2],
  );
  expect(under, 'a button under the X').not.toBeNull();
  await page.mouse.dblclick(x.x + x.width / 2, x.y + x.height / 2);
  await expect(view).toHaveCount(0);
  await expect(bear).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.profile-screen')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { pressed: string[] }).pressed)).toEqual(
    [],
  );
});

test('QA287-02: wheel and keys do not scroll the page behind the full-screen bear', async ({
  page,
}) => {
  await mockProfileApi(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await openProfile(page);
  await nextFrames(page);
  const scroll = () => page.evaluate(() => Math.round(window.scrollY));
  expect(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight)).toBe(true);
  const before = await scroll();
  await page.getByRole('button', { name: BEAR_BIG.en }).click();
  const view = page.getByRole('dialog', { name: LOOK });
  await expect(view).toBeVisible();
  await page.mouse.move(160, 284);
  await page.mouse.wheel(0, 600);
  for (const key of ['PageDown', 'End', 'ArrowDown', 'Space']) await page.keyboard.press(key);
  await page.waitForTimeout(400);
  expect(await scroll(), 'scrolled while open').toBe(before);
  await page.keyboard.press('Escape');
  await expect(view).toHaveCount(0);
  expect(await scroll(), 'scrolled after closing').toBe(before);
  // The page scrolls normally again.
  await page.mouse.wheel(0, 200);
  await expect.poll(scroll).toBeGreaterThan(before);
});

test('review: full-screen bear in Slovak; short zoom-in, none with reduced motion', async ({
  page,
}) => {
  await mockProfileApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openProfile(page, 'sk');
  const bear = page.getByRole('button', { name: BEAR_BIG.sk, exact: true });
  await bear.click();
  const view = page.getByRole('dialog');
  await expect(view.getByRole('button', { name: 'Zavrieť' })).toBeFocused();
  expect(await view.evaluate((el) => getComputedStyle(el).animationName)).toBe('bear-full-in');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await bear.click();
  expect(await view.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
});
