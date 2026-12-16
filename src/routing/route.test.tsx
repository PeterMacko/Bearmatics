import { describe, expect, it } from 'vitest';
import { copy, type Language } from '../i18n';
import { SUBJECTS, TOPICS, subjectOf, topicLevels } from '../menuTree';
import {
  format,
  isLessonKey,
  keptSearch,
  openable,
  parse,
  screenKey,
  title,
  type Route,
} from './route';

const LANGS: Language[] = ['en', 'sk'];

/** Where an address leads: the path of its route. */
const lands = (address: string) => {
  const url = new URL(address, 'https://bearmatics.test');
  return format(parse(url.pathname, url.search));
};

describe('screen addresses (SCRUM-380, SCRUM-403 menu tree)', () => {
  it('the address words are the tree ids (subjects maths, logic, memory, english)', () => {
    expect(SUBJECTS).toEqual(['maths', 'logic', 'memory', 'english']);
    expect(
      TOPICS.map((topic) => `${subjectOf(topic)}/${topic}:${topicLevels(topic).length}`),
    ).toEqual([
      'maths/small-maths:3',
      'maths/add-subtract:5',
      'maths/multiply-divide:2',
      'logic/honey-hunt:2',
      'logic/what-comes-next:3',
      'logic/word-search:3',
      'logic/number-trail:4',
      'memory/matching-pairs:3',
      'memory/pokemon-names:2',
      'english/words:3',
    ]);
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

  for (const language of LANGS) {
    for (const subject of SUBJECTS)
      it(`${language} ${subject}: the subject screen round-trips`, () => {
        const path = `/${language}/${subject}`;
        expect(parse(path)).toEqual({ language, screen: { name: 'subject', subject } });
        expect(format(parse(path))).toBe(path);
      });
    for (const topic of TOPICS)
      it(`${language} ${topic}: the menu, every level and every lesson round-trip`, () => {
        const menu = `/${language}/${subjectOf(topic)}/${topic}`;
        expect(parse(menu)).toEqual({ language, screen: { name: 'topic', topic } });
        expect(format(parse(menu))).toBe(menu);
        for (const level of topicLevels(topic)) {
          const chosen = `${menu}/${level}`;
          expect(parse(chosen)).toEqual({ language, screen: { name: 'topic', topic, level } });
          expect(format(parse(chosen))).toBe(chosen);
          const play = `${chosen}/play`;
          expect(parse(play)).toEqual({ language, screen: { name: 'lesson', topic, level } });
          expect(format(parse(play))).toBe(play);
          // A lesson address opens the level menu with that level chosen.
          expect(format(openable(parse(play)))).toBe(chosen);
        }
      });
  }

  it.each([
    // SCRUM-403: the old course addresses lead to the nearest valid screen.
    ['/en/logic/6', '/en/logic'],
    ['/en/logic/6/play', '/en/logic'],
    ['/en/maths/7', '/en/maths'],
    ['/sk/english/4', '/sk/english'],
    ['/en/word-search', '/en/'],
    ['/en/word-search/2', '/en/'],
    ['/en/small-maths', '/en/'],
    ['/sk/small-maths/3/play', '/sk/'],
    // A topic under another subject, an unknown topic or level.
    ['/en/maths/honey-hunt', '/en/maths'],
    ['/en/logic/matching-pairs/2', '/en/logic'],
    ['/en/english/pokemon-names', '/en/english'],
    ['/en/memory/words', '/en/memory'],
    ['/en/logic/chess', '/en/logic'],
    ['/sk/memory/pokemon-names/3', '/sk/memory/pokemon-names'],
    ['/en/logic/honey-hunt/3', '/en/logic/honey-hunt'],
    ['/en/logic/honey-hunt/0', '/en/logic/honey-hunt'],
    ['/en/logic/honey-hunt/02', '/en/logic/honey-hunt'],
    ['/en/logic/honey-hunt/-1', '/en/logic/honey-hunt'],
    ['/en/logic/honey-hunt/two', '/en/logic/honey-hunt'],
    ['/en/logic/honey-hunt/9/play', '/en/logic/honey-hunt'],
    ['/en/maths/multiply-divide/3', '/en/maths/multiply-divide'],
    ['/sk/english/words/4', '/sk/english/words'],
    // Slashes and extra parts.
    ['/en/logic/', '/en/logic'],
    ['/en/logic/honey-hunt/', '/en/logic/honey-hunt'],
    ['/en/logic/honey-hunt/2/', '/en/logic/honey-hunt/2'],
    ['/en/logic/honey-hunt/2/play/', '/en/logic/honey-hunt/2/play'],
    ['/en/logic/honey-hunt/2/extra', '/en/logic/honey-hunt/2'],
    ['/en/logic/honey-hunt/2/play/extra', '/en/logic/honey-hunt/2'],
    ['/en/logic//honey-hunt', '/en/logic'],
    ['/en/bear-picks/', '/en/bear-picks'],
    ['/en/bear-picks/extra', '/en/bear-picks'],
    ['/en/bear-picks/play/extra', '/en/bear-picks'],
    ['/en/sign-in/extra', '/en/sign-in'],
    ['/en/profile/', '/en/profile'],
    ['/en/games-for-two/extra', '/en/games-for-two'],
    ['/en/games-for-two/pexeso/1234', '/en/games-for-two/pexeso'],
    ['/en/chess', '/en/'],
    ['/en/Logic', '/en/'],
    ['/en/logic/Honey-hunt', '/en/logic'],
    ['/sk/xyz/1', '/sk/'],
    ['/en//logic', '/en/'],
    ['/xyz', '/en/'],
    ['/de/', '/en/'],
    ['/de/logic/honey-hunt', '/en/'],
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
    ['/en/logic/honey-hunt/2?lang=sk', '/sk/logic/honey-hunt/2'],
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
    expect(key('/en/logic/honey-hunt')).toBe(key('/sk/logic/honey-hunt/2'));
    expect(key('/en/logic/honey-hunt/2/play')).toBe(key('/sk/logic/honey-hunt/1/play'));
    expect(key('/en/logic/honey-hunt/2')).not.toBe(key('/en/logic/honey-hunt/2/play'));
    expect(key('/en/logic/honey-hunt')).not.toBe(key('/en/logic/what-comes-next'));
    expect(key('/en/logic')).toBe(key('/sk/logic'));
    expect(key('/en/logic')).not.toBe(key('/en/maths'));
    expect(key('/en/logic')).not.toBe(key('/en/logic/honey-hunt'));
    expect(key('/en/games-for-two')).not.toBe(key('/en/games-for-two/pexeso'));
    expect(isLessonKey(key('/en/logic/honey-hunt/2/play'))).toBe(true);
    expect(isLessonKey(key('/en/bear-picks/play'))).toBe(true);
    expect(isLessonKey(key('/en/bear-picks'))).toBe(false);
    expect(isLessonKey(key('/en/logic'))).toBe(false);
    expect(isLessonKey(null)).toBe(false);
  });

  it('opens Bear picks for its lesson address', () => {
    expect(format(openable(parse('/sk/bear-picks/play')))).toBe('/sk/bear-picks');
    expect(openable(parse('/en/logic/honey-hunt/2'))).toEqual(parse('/en/logic/honey-hunt/2'));
    expect(openable(parse('/en/logic'))).toEqual(parse('/en/logic'));
  });

  it('never puts anything but screen names, levels and the language in an address', () => {
    const allowed = new Set<string>([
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
      ...SUBJECTS,
      ...TOPICS,
    ]);
    const routes: Route[] = LANGS.flatMap((language) => [
      ...fixed.map(([, route]) => ({ ...route, language })),
      ...SUBJECTS.map((subject) => ({ language, screen: { name: 'subject', subject } }) as const),
      ...TOPICS.flatMap((topic) =>
        topicLevels(topic).flatMap((level) => [
          { language, screen: { name: 'topic', topic, level } } as const,
          { language, screen: { name: 'lesson', topic, level } } as const,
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
    expect(t('/en/logic', 'en')).toBe('Logic – Bearmatics');
    expect(t('/sk/logic', 'sk')).toBe('Logika – Bearmatics');
    expect(t('/en/memory', 'en')).toBe('Memory – Bearmatics');
    expect(t('/sk/memory', 'sk')).toBe('Pamäť – Bearmatics');
    expect(t('/en/maths', 'en')).toBe('Maths – Bearmatics');
    expect(t('/sk/english', 'sk')).toBe('Angličtina – Bearmatics');
    expect(t('/en/logic/word-search/2', 'en')).toBe('Word search, level 2 – Bearmatics');
    expect(t('/sk/logic/word-search/2', 'sk')).toBe('Osemsmerovka, úroveň 2 – Bearmatics');
    expect(t('/en/logic/word-search/2/play', 'en')).toBe('Word search, level 2 – Bearmatics');
    expect(t('/sk/logic/word-search', 'sk')).toBe('Osemsmerovka – Bearmatics');
    expect(t('/en/logic/honey-hunt', 'en')).toBe('Honey hunt – Bearmatics');
    expect(t('/sk/maths/small-maths/2', 'sk')).toBe('Malá matematika, úroveň 2 – Bearmatics');
    expect(t('/en/maths/multiply-divide/2', 'en')).toBe('Multiply & divide, level 2 – Bearmatics');
    expect(t('/en/memory/matching-pairs/3', 'en')).toBe('Matching pairs, level 3 – Bearmatics');
    expect(t('/sk/memory/pokemon-names', 'sk')).toBe('Mená Pokémonov – Bearmatics');
    expect(t('/en/english/words/3', 'en')).toBe('Words, level 3 – Bearmatics');
    expect(t('/en/bear-picks', 'en')).toBe('Bear picks a game – Bearmatics');
    expect(t('/sk/bear-picks/play', 'sk')).toBe('Medveď vyberie hru – Bearmatics');
    expect(t('/en/sign-in', 'en')).toBe('Sign in – Bearmatics');
    expect(t('/sk/sign-up', 'sk')).toBe('Nový účet – Bearmatics');
    expect(t('/en/profile', 'en')).toBe('Your profile – Bearmatics');
    expect(t('/sk/profile', 'sk')).toBe('Tvoj profil – Bearmatics');
    expect(t('/en/privacy', 'en')).toBe('What we store – Bearmatics');
    expect(t('/sk/games-for-two', 'sk')).toBe('Hry s kamarátmi – Bearmatics');
    expect(t('/en/games-for-two/pexeso', 'en')).toBe('Matching pairs with friends – Bearmatics');
  });

  it('follows the app language, not the address language', () => {
    expect(t('/en/logic/honey-hunt/2', 'sk')).toBe('Cesta k medu, úroveň 2 – Bearmatics');
    expect(t('/en/memory', 'sk')).toBe('Pamäť – Bearmatics');
  });
});
