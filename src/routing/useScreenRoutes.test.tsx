import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../App';
import { ACCOUNT } from '../testing/account';
import { fakeServer, reply } from '../testing/fakeServer';
import { parse } from './route';

// SCRUM-377 (SCRUM-380): every screen has an address; browser Back/Forward walk the screens.
// SCRUM-403: Home → subject → topic (level menu) → lesson.
let signedIn = false;
beforeEach(() => {
  signedIn = false;
  localStorage.setItem('bearmatics-logic-demo-seen', '1');
  fakeServer(() => reply({ account: signedIn ? ACCOUNT : null, available: false }));
});
afterEach(() => localStorage.clear());

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const radio = (name: RegExp) => screen.getByRole('radio', { name });
const where = () => window.location.pathname;
const heading = () => screen.getAllByRole('heading', { level: 2 })[0];
const openAt = (address: string) => {
  const url = new URL(address, 'https://bearmatics.test');
  window.history.replaceState(null, '', address);
  return render(<App startRoute={parse(url.pathname, url.search)} />);
};
/** The browser's own Back/Forward (the popstate lands a moment later). */
const browser = async (go: -1 | 1, path: string) => {
  act(() => window.history.go(go));
  await waitFor(() => expect(where()).toBe(path));
};

describe('addresses while the child taps', () => {
  it('writes each screen: subject and topic taps push, level and language replace', async () => {
    render(<App />);
    expect(where()).toBe('/en/');
    expect(document.title).toBe('Bearmatics');
    const length = window.history.length;
    click('Logic');
    expect(where()).toBe('/en/logic');
    expect(window.history.length).toBe(length + 1);
    expect(document.title).toBe('Logic – Bearmatics');
    click(/^What comes next\?/);
    expect(where()).toBe('/en/logic/what-comes-next');
    expect(window.history.length).toBe(length + 2);
    expect(document.title).toBe('What comes next? – Bearmatics');
    fireEvent.click(radio(/^Level 3 /));
    expect(where()).toBe('/en/logic/what-comes-next/3');
    expect(document.title).toBe('What comes next?, level 3 – Bearmatics');
    // Level and language changes add no entries.
    expect(window.history.length).toBe(length + 2);
    click('Settings');
    click('Slovenčina');
    click('Zavrieť nastavenia');
    await waitFor(() => expect(where()).toBe('/sk/logic/what-comes-next/3'));
    expect(document.title).toBe('Čo príde ďalej?, úroveň 3 – Bearmatics');
    // Settings had its own entry (now a Forward entry); the language changed the menu's entry
    // in place.
    await waitFor(() =>
      expect(window.history.state).toMatchObject({ key: 'topic:what-comes-next' }),
    );
    expect(window.history.state.window).toBeUndefined();
    expect(window.history.length).toBe(length + 3);
  });

  it('app Back goes history.back() to the entry it came from: topic → subject → Home', async () => {
    render(<App />);
    const length = window.history.length;
    click('Logic');
    click(/^Honey hunt/);
    click('Back');
    await waitFor(() => expect(where()).toBe('/en/logic'));
    expect(heading()).toHaveTextContent('What shall we try?');
    click('Back to courses');
    expect(screen.getByRole('button', { name: 'Logic' })).toBeInTheDocument();
    await waitFor(() => expect(where()).toBe('/en/'));
    expect(window.history.length).toBe(length + 2);
    // Forward walks into Logic and Honey hunt again, focus on their headings.
    await browser(1, '/en/logic');
    await waitFor(() => expect(heading()).toHaveFocus());
    expect(heading()).toHaveTextContent('What shall we try?');
    await browser(1, '/en/logic/honey-hunt');
    await waitFor(() => expect(heading()).toHaveFocus());
    expect(heading()).toHaveTextContent('Honey hunt');
  });

  it('browser Back and Forward show the screens with focus on the heading', async () => {
    render(<App />);
    click('Maths');
    click(/^Small maths/);
    fireEvent.click(radio(/^Level 3 /));
    expect(where()).toBe('/en/maths/small-maths/3');
    await browser(-1, '/en/maths');
    expect(screen.getByRole('button', { name: /^Small maths/ })).toBeInTheDocument();
    expect(heading()).toHaveFocus();
    expect(document.title).toBe('Maths – Bearmatics');
    await browser(-1, '/en/');
    expect(screen.getByRole('button', { name: 'Maths' })).toBeInTheDocument();
    expect(heading()).toHaveFocus();
    expect(document.title).toBe('Bearmatics');
    await browser(1, '/en/maths');
    await browser(1, '/en/maths/small-maths/3');
    expect(radio(/^Level 3 /)).toBeChecked();
    expect(heading()).toHaveFocus();
  });

  it('a lesson has its own address; Back from it without work leaves to the menu', async () => {
    render(<App />);
    click('Logic');
    click(/^What comes next\?/);
    fireEvent.click(radio(/^Level 2 /));
    click('Let’s plan');
    expect(where()).toBe('/en/logic/what-comes-next/2/play');
    expect(document.title).toBe('What comes next?, level 2 – Bearmatics');
    await browser(-1, '/en/logic/what-comes-next/2');
    expect(radio(/^Level 2 /)).toBeChecked();
    expect(screen.getByRole('button', { name: 'Let’s plan' })).toBeInTheDocument();
    // Forward into the ended lesson starts nothing: its level menu with the lesson's level, on the
    // menu's own entry (code review L1). Level 3 first, so the checks wait for the Forward to be
    // handled (the lesson's level 2 comes back) instead of passing before it lands.
    fireEvent.click(radio(/^Level 3 /));
    expect(where()).toBe('/en/logic/what-comes-next/3');
    act(() => window.history.go(1));
    await waitFor(() => expect(radio(/^Level 2 /)).toBeChecked());
    await waitFor(() => expect(where()).toBe('/en/logic/what-comes-next/2'));
    expect(screen.getByRole('button', { name: 'Let’s plan' })).toBeInTheDocument();
    expect(window.history.state).toMatchObject({ key: 'topic:what-comes-next' });
  });

  it('Bear picks, Games for two and the account screens have addresses', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled());
    click('Bear picks a game');
    expect(where()).toBe('/en/bear-picks');
    click(/^5/);
    expect(where()).toBe('/en/bear-picks');
    click('Back to courses');
    await waitFor(() => expect(where()).toBe('/en/'));
    click('Games for two');
    expect(where()).toBe('/en/games-for-two');
    click(/Matching pairs/);
    expect(where()).toBe('/en/games-for-two/pexeso');
    await browser(-1, '/en/games-for-two');
    expect(screen.getByRole('heading', { name: 'Choose a game' })).toBeInTheDocument();
    await browser(-1, '/en/');
    click('Sign in');
    expect(where()).toBe('/en/sign-in');
    click('Create account');
    expect(where()).toBe('/en/sign-up');
    expect(document.title).toBe('Create an account – Bearmatics');
  });
});

describe('opening an address', () => {
  it.each([
    ['/sk/memory/matching-pairs/2', '/sk/memory/matching-pairs/2', /^Úroveň 2 /],
    ['/en/logic/honey-hunt/2/play', '/en/logic/honey-hunt/2', /^Level 2 /],
    ['/en/maths/small-maths/2/play', '/en/maths/small-maths/2', /^Level 2 /],
    ['/sk/maths/multiply-divide/2', '/sk/maths/multiply-divide/2', /^Úroveň 2 /],
    ['/en/english/words/3', '/en/english/words/3', /^Level 3 /],
    ['/en/logic/word-search/2/', '/en/logic/word-search/2', /^Level 2 /],
    ['/en/logic/honey-hunt/99', '/en/logic/honey-hunt', /^Level 1 /],
    ['/sk/memory/pokemon-names/3', '/sk/memory/pokemon-names', /^Úroveň 1 /],
    ['/en/maths/small-maths/1', '/en/maths/small-maths/1', /^Level 1 /],
    ['/en/maths/add-subtract/5', '/en/maths/add-subtract/5', /^Level 5 /],
  ])('%s shows the level menu (%s) with the level chosen, no lesson', (address, path, level) => {
    const length = window.history.length;
    openAt(address);
    expect(where()).toBe(path);
    expect(window.history.length).toBe(length);
    expect(radio(level)).toBeChecked();
    expect(document.querySelector('.viewport-progress')).toBeNull();
  });

  it.each([
    ['/en/logic/6', '/en/logic', 'What shall we try?'],
    ['/en/maths/honey-hunt', '/en/maths', 'What shall we try?'],
    ['/sk/memory', '/sk/memory', 'Čo skúsime?'],
    ['/en/word-search', '/en/', 'What shall we learn today?'],
    ['/en/small-maths/2', '/en/', 'What shall we learn today?'],
  ])('%s opens %s (fixed in place)', (address, path, title) => {
    const length = window.history.length;
    openAt(address);
    expect(where()).toBe(path);
    expect(window.history.length).toBe(length);
    expect(heading()).toHaveTextContent(title);
  });

  it('opens Slovak Home for /?lang=sk', () => {
    openAt('/?lang=sk');
    expect(where()).toBe('/sk/');
    expect(document.documentElement.lang).toBe('sk');
  });

  it('opens English Home for an unknown address and fixes it in place', () => {
    const length = window.history.length;
    openAt('/xyz/logic');
    expect(where()).toBe('/en/');
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByRole('heading', { name: 'What shall we learn today?' })).toBeInTheDocument();
    expect(window.history.length).toBe(length);
  });

  it('keeps the developer query (?rooms=) on every address', () => {
    openAt('/en/?rooms=ws%3A%2F%2F127.0.0.1%3A8790');
    click('Logic');
    expect(window.location.search).toBe('?rooms=ws%3A%2F%2F127.0.0.1%3A8790');
  });

  it('opens Bear picks first screen for its lesson address', () => {
    openAt('/en/bear-picks/play');
    expect(where()).toBe('/en/bear-picks');
    expect(screen.getByRole('heading', { name: 'How old are you?' })).toBeInTheDocument();
  });

  it('profile while signed out waits for the account, then shows sign-in (replace)', async () => {
    const length = window.history.length;
    openAt('/en/profile');
    // Neutral while the account loads: no sign-in form flashes.
    expect(screen.queryByRole('heading', { name: 'Sign in' })).toBeNull();
    await waitFor(() => expect(where()).toBe('/en/sign-in'));
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(window.history.length).toBe(length);
    // Code review L5: the correction on load takes no focus, like every address-opened screen.
    await act(() => new Promise((done) => setTimeout(done, 30)));
    expect(screen.getByRole('heading', { name: 'Sign in' })).not.toHaveFocus();
  });

  it('sign-in while signed in shows the profile (replace)', async () => {
    signedIn = true;
    openAt('/sk/sign-in');
    await waitFor(() => expect(where()).toBe('/sk/profile'));
    expect(screen.getByRole('heading', { name: 'Ahoj, Kid!' })).toBeInTheDocument();
    await act(() => new Promise((done) => setTimeout(done, 30)));
    expect(screen.getByRole('heading', { name: 'Ahoj, Kid!' })).not.toHaveFocus();
    expect(document.title).toBe('Tvoj profil – Bearmatics');
    expect(window.location.href).not.toMatch(/kid/i);
  });

  it('Google sign-in return (/?account=) works as before, then shows its address', async () => {
    openAt('/?account=google-failed');
    await waitFor(() => expect(where()).toBe('/en/sign-in'));
    expect(window.location.search).toBe('');
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('app Back on a screen opened from a link goes to its parent (push): topic → subject → Home', async () => {
    openAt('/en/memory/matching-pairs/3');
    const length = window.history.length;
    click('Back');
    expect(where()).toBe('/en/memory');
    expect(window.history.length).toBe(length + 1);
    click('Back to courses');
    expect(where()).toBe('/en/');
    expect(window.history.length).toBe(length + 2);
    await browser(-1, '/en/memory');
    await browser(-1, '/en/memory/matching-pairs/3');
    expect(radio(/^Level 3 /)).toBeChecked();
  });
});

// SCRUM-408 (code review M1): a tab open across the deploy still holds entries the old version
// wrote (course menus: `/en/logic/6` with key `course:logic`, ...). Browser Back onto one shows
// the nearest valid screen and fixes the entry in place, so Back walks on to Home.
describe('history entries written by the old version (course menus)', () => {
  it.each([
    ['/en/logic/6', 'course:logic', '/en/logic', 'subject:logic', 'What shall we try?'],
    ['/en/maths/3', 'course:math', '/en/maths', 'subject:maths', 'What shall we try?'],
    ['/en/small-maths', 'course:small', '/en/', 'home', 'What shall we learn today?'],
    ['/en/word-search/2', 'course:wordsearch', '/en/', 'home', 'What shall we learn today?'],
  ])(
    'Back onto %s (%s) shows %s in place, then Back reaches Home',
    async (old, key, shown, now, title) => {
      window.history.replaceState(
        { bearmatics: 1, key: 'home', prevKey: null, depth: 0 },
        '',
        '/en/',
      );
      window.history.pushState({ bearmatics: 1, key, prevKey: 'home', depth: 1 }, '', old);
      window.history.pushState(
        { bearmatics: 1, key: 'bear-picks', prevKey: key, depth: 2 },
        '',
        '/en/bear-picks',
      );
      const length = window.history.length;
      // The tab reloads on Bear picks with the new version.
      render(<App startRoute={parse('/en/bear-picks')} />);
      expect(where()).toBe('/en/bear-picks');
      act(() => window.history.go(-1));
      await waitFor(() => expect(window.history.state).toMatchObject({ key: now, depth: 1 }));
      expect(where()).toBe(shown);
      expect(heading()).toHaveTextContent(title);
      // Fixed in place: no entry added (an added one wiped Forward and caught every later Back).
      expect(window.history.length).toBe(length);
      act(() => window.history.go(-1));
      await waitFor(() => expect(window.history.state).toMatchObject({ key: 'home', depth: 0 }));
      expect(where()).toBe('/en/');
      expect(heading()).toHaveTextContent('What shall we learn today?');
      expect(window.history.length).toBe(length);
    },
  );
});
