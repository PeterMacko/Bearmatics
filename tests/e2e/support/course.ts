import { expect, type Page } from '@playwright/test';

/** SCRUM-403: the subjects on Home and the topics of each (address words = class suffixes). */
export type Subject = 'maths' | 'logic' | 'memory' | 'english';
export type Topic =
  | 'small-maths'
  | 'add-subtract'
  | 'multiply-divide'
  | 'honey-hunt'
  | 'what-comes-next'
  | 'word-search'
  | 'number-trail'
  | 'matching-pairs'
  | 'pokemon-names'
  | 'words';

export const SUBJECT_OF: Record<Topic, Subject> = {
  'small-maths': 'maths',
  'add-subtract': 'maths',
  'multiply-divide': 'maths',
  'honey-hunt': 'logic',
  'what-comes-next': 'logic',
  'word-search': 'logic',
  'number-trail': 'logic',
  'matching-pairs': 'memory',
  'pokemon-names': 'memory',
  words: 'english',
};

/**
 * Home → a subject's screen. The card is pressed with the keyboard (Enter): Home ignores pointer
 * taps right after a screen change (the rest of a double tap, QA321-06), e.g. just after Back.
 */
export async function openSubject(page: Page, subject: Subject) {
  const card = page.locator(`.subject-${subject}`);
  await card.focus();
  await card.press('Enter');
  await expect(page.locator('.subject-choice')).toBeVisible();
}

/**
 * Home → the topic's subject → the topic's level menu. The topic card is pressed with the
 * keyboard (Enter, click detail 0): a pointer tap within 600 ms of the subject tap would be
 * taken as the rest of a double tap (the subject screen's guard).
 */
export async function openTopic(page: Page, topic: Topic) {
  await openSubject(page, SUBJECT_OF[topic]);
  const card = page.locator(`.topic-${topic}`);
  await card.focus();
  await card.press('Enter');
  await expect(page.locator('.selection .start-button')).toBeVisible();
}

/** Maths tests start by opening Maths → Add & subtract (today's Maths levels 1-5). */
export async function openMathematics(page: Page) {
  await openTopic(page, 'add-subtract');
  await expect(page.locator('input[name="level"]').first()).toBeAttached();
}

/** Maths → Multiply & divide (today's Maths levels 6-7, shown as levels 1-2). */
export async function openMultiplyDivide(page: Page) {
  await openTopic(page, 'multiply-divide');
}

/** Small maths (SCRUM-141): the picture counting level, shown as Level 1 (engine level 0). */
export async function openSmallMaths(page: Page) {
  await openTopic(page, 'small-maths');
  await expect(page.locator('input[name="level"]').first()).toBeAttached();
}

/**
 * Today's Maths level 1-7 (SCRUM-403: Add & subtract 1-5, Multiply & divide 1-2): opens its
 * topic and taps its level row.
 */
export async function openMathsLevel(page: Page, level: number) {
  await openTopic(page, level <= 5 ? 'add-subtract' : 'multiply-divide');
  await page.locator(`.level-option.level-${level <= 5 ? level : level - 5}`).click();
}

/** From a topic's level menu back to Home: the bar's Back twice (subject, then Home). */
export async function backHome(page: Page) {
  await page.locator('.app-bar .back-button').click();
  await expect(page.locator('.subject-choice')).toBeVisible();
  await page.locator('.app-bar .back-button').click();
  await expect(page.locator('.course-choice')).toBeVisible();
}
