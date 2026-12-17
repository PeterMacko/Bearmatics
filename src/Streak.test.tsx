import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import App from './App';
import { fakeServer, reply } from './testing/fakeServer';
import { playFive } from './testing/lesson';
import { tap } from './testing/ui';
import { ACCOUNT } from './testing/account';

// SCRUM-118: streak in the bar and on the summary; SCRUM-467: a frozen streak warms up by itself.

function server(state: {
  points: number;
  streak: number;
  frozen: boolean;
  today?: boolean;
  /** SCRUM-467: the warm-up cost the server takes when a lesson finishes on a frozen streak. */
  cost?: number;
  missed?: number;
}) {
  return fakeServer(({ path, body }) => {
    const view = () => ({
      points: state.points,
      streak: state.streak,
      frozen: state.frozen,
      today: !!state.today,
    });
    if (path === '/api/me') return reply({ account: ACCOUNT });
    if (path === '/api/auth/google') return reply({ available: false });
    if (path === '/api/progress') return reply(view());
    if (path === '/api/progress/lessons') return reply({ lessonId: 'a'.repeat(32) }, 201);
    if (path === '/api/progress/lessons/finish') {
      const added = (body as { points: number }).points;
      const streakBefore = state.streak;
      state.points += added;
      let warmUp = null;
      if (state.frozen) {
        warmUp = { cost: state.cost!, missed: state.missed! };
        state.points -= state.cost!;
        state.frozen = false;
        state.today = true;
      } else if (!state.today) {
        state.streak += 1;
        state.today = true;
      }
      return reply({ ...view(), added, warmUp, streakBefore });
    }
    return reply({ error: 'not_found' }, 404);
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("honey only after today's lesson: faded before; drops and 21 -> 22 once the points filled the bar; none on the second lesson", async () => {
  server({ points: 50, streak: 21, frozen: false });
  render(<App />);
  const nav = await screen.findByRole('navigation', { name: 'Main controls' });
  const chip = await within(nav).findByRole('button', {
    name: 'Streak 21 days. Finish a lesson today to keep it',
  });
  expect(chip).toHaveClass('faded');
  // SCRUM-466: the faded still honey jar replaces the shadow flame.
  expect(chip.querySelector('svg.honey-icon.faded')).not.toBeNull();
  await playFive();
  const summary = await within(screen.getByRole('main')).findByRole(
    'img',
    { name: 'Streak 22 days' },
    { timeout: 3000 },
  );
  expect(summary).toHaveClass('summary-streak', 'normal');
  // First the old number while the points fill the bar (0.7 s + 1.5 s)...
  expect(summary).toHaveTextContent('21');
  expect(summary.querySelector('svg.honey-icon.normal')).not.toBeNull();
  expect(summary.querySelector('.honey-drops')).toBeNull();
  // ...then the drops fall into the jar and the number is the new day.
  await waitFor(() => expect(summary.querySelector('svg.honey-drops')).not.toBeNull(), {
    timeout: 3000,
  });
  expect(summary).toHaveTextContent('22');
  expect(summary.querySelector('.summary-streak-days.switched')).not.toBeNull();
  await waitFor(() => expect(summary.querySelector('svg.honey-drops')).toBeNull(), {
    timeout: 2000,
  });
  expect(summary.querySelector('svg.honey-icon.normal')).not.toBeNull();
  expect(summary).toHaveTextContent('22');
  expect(within(nav).getByRole('button', { name: 'Streak 22 days' })).toHaveClass('normal');
  // A second lesson the same day: the streak stays 22, no drops.
  tap('Play again');
  for (let i = 0; i < 5; i++) {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '3' } });
    tap('Check answer');
    tap(i < 4 ? 'Next exercise' : 'See how you did');
  }
  const again = await within(screen.getByRole('main')).findByRole(
    'img',
    { name: 'Streak 22 days' },
    { timeout: 3000 },
  );
  for (let i = 0; i < 6; i++) {
    expect(again.querySelector('.honey-drops')).toBeNull();
    expect(again).toHaveTextContent('22');
    await act(() => new Promise((done) => setTimeout(done, 500)));
  }
}, 20000);

test('no streak yet: faded dotted jar without a number', async () => {
  server({ points: 0, streak: 0, frozen: false });
  render(<App />);
  const chip = await screen.findByRole('button', {
    name: 'No streak yet. Finish a lesson to start one',
  });
  expect(chip).toHaveClass('faded');
  expect(chip).toHaveTextContent('');
});

test('frozen streak: accessible name says how to warm it up', async () => {
  server({ points: 50, streak: 1, frozen: true });
  render(<App />);
  expect(
    await screen.findByRole('button', {
      name: 'Streak 1 day, frozen. Finish one lesson to warm up your streak',
    }),
  ).toBeInTheDocument();
});

// SCRUM-467 (fails on e316132: the unlock offer window opened after the summary; fails on
// 6cf36e5: no warm-up full screen, the bar jumped to the paid total).
test('the example: a finished lesson warms the frozen streak up by itself: full screen "−14 points", then 12 days, 126 points', async () => {
  const calls = server({ points: 135, streak: 12, frozen: true, cost: 14, missed: 2 });
  render(<App />);
  const nav = await screen.findByRole('navigation', { name: 'Main controls' });
  await within(nav).findByRole('button', { name: /Streak 12 days, frozen/ });
  await playFive();
  const summary = await within(screen.getByRole('main')).findByRole(
    'img',
    { name: 'Streak 12 days' },
    { timeout: 3000 },
  );
  // Frozen honey on the summary until the warm-up's full screen closed; never drops.
  expect(summary).toHaveClass('frozen');
  const full = await screen.findByRole(
    'dialog',
    { name: 'Honey warmed up! −14 points' },
    { timeout: 5000 },
  );
  expect(summary.querySelector('.honey-drops')).toBeNull();
  // The summary and the bar under it are inert; the bar still shows the lesson's total
  // (135 + 5; its name always says the saved total).
  expect(document.querySelector('.bar-progress-points')).toHaveTextContent('140');
  expect(full).toHaveTextContent('Honey warmed up! −14 points');
  // It closes by itself, focus goes to the summary's main button, the bar drops by 14.
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 4000 });
  expect(screen.getByRole('button', { name: 'Play again' })).toHaveFocus();
  expect(summary).toHaveClass('normal');
  await waitFor(
    () => expect(document.querySelector('.bar-progress-points')).toHaveTextContent('126'),
    { timeout: 2000 },
  );
  expect(within(nav).getByRole('button', { name: 'Streak 12 days' })).toHaveClass('normal');
  expect(screen.getByRole('button', { name: 'Bear badge 3, 126 points' })).toBeInTheDocument();
  expect(calls.filter((c) => c.path === '/api/progress/streak')).toEqual([]);
  // A second lesson the same day: no full screen, no drops, the streak stays 12.
  tap('Play again');
  for (let i = 0; i < 5; i++) {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '3' } });
    tap('Check answer');
    tap(i < 4 ? 'Next exercise' : 'See how you did');
  }
  await act(async () => {
    await new Promise((done) => setTimeout(done, 4000));
  });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.querySelector('.honey-drops')).toBeNull();
  expect(within(nav).getByRole('button', { name: 'Streak 12 days' })).toBeInTheDocument();
  // 126 + this lesson's 5 points, never a second payment.
  expect(screen.getByRole('button', { name: 'Bear badge 4, 131 points' })).toBeInTheDocument();
}, 25000);

// SCRUM-468 (fails on 6cf36e5: no milestone full screen in the app).
test('milestone 6: after the points fill the pour "6 days in a row!" opens once over an inert summary, closes by itself, focus back; said once', async () => {
  server({ points: 50, streak: 5, frozen: false });
  render(<App />);
  await screen.findByRole('button', { name: /^Streak 5 days/ });
  await playFive();
  const summary = await within(screen.getByRole('main')).findByRole(
    'img',
    { name: 'Streak 6 days' },
    { timeout: 3000 },
  );
  expect(summary).toHaveTextContent('5');
  const full = await screen.findByRole('dialog', { name: '6 days in a row!' }, { timeout: 5000 });
  expect(full).toHaveAttribute('data-kind', 'pour');
  // No drops on a milestone; the summary shows the new day under the full screen.
  expect(summary.querySelector('.honey-drops')).toBeNull();
  expect(summary).toHaveTextContent('6');
  expect(screen.getByRole('main', { hidden: true })).toHaveAttribute('inert');
  // Said once: the full screen's name; no live region repeats the line.
  const live = [...document.querySelectorAll('[role="status"], [role="alert"], [aria-live]')];
  expect(live.filter((el) => el.textContent?.includes('days in a row'))).toEqual([]);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 4500 });
  expect(screen.getByRole('button', { name: 'Play again' })).toHaveFocus();
  expect(screen.getByRole('main')).not.toHaveAttribute('inert');
  // Once: it does not come back.
  await act(() => new Promise((done) => setTimeout(done, 1500)));
  expect(screen.queryByRole('dialog')).toBeNull();
}, 20000);

test('leaving the summary before the full screen opens cancels it (no full screen over the next screen)', async () => {
  server({ points: 50, streak: 29, frozen: false });
  render(<App />);
  await screen.findByRole('button', { name: /^Streak 29 days/ });
  await playFive();
  await within(screen.getByRole('main')).findByRole(
    'img',
    { name: 'Streak 30 days' },
    { timeout: 3000 },
  );
  // The summary's own Choose level (the bar's Back has the same name).
  fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Choose level' }), {
    detail: 1,
  });
  expect(screen.queryByRole('img', { name: 'Streak 30 days' })).toBeNull();
  await act(() => new Promise((done) => setTimeout(done, 5000)));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('main')).not.toHaveAttribute('inert');
}, 20000);

test('Slovak texts', async () => {
  server({ points: 140, streak: 12, frozen: true });
  render(<App />);
  await screen.findByRole('button', { name: /frozen/ });
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Slovenčina' }));
  fireEvent.click(screen.getByRole('button', { name: 'Zavrieť nastavenia' }));
  expect(
    screen.getByRole('button', {
      name: 'Séria 12 dní, zamrznutá. Dokonči jednu lekciu a zohreješ sériu',
    }),
  ).toBeInTheDocument();
});

test('QA131-07: no streak yet: the summary shows 1 at once, never 0', async () => {
  server({ points: 0, streak: 0, frozen: false });
  render(<App />);
  await screen.findByRole('button', { name: /No streak yet/ });
  await playFive();
  const summary = await within(screen.getByRole('main')).findByRole(
    'img',
    { name: 'Streak 1 day' },
    { timeout: 3000 },
  );
  expect(summary).toHaveTextContent('1');
  expect(summary).not.toHaveTextContent('0');
});
