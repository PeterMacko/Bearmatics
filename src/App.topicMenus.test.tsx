import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from './App';
import { openSubject } from './testing/openMathematics';
import { button, heading } from './testing/ui';

// SCRUM-408 (code review L1, L2): each topic's level menu keeps its own level and count while
// the app runs, and a double tap on a topic card chooses nothing in the menu that opens.
let now = 1000;
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const radio = (name: string | RegExp) => screen.getByRole('radio', { name });
const level = (n: number) => radio(new RegExp(`^Level ${n} `));
const size = (n: number) => radio(`${n} exercises`);
// The bar's Back (its label differs per screen).
const back = () => fireEvent.click(document.querySelector('.app-bar .back-button')!);

test('sibling topics keep their own level and count (Add & subtract ↔ Multiply & divide)', () => {
  render(<App />);
  openSubject('maths', 'en');
  fireEvent.click(button(/^Add & subtract/));
  fireEvent.click(level(3));
  fireEvent.click(size(20));
  back();
  fireEvent.click(button(/^Multiply & divide/));
  // A topic opened for the first time: its first level and the first count (10).
  expect(level(1)).toBeChecked();
  expect(size(10)).toBeChecked();
  fireEvent.click(level(2));
  fireEvent.click(size(5));
  back();
  fireEvent.click(button(/^Add & subtract/));
  expect(level(3)).toBeChecked();
  expect(size(20)).toBeChecked();
  back();
  fireEvent.click(button(/^Multiply & divide/));
  expect(level(2)).toBeChecked();
  expect(size(5)).toBeChecked();
});

test('Words and Pokémon names (one engine, two subjects) keep their own level and count', () => {
  render(<App />);
  openSubject('english', 'en');
  fireEvent.click(button(/^Words/));
  fireEvent.click(level(3));
  fireEvent.click(size(5));
  back();
  back();
  openSubject('memory', 'en');
  fireEvent.click(button(/^Pokémon names/));
  expect(level(1)).toBeChecked();
  expect(size(10)).toBeChecked();
  fireEvent.click(size(20));
  back();
  back();
  openSubject('english', 'en');
  fireEvent.click(button(/^Words/));
  expect(level(3)).toBeChecked();
  expect(size(5)).toBeChecked();
});

test('Honey hunt and What comes next? keep their own level and count', () => {
  render(<App />);
  openSubject('logic', 'en');
  fireEvent.click(button(/^What comes next/));
  fireEvent.click(level(2));
  fireEvent.click(size(20));
  back();
  fireEvent.click(button(/^Honey hunt/));
  expect(level(1)).toBeChecked();
  expect(size(10)).toBeChecked();
  back();
  fireEvent.click(button(/^What comes next/));
  expect(level(2)).toBeChecked();
  expect(size(20)).toBeChecked();
});

test('a double tap on a topic card chooses no level and starts nothing in its menu', () => {
  render(<App />);
  openSubject('maths', 'en');
  now += 700;
  // A pointer tap opens Add & subtract; the rest of the double tap lands on a level row.
  fireEvent.click(button(/^Add & subtract/), { detail: 1 });
  expect(heading()).toHaveTextContent('Add & subtract');
  const row = level(3).closest('label')!;
  fireEvent.click(row, { detail: 2 });
  expect(level(1)).toBeChecked();
  // Firefox touch: the second tap comes as a fresh detail-1 click within the settle time.
  now += 300;
  fireEvent.click(row, { detail: 1 });
  expect(level(1)).toBeChecked();
  // The age badge chooses its row like a tap on it: not within the settle time either.
  fireEvent.click(row.querySelector('.level-age')!, { detail: 1 });
  expect(level(1)).toBeChecked();
  // Start under the finger: nothing starts.
  fireEvent.click(button('Let’s count'), { detail: 2 });
  fireEvent.click(button('Let’s count'), { detail: 1 });
  expect(heading()).toHaveTextContent('Add & subtract');
  expect(document.querySelector('.viewport-progress')).toBeNull();
  // Chromium sends the second click of a double click to the radio itself.
  fireEvent.click(level(3), { detail: 2 });
  expect(level(1)).toBeChecked();
  // Keyboard activation (Space on the radio: click detail 0) always works.
  fireEvent.click(level(3), { detail: 0 });
  expect(level(3)).toBeChecked();
  // After the settle time a deliberate tap works.
  now += 700;
  fireEvent.click(level(4).closest('label')!, { detail: 1 });
  expect(level(4)).toBeChecked();
  fireEvent.click(button('Let’s count'), { detail: 1 });
  expect(document.querySelector('.viewport-progress')).not.toBeNull();
});

test('a topic menu entered another way (keyboard, Back) takes taps at once', () => {
  render(<App />);
  openSubject('maths', 'en');
  // Enter on the topic card (detail 0): no settle time in the menu.
  fireEvent.click(button(/^Add & subtract/), { detail: 0 });
  fireEvent.click(level(2).closest('label')!, { detail: 1 });
  expect(level(2)).toBeChecked();
  back();
  now += 700;
  // A pointer tap, then at once Back and the keyboard into the menu again: the tap's settle
  // time belongs to that first entry only.
  fireEvent.click(button(/^Add & subtract/), { detail: 1 });
  back();
  fireEvent.click(button(/^Add & subtract/), { detail: 0 });
  now += 100;
  fireEvent.click(level(5).closest('label')!, { detail: 1 });
  expect(level(5)).toBeChecked();
});
