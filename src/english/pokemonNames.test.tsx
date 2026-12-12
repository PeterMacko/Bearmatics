import { describe, expect, test } from 'vitest';
import { POKEMON_PICTURES } from '../logic/pexeso';
import { SESSION_SIZES } from '../../shared/lessonSizes';
import { seeded } from '../testing/seeded';
import {
  checkName,
  generateNameSession,
  NAME_BUTTONS,
  pokemonName,
  type NameQuestion,
} from './pokemonNames';

const IDS = new Set<string>(POKEMON_PICTURES);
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
  if (new Set(targets).size !== 15) return 'not all 15';
  for (let i = 1; i < targets.length; i++)
    if (targets[i] === targets[i - 1]) return `twice in a row at ${i}`;
  return null;
}

describe('English Pokémon names sessions (SCRUM-399)', () => {
  test('2 buttons on level 4, 4 on level 5', () => {
    expect(NAME_BUTTONS).toEqual({ 4: 2, 5: 4 });
  });

  test('names: the official ones from the Pexeso set, the same in both languages', () => {
    expect(POKEMON_PICTURES).toHaveLength(15);
    expect(pokemonName('pikachu')).toBe('Pikachu');
    expect(pokemonName('jigglypuff')).toBe('Jigglypuff');
    const names = POKEMON_PICTURES.map(pokemonName);
    expect(new Set(names).size).toBe(15);
    for (const name of names) expect(name).toMatch(/^[A-Z][a-z]+$/);
  });

  for (const level of [4, 5] as const)
    test(`level ${level}, ${RUNS} seeded runs per size: 5/10 no repeats, 20 all once, none twice in a row`, () => {
      const problems: string[] = [];
      for (const size of SESSION_SIZES)
        for (let seed = 1; seed <= RUNS; seed++) {
          const session = generateNameSession(level, size, seeded(seed * 7919 + size));
          const wrong =
            orderProblem(
              session.map((q) => q.target),
              size,
            ) ?? session.map((q) => questionProblem(q, level)).find(Boolean);
          if (wrong) problems.push(`size ${size} seed ${seed}: ${wrong}`);
        }
      expect(problems).toEqual([]);
    });

  test('the checks above catch a repeat, a pair in a row and a wrong button count', () => {
    expect(orderProblem(['a', 'b', 'a', 'c', 'd'], 5)).toBe('repeat');
    const twenty = [...POKEMON_PICTURES, 'eevee', 'eevee', 'gengar', 'oddish', 'togepi'];
    expect(orderProblem(twenty, 20)).toBe('twice in a row at 16');
    const [q] = generateNameSession(5, 5, seeded(1));
    expect(questionProblem({ ...q, options: q.options.slice(0, 3) }, 5)).toBe('button count');
  });

  test('the target sits on every button position and every other Pokémon appears as a distractor', () => {
    for (const level of [4, 5] as const) {
      const positions = new Set<number>();
      const distractors = new Map<string, Set<string>>();
      for (let seed = 1; seed <= 400; seed++)
        for (const q of generateNameSession(level, 20, seeded(seed))) {
          positions.add(q.options.indexOf(q.target));
          const set = distractors.get(q.target) ?? new Set<string>();
          for (const id of q.options) if (id !== q.target) set.add(id);
          distractors.set(q.target, set);
        }
      expect([...positions].sort()).toEqual(level === 4 ? [0, 1] : [0, 1, 2, 3]);
      for (const id of POKEMON_PICTURES) expect(distractors.get(id)?.size).toBe(14);
    }
  });

  test('size 20: the 5 extra Pokémon vary and can include the 15th one (not only its neighbours)', () => {
    const lastAgain = new Set<number>();
    for (let seed = 1; seed <= 2000; seed++) {
      const targets = generateNameSession(5, 20, seeded(seed)).map((q) => q.target);
      const at = targets.indexOf(targets[14], 15);
      if (at > 0) lastAgain.add(at);
    }
    // Position 16 (index 15) is never the 15th Pokémon; positions 17-20 can be.
    expect([...lastAgain].sort()).toEqual([16, 17, 18, 19]);
  });

  test('rejects unsupported settings', () => {
    expect(() => generateNameSession(4, 7)).toThrow(RangeError);
    expect(() => generateNameSession(5, 15)).toThrow(RangeError);
    expect(() => generateNameSession(3 as 4, 10)).toThrow(RangeError);
    expect(() => generateNameSession(6 as 5, 10)).toThrow(RangeError);
  });

  test('checkName: empty choice is invalid input, otherwise right or wrong', () => {
    const [q] = generateNameSession(5, 5, seeded(4));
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
