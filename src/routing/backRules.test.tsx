import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { BEAR_PICKS_KEY } from '../bearPicks/storage';
import * as math from '../math/engine';
import { ACCOUNT } from '../testing/account';
import { fakeServer, reply } from '../testing/fakeServer';
import { openMathematics } from '../testing/openMathematics';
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
  expect(where()).toBe('/en/maths/add-subtract/1/play');
};

describe('browser Back in a lesson', () => {
  it('with work asks the leave question; Stay keeps the answer and the address', async () => {
    render(<App />);
    startMaths();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '7' } });
    const length = window.history.length;
    await browser(-1, '/en/maths/add-subtract/1/play');
    expect(leaveDialog()).toBeInTheDocument();
    // The same dialog as the app's Back: focus on its first button (Keep practising).
    expect(button('Keep practising')).toHaveFocus();
    click('Keep practising');
    expect(leaveDialog()).toBeNull();
    expect(screen.getByRole('textbox')).toHaveValue('7');
    expect(where()).toBe('/en/maths/add-subtract/1/play');
    expect(window.history.length).toBe(length);
    // Leave: the level menu, as the app's Leave (back on the menu's own entry).
    await browser(-1, '/en/maths/add-subtract/1/play');
    click('Choose a new trail');
    await settled('/en/maths/add-subtract');
    expect(button('Let’s count')).toBeInTheDocument();
    expect(entry().key).toBe('topic:add-subtract');
  });

  it('QA383-01: with the leave question up (app’s Back), Back and Forward keep it open', async () => {
    render(<App />);
    startMaths();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '7' } });
    click('Choose level');
    expect(leaveDialog()).toBeInTheDocument();
    const own = entry();
    const length = window.history.length;
    const push = vi.spyOn(window.history, 'pushState');
    button('Choose a new trail').focus();
    await browser(-1, '/en/maths/add-subtract/1/play');
    expect(leaveDialog()).toBeInTheDocument();
    expect(button('Choose a new trail')).toHaveFocus();
    expect(entry()).toEqual(own);
    await browser(1, '/en/maths/add-subtract/1/play');
    expect(leaveDialog()).toBeInTheDocument();
    expect(entry()).toEqual(own);
    expect(push).not.toHaveBeenCalled();
    expect(window.history.length).toBe(length);
    // Escape is still Stay.
    fireEvent.keyDown(leaveDialog()!, { key: 'Escape' });
    expect(leaveDialog()).toBeNull();
    expect(screen.getByRole('textbox')).toHaveValue('7');
  });

  it('QA383-01: with the leave question up (browser Back), Back again keeps it open; Leave still leaves', async () => {
    render(<App />);
    startMaths();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '7' } });
    await browser(-1, '/en/maths/add-subtract/1/play');
    expect(leaveDialog()).toBeInTheDocument();
    expect(button('Keep practising')).toHaveFocus();
    await browser(-1, '/en/maths/add-subtract/1/play');
    expect(leaveDialog()).toBeInTheDocument();
    expect(button('Keep practising')).toHaveFocus();
    expect(entry().key).toBe('lesson:add-subtract');
    click('Choose a new trail');
    await settled('/en/maths/add-subtract');
    expect(entry()).toEqual({
      bearmatics: 1,
      key: 'topic:add-subtract',
      prevKey: 'subject:maths',
      depth: 2,
    });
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
    await browser(-1, '/en/maths/add-subtract');
    expect(leaveDialog()).toBeNull();
    expect(document.querySelector('.summary')).toBeNull();
    expect(heading()).toHaveFocus();
    // Forward into the ended lesson: its level menu with that level chosen, address fixed in
    // place (no lesson starts by itself, no new entry).
    fireEvent.click(screen.getByRole('radio', { name: /Level 3/ }));
    await browser(1, '/en/maths/add-subtract');
    expect(screen.getByRole('radio', { name: /Level 1/ })).toBeChecked();
    expect(button('Let’s count')).toBeInTheDocument();
    expect(window.history.length).toBe(length);
    expect(entry().key).toBe('topic:add-subtract');
  });
});

describe('QA383-02: Back and Forward over an ended lesson, then the app’s Back', () => {
  it('from a menu reached from Home: the app’s Back goes back to the one subject and Home entries', async () => {
    render(<App />);
    startMaths();
    await browser(-1, '/en/maths/add-subtract');
    await browser(-1, '/en/maths');
    await browser(-1, '/en/');
    await browser(1, '/en/maths');
    await browser(1, '/en/maths/add-subtract');
    await browser(1, '/en/maths/add-subtract');
    expect(entry()).toEqual({
      bearmatics: 1,
      key: 'topic:add-subtract',
      prevKey: 'subject:maths',
      depth: 2,
    });
    const length = window.history.length;
    click('Back');
    await settled('/en/maths');
    click('Back to courses');
    await settled('/en/');
    expect(entry()).toEqual({ bearmatics: 1, key: 'home', prevKey: null, depth: 0 });
    expect(window.history.length).toBe(length);
  });

  it('from a menu opened from a link: the same as a plain app’s Back (its subject on top of it)', async () => {
    window.history.replaceState(null, '', '/en/maths/add-subtract/3');
    render(<App startRoute={parse('/en/maths/add-subtract/3')} />);
    await settled('/en/maths/add-subtract/3');
    click('Let’s count');
    await settled('/en/maths/add-subtract/3/play');
    await browser(-1, '/en/maths/add-subtract/3');
    await browser(1, '/en/maths/add-subtract/3');
    click('Back');
    await settled('/en/maths');
    expect(entry()).toEqual({
      bearmatics: 1,
      key: 'subject:maths',
      prevKey: 'topic:add-subtract',
      depth: 1,
    });
    // Browser Back: the menu it came from, not a second subject screen.
    await browser(-1, '/en/maths/add-subtract/3');
    expect(entry()).toEqual({ bearmatics: 1, key: 'topic:add-subtract', prevKey: null, depth: 0 });
  });
});

describe('browser Back with a window open', () => {
  it('closes only Settings, focus back on the gear; the next Back changes the screen', async () => {
    render(<App />);
    click('Logic');
    click(/^Honey hunt/);
    click('Settings');
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
    await browser(-1, '/en/logic/honey-hunt');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button('Settings')).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'Honey hunt' })).toBeVisible();
    await browser(-1, '/en/logic');
    await browser(-1, '/en/');
    expect(button('Logic')).toBeInTheDocument();
  });

  it('closes the maths hint and keeps the lesson', async () => {
    render(<App />);
    startMaths();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '9' } });
    click('Show a hint');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await browser(-1, '/en/maths/add-subtract/1/play');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('textbox')).toHaveValue('9');
  });

  it('closes the level-age popup and keeps the menu', async () => {
    render(<App />);
    click('Logic');
    click(/^Honey hunt/);
    const badge = document.querySelector<HTMLElement>('.level-option.level-2 .level-age')!;
    fireEvent.pointerDown(badge);
    fireEvent.click(badge);
    expect(document.querySelector('.level-age-popup')).not.toBeNull();
    await browser(-1, '/en/logic/honey-hunt/2');
    expect(document.querySelector('.level-age-popup')).toBeNull();
    expect(screen.getByRole('radio', { name: /Level 2/ })).toBeChecked();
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
  it('stops history writes until the page comes back from the browser cache', async () => {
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
    await settled('/en/logic');
  });

  it('a click that opens a new tab (Ctrl) keeps the history writes', async () => {
    render(<App />);
    click('Settings');
    const link = screen.getByRole('link', { name: 'About Bearmatics' });
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link, { ctrlKey: true });
    click('Close settings');
    click('Logic');
    await settled('/en/logic');
  });
});

describe('opening a Games for two address', () => {
  it('takes no focus on load, like every other screen', () => {
    window.history.replaceState(null, '', '/en/games-for-two');
    render(<App startRoute={parse('/en/games-for-two')} />);
    expect(screen.getByRole('heading', { name: 'Choose a game' })).not.toHaveFocus();
  });
});

// Code review fixes (PR #91): windows have one entry of their own; browser Back/Forward never
// adds an entry; reload in a lesson, a link-opened sign-in, the About flag, the own-move wait,
// the level kept from an address.
describe('code review fixes', () => {
  it('M1: a window opened on the first entry has its own entry; Back closes only the window', async () => {
    render(<App />);
    expect(entry()).toMatchObject({ key: 'home', depth: 0 });
    fireEvent.pointerDown(button('Settings'));
    click('Settings');
    expect(entry()).toMatchObject({ key: 'home', depth: 1, window: expect.any(Number) });
    expect(where()).toBe('/en/');
    await browser(-1, '/en/');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button('Settings')).toHaveFocus();
    expect(entry()).toMatchObject({ key: 'home', depth: 0 });
    // Forward never opens it again: its old entry is stepped over.
    act(() => window.history.go(1));
    await settled('/en/');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(entry()).toMatchObject({ key: 'home', depth: 0 });
  });

  it('M1: the window’s own close goes back over its entry (no stray entry)', async () => {
    render(<App />);
    click('Logic');
    click('Settings');
    expect(entry()).toMatchObject({ key: 'subject:logic', depth: 2 });
    click('Close settings');
    await settled('/en/logic');
    expect(entry()).toEqual({ bearmatics: 1, key: 'subject:logic', prevKey: 'home', depth: 1 });
  });

  it('M1: the leave question from the app’s Back has its own entry; Leave leaves no stray entry', async () => {
    render(<App />);
    startMaths();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '7' } });
    click('Choose level');
    expect(entry()).toMatchObject({
      key: 'lesson:add-subtract',
      depth: 4,
      window: expect.any(Number),
    });
    click('Choose a new trail');
    await settled('/en/maths/add-subtract');
    expect(entry()).toEqual({
      bearmatics: 1,
      key: 'topic:add-subtract',
      prevKey: 'subject:maths',
      depth: 2,
    });
  });

  it('M2: Back in a lesson with work goes back to the same entry (no push); Forward stays', async () => {
    render(<App />);
    startMaths();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '7' } });
    window.history.replaceState({ ...window.history.state, mark: 1 }, '');
    const length = window.history.length;
    const push = vi.spyOn(window.history, 'pushState');
    await browser(-1, '/en/maths/add-subtract/1/play');
    expect(leaveDialog()).toBeInTheDocument();
    expect(entry()).toMatchObject({ key: 'lesson:add-subtract', mark: 1 });
    // The leave question opened by a browser Back has no entry of its own.
    expect(push).not.toHaveBeenCalled();
    // QA383-01: Back again keeps the question up, on the same entry.
    await browser(-1, '/en/maths/add-subtract/1/play');
    expect(leaveDialog()).toBeInTheDocument();
    expect(entry()).toMatchObject({ key: 'lesson:add-subtract', mark: 1 });
    expect(push).not.toHaveBeenCalled();
    expect(window.history.length).toBe(length);
  });

  it('L1: a reload in a lesson goes back onto its menu’s entry (one entry per menu)', async () => {
    window.history.replaceState(
      { bearmatics: 1, key: 'home', prevKey: null, depth: 0 },
      '',
      '/en/',
    );
    window.history.pushState(
      { bearmatics: 1, key: 'subject:logic', prevKey: 'home', depth: 1 },
      '',
      '/en/logic',
    );
    window.history.pushState(
      { bearmatics: 1, key: 'topic:honey-hunt', prevKey: 'subject:logic', depth: 2 },
      '',
      '/en/logic/honey-hunt',
    );
    window.history.pushState(
      { bearmatics: 1, key: 'lesson:honey-hunt', prevKey: 'topic:honey-hunt', depth: 3 },
      '',
      '/en/logic/honey-hunt/2/play',
    );
    render(<App startRoute={parse('/en/logic/honey-hunt/2/play')} />);
    await settled('/en/logic/honey-hunt/2');
    expect(entry()).toEqual({
      bearmatics: 1,
      key: 'topic:honey-hunt',
      prevKey: 'subject:logic',
      depth: 2,
    });
    expect(screen.getByRole('radio', { name: /Level 2/ })).toBeChecked();
  });

  it('L2: signing in on a sign-in page opened from a link replaces it', async () => {
    window.history.replaceState(null, '', '/en/sign-in');
    const length = window.history.length;
    render(<App startRoute={parse('/en/sign-in')} />);
    await waitFor(() => expect(screen.getByLabelText('Username')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'kid' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-password' } });
    await act(async () => {
      fireEvent.submit(screen.getByLabelText('Username').closest('form')!);
    });
    await settled('/en/');
    expect(entry()).toEqual({ bearmatics: 1, key: 'home', prevKey: null, depth: 0 });
    expect(window.history.length).toBe(length);
  });

  it('L3: the About flag ends at the next tap when the page stayed', async () => {
    render(<App />);
    click('Settings');
    const link = screen.getByRole('link', { name: 'About Bearmatics' });
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link);
    click('Close settings');
    fireEvent.pointerDown(button('Logic'));
    click('Logic');
    await settled('/en/logic');
  });

  it('L3: an Alt-click (a download) keeps the history writes', async () => {
    render(<App />);
    click('Settings');
    const link = screen.getByRole('link', { name: 'About Bearmatics' });
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link, { altKey: true });
    click('Close settings');
    click('Logic');
    await settled('/en/logic');
  });

  it('L4: a late landing of the app’s own Back is not repeated (one step only)', async () => {
    render(<App />);
    click('Logic');
    const go = window.history.go.bind(window.history);
    const moves: number[] = [];
    // The browser is slow: the step lands after the wait has run out.
    vi.spyOn(window.history, 'go').mockImplementation((delta?: number) => {
      moves.push(delta ?? 0);
      setTimeout(() => go(delta), 1300);
    });
    vi.spyOn(window.history, 'back').mockImplementation(() => window.history.go(-1));
    click('Back to courses');
    await act(() => new Promise((done) => setTimeout(done, 1800)));
    await settled('/en/');
    expect(moves).toEqual([-1]);
    expect(entry()).toMatchObject({ key: 'home', depth: 0 });
    expect(screen.getByRole('heading', { name: 'What shall we learn today?' })).toBeInTheDocument();
  });

  it('a level from an address stays in it only until its menu is left', async () => {
    window.history.replaceState(null, '', '/en/logic/honey-hunt/1');
    render(<App startRoute={parse('/en/logic/honey-hunt/1')} />);
    expect(where()).toBe('/en/logic/honey-hunt/1');
    click('Back');
    await settled('/en/logic');
    click(/^Honey hunt/);
    await settled('/en/logic/honey-hunt');
  });
});
