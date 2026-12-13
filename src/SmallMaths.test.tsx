import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import App from './App';
import * as math from './math/engine';
import { openMathematics, openSmallMaths } from './testing/openMathematics';
import { button, heading } from './testing/ui';

// SCRUM-141: Small maths holds the old level 0 (count the pictures), shown as Level 1.

test('the Maths subject offers Small maths, Add & subtract and Multiply & divide in this order', () => {
  render(<App />);
  fireEvent.click(button('Maths'));
  const titles = [...document.querySelectorAll('.course-title')].map(
    (e) => e.firstChild!.textContent,
  );
  expect(titles).toEqual(['Small maths', 'Add & subtract', 'Multiply & divide']);
});

test('Small maths menu: Levels 1-3 (SCRUM-156, SCRUM-164), Level 1 first, default size 10, own heading', () => {
  const { container } = render(<App />);
  openSmallMaths();
  expect(heading()).toHaveTextContent('Small maths');
  expect(document.activeElement).toBe(heading());
  expect(container.querySelectorAll('input[name="level"]')).toHaveLength(3);
  const level = screen.getByRole('radio', { name: /^Level 1 · Count the pictures/ });
  expect(level).toBeChecked();
  expect(container.querySelector('.level-number')).toHaveTextContent('1');
  expect(screen.getByRole('radio', { name: /^Level 2 · Take away/ })).not.toBeChecked();
  expect(screen.getByRole('radio', { name: '10 exercises' })).toBeChecked();
});

test('Small maths practice is the picture counting exercise labelled Level 1', () => {
  const { container } = render(<App />);
  openSmallMaths();
  fireEvent.click(button('Let’s count'));
  expect(container.querySelector('.level-pill')).toHaveTextContent('Level 1');
  expect(container.querySelector('.picture-equation')).not.toBeNull();
  // Sums stay up to 6, like the old level 0.
  const terms = [...container.querySelectorAll('[data-term]')]
    .map((term) => Number(term.textContent))
    .filter((n) => !Number.isNaN(n));
  for (const n of terms) expect(n).toBeLessThanOrEqual(6);
});

test('Maths practice keeps its level numbers and no pictures', () => {
  const { container } = render(<App />);
  openMathematics();
  fireEvent.click(screen.getByRole('radio', { name: /^Level 3 / }));
  fireEvent.click(button('Let’s count'));
  expect(container.querySelector('.level-pill')).toHaveTextContent('Level 3');
  expect(container.querySelector('.picture-equation')).toBeNull();
});

test('each maths topic keeps its own count; Back returns to the Maths subject, then Home', () => {
  render(<App />);
  openSmallMaths();
  fireEvent.click(screen.getByRole('radio', { name: '20 exercises' }));
  fireEvent.click(button('Back'));
  expect(heading()).toHaveTextContent('What shall we try?');
  fireEvent.click(button('Back to courses'));
  expect(heading()).toHaveTextContent('What shall we learn today?');
  openMathematics();
  expect(screen.getByRole('radio', { name: '10 exercises' })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: '5 exercises' }));
  fireEvent.click(button('Back'));
  fireEvent.click(button('Back to courses'));
  openSmallMaths();
  expect(screen.getByRole('radio', { name: '20 exercises' })).toBeChecked();
  // Leaving a Small maths lesson returns to the Small maths menu.
  fireEvent.click(button('Let’s count'));
  fireEvent.click(button('Choose level'));
  expect(heading()).toHaveTextContent('Small maths');
});

test('Small maths in Slovak', () => {
  render(<App />);
  fireEvent.click(button('Settings'));
  fireEvent.click(button('Slovenčina'));
  fireEvent.click(button('Zavrieť nastavenia'));
  openSmallMaths();
  expect(heading()).toHaveTextContent('Malá matematika');
  expect(screen.getByRole('radio', { name: /^Úroveň 1 · Počítame obrázky/ })).toBeChecked();
});

test('Play again: a new Small maths lesson (pictures, Level 1) at its first exercise', () => {
  const generate = vi
    .spyOn(math, 'generateSession')
    .mockImplementation((level, size) =>
      Array(size).fill({ level, operation: '+', values: [1, 2, 3], blank: 2 }),
    );
  const { container } = render(<App />);
  openSmallMaths();
  fireEvent.click(screen.getByRole('radio', { name: '5 exercises' }));
  fireEvent.click(button('Let’s count'));
  while (!container.querySelector('.summary')) {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '3' } });
    fireEvent.click(button('Check answer'));
    fireEvent.click(button(/Next exercise|See how you did/));
  }
  fireEvent.click(button('Play again'), { detail: 1 });
  expect(generate).toHaveBeenCalledTimes(2);
  expect(generate).toHaveBeenLastCalledWith(0, 5);
  expect(screen.getByText('Exercise 1 of 5')).toBeInTheDocument();
  expect(container.querySelector('.level-pill')).toHaveTextContent('Level 1');
  expect(container.querySelector('.picture-equation')).not.toBeNull();
  vi.restoreAllMocks();
});
