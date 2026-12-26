// SCRUM-399: English levels 4-5 "Pokémon names" through the whole app (menu, lesson, review,
// summary). jsdom plays no audio, so play() is mocked here (the files: pokemonAudio.test).
import { readdirSync } from 'node:fs';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from '../App';
import * as picker from '../bearPicks/picker';
import { BEAR_PICKS_KEY } from '../bearPicks/storage';
import { LEVEL_AGES } from '../levelAges';
import * as art from '../logic/PokemonArt';
import { POKEMON_PICTURES } from '../logic/pexeso';
import { PLAYS_KEY } from '../progress/playCounts';
import { fakeServer, reply } from '../testing/fakeServer';
import { openTopic } from '../testing/openMathematics';
import { button, flush } from '../testing/ui';
import { pokemonName } from './pokemonNames';

let played: string[] = [];
let failPlay = false;

beforeEach(() => {
  played = [];
  failPlay = false;
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    played.push(new URL(this.src).pathname);
    return failPlay ? Promise.reject(new Error('blocked')) : Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const nameButtons = () => [...document.querySelectorAll<HTMLButtonElement>('.name-options button')];
const nameButton = (id: string) => nameButtons().find((b) => b.dataset.name === id)!;
const picture = () => screen.getByRole('img', { name: 'Which Pokémon is this?' });
/** The Pokémon shown (tests only: the picture's data attribute, never its accessible name). */
const target = () => picture().dataset.picture!;

async function startNames(level: 4 | 5, size = '5 exercises') {
  render(<App />);
  openTopic('pokemon-names', 'en');
  fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^Level ${level - 3} `) }));
  fireEvent.click(screen.getByRole('radio', { name: size }));
  await act(async () => fireEvent.click(button(/Let’s listen/)));
}

async function answer(id: string) {
  await act(async () => fireEvent.click(nameButton(id)));
  await act(async () => fireEvent.click(button('Check answer')));
}

test('menu: Pokémon names levels 1-2 (today’s English 4-5) with the renamed names', () => {
  render(<App />);
  openTopic('pokemon-names', 'en');
  expect(screen.getByRole('radio', { name: /^Level 1 / }).closest('label')).toHaveTextContent(
    'Level 1 · 2 names',
  );
  expect(screen.getByRole('radio', { name: /^Level 2 / }).closest('label')).toHaveTextContent(
    'Level 2 · 4 names',
  );
});

test('menu in Slovak: the same levels with their Slovak names', () => {
  render(<App startRoute={{ language: 'sk', screen: { name: 'home' } }} />);
  openTopic('pokemon-names', 'sk');
  expect(screen.getByRole('radio', { name: /^Úroveň 1 / }).closest('label')).toHaveTextContent(
    'Úroveň 1 · 2 mená',
  );
  expect(screen.getByRole('radio', { name: /^Úroveň 2 / }).closest('label')).toHaveTextContent(
    'Úroveň 2 · 4 mená',
  );
});

test('level 4: a picture, 2 name buttons (one is the Pokémon shown), nothing plays on Start', async () => {
  await startNames(4);
  expect(played).toEqual([]);
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Choose the right name');
  expect(screen.getByText('Level 1')).toBeInTheDocument();
  expect(screen.getByRole('progressbar')).toHaveAttribute('max', '5');
  expect(screen.getByRole('group', { name: 'Names' })).toBe(
    document.querySelector('.name-options'),
  );
  expect(nameButtons()).toHaveLength(2);
  expect(nameButtons().map((b) => b.dataset.name)).toContain(target());
  for (const b of nameButtons())
    expect(b).toHaveTextContent(pokemonName(b.dataset.name as 'eevee'));
  // No speaker: the target's name is heard only from its own button.
  expect(screen.queryByRole('button', { name: 'Play the word again' })).toBeNull();
});

test('level 5: 4 different name buttons on every question, the Pokémon shown among them', async () => {
  await startNames(5);
  for (let i = 1; i <= 5; i++) {
    const ids = nameButtons().map((b) => b.dataset.name);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
    expect(ids).toContain(target());
    await answer(target());
    await act(async () => fireEvent.click(button(/Next name|See how you did/)));
  }
  expect(document.querySelector('.summary')).not.toBeNull();
});

/** Every element outside the name buttons: no Pokémon name in its text or labels (any case). */
function expectNoNameOutsideButtons() {
  const names = POKEMON_PICTURES.map((id) => new RegExp(pokemonName(id), 'i'));
  const grid = document.querySelector('.name-options')!;
  for (const el of document.body.querySelectorAll('*')) {
    if (grid.contains(el)) continue;
    const ownText = [...el.childNodes]
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent)
      .join(' ');
    const labels = ['aria-label', 'alt', 'title', 'aria-description']
      .map((a) => el.getAttribute(a) ?? '')
      .join(' ');
    for (const name of names) {
      expect(ownText).not.toMatch(name);
      expect(labels).not.toMatch(name);
    }
  }
}

test('nothing but the name buttons says which Pokémon it is (accessible names and text)', async () => {
  await startNames(5);
  expect(picture()).toHaveAccessibleName('Which Pokémon is this?');
  expectNoNameOutsideButtons();
});

test('review I11: the same in Slovak', async () => {
  render(<App startRoute={{ language: 'sk', screen: { name: 'home' } }} />);
  openTopic('pokemon-names', 'sk');
  fireEvent.click(screen.getByRole('radio', { name: /^Úroveň 2 / }));
  await act(async () => fireEvent.click(button(/Poďme počúvať/)));
  expect(screen.getByRole('img', { name: 'Ktorý Pokémon je to?' })).toBeInTheDocument();
  expectNoNameOutsideButtons();
});

test('tapping a name plays its file and selects it; one at a time; the playing button lights', async () => {
  await startNames(5);
  const [first, second] = nameButtons();
  await act(async () => fireEvent.click(first));
  expect(played).toEqual([`/audio/pokemon/${first.dataset.name}.mp3`]);
  expect(first).toHaveAttribute('aria-pressed', 'true');
  expect(first).toHaveAttribute('data-playing', 'true');
  await act(async () => fireEvent.click(second));
  expect(played.at(-1)).toBe(`/audio/pokemon/${second.dataset.name}.mp3`);
  expect(first).toHaveAttribute('aria-pressed', 'false');
  expect(first).toHaveAttribute('data-playing', 'false');
  expect(second).toHaveAttribute('aria-pressed', 'true');
});

test('Peter: names ignore the feedback-sound mute (like English words)', async () => {
  await startNames(4);
  fireEvent.click(button('Settings'));
  await act(async () => fireEvent.click(document.querySelector('.sound-toggle')!));
  expect(document.querySelector('.sound-toggle')).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(button('Close settings'));
  await act(async () => fireEvent.click(nameButtons()[0]));
  expect(played).toEqual([`/audio/pokemon/${nameButtons()[0].dataset.name}.mp3`]);
});

test('a failed play shows the could-not-play line; Try again replays the last tapped name', async () => {
  await startNames(5);
  failPlay = true;
  const [, tapped] = nameButtons();
  await act(async () => fireEvent.click(tapped));
  expect(screen.getByRole('alert')).toHaveTextContent('The name could not play.');
  failPlay = false;
  await act(async () => fireEvent.click(button('Try again')));
  expect(played).toEqual([
    `/audio/pokemon/${tapped.dataset.name}.mp3`,
    `/audio/pokemon/${tapped.dataset.name}.mp3`,
  ]);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('Check without a name asks to choose first and is not a mistake', async () => {
  await startNames(4);
  await act(async () => fireEvent.click(button('Check answer')));
  expect(screen.getByRole('status')).toHaveTextContent('Choose a name first.');
  await answer(target());
  expect(screen.getByRole('status')).toHaveTextContent('That’s it! Nicely done.');
});

test('wrong answer: try again; the Pokémon returns in review; first tries only; nothing plays on Next or review', async () => {
  await startNames(5);
  const missed = target();
  const wrong = nameButtons().find((b) => b.dataset.name !== missed)!;
  await answer(wrong.dataset.name!);
  expect(screen.getByRole('status')).toHaveTextContent('Not quite. Have another try');
  expect(wrong).toHaveAttribute('data-state', 'incorrect');
  await answer(missed);
  expect(button(/Next name/)).toHaveFocus();
  const taps = played.length;
  for (let i = 2; i <= 5; i++) {
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: /Next name|Review tricky ones/ })),
    );
    // A new question starts quiet and focuses its first name button.
    expect(played).toHaveLength(taps + (i - 2));
    expect(nameButtons()[0]).toHaveFocus();
    await answer(target());
  }
  await act(async () => fireEvent.click(button(/Review tricky ones/)));
  expect(played).toHaveLength(taps + 4);
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
    'Let’s listen to these again',
  );
  expect(target()).toBe(missed);
  await answer(missed);
  await act(async () => fireEvent.click(button(/See how you did/)));
  expect(screen.getByText('4 / 5')).toBeInTheDocument();
  expect(screen.getByText('5 names completed')).toBeInTheDocument();
  // SCRUM-408 (review M2): the summary names the topic (Memory → Pokémon names).
  expect(document.querySelector('.summary .eyebrow')).toHaveTextContent('Pokémon names');
});

test('Peter: the names lesson says "name", not "word" (position, Next, failed play, summary)', async () => {
  await startNames(5);
  expect(screen.getByText('Name 1 of 5')).toBeInTheDocument();
  failPlay = true;
  await act(async () => fireEvent.click(nameButtons()[0]));
  expect(screen.getByRole('alert')).toHaveTextContent('The name could not play.');
  failPlay = false;
  await act(async () => fireEvent.click(button('Try again')));
  await answer(target());
  expect(button('Next name')).toBeInTheDocument();
  while (!document.querySelector('.summary')) {
    await act(async () => fireEvent.click(button(/Next name|See how you did/)));
    if (document.querySelector('.summary')) break;
    await answer(target());
  }
  expect(screen.getByText('5 names completed')).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(/\bwords?\b/i);
});

test('Peter, in Slovak: "meno" instead of "slovo" (position, Next, failed play, review, summary)', async () => {
  render(<App startRoute={{ language: 'sk', screen: { name: 'home' } }} />);
  openTopic('pokemon-names', 'sk');
  fireEvent.click(screen.getByRole('radio', { name: /^Úroveň 2 / }));
  fireEvent.click(screen.getByRole('radio', { name: '5 príkladov' }));
  await act(async () => fireEvent.click(button(/Poďme počúvať/)));
  const skTarget = () => screen.getByRole('img', { name: 'Ktorý Pokémon je to?' }).dataset.picture!;
  expect(screen.getByText('Meno 1 z 5')).toBeInTheDocument();
  failPlay = true;
  await act(async () => fireEvent.click(nameButtons()[0]));
  expect(screen.getByRole('alert')).toHaveTextContent('Meno sa nepodarilo prehrať.');
  failPlay = false;
  await act(async () => fireEvent.click(button('Skúsiť znova')));
  const missed = skTarget();
  const wrong = nameButtons().find((b) => b.dataset.name !== missed)!.dataset.name!;
  for (const id of [wrong, missed]) {
    await act(async () => fireEvent.click(nameButton(id)));
    await act(async () => fireEvent.click(button('Skontrolovať')));
  }
  expect(button('Ďalšie meno')).toBeInTheDocument();
  for (let i = 2; i <= 5; i++) {
    await act(async () => fireEvent.click(button(/Ďalšie meno/)));
    await act(async () => fireEvent.click(nameButton(skTarget())));
    await act(async () => fireEvent.click(button('Skontrolovať')));
  }
  await act(async () => fireEvent.click(button(/Precvičiť náročné príklady/)));
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
    'Vypočujme si tieto mená ešte raz',
  );
  await act(async () => fireEvent.click(nameButton(skTarget())));
  await act(async () => fireEvent.click(button('Skontrolovať')));
  await act(async () => fireEvent.click(button(/Pozrieť výsledok/)));
  expect(screen.getByText('5 vypočutých mien')).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(/slov/i);
});

test('Back with a chosen name asks before leaving; leaving returns to the English home', async () => {
  await startNames(4);
  await act(async () => fireEvent.click(nameButtons()[0]));
  fireEvent.click(button('Choose level'));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  fireEvent.click(button('Choose a new trail'));
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Pokémon names');
  expect(screen.queryByRole('progressbar')).toBeNull();
});

test('Play again: a new names lesson of the same level at its first question, quiet', async () => {
  await startNames(4);
  while (!document.querySelector('.summary')) {
    await answer(target());
    await act(async () => fireEvent.click(button(/Next name|See how you did/)));
  }
  const before = played.length;
  await act(async () => fireEvent.click(button('Play again'), { detail: 1 }));
  expect(screen.getByText('Name 1 of 5')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Choose the right name');
  expect(nameButtons()).toHaveLength(2);
  expect(played).toHaveLength(before);
});

test('review M1: every picture of the lesson starts loading at Start (no card back); each Pokémon gets a new image', async () => {
  const preload = vi.spyOn(art, 'preloadSetArt');
  const artId = (url: string) => /\/([a-z]+)\.(?:svg|png|webp)/.exec(url)?.[1];
  await startNames(5);
  const asked = preload.mock.calls.flatMap(([, pictures]) => [...pictures]);
  const loading = preload.mock.results.flatMap((r) => r.value as string[]).map(artId);
  const shown: string[] = [];
  for (let i = 1; i <= 5; i++) {
    shown.push(target());
    // An image, or the numbered placeholder of a missing file.
    const old = picture().firstElementChild;
    expect(old).not.toBeNull();
    await answer(target());
    await act(async () => fireEvent.click(button(/Next name|See how you did/)));
    // The previous Pokémon's image is gone: a still-loading picture never shows the old one.
    if (i < 5) expect(picture().firstElementChild).not.toBe(old);
  }
  expect(preload).toHaveBeenCalledTimes(1);
  expect(asked).toEqual(shown);
  expect(preload.mock.calls[0][4]).toEqual({ back: false });
  // Whichever files are there (none, some or all): those of this lesson, nothing else.
  const files = readdirSync('src/logic/pokemon-cards').map((file) => file.split('.')[0]);
  expect(loading).toEqual(shown.filter((id) => files.includes(id)));
});

test('review I4: after Start the name preloads are exactly the current and the next question’s /audio/pokemon files', async () => {
  for (const link of document.head.querySelectorAll('link[data-word-preload]')) link.remove();
  await startNames(5);
  const atStart = [...document.head.querySelectorAll<HTMLLinkElement>('link[data-word-preload]')]
    .map((link) => new URL(link.href).pathname)
    .sort();
  const first = nameButtons().map((b) => b.dataset.name);
  await answer(target());
  await act(async () => fireEvent.click(button(/Next name/)));
  const second = nameButtons().map((b) => b.dataset.name);
  expect(atStart).toEqual(
    [...new Set([...first, ...second])].map((id) => `/audio/pokemon/${id}.mp3`).sort(),
  );
});

test('review I6: Bear picks starting English 4 opens the names lesson and plays nothing', async () => {
  let now = 1000;
  // Every guard sees time passing beyond its 600 ms.
  vi.spyOn(performance, 'now').mockImplementation(() => (now += 700));
  const realPickGame = picker.pickGame;
  const englishFour = LEVEL_AGES.filter((r) => r.topic === 'pokemon-names' && r.shown === 1);
  vi.spyOn(picker, 'pickGame').mockImplementation((age, exclude, rng) =>
    realPickGame(age, exclude, rng, englishFour),
  );
  localStorage.setItem(BEAR_PICKS_KEY, JSON.stringify({ age: 5, size: 5 }));
  render(<App />);
  fireEvent.click(button('Bear picks a game'), { detail: 1 });
  // SCRUM-403: the next-game screen names the topic and its level.
  expect(document.querySelector('.pick-game')).toHaveTextContent(/Pokémon names.*Level 1 /);
  await act(async () => fireEvent.click(button('Play'), { detail: 1 }));
  expect(document.querySelector('.names-picture')).not.toBeNull();
  expect(nameButtons()).toHaveLength(2);
  expect(played).toEqual([]);
});

test('review I6: a signed-in level 4 lesson is recorded as pokemon-names:1 in the play counts', async () => {
  const account = {
    kind: 'password',
    username: 'kid',
    nickname: 'Kid',
    look: { fur: 0, background: 0, head: 3, neck: 0, eyes: 0 },
    email: null,
  };
  let total = 7;
  const calls = fakeServer(({ path, body }) => {
    if (path === '/api/me') return reply({ account });
    if (path === '/api/auth/google') return reply({ available: false });
    if (path === '/api/progress') return reply({ points: total });
    if (path === '/api/progress/lessons') return reply({ lessonId: 'c'.repeat(32) }, 201);
    if (path === '/api/progress/lessons/finish') {
      total += (body as { points: number }).points;
      return reply({ points: total, added: (body as { points: number }).points });
    }
    return reply({ error: 'not_found' }, 404);
  });
  render(<App />);
  await flush();
  openTopic('pokemon-names', 'en');
  fireEvent.click(screen.getByRole('radio', { name: /^Level 1 / }));
  fireEvent.click(screen.getByRole('radio', { name: '5 exercises' }));
  await act(async () => fireEvent.click(button(/Let’s listen/)));
  await waitFor(() =>
    expect(calls.find((c) => c.path === '/api/progress/lessons')?.body).toEqual({ size: 5 }),
  );
  while (!document.querySelector('.summary')) {
    await answer(target());
    await act(async () => fireEvent.click(button(/Next name|See how you did/)));
  }
  await waitFor(() =>
    expect(calls.find((c) => c.path === '/api/progress/lessons/finish')).toBeDefined(),
  );
  expect(JSON.parse(localStorage.getItem(PLAYS_KEY)!)['password:kid'].counts).toEqual({
    'pokemon-names:1': 1,
  });
});

test('levels 1-2 keep their speaker and word files (names do not change the word URLs)', async () => {
  render(<App />);
  openTopic('words', 'en');
  fireEvent.click(screen.getByRole('radio', { name: '5 exercises' }));
  await act(async () => fireEvent.click(button(/Let’s listen/)));
  expect(played).toHaveLength(1);
  expect(played[0]).toMatch(/^\/audio\/words\/[a-z]+\.mp3$/);
  expect(button('Play the word again')).toBeInTheDocument();
  expect(document.querySelector('.names-picture')).toBeNull();
});
