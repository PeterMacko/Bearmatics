// SCRUM-464 POC copy (EN + SK). The app slices move the agreed texts into src/i18n/points.ts.
import { pointsText } from '../../../i18n';
import { nextTierDay } from '../tier';

export type PocLanguage = 'en' | 'sk';
/** today = a lesson counted today (normal), waiting = not yet today (faded), frozen. */
export type PocState = 'today' | 'waiting' | 'frozen';

const DAY_UNITS = { en: ['day', 'days', 'days'], sk: ['deň', 'dni', 'dní'] } as const;
const POINT_UNITS = { en: ['point', 'points', 'points'], sk: ['bod', 'body', 'bodov'] } as const;

export const pocCopy = {
  en: {
    title: 'Your streak',
    close: 'Close streak',
    inRow: (d: number) => `${pointsText(DAY_UNITS.en, d)} in a row.`,
    toNextJar: (n: number) =>
      `${pointsText(DAY_UNITS.en, n).replace(/^(\d+)/, '$1 more')} to the next jar!`,
    toHive: (n: number) =>
      `${pointsText(DAY_UNITS.en, n).replace(/^(\d+)/, '$1 more')} to the beehive!`,
    hiveFull: 'Your hive is full!',
    frozen: 'Finish a lesson to warm up your honey.',
    waiting: 'Finish a lesson today to keep it.',
    none: 'No streak yet. Finish a lesson to start filling your jar!',
    milestone: (d: number) => `${pointsText(DAY_UNITS.en, d)} in a row!`,
    warmed: (n: number) => `Honey warmed up! −${pointsText(POINT_UNITS.en, n)}`,
    label: (d: number) => `Streak ${pointsText(DAY_UNITS.en, d)}`,
  },
  sk: {
    title: 'Tvoja séria',
    close: 'Zavrieť sériu',
    inRow: (d: number) => `${pointsText(DAY_UNITS.sk, d)} za sebou.`,
    toNextJar: (n: number) => `Ešte ${pointsText(DAY_UNITS.sk, n)} do ďalšieho pohára!`,
    toHive: (n: number) => `Ešte ${pointsText(DAY_UNITS.sk, n)} do úľa!`,
    hiveFull: 'Tvoj úľ je plný!',
    frozen: 'Dokonči lekciu a zohreješ med.',
    waiting: 'Dokonči dnes lekciu a udržíš ju.',
    none: 'Zatiaľ bez série. Dokonči lekciu a začni plniť svoj pohár!',
    milestone: (d: number) => `${pointsText(DAY_UNITS.sk, d)} za sebou!`,
    warmed: (n: number) => `Med je zohriaty! −${pointsText(POINT_UNITS.sk, n)}`,
    label: (d: number) => `Séria ${pointsText(DAY_UNITS.sk, d)}`,
  },
} as const;

/** The streak window's text lines (decision 6) for a streak, state and language. */
export function windowLines(days: number, state: PocState, language: PocLanguage): string[] {
  const t = pocCopy[language];
  if (days < 1) return [t.none];
  if (state === 'frozen') return [t.inRow(days), t.frozen];
  const next = nextTierDay(days);
  const way =
    next === null ? t.hiveFull : next === 120 ? t.toHive(next - days) : t.toNextJar(next - days);
  return state === 'waiting' ? [t.inRow(days), way, t.waiting] : [t.inRow(days), way];
}
