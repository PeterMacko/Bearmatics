// SCRUM-403 (SCRUM-408): a topic's level menu. Each topic shows a slice of today's course menu
// (the course's engine runs the game, src/menuTree.ts `courseGame`): its levels numbered from 1,
// the 4 approved level renames, and a heading eyebrow = subject, title = topic, intro = the
// topic's line. The menu's level state stays the course's (its radio values and engine levels
// are unchanged).
import { COURSE_MENU, type CourseMenu } from './courseMenus';
import { engineLevel, shownLevel, SMALL_MATH_LEVELS, type Course } from './courses';
import type { Copy } from './i18n';
import type { Level } from './math/engine';
import { courseGame, subjectOf, topicGame, type Subject, type Topic } from './menuTree';

/** SCRUM-403: where the menus are: Home (null), a subject's screen or a topic's level menu. */
export type MenuPlace = Readonly<{ subject: Subject }> | Readonly<{ topic: Topic }> | null;

/** The course whose menu state and engine run a topic's games. */
export const topicCourse = (topic: Topic): Course => courseGame(topic, 1)!.course;

/** A course menu's level value (Small maths: the engine level) → the level that menu numbered. */
const courseShown = (course: Course, value: number) =>
  course === 'small' ? shownLevel(SMALL_MATH_LEVELS, value as Level) : value;

/** The number a topic's menu shows for its course's level value; undefined: not the topic's. */
export function topicShown(topic: Topic, value: number): number | undefined {
  const course = topicCourse(topic);
  const game = topicGame(course, courseShown(course, value));
  return game?.topic === topic ? game.shown : undefined;
}

/** The course's level value of a topic's shown level (Small maths: the engine level). */
export function topicValue(topic: Topic, shown: number): number | undefined {
  const at = courseGame(topic, shown);
  if (!at) return undefined;
  return at.course === 'small' ? engineLevel(SMALL_MATH_LEVELS, at.shown) : at.shown;
}

/** The renamed level names of a topic (by shown level), if it has any. */
const renamed = (t: Copy, topic: Topic): Readonly<Record<number, string>> | undefined =>
  (t.tree.levels as Partial<Record<Topic, Record<number, string>>>)[topic];

/** A topic's level menu: its course's menu entry with the topic's levels and heading. */
export function topicMenu(
  t: Copy,
  topic: Topic,
): CourseMenu<number> & { heading: { eyebrow: string; title: string; intro: string } } {
  const base: CourseMenu<number> = COURSE_MENU[topicCourse(topic)](t);
  const names = renamed(t, topic);
  const detail = topic === 'matching-pairs' ? t.tree.details['matching-pairs'] : undefined;
  const levels = base.levels.flatMap((level) => {
    const shown = topicShown(topic, level.value);
    if (shown === undefined) return [];
    return [
      { ...level, shown, title: names?.[shown] ?? level.title, detail: detail ?? level.detail },
    ];
  });
  const { name, line } = t.tree.topics[topic];
  return {
    ...base,
    levels,
    heading: { eyebrow: t.tree.subjects[subjectOf(topic)].name, title: name, intro: line },
  };
}

/** A topic level's name as its menu shows it (the next-game screen of Bear picks). */
export const topicLevelName = (t: Copy, topic: Topic, shown: number) =>
  topicMenu(t, topic).levels.find((level) => level.shown === shown)?.title ?? '';
