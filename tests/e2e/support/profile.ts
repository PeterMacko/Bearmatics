import { expect, type Page } from '@playwright/test';
import { ALL_DEVICES, DEVICE } from './devices';
import { setLanguage } from './language';
import { nextFrames } from './layout';

// SCRUM-281 profile e2e specs (profile-page, profile-windows, profile-bear, profile-grown-up): the
// mocked signed-in account (a 20-character nickname and a long email), opening the profile, and the
// fixed grown-up question.

export const NICK = 'Medvedíkzuzankamaxi1'; // 20 characters, one word: the hardest to wrap
export const EMAIL = 'verylongparentname.surname@example-family-domain.com';
export const DEVICES = ALL_DEVICES.filter(
  (d) => d !== DEVICE.phone369 && d !== DEVICE.foldableNarrow,
);
export const SK = {
  nickname: 'Zmeniť prezývku',
  email: 'Zmeniť e-mail',
  leaderboard: 'Zmeniť rebríček',
};

export type Calls = { method: string; path: string }[];

export async function mock(page: Page, kind: 'password' | 'google' = 'password') {
  const calls: Calls = [];
  let account = {
    kind,
    username: kind === 'password' ? 'kidusername12345678' : null,
    nickname: NICK,
    look: { fur: 1, background: 1, head: 2, neck: 2, eyes: 1 },
    email: kind === 'password' ? EMAIL : null,
    leaderboard: true,
  };
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (body: unknown) =>
      route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    if (request.method() !== 'GET') calls.push({ method: request.method(), path });
    if (path === '/api/me' && request.method() === 'PATCH') {
      account = { ...account, ...JSON.parse(request.postData() ?? '{}') };
      return json({ account });
    }
    if (path === '/api/me' && request.method() === 'DELETE') return json({ account: null });
    if (path === '/api/auth/signout') return json({ account: null });
    if (path === '/api/me') return json({ account });
    if (path === '/api/progress')
      return json({ points: 1234, streak: 365, frozen: false, today: true });
    return json({ available: false });
  });
  return calls;
}

export async function openProfile(page: Page, language: 'en' | 'sk' = 'en') {
  await page.goto('/');
  if (language === 'sk') await setLanguage(page, 'Slovenčina');
  await page.locator('.account-button').click();
  await expect(page.locator('.profile-screen')).toBeVisible();
  await nextFrames(page);
}
/** Math.random always 0: every grown-up question is 3³ + 11 = 38. */
export const stubRandom = (page: Page) =>
  page.addInitScript(() => {
    Math.random = () => 0;
  });
