import { expect, test, type Page } from '@playwright/test';
import { DEVICE, PROFILE_DEVICES } from './support/devices';
import { nextFrames } from './support/layout';
import { mockProfileApi, openProfile } from './support/profile';

// SCRUM-281: the tidier profile page (bear beside the greeting, rows with pencils) on the defined
// devices, with mocked server answers (AC 1, 2, 7, 10). The windows, the full-screen bear and the
// grown-up question are in the other profile-*.spec.ts files.

/** Profile layout numbers: page/sideways scroll, greeting vs bear, rows, pencils, targets. */
const profileLayout = (page: Page) =>
  page.evaluate(() => {
    const doc = document.documentElement;
    const textRects = (el: Element) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return [...range.getClientRects()].filter((r) => r.width > 0);
    };
    const bear = document.querySelector('.profile-bear')!.getBoundingClientRect();
    const headingText = [...document.querySelectorAll('.profile-top .menu-heading > *')].flatMap(
      textRects,
    );
    const textRight = Math.max(...headingText.map((r) => r.right));
    const textBottom = Math.max(...headingText.map((r) => r.bottom));
    const overlap = headingText.some(
      (r) =>
        r.right > bear.left + 0.5 &&
        r.left < bear.right - 0.5 &&
        r.bottom > bear.top + 0.5 &&
        r.top < bear.bottom - 0.5,
    );
    const rows = [...document.querySelectorAll<HTMLElement>('.profile-row')];
    const rowOverflow = Math.max(...rows.map((row) => row.scrollWidth - row.clientWidth));
    const pencils = [...document.querySelectorAll<HTMLElement>('.profile-edit')].map((b) => {
      const style = getComputedStyle(b);
      return {
        w: b.offsetWidth,
        h: b.offsetHeight,
        border: style.borderTopWidth,
        background: style.backgroundColor,
      };
    });
    const targets = [...document.querySelectorAll<HTMLElement>('.profile-screen button')].map((b) =>
      Math.min(b.offsetWidth, b.offsetHeight),
    );
    return {
      pageScroll: doc.scrollHeight - doc.clientHeight,
      side: doc.scrollWidth - doc.clientWidth,
      besideGreeting: bear.left >= textRight - 0.5 && bear.top < textBottom,
      overlap,
      rowOverflow,
      pencils,
      smallest: Math.min(...targets),
    };
  });

for (const language of ['en', 'sk'] as const) {
  test(`AC1/2/7/10 ${language}: greeting left, bear right; rows wrap; 48 px borderless pencils on every defined device`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await mockProfileApi(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await openProfile(page, language);
    for (const device of PROFILE_DEVICES) {
      await page.setViewportSize({ width: device.width, height: device.height });
      await nextFrames(page);
      const m = await profileLayout(page);
      const where = `${device.name} ${device.width}x${device.height} ${language}`;
      test.info().annotations.push({
        type: 'fit',
        description: JSON.stringify({ where, ...m, pencils: undefined }),
      });
      expect(m.side, `${where} sideways scroll`).toBeLessThanOrEqual(0);
      expect(m.overlap, `${where} greeting overlaps the bear`).toBe(false);
      expect(m.besideGreeting, `${where} bear beside the greeting`).toBe(true);
      expect(m.rowOverflow, `${where} a row is wider than the page`).toBeLessThanOrEqual(0);
      expect(m.pencils, where).toHaveLength(3);
      for (const pencil of m.pencils) {
        expect(pencil, where).toEqual({
          w: 48,
          h: 48,
          border: '0px',
          background: 'rgba(0, 0, 0, 0)',
        });
      }
      expect(m.smallest, `${where} smallest target`).toBeGreaterThanOrEqual(44);
    }
  });

  for (const device of [DEVICE.phone, DEVICE.smallPhone]) {
    test(`AC1 200% text ${device.width}x${device.height} ${language}: no sideways scroll, no overlap`, async ({
      page,
    }) => {
      await mockProfileApi(page);
      await page.setViewportSize({ width: device.width, height: device.height });
      await openProfile(page, language);
      await page.addStyleTag({ content: 'html{font-size:200% !important}' });
      await nextFrames(page);
      const m = await profileLayout(page);
      test.info().annotations.push({
        type: 'fit',
        description: JSON.stringify({
          where: `${device.width}x${device.height} 200% ${language}`,
          ...m,
          pencils: undefined,
        }),
      });
      expect(m.side).toBeLessThanOrEqual(0);
      expect(m.overlap).toBe(false);
      expect(m.rowOverflow).toBeLessThanOrEqual(0);
    });
  }
}

test('AC2: Google account: no Email row, no Change password', async ({ page }) => {
  await mockProfileApi(page, 'google');
  await page.setViewportSize({ width: 390, height: 844 });
  await openProfile(page);
  await expect(page.locator('.profile-row dt')).toHaveText(['Nickname', 'Leaderboard']);
  await expect(page.getByRole('button', { name: 'Change password' })).toHaveCount(0);
  await expect(page.getByText('Signed in with Google')).toBeVisible();
});
