// SCRUM-403: the menu tree Home → subject → topic → levels, the one definition of where every
// game sits. Each game points to today's course and its menu level (the existing launch path);
// engines, internal level IDs and rules stay unchanged. SCRUM-423: each level also carries its ages
// (levelAges.ts derives its table). Pure data and lookups, no React.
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

/** SCRUM-423: a level's product data, required for every game (the compiler asks for it). */
export type GameData = {
  /** Suggested ages from-to in years (SCRUM-308; 9 = "9 and older"); src/levelAges.ts. */
  ages: readonly [from: number, to: number];
};

/** One game in a topic: its shown level and today's course + menu level that launch it. */
export type TreeGame = GameData & { shown: number; course: Course; courseLevel: number };

export type TreeTopic = { id: Topic; games: readonly TreeGame[] };
export type TreeSubject = { id: Subject; topics: readonly TreeTopic[] };

/** Shown levels 1..n of a topic ← today's course levels `from`..`from + n - 1`, with their data. */
const games = (course: Course, from: number, levels: readonly GameData[]): TreeGame[] =>
  levels.map((data, i) => ({ ...data, shown: i + 1, course, courseLevel: from + i }));

/**
 * The approved tree (Jira SCRUM-403); order = display order. Per level: the approved ages (SCRUM-308;
 * SCRUM-324 Pexeso, SCRUM-395 Pokémon names, SCRUM-413 Number trail).
 */
export const MENU_TREE: readonly TreeSubject[] = [
  {
    id: 'maths',
    topics: [
      {
        id: 'small-maths',
        games: games('small', 1, [
          { ages: [5, 6] }, // Count the pictures
          { ages: [5, 7] }, // Take away
          { ages: [5, 7] }, // Up to 12
        ]),
      },
      {
        id: 'add-subtract',
        games: games('math', 1, [
          { ages: [6, 7] }, // Hello, addition!
          { ages: [6, 8] }, // First steps
          { ages: [7, 8] }, // Find the result
          { ages: [7, 9] }, // Find the missing number
          { ages: [8, 9] }, // Big number adventure
        ]),
      },
      {
        id: 'multiply-divide',
        games: games('math', 6, [
          { ages: [8, 9] }, // Equal groups
          { ages: [8, 9] }, // Multiply & share
        ]),
      },
    ],
  },
  {
    id: 'logic',
    topics: [
      {
        id: 'honey-hunt',
        games: games('logic', 1, [
          { ages: [5, 7] }, // Bear goes to the honey
          { ages: [5, 9] }, // Around the stones
        ]),
      },
      {
        id: 'what-comes-next',
        games: games('logic', 3, [
          { ages: [5, 6] }, // Taking turns
          { ages: [5, 7] }, // What is missing?
          { ages: [5, 8] }, // Growing and turning
        ]),
      },
      {
        id: 'word-search',
        games: games('wordsearch', 1, [
          { ages: [5, 9] }, // Find the words
          { ages: [7, 9] }, // Listen and find
          { ages: [8, 9] }, // All directions
        ]),
      },
      {
        // SCRUM-413: Number trail = Logic engine levels 9-12.
        id: 'number-trail',
        games: games('logic', 9, [
          { ages: [5, 6] }, // 4×4
          { ages: [5, 7] }, // 4×4 with walls
          { ages: [5, 8] }, // 6×6
          { ages: [6, 9] }, // 6×6 with walls
        ]),
      },
    ],
  },
  {
    id: 'memory',
    topics: [
      {
        id: 'matching-pairs',
        games: games('logic', 6, [
          { ages: [5, 9] }, // 6 pictures
          { ages: [5, 9] }, // 10 pictures
          { ages: [5, 9] }, // 15 pictures
        ]),
      },
      {
        id: 'pokemon-names',
        games: games('english', 4, [
          { ages: [5, 7] }, // 2 names
          { ages: [5, 8] }, // 4 names
        ]),
      },
    ],
  },
  {
    id: 'english',
    topics: [
      {
        id: 'words',
        games: games('english', 1, [
          { ages: [5, 9] }, // Listen and choose
          { ages: [5, 9] }, // Listen and choose: similar-sounding words
          { ages: [8, 9] }, // Listen and write
        ]),
      },
    ],
  },
];

const TREE_TOPICS = MENU_TREE.flatMap((s) => s.topics);

/**
 * SCRUM-413: topics with one game per lesson (no exercise-count choice, also in Bear picks):
 * Matching pairs and Number trail.
 */
export const ONE_GAME_TOPICS: readonly Topic[] = ['matching-pairs', 'number-trail'];

/** Every game of the tree in tree order (30), with its subject and topic. */
export const ALL_GAMES: readonly (Omit<TreeGame, keyof GameData> & {
  subject: Subject;
  topic: Topic;
})[] = MENU_TREE.flatMap((subject) =>
  subject.topics.flatMap((topic) =>
    topic.games.map(({ shown, course, courseLevel }) => ({
      subject: subject.id,
      topic: topic.id,
      shown,
      course,
      courseLevel,
    })),
  ),
);

/** The subjects in Home order. */
export const SUBJECTS: readonly Subject[] = MENU_TREE.map((subject) => subject.id);

/** The topics in tree order. */
export const TOPICS: readonly Topic[] = TREE_TOPICS.map((t) => t.id);

const findTopic = (topic: Topic) => TREE_TOPICS.find((t) => t.id === topic);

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
