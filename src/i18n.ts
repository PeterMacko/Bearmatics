import { accountCopy } from './i18n/account';
import { characterInfoCopy } from './i18n/characterInfo';
import { coursesCopy } from './i18n/courses';
import { duoCopy } from './i18n/duo';
import { englishCopy } from './i18n/english';
import { lessonCopy } from './i18n/lesson';
import { logicCopy } from './i18n/logic';
import { mathsCopy } from './i18n/maths';
import { menuTreeCopy } from './i18n/menuTree';
import { pointsCopy } from './i18n/points';
import { routesCopy } from './i18n/routes';
import { wordsearchCopy } from './i18n/wordsearch';

export type Language = 'en' | 'sk';

/** All copy, both languages. The parts live in src/i18n/ by feature (src/i18n.test.tsx checks
 * that both languages have the same keys). */
export const copy = {
  en: {
    ...lessonCopy.en,
    ...coursesCopy.en,
    ...mathsCopy.en,
    ...englishCopy.en,
    ...characterInfoCopy.en,
    ...logicCopy.en,
    ...duoCopy.en,
    ...wordsearchCopy.en,
    ...pointsCopy.en,
    ...accountCopy.en,
    ...routesCopy.en,
    ...menuTreeCopy.en,
  },
  sk: {
    ...lessonCopy.sk,
    ...coursesCopy.sk,
    ...mathsCopy.sk,
    ...englishCopy.sk,
    ...characterInfoCopy.sk,
    ...logicCopy.sk,
    ...duoCopy.sk,
    ...wordsearchCopy.sk,
    ...pointsCopy.sk,
    ...accountCopy.sk,
    ...routesCopy.sk,
    ...menuTreeCopy.sk,
  },
} as const;

/** Copy for one language. */
export type Copy = (typeof copy)[Language];

/** "1 point", "3 points" / "1 bod", "3 body", "5 bodov". */
export function pointsText(units: readonly string[], n: number): string {
  const word = n === 1 ? units[0] : n >= 2 && n <= 4 ? units[1] : units[2];
  return `${n} ${word}`;
}

export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));
