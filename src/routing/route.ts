// SCRUM-377 (SCRUM-380): the web address of every screen. Pure functions only: the address model
// (parse, format, the screen key the history entries carry, the page title). The browser history
// itself is useScreenHistory's; App's screens are mapped to routes in useScreenRoutes.
//
// Addresses are English words in both languages, language first:
//   /en/  /sk/                                  Home
//   /en/logic  /en/logic/6                      course menu (a level chosen)
//   /en/logic/6/play                            a lesson and its summary
//   /en/bear-picks  /en/bear-picks/play         Bear picks a game, its lesson
//   /en/sign-in /en/sign-up /en/profile /en/privacy
//   /en/games-for-two  /en/games-for-two/pexeso (every Pexeso-with-a-friend screen)
// An address holds only the screen, its level and the language: never anything about the child.
import { MATH_LEVELS, SMALL_MATH_LEVELS, type Course } from '../courses';
import { ENGLISH_LEVELS } from '../english/levels';
import { fill, type Copy, type Language } from '../i18n';
import { LOGIC_MENU_LEVELS } from '../logic/levels';
import { SEARCH_LEVELS } from '../wordsearch/grid';

export type AccountRoute = 'sign-in' | 'sign-up' | 'profile' | 'privacy';

/** A screen that has an address. `level` is the number the child sees in the menu. */
export type Screen =
  | Readonly<{ name: 'home' }>
  | Readonly<{ name: 'course'; course: Course; level?: number }>
  | Readonly<{ name: 'lesson'; course: Course; level: number }>
  | Readonly<{ name: 'bear-picks' }>
  | Readonly<{ name: 'bear-picks-play' }>
  | Readonly<{ name: AccountRoute }>
  | Readonly<{ name: 'games-for-two' }>
  | Readonly<{ name: 'pexeso' }>;

export type Route = Readonly<{ language: Language; screen: Screen }>;

export const LANGUAGES: readonly Language[] = ['en', 'sk'];

/** Each course's address word. */
export const COURSE_SLUGS: Readonly<Record<Course, string>> = {
  small: 'small-maths',
  math: 'maths',
  logic: 'logic',
  english: 'english',
  wordsearch: 'word-search',
};

/** The level numbers each course's menu shows (Small maths 1-3 are engine levels 0/8/9). */
export const COURSE_LEVELS: Readonly<Record<Course, readonly number[]>> = {
  small: SMALL_MATH_LEVELS.map((level) => level.shown),
  math: MATH_LEVELS.map((level) => level.shown),
  logic: LOGIC_MENU_LEVELS,
  english: ENGLISH_LEVELS,
  wordsearch: SEARCH_LEVELS,
};

const ACCOUNT_ROUTES: readonly AccountRoute[] = ['sign-in', 'sign-up', 'profile', 'privacy'];

const COURSES = Object.keys(COURSE_SLUGS) as Course[];
const courseOfSlug = (slug: string | undefined) =>
  COURSES.find((course) => COURSE_SLUGS[course] === slug);

/** A shown level of a course from an address part ("6"), or undefined when it is not one. */
function levelOf(course: Course, part: string | undefined): number | undefined {
  if (part === undefined || !/^[1-9][0-9]{0,2}$/.test(part)) return undefined;
  const level = Number(part);
  return COURSE_LEVELS[course].includes(level) ? level : undefined;
}

/** The screen of the address parts after the language; the nearest valid one when wrong. */
function screenOf(parts: readonly string[]): Screen {
  const [first, second, third] = parts;
  if (first === undefined) return { name: 'home' };
  const course = courseOfSlug(first);
  if (course) {
    const level = levelOf(course, second);
    if (level === undefined) return { name: 'course', course };
    if (third === 'play' && parts.length === 3) return { name: 'lesson', course, level };
    return { name: 'course', course, level };
  }
  if (first === 'bear-picks')
    return second === 'play' && parts.length === 2
      ? { name: 'bear-picks-play' }
      : { name: 'bear-picks' };
  if ((ACCOUNT_ROUTES as readonly string[]).includes(first)) return { name: first as AccountRoute };
  if (first === 'games-for-two')
    return second === 'pexeso' ? { name: 'pexeso' } : { name: 'games-for-two' };
  return { name: 'home' };
}

/** The language of `?lang=sk|en` (the About page's Bearmatics link, SCRUM-218), else null. */
function queryLanguage(search: string): Language | null {
  const value = new URLSearchParams(search).get('lang');
  return value === 'sk' || value === 'en' ? value : null;
}

/**
 * The route of an address. A wrong address gives the nearest valid screen (the caller then
 * fixes the address in place, see `format`): an unknown level or extra parts the course menu
 * (or the screen they start with), an unknown course or page Home, an unknown language prefix
 * English Home. Bare `/` is English Home; `?lang=sk|en` chooses the language (SCRUM-218).
 */
export function parse(pathname: string, search = ''): Route {
  const fromQuery = queryLanguage(search);
  // '/en/logic/' -> ['en', 'logic', '']: a trailing slash is dropped (the address is fixed).
  const parts = pathname.split('/').slice(1);
  if (parts.at(-1) === '') parts.pop();
  const [prefix, ...rest] = parts;
  if (!prefix || !(LANGUAGES as readonly string[]).includes(prefix))
    return { language: fromQuery ?? 'en', screen: { name: 'home' } };
  // An empty part ('/en//logic') ends the address: what comes before it counts.
  const empty = rest.indexOf('');
  return {
    language: fromQuery ?? (prefix as Language),
    screen: screenOf(empty === -1 ? rest : rest.slice(0, empty)),
  };
}

/** The address path of a route (no query). */
export function format({ language, screen }: Route): string {
  const base = `/${language}/`;
  switch (screen.name) {
    case 'home':
      return base;
    case 'course':
      return `${base}${COURSE_SLUGS[screen.course]}${screen.level ? `/${screen.level}` : ''}`;
    case 'lesson':
      return `${base}${COURSE_SLUGS[screen.course]}/${screen.level}/play`;
    case 'bear-picks':
      return `${base}bear-picks`;
    case 'bear-picks-play':
      return `${base}bear-picks/play`;
    case 'games-for-two':
      return `${base}games-for-two`;
    case 'pexeso':
      return `${base}games-for-two/pexeso`;
    default:
      return `${base}${screen.name}`;
  }
}

/**
 * The query params kept on the app's addresses: only `rooms`, the developer and e2e override of
 * the 2-player rooms server (src/rooms/roomsUrl.ts reads it from the address when a game
 * connects, so it must stay). Everything else goes when the address is written (QA383-03): the
 * app's own `lang` (it is in the path now) and `account` (read once on load by the account
 * hook), whatever their value, and any param the app does not read.
 */
const KEPT_PARAMS = ['rooms'];

/** The query kept on the app's addresses (`?rooms=` only, see KEPT_PARAMS). */
export function keptSearch(search: string): string {
  const params = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const [name, value] of params) if (KEPT_PARAMS.includes(name)) kept.append(name, value);
  const rest = kept.toString();
  return rest ? `?${rest}` : '';
}

/**
 * The screen a route shows, without language and menu level: switching either replaces the
 * history entry instead of adding one. A lesson's key names its course (Play again keeps it).
 */
export function screenKey({ screen }: Route): string {
  if (screen.name === 'course' || screen.name === 'lesson')
    return `${screen.name}:${screen.course}`;
  return screen.name;
}

/** Lessons cannot be opened from an address (lessons are random, sound needs a tap). */
export const isLessonKey = (key: string | null | undefined) =>
  !!key && (key.startsWith('lesson:') || key === 'bear-picks-play');

/**
 * The screen an address opens: a lesson address opens its level menu with that level chosen
 * (no lesson starts by itself), Bear picks' lesson the Bear picks first screen.
 */
export function openable(route: Route): Route {
  const { screen } = route;
  if (screen.name === 'lesson')
    return { ...route, screen: { name: 'course', course: screen.course, level: screen.level } };
  if (screen.name === 'bear-picks-play') return { ...route, screen: { name: 'bear-picks' } };
  return route;
}

/** Each course's name as the course choice shows it. */
function courseName(t: Copy, course: Course): string {
  const names: Record<Course, string> = {
    small: t.smallCourse,
    math: t.mathCourse,
    logic: t.logicCourse,
    english: t.englishCourse,
    wordsearch: t.searchCourse,
  };
  return names[course];
}

/** The page title of a route in the current language ("Logic, level 6 – Bearmatics"). */
export function title({ screen }: Route, t: Copy): string {
  const titles = t.routeTitles;
  const name = (() => {
    switch (screen.name) {
      case 'home':
        return null;
      case 'course':
      case 'lesson':
        return screen.level
          ? fill(titles.courseLevel, { course: courseName(t, screen.course), level: screen.level })
          : courseName(t, screen.course);
      case 'bear-picks':
      case 'bear-picks-play':
        return t.bearPicks.eyebrow;
      case 'sign-in':
        return t.account.signInTitle;
      case 'sign-up':
        return t.account.createTitle;
      case 'profile':
        return titles.profile;
      case 'privacy':
        return t.account.privacyTitle;
      case 'games-for-two':
        return t.duo.gamesTitle;
      case 'pexeso':
        return t.duo.eyebrow;
    }
  })();
  return name ? fill(titles.page, { screen: name }) : titles.home;
}
