import { expect, test, type Page } from '@playwright/test';
import { horizontalOverflow, nextFrames } from './support/layout';
import { SETTLE_WAIT_MS } from './support/timing';
import {
  NICK,
  SK_CHANGE_BUTTONS,
  mockProfileApi,
  openProfile,
  stubRandom,
} from './support/profile';

// SCRUM-281: the profile's small windows: layout on the defined devices, background taps,
// double-tap guards, keyboard use, the on-screen keyboard and the Slovak names (AC 3, 4, 7).

const WINDOWS = [
  ['Change nickname', 'Change nickname', 'Save'],
  ['Change email', 'Change email', 'Remove email'],
  ['Change leaderboard', 'Leaderboard', 'Save'],
  ['Change password', 'Change password', 'Save'],
  ['Sign out', 'Sign out', 'Sign out'],
  ['Delete account', 'Delete account', 'Yes, delete forever'],
] as const;

const windowLayout = (page: Page) =>
  page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('.hint-dialog')!;
    const box = dialog.getBoundingClientRect();
    const content = dialog.querySelector<HTMLElement>('.hint-dialog-content')!;
    const style = (selector: string) => {
      const el = dialog.querySelector<HTMLElement>(selector);
      if (!el) return null;
      const s = getComputedStyle(el);
      return `${s.borderTopWidth} ${s.borderTopStyle} ${s.borderTopColor} | ${s.backgroundColor} | ${s.color}`;
    };
    return {
      inside:
        box.top >= -0.5 &&
        box.left >= -0.5 &&
        box.bottom <= innerHeight + 0.5 &&
        box.right <= innerWidth + 0.5,
      scrollsInside: content.scrollHeight > content.clientHeight + 1,
      contentSide: content.scrollWidth - content.clientWidth,
      side: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      smallest: Math.min(
        // A checkbox counts by its row's label (44 px, the shared .parent-check look).
        ...[
          ...dialog.querySelectorAll<HTMLElement>(
            'button, input:not([type="checkbox"]), .parent-check label',
          ),
        ].map((b) => Math.min(b.offsetWidth, b.offsetHeight)),
      ),
      primary: style('.profile-window-actions .primary'),
      secondary: style('.profile-window-actions .secondary'),
      danger: style('.profile-window-actions .danger-button'),
    };
  });

const BLUE = 'rgb(53, 109, 166)';
const BLUE_INK = 'rgb(49, 87, 131)';
const ACCENT = 'rgb(182, 62, 69)';
const PAPER = 'rgb(255, 253, 248)';

for (const [width, height, big] of [
  [390, 844, false],
  [320, 568, false],
  [568, 320, false],
  [390, 844, true],
  [320, 568, true],
] as const) {
  test(`AC3/10 windows ${width}x${height}${big ? ' 200%' : ''}: inside the screen, scroll inside, page-look buttons`, async ({
    page,
  }) => {
    await mockProfileApi(page);
    await page.setViewportSize({ width, height });
    await openProfile(page);
    if (big) await page.addStyleTag({ content: 'html{font-size:200% !important}' });
    for (const [opener, title, last] of WINDOWS) {
      await page.getByRole('button', { name: opener, exact: true }).click();
      const window = page.getByRole('dialog', { name: title });
      await expect(window).toBeVisible();
      await page.mouse.move(1, 1); // no hover colour in the measurement
      await nextFrames(page);
      const m = await windowLayout(page);
      const where = `${opener} ${width}x${height}${big ? ' 200%' : ''}`;
      test
        .info()
        .annotations.push({ type: 'window', description: JSON.stringify({ where, ...m }) });
      expect(m.inside, `${where} inside the screen`).toBe(true);
      expect(m.side, where).toBeLessThanOrEqual(0);
      expect(m.contentSide, where).toBeLessThanOrEqual(0);
      expect(m.smallest, `${where} smallest control`).toBeGreaterThanOrEqual(44);
      // The dialog's own default button look must not win over the page look.
      if (m.primary) expect(m.primary, where).toContain(`| ${BLUE} | ${PAPER}`);
      if (m.secondary) expect(m.secondary, where).toContain(`2px solid ${BLUE_INK} |`);
      if (m.danger) expect(m.danger, where).toContain(`2px solid ${ACCENT} |`);
      // The last button can be scrolled to inside the window.
      const button = window.getByRole('button', { name: last, exact: true });
      await button.scrollIntoViewIfNeeded();
      // (sub-pixel rounding at 200% text: 0.998)
      await expect(button).toBeInViewport({ ratio: 0.99 });
      await page.keyboard.press('Escape');
      await expect(window).toHaveCount(0);
      await expect(page.getByRole('button', { name: opener, exact: true })).toBeFocused();
    }
  });
}

// Peter's review (reverses the approved "background tap does not close"): a tap on the dark
// background outside closes every window like Cancel; a press that starts inside and ends
// outside does not; the second tap of a double tap on the opener does not close it.
const TYPED: Record<string, string> = {
  'Change nickname': 'Typed',
  'Change email': 'typed@example.com',
  'Change password': 'typed-secret',
  'Sign out': '38',
  'Delete account': '38',
};

test('AC3 review: a tap on the dark background closes each window like Cancel; nothing saved', async ({
  page,
}) => {
  await stubRandom(page);
  const calls = await mockProfileApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openProfile(page);
  for (const [opener, title] of WINDOWS) {
    const button = page.getByRole('button', { name: opener, exact: true });
    await button.click();
    const window = page.getByRole('dialog', { name: title });
    await expect(window).toBeVisible();
    const field = window.locator('input:not([type="checkbox"])').first();
    if (TYPED[opener]) await field.fill(TYPED[opener]);
    else await window.getByRole('checkbox').uncheck();
    await page.waitForTimeout(SETTLE_WAIT_MS); // a deliberate tap, not the second tap of a double tap
    for (const [x, y] of [
      [4, 4],
      [386, 840],
    ] as const) {
      // Both corners lie on the shade, outside the window.
      const box = (await window.boundingBox())!;
      expect(x < box.x || y < box.y || y > box.y + box.height, `${opener} corner`).toBe(true);
    }
    await page.mouse.click(4, 840);
    await expect(window, opener).toHaveCount(0);
    await expect(button, opener).toBeFocused();
    expect(calls, opener).toEqual([]);
    await expect(page.locator('.profile-note'), opener).toBeEmpty();
    // Typed text is discarded: the window opens again with the saved value.
    await page.waitForTimeout(SETTLE_WAIT_MS);
    await button.click();
    if (TYPED[opener]) await expect(field, opener).not.toHaveValue(TYPED[opener]);
    else await expect(window.getByRole('checkbox')).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(window).toHaveCount(0);
  }
  await expect(page.getByRole('heading', { name: `Hi, ${NICK}!` })).toBeVisible();
  await expect(page.locator('.profile-row', { hasText: 'Leaderboard' })).toContainText('Yes');
});

test('AC3 review: a press inside the window released outside (or the other way) does not close', async ({
  page,
}) => {
  await mockProfileApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openProfile(page);
  await page.getByRole('button', { name: 'Change nickname' }).click();
  const window = page.getByRole('dialog', { name: 'Change nickname' });
  const field = window.getByLabel('Nickname');
  await field.fill('Typed');
  await page.waitForTimeout(SETTLE_WAIT_MS);
  const box = (await field.boundingBox())!;
  // Selecting text in the field and letting go on the shade (QA265-01).
  await page.mouse.move(box.x + box.width - 4, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(4, 840, { steps: 4 });
  await page.mouse.up();
  await expect(window).toBeVisible();
  // A press that starts on the shade and is released inside.
  await page.mouse.move(4, 840);
  await page.mouse.down();
  await page.mouse.move(box.x + 10, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(window).toBeVisible();
  await expect(field).toHaveValue('Typed');
});

for (const [width, height, big] of [
  [390, 844, false],
  [320, 568, false],
  [390, 844, true],
  [320, 568, true],
] as const) {
  test(`AC3 review / QA287-01 ${width}x${height}${big ? ' 200%' : ''}: the second tap of a double tap on a pencil or button presses nothing`, async ({
    page,
  }) => {
    await stubRandom(page);
    const calls = await mockProfileApi(page);
    await page.setViewportSize({ width, height });
    await openProfile(page);
    if (big) await page.addStyleTag({ content: 'html{font-size:200% !important}' });
    for (const [opener, title] of WINDOWS) {
      const button = page.getByRole('button', { name: opener, exact: true });
      // A real double tap on the opener: the second tap lands on the shade or on the window's
      // X / Cancel / Keep my account / a field, whatever lies there.
      await button.scrollIntoViewIfNeeded();
      const box = (await button.boundingBox())!;
      await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
      const window = page.getByRole('dialog', { name: title });
      await page.waitForTimeout(150);
      await expect(window, opener).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(window).toHaveCount(0);
      // The second tap surely on the shade, within the first 600 ms (done inside the page).
      const quick = await page.evaluate(
        async ([name, y]) => {
          const frame = () => new Promise((done) => requestAnimationFrame(done));
          const opener = [
            ...document.querySelectorAll<HTMLButtonElement>('.profile-screen button'),
          ].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)!;
          const opened = performance.now();
          opener.click();
          await frame();
          const shade = document.querySelector<HTMLElement>('.modal-backdrop')!;
          const at = { bubbles: true, cancelable: true, clientX: 4, clientY: y };
          shade.dispatchEvent(new PointerEvent('pointerdown', at));
          shade.dispatchEvent(new MouseEvent('mousedown', { ...at, detail: 2 }));
          shade.dispatchEvent(new PointerEvent('pointerup', at));
          shade.dispatchEvent(new MouseEvent('mouseup', { ...at, detail: 2 }));
          shade.dispatchEvent(new MouseEvent('click', { ...at, detail: 2 }));
          return performance.now() - opened;
        },
        [opener, height - 4] as const,
      );
      expect(quick, opener).toBeLessThan(600);
      await page.waitForTimeout(100);
      await expect(window, opener).toBeVisible();
      // Later, a deliberate tap there closes.
      await page.waitForTimeout(SETTLE_WAIT_MS);
      await page.mouse.click(4, height - 4);
      await expect(window, opener).toHaveCount(0);
      await expect(button, opener).toBeFocused();
      await page.waitForTimeout(SETTLE_WAIT_MS);
    }
    expect(calls).toEqual([]);
  });
}

test('AC3/4/7 keyboard only: pencil, type, Enter saves, focus back on the pencil, "Saved."', async ({
  page,
}) => {
  const calls = await mockProfileApi(page);
  await page.setViewportSize({ width: 1366, height: 900 });
  await openProfile(page);
  await expect(page.getByRole('heading', { level: 2 })).toBeFocused();
  await page.keyboard.press('Tab'); // the bear (full screen, Peter's review)
  await expect(page.getByRole('button', { name: 'Show my bear big' })).toBeFocused();
  await page.keyboard.press('Tab'); // Dress your bear
  await expect(page.getByRole('button', { name: 'Dress your bear' })).toBeFocused();
  await page.keyboard.press('Tab');
  const pencil = page.getByRole('button', { name: 'Change nickname' });
  await expect(pencil).toBeFocused();
  // Visible focus ring on the borderless pencil.
  const ring = await pencil.evaluate((b) => {
    const s = getComputedStyle(b);
    return `${s.outlineStyle} ${s.outlineWidth}`;
  });
  expect(ring).toBe('solid 3px');
  await page.keyboard.press('Enter');
  const field = page.getByRole('dialog').getByLabel('Nickname');
  await expect(field).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Honey Star');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();
  await expect(pencil).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Hi, Honey Star!' })).toBeVisible();
  await expect(page.locator('.account-button')).toHaveAccessibleName('Your profile: Honey Star');
  expect(calls).toEqual([{ method: 'PATCH', path: '/api/me' }]);
  // Tab cycles inside the window: X, the content box, the field, Save, Cancel, back to X.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(pencil).toBeFocused();
});

test('on-screen keyboard: the window stays in the visible part and its buttons can be reached', async ({
  page,
}) => {
  // iPhone/iPad: the keyboard covers the page; only visualViewport shrinks.
  await page.addInitScript(() => {
    const real = window.visualViewport!;
    const fake = new EventTarget() as EventTarget & Record<string, number>;
    let height: number | null = null;
    for (const key of ['width', 'offsetLeft', 'offsetTop', 'pageLeft', 'pageTop', 'scale'])
      Object.defineProperty(fake, key, {
        get: () => (real as unknown as Record<string, number>)[key],
      });
    Object.defineProperty(fake, 'height', { get: () => height ?? real.height });
    Object.defineProperty(window, 'visualViewport', { get: () => fake });
    (window as unknown as { setKeyboard: (h: number | null) => void }).setKeyboard = (h) => {
      height = h;
      fake.dispatchEvent(new Event('resize'));
    };
  });
  await mockProfileApi(page);
  for (const [width, height, share] of [
    [390, 844, 0.5],
    [844, 390, 0.42],
    [820, 1180, 0.62],
    [884, 1004, 0.56],
  ] as const) {
    await page.setViewportSize({ width, height });
    await openProfile(page);
    for (const opener of ['Change password', 'Sign out'] as const) {
      await page.getByRole('button', { name: opener }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      const visible = Math.round(height * share);
      await page.evaluate(
        (h) => (window as unknown as { setKeyboard: (h: number | null) => void }).setKeyboard(h),
        visible,
      );
      await nextFrames(page);
      const where = `iPhone mode ${width}x${height} ${opener}`;
      const box = (await dialog.boundingBox())!;
      expect(box.y, where).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, where).toBeLessThanOrEqual(visible + 0.5);
      const last = dialog.locator('.profile-window-actions button').last();
      await last.scrollIntoViewIfNeeded();
      const lastBox = (await last.boundingBox())!;
      expect(lastBox.y + lastBox.height, where).toBeLessThanOrEqual(visible + 0.5);
      await page.evaluate(() =>
        (window as unknown as { setKeyboard: (h: number | null) => void }).setKeyboard(null),
      );
      // Android: the page itself shrinks.
      await page.setViewportSize({ width, height: visible });
      await nextFrames(page);
      const android = (await dialog.boundingBox())!;
      expect(android.y + android.height, `Android ${where}`).toBeLessThanOrEqual(visible + 0.5);
      await last.scrollIntoViewIfNeeded();
      await expect(last, `Android ${where}`).toBeInViewport({ ratio: 1 });
      await page.setViewportSize({ width, height });
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  }
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
});

test('AC7 Slovak pencil names and Áno/Nie', async ({ page }) => {
  await mockProfileApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openProfile(page, 'sk');
  for (const name of Object.values(SK_CHANGE_BUTTONS))
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  await expect(page.locator('.profile-row', { hasText: 'Rebríček' })).toContainText('Áno');
  for (const icon of await page.locator('.profile-screen svg.button-icon').all())
    await expect(icon).toHaveAttribute('aria-hidden', 'true');
});
