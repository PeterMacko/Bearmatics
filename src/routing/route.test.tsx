import { describe, expect, it } from 'vitest';
import type { Course } from '../courses';
import { copy, type Language } from '../i18n';
import {
  COURSE_LEVELS,
  COURSE_SLUGS,
  format,
  isLessonKey,
  keptSearch,
  openable,
  parse,
  screenKey,
  title,
  type Route,
} from './route';

const COURSES = Object.keys(COURSE_SLUGS) as Course[];
const LANGS: Language[] = ['en', 'sk'];

/** Where an address leads: the path of its route. */
const lands = (address: string) => {
  const url = new URL(address, 'https://bearmatics.test');
  return format(parse(url.pathname, url.search));
};

describe('screen addresses (SCRUM-380)', () => {
  it('knows every level each course menu shows on main', () => {
    expect(COURSE_LEVELS).toEqual({
      small: [1, 2, 3],
      math: [1, 2, 3, 4, 5, 6, 7],
      logic: [1, 2, 3, 4, 5, 6, 7, 8],
      english: [1, 2, 3, 4, 5],
      wordsearch: [1, 2, 3],
    });
  });

  const fixed: [string, Route][] = [
    ['/en/', { language: 'en', screen: { name: 'home' } }],
    ['/sk/', { language: 'sk', screen: { name: 'home' } }],
    ['/en/bear-picks', { language: 'en', screen: { name: 'bear-picks' } }],
    ['/sk/bear-picks/play', { language: 'sk', screen: { name: 'bear-picks-play' } }],
    ['/en/sign-in', { language: 'en', screen: { name: 'sign-in' } }],
    ['/sk/sign-up', { language: 'sk', screen: { name: 'sign-up' } }],
    ['/en/profile', { language: 'en', screen: { name: 'profile' } }],
    ['/sk/privacy', { language: 'sk', screen: { name: 'privacy' } }],
    ['/en/games-for-two', { language: 'en', screen: { name: 'games-for-two' } }],
    ['/sk/games-for-two/pexeso', { language: 'sk', screen: { name: 'pexeso' } }],
  ];
  it.each(fixed)('%s opens its screen and round-trips', (path, route) => {
    expect(parse(path)).toEqual(route);
    expect(format(route)).toBe(path);
  });

  for (const language of LANGS)
    for (const course of COURSES) {
      const slug = COURSE_SLUGS[course];
      it(`${language} ${course}: the menu, every level and every lesson round-trip`, () => {
        const menu = `/${language}/${slug}`;
        expect(parse(menu)).toEqual({ language, screen: { name: 'course', course } });
        expect(format(parse(menu))).toBe(menu);
        for (const level of COURSE_LEVELS[course]) {
          const chosen = `${menu}/${level}`;
          expect(parse(chosen)).toEqual({ language, screen: { name: 'course', course, level } });
          expect(format(parse(chosen))).toBe(chosen);
          const play = `${chosen}/play`;
          expect(parse(play)).toEqual({ language, screen: { name: 'lesson', course, level } });
          expect(format(parse(play))).toBe(play);
          // A lesson address opens the level menu with that level chosen.
          expect(format(openable(parse(play)))).toBe(chosen);
        }
      });
    }

  it.each([
    ['/en/logic/99', '/en/logic'],
    ['/en/logic/0', '/en/logic'],
    ['/en/logic/9', '/en/logic'],
    ['/en/logic/06', '/en/logic'],
    ['/en/logic/-1', '/en/logic'],
    ['/en/logic/six', '/en/logic'],
    ['/en/logic/99/play', '/en/logic'],
    ['/en/small-maths/4', '/en/small-maths'],
    ['/en/maths/8', '/en/maths'],
    ['/sk/english/6', '/sk/english'],
    ['/sk/word-search/4', '/sk/word-search'],
    ['/en/logic/', '/en/logic'],
    ['/en/logic/6/', '/en/logic/6'],
    ['/en/logic/6/play/', '/en/logic/6/play'],
    ['/en/logic/6/extra', '/en/logic/6'],
    ['/en/logic/6/play/extra', '/en/logic/6'],
    ['/en/bear-picks/', '/en/bear-picks'],
    ['/en/bear-picks/extra', '/en/bear-picks'],
    ['/en/bear-picks/play/extra', '/en/bear-picks'],
    ['/en/sign-in/extra', '/en/sign-in'],
    ['/en/profile/', '/en/profile'],
    ['/en/games-for-two/extra', '/en/games-for-two'],
    ['/en/games-for-two/pexeso/1234', '/en/games-for-two/pexeso'],
    ['/en/chess', '/en/'],
    ['/en/Logic', '/en/'],
    ['/sk/xyz/1', '/sk/'],
    ['/en//logic', '/en/'],
    ['/xyz', '/en/'],
    ['/de/', '/en/'],
    ['/de/logic/6', '/en/'],
    ['/EN/logic', '/en/'],
    ['/', '/en/'],
    ['/en', '/en/'],
    ['/sk', '/sk/'],
    ['/index.html', '/en/'],
  ])('wrong address %s opens the nearest valid screen %s', (address, path) => {
    expect(lands(address)).toBe(path);
  });

  it.each([
    ['/?lang=sk', '/sk/'],
    ['/?lang=en', '/en/'],
    ['/?lang=de', '/en/'],
    ['/?lang=SK', '/en/'],
    ['/en/logic/6?lang=sk', '/sk/logic/6'],
    ['/sk/?lang=en', '/en/'],
  ])('%s keeps the About page start language working: %s', (address, path) => {
    expect(lands(address)).toBe(path);
  });

  it.each([
    ['?lang=sk', ''],
    ['?lang=en&rooms=ws%3A%2F%2F127.0.0.1%3A8790', '?rooms=ws%3A%2F%2F127.0.0.1%3A8790'],
    // QA383-03: the app's own params go whatever their value; params the app does not read go.
    ['?x=1&lang=sk&lang=en', ''],
    ['?lang=de', ''],
    ['?lang=xx', ''],
    ['?lang=', ''],
    ['?account=', ''],
    ['?account=whatever&rooms=x', '?rooms=x'],
    ['?utm_source=mail&x=1', ''],
    ['?rooms=x', '?rooms=x'],
    ['', ''],
  ])('the query %s keeps %s on the app addresses', (search, kept) => {
    expect(keptSearch(search)).toBe(kept);
  });

  it('keys the screen without language or menu level', () => {
    const key = (path: string) => screenKey(parse(path));
    expect(key('/en/logic')).toBe(key('/sk/logic/6'));
    expect(key('/en/logic/6/play')).toBe(key('/sk/logic/3/play'));
    expect(key('/en/logic/6')).not.toBe(key('/en/logic/6/play'));
    expect(key('/en/logic')).not.toBe(key('/en/maths'));
    expect(key('/en/games-for-two')).not.toBe(key('/en/games-for-two/pexeso'));
    expect(isLessonKey(key('/en/logic/6/play'))).toBe(true);
    expect(isLessonKey(key('/en/bear-picks/play'))).toBe(true);
    expect(isLessonKey(key('/en/bear-picks'))).toBe(false);
    expect(isLessonKey(null)).toBe(false);
  });

  it('opens Bear picks for its lesson address', () => {
    expect(format(openable(parse('/sk/bear-picks/play')))).toBe('/sk/bear-picks');
    expect(openable(parse('/en/logic/6'))).toEqual(parse('/en/logic/6'));
  });

  it('never puts anything but screen names, levels and the language in an address', () => {
    const allowed = new Set([
      'en',
      'sk',
      'play',
      'bear-picks',
      'sign-in',
      'sign-up',
      'profile',
      'privacy',
      'games-for-two',
      'pexeso',
      ...Object.values(COURSE_SLUGS),
    ]);
    const routes: Route[] = LANGS.flatMap((language) => [
      ...fixed.map(([, route]) => ({ ...route, language })),
      ...COURSES.flatMap((course) =>
        COURSE_LEVELS[course].flatMap((level) => [
          { language, screen: { name: 'course', course, level } } as const,
          { language, screen: { name: 'lesson', course, level } } as const,
        ]),
      ),
    ]);
    for (const route of routes)
      for (const part of format(route).split('/').filter(Boolean))
        expect(allowed.has(part) || /^[1-9]$/.test(part)).toBe(true);
  });
});

describe('page titles', () => {
  const t = (path: string, language: Language) => title(parse(path), copy[language]);
  it('names each screen in the current language', () => {
    expect(t('/en/', 'en')).toBe('Bearmatics');
    expect(t('/sk/', 'sk')).toBe('Bearmatics');
    expect(t('/en/logic/6', 'en')).toBe('Logic, level 6 – Bearmatics');
    expect(t('/sk/logic/6', 'sk')).toBe('Logika, úroveň 6 – Bearmatics');
    expect(t('/en/logic/6/play', 'en')).toBe('Logic, level 6 – Bearmatics');
    expect(t('/en/logic', 'en')).toBe('Logic – Bearmatics');
    expect(t('/sk/small-maths/2', 'sk')).toBe('Malá matematika, úroveň 2 – Bearmatics');
    expect(t('/en/maths/7', 'en')).toBe('Maths, level 7 – Bearmatics');
    expect(t('/en/english/3', 'en')).toBe('English, level 3 – Bearmatics');
    expect(t('/sk/word-search', 'sk')).toBe('Osemsmerovka – Bearmatics');
    expect(t('/en/bear-picks', 'en')).toBe('Bear picks a game – Bearmatics');
    expect(t('/sk/bear-picks/play', 'sk')).toBe('Medveď vyberie hru – Bearmatics');
    expect(t('/en/sign-in', 'en')).toBe('Sign in – Bearmatics');
    expect(t('/sk/sign-up', 'sk')).toBe('Nový účet – Bearmatics');
    expect(t('/en/profile', 'en')).toBe('Your profile – Bearmatics');
    expect(t('/sk/profile', 'sk')).toBe('Tvoj profil – Bearmatics');
    expect(t('/en/privacy', 'en')).toBe('What we store – Bearmatics');
    expect(t('/sk/games-for-two', 'sk')).toBe('Hry pre dvoch – Bearmatics');
    expect(t('/en/games-for-two/pexeso', 'en')).toBe('Matching pairs with a friend – Bearmatics');
  });

  it('follows the app language, not the address language', () => {
    expect(t('/en/logic/6', 'sk')).toBe('Logika, úroveň 6 – Bearmatics');
  });
});
