import { expect, test } from '@playwright/test';
import { backHome, openTopic } from '../e2e/support/course';
import { createAccount, uniqueName } from '../e2e/support/account';
import { checkMenus } from '../e2e/support/levelAges';

// SCRUM-308 signed in: the age badge next to the multiplier signs (1/2, 1/4, star) on every
// level menu at the narrowest and the enlarged-text phones, EN/SK. Same check as the signed-out
// spec (tests/e2e/level-ages.spec.ts): no overlap, and the menu is unchanged without the badges.
// SCRUM-403: 9 topic menus per language; one test per window size keeps each short under
// full-suite load (references: macs4-runner, split instead of a longer timeout).

test.setTimeout(150_000);

for (const [width, height, zoom] of [
  [320, 568, 1],
  [390, 844, 1],
  [1366, 900, 1],
  [320, 568, 2],
] as const)
  test(`signed in: age badges and multiplier signs side by side on every level menu, ${width}x${height}@${zoom}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?lang=en');
    await createAccount(page, uniqueName('ages'));
    const user = await page.evaluate(
      async () => (await (await fetch('/api/me')).json()).account.username as string,
    );
    // Today's plays on this device: 1/2 and 1/4 on Small maths, Add & subtract and Words 1-2.
    await page.evaluate((username) => {
      const day = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Bratislava',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
      const counts = {
        'small-maths:1': 2,
        'small-maths:2': 4,
        'add-subtract:1': 2,
        'add-subtract:2': 4,
      };
      localStorage.setItem(
        'bearmatics-plays',
        JSON.stringify({
          [`password:${username}`]: { day, counts: { ...counts, 'words:1': 2, 'words:2': 4 } },
        }),
      );
    }, user);
    await page.setViewportSize({ width, height });
    for (const lang of ['en', 'sk']) {
      await page.goto(`/?lang=${lang}`);
      await page.locator('.course-option').first().waitFor();
      if (zoom === 2) await page.addStyleTag({ content: 'html{font-size:200% !important}' });
      // Main's Maths menu showed 1/2, 1/4 and the stars on levels 4-7: now Add & subtract 1/2,
      // 1/4, ★ on 4-5, and Multiply & divide ★ on 1-2.
      await openTopic(page, 'add-subtract');
      await expect(page.locator('.level-option .next-play')).toHaveText(['1/2', '1/4', '★', '★']);
      await backHome(page);
      await openTopic(page, 'multiply-divide');
      await expect(page.locator('.level-option .next-play')).toHaveText(['★', '★']);
      await backHome(page);
      await checkMenus(page, `signed in ${lang} ${width}x${height}@${zoom}`);
    }
  });
