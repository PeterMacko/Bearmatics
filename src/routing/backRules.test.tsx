import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { BEAR_PICKS_KEY } from '../bearPicks/storage';
import * as math from '../math/engine';
import { ACCOUNT } from '../testing/account';
import { fakeServer, reply } from '../testing/fakeServer';
import { openMathematics } from '../testing/openMathematics';
import { windowOpen } from './backWindows';
import { parse } from './route';

// SCRUM-377 (SCRUM-381): browser Back in a lesson asks the leave question; Back with a window
// open closes only the window; Forward into an ended lesson shows its level menu; old lesson,
// Bear picks and account-form entries are stepped over so Back never meets them again.
let signedIn = false;
let now = 1000;
beforeEach(() => {
  signedIn = false;
  now = 1000;
  // The tap guards wait 600 ms after a screen change: let time pass on every read.
  vi.spyOn(performance, 'now').mockImplementation(() => (now += 1000));
  localStorage.setItem('bearmatics-logic-demo-seen', '1');
  fakeServer(({ path, method }) => {
    if (path === '/api/auth/signin' && method === 'POST') {
      signedIn = true;
      return reply({ account: ACCOUNT });
    }
    return reply({ account: signedIn ? ACCOUNT : null, available: false });
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name), { detail: 1 });
const where = () => window.location.pathname;
const entry = () => window.history.state as { key: string; prevKey: string | null; depth: number };
const heading = () => screen.getAllByRole('heading', { level: 2 })[0];
const leaveDialog = () => screen.queryByRole('dialog', { name: 'Leave this trail?' });
/** The app settled on `path` with no Back of its own still on the way. */
const settled = async (path: string) => {
  await act(() => new Promise((done) => setTimeout(done, 30)));
  await waitFor(() => expect(where()).toBe(path));
  await act(() => new Promise((done) => setTimeout(done, 30)));
  expect(where()).toBe(path);
};
/** The browser's own Back/Forward; the app ends on `path` (its popstate lands a moment later). */
const browser = async (go: -1 | 1, path: string) => {
  act(() => window.history.go(go));
  await settled(path);
};
const startMaths = () => {
  vi.spyOn(math, 'generateSession').mockReturnValue(
    Array(5).fill({ level: 1, operation: '+', values: [1, 2, 3], blank: 2 }),
  );
  openMathematics();
  fireEvent.click(screen.getByRole('radio', { name: '5 exercises' }));
  click('Let’s count');
  expect(where()).toBe('/en/maths/1/play');
};

describe('browser Back in a lesson', () => {
  it('with work asks the leave question; Stay keeps the answer and the address', async () => {
    render(<App />);
    startMaths();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '7' } });
    const length = window.history.length;
    await browser(-1, '/en/maths/1/play');
    expect(leaveDialog()).toBeInTheDocument();
    // The same dialog as the app's Back: focus on its first button (Keep practising).
    expect(button('Keep practising')).toHaveFocus();
    click('Keep practising');
    expect(leaveDialog()).toBeNull();
    expect(screen.getByRole('textbox')).toHaveValue('7');
    expect(where()).toBe('/en/maths/1/play');
    expect(window.history.length).toBe(length);
    // Leave: the level menu, as the app's Leave (back on the menu's own entry).
    await browser(-1, '/en/maths/1/play');
    click('Choose a new trail');
    await settled('/en/maths');
    expect(button('Let’s count')).toBeInTheDocument();
    expect(entry().key).toBe('course:math');
  });

  it('with the leave question up, Back is Stay', async () => {
    render(<App />);
    startMaths();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '7' } });
    click('Choose level');
    expect(leaveDialog()).toBeInTheDocument();
    await browser(-1, '/en/maths/1/play');
    expect(leaveDialog()).toBeNull();
    expect(screen.getByRole('textbox')).toHaveValue('7');
  });

  it('from the summary goes to the level menu (no question); Forward shows the menu again', async () => {
    render(<App />);
    startMaths();
    for (let i = 0; i < 5; i++) {
      fireEvent.change(screen.getByRole('textbox'), { target: { value: '3' } });
      click('Check answer');
      click(i < 4 ? 'Next exercise' : 'See how you did');
    }
    expect(document.querySelector('.summary')).not.toBeNull();
    const length = window.history.length;
    await browser(-1, '/en/maths');
    expect(leaveDialog()).toBeNull();
    expect(document.querySelector('.summary')).toBeNull();
    expect(heading()).toHaveFocus();
    // Forward into the ended lesson: its level menu with that level chosen, address fixed in
    // place (no lesson starts by itself, no new entry).
    fireEvent.click(screen.getByRole('radio', { name: /Level 3/ }));
    await browser(1, '/en/maths');
    expect(screen.getByRole('radio', { name: /Level 1/ })).toBeChecked();
    expect(button('Let’s count')).toBeInTheDocument();
    expect(window.history.length).toBe(length);
    expect(entry().key).toBe('course:math');
  });
});

describe('browser Back with a window open', () => {
  it('closes only Settings, focus back on the gear; the next Back changes the screen', async () => {
    render(<App />);
    click('Logic');
    click('Settings');
    expect(windowOpen()).toBe(true);
    await browser(-1, '/en/logic');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button('Settings')).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'Which puzzle shall we try?' })).toBeVisible();
    await browser(-1, '/en/');
    expect(button('Logic')).toBeInTheDocument();
  });

  it('closes the maths hint and keeps the lesson', async () => {
    render(<App />);
    startMaths();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '9' } });
    click('Show a hint');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await browser(-1, '/en/maths/1/play');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('textbox')).toHaveValue('9');
  });

  it('closes the level-age popup and keeps the menu', async () => {
    render(<App />);
    click('Logic');
    const badge = document.querySelector<HTMLElement>('.level-option.level-3 .level-age')!;
    fireEvent.pointerDown(badge);
    fireEvent.click(badge);
    expect(document.querySelector('.level-age-popup')).not.toBeNull();
    await browser(-1, '/en/logic/3');
    expect(document.querySelector('.level-age-popup')).toBeNull();
    expect(screen.getByRole('radio', { name: /Level 3/ })).toBeChecked();
  });
});

describe('history after leaving', () => {
  it('Bear picks: Back from its lesson ends on the first Home entry (no second Home)', async () => {
    localStorage.setItem(BEAR_PICKS_KEY, JSON.stringify({ age: 9, size: 5 }));
    render(<App />);
    expect(entry().depth).toBe(0);
    click('Bear picks a game');
    expect(where()).toBe('/en/bear-picks');
    click('Play');
    expect(where()).toBe('/en/bear-picks/play');
    // Nothing done yet: the app's Back leaves at once.
    click('Back to courses');
    await settled('/en/');
    expect(entry()).toMatchObject({ key: 'home', depth: 0 });
    expect(heading()).toHaveTextContent('What shall we learn today?');
    // Forward: Bear picks (its lesson entry is above it, never shown again by itself).
    await browser(1, '/en/bear-picks');
  });

  it('Bear picks Stop on the next-game screen goes back to the Home entry', async () => {
    localStorage.setItem(BEAR_PICKS_KEY, JSON.stringify({ age: 9, size: 5 }));
    render(<App />);
    click('Bear picks a game');
    click('Stop');
    await settled('/en/');
    expect(entry()).toMatchObject({ key: 'home', depth: 0 });
  });

  it('signing in steps over the sign-in form: Back never shows it again', async () => {
    render(<App />);
    await waitFor(() => expect(button('Sign in')).toBeEnabled());
    localStorage.setItem(BEAR_PICKS_KEY, JSON.stringify({ age: 9, size: 5 }));
    click('Bear picks a game');
    // The profile button ends Bear picks and opens the form over its entry.
    click('Sign in');
    expect(where()).toBe('/en/sign-in');
    expect(entry()).toMatchObject({ prevKey: 'bear-picks', depth: 2 });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'kid' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-password' } });
    await act(async () => {
      fireEvent.submit(screen.getByLabelText('Username').closest('form')!);
    });
    // The result (Home) is the first entry: Bear picks and the form are forward entries.
    await settled('/en/');
    expect(entry()).toMatchObject({ key: 'home', depth: 0 });
  });

  it('signing out steps over the profile: Back from sign-in goes Home', async () => {
    signedIn = true;
    render(<App />);
    await waitFor(() => expect(button(/Kid/)).toBeEnabled());
    click(/Kid/);
    expect(where()).toBe('/en/profile');
    click('Sign out');
    const window = screen.getByRole('dialog', { name: 'Sign out' });
    const [, a, b] = /(\d)³ \+ (\d+)/.exec(window.textContent!)!;
    fireEvent.change(within(window).getByRole('textbox'), {
      target: { value: String(Number(a) ** 3 + Number(b)) },
    });
    await act(async () => {
      fireEvent.click(within(window).getByRole('button', { name: 'Sign out' }), { detail: 1 });
    });
    await settled('/en/sign-in');
    expect(entry()).toMatchObject({ key: 'sign-in', prevKey: 'home', depth: 1 });
    await browser(-1, '/en/');
  });
});

describe('the About link', () => {
  it('stops history writes until the page comes back from the browser cache', () => {
    render(<App />);
    click('Settings');
    const link = screen.getByRole('link', { name: 'About Bearmatics' });
    // jsdom does not navigate: the app stays, as if the next page were still loading.
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link);
    click('Close settings');
    click('Logic');
    expect(where()).toBe('/en/');
    // Back from About restores the page from the cache: the address catches up.
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    expect(where()).toBe('/en/logic');
  });

  it('a click that opens a new tab (Ctrl) keeps the history writes', () => {
    render(<App />);
    click('Settings');
    const link = screen.getByRole('link', { name: 'About Bearmatics' });
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link, { ctrlKey: true });
    click('Close settings');
    click('Logic');
    expect(where()).toBe('/en/logic');
  });
});

describe('opening a Games for two address', () => {
  it('takes no focus on load, like every other screen', () => {
    window.history.replaceState(null, '', '/en/games-for-two');
    render(<App startRoute={parse('/en/games-for-two')} />);
    expect(screen.getByRole('heading', { name: 'Choose a game' })).not.toHaveFocus();
  });
});
