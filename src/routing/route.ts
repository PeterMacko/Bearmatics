// SCRUM-377 (SCRUM-380): the web address of every screen. Pure functions only: the address model
// (parse, format, the screen key the history entries carry, the page title). The browser history
// itself is useScreenHistory's; App's screens are mapped to routes in useScreenRoutes.
//
// Addresses are English words in both languages, language first. SCRUM-403: the menu tree; the
// subject and topic words are the `Subject` and `Topic` ids of src/menuTree.ts.
//   /en/  /sk/                                     Home
//   /en/logic                                      a subject (its topics)
//   /en/logic/honey-hunt  /en/logic/honey-hunt/2   a topic's level menu (a level chosen)
//   /en/logic/honey-hunt/2/play                    a lesson and its summary
//   /en/bear-picks  /en/bear-picks/play            Bear picks a game, its lesson
//   /en/sign-in /en/sign-up /en/profile /en/privacy
//   /en/games-for-two  /en/games-for-two/pexeso    (every Pexeso-with-a-friend screen)
//   /en/games-for-two/trail-race                   (every Trail race screen, SCRUM-448)
// An address holds only the screen, its level and the language: never anything about the child.
import { fill, type Copy, type Language } from '../i18n';
import {
  SUBJECTS,
  subjectOf,
  subjectTopics,
  topicLevels,
  type Subject,
  type Topic,
} from '../menuTree';

export type AccountRoute = 'sign-in' | 'sign-up' | 'profile' | 'privacy';

/** A screen that has an address. `level` is the number the child sees in the topic's menu. */
export type Screen =
  | Readonly<{ name: 'home' }>
  | Readonly<{ name: 'subject'; subject: Subject }>
  | Readonly<{ name: 'topic'; topic: Topic; level?: number }>
  | Readonly<{ name: 'lesson'; topic: Topic; level: number }>
  | Readonly<{ name: 'bear-picks' }>
  | Readonly<{ name: 'bear-picks-play' }>
  | Readonly<{ name: AccountRoute }>
  | Readonly<{ name: 'games-for-two' }>
  | Readonly<{ name: 'pexeso' }>
  | Readonly<{ name: 'trail-race' }>;

export type Route = Readonly<{ language: Language; screen: Screen }>;

export const LANGUAGES: readonly Language[] = ['en', 'sk'];

const ACCOUNT_ROUTES: readonly AccountRoute[] = ['sign-in', 'sign-up', 'profile', 'privacy'];

const subjectOfWord = (word: string | undefined) => SUBJECTS.find((subject) => subject === word);

/** A topic of `subject` from an address part; undefined when none (also another subject's). */
const topicOfWord = (subject: Subject, word: string | undefined) =>
  subjectTopics(subject).find((topic) => topic === word);

/** A shown level of a topic from an address part ("2"), or undefined when it is not one. */
function levelOf(topic: Topic, part: string | undefined): number | undefined {
  if (part === undefined || !/^[1-9][0-9]{0,2}$/.test(part)) return undefined;
  const level = Number(part);
  return topicLevels(topic).includes(level) ? level : undefined;
}

/** The screen of the address parts after the language; the nearest valid one when wrong. */
function screenOf(parts: readonly string[]): Screen {
  const [first, second, third, fourth] = parts;
  if (first === undefined) return { name: 'home' };
  const subject = subjectOfWord(first);
  if (subject) {
    const topic = topicOfWord(subject, second);
    if (!topic) return { name: 'subject', subject };
    const level = levelOf(topic, third);
    if (level === undefined) return { name: 'topic', topic };
    if (fourth === 'play' && parts.length === 4) return { name: 'lesson', topic, level };
    return { name: 'topic', topic, level };
  }
  if (first === 'bear-picks')
    return second === 'play' && parts.length === 2
      ? { name: 'bear-picks-play' }
      : { name: 'bear-picks' };
  if ((ACCOUNT_ROUTES as readonly string[]).includes(first)) return { name: first as AccountRoute };
  if (first === 'games-for-two')
    return second === 'pexeso'
      ? { name: 'pexeso' }
      : second === 'trail-race'
        ? { name: 'trail-race' }
        : { name: 'games-for-two' };
  return { name: 'home' };
}

/** The language of `?lang=sk|en` (the About page's Bearmatics link, SCRUM-218), else null. */
function queryLanguage(search: string): Language | null {
  const value = new URLSearchParams(search).get('lang');
  return value === 'sk' || value === 'en' ? value : null;
}

/**
 * The route of an address. A wrong address gives the nearest valid screen (the caller then
 * fixes the address in place, see `format`): an unknown level or extra parts the topic's menu
 * (or the screen they start with), an unknown topic (or another subject's) its subject, an
 * unknown subject or page Home, an unknown language prefix English Home. Bare `/` is English
 * Home; `?lang=sk|en` chooses the language (SCRUM-218).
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
    case 'subject':
      return `${base}${screen.subject}`;
    case 'topic': {
      const level = screen.level ? `/${screen.level}` : '';
      return `${base}${subjectOf(screen.topic)}/${screen.topic}${level}`;
    }
    case 'lesson':
      return `${base}${subjectOf(screen.topic)}/${screen.topic}/${screen.level}/play`;
    case 'bear-picks':
      return `${base}bear-picks`;
    case 'bear-picks-play':
      return `${base}bear-picks/play`;
    case 'games-for-two':
      return `${base}games-for-two`;
    case 'pexeso':
      return `${base}games-for-two/pexeso`;
    case 'trail-race':
      return `${base}games-for-two/trail-race`;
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
 * history entry instead of adding one. A lesson's key names its topic (Play again keeps it).
 */
export function screenKey({ screen }: Route): string {
  if (screen.name === 'topic' || screen.name === 'lesson') return `${screen.name}:${screen.topic}`;
  if (screen.name === 'subject') return `subject:${screen.subject}`;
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
    return { ...route, screen: { name: 'topic', topic: screen.topic, level: screen.level } };
  if (screen.name === 'bear-picks-play') return { ...route, screen: { name: 'bear-picks' } };
  return route;
}

/** The page title of a route in the current language ("Word search, level 2 – Bearmatics"). */
export function title({ screen }: Route, t: Copy): string {
  const titles = t.routeTitles;
  const name = (() => {
    switch (screen.name) {
      case 'home':
        return null;
      case 'subject':
        return t.tree.subjects[screen.subject].name;
      case 'topic':
      case 'lesson': {
        const topic = t.tree.topics[screen.topic].name;
        return screen.level
          ? fill(titles.courseLevel, { course: topic, level: screen.level })
          : topic;
      }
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
      case 'trail-race':
        return t.duo.race.eyebrow;
    }
  })();
  return name ? fill(titles.page, { screen: name }) : titles.home;
}
