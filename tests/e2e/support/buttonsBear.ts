import { expect, type Page } from '@playwright/test';
import { type Device } from './devices';
import { answerFor, fillAnswer } from './maths';
import { mockAccount, mockLessonApi } from './mockApi';

// SCRUM-172 e2e specs (buttons, bear-tap): the texts in English and Slovak, opening the app on a
// device, a maths or English lesson, the signed-in mock with a frozen streak, page scroll, 200%
// text and the English failure message.

export const COPY = {
  en: {
    maths: 'Maths',
    english: 'English',
    again: 'Play again',
    back: 'Choose level',
    stay: 'Keep practising',
    leave: 'Choose a new trail',
    tryAgain: 'Try again',
    wordFailed: 'The word could not play.',
    unlock: 'Unlock',
    noThanks: 'No thanks',
    yes: 'Yes',
    offerBack: 'Back',
    offer: 'Frozen streak',
    board: /^Leaderboard, /,
    bubble: 'Grrr!',
  },
  sk: {
    maths: 'Matematika',
    english: 'Angličtina',
    again: 'Hrať znova',
    back: 'Vybrať úroveň',
    stay: 'Pokračovať v počítaní',
    leave: 'Vybrať novú cestu',
    tryAgain: 'Skúsiť znova',
    wordFailed: 'Slovo sa nepodarilo prehrať.',
    unlock: 'Odomknúť',
    noThanks: 'Nie, ďakujem',
    yes: 'Áno',
    offerBack: 'Späť',
    offer: 'Zamrznutá séria',
    board: /^Rebríček, /,
    bubble: 'Brum brum!',
  },
} as const;
export type Lang = keyof typeof COPY;

export async function open(page: Page, device: Device, lang: Lang) {
  await page.setViewportSize({ width: device.width, height: device.height });
  await page.goto('/');
  if (lang === 'sk') {
    await page.locator('.settings-button').click();
    await page.getByRole('button', { name: 'Slovenčina' }).click();
    await page.keyboard.press('Escape');
  }
}

/** 5 exercises, tapped on its visible pill (Firefox reports the 1 px radio as covered by it). */
export async function pickFive(page: Page) {
  await page.locator('.session-options label').first().click();
  await expect(page.locator('.session-options input').first()).toBeChecked();
}

export async function startMaths(page: Page, lang: Lang) {
  await page.getByRole('button', { name: COPY[lang].maths, exact: true }).click();
  await pickFive(page);
  await page.locator('.start-button').click();
  await expect(page.locator('.equation')).toBeVisible();
}

/** Starts an English lesson: the Level 3 write lesson, or the word-choice lesson. */
export async function startEnglish(page: Page, lang: Lang, write: boolean) {
  await page.getByRole('button', { name: COPY[lang].english, exact: true }).click();
  if (write) await page.getByRole('radio', { name: /^(Level|Úroveň) 3 / }).click();
  await page.locator('.start-button').click();
  await expect(page.locator(write ? '.write-input' : '.word-option').first()).toBeVisible();
}

export async function finishLesson(page: Page) {
  for (let i = 0; i < 5; i++) {
    await fillAnswer(page, String(await answerFor(page)));
    await page.locator('.answer-button').first().click();
    await page.locator('.answer-button').first().click();
  }
  await expect(page.locator('.summary')).toBeVisible();
}

export const pageScroll = (page: Page) =>
  page.evaluate(() => ({
    y: document.documentElement.scrollHeight - document.documentElement.clientHeight,
    x: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));

/** Signed in with a frozen streak: finishing a lesson offers the unlock; the leaderboard fails. */
export async function signedIn(page: Page) {
  const view = { points: 135, streak: 12, frozen: true, today: false };
  await mockLessonApi(page, {
    account: mockAccount('Brave Cub', { leaderboard: true }),
    progress: view,
    lessonId: 'a'.repeat(32),
    lessonStatus: 201,
    finish: { ...view, points: 140, added: 5, offer: { streak: 12, missed: 2, cost: 14 } },
    leaderboard: { status: 500, body: { error: 'offline' } },
  });
}

/** 200% text, set after the document exists (an init script is a no-op in Chromium). */
export const bigText = (page: Page) =>
  page.addStyleTag({ content: 'html { font-size: 200% !important; }' });

/** The failure message is drawn (not only kept for screen readers). */
export const messageShown = (page: Page) =>
  page.locator('.play-error > span').evaluate((el) => {
    const box = el.getBoundingClientRect();
    return box.width > 2 && box.height > 2;
  });
