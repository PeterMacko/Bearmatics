// SCRUM-472: the Characters choice of the Pokémon names menu through the whole app: the default,
// a change, the remembered group, blocked storage, tap guards and the questions of the lesson.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import * as picker from '../bearPicks/picker';
import { BEAR_PICKS_KEY } from '../bearPicks/storage';
import { copy } from '../i18n';
import { openSubject, openTopic } from '../testing/openMathematics';
import { button } from '../testing/ui';
import { NAME_GROUP_KEY } from './nameGroup';
import { GROUP_CHARACTERS, GROUP_PICTURE, NAME_GROUPS, type NameGroup } from './nameGroups';
import * as names from './pokemonNames';

let now = 1000;
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const choice = (language: 'en' | 'sk' = 'en') =>
  screen.queryByRole('group', { name: copy[language].nameGroups });
/** The tile's radio by its whole accessible name (exactly the group's name). */
const tile = (group: NameGroup, language: 'en' | 'sk' = 'en') =>
  within(choice(language)!).getByRole('radio', { name: copy[language].nameGroupNames[group] });
const chosen = () =>
  NAME_GROUPS.filter((group) => (tile(group) as HTMLInputElement).checked).join();
const stored = () => localStorage.getItem(NAME_GROUP_KEY);
const start = () => act(async () => fireEvent.click(button(/Let’s listen/), { detail: 1 }));
const level = (n: number) =>
  fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^Level ${n} `) }));
const buttons = () => [...document.querySelectorAll<HTMLElement>('.name-options button')];
const target = () => document.querySelector<HTMLElement>('.names-picture')!.dataset.picture!;
const blockStorage = () => {
  const blocked = () => {
    throw new Error('blocked');
  };
  vi.stubGlobal('localStorage', {
    getItem: blocked,
    setItem: blocked,
    removeItem: blocked,
    key: () => null,
    length: 0,
    clear: () => undefined,
  });
};
/** Answers every question right; returns the shown Pokémon and every name on the buttons. */
async function playThrough() {
  const shown: string[] = [];
  const offered = new Set<string>();
  while (!document.querySelector('.summary')) {
    const id = target();
    shown.push(id);
    for (const b of buttons()) offered.add(b.dataset.name!);
    now += 700;
    await act(async () => fireEvent.click(buttons().find((b) => b.dataset.name === id)!));
    await act(async () => fireEvent.click(button('Check answer')));
    await act(async () => fireEvent.click(button(/Next name|See how you did/)));
  }
  return { shown, offered: [...offered] };
}

describe('the Characters choice in the Pokémon names menu', () => {
  it('three tiles named exactly by the group, Favourites chosen, above the count; on both levels', () => {
    render(<App />);
    openTopic('pokemon-names', 'en');
    for (const n of [1, 2]) {
      level(n);
      const radios = within(choice()!).getAllByRole('radio');
      expect(radios.map((r) => r.getAttribute('value'))).toEqual([...NAME_GROUPS]);
      for (const group of NAME_GROUPS)
        expect(tile(group)).toHaveAccessibleName(copy.en.nameGroupNames[group]);
      expect(chosen()).toBe('favourites');
      expect(choice()!.nextElementSibling).toHaveClass('session-options');
      expect(screen.getByRole('radio', { name: '10 exercises' })).toBeChecked();
    }
    // Opening the menu remembers nothing.
    expect(stored()).toBeNull();
  });

  it('each tile shows its group’s character as a decoration (no name, not draggable, no sound)', () => {
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    render(<App />);
    openTopic('pokemon-names', 'en');
    expect(GROUP_PICTURE).toEqual({ favourites: 'pikachu', jungle: 'zarude', mewtwo: 'mewtwo' });
    for (const group of NAME_GROUPS) {
      const label = tile(group).closest('label')!;
      const picture = label.querySelector('.name-group-picture')!;
      expect(picture).toHaveAttribute('aria-hidden', 'true');
      expect(picture.children).toHaveLength(1);
      fireEvent.click(label, { detail: 1 });
      expect(tile(group)).toBeChecked();
    }
    expect(play).not.toHaveBeenCalled();
  });

  it('Slovak: „Postavičky“ with the Slovak names', () => {
    render(<App startRoute={{ language: 'sk', screen: { name: 'home' } }} />);
    openTopic('pokemon-names', 'sk');
    expect(within(choice('sk')!).getAllByRole('radio')).toHaveLength(3);
    for (const name of ['Obľúbené', 'Tajomstvá džungle', 'Mewtwo vracia úder'])
      expect(within(choice('sk')!).getByRole('radio', { name })).toBeInTheDocument();
  });

  it('no other topic has it (Words shares the English course, Matching pairs keeps Cards)', () => {
    for (const topic of ['words', 'matching-pairs', 'add-subtract', 'honey-hunt'] as const) {
      const { unmount } = render(<App />);
      openTopic(topic, 'en');
      expect(document.querySelector('.name-groups'), topic).toBeNull();
      unmount();
    }
  });

  it('keyboard: native radios of one name, between the levels and the count', () => {
    render(<App />);
    openTopic('pokemon-names', 'en');
    const order = [
      ...document.querySelectorAll<HTMLElement>('.selection input, .selection button'),
    ].map((e) => e.getAttribute('name') ?? 'start');
    expect(order).toEqual([
      ...Array(2).fill('english-level'),
      ...Array(3).fill('name-group'),
      ...Array(3).fill('english-size'),
      'start',
    ]);
    // Arrow keys and Space reach the radio as a click with detail 0.
    fireEvent.click(tile('mewtwo'), { detail: 0 });
    expect(chosen()).toBe('mewtwo');
  });
});

describe('the remembered group', () => {
  it('a choice is remembered at once and shown again after a reload; the lesson plays it', async () => {
    const { unmount } = render(<App />);
    openTopic('pokemon-names', 'en');
    fireEvent.click(tile('jungle'));
    expect(stored()).toBe('"jungle"');
    unmount();
    render(<App />);
    openTopic('pokemon-names', 'en');
    expect(chosen()).toBe('jungle');
    level(2);
    fireEvent.click(screen.getByRole('radio', { name: '20 exercises' }));
    await start();
    const { shown, offered } = await playThrough();
    expect(new Set(shown).size).toBe(20);
    for (const id of [...shown, ...offered]) expect(GROUP_CHARACTERS.jungle).toContain(id);
    // 80 name buttons: also characters that are not in Favourites.
    expect(offered.some((id) => !GROUP_CHARACTERS.favourites.includes(id as 'mew'))).toBe(true);
  });

  it('a broken or unknown value shows Favourites', () => {
    for (const raw of ['"legendary"', 'jungle', '{', '3']) {
      localStorage.setItem(NAME_GROUP_KEY, raw);
      const { unmount } = render(<App />);
      openTopic('pokemon-names', 'en');
      expect(chosen(), raw).toBe('favourites');
      unmount();
    }
  });

  it('the reopened menu reads it again (changed meanwhile, e.g. in another tab)', () => {
    render(<App />);
    openTopic('pokemon-names', 'en');
    fireEvent.click(tile('jungle'));
    fireEvent.click(button('Back'));
    localStorage.setItem(NAME_GROUP_KEY, '"mewtwo"');
    fireEvent.click(button(/^Pokémon names/));
    expect(chosen()).toBe('mewtwo');
  });

  it('blocked storage: the shown group plays, Play again keeps it, the reopened menu shows Favourites', async () => {
    blockStorage();
    const deal = vi.spyOn(names, 'generateNameSession');
    render(<App />);
    openTopic('pokemon-names', 'en');
    expect(chosen()).toBe('favourites');
    fireEvent.click(tile('mewtwo'));
    level(2);
    expect(chosen()).toBe('mewtwo');
    fireEvent.click(screen.getByRole('radio', { name: '5 exercises' }));
    await start();
    expect(deal).toHaveBeenLastCalledWith(5, 5, 'mewtwo');
    await playThrough();
    now += 700;
    await act(async () => fireEvent.click(button('Play again'), { detail: 1 }));
    expect(deal).toHaveBeenCalledTimes(2);
    expect(deal).toHaveBeenLastCalledWith(5, 5, 'mewtwo');
    expect(GROUP_CHARACTERS.mewtwo).toContain(target());
    fireEvent.click(button('Choose level'));
    expect(chosen()).toBe('favourites');
  });

  it('Play again keeps the group of the lesson just played, not one remembered meanwhile', async () => {
    const deal = vi.spyOn(names, 'generateNameSession');
    render(<App />);
    openTopic('pokemon-names', 'en');
    fireEvent.click(tile('jungle'));
    // Not 5: the count is the lesson's own too (code review L2).
    fireEvent.click(screen.getByRole('radio', { name: '20 exercises' }));
    await start();
    await playThrough();
    localStorage.setItem(NAME_GROUP_KEY, '"mewtwo"');
    now += 700;
    await act(async () => fireEvent.click(button('Play again'), { detail: 1 }));
    expect(deal.mock.calls).toEqual([
      [4, 20, 'jungle'],
      [4, 20, 'jungle'],
    ]);
  });

  it.each([
    ['"mewtwo"', 'mewtwo'],
    [null, 'favourites'],
  ] as const)(
    'Bear picks plays the remembered group (%s: %s), without the choice',
    async (raw, group) => {
      vi.spyOn(picker, 'pickGame').mockReturnValue({ topic: 'pokemon-names', shown: 2 });
      localStorage.setItem(BEAR_PICKS_KEY, JSON.stringify({ age: 6, size: 10 }));
      const deal = vi.spyOn(names, 'generateNameSession');
      render(<App />);
      // Remembered after the app opened: read when the game starts.
      if (raw) localStorage.setItem(NAME_GROUP_KEY, raw);
      fireEvent.click(button('Bear picks a game'), { detail: 1 });
      now += 700;
      expect(document.querySelector('.name-groups')).toBeNull();
      await act(async () => fireEvent.click(button('Play'), { detail: 1 }));
      expect(deal).toHaveBeenLastCalledWith(5, 10, group);
    },
  );
});

it('the rest of a double tap that opened the menu does not change the group; a later tap and the keyboard do', () => {
  render(<App />);
  openSubject('memory', 'en');
  now += 700;
  fireEvent.click(button(/^Pokémon names/), { detail: 1 });
  const label = tile('mewtwo').closest('label')!;
  // Chromium: the second click of a double click; Firefox touch: a fresh tap soon after.
  fireEvent.click(label, { detail: 2 });
  fireEvent.click(tile('mewtwo'), { detail: 2 });
  now += 300;
  fireEvent.click(label, { detail: 1 });
  expect(chosen()).toBe('favourites');
  expect(stored()).toBeNull();
  fireEvent.click(tile('jungle'), { detail: 0 });
  expect(chosen()).toBe('jungle');
  now += 700;
  fireEvent.click(label, { detail: 1 });
  expect(chosen()).toBe('mewtwo');
  expect(stored()).toBe('"mewtwo"');
});

// Code review M1: the menu appears under the finger on the way out of a lesson too.
describe.each(['summary', 'leave question'] as const)(
  'a double tap out of a lesson: %s',
  (exit) => {
    const row = (n: number) => screen.getByRole('radio', { name: new RegExp(`^Level ${n} `) });
    /** Plays Mewtwo on level 1 and leaves with a tap; the names menu shows. */
    const leave = async () => {
      render(<App />);
      openTopic('pokemon-names', 'en');
      fireEvent.click(tile('mewtwo'));
      fireEvent.click(screen.getByRole('radio', { name: '5 exercises' }));
      await start();
      if (exit === 'summary') await playThrough();
      else {
        await act(async () => fireEvent.click(buttons()[0]));
        fireEvent.click(button('Choose level'));
      }
      now += 5000;
      // The button in the page (the bar's Back has the summary button's name).
      const out = exit === 'summary' ? 'Choose level' : 'Choose a new trail';
      fireEvent.click(screen.getByText(out, { selector: '.secondary' }), { detail: 1 });
      expect(chosen()).toBe('mewtwo');
      expect(row(1)).toBeChecked();
    };

    it('its second tap changes neither the group nor the level; a tap after the settle time does', async () => {
      await leave();
      const label = tile('jungle').closest('label')!;
      const second = row(2).closest('label')!;
      now += 80;
      fireEvent.click(label, { detail: 2 });
      fireEvent.click(tile('jungle'), { detail: 2 }); // Chromium: straight to the radio
      fireEvent.click(second, { detail: 2 });
      now += 170; // a fresh tap, 250 ms after the exit
      fireEvent.click(label, { detail: 1 });
      fireEvent.click(second, { detail: 1 });
      now += 340; // 590 ms after the exit
      fireEvent.click(label, { detail: 1 });
      expect(chosen()).toBe('mewtwo');
      expect(stored()).toBe('"mewtwo"');
      expect(row(1)).toBeChecked();
      now += 20;
      fireEvent.click(label, { detail: 1 });
      expect(chosen()).toBe('jungle');
      expect(stored()).toBe('"jungle"');
      fireEvent.click(second, { detail: 1 });
      expect(row(2)).toBeChecked();
    });

    it('the keyboard is never held back; the count and Start work at once, as before', async () => {
      await leave();
      fireEvent.click(tile('jungle'), { detail: 0 });
      expect(chosen()).toBe('jungle');
      fireEvent.click(row(2), { detail: 0 });
      expect(row(2)).toBeChecked();
      fireEvent.click(screen.getByRole('radio', { name: '10 exercises' }), { detail: 1 });
      expect(screen.getByRole('radio', { name: '10 exercises' })).toBeChecked();
      await start();
      expect(document.querySelector('.names-picture')).not.toBeNull();
    });
  },
);
