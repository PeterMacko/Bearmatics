import { expect, test } from 'vitest';
import { copy } from '../i18n';
import { boardLabel, slotsLabel, walkMessage } from './logicText';

// SCRUM-335 W3c (review RF-11): the Logic lesson's texts as pure functions.
const t = copy.en;

test('boardLabel: bear and honey from 1, then one stone or several', () => {
  const bear = { row: 0, col: 1 };
  const honey = { row: 3, col: 4 };
  expect(boardLabel(t, { bear, honey })).toBe('Bear: row 1, column 2. Honey: row 4, column 5.');
  expect(boardLabel(t, { bear, honey, stones: [] })).toBe(
    'Bear: row 1, column 2. Honey: row 4, column 5.',
  );
  expect(boardLabel(t, { bear, honey, stones: [{ row: 2, col: 2 }] })).toBe(
    'Bear: row 1, column 2. Honey: row 4, column 5. Stone: row 3, column 3.',
  );
  expect(
    boardLabel(t, {
      bear,
      honey,
      stones: [
        { row: 2, col: 2 },
        { row: 0, col: 0 },
      ],
    }),
  ).toBe(
    'Bear: row 1, column 2. Honey: row 4, column 5. Stones: row 3, column 3 and row 1, column 1.',
  );
});

test('slotsLabel: the arrows in words, or none yet', () => {
  expect(slotsLabel(t, [])).toBe('Arrows: none yet');
  expect(slotsLabel(t, ['up', 'right'])).toBe(`Arrows: ${t.arrowWords.up}, ${t.arrowWords.right}`);
});

test.each([
  ['correct', null, t.logicCorrect],
  ['correct', 'stone', t.logicCorrect],
  ['incorrect', 'stone', t.logicStoneBumped],
  ['incorrect', 'bumped', t.logicBumped],
  ['incorrect', 'missed', t.logicIncorrect],
  ['incorrect', null, t.logicIncorrect],
  ['ready', 'bumped', ''],
  ['invalid', null, ''],
] as const)('walkMessage %s / %s', (feedback, outcome, text) => {
  expect(walkMessage(t, feedback, outcome)).toBe(text);
});
