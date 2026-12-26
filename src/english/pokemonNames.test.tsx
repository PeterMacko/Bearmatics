import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { POKEMON_PICTURES, type PokemonPicture } from '../logic/pexeso';
import { SESSION_SIZES } from '../../shared/lessonSizes';
import { shuffled } from '../../shared/random';
import { seeded } from '../testing/seeded';
import { familyOf, GROUP_CHARACTERS, NAME_GROUPS } from './nameGroups';
import {
  checkName,
  generateNameSession,
  NAME_BUTTONS,
  pokemonName,
  type NameQuestion,
} from './pokemonNames';

// SCRUM-472: the checks of the first 15 characters (SCRUM-399) run on the Favourites group.
const FAVOURITES = GROUP_CHARACTERS.favourites;
const favourites = (level: 4 | 5, size: number, rng?: () => number) =>
  generateNameSession(level, size, 'favourites', rng);
const IDS = new Set<string>(FAVOURITES);
const RUNS = 10_000;

/**
 * Independent check of one question (AC2): the right count, distinct, the target once, only the
 * 15 ids. Plain checks (not expect) so 60,000 sessions stay fast; returns what is wrong.
 */
function questionProblem(q: NameQuestion, level: 4 | 5): string | null {
  if (q.level !== level) return 'level';
  if (q.options.length !== (level === 4 ? 2 : 4)) return 'button count';
  if (new Set(q.options).size !== q.options.length) return 'repeated name';
  if (q.options.filter((id) => id === q.target).length !== 1) return 'target not once';
  if (!q.options.every((id) => IDS.has(id))) return 'unknown id';
  return null;
}

/** What is wrong with a session's order of Pokémon (AC4), or null. */
function orderProblem(targets: readonly string[], size: number): string | null {
  if (targets.length !== size) return 'length';
  if (size < 20) return new Set(targets).size === size ? null : 'repeat';
  for (let i = 1; i < targets.length; i++)
    if (targets[i] === targets[i - 1]) return `twice in a row at ${i}`;
  // Review I3: the first 15 are each Pokémon once, then 5 different ones.
  if (new Set(targets.slice(0, 15)).size !== 15) return 'repeat in the first 15';
  if (new Set(targets.slice(15)).size !== 5) return 'repeat in the last 5';
  if (new Set(targets).size !== 15) return 'not all 15';
  return null;
}

type Generate = (level: 4 | 5, size: number, rng: () => number) => readonly NameQuestion[];

/** What is wrong in `runs` seeded sessions of every size (and of `levels`). */
function sessionProblems(
  generate: Generate,
  runs: number,
  levels: readonly (4 | 5)[] = [4, 5],
): string[] {
  const problems: string[] = [];
  for (const level of levels)
    for (const size of SESSION_SIZES)
      for (let seed = 1; seed <= runs; seed++) {
        const session = generate(level, size, seeded(seed * 7919 + size));
        const wrong =
          orderProblem(
            session.map((q) => q.target),
            size,
          ) ?? session.map((q) => questionProblem(q, level)).find(Boolean);
        if (wrong) problems.push(`level ${level} size ${size} seed ${seed}: ${wrong}`);
      }
  return problems;
}

/**
 * Review M2: fixed-seed distribution checks over 15,000 five-question lessons per level. The
 * first Pokémon is each one about 1/15 of the time (±20 %), the target sits on each button about
 * equally often (±10 %), each other Pokémon is a distractor for a target about 1/14 of the time
 * (±25 %), and two seeds give different lessons.
 */
const LESSONS = 15_000;
function distributionProblems(generate: Generate): string[] {
  const out: string[] = [];
  const off = (count: number, expected: number, tolerance: number) =>
    Math.abs(count - expected) > expected * tolerance;
  for (const level of [4, 5] as const) {
    const buttons = NAME_BUTTONS[level];
    const first = new Map<string, number>();
    const index: number[] = Array.from({ length: buttons }, () => 0);
    const pairs = new Map<string, Map<string, number>>();
    let questions = 0;
    for (let seed = 1; seed <= LESSONS; seed++) {
      const session = generate(level, 5, seeded(seed * 31 + level));
      first.set(session[0].target, (first.get(session[0].target) ?? 0) + 1);
      for (const q of session) {
        questions++;
        index[q.options.indexOf(q.target)]++;
        const row = pairs.get(q.target) ?? new Map<string, number>();
        for (const id of q.options) if (id !== q.target) row.set(id, (row.get(id) ?? 0) + 1);
        pairs.set(q.target, row);
      }
    }
    for (const id of FAVOURITES)
      if (off(first.get(id) ?? 0, LESSONS / 15, 0.2))
        out.push(`L${level} first question ${id}: ${first.get(id) ?? 0} of ${LESSONS}`);
    index.forEach((count, i) => {
      if (off(count, questions / buttons, 0.1))
        out.push(`L${level} target on button ${i + 1}: ${count} of ${questions}`);
    });
    for (const target of FAVOURITES) {
      const row = pairs.get(target) ?? new Map<string, number>();
      const total = [...row.values()].reduce((sum, n) => sum + n, 0);
      for (const id of FAVOURITES)
        if (id !== target && off(row.get(id) ?? 0, total / 14, 0.25))
          out.push(`L${level} ${target} with ${id}: ${row.get(id) ?? 0} of ${total}`);
    }
    const order = (seed: number) =>
      generate(level, 5, seeded(seed))
        .map((q) => q.target)
        .join();
    if (order(1) === order(2)) out.push(`L${level} seeds 1 and 2 give the same lesson`);
  }
  return out;
}

// Mutant generators (negative controls): each breaks one promise and must be caught.
const questionFor = (level: 4 | 5, target: PokemonPicture, rng: () => number): NameQuestion => ({
  level,
  target,
  options: shuffled(
    [
      target,
      ...shuffled(
        FAVOURITES.filter((id) => id !== target),
        rng,
      ).slice(0, NAME_BUTTONS[level] - 1),
    ],
    rng,
  ),
});
const MUTANTS: Record<string, [Generate, RegExp]> = {
  // (a) the Pokémon always in the list's order (Pikachu, Charmander, … in every lesson).
  'fixed order': [
    (level, size, rng) =>
      Array.from({ length: size }, (_, i) => questionFor(level, FAVOURITES[i % 15], rng)),
    /first question|same lesson/,
  ],
  // (b) the target on the first button 95 % of the time.
  'target first': [
    (level, size, rng) =>
      favourites(level, size, rng).map((q) =>
        rng() < 0.95
          ? { ...q, options: [q.target, ...q.options.filter((id) => id !== q.target)] }
          : q,
      ),
    /target on button/,
  ],
  // (c) 60 % of the time the distractors are the Pokémon after the target in the list.
  'neighbour distractors': [
    (level, size, rng) =>
      favourites(level, size, rng).map((q) => {
        if (rng() >= 0.6) return q;
        const at = FAVOURITES.indexOf(q.target);
        const others = Array.from(
          { length: NAME_BUTTONS[level] - 1 },
          (_, k) => FAVOURITES[(at + 1 + k) % 15],
        );
        return { ...q, options: shuffled([q.target, ...others], rng) };
      }),
    / with /,
  ],
};
const SIZE20_MUTANTS: Record<string, [Generate, string]> = {
  // (d) the 5 extras drawn with replacement, only never the previous one (eevee, gengar, eevee).
  'extras with replacement': [
    (level, size, rng) => {
      const session = [...favourites(level, size, rng)];
      if (size < 20) return session;
      const out = session.slice(0, 15);
      for (let i = 15; i < 20; i++) {
        let next: PokemonPicture;
        do next = FAVOURITES[Math.floor(rng() * 15)];
        while (next === out[i - 1].target);
        out.push(questionFor(level, next, rng));
      }
      return out;
    },
    'repeat in the last 5',
  ],
  // (e) a Pokémon twice in the first 15 (all 15 still appear within the 20).
  'repeat in the first 15': [
    (level, size, rng) => {
      const session = favourites(level, size, rng);
      if (size < 20) return session;
      const first = session.slice(0, 15).map((q) => q.target);
      const missing = first[2];
      first[2] = first[0];
      return [...first, missing, ...first.slice(3, 7)].map((id) => questionFor(level, id, rng));
    },
    'repeat in the first 15',
  ],
};

describe('English Pokémon names sessions (SCRUM-399)', () => {
  test('2 buttons on level 4, 4 on level 5', () => {
    expect(NAME_BUTTONS).toEqual({ 4: 2, 5: 4 });
  });

  test('names: the official ones from the Pexeso set, the same in both languages', () => {
    expect(POKEMON_PICTURES).toHaveLength(60);
    expect(pokemonName('pikachu')).toBe('Pikachu');
    expect(pokemonName('jigglypuff')).toBe('Jigglypuff');
    const names = POKEMON_PICTURES.map(pokemonName);
    expect(new Set(names).size).toBe(60);
    for (const name of names) expect(name).toMatch(/^[A-Z][a-z]+$/);
  });

  for (const level of [4, 5] as const)
    test(`level ${level}, ${RUNS} seeded runs per size: 5/10 no repeats, 20 = all 15 once then 5 different, none twice in a row`, () => {
      expect(sessionProblems(favourites, RUNS, [level])).toEqual([]);
    });

  test('the checks above catch a repeat, a pair in a row and a wrong button count', () => {
    expect(orderProblem(['a', 'b', 'a', 'c', 'd'], 5)).toBe('repeat');
    const twenty = [...FAVOURITES, 'eevee', 'eevee', 'gengar', 'oddish', 'togepi'];
    expect(orderProblem(twenty, 20)).toBe('twice in a row at 16');
    // Review I3: a repeat among the 5 extras that is not in a row.
    const apart = [...FAVOURITES, 'eevee', 'gengar', 'eevee', 'oddish', 'togepi'];
    expect(orderProblem(apart, 20)).toBe('repeat in the last 5');
    const [q] = favourites(5, 5, seeded(1));
    expect(questionProblem({ ...q, options: q.options.slice(0, 3) }, 5)).toBe('button count');
  });

  test('review I3: size-20 mutants (extras with replacement, a repeat in the first 15) are caught', () => {
    for (const [name, [generate, expected]] of Object.entries(SIZE20_MUTANTS)) {
      const problems = sessionProblems(generate, 200);
      expect(problems.length, name).toBeGreaterThan(0);
      expect(
        problems.every((p) => p.includes(expected) || !p.includes('size 20')),
        name,
      ).toBe(true);
    }
  });

  test('review M2: fixed seeds - first Pokémon, target button and distractors are evenly spread; seeds differ', () => {
    expect(distributionProblems(favourites)).toEqual([]);
  });

  test('review M2: the distribution checks catch a fixed order, a target mostly on button 1 and biased distractors', () => {
    for (const [name, [generate, expected]] of Object.entries(MUTANTS)) {
      const problems = distributionProblems(generate);
      expect(
        problems.some((p) => expected.test(p)),
        `${name}: ${problems.slice(0, 3).join(' | ')}`,
      ).toBe(true);
    }
  });

  test('the target sits on every button position and every other Pokémon appears as a distractor', () => {
    for (const level of [4, 5] as const) {
      const positions = new Set<number>();
      const distractors = new Map<string, Set<string>>();
      for (let seed = 1; seed <= 400; seed++)
        for (const q of favourites(level, 20, seeded(seed))) {
          positions.add(q.options.indexOf(q.target));
          const set = distractors.get(q.target) ?? new Set<string>();
          for (const id of q.options) if (id !== q.target) set.add(id);
          distractors.set(q.target, set);
        }
      expect([...positions].sort()).toEqual(level === 4 ? [0, 1] : [0, 1, 2, 3]);
      for (const id of FAVOURITES) expect(distractors.get(id)?.size).toBe(14);
    }
  });

  test('size 20: the 5 extra Pokémon vary and can include the 15th one (not only its neighbours)', () => {
    const lastAgain = new Set<number>();
    for (let seed = 1; seed <= 2000; seed++) {
      const targets = favourites(5, 20, seeded(seed)).map((q) => q.target);
      const at = targets.indexOf(targets[14], 15);
      if (at > 0) lastAgain.add(at);
    }
    // Position 16 (index 15) is never the 15th Pokémon; positions 17-20 can be.
    expect([...lastAgain].sort()).toEqual([16, 17, 18, 19]);
  });

  test('rejects unsupported settings', () => {
    expect(() => favourites(4, 7)).toThrow(RangeError);
    expect(() => favourites(5, 15)).toThrow(RangeError);
    expect(() => favourites(3 as 4, 10)).toThrow(RangeError);
    expect(() => favourites(6 as 5, 10)).toThrow(RangeError);
  });

  test('checkName: empty choice is invalid input, otherwise right or wrong', () => {
    const [q] = favourites(5, 5, seeded(4));
    expect(checkName(q, '')).toBe('invalid-input');
    expect(checkName(q, q.target)).toBe('correct');
    expect(
      checkName(
        q,
        q.options.find((id) => id !== q.target)!,
      ),
    ).toBe('incorrect');
    // The visible name is not the answer key: only the id counts.
    expect(checkName(q, pokemonName(q.target))).toBe('incorrect');
  });
});

describe('character groups (SCRUM-472)', () => {
  test('Favourites: the same lessons as before the groups for the same seeds (main f278538)', () => {
    // sha256 (first 16 hex digits) of 200 seeded lessons printed by main's generateNameSession.
    const MAIN = {
      '4-5': '03d42b97656decc3',
      '4-10': '756b301e09ffdb37',
      '4-20': '4dde2a3944e212a1',
      '5-5': 'ec9896b1f341fb5e',
      '5-10': 'c93e2043cba206ea',
      '5-20': 'f82902b626f1e3b5',
    };
    const lesson = (level: 4 | 5, size: number, seed: number) =>
      favourites(level, size, seeded(seed))
        .map((q) => `${q.target}:${q.options.join('/')}`)
        .join(' ');
    const hashes = Object.fromEntries(
      ([4, 5] as const).flatMap((level) =>
        SESSION_SIZES.map((size) => {
          const all = Array.from({ length: 200 }, (_, i) => lesson(level, size, i + 1)).join('\n');
          return [
            `${level}-${size}`,
            createHash('sha256').update(all).digest('hex').slice(0, 16),
          ] as const;
        }),
      ),
    );
    expect(hashes).toEqual(MAIN);
  });

  for (const group of NAME_GROUPS)
    test(`${group}: every character is asked; its wrong names are all characters of the group of other families, with equal chance, never repeated`, () => {
      const characters = GROUP_CHARACTERS[group];
      for (const level of [4, 5] as const) {
        const wrong = new Map<string, Map<string, number>>();
        const problems: string[] = [];
        for (let seed = 1; seed <= 6000; seed++)
          for (const q of generateNameSession(level, 20, group, seeded(seed * 13 + level))) {
            const others = q.options.filter((id) => id !== q.target);
            if (others.length !== NAME_BUTTONS[level] - 1) problems.push(`count ${q.options}`);
            if (new Set(q.options).size !== NAME_BUTTONS[level])
              problems.push(`twice ${q.options}`);
            if (others.some((id) => familyOf(id) === familyOf(q.target)))
              problems.push(`family ${q.options}`);
            const row = wrong.get(q.target) ?? new Map<string, number>();
            for (const id of others) row.set(id, (row.get(id) ?? 0) + 1);
            wrong.set(q.target, row);
          }
        expect(problems).toEqual([]);
        expect([...wrong.keys()].sort()).toEqual([...characters].sort());
        for (const [target, row] of wrong) {
          const allowed = characters.filter(
            (id) => familyOf(id) !== familyOf(target as PokemonPicture),
          );
          expect([...row.keys()].sort(), target).toEqual([...allowed].sort());
          const each = [...row.values()].reduce((sum, n) => sum + n, 0) / allowed.length;
          for (const [id, n] of row)
            expect(
              Math.abs(n - each) / each,
              `L${level} ${target} with ${id}: ${n}/${each}`,
            ).toBeLessThan(0.35);
        }
      }
    });

  test('Jungle and Mewtwo: no Pokémon twice in a lesson of 5, 10 or 20', () => {
    for (const group of ['jungle', 'mewtwo'] as const)
      for (const level of [4, 5] as const)
        for (const size of SESSION_SIZES)
          for (let seed = 1; seed <= 1000; seed++) {
            const targets = generateNameSession(level, size, group, seeded(seed)).map(
              (q) => q.target,
            );
            if (new Set(targets).size !== size)
              throw new Error(`${group} ${level} ${size} seed ${seed}: ${targets.join()}`);
          }
  });
});
