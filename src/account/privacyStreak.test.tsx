import { describe, expect, it } from 'vitest';
import { copy } from '../i18n';

// SCRUM-468 (AC11): the streak no longer stores an unlock offer (SCRUM-467 removed it); the
// privacy text says what is stored now: the days in a row and the last such day.
describe('privacy text: streak', () => {
  it.each([
    [
      'en',
      'Streak: we store how many days in a row you finished a lesson and the date of the last such day. No calendar or history.',
      /offer|unlock/i,
    ],
    [
      'sk',
      'Séria: ukladáme, koľko dní za sebou dokončuješ lekciu, a dátum posledného takého dňa. Žiadny kalendár ani história.',
      /ponuk|odomkn/i,
    ],
  ] as const)('%s: streak days and the last day only, no offer date', (lang, text, offer) => {
    const privacy = copy[lang].account.privacy;
    expect(privacy).toContain(text);
    expect(privacy.filter((line) => offer.test(line))).toEqual([]);
  });
});
