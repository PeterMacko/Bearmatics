// SCRUM-423: the README's three pure-data tables (menu tree, Bear picks topic shares, games per
// age) must equal what the code says. They sit between `<!-- generated:<name> -->` and
// `<!-- /generated:<name> -->` markers; `UPDATE_README=1 npx vitest run src/readmeTables.test.tsx`
// rewrites them from the code.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { gamesForAge } from './bearPicks/picker';
import { copy } from './i18n';
import { MAX_AGE, MIN_AGE, topicAges } from './levelAges';
import {
  MENU_TREE,
  subjectOf,
  SUBJECTS,
  subjectTopics,
  TOPICS,
  type PointsRule,
  type Topic,
  type TreeGame,
} from './menuTree';
import { topicLevelName } from './topicMenus';

const README = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'README.md');
/** Only `UPDATE_README=1` rewrites the README. */
const UPDATE = process.env.UPDATE_README === '1';
const t = copy.en;
const AGES = Array.from({ length: MAX_AGE - MIN_AGE + 1 }, (_, i) => MIN_AGE + i);
const span = (from: number, to: number) => (from === to ? `${from}` : `${from}–${to}`);
/** A table row; an empty cell is written `| |`, as in the README. */
const row = (cells: readonly string[]) => `|${cells.map((c) => (c ? ` ${c} ` : ' ')).join('|')}|`;
const table = (head: readonly string[], rows: readonly (readonly string[])[]) =>
  [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');

/** A level's daily points (signed in), by its rule: ★ first-play bonus, repeat rule, or ×1. */
const POINTS_SIGN: Record<PointsRule, string> = { bonus: '★', repeated: 'repeat rule', none: '×1' };

/** "1–2 repeat rule, 3 ★"; a topic that is ×1 throughout is just "×1". */
function topicPoints(games: readonly TreeGame[]) {
  const runs: { from: number; to: number; sign: string }[] = [];
  for (const { shown, points } of games) {
    const sign = POINTS_SIGN[points];
    const last = runs.at(-1);
    if (last?.sign === sign) last.to = shown;
    else runs.push({ from: shown, to: shown, sign });
  }
  if (runs.length === 1 && runs[0].sign === '×1') return '×1';
  return runs.map((r) => `${span(r.from, r.to)} ${r.sign}`).join(', ');
}

const menuTree = () =>
  table(
    ['Subject', 'Topic (address word)', 'Levels', 'Ages', 'Daily points (signed in)'],
    MENU_TREE.flatMap((subject) =>
      subject.topics.map((topic, i) => {
        const levels = topic.games.map((g) => g.shown);
        const ages = topicAges(topic.id)!;
        return [
          i === 0 ? t.tree.subjects[subject.id].name : '',
          `${t.tree.topics[topic.id].name} (\`${topic.id}\`)`,
          levels.map((shown) => `${shown} ${topicLevelName(t, topic.id, shown)}`).join(' · '),
          span(ages.from, ages.to),
          topicPoints(topic.games),
        ];
      }),
    ),
  );

/** Bear picks: equal chance per subject, then per topic, among those with a game for the age. */
function share(topic: Topic, age: number) {
  const topics = new Set(gamesForAge(age).map((g) => g.topic));
  if (!topics.has(topic)) return '0';
  const subjects = SUBJECTS.filter((s) => subjectTopics(s).some((x) => topics.has(x)));
  const siblings = subjectTopics(subjectOf(topic)).filter((x) => topics.has(x));
  return `1/${subjects.length * siblings.length}`;
}

const topicShares = () =>
  table(
    ['Topic', ...AGES.map((age) => (age === MAX_AGE ? `${age}+` : `${age}`))],
    TOPICS.map((topic) => [t.tree.topics[topic].name, ...AGES.map((age) => share(topic, age))]),
  );

const gamesPerAge = () => AGES.map((age) => gamesForAge(age).length).join(' / ');

/** name -> generated text; tables sit on their own lines between the markers. */
const SECTIONS: Record<string, () => string> = {
  'menu-tree': () => `\n${menuTree()}\n`,
  'topic-shares': () => `\n${topicShares()}\n`,
  'games-per-age': gamesPerAge,
};

const marked = (name: string) =>
  new RegExp(`(<!-- generated:${name} -->)([\\s\\S]*?)(<!-- /generated:${name} -->)`);

test('the README tables (menu tree, Bear picks topic shares, games per age) match the code', () => {
  const readme = readFileSync(README, 'utf8');
  let updated = readme;
  for (const [name, make] of Object.entries(SECTIONS)) {
    const found = marked(name).exec(readme);
    expect(found, `README markers for ${name}`).not.toBeNull();
    if (!UPDATE)
      expect(
        found![2],
        `${name} is stale: UPDATE_README=1 npx vitest run src/readmeTables.test.tsx`,
      ).toBe(make());
    updated = updated.replace(
      marked(name),
      (_, open: string, __, close: string) => open + make() + close,
    );
  }
  if (UPDATE && updated !== readme) writeFileSync(README, updated);
});
