import { render } from '@testing-library/react';
import { expect, test } from 'vitest';
import { copy } from '../i18n';
import StreakChip from './StreakChip';
import SummaryStreak from './SummaryStreak';
import { animationNodes } from '../testing/animationNodes';

// SCRUM-466: still honey pictures replace the flame/ice in the top bar and on the summary
// (fails on 6cf36e5: the bar and summary drew the flame/ice StreakIcon).

const chip = (streak: number, frozen: boolean, today: boolean) =>
  render(
    <StreakChip t={copy.en.points} streak={{ streak, frozen, today }} />,
  ).container.querySelector('.streak-chip')!;

test.each([
  // days, frozen, today, look, viewBox (one jar is cropped narrower)
  [0, false, false, 'faded', '4 0 22 32'],
  [3, false, true, 'normal', '4 0 22 32'],
  [3, false, false, 'faded', '4 0 22 32'],
  [31, false, true, 'normal', '0 0 30 32'],
  [85, true, false, 'frozen', '0 0 30 32'],
  [120, false, true, 'normal', '0 0 30 32'],
  [365, true, false, 'frozen', '0 0 30 32'],
] as const)(
  'bar: %i days frozen=%s today=%s: the %s still honey',
  (days, frozen, today, look, box) => {
    const el = chip(days, frozen, today);
    expect(el).toHaveClass('streak-chip', look);
    const icon = el.querySelector('svg.honey-icon')!;
    expect(icon).toHaveClass(look);
    expect(icon.getAttribute('viewBox')).toBe(box);
    expect(icon.getAttribute('height')).toBe('28');
    // The hive at 120+, jars below.
    expect(!!icon.querySelector('.honey-hive')).toBe(days >= 120);
    expect(animationNodes(el)).toEqual([]);
  },
);

test('summary: the 44 px still honey picture of the shown number, nothing moving in it', () => {
  const { container } = render(
    <SummaryStreak
      t={copy.en.points}
      before={29}
      streak={{ streak: 30, frozen: false, today: true }}
    />,
  );
  const icon = container.querySelector('svg.honey-icon')!;
  expect(icon.getAttribute('height')).toBe('44');
  // First the old number (one full jar).
  expect(icon.getAttribute('viewBox')).toBe('4 0 22 32');
  expect(animationNodes(icon)).toEqual([]);
});
