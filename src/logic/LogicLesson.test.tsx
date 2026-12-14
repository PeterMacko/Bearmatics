import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openSubject, openTopic } from '../testing/openMathematics';
import App from '../App';
import { fakeServer, reply } from '../testing/fakeServer';
import { advance, button, heading, tap } from '../testing/ui';
import * as bearPath from './bearPath';
import type { BearPuzzle } from './bearPath';
import { DEMO_MS } from '../lesson/PictureDemo';
import { BACK_MS, STEP_MS, WALK_START_MS } from './useBearWalk';
import { multiplierFor } from '../progress/multipliers';
import { FeedbackAudio } from '../audio';
import { openLogic } from '../testing/openCourse';

// SCRUM-262: Logic course, level 1 "Bear goes to the honey".

const at = (row: number, col: number) => ({ row, col });
/** Bear at row 2, column 1; honey at row 3, column 3 (1-based): right, right, down. */
const PUZZLE: BearPuzzle = { bear: at(1, 0), honey: at(2, 2) };
const board = () => document.querySelector<HTMLElement>('.logic-board')!;
const bear = () => document.querySelector<HTMLElement>('.logic-bear')!;
const bearCell = () => [
  bear().style.getPropertyValue('--row'),
  bear().style.getPropertyValue('--col'),
];
const slots = () => screen.getByRole('list', { name: /^Arrows:/ });
const feedback = () => document.getElementById('answer-feedback')!;
const paws = () => document.querySelectorAll('.logic-cell[data-paw]').length;
const key = (k: string, target: Element = document.body) => fireEvent.keyDown(target, { key: k });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(bearPath, 'generateBearSession').mockImplementation((size) =>
    Array.from({ length: size }, () => PUZZLE),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Starts a lesson and lets the demo finish. */
function startLesson(size = '5 exercises') {
  openLogic();
  fireEvent.click(screen.getByRole('radio', { name: size }));
  tap('Let’s plan');
  advance(DEMO_MS + 10);
}
function plan(...arrows: string[]) {
  for (const arrow of arrows) tap(arrow);
}
/** Go, then the whole walk (and the walk back after a wrong try). */
function go() {
  tap('Go');
  advance(STEP_MS * 7 + BACK_MS + 200);
}

test('Home: the Logic subject card (EN and SK); its screen lists Honey hunt, What comes next?, Word search, Number trail', () => {
  render(<App />);
  const titles = [...document.querySelectorAll('.course-title')].map((e) => e.textContent);
  // SCRUM-403: the subjects; SCRUM-368: "Games for two" (not a subject) is the last card.
  expect(titles).toEqual(['Maths', 'Logic', 'Memory', 'English', 'Games for two']);
  expect(button('Logic')).toHaveAccessibleDescription(
    'Plan the way, find what comes next, find hidden words, draw a number trail',
  );
  expect(document.querySelector('.subject-logic .course-icon svg')).not.toBeNull();
  openSubject('logic', 'en');
  expect(heading()).toHaveTextContent('What shall we try?');
  expect(
    [...document.querySelectorAll('.course-title')].map((e) => e.firstChild!.textContent),
  ).toEqual(['Honey hunt', 'What comes next?', 'Word search', 'Number trail']);
  expect(document.querySelector('.topic-number-trail .course-icon svg')).not.toBeNull();
  expect(document.querySelector('.topic-honey-hunt .course-icon svg')).not.toBeNull();
  fireEvent.click(button('Back'));
  fireEvent.click(button('Settings'));
  fireEvent.click(button('Slovenčina'));
  fireEvent.click(button('Zavrieť nastavenia'));
  expect(button('Logika')).toHaveAccessibleDescription(
    'Naplánuj cestu, nájdi, čo príde ďalej, hľadaj skryté slová, kresli číselnú cestičku',
  );
});

test('Honey hunt menu: Level 1, sizes 5/10/20 (10 first), heading focused; Back returns to Logic', () => {
  openLogic();
  expect(heading()).toHaveTextContent('Honey hunt');
  expect(document.activeElement).toBe(heading());
  const level = screen.getByRole('radio', { name: /^Level 1 · Bear goes to the honey/ });
  expect(level).toBeChecked();
  // SCRUM-289: Level 2 "Around the stones" follows Level 1. SCRUM-403: the patterns and the
  // pairs are their own topics now.
  expect(
    screen.getAllByRole('radio', { name: /^Level / }).map((r) => r.closest('label')!.textContent),
  ).toEqual([
    expect.stringMatching(/^1.*Bear goes to the honey.*Plan the way with arrows, up to 4 steps/),
    expect.stringMatching(/^2.*Around the stones.*Find the free way, up to 6 steps/),
  ]);
  expect(screen.getByText('Plan the way with arrows, up to 4 steps')).toBeInTheDocument();
  expect(
    screen
      .getAllByRole('radio', { name: /exercises$/ })
      .map((r) => r.closest('label')!.textContent),
  ).toEqual(['5 exercises', '10 exercises', '20 exercises']);
  expect(screen.getByRole('radio', { name: '10 exercises' })).toBeChecked();
  fireEvent.click(button('Back'));
  expect(heading()).toHaveTextContent('What shall we try?');
  fireEvent.click(button('Back'));
  expect(heading()).toHaveTextContent('What shall we learn today?');
});

test('Slovak level menu and lesson texts', () => {
  render(<App />);
  fireEvent.click(button('Settings'));
  fireEvent.click(button('Slovenčina'));
  fireEvent.click(button('Zavrieť nastavenia'));
  openTopic('honey-hunt', 'sk');
  expect(screen.getByRole('radio', { name: /^Úroveň 1 · Medveď ide po med/ })).toBeChecked();
  expect(screen.getByText('Naplánuj cestu šípkami, najviac 4 kroky')).toBeInTheDocument();
  tap('Poďme plánovať');
  advance(DEMO_MS + 10);
  expect(board()).toHaveAccessibleName('Medveď: riadok 2, stĺpec 1. Med: riadok 3, stĺpec 3.');
  for (const name of [
    'Hore',
    'Dole',
    'Vľavo',
    'Vpravo',
    'Zmazať poslednú šípku',
    'Choď',
    'Ukáž mi',
  ])
    expect(button(name)).toBeInTheDocument();
  plan('Vpravo', 'Vpravo', 'Dole');
  expect(screen.getByRole('list', { name: 'Šípky: vpravo, vpravo, dole' })).toBeInTheDocument();
});

test('the demo plays first and locks the lesson; then the board is focused and read out', () => {
  openLogic();
  tap('Let’s plan');
  expect(
    screen.getByRole('img', {
      name: 'Demo: tap an arrow, then Go, and the bear walks to the honey',
    }),
  ).toBeInTheDocument();
  expect(document.querySelector('.logic-board')).toBeNull();
  plan('Right');
  key('ArrowRight');
  expect(slots()).toHaveAccessibleName('Arrows: none yet');
  advance(DEMO_MS + 10);
  expect(screen.queryByRole('img', { name: /^Demo/ })).toBeNull();
  expect(board()).toHaveAccessibleName('Bear: row 2, column 1. Honey: row 3, column 3.');
  expect(board()).toHaveFocus();
  expect(screen.getByText('Exercise 1 of 10')).toBeInTheDocument();
  expect(heading()).toHaveTextContent('Guide the bear to the honey');
});

test('arrow slots: up to 4, the bear does not move before Go, Remove last; Go needs an arrow', () => {
  startLesson();
  expect(button('Go')).toHaveAttribute('aria-disabled', 'true');
  tap('Go'); // not an attempt: nothing happens
  advance(3000);
  expect(feedback()).toHaveTextContent('');
  expect(bear().querySelector('svg')).toHaveAttribute('data-mood', 'neutral');
  plan('Right', 'Right', 'Down');
  expect(slots()).toHaveAccessibleName('Arrows: right, right, down');
  expect(bearCell()).toEqual(['1', '0']);
  plan('Up', 'Left');
  expect(slots()).toHaveAccessibleName('Arrows: right, right, down, up');
  expect(button('Up')).toHaveAttribute('aria-disabled', 'true');
  tap('Remove last arrow');
  expect(slots()).toHaveAccessibleName('Arrows: right, right, down');
  expect(button('Go')).toHaveAttribute('aria-disabled', 'false');
  expect(bearCell()).toEqual(['1', '0']);
});

test('right: the bear walks cell by cell (current slot marked) and ends on the honey', () => {
  startLesson();
  plan('Right', 'Down', 'Right');
  tap('Go');
  advance(160);
  expect(bearCell()).toEqual(['1', '1']);
  expect(document.querySelector('.arrow-slot[data-current]')).toBe(
    document.querySelectorAll('.arrow-slot')[0],
  );
  // Locked during the walk: arrows, Remove last and a second Go do nothing.
  plan('Up');
  tap('Remove last arrow');
  expect(slots()).toHaveAccessibleName('Arrows: right, down, right');
  advance(STEP_MS);
  expect(bearCell()).toEqual(['2', '1']);
  advance(STEP_MS);
  expect(bearCell()).toEqual(['2', '2']);
  expect(feedback()).toHaveTextContent('');
  advance(STEP_MS);
  expect(feedback()).toHaveTextContent('The bear found the honey! Well done.');
  expect(button('Next exercise')).toHaveFocus();
  expect(paws()).toBe(0);
});

// W3c follow-up 8: the first step comes exactly WALK_START_MS after Go, not a moment earlier.
test('Go: no step at WALK_START_MS - 1 ms, the first step at WALK_START_MS', () => {
  startLesson();
  plan('Right', 'Down', 'Right');
  tap('Go');
  advance(WALK_START_MS - 1);
  expect(bearCell()).toEqual(['1', '0']);
  expect(document.querySelector('.arrow-slot[data-current]')).toBeNull();
  advance(1);
  expect(bearCell()).toEqual(['1', '1']);
  expect(document.querySelector('.arrow-slot[data-current]')).toBe(
    document.querySelectorAll('.arrow-slot')[0],
  );
});

test('wrong (ends elsewhere): paw dots, the bear goes back, arrows stay; a change clears dots', () => {
  startLesson();
  plan('Right', 'Down');
  tap('Go');
  advance(STEP_MS * 2 + 200);
  expect(feedback()).toHaveTextContent(
    'The bear is not at the honey. Fix the arrows and try again.',
  );
  expect(paws()).toBe(2);
  expect(bearCell()).toEqual(['2', '1']);
  advance(BACK_MS);
  expect(bearCell()).toEqual(['1', '0']);
  expect(slots()).toHaveAccessibleName('Arrows: right, down');
  plan('Right');
  expect(paws()).toBe(0);
  expect(feedback()).toHaveTextContent('');
  go();
  expect(feedback()).toHaveTextContent('The bear found the honey!');
});

test('QA271-01: input works as soon as the retry text shows; the bear is on the start, no stale walk back', () => {
  startLesson();
  plan('Right', 'Down');
  tap('Go');
  advance(STEP_MS * 2 + 200);
  expect(feedback()).toHaveTextContent('The bear is not at the honey.');
  expect(bearCell()).toEqual(['2', '1']);
  // At once (no wait for the walk back): the tap adds an arrow and the bear is on the start.
  tap('Right');
  expect(slots()).toHaveAccessibleName('Arrows: right, down, right');
  expect(bearCell()).toEqual(['1', '0']);
  expect(paws()).toBe(0);
  // Go right away: one walk, and the old walk back never pulls the bear to the start mid-walk.
  tap('Go');
  advance(160);
  expect(bearCell()).toEqual(['1', '1']);
  advance(STEP_MS);
  expect(bearCell()).toEqual(['2', '1']);
  advance(200); // past the old walk back (BACK_MS after the retry text): it must not fire
  expect(bearCell()).toEqual(['2', '1']);
  advance(STEP_MS);
  expect(bearCell()).toEqual(['2', '2']);
  advance(STEP_MS);
  expect(feedback()).toHaveTextContent('The bear found the honey!');
});

test('QA271-01: keys, Remove, Go and Show me work right after a wrong walk', () => {
  startLesson();
  plan('Down');
  go();
  key('ArrowRight'); // nothing waits: the walk back was already over
  expect(slots()).toHaveAccessibleName('Arrows: down, right');
  tap('Go');
  advance(STEP_MS * 2 + 200);
  expect(feedback()).toHaveTextContent('The bear is not at the honey.');
  key('ArrowRight');
  expect(slots()).toHaveAccessibleName('Arrows: down, right, right');
  tap('Remove last arrow');
  expect(slots()).toHaveAccessibleName('Arrows: down, right');
  expect(bearCell()).toEqual(['1', '0']);
  tap('Go');
  advance(STEP_MS * 2 + 200);
  expect(feedback()).toHaveTextContent('The bear is not at the honey.');
  expect(bearCell()).toEqual(['2', '1']);
  // Go again with the same plan straight after the result: the bear starts from the start.
  tap('Go');
  expect(bearCell()).toEqual(['1', '0']);
  expect(bear()).toHaveAttribute('data-snap', 'true');
  advance(160);
  expect(bearCell()).toEqual(['2', '0']);
  advance(STEP_MS * 2);
  expect(feedback()).toHaveTextContent('The bear is not at the honey.');
  expect(bearCell()).toEqual(['2', '1']);
  tap('Show me');
  expect(screen.getByRole('img', { name: /^Demo/ })).toBeInTheDocument();
  advance(DEMO_MS + 10);
  expect(bearCell()).toEqual(['1', '0']);
  expect(slots()).toHaveAccessibleName('Arrows: down, right');
  advance(BACK_MS * 2);
  expect(bearCell()).toEqual(['1', '0']);
});

test('wrong: passing over the honey but ending elsewhere is not right', () => {
  startLesson();
  plan('Right', 'Right', 'Down', 'Right');
  go();
  expect(feedback()).toHaveTextContent('The bear is not at the honey.');
  expect(paws()).toBe(4);
});

test('wrong: an arrow off the grid stops the bear at the edge', () => {
  startLesson();
  plan('Left', 'Right', 'Right', 'Down');
  tap('Go');
  advance(200);
  expect(bearCell()).toEqual(['1', '0']);
  expect(bear()).toHaveAttribute('data-bump', 'left');
  advance(STEP_MS + 50);
  expect(feedback()).toHaveTextContent(
    'The bear bumped into the edge. Fix the arrows and try again.',
  );
  expect(paws()).toBe(0);
});

test('keyboard: arrows add, Backspace removes, Enter goes; Enter on a button keeps its meaning', () => {
  startLesson();
  key('ArrowRight');
  key('ArrowRight');
  key('ArrowUp');
  expect(slots()).toHaveAccessibleName('Arrows: right, right, up');
  key('Backspace');
  key('ArrowDown');
  // Enter on a focused button (Show me) is that button's, not Go.
  key('Enter', button('Show me'));
  advance(STEP_MS * 4 + BACK_MS);
  expect(bearCell()).toEqual(['1', '0']);
  expect(feedback()).toHaveTextContent('');
  // Keys are off while a dialog is open.
  fireEvent.click(button('Settings'));
  key('ArrowLeft');
  fireEvent.click(button('Close settings'));
  expect(slots()).toHaveAccessibleName('Arrows: right, right, down');
  key('Enter');
  advance(160);
  expect(bearCell()).toEqual(['1', '1']);
  key('ArrowLeft'); // ignored during the walk
  advance(STEP_MS * 3);
  expect(feedback()).toHaveTextContent('The bear found the honey!');
  expect(slots()).toHaveAccessibleName('Arrows: right, right, down');
});

test('a double tap on Go walks once; Show me replays the demo without touching the plan', () => {
  startLesson();
  plan('Right', 'Down');
  const goButton = button('Go');
  fireEvent.click(goButton, { detail: 1 });
  fireEvent.click(goButton, { detail: 2 });
  advance(STEP_MS * 2 + BACK_MS + 300);
  expect(feedback()).toHaveTextContent('The bear is not at the honey.');
  tap('Show me');
  expect(screen.getByRole('img', { name: /^Demo/ })).toBeInTheDocument();
  advance(DEMO_MS + 10);
  expect(slots()).toHaveAccessibleName('Arrows: right, down');
  expect(board()).toHaveAccessibleName('Bear: row 2, column 1. Honey: row 3, column 3.');
});

test('first try counts only a right first Go; missed puzzles come back in review (same cells)', () => {
  startLesson();
  for (let i = 0; i < 5; i++) {
    if (i === 1) {
      plan('Down');
      go();
      tap('Remove last arrow');
    }
    plan('Right', 'Right', 'Down');
    go();
    tap(i < 4 ? 'Next exercise' : 'Review tricky ones');
  }
  expect(screen.getByText('Review · 1 to practise')).toBeInTheDocument();
  expect(heading()).toHaveTextContent('Let’s try these paths again');
  expect(board()).toHaveAccessibleName('Bear: row 2, column 1. Honey: row 3, column 3.');
  expect(slots()).toHaveAccessibleName('Arrows: none yet');
  plan('Down', 'Right', 'Right');
  go();
  tap('See how you did');
  expect(screen.getByText('4 / 5')).toBeInTheDocument();
  expect(screen.getByText('5 exercises completed')).toBeInTheDocument();
});

test('leaving with planned arrows asks first; Back with nothing planned leaves at once', () => {
  startLesson();
  plan('Right');
  fireEvent.click(button('Choose level'));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  fireEvent.click(button('Keep practising'));
  tap('Remove last arrow');
  fireEvent.click(button('Choose level'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(heading()).toHaveTextContent('Honey hunt');
});

test('points: Logic has no multiplier row (always x1)', () => {
  for (let play = 1; play <= 8; play++) expect(multiplierFor('honey-hunt', 1, play)).toBe(1);
});

test('signed in: the finished lesson saves its first-try points and shows them without a multiplier', async () => {
  vi.useRealTimers();
  let total = 7;
  const calls = fakeServer(({ path, body }) => {
    if (path === '/api/me')
      return reply({
        account: {
          kind: 'password',
          username: 'kid',
          nickname: 'Kid',
          look: { fur: 0, background: 0, head: 0, neck: 0, eyes: 0 },
          email: null,
          leaderboard: true,
        },
      });
    if (path === '/api/progress') return reply({ points: total });
    if (path === '/api/progress/lessons') return reply({ lessonId: 'b'.repeat(32) }, 201);
    if (path === '/api/progress/lessons/finish') {
      total += (body as { points: number }).points;
      return reply({ points: total, added: (body as { points: number }).points });
    }
    return reply({ error: 'not_found' }, 404);
  });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  render(<App />);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /Leaderboard/ })).toBeInTheDocument(),
  );
  openTopic('honey-hunt', 'en');
  fireEvent.click(screen.getByRole('radio', { name: '5 exercises' }));
  tap('Let’s plan');
  advance(DEMO_MS + 10);
  for (let i = 0; i < 5; i++) {
    plan('Right', 'Right', 'Down');
    go();
    tap(i < 4 ? 'Next exercise' : 'See how you did');
  }
  await waitFor(() =>
    expect(calls.find((c) => c.path === '/api/progress/lessons/finish')?.body).toMatchObject({
      points: 5,
    }),
  );
  const summary = document.querySelector<HTMLElement>('.summary')!;
  await waitFor(() => expect(within(summary).getByText('+5 points')).toBeInTheDocument());
  expect(summary.querySelector('.points-multiplied')).toBeNull();
});

test('one soft step sound per arrow; Go or Enter again during the walk starts no second walk', async () => {
  vi.spyOn(FeedbackAudio.prototype, 'setEnabled').mockResolvedValue(true);
  const play = vi.spyOn(FeedbackAudio.prototype, 'play').mockReturnValue(true);
  openLogic();
  await act(async () => tap('Let’s plan'));
  advance(DEMO_MS + 10);
  plan('Right', 'Down');
  tap('Go');
  advance(200);
  tap('Go'); // a deliberate second tap (detail 1) while the bear walks
  key('Enter');
  advance(STEP_MS * 6 + BACK_MS * 2);
  expect(play.mock.calls.filter(([sound]) => sound === 'step')).toHaveLength(2);
  expect(play.mock.calls.filter(([sound]) => sound === 'incorrect')).toHaveLength(1);
});

// ---------------------------------------------------------------------------------------------
// SCRUM-289 / SCRUM-293: Level 2 "Around the stones".

/** One stone between bear (row 2, column 1) and honey (row 2, column 3). */
const ONE_STONE: BearPuzzle = { bear: at(1, 0), honey: at(1, 2), stones: [at(1, 1)] };
/** Two stones beside the honey's corner: the only ways round take 6 arrows (URRDDL). */
const TWO_STONES: BearPuzzle = { bear: at(1, 1), honey: at(2, 2), stones: [at(1, 2), at(2, 1)] };

function startLevel2(puzzles: readonly BearPuzzle[], size = '5 exercises') {
  vi.spyOn(bearPath, 'generateStoneSession').mockImplementation((n) =>
    Array.from({ length: n }, (_, i) => puzzles[i % puzzles.length]),
  );
  openLogic();
  fireEvent.click(screen.getByRole('radio', { name: /^Level 2 · Around the stones/ }));
  fireEvent.click(screen.getByRole('radio', { name: size }));
  tap('Let’s plan');
  advance(DEMO_MS + 10);
}

test('Level 2: stones on the board and in its text (one / two), 6 arrow slots, no 7th arrow', () => {
  startLevel2([TWO_STONES, ONE_STONE]);
  expect(screen.getByText('Level 2')).toBeInTheDocument();
  expect(board()).toHaveAccessibleName(
    'Bear: row 2, column 2. Honey: row 3, column 3. Stones: row 2, column 3 and row 3, column 2.',
  );
  expect(document.querySelectorAll('.logic-cell .logic-stone')).toHaveLength(2);
  const cells = [...document.querySelectorAll('.logic-cell')];
  expect(cells.flatMap((c, i) => (c.querySelector('.logic-stone') ? [i] : []))).toEqual([6, 9]);
  expect(document.querySelectorAll('.arrow-slot')).toHaveLength(6);
  plan('Up', 'Right', 'Right', 'Down', 'Down', 'Left');
  expect(slots()).toHaveAccessibleName('Arrows: up, right, right, down, down, left');
  for (const name of ['Up', 'Down', 'Left', 'Right'])
    expect(button(name)).toHaveAttribute('aria-disabled', 'true');
  plan('Up');
  key('ArrowUp');
  expect(slots()).toHaveAccessibleName('Arrows: up, right, right, down, down, left');
  go();
  expect(feedback()).toHaveTextContent('The bear found the honey! Well done.');
  tap('Next exercise');
  expect(board()).toHaveAccessibleName(
    'Bear: row 2, column 1. Honey: row 2, column 3. Stone: row 2, column 2.',
  );
  expect(document.querySelectorAll('.logic-cell .logic-stone')).toHaveLength(1);
});

test('Level 2: an arrow into a stone bumps and stops the bear = wrong, announced; arrows kept', () => {
  startLevel2([ONE_STONE]);
  plan('Right', 'Right');
  tap('Go');
  advance(200);
  expect(bearCell()).toEqual(['1', '0']);
  expect(bear()).toHaveAttribute('data-bump', 'right');
  advance(STEP_MS + 50);
  // The feedback line is the polite status that screen readers announce.
  expect(feedback()).toHaveTextContent(
    'The bear bumped into a stone. Fix the arrows and try again.',
  );
  expect(feedback().closest('[role="status"], [aria-live]')).not.toBeNull();
  expect(paws()).toBe(0);
  advance(BACK_MS);
  expect(bearCell()).toEqual(['1', '0']);
  expect(slots()).toHaveAccessibleName('Arrows: right, right');
  // A bump after some steps leaves paw dots on the walked cells, like the edge.
  tap('Remove last arrow');
  tap('Remove last arrow');
  plan('Up', 'Right', 'Down', 'Down');
  go();
  expect(feedback()).toHaveTextContent('The bear bumped into a stone.');
  expect(paws()).toBe(2);
  // The edge keeps its own text on Level 2.
  tap('Remove last arrow');
  tap('Remove last arrow');
  tap('Remove last arrow');
  tap('Remove last arrow');
  plan('Left');
  go();
  expect(feedback()).toHaveTextContent('The bear bumped into the edge.');
});

test('Level 2 in Slovak: stone texts (kameň / kamene) and the bump into a stone', () => {
  vi.spyOn(bearPath, 'generateStoneSession').mockImplementation((n) =>
    Array.from({ length: n }, (_, i) => [TWO_STONES, ONE_STONE][i % 2]),
  );
  render(<App />);
  fireEvent.click(button('Settings'));
  fireEvent.click(button('Slovenčina'));
  fireEvent.click(button('Zavrieť nastavenia'));
  openTopic('honey-hunt', 'sk');
  fireEvent.click(screen.getByRole('radio', { name: /^Úroveň 2 · Okolo kameňov/ }));
  expect(screen.getByText('Nájdi voľnú cestu, najviac 6 krokov')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: '5 príkladov' }));
  tap('Poďme plánovať');
  advance(DEMO_MS + 10);
  expect(board()).toHaveAccessibleName(
    'Medveď: riadok 2, stĺpec 2. Med: riadok 3, stĺpec 3. Kamene: riadok 2, stĺpec 3 a riadok 3, stĺpec 2.',
  );
  const choď = () => {
    tap('Choď');
    advance(STEP_MS * 7 + BACK_MS + 200);
  };
  plan('Vpravo');
  choď();
  expect(feedback()).toHaveTextContent('Medveď narazil na kameň. Oprav šípky a skús znova.');
  tap('Zmazať poslednú šípku');
  plan('Hore', 'Vpravo', 'Vpravo', 'Dole', 'Dole', 'Vľavo');
  choď();
  tap('Ďalší príklad');
  expect(board()).toHaveAccessibleName(
    'Medveď: riadok 2, stĺpec 1. Med: riadok 2, stĺpec 3. Kameň: riadok 2, stĺpec 2.',
  );
});

test('Level 2: first try, review round and summary like Level 1', () => {
  startLevel2([ONE_STONE]);
  for (let i = 0; i < 5; i++) {
    if (i === 2) {
      plan('Right');
      go();
      tap('Remove last arrow');
    }
    plan('Up', 'Right', 'Right', 'Down');
    go();
    expect(feedback()).toHaveTextContent('The bear found the honey!');
    tap(i < 4 ? 'Next exercise' : 'Review tricky ones');
  }
  expect(screen.getByText('Review · 1 to practise')).toBeInTheDocument();
  expect(board()).toHaveAccessibleName(
    'Bear: row 2, column 1. Honey: row 2, column 3. Stone: row 2, column 2.',
  );
  plan('Down', 'Right', 'Right', 'Up');
  go();
  tap('See how you did');
  expect(screen.getByText('4 / 5')).toBeInTheDocument();
});

test('Level 2 points: x1 (no multiplier row) and the play is counted as logic level 2', async () => {
  for (let play = 1; play <= 8; play++) expect(multiplierFor('honey-hunt', 2, play)).toBe(1);
  vi.useRealTimers();
  localStorage.clear();
  let total = 7;
  const calls = fakeServer(({ path, body }) => {
    if (path === '/api/me')
      return reply({
        account: {
          kind: 'password',
          username: 'kid',
          nickname: 'Kid',
          look: { fur: 0, background: 0, head: 0, neck: 0, eyes: 0 },
          email: null,
          leaderboard: true,
        },
      });
    if (path === '/api/progress') return reply({ points: total });
    if (path === '/api/progress/lessons') return reply({ lessonId: 'c'.repeat(32) }, 201);
    if (path === '/api/progress/lessons/finish') {
      total += (body as { points: number }).points;
      return reply({ points: total, added: (body as { points: number }).points });
    }
    return reply({ error: 'not_found' }, 404);
  });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.spyOn(bearPath, 'generateStoneSession').mockImplementation((n) =>
    Array.from({ length: n }, () => ONE_STONE),
  );
  render(<App />);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /Leaderboard/ })).toBeInTheDocument(),
  );
  openTopic('honey-hunt', 'en');
  fireEvent.click(screen.getByRole('radio', { name: /^Level 2 · Around the stones/ }));
  fireEvent.click(screen.getByRole('radio', { name: '5 exercises' }));
  tap('Let’s plan');
  advance(DEMO_MS + 10);
  for (let i = 0; i < 5; i++) {
    plan('Up', 'Right', 'Right', 'Down');
    go();
    tap(i < 4 ? 'Next exercise' : 'See how you did');
  }
  await waitFor(() =>
    expect(calls.find((c) => c.path === '/api/progress/lessons/finish')?.body).toMatchObject({
      points: 5,
    }),
  );
  const summary = document.querySelector<HTMLElement>('.summary')!;
  await waitFor(() => expect(within(summary).getByText('+5 points')).toBeInTheDocument());
  expect(summary.querySelector('.points-multiplied')).toBeNull();
  expect(localStorage.getItem('bearmatics-plays')).toMatch(/"honey-hunt:2":1/);
});

test('Play again: a new bear path lesson at its first exercise', () => {
  startLesson('5 exercises');
  for (let i = 0; i < 5; i++) {
    plan('Right', 'Right', 'Down');
    go();
    tap(i < 4 ? 'Next exercise' : 'See how you did');
  }
  tap('Play again');
  advance(DEMO_MS + 10);
  expect(bearPath.generateBearSession).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Exercise 1 of 5')).toBeInTheDocument();
  expect(heading()).toHaveTextContent('Guide the bear to the honey');
  expect(slots()).toHaveAccessibleName('Arrows: none yet');
});
