import { expect, test } from 'vitest';
import { LOGIC_LEVELS } from './bearPath';
import { isPatternLevel, LOGIC_MENU_LEVELS } from './levels';
import { isPexesoLevel } from './pexeso';

// SCRUM-335 RF-17: one type for the Logic menu's levels and a named predicate for patterns.

test('the Logic menu is levels 1-8 in order', () => {
  expect(LOGIC_MENU_LEVELS).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
});

test('every menu level belongs to one game: 1-2 bear path, 3-5 patterns, 6-8 Pexeso', () => {
  const game = (level: number) =>
    isPexesoLevel(level) ? 'pexeso' : isPatternLevel(level) ? 'patterns' : 'bear-path';
  expect(LOGIC_MENU_LEVELS.map(game)).toEqual([
    'bear-path',
    'bear-path',
    'patterns',
    'patterns',
    'patterns',
    'pexeso',
    'pexeso',
    'pexeso',
  ]);
  for (const level of LOGIC_MENU_LEVELS) {
    // The old check: patterns were the non-Pexeso levels from 3 up.
    expect(isPatternLevel(level)).toBe(!isPexesoLevel(level) && level >= 3);
    expect(game(level) === 'bear-path').toBe((LOGIC_LEVELS as readonly number[]).includes(level));
  }
  expect([0, 9, 2.5].some(isPatternLevel)).toBe(false);
});
