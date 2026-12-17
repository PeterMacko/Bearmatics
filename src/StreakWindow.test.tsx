import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import App from './App';
import { copy } from './i18n';
import { streakLines } from './progress/StreakWindow';
import { closeTopWindow } from './routing/backWindows';
import { ACCOUNT } from './testing/account';
import { fakeServer, reply } from './testing/fakeServer';

// SCRUM-466: the streak in the bar is a button that opens the streak window (like the badge
// details): the animated honey picture and the text of decision 6. Fails on 6cf36e5 (the
// streak was a picture, nothing opened).

const view = (streak: number, frozen = false, today = true) => ({ streak, frozen, today });

test.each([
  [view(0, false, false), ['No streak yet. Finish a lesson to start filling your jar!']],
  [view(1), ['1 day in a row.', '5 more days to the next jar!']],
  [view(4), ['4 days in a row.', '2 more days to the next jar!']],
  [view(5), ['5 days in a row.', '1 more day to the next jar!']],
  [
    view(31, false, false),
    ['31 days in a row.', '9 more days to the next jar!', 'Finish a lesson today to keep it.'],
  ],
  [view(85), ['85 days in a row.', '35 more days to the beehive!']],
  [view(119), ['119 days in a row.', '1 more day to the beehive!']],
  [view(120), ['120 days in a row.', 'Your hive is full!']],
  [view(12, true, false), ['12 days in a row.', 'Finish a lesson to warm up your honey.']],
])('English text for %o', (streak, lines) => {
  expect(streakLines(copy.en.points, streak)).toEqual(lines);
});

test.each([
  [view(0, false, false), ['Zatiaľ bez série. Dokonči lekciu a začni plniť svoj pohár!']],
  [view(1), ['1 deň za sebou.', 'Ešte 5 dní do ďalšieho pohára!']],
  [view(3), ['3 dni za sebou.', 'Ešte 3 dni do ďalšieho pohára!']],
  [view(5), ['5 dní za sebou.', 'Ešte 1 deň do ďalšieho pohára!']],
  [view(12), ['12 dní za sebou.', 'Ešte 2 dni do ďalšieho pohára!']],
  [
    view(31, false, false),
    ['31 dní za sebou.', 'Ešte 9 dní do ďalšieho pohára!', 'Dokonči dnes lekciu a udržíš ju.'],
  ],
  [view(116), ['116 dní za sebou.', 'Ešte 4 dni do úľa!']],
  [view(200), ['200 dní za sebou.', 'Tvoj úľ je plný!']],
  [view(2, true, false), ['2 dni za sebou.', 'Dokonči lekciu a zohreješ med.']],
])('Slovak text for %o', (streak, lines) => {
  expect(streakLines(copy.sk.points, streak)).toEqual(lines);
});

function server(streak: { streak: number; frozen: boolean; today: boolean }) {
  return fakeServer(({ path }) => {
    if (path === '/api/me') return reply({ account: ACCOUNT });
    if (path === '/api/auth/google') return reply({ available: false });
    if (path === '/api/progress') return reply({ points: 112, ...streak });
    return reply({ error: 'not_found' }, 404);
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const wait = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)));

test('the streak button opens the window; X, Escape, a tap outside and Back close it, focus back on the streak', async () => {
  server(view(31));
  render(<App />);
  const nav = await screen.findByRole('navigation', { name: 'Main controls' });
  const chip = await within(nav).findByRole('button', { name: 'Streak 31 days' });
  expect(chip).toHaveAttribute('aria-haspopup', 'dialog');
  expect(chip).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(chip, { detail: 1 });
  let dialog = screen.getByRole('dialog', { name: 'Streak' });
  expect(chip).toHaveAttribute('aria-expanded', 'true');
  // The animated tier picture (three jars at 31) and the text.
  expect(dialog.querySelector('svg.honey-scene.normal.anim')).not.toBeNull();
  expect(within(dialog).getByText('31 days in a row.')).toBeInTheDocument();
  expect(within(dialog).getByText('9 more days to the next jar!')).toBeInTheDocument();
  // X
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close streak' }), { detail: 0 });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(chip).toHaveFocus();
  // Escape
  fireEvent.click(chip, { detail: 0 });
  fireEvent.keyDown(screen.getByRole('dialog', { name: 'Streak' }), { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(chip).toHaveFocus();
  // Browser Back
  fireEvent.click(chip, { detail: 0 });
  expect(screen.getByRole('dialog', { name: 'Streak' })).toBeInTheDocument();
  act(() => void closeTopWindow());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(chip).toHaveFocus();
  // A tap on the shade (start and end there); a press inside the window keeps it open.
  await wait(650);
  fireEvent.click(chip, { detail: 1 });
  dialog = screen.getByRole('dialog', { name: 'Streak' });
  const shade = () => screen.getByRole('dialog').parentElement!;
  fireEvent.pointerDown(within(dialog).getByText('31 days in a row.'));
  fireEvent.pointerUp(shade());
  fireEvent.click(shade());
  expect(screen.getByRole('dialog', { name: 'Streak' })).toBeInTheDocument();
  fireEvent.pointerDown(shade());
  fireEvent.pointerUp(shade());
  fireEvent.click(shade());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(chip).toHaveFocus();
  // Tap guard: the second tap of a double tap on the shade does not open it again under it,
  // a keyboard press (detail 0) does.
  fireEvent.click(chip, { detail: 1 });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(chip, { detail: 0 });
  expect(screen.getByRole('dialog', { name: 'Streak' })).toBeInTheDocument();
});

test.each([
  [view(31, false, false), 'faded', ['Finish a lesson today to keep it.']],
  [view(31, true, false), 'frozen', ['Finish a lesson to warm up your honey.']],
  [view(0, false, false), 'faded', ['No streak yet. Finish a lesson to start filling your jar!']],
  [view(150), 'normal', ['Your hive is full!']],
] as const)('window per state %o: %s picture and its text', async (streak, look, lines) => {
  server(streak);
  render(<App />);
  const nav = await screen.findByRole('navigation', { name: 'Main controls' });
  await within(nav).findByRole('button', { name: /^(Streak|No streak)/ });
  fireEvent.click(within(nav).getByRole('button', { name: /^(Streak|No streak)/ }));
  const dialog = screen.getByRole('dialog', { name: 'Streak' });
  expect(dialog.querySelector(`svg.honey-scene.${look}`)).not.toBeNull();
  // The hive with bees at 120+.
  expect(!!dialog.querySelector('.honey-hive')).toBe(streak.streak >= 120);
  for (const line of lines) expect(within(dialog).getByText(line)).toBeInTheDocument();
});

test('Slovak: the window is "Séria" with Slovak text', async () => {
  server(view(3));
  render(<App />);
  await screen.findByRole('button', { name: 'Streak 3 days' });
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Slovenčina' }));
  fireEvent.click(screen.getByRole('button', { name: 'Zavrieť nastavenia' }));
  fireEvent.click(screen.getByRole('button', { name: 'Séria 3 dni' }));
  const dialog = screen.getByRole('dialog', { name: 'Séria' });
  expect(within(dialog).getByText('3 dni za sebou.')).toBeInTheDocument();
  expect(within(dialog).getByText('Ešte 3 dni do ďalšieho pohára!')).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Zavrieť sériu' })).toBeInTheDocument();
});

// AC13 (fails on 6cf36e5: no form): the preview-only Test streak form, only when the server
// has the setter (GET /api/test/streak 200).
test('previews: the Test streak form sets streak, missed, played today and points; the app shows them', async () => {
  const state = { points: 112, streak: 31, frozen: false, today: true };
  const calls = fakeServer(({ path, method, body }) => {
    if (path === '/api/me') return reply({ account: ACCOUNT });
    if (path === '/api/auth/google') return reply({ available: false });
    if (path === '/api/progress') return reply(state);
    if (path === '/api/test/streak' && method === 'GET') return reply({ ok: true });
    if (path === '/api/test/streak' && method === 'POST') {
      const sent = body as {
        streak: number;
        missed: number;
        playedToday: boolean;
        points?: number;
      };
      Object.assign(state, {
        streak: sent.streak,
        frozen: sent.missed > 0,
        today: sent.playedToday,
        ...(sent.points !== undefined && { points: sent.points }),
      });
      return reply(state);
    }
    return reply({ error: 'not_found' }, 404);
  });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Streak 31 days' }));
  const dialog = screen.getByRole('dialog', { name: 'Streak' });
  const form = await within(dialog).findByRole('form', { name: 'Test streak' });
  fireEvent.change(within(form).getByLabelText('Streak'), { target: { value: '85' } });
  fireEvent.change(within(form).getByLabelText('Missed days'), { target: { value: '2' } });
  fireEvent.click(within(form).getByLabelText('Played today'));
  fireEvent.change(within(form).getByLabelText('Points'), { target: { value: '300' } });
  await act(async () => {
    fireEvent.click(within(form).getByRole('button', { name: 'Apply' }));
  });
  expect(await within(form).findByText('Applied.')).toBeInTheDocument();
  expect(calls.filter((c) => c.path === '/api/test/streak' && c.method === 'POST')).toEqual([
    expect.objectContaining({ body: { streak: 85, missed: 2, playedToday: false, points: 300 } }),
  ]);
  // The bar and the window show the new streak at once.
  expect(
    screen.getByRole('button', {
      name: 'Streak 85 days, frozen. Finish one lesson to warm up your streak',
    }),
  ).toBeInTheDocument();
  expect(within(dialog).getByText('Finish a lesson to warm up your honey.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Bear badge \d+, 300 points$/ })).toBeInTheDocument();
});

test('live: no setter (404), no Test streak form', async () => {
  const calls = server(view(31));
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Streak 31 days' }));
  const dialog = screen.getByRole('dialog', { name: 'Streak' });
  await act(() => new Promise((done) => setTimeout(done, 50)));
  expect(calls.some((c) => c.path === '/api/test/streak')).toBe(true);
  expect(within(dialog).queryByRole('form')).toBeNull();
  expect(within(dialog).queryByText(/Test streak/)).toBeNull();
});
