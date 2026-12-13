import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import App from './App';
import { openSubject, openTopic } from './testing/openMathematics';
import { button, heading } from './testing/ui';

// SCRUM-403: English is a subject with one topic, Words (today's English levels 1-3); the
// Pokémon names levels moved to Memory.
const openWords = () => openTopic('words');

test('English subject screen: one topic card, Words, with its line and ages', () => {
  render(<App />);
  openSubject('english');
  expect(heading()).toHaveTextContent('What shall we try?');
  expect(document.activeElement).toBe(heading());
  const words = button(/^Words$/);
  expect(words).toHaveAccessibleDescription('Listen, choose and write English words Ages 5 to 9');
  expect(document.querySelectorAll('.course-options .course-option')).toHaveLength(1);
});

test('Words shows three levels, 5/10/20 and focuses its heading', () => {
  render(<App />);
  openWords();
  expect(heading()).toHaveTextContent('Words');
  expect(document.activeElement).toBe(heading());
  const levels = screen.getAllByRole('radio', { name: /^Level / });
  expect(levels.map((r) => r.closest('label')!.querySelector('.level-title')!.textContent)).toEqual(
    [
      'Level 1 · Listen and choose',
      'Level 2 · Listen and choose: similar-sounding words',
      'Level 3 · Listen and write',
    ],
  );
  expect(levels[0]).toBeChecked();
  expect(screen.queryByText(/coming soon/i)).toBeNull();
  for (const n of [5, 10, 20])
    expect(screen.getByRole('radio', { name: `${n} exercises` })).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: '10 exercises' })).toBeChecked();
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
});

test('Words level 3 starts the listen-and-write screen', () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  render(<App />);
  openWords();
  fireEvent.click(screen.getByRole('radio', { name: /^Level 3 / }));
  const start = button(/Let’s listen/);
  expect(start).not.toHaveAttribute('aria-disabled');
  fireEvent.click(start);
  expect(screen.getByRole('textbox', { name: 'Write the word you hear' })).toBeInTheDocument();
  expect(screen.getByRole('progressbar')).toBeInTheDocument();
  vi.restoreAllMocks();
});

test('Words is localized and keeps its page and choices across a language switch', () => {
  render(<App />);
  openWords();
  fireEvent.click(screen.getByRole('radio', { name: /^Level 2 / }));
  fireEvent.click(screen.getByRole('radio', { name: '5 exercises' }));
  fireEvent.click(button('Settings'));
  fireEvent.click(button('Slovenčina'));
  fireEvent.click(button('Zavrieť nastavenia'));
  expect(heading()).toHaveTextContent('Slovíčka');
  expect(document.querySelector('.eyebrow')).toHaveTextContent('Angličtina');
  expect(screen.getByRole('radio', { name: /^Úroveň 2 · Počúvaj a vyber: podobne/ })).toBeChecked();
  expect(screen.getByRole('radio', { name: /^5 / })).toBeChecked();
  expect(screen.queryByText(/čoskoro/i)).toBeNull();
});

test('Back: topic → subject → Home; English and maths choices stay separate', () => {
  render(<App />);
  openTopic('add-subtract');
  fireEvent.click(screen.getByRole('radio', { name: /^Level 4 / }));
  fireEvent.click(button('Back'));
  expect(heading()).toHaveTextContent('What shall we try?');
  expect(document.activeElement).toBe(heading());
  fireEvent.click(button('Back to courses'));
  openWords();
  fireEvent.click(screen.getByRole('radio', { name: /^Level 3 / }));
  fireEvent.click(button('Back'));
  fireEvent.click(button('Back to courses'));
  expect(heading()).toHaveTextContent('What shall we learn today?');
  expect(document.activeElement).toBe(heading());
  openTopic('add-subtract');
  expect(screen.getByRole('radio', { name: /^Level 4 / })).toBeChecked();
  fireEvent.click(button('Back'));
  fireEvent.click(button('Back to courses'));
  openWords();
  expect(screen.getByRole('radio', { name: /^Level 3 / })).toBeChecked();
});
