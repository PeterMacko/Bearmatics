import { expect, type Page } from '@playwright/test';

// SCRUM-218 About page e2e specs (about, about-layout): the page texts in both languages and the
// check that the About page (not the app) is shown.

export const COPY = {
  en: {
    title: 'About Bearmatics',
    headings: [
      'H1 About Bearmatics',
      'H2 Courses',
      'H2 How a lesson works',
      'H2 Signing in (optional)',
      'H2 Your data',
      'H3 What we store',
    ],
    settingsItem: 'About Bearmatics',
    appSettings: 'Settings',
  },
  sk: {
    title: 'O aplikácii Bearmatics',
    headings: [
      'H1 O aplikácii Bearmatics',
      'H2 Kurzy',
      'H2 Ako prebieha lekcia',
      'H2 Prihlásenie (nepovinné)',
      'H2 Vaše údaje',
      'H3 Čo ukladáme',
    ],
    settingsItem: 'O aplikácii',
    appSettings: 'Nastavenia',
  },
} as const;
export type Lang = keyof typeof COPY;
export const LANGS = ['en', 'sk'] as const;

export async function expectAboutPage(page: Page, lang: Lang, path: string) {
  await expect(page).toHaveURL(path);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(COPY[lang].title);
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  await expect(page).toHaveTitle(COPY[lang].title);
  // No app around it: no app bar, no lesson controls.
  await expect(page.locator('.app-bar, .app-shell')).toHaveCount(0);
}
