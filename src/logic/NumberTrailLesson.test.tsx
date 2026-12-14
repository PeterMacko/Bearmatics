import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import App from '../App';
import { fakeServer, reply, type Call } from '../testing/fakeServer';
import { openLogic } from '../testing/openCourse';
import { openTopic } from '../testing/openMathematics';
import { button, tap } from '../testing/ui';
import * as engine from './numberTrail';
import type { TrailLevel, TrailPuzzle } from './numberTrail';
import { TRAIL_SOLVED_MS, trailCount } from './useTrailLesson';
import { copy } from '../i18n';

// SCRUM-417: Number trail in the app: menu, drawing by taps and keys, Start again, Next step,
// solved, summary, points (5 / 10, 3 / 5 after Next step), one save per puzzle, leaving saves none.

/** A snake through every square: row 0 left to right, row 1 back, and so on. */
const snake = (n: number) =>
  Array.from({ length: n }, (_, r) =>
    Array.from({ length: n }, (_, c) => r * n + (r % 2 ? n - 1 - c : c)),
  ).flat();
const S4 = snake(4); // 0 1 2 3 7 6 5 4 8 9 10 11 15 14 13 12
const S6 = snake(6);
const FIXTURES: Record<TrailLevel, TrailPuzzle> = {
  9: { level: 9, size: 4, clues: [0, 3, 8, 11, 12], walls: [], solution: S4 },
  10: { level: 10, size: 4, clues: [0, 6, 10, 12], walls: [[1, 5]], solution: S4 },
  11: {
    level: 11,
    size: 6,
    clues: [0, 5, 10, 15, 20, 25, 30, 35].map((i) => S6[i]),
    walls: [],
    solution: S6,
  },
  12: {
    level: 12,
    size: 6,
    clues: [0, 6, 12, 18, 24, 30, 35].map((i) => S6[i]),
    walls: [],
    solution: S6,
  },
};

let now = 1000;
const wait = (ms: number) => {
  now += ms;
  act(() => vi.advanceTimersByTime(ms));
};
const timers = (fake: boolean) => {
  if (fake) vi.useFakeTimers();
  else vi.useRealTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
};
beforeEach(() => {
  now = 1000;
  timers(true);
  localStorage.setItem('bearmatics-trail-demo-seen', '1');
  vi.spyOn(engine, 'generateTrail').mockImplementation((level) => FIXTURES[level]);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const board = () =>
  screen.getByRole('group', { name: /^(Number trail board|Tabuľa číselnej cestičky)$/ });
const square = (s: number) => board().querySelector<HTMLButtonElement>(`[data-square="${s}"]`)!;
/** A tap with Enter/Space (detail 0) on a square: the tap rule. */
const press = (s: number) => fireEvent.click(square(s), { detail: 0 });
const onLine = () =>
  [...board().querySelectorAll<HTMLElement>('[data-on]')].map((e) => Number(e.dataset.square));
const finishes = (calls: Call[]) => calls.filter((c) => c.path === '/api/progress/lessons/finish');

/** Number trail level 1-4 from its menu (Start, then the board's 600 ms settle). */
function start(shown: 1 | 2 | 3 | 4) {
  fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^Level ${shown} ·`) }));
  tap('Let’s plan');
  wait(700);
}
/** Draws the whole snake with taps. */
const solve = (line: readonly number[]) => line.slice(1).forEach(press);

function signedInServer(): Call[] {
  let total = 100;
  return fakeServer(({ path, body }) => {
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
    if (path === '/api/progress/lessons') return reply({ lessonId: 'e'.repeat(32) }, 201);
    if (path === '/api/progress/lessons/finish') {
      total += (body as { points: number }).points;
      return reply({ points: total, added: (body as { points: number }).points });
    }
    return reply({ error: 'not_found' }, 404);
  });
}
async function openSignedIn() {
  timers(false);
  render(<App />);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /Leaderboard/ })).toBeInTheDocument(),
  );
  openTopic('number-trail');
  timers(true);
}

describe('menu and board', () => {
  test('one puzzle per lesson: no exercise count and no Cards choice; Start shows the board', () => {
    openLogic('en', 'number-trail');
    expect(screen.getAllByRole('radio', { name: /^Level / })).toHaveLength(4);
    expect(document.querySelector('.session-options')).toHaveClass('session-options-off');
    expect(document.querySelector('.card-sets')).toBeNull();
    start(1);
    expect(within(board()).getAllByRole('button')).toHaveLength(16);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
      'Draw one line through every square: 1, 2, 3 …',
    );
    expect(screen.getByRole('heading', { level: 2 })).toHaveFocus();
    expect(document.querySelector('.level-pill')).toHaveTextContent('Level 1');
    // Squares are named buttons; only the line's end ("1") is in the tab order.
    expect(square(0)).toHaveAccessibleName('row 1, column 1, number 1, end of the line');
    expect(square(3)).toHaveAccessibleName('row 1, column 4, number 2');
    expect(square(0)).toHaveAttribute('tabindex', '0');
    expect(square(1)).toHaveAttribute('tabindex', '-1');
    expect(document.querySelector('.exercise-position')).toHaveTextContent('1 of 16 squares');
  });

  test('walls are named on both squares (Level 2)', () => {
    openLogic('en', 'number-trail');
    start(2);
    expect(square(1)).toHaveAccessibleName('row 1, column 2, wall below');
    expect(square(5)).toHaveAccessibleName('row 2, column 2, wall above');
    expect(board().querySelectorAll('.trail-wall')).toHaveLength(1);
  });

  test('Slovak names and progress', () => {
    openLogic('sk', 'number-trail');
    fireEvent.click(screen.getByRole('radio', { name: /^Úroveň 1 ·/ }));
    tap('Poďme plánovať');
    wait(700);
    expect(square(0)).toHaveAccessibleName('riadok 1, stĺpec 1, číslo 1, koniec čiary');
    press(1);
    expect(square(0)).toHaveAccessibleName('riadok 1, stĺpec 1, číslo 1, na čiare');
    expect(document.querySelector('.exercise-position')).toHaveTextContent('2 z 16 políčok');
  });
  test('review I7: the count word is fixed (SK genitive plural after "z"; EN "squares")', () => {
    expect(trailCount(copy.sk, 1, 4)).toBe('1 z 4 políčok');
    expect(trailCount(copy.sk, 2, 16)).toBe('2 z 16 políčok');
    expect(trailCount(copy.sk, 5, 36)).toBe('5 z 36 políčok');
    expect(trailCount(copy.en, 1, 16)).toBe('1 of 16 squares');
    expect(trailCount(copy.en, 5, 36)).toBe('5 of 36 squares');
  });
});

describe('drawing by taps and keys', () => {
  test('a tap extends by one, a tap on the line cuts back, wrong taps do nothing', () => {
    openLogic('en', 'number-trail');
    start(1);
    press(1);
    press(2);
    press(6);
    expect(onLine()).toEqual([0, 1, 2, 6]);
    press(15); // far away: nothing
    press(3); // the "2" beside 2? not next to the end (6): nothing
    expect(onLine()).toEqual([0, 1, 2, 6]);
    press(1); // on the line: cut back
    expect(onLine()).toEqual([0, 1]);
    expect(square(1)).toHaveAttribute('data-end', 'true');
    expect(document.querySelector('.exercise-position')).toHaveTextContent('2 of 16 squares');
  });

  test('arrow keys move the end (focus follows), Backspace takes a step back, never below "1"', () => {
    openLogic('en', 'number-trail');
    start(1);
    square(0).focus();
    fireEvent.keyDown(square(0), { key: 'ArrowRight' });
    expect(onLine()).toEqual([0, 1]);
    expect(square(1)).toHaveFocus();
    expect(square(1)).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(square(1), { key: 'ArrowUp' }); // the edge: nothing
    expect(onLine()).toEqual([0, 1]);
    fireEvent.keyDown(square(1), { key: 'ArrowDown' });
    expect(onLine()).toEqual([0, 1, 5]);
    fireEvent.keyDown(square(5), { key: 'Backspace' });
    fireEvent.keyDown(square(1), { key: 'Backspace' });
    fireEvent.keyDown(square(0), { key: 'Backspace' });
    expect(onLine()).toEqual([0]);
    expect(square(0)).toHaveFocus();
  });

  test('review M3: arrows right after Start move focus from the heading to the end; buttons keep it', () => {
    openLogic('en', 'number-trail');
    start(1);
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading).toHaveFocus();
    fireEvent.keyDown(heading, { key: 'ArrowRight' });
    expect(onLine()).toEqual([0, 1]);
    expect(square(1)).toHaveFocus();
    // Another non-button part of the lesson (the progress text): focus follows too.
    const position = document.querySelector<HTMLElement>('.trail-practice .exercise-position')!;
    position.tabIndex = -1;
    position.focus();
    fireEvent.keyDown(position, { key: 'ArrowDown' });
    expect(onLine()).toEqual([0, 1, 5]);
    expect(square(5)).toHaveFocus();
    // A real button keeps focus (Start again, Next step, Show me).
    button('Start again').focus();
    fireEvent.keyDown(button('Start again'), { key: 'ArrowLeft' });
    expect(onLine()).toEqual([0, 1, 4, 5]); // squares on the line (board order): 4 added
    expect(square(4)).toHaveAttribute('data-end', 'true');
    expect(button('Start again')).toHaveFocus();
  });

  test('Start again clears the line to the "1"; a double tap is one press', () => {
    openLogic('en', 'number-trail');
    start(1);
    press(1);
    press(5);
    fireEvent.click(button('Start again'), { detail: 1 });
    expect(onLine()).toEqual([0]);
    press(1);
    fireEvent.click(button('Start again'), { detail: 2 });
    expect(onLine()).toEqual([0, 1]);
  });

  test('the first 600 ms after Start: a pointer tap (the rest of the Start tap) does nothing', () => {
    openLogic('en', 'number-trail');
    fireEvent.click(screen.getByRole('radio', { name: /^Level 1 ·/ }));
    tap('Let’s plan');
    fireEvent.click(square(1), { detail: 1 });
    expect(onLine()).toEqual([0]);
    wait(700);
    fireEvent.click(square(1), { detail: 1 });
    expect(onLine()).toEqual([0, 1]);
  });
});

describe('Next step', () => {
  test('removes the wrong part, makes the next right square glow (said), until the line changes', () => {
    openLogic('en', 'number-trail');
    start(1);
    // 0 1 5 4: boxed in (8 is the "3", not next): a dead end.
    [1, 5, 4].forEach(press);
    fireEvent.click(button('Next step'), { detail: 1 });
    const line = onLine();
    expect([0, 1, 5, 4].slice(0, line.length)).toEqual(line);
    expect(line.length).toBeLessThan(4);
    const glow = board().querySelector<HTMLElement>('[data-hint]');
    expect(glow).not.toBeNull();
    const hint = Number(glow!.dataset.square);
    // The glowing square is allowed now and leads to a full board.
    const puzzle = FIXTURES[9];
    const kept = [0, 1, 5, 4].slice(0, line.length);
    expect(engine.canStep(puzzle, kept, hint)).toBe(true);
    expect(engine.solveTrail(puzzle, [...kept, hint])).not.toBeNull();
    expect(document.querySelector('.trail-said')).toHaveTextContent(
      /^Next square: row \d, column \d/,
    );
    press(hint);
    expect(board().querySelector('[data-hint]')).toBeNull();
    expect(document.querySelector('.trail-said')).toHaveTextContent('');
  });

  test('review I3: a second press says the square again (a new live text node)', () => {
    openLogic('en', 'number-trail');
    start(1);
    fireEvent.click(button('Next step'), { detail: 1 });
    const live = document.querySelector<HTMLElement>('.trail-said')!;
    expect(live).toHaveAttribute('aria-live', 'polite');
    const said = live.textContent;
    expect(said).toMatch(/^Next square: row \d, column \d/);
    const first = live.firstChild;
    const watch = new MutationObserver(() => {});
    watch.observe(live, { childList: true, subtree: true, characterData: true });
    fireEvent.click(button('Next step'), { detail: 1 });
    const changes = watch.takeRecords();
    watch.disconnect();
    expect(changes.length).toBeGreaterThan(0);
    expect(live.firstChild).not.toBe(first);
    expect(live).toHaveTextContent(said!);
  });
});

describe('solved, summary and points', () => {
  test('signed out: the line glows, the bear is happy, then the summary; nothing saved', () => {
    const calls = fakeServer(() => reply({ error: 'not_signed_in' }, 401));
    openLogic('en', 'number-trail');
    start(1);
    // Review I2: Next step was used, but a signed-out summary never talks about points.
    fireEvent.click(button('Next step'), { detail: 1 });
    expect(document.querySelector('.trail-practice')).toHaveAttribute('data-helped', 'true');
    solve(S4);
    expect(document.querySelector('.trail-board')).toHaveAttribute('data-solved', 'true');
    expect(document.querySelector('#answer-feedback')).toHaveTextContent('The trail is done!');
    expect(button('Next step')).toHaveAttribute('aria-disabled', 'true');
    expect(button('Next step')).not.toHaveAttribute('disabled');
    wait(TRAIL_SOLVED_MS);
    expect(document.querySelector('.summary')).toHaveTextContent('The trail is done!');
    expect(document.querySelector('.summary')).not.toHaveTextContent('Next step');
    expect(document.querySelector('.summary')).not.toHaveTextContent(/points|fewer/i);
    expect(document.querySelector('.trail-helped')).toBeNull();
    expect(button('Play again')).toBeInTheDocument();
    expect(finishes(calls)).toHaveLength(0);
  });

  test('signed in, Level 1 without help: saved once as size 5 with 5 points', async () => {
    const calls = signedInServer();
    await openSignedIn();
    start(1);
    solve(S4);
    wait(TRAIL_SOLVED_MS);
    timers(false);
    await waitFor(() => expect(finishes(calls)).toHaveLength(1));
    expect(calls.find((c) => c.path === '/api/progress/lessons')!.body).toEqual({ size: 5 });
    expect(finishes(calls)[0].body).toMatchObject({ size: 5, points: 5 });
    expect(document.querySelector('.summary')).not.toHaveTextContent('You used Next step');
  });

  test('signed in, Level 3 after Next step: size 10, 5 points, the summary note', async () => {
    const calls = signedInServer();
    await openSignedIn();
    start(3);
    fireEvent.click(button('Next step'), { detail: 1 });
    solve(S6);
    wait(TRAIL_SOLVED_MS);
    timers(false);
    await waitFor(() => expect(finishes(calls)).toHaveLength(1));
    expect(finishes(calls)[0].body).toMatchObject({ size: 10, points: 5 });
    expect(document.querySelector('.summary')).toHaveTextContent(
      'You used Next step: fewer points.',
    );
  });

  test('signed in, Level 1 after Next step: 3 points; Level 4 without help: 10', async () => {
    const calls = signedInServer();
    await openSignedIn();
    start(1);
    fireEvent.click(button('Next step'), { detail: 1 });
    solve(S4);
    wait(TRAIL_SOLVED_MS);
    timers(false);
    await waitFor(() => expect(finishes(calls)).toHaveLength(1));
    expect(finishes(calls)[0].body).toMatchObject({ size: 5, points: 3 });
    timers(true);
    const summary = document.querySelector<HTMLElement>('.summary')!;
    fireEvent.click(within(summary).getByRole('button', { name: 'Choose level' }), { detail: 1 });
    wait(700);
    start(4);
    solve(S6);
    wait(TRAIL_SOLVED_MS);
    timers(false);
    await waitFor(() => expect(finishes(calls)).toHaveLength(2));
    expect(finishes(calls)[1].body).toMatchObject({ size: 10, points: 10 });
  });

  test('review M1: leaving in the solved moment asks nothing and keeps the one save', async () => {
    const calls = signedInServer();
    await openSignedIn();
    start(1);
    solve(S4);
    wait(300);
    fireEvent.click(button('Choose level'));
    expect(screen.queryByRole('dialog')).toBeNull();
    // Where Back goes: the level menu (no board, no summary).
    expect(document.querySelector('.trail-board')).toBeNull();
    expect(document.querySelector('.summary')).toBeNull();
    expect(screen.getByRole('radio', { name: /^Level 1 ·/ })).toBeInTheDocument();
    wait(TRAIL_SOLVED_MS * 2);
    timers(false);
    await waitFor(() => expect(finishes(calls)).toHaveLength(1));
    await act(async () => {});
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(finishes(calls)).toHaveLength(1);
    expect(finishes(calls)[0].body).toMatchObject({ size: 5, points: 5 });
  });

  test('review M1: saved at solve time; staying shows the summary, still one save', async () => {
    const calls = signedInServer();
    await openSignedIn();
    start(1);
    solve(S4);
    // The save goes out now, while the line still glows (promises only: the timer stays put).
    for (let i = 0; i < 10; i++) await act(async () => {});
    expect(finishes(calls)).toHaveLength(1);
    expect(document.querySelector('.summary')).toBeNull();
    expect(document.querySelector('.trail-board')).toHaveAttribute('data-solved', 'true');
    wait(TRAIL_SOLVED_MS);
    expect(document.querySelector('.summary')).toHaveTextContent('The trail is done!');
    timers(false);
    await act(async () => {});
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(finishes(calls)).toHaveLength(1);
    expect(finishes(calls)[0].body).toMatchObject({ size: 5, points: 5 });
  });

  test('leaving mid-puzzle asks first and saves nothing', async () => {
    const calls = signedInServer();
    await openSignedIn();
    start(1);
    press(1);
    press(2);
    fireEvent.click(button('Choose level'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(document.querySelector<HTMLElement>('.leave-dialog .secondary')!);
    expect(screen.queryByRole('group', { name: 'Number trail board' })).toBeNull();
    wait(TRAIL_SOLVED_MS * 2);
    timers(false);
    await act(async () => {});
    expect(finishes(calls)).toHaveLength(0);
  });
});

describe('picture demo and balloon (SCRUM-413 scope 7)', () => {
  test('first time on this device: the demo plays, then the board; the flag is set only at its end', () => {
    localStorage.removeItem('bearmatics-trail-demo-seen');
    openLogic('en', 'number-trail');
    start(1);
    expect(screen.getByRole('img', { name: /^Demo: a finger draws one line/ })).toBeInTheDocument();
    expect(document.querySelector('.trail-board')).toBeNull();
    expect(button('Show me')).toHaveAttribute('aria-disabled', 'true');
    wait(2400); // 3.1 s since Start
    expect(localStorage.getItem('bearmatics-trail-demo-seen')).toBeNull();
    wait(200); // the 3.2 s demo has ended
    expect(localStorage.getItem('bearmatics-trail-demo-seen')).toBe('1');
    expect(board()).toBeInTheDocument();
    // Show me plays it again (the line stays).
    press(1);
    fireEvent.click(button('Show me'), { detail: 1 });
    expect(screen.getByRole('img', { name: /^Demo:/ })).toBeInTheDocument();
    wait(3300);
    expect(onLine()).toEqual([0, 1]);
  });

  test('leaving during the demo does not mark it seen', () => {
    localStorage.removeItem('bearmatics-trail-demo-seen');
    openLogic('en', 'number-trail');
    start(1);
    wait(1000);
    fireEvent.click(button('Choose level'));
    wait(3000);
    expect(localStorage.getItem('bearmatics-trail-demo-seen')).toBeNull();
  });

  test('the "?" balloon pops in at the line end on the first puzzle and after 30 s idle', () => {
    openLogic('en', 'number-trail');
    start(1);
    expect(document.querySelector('.trail-balloon')).not.toBeNull();
    wait(2700); // 3.3 s from the start: gone
    expect(document.querySelector('.trail-balloon')).toBeNull();
    wait(26_800); // 30 s without a tap or key since the board appeared: again

    expect(document.querySelector('.trail-balloon')).not.toBeNull();
    expect(document.querySelector('.trail-balloon')).toHaveAttribute('aria-hidden', 'true');
  });
});
