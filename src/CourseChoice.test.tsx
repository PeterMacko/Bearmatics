import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from './App';
import { copy } from './i18n';
import { SUBJECTS, subjectTopics } from './menuTree';
import { openSubject } from './testing/openMathematics';
import { button, heading } from './testing/ui';

// SCRUM-403: Home shows Bear picks, the four subjects and Games for two; a subject shows its
// topics; a topic its level menu.
let now = 1000;
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => vi.restoreAllMocks());

const cardTitles = () =>
  [...document.querySelectorAll('.course-options .course-title')].map(
    (e) => e.firstChild!.textContent,
  );

test('Home: Bear picks, Maths, Logic, Memory, English, Games for two and nothing else to start', () => {
  render(<App />);
  expect(heading()).toHaveTextContent('What shall we learn today?');
  expect(cardTitles()).toEqual(['Maths', 'Logic', 'Memory', 'English', 'Games with friends']);
  expect(button('Maths')).toHaveAccessibleDescription('Count, add, subtract, multiply and divide');
  expect(button('Logic')).toHaveAccessibleDescription(
    'Plan the way, find what comes next, find hidden words, draw a trail',
  );
  expect(button('Memory')).toHaveAccessibleDescription('Find the pairs, remember the names');
  expect(button('English')).toHaveAccessibleDescription('Listen to English words and learn them');
  expect(screen.getAllByRole('listitem').at(-1)).toContainElement(button('Games with friends'));
  // Subject cards carry no ages.
  expect(document.querySelector('.course-options .course-tag')).toBeNull();
  // SCRUM-309: "Bear picks a game" above the cards (the only other start button).
  expect(button('Bear picks a game')).toHaveAccessibleDescription('Games for your age');
  expect(screen.getByRole('list', { name: 'Subjects' })).not.toContainElement(
    button('Bear picks a game'),
  );
  // Bear picks button first in the DOM (and keyboard) order, then the cards.
  const buttons = [...document.querySelectorAll('.workspace button')].map(
    (b) => b.getAttribute('aria-labelledby') ?? '',
  );
  expect(buttons).toEqual([
    'bear-picks-title',
    'subject-maths-title',
    'subject-logic-title',
    'subject-memory-title',
    'subject-english-title',
    'course-duo-title',
  ]);
  // Every card picture is decorative.
  for (const svg of document.querySelectorAll('.course-icon svg'))
    expect(svg).toHaveAttribute('aria-hidden', 'true');
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.queryByRole('button', { name: /Back/ })).toBeNull();
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
  // First load does not steal focus.
  expect(document.activeElement).toBe(document.body);
});

test('Home in Slovak: Matematika, Logika, Pamäť, Angličtina, Hry pre dvoch', () => {
  render(<App startRoute={{ language: 'sk', screen: { name: 'home' } }} />);
  expect(heading()).toHaveTextContent('Čo sa dnes naučíme?');
  expect(cardTitles()).toEqual(['Matematika', 'Logika', 'Pamäť', 'Angličtina', 'Hry s kamarátmi']);
  expect(button('Pamäť')).toHaveAccessibleDescription('Nájdi dvojice, zapamätaj si mená');
  expect(button('Medveď vyberie hru')).toHaveAccessibleDescription('Hry pre tvoj vek');
  expect(screen.getByRole('list', { name: 'Predmety' })).toBeInTheDocument();
  // SCRUM-408 (code review L3/L7): no "course" wording left on Home and the subject screen.
  expect(document.querySelector('.course-choice .intro')).toHaveTextContent(
    'Vyber si predmet a môžeme začať.',
  );
  fireEvent.click(button('Logika'));
  expect(document.querySelector('.app-bar .back-button')).toHaveAccessibleName('Späť');
});

test('Home and the subject screen in English: subject wording, plain Back', () => {
  render(<App />);
  expect(document.querySelector('.course-choice .intro')).toHaveTextContent(
    'Pick a subject to start.',
  );
  expect(screen.getByRole('list', { name: 'Subjects' })).toBeInTheDocument();
  fireEvent.click(button('Logic'));
  expect(document.querySelector('.app-bar .back-button')).toHaveAccessibleName('Back');
});

test.each(['en', 'sk'] as const)(
  'every subject (%s) shows exactly its topics, in order, with icon, line and age range',
  (lang) => {
    const t = copy[lang];
    render(<App startRoute={{ language: lang, screen: { name: 'home' } }} />);
    for (const subject of SUBJECTS) {
      openSubject(subject, lang);
      expect(heading()).toHaveTextContent(t.tree.subjectChoose);
      expect(document.activeElement).toBe(heading());
      expect(document.querySelector('.menu-heading .eyebrow')).toHaveTextContent(
        t.tree.subjects[subject].name,
      );
      expect(document.querySelector('.menu-heading .intro')).toHaveTextContent(
        t.tree.subjects[subject].line,
      );
      const topics = subjectTopics(subject);
      expect(cardTitles()).toEqual(topics.map((topic) => t.tree.topics[topic].name));
      for (const topic of topics) {
        // The accessible name is exactly the visible name (the age tag is hidden from it).
        const card = button(new RegExp(`^${t.tree.topics[topic].name.replace('?', '\\?')}$`));
        expect(card).toHaveClass(`topic-${topic}`);
        expect(card.querySelector('.course-icon svg')).toHaveAttribute('aria-hidden', 'true');
        const tag = card.querySelector('.course-tag')!;
        expect(tag).toHaveAttribute('aria-hidden', 'true');
        const [from, to] = tag.textContent!.split('–');
        expect(card).toHaveAccessibleDescription(
          `${t.tree.topics[topic].line} ${t.levelAges.replace('{from}', from).replace('{to}', to)}`,
        );
      }
      fireEvent.click(button(t.account.back));
      expect(heading()).toHaveTextContent(t.courseChoose);
    }
  },
);

test('topic age ranges are the from–to of their levels', () => {
  render(<App />);
  const ages: Record<string, string> = {};
  for (const subject of SUBJECTS) {
    openSubject(subject, 'en');
    for (const card of document.querySelectorAll('.course-options .course-option'))
      ages[
        card.firstElementChild!.nextElementSibling!.firstElementChild!.firstChild!.textContent!
      ] = card.querySelector('.course-tag')!.textContent!;
    fireEvent.click(button('Back'));
  }
  expect(ages).toEqual({
    'Small maths': '5–7',
    'Add & subtract': '6–9',
    'Multiply & divide': '8–9',
    'Honey hunt': '5–9',
    'What comes next?': '5–8',
    'Word search': '5–9',
    'Number trail': '5–9',
    'Matching pairs': '5–9',
    'Pokémon names': '5–8',
    Words: '5–9',
  });
});

test('a topic opens its level menu: eyebrow = subject, title = topic, intro = topic line', () => {
  render(<App />);
  openSubject('maths', 'en');
  fireEvent.click(button(/^Add & subtract/));
  expect(heading()).toHaveTextContent('Add & subtract');
  expect(document.activeElement).toBe(heading());
  expect(document.querySelector('.menu-heading .eyebrow')).toHaveTextContent('Maths');
  expect(document.querySelector('.menu-heading .intro')).toHaveTextContent('Up to 10, 20 and 100');
  expect(screen.getAllByRole('radio', { name: /^Level / })).toHaveLength(5);
  expect(screen.getByRole('radio', { name: /^Level 1 / })).toBeChecked();
  expect(screen.getByRole('radio', { name: '10 exercises' })).toBeChecked();
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
});

test('Back: topic menu → subject → Home, focusing each heading; the maths level and count stay', () => {
  render(<App />);
  openSubject('maths', 'en');
  fireEvent.click(button(/^Add & subtract/));
  fireEvent.click(screen.getByRole('radio', { name: /^Level 5 / }));
  fireEvent.click(screen.getByRole('radio', { name: '20 exercises' }));
  fireEvent.click(button('Back'));
  expect(heading()).toHaveTextContent('What shall we try?');
  expect(document.activeElement).toBe(heading());
  fireEvent.click(button('Back'));
  expect(heading()).toHaveTextContent('What shall we learn today?');
  expect(document.activeElement).toBe(heading());
  openSubject('maths', 'en');
  fireEvent.click(button(/^Add & subtract/));
  expect(screen.getByRole('radio', { name: /^Level 5 / })).toBeChecked();
  expect(screen.getByRole('radio', { name: '20 exercises' })).toBeChecked();
});

test('leaving practice returns to the topic menu, not the subject or Home', () => {
  render(<App />);
  openSubject('maths', 'en');
  fireEvent.click(button(/^Add & subtract/));
  fireEvent.click(button('Let’s count'));
  fireEvent.click(button('Choose level'));
  expect(heading()).toHaveTextContent('Add & subtract');
  expect(button('Back')).toBeInTheDocument();
});

test('a double tap on a subject card opens no topic card (the rest of the tap is ignored)', () => {
  render(<App />);
  // A pointer tap on Logic; the second tap of the double tap lands on the first topic card.
  fireEvent.click(button('Logic'), { detail: 1 });
  expect(heading()).toHaveTextContent('What shall we try?');
  fireEvent.click(button(/^Honey hunt/), { detail: 2 });
  expect(heading()).toHaveTextContent('What shall we try?');
  // Firefox touch: the second tap comes as a fresh detail-1 click within the settle time.
  now += 300;
  fireEvent.click(button(/^Honey hunt/), { detail: 1 });
  expect(heading()).toHaveTextContent('What shall we try?');
  // Keyboard activation (detail 0) always works; a deliberate tap after the settle time too.
  fireEvent.click(button(/^Honey hunt/), { detail: 0 });
  expect(heading()).toHaveTextContent('Honey hunt');
  fireEvent.click(button('Back'));
  now += 700;
  fireEvent.click(button(/^What comes next/), { detail: 1 });
  expect(heading()).toHaveTextContent('What comes next?');
});

test('a subject screen entered by Back takes topic taps at once', () => {
  render(<App />);
  fireEvent.click(button('Logic'), { detail: 1 });
  now += 700;
  fireEvent.click(button(/^Honey hunt/), { detail: 1 });
  fireEvent.click(button('Back'));
  fireEvent.click(button(/^Word search/), { detail: 1 });
  expect(heading()).toHaveTextContent('Word search');
});
