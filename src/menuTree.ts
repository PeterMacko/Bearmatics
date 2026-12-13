// SCRUM-403: the menu tree Home → subject → topic → levels, the one definition of where every
// game sits. Each game points to today's course and its menu level (the existing launch path);
// engines, internal level IDs and rules stay unchanged. Pure data and lookups, no React.
import type { Course } from './courses';

/** The subjects on Home, in Home order (ids = address words). */
export type Subject = 'maths' | 'logic' | 'memory' | 'english';

/** The topics of the subjects (ids = address words); points, ages and play counts use them. */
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

/** One game as the tree names it: its topic and the level number shown there (from 1). */
export type TopicGame = { topic: Topic; shown: number };

/** One game in a topic: its shown level and today's course + menu level that launch it. */
export type TreeGame = { shown: number; course: Course; courseLevel: number };

export type TreeTopic = { id: Topic; games: readonly TreeGame[] };
export type TreeSubject = { id: Subject; topics: readonly TreeTopic[] };

/** Shown levels 1..n of a topic ← today's course levels `from`..`from + n - 1`. */
const games = (course: Course, from: number, to: number): TreeGame[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    shown: i + 1,
    course,
    courseLevel: from + i,
  }));

/** The approved tree (Jira SCRUM-403); order = display order. */
export const MENU_TREE: readonly TreeSubject[] = [
  {
    id: 'maths',
    topics: [
      { id: 'small-maths', games: games('small', 1, 3) },
      { id: 'add-subtract', games: games('math', 1, 5) },
      { id: 'multiply-divide', games: games('math', 6, 7) },
    ],
  },
  {
    id: 'logic',
    topics: [
      { id: 'honey-hunt', games: games('logic', 1, 2) },
      { id: 'what-comes-next', games: games('logic', 3, 5) },
      { id: 'word-search', games: games('wordsearch', 1, 3) },
      // SCRUM-413: Number trail = Logic engine levels 9-12.
      { id: 'number-trail', games: games('logic', 9, 12) },
    ],
  },
  {
    id: 'memory',
    topics: [
      { id: 'matching-pairs', games: games('logic', 6, 8) },
      { id: 'pokemon-names', games: games('english', 4, 5) },
    ],
  },
  {
    id: 'english',
    topics: [{ id: 'words', games: games('english', 1, 3) }],
  },
];

/**
 * SCRUM-413: topics with one game per lesson (no exercise-count choice, also in Bear picks):
 * Matching pairs and Number trail.
 */
export const ONE_GAME_TOPICS: readonly Topic[] = ['matching-pairs', 'number-trail'];

/** Every game of the tree in tree order (30), with its subject and topic. */
export const ALL_GAMES: readonly (TreeGame & { subject: Subject; topic: Topic })[] =
  MENU_TREE.flatMap((subject) =>
    subject.topics.flatMap((topic) =>
      topic.games.map((game) => ({ subject: subject.id, topic: topic.id, ...game })),
    ),
  );

/** The subjects in Home order. */
export const SUBJECTS: readonly Subject[] = MENU_TREE.map((subject) => subject.id);

/** The topics in tree order. */
export const TOPICS: readonly Topic[] = MENU_TREE.flatMap((s) => s.topics.map((t) => t.id));

const findTopic = (topic: Topic) => MENU_TREE.flatMap((s) => s.topics).find((t) => t.id === topic);

/** The subject a topic belongs to. */
export function subjectOf(topic: Topic): Subject {
  const found = MENU_TREE.find((s) => s.topics.some((t) => t.id === topic));
  if (!found) throw new Error(`Unknown topic ${topic}`);
  return found.id;
}

/** A subject's topics in display order. */
export function subjectTopics(subject: Subject): readonly Topic[] {
  return MENU_TREE.find((s) => s.id === subject)?.topics.map((t) => t.id) ?? [];
}

/** The shown levels of a topic, 1..n. */
export function topicLevels(topic: Topic): readonly number[] {
  return findTopic(topic)?.games.map((g) => g.shown) ?? [];
}

/** Today's course + menu level → the game in the tree; undefined when the tree has none. */
export function topicGame(course: Course, courseLevel: number): TopicGame | undefined {
  const found = ALL_GAMES.find((g) => g.course === course && g.courseLevel === courseLevel);
  return found && { topic: found.topic, shown: found.shown };
}

/**
 * A game in the tree → today's course and its menu level (`shown` = the level as that course's
 * menu shows it); undefined when the topic has no such level.
 */
export function courseGame(
  topic: Topic,
  shown: number,
): { course: Course; shown: number } | undefined {
  const found = ALL_GAMES.find((g) => g.topic === topic && g.shown === shown);
  return found && { course: found.course, shown: found.courseLevel };
}

export const sameTopicGame = (a: TopicGame | null | undefined, b: TopicGame | null | undefined) =>
  !!a && !!b && a.topic === b.topic && a.shown === b.shown;
