import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../App';
import { ACCOUNT } from '../testing/account';
import { fakeServer, reply } from '../testing/fakeServer';
import { parse } from './route';

// SCRUM-377 (SCRUM-380): every screen has an address; browser Back/Forward walk the screens.
let signedIn = false;
beforeEach(() => {
  signedIn = false;
  localStorage.setItem('bearmatics-logic-demo-seen', '1');
  fakeServer(() => reply({ account: signedIn ? ACCOUNT : null, available: false }));
});
afterEach(() => localStorage.clear());

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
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
  it('writes each screen: course tap pushes, level and language replace', async () => {
    render(<App />);
    expect(where()).toBe('/en/');
    expect(document.title).toBe('Bearmatics');
    const length = window.history.length;
    click('Logic');
    expect(where()).toBe('/en/logic');
    expect(window.history.length).toBe(length + 1);
    expect(document.title).toBe('Logic – Bearmatics');
    fireEvent.click(screen.getByRole('radio', { name: /Level 6/ }));
    expect(where()).toBe('/en/logic/6');
    expect(document.title).toBe('Logic, level 6 – Bearmatics');
    // Level and language changes add no entries.
    expect(window.history.length).toBe(length + 1);
    click('Settings');
    click('Slovenčina');
    click('Zavrieť nastavenia');
    await waitFor(() => expect(where()).toBe('/sk/logic/6'));
    expect(document.title).toBe('Logika, úroveň 6 – Bearmatics');
    // Settings had its own entry (now a Forward entry); the language changed the menu's entry
    // in place.
    await waitFor(() => expect(window.history.state).toMatchObject({ key: 'course:logic' }));
    expect(window.history.state.window).toBeUndefined();
    expect(window.history.length).toBe(length + 2);
  });

  it('app Back goes history.back() to the entry it came from', async () => {
    render(<App />);
    const length = window.history.length;
    click('Logic');
    click('Back to courses');
    expect(screen.getByRole('button', { name: 'Logic' })).toBeInTheDocument();
    await waitFor(() => expect(where()).toBe('/en/'));
    expect(window.history.length).toBe(length + 1);
    // Forward walks into Logic again, focus on its heading.
    await browser(1, '/en/logic');
    await waitFor(() => expect(heading()).toHaveFocus());
    expect(heading()).toHaveTextContent('Which puzzle shall we try?');
  });

  it('browser Back and Forward show the screens with focus on the heading', async () => {
    render(<App />);
    click('Small maths');
    fireEvent.click(screen.getByRole('radio', { name: /Level 3/ }));
    expect(where()).toBe('/en/small-maths/3');
    await browser(-1, '/en/');
    expect(screen.getByRole('button', { name: 'Small maths' })).toBeInTheDocument();
    expect(heading()).toHaveFocus();
    expect(document.title).toBe('Bearmatics');
    await browser(1, '/en/small-maths/3');
    expect(screen.getByRole('radio', { name: /Level 3/ })).toBeChecked();
    expect(heading()).toHaveFocus();
  });

  it('a lesson has its own address; Back from it without work leaves to the menu', async () => {
    render(<App />);
    click('Logic');
    fireEvent.click(screen.getByRole('radio', { name: /Level 2/ }));
    click('Let’s plan');
    expect(where()).toBe('/en/logic/2/play');
    expect(document.title).toBe('Logic, level 2 – Bearmatics');
    await browser(-1, '/en/logic/2');
    expect(screen.getByRole('radio', { name: /Level 2/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Let’s plan' })).toBeInTheDocument();
    // Forward into the ended lesson starts nothing: its level menu with the lesson's level, on the
    // menu's own entry (code review L1). Level 3 first, so the checks wait for the Forward to be
    // handled (the lesson's level 2 comes back) instead of passing before it lands.
    fireEvent.click(screen.getByRole('radio', { name: /Level 3/ }));
    expect(where()).toBe('/en/logic/3');
    act(() => window.history.go(1));
    await waitFor(() => expect(screen.getByRole('radio', { name: /Level 2/ })).toBeChecked());
    await waitFor(() => expect(where()).toBe('/en/logic/2'));
    expect(screen.getByRole('button', { name: 'Let’s plan' })).toBeInTheDocument();
    expect(window.history.state).toMatchObject({ key: 'course:logic' });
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
    ['/sk/logic/6', '/sk/logic/6', /Úroveň 6/],
    ['/en/logic/6/play', '/en/logic/6', /Level 6/],
    ['/en/small-maths/2/play', '/en/small-maths/2', /Level 2/],
    ['/sk/maths/7', '/sk/maths/7', /Úroveň 7/],
    ['/en/english/3', '/en/english/3', /Level 3/],
    ['/en/word-search/2/', '/en/word-search/2', /Level 2/],
    ['/en/logic/99', '/en/logic', /Level 1/],
    ['/en/small-maths/1', '/en/small-maths/1', /Level 1/],
  ])('%s shows the level menu (%s) with the level chosen, no lesson', (address, path, level) => {
    const length = window.history.length;
    openAt(address);
    expect(where()).toBe(path);
    expect(window.history.length).toBe(length);
    expect(screen.getByRole('radio', { name: level })).toBeChecked();
    expect(document.querySelector('.viewport-progress')).toBeNull();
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

  it('app Back on a screen opened from a link goes to its parent (push)', async () => {
    openAt('/en/logic/6');
    const length = window.history.length;
    click('Back to courses');
    expect(where()).toBe('/en/');
    expect(window.history.length).toBe(length + 1);
    await browser(-1, '/en/logic/6');
    expect(screen.getByRole('radio', { name: /Level 6/ })).toBeChecked();
  });
});
