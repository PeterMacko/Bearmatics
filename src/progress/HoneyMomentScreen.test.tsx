import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { copy } from '../i18n';
import { REDUCED_HOLD_MS, WARM_UP_MS } from './honey/times';
import HoneyMomentScreen from './HoneyMomentScreen';
import type { HoneyMoment } from './useHoneySummary';

// SCRUM-467/468: the summary's honey full screens and their lines (fails on 6cf36e5: there
// was no full screen in the app).

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const show = (language: 'en' | 'sk', moment: HoneyMoment, onDone = vi.fn()) => {
  render(<HoneyMomentScreen t={copy[language].points} moment={moment} open onDone={onDone} />);
  return onDone;
};
const warm = (cost: number, days = 12): HoneyMoment => ({
  kind: 'warm',
  from: days,
  to: days,
  cost,
});

test.each([
  ['en', 1, 'Honey warmed up! −1 point'],
  ['en', 14, 'Honey warmed up! −14 points'],
  ['sk', 1, 'Med je zohriaty! −1 bod'],
  ['sk', 3, 'Med je zohriaty! −3 body'],
  ['sk', 14, 'Med je zohriaty! −14 bodov'],
] as const)('warm-up %s cost %i: "%s"', (language, cost, line) => {
  show(language, warm(cost));
  const dialog = screen.getByRole('dialog', { name: line });
  expect(dialog.getAttribute('data-kind')).toMatch(/^warm-/);
  expect(dialog).toHaveTextContent(line);
});

test.each([
  [3, 'warm-jars'],
  [45, 'warm-jars'],
  [130, 'warm-hive'],
])('warm-up at %i days: %s', (days, kind) => {
  show('en', warm(5, days));
  const dialog = screen.getByRole('dialog');
  expect(dialog).toHaveAttribute('data-kind', kind);
  expect(!!dialog.querySelector('.honey-hive')).toBe(days >= 120);
});

test('warm-up closes by itself; a tap skips it only after 600 ms', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const onDone = show('en', warm(5));
  fireEvent.click(screen.getByRole('dialog'), { detail: 1 });
  expect(onDone).not.toHaveBeenCalled();
  act(() => void vi.advanceTimersByTime(WARM_UP_MS - 1));
  expect(onDone).not.toHaveBeenCalled();
  act(() => void vi.advanceTimersByTime(1));
  expect(onDone).toHaveBeenCalledTimes(1);
});

test('reduce motion: the warm-up shows the final picture and still closes by itself', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const onDone = show('en', warm(5));
  expect(screen.getByRole('dialog')).toHaveAttribute('data-still', 'true');
  act(() => void vi.advanceTimersByTime(REDUCED_HOLD_MS));
  expect(onDone).toHaveBeenCalledTimes(1);
});

test('nothing for drops or when closed', () => {
  const { rerender } = render(
    <HoneyMomentScreen
      t={copy.en.points}
      moment={{ kind: 'drops', from: 3, to: 4, cost: 0 }}
      open
      onDone={() => {}}
    />,
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  rerender(
    <HoneyMomentScreen t={copy.en.points} moment={warm(3)} open={false} onDone={() => {}} />,
  );
  expect(screen.queryByRole('dialog')).toBeNull();
});
