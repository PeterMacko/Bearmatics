import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { PexesoSnapshot, RoomEvent, Seat, SeatView } from '../../shared/roomsProtocol';

/** SCRUM-448 (protocol v6): these tests are Pexeso's (the race has its own). */
type RoomSnapshot = PexesoSnapshot;
import App from '../App';
import { FeedbackAudio } from '../audio';
import { copy } from '../i18n';
import { CARD_SET_KEY } from '../logic/cardSet';
import { PEXESO_SIZE_KEY, RACE_LEVEL_KEY } from './settings/rememberedSettings';
import { PexesoBack } from '../logic/PexesoArt';
import * as art from '../logic/PokemonArt';
import { PEXESO_PICTURES, PEXESO_SETS, SET_PICTURES, type PexesoSet } from '../logic/pexeso';
import { PLAYS_KEY } from '../progress/playCounts';
import type { LobbyView } from '../rooms/lobbyClient';
import type { RoomClientEvent } from '../rooms/roomClient';
import { fakeServer, reply, type Call } from '../testing/fakeServer';
import { openGamesForTwo, openLogic } from '../testing/openCourse';
import { COURSE_MENU } from '../courseMenus';
import { button } from '../testing/ui';
import { CODE_PICTURES, digitName } from './codePictures';
import { DUO_GIVE_UP_MS, DUO_ROOM_KEY, DUO_ROOM_PUBLIC_KEY } from './useDuoState';

// SCRUM-372/373: Pexeso with a friend in the app, against a fake rooms client (the server's
// rules are tested in rooms/; here: screens, code pictures, keypad, turn lock, messages,
// end screen, Play again, reload, leaving and the points of a game).

type Fake = {
  calls: string[];
  emit: (e: RoomClientEvent) => void;
  /** The client's connection status (tests set 'reconnecting'). */
  status: string;
  /** Subscribed listeners right now. */
  listeners: Set<(e: RoomClientEvent) => void>;
};
const h = vi.hoisted(() => ({ clients: [] as Fake[], lobbies: [] as FakeLobby[] }));
/** SCRUM-430: a fake lobby client (the hub's public games list). */
type FakeLobby = {
  closed: boolean;
  baseUrl: string;
  set: (view: LobbyView) => void;
  listeners: Set<(view: LobbyView) => void>;
};
vi.mock('../rooms/lobbyClient', () => ({
  createLobbyClient: ({ baseUrl }: { baseUrl: string }) => {
    let view: LobbyView = { status: 'connecting', games: [] };
    const listeners = new Set<(v: LobbyView) => void>();
    const fake: FakeLobby = {
      closed: false,
      baseUrl,
      listeners,
      set: (v) => {
        view = v;
        [...listeners].forEach((fn) => fn(v));
      },
    };
    h.lobbies.push(fake);
    return {
      get view() {
        return view;
      },
      subscribe: (fn: (v: LobbyView) => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      close: () => {
        fake.closed = true;
        listeners.clear();
      },
    };
  },
}));
vi.mock('../rooms/roomClient', () => ({
  createRoomClient: () => {
    const listeners = new Set<(e: RoomClientEvent) => void>();
    const fake: Fake = {
      calls: [],
      emit: (e) => [...listeners].forEach((fn) => fn(e)),
      status: 'open',
      listeners,
    };
    h.clients.push(fake);
    const log = (s: string) => () => void fake.calls.push(s);
    return {
      // SCRUM-456 (protocol 7): one create for every game; logged as before ("create 10
      // classic", "createTrail 9") so the existing expectations read the same.
      create: (
        game: string,
        settings: { size?: number; set?: string; level?: number },
        isPublic: boolean,
        look: unknown,
      ) =>
        fake.calls.push(
          `${game === 'trail' ? `createTrail ${settings.level}` : `create ${settings.size} ${settings.set}`}${isPublic ? ' public' : ''}${look ? ` look ${JSON.stringify(look)}` : ''}`,
        ),
      join: (code: string, o?: { listed?: boolean; look?: unknown }) =>
        fake.calls.push(
          `join ${code}${o?.listed ? ' listed' : ''}${o?.look ? ` look ${JSON.stringify(o.look)}` : ''}`,
        ),
      flip: (i: number) => fake.calls.push(`flip ${i}`),
      setSettings: (settings: object) => fake.calls.push(`settings ${JSON.stringify(settings)}`),
      sendLine: (line: readonly number[]) => fake.calls.push(`line ${line.join(',')}`),
      serverOffset: 0,
      serverNow: () => Date.now(),
      playAgain: log('again'),
      start: log('start'),
      leave: log('leave'),
      close: log('close'),
      ping: () => {},
      subscribe: (fn: (e: RoomClientEvent) => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      state: null,
      get status() {
        return fake.status;
      },
    };
  },
}));

const client = () => h.clients[h.clients.length - 1];
/** SCRUM-457 rv-app #2: the read-only line is in parts (none breaks inside): match it whole. */
const readLine = (text: string) => (_: string, el: Element | null) =>
  !!el?.classList.contains('room-settings-line') && el.textContent === text;
/**
 * A v5 snapshot written the 2-player way (SCRUM-434): `scores`, `again` and `friend` build the
 * two seats (seat 1 and seat 2); `result.winner` builds the result's pairs from the scores;
 * `seats` overrides them (3-4 players).
 */
type Legacy = Omit<Partial<PexesoSnapshot>, 'result'> & {
  /** SCRUM-456: shorthand for `settings` (protocol 7). */
  size?: 6 | 10 | 15;
  set?: PexesoSet;
  scores?: readonly [number, number];
  again?: readonly [boolean, boolean];
  friend?: 'none' | 'here' | 'away' | 'left';
  result?: null | { winner: Seat | null } | RoomSnapshot['result'];
};
const snap = (o: Legacy = {}): RoomSnapshot => {
  const {
    scores = [0, 0],
    again,
    friend = 'here',
    result = null,
    size = 6,
    set = 'classic',
    ...rest
  } = o;
  const phase = rest.phase ?? 'playing';
  const ready = (i: 0 | 1) => (again ? again[i] : phase !== 'ended');
  const seat = (n: 1 | 2): SeatView => ({
    seat: n,
    look: null,
    presence: n === (rest.you ?? 1) ? 'here' : friend === 'none' ? 'here' : friend,
    pairs: phase === 'waiting' ? 0 : scores[n - 1],
    ready: ready((n - 1) as 0 | 1),
    race: null,
  });
  const seats =
    friend === 'none' ? [seat((rest.you ?? 1) as 1 | 2)] : ([seat(1), seat(2)] as SeatView[]);
  const res =
    result && 'winner' in result
      ? {
          pairs: [
            { seat: 1 as Seat, pairs: scores[0] },
            { seat: 2 as Seat, pairs: scores[1] },
          ],
        }
      : result;
  return {
    game: 'pexeso',
    code: '3061',
    settings: { size, set },
    phase,
    you: 1,
    seats,
    board: Array.from({ length: 12 }, () => null),
    open: [],
    closing: false,
    turn: 1,
    result: res,
    ...rest,
  };
};
type Ev = { k: string; [key: string]: unknown };
const send = (s: RoomSnapshot, ev?: Ev) =>
  act(() =>
    client().emit(
      ev ? { type: 'state', state: s, ev: ev as RoomEvent } : { type: 'state', state: s },
    ),
  );
/** The others left (v5: a closed snapshot). */
const othersLeft = (o: Legacy = {}) => send(snap({ ...o, phase: 'closed', friend: 'left' }));

let now = 1000;
const wait = (ms: number) => {
  now += ms;
  act(() => vi.advanceTimersByTime(ms));
};
beforeEach(() => {
  now = 1000;
  h.clients.length = 0;
  h.lobbies.length = 0;
  sessionStorage.clear();
  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  localStorage.setItem('bearmatics-logic-demo-seen', '1');
  localStorage.removeItem(PEXESO_SIZE_KEY);
  localStorage.removeItem(RACE_LEVEL_KEY);
  fakeServer(() => reply({ error: 'not_signed_in' }, 401));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const click = (el: Element) => fireEvent.click(el, { detail: 1 });
/** Home → Games for two → Pexeso: the hub (with this picture count chosen). */
function toHub(size: 6 | 10 | 15 = 6, lang: 'en' | 'sk' = 'en') {
  if (size !== 6) localStorage.setItem(PEXESO_SIZE_KEY, String(size));
  openGamesForTwo(lang);
  wait(700);
  click(button(lang === 'sk' ? 'Pexeso' : 'Matching pairs'));
  wait(700);
}
const heading = () => screen.getByRole('heading', { level: 2 });
const cards = () =>
  within(screen.getByRole('group', { name: /^(Cards|Karty)$/ })).getAllByRole('button');

describe('code pictures (SCRUM-372)', () => {
  test('10 different animals, none of them a card picture; SK/EN names "3, frog"', () => {
    expect(new Set(CODE_PICTURES).size).toBe(10);
    for (const p of CODE_PICTURES) expect(PEXESO_PICTURES).not.toContain(p as never);
    expect(digitName(copy.en.duo.names, 3)).toBe('3, frog');
    expect(digitName(copy.sk.duo.names, 3)).toBe('3, žaba');
    for (const lang of ['en', 'sk'] as const)
      expect(new Set(CODE_PICTURES.map((p) => copy[lang].duo.names[p])).size).toBe(10);
  });
});

describe('Games for two on the home screen (SCRUM-368)', () => {
  test('Matching pairs (today’s Logic 6-8) is main’s again: no players choice, Start plays the single-player board', () => {
    openLogic('en', 'matching-pairs');
    click(screen.getByRole('radio', { name: /^Level 2 ·/ }));
    expect(screen.queryByRole('radio', { name: /^(Alone|With a friend)$/ })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Players' })).toBeNull();
    // The count keeps its room, invisible and inert (main's SCRUM-324 menu).
    expect(document.querySelector('.session-options-off')).toHaveAttribute('inert');
    click(document.querySelector('.start-button')!);
    expect(document.querySelectorAll('.pexeso-card')).toHaveLength(20);
    expect(h.clients).toHaveLength(0);
  });
  test('the last home card, after the four subjects; not a subject (no levels, no Bear picks)', () => {
    render(<App />);
    const titles = [...document.querySelectorAll('.course-options .course-title')].map(
      (e) => e.textContent,
    );
    expect(titles).toEqual(['Maths', 'Logic', 'Memory', 'English', 'Games with friends']);
    expect(button('Games with friends')).toHaveAccessibleDescription(
      'Play with friends, each on your own device',
    );
    // The course registry (menus, points, play counts, ages, Bear picks) has the five courses only.
    expect(Object.keys(COURSE_MENU).sort()).toEqual([
      'english',
      'logic',
      'math',
      'small',
      'wordsearch',
    ]);
  });
  test('home → game list → hub and Back: hub → game list → home, each heading focused', () => {
    openGamesForTwo();
    expect(heading()).toHaveTextContent('Choose a game');
    expect(heading()).toHaveFocus();
    expect(document.querySelector('.duo-screen .eyebrow')).toHaveTextContent('Games with friends');
    const list = screen.getByRole('list', { name: 'Games with friends' });
    // SCRUM-448: Pexeso and Trail race.
    expect(within(list).getAllByRole('button')).toHaveLength(2);
    expect(button('Matching pairs')).toHaveAccessibleDescription(
      '6, 10 or 15 pictures: take turns finding the pairs',
    );
    wait(700);
    click(button('Matching pairs'));
    expect(heading()).toHaveTextContent('Play with friends');
    expect(heading()).toHaveFocus();
    // SCRUM-457 (Q1): no Pictures or Cards on the hub.
    expect(screen.queryAllByRole('radio')).toEqual([]);
    click(screen.getByRole('button', { name: 'Back' }));
    expect(heading()).toHaveTextContent('Choose a game');
    expect(heading()).toHaveFocus();
    click(screen.getByRole('button', { name: 'Back' }));
    expect(heading()).toHaveTextContent('What shall we learn today?');
    expect(heading()).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(h.clients).toHaveLength(0);
  });
  test('Slovak: Hry pre dvoch → Pexeso', () => {
    openGamesForTwo('sk');
    expect(heading()).toHaveTextContent('Vyber si hru');
    expect(button('Pexeso')).toHaveAccessibleDescription(
      '6, 10 alebo 15 obrázkov: striedajte sa v hľadaní dvojíc',
    );
  });
  test('a double tap on the card does not also open the game under the finger', () => {
    render(<App />);
    click(button('Games with friends'));
    fireEvent.click(button('Matching pairs'), { detail: 2 });
    click(button('Matching pairs')); // within 600 ms of the screen change
    expect(heading()).toHaveTextContent('Choose a game');
  });
});

describe('menu and Start (AC 1, 2)', () => {
  test('Pexeso: the hub, its heading focused; Start with the remembered count (SCRUM-457)', () => {
    toHub(10);
    expect(heading()).toHaveTextContent('Play with friends');
    expect(heading()).toHaveFocus();
    click(button('Private'));
    expect(client().calls).toEqual(['create 10 classic']);
    expect(heading()).toHaveTextContent('Your game code');
    send(snap({ phase: 'waiting', size: 10, board: [], friend: 'none' }));
    expect(screen.getByRole('list', { name: /^Game code/ })).toHaveAccessibleName(
      'Game code: 3, frog; 0, cat; 6, rabbit; 1, dog',
    );
    expect(
      within(screen.getByRole('list', { name: /^Game code/ }))
        .getAllByRole('listitem')
        .map((t) => t.textContent),
    ).toEqual(['33, frog', '00, cat', '66, rabbit', '11, dog']);
    // SCRUM-434: the waiting room: my bear in seat 1, Start waits for a friend.
    expect(
      within(screen.getByRole('list', { name: 'Players' }))
        .getAllByRole('img')
        .map((p) => p.getAttribute('aria-label')),
    ).toEqual(['You, red player', 'Free place', 'Free place', 'Free place']);
    expect(button('Start')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Wait for at least one friend')).toBeInTheDocument();
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBe('3061');
    // Back leaves the waiting room (deleted on the server) and shows the hub again.
    click(screen.getByRole('button', { name: 'Back' }));
    expect(client().calls).toContain('leave');
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
    expect(heading()).toHaveTextContent('Play with friends');
  });
  test('a double tap on Pexeso does not also press the button under it on the hub', () => {
    openGamesForTwo();
    wait(700);
    click(button('Matching pairs'));
    fireEvent.click(button('Private'), { detail: 2 });
    click(button('Private')); // within 600 ms of the screen change
    expect(h.clients).toHaveLength(0);
  });
});

describe('Join keypad (AC 2, 11)', () => {
  test('every key has number + picture names; typing by number, picture and hardware keys', () => {
    toHub(6, 'sk');
    click(button('Pripojiť sa k súkromnej hre'));
    expect(heading()).toHaveTextContent('Napíš kód hry');
    wait(700); // the keypad ignores taps in its first 600 ms (the rest of the Join tap)
    const keypad = screen.getByRole('group', { name: 'Klávesy kódu' });
    expect(
      within(keypad)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual([
      '7, sova',
      '8, slimák',
      '9, lienka',
      '4, kačka',
      '5, prasiatko',
      '6, zajac',
      '1, pes',
      '2, myš',
      '3, žaba',
      '0, mačka',
      'Zmazať',
    ]);
    fireEvent.keyDown(window, { key: '3' });
    click(screen.getByRole('button', { name: '0, mačka' }));
    fireEvent.keyDown(window, { key: '9' });
    fireEvent.keyDown(window, { key: 'Backspace' });
    expect(screen.getByRole('list')).toHaveAccessibleName('Zatiaľ napísaný kód: 3, žaba; 0, mačka');
    click(screen.getByRole('button', { name: '6, zajac' }));
    expect(h.clients).toHaveLength(0);
    fireEvent.keyDown(window, { key: '1' });
    expect(client().calls).toEqual(['join 3061']);
    expect(screen.getByRole('button', { name: '5, prasiatko' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    fireEvent.keyDown(window, { key: '5' });
    expect(client().calls).toEqual(['join 3061']);
    // The friend's board arrives: the game screen.
    send(snap({ you: 2 }), { k: 'joined' });
    expect(cards()).toHaveLength(12);
  });
});

describe('messages (AC 6, 9)', () => {
  const join = () => {
    toHub();
    click(button('Join private game'));
    for (const k of '1234') fireEvent.keyDown(window, { key: k });
  };
  test.each([
    ['no-game', 'No game with this code', 'Type the code again'],
    ['expired', 'No game with this code', 'Type the code again'],
    ['full', 'This game is already full', 'Type the code again'],
    ['slow-down', 'Let’s wait a moment', 'Type the code again'],
  ] as const)('%s: the bear says it gently and offers to type again', (reason, title, action) => {
    join();
    act(() => client().emit({ type: 'ended', reason }));
    expect(heading()).toHaveTextContent(title);
    expect(heading()).toHaveFocus();
    wait(700);
    click(button(action));
    expect(heading()).toHaveTextContent('Type the game code');
  });
  test('cannot connect (no answer in 8 s or a version mismatch): Play alone / Back to menu', () => {
    toHub(10);
    click(button('Private'));
    wait(DUO_GIVE_UP_MS);
    expect(heading()).toHaveTextContent('Playing with friends doesn’t work right now');
    expect(client().calls).toContain('close');
    wait(700);
    click(button('Play alone'));
    expect(document.querySelectorAll('.pexeso-card')).toHaveLength(20);
    expect(document.querySelector('.duo-practice')).toBeNull();
    // A single-player Matching pairs lesson (10 pictures = level 2, today's Logic 7): its Back
    // shows the Matching pairs menu (SCRUM-403).
    expect(document.querySelector('.level-pill')).toHaveTextContent('Level 2');
    click(screen.getByRole('button', { name: 'Choose level' }));
    expect(heading()).toHaveTextContent('Matching pairs');
    expect(screen.getByRole('radio', { name: /^Level 2 ·/ })).toBeChecked();
  });
  test('the friend leaves: "Your friend left", Back to menu shows the game list', () => {
    toHub();
    click(button('Private'));
    send(snap());
    othersLeft();
    expect(heading()).toHaveTextContent('Everyone else left');
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
    wait(700);
    click(button('Back to menu'));
    expect(heading()).toHaveTextContent('Choose a game');
    expect(heading()).toHaveFocus();
  });
});

describe('the game (AC 3, 4, 7, 11)', () => {
  const play = (o: Legacy = {}) => {
    toHub();
    click(button('Private'));
    send(snap(o), { k: 'joined' });
    wait(700);
  };
  test('sounds (SCRUM-368 review): a found pair plays the correct chime as single-player, for either finder; flips and misses tick; the last pair only the fanfare', async () => {
    vi.spyOn(FeedbackAudio.prototype, 'setEnabled').mockResolvedValue(true);
    const sound = vi.spyOn(FeedbackAudio.prototype, 'play').mockReturnValue(true);
    play();
    await act(async () => {});
    const heard = () => sound.mock.calls.map((c) => c[0]);
    const board = snap().board.slice();
    send(snap({ open: [0] }), { k: 'flip', i: 0, seat: 1 });
    expect(heard()).toEqual(['flip']);
    sound.mockClear();
    // My pair, then the friend's pair: the flip tick of the second card and the correct chime.
    board[0] = { p: 'apple', found: true, by: 1 };
    board[5] = { p: 'apple', found: true, by: 1 };
    send(snap({ board, scores: [1, 0] }), { k: 'pair', seat: 1 });
    expect(heard()).toEqual(['flip', 'correct']);
    sound.mockClear();
    board[1] = { p: 'ball', found: true, by: 2 };
    board[6] = { p: 'ball', found: true, by: 2 };
    send(snap({ board, scores: [1, 1], turn: 2 }), { k: 'pair', seat: 2 });
    expect(heard()).toEqual(['flip', 'correct']);
    sound.mockClear();
    // A miss: only the tick.
    send(snap({ board, scores: [1, 1], turn: 2, open: [2, 3], closing: true }), {
      k: 'miss',
      seat: 2,
    });
    expect(heard()).toEqual(['flip']);
    sound.mockClear();
    // The last pair ends the game: the tick and the fanfare once, no correct chime (as
    // single-player, whose last pair plays the fanfare instead).
    const found = Array.from({ length: 12 }, () => ({ p: 'ball', found: true, by: 1 }) as const);
    send(snap({ phase: 'ended', board: found, scores: [4, 2], result: { winner: 1 } }), {
      k: 'end',
    });
    expect(heard().filter((c) => c === 'correct')).toEqual([]);
    expect(heard().filter((c) => c === 'complete')).toHaveLength(1);
    expect(heard().filter((c) => c === 'flip')).toHaveLength(1);
  });
  test('sounds: muted, a found pair plays nothing', async () => {
    vi.spyOn(FeedbackAudio.prototype, 'setEnabled').mockResolvedValue(true);
    const sound = vi.spyOn(FeedbackAudio.prototype, 'play').mockReturnValue(true);
    play();
    await act(async () => {});
    fireEvent.click(button('Settings'));
    fireEvent.click(screen.getByRole('button', { name: /^Sound (on|requested)$/ }));
    fireEvent.click(button('Close settings'));
    sound.mockClear();
    const board = snap().board.slice();
    board[0] = { p: 'apple', found: true, by: 2 };
    board[5] = { p: 'apple', found: true, by: 2 };
    send(snap({ board, scores: [0, 1], turn: 2 }), { k: 'pair', seat: 2 });
    expect(sound).not.toHaveBeenCalled();
  });
  test("someone else's turn: cards are inert (aria-disabled), taps send nothing; own turn sends", () => {
    play({ turn: 2 });
    // SCRUM-439: the colour name instead of "Friend's turn".
    expect(document.querySelector('.duo-turn')).toHaveTextContent('Blue player is playing');
    expect(cards()[0]).toHaveAttribute('aria-disabled', 'true');
    click(cards()[0]);
    expect(client().calls).toEqual(['create 6 classic']);
    send(snap({ turn: 1 }), { k: 'turn', seat: 1 });
    expect(document.querySelector('.duo-turn')).toHaveTextContent('Your turn');
    expect(document.querySelector('.pexeso-message')).toHaveTextContent('Your turn');
    click(cards()[4]);
    expect(client().calls).toEqual(['create 6 classic', 'flip 4']);
  });
  test('found pairs carry the finder’s mark and name; the bears say whose they are', () => {
    play();
    const board = snap().board.slice();
    board[0] = { p: 'apple', found: true, by: 2 };
    board[5] = { p: 'apple', found: true, by: 2 };
    send(snap({ board, scores: [0, 1], turn: 2 }), { k: 'pair', seat: 2 });
    // SCRUM-439: the finder's colour name instead of "your friend".
    expect(cards()[0]).toHaveAccessibleName('apple, found by Blue player');
    // SCRUM-434: the finder's seat (blue ▲ for seat 2), the same on every device.
    expect(cards()[0]).toHaveAttribute('data-by', '2');
    expect(cards()[0].querySelector('.duo-mark[data-shape="triangle"]')).not.toBeNull();
    expect(document.querySelector('.pexeso-message')).toHaveTextContent(
      'Blue player found a pair: apple.',
    );
    expect(screen.getByRole('img', { name: 'Blue player, 1 pair, on turn' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'You, red player, 0 pairs' })).toBeInTheDocument();
  });
  test('SCRUM-434: an away player does not hold the board (the server skips his turns)', () => {
    play();
    send(snap({ friend: 'away' }));
    expect(document.querySelector('.duo-wait-banner')).toBeNull();
    expect(cards()[3]).not.toHaveAttribute('aria-disabled');
    click(cards()[3]);
    expect(client().calls).toEqual(['create 6 classic', 'flip 3']);
    // This device's own connection down: the board waits ("Connecting again…").
    client().status = 'reconnecting';
    act(() => client().emit({ type: 'status', status: 'reconnecting' }));
    expect(document.querySelector('.duo-wait-banner')).toHaveTextContent('Connecting again…');
  });
  test('end: both counts, the draw message; Play again waits for the friend', () => {
    play();
    const found = Array.from({ length: 12 }, () => ({ p: 'ball', found: true, by: 1 }) as const);
    send(snap({ phase: 'ended', board: found, scores: [3, 3], result: { winner: null } }), {
      k: 'end',
    });
    const summary = document.querySelector('.summary')!;
    // SCRUM-439: the ranking (shared first place) instead of the counts line.
    expect(summary).toHaveTextContent('1st place: you, red player, 3 pairs');
    expect(summary).toHaveTextContent('1st place: blue player, 3 pairs');
    expect(summary).toHaveTextContent('Same number at the top: you win together!');
    wait(700);
    click(button('Play again'));
    expect(client().calls).toContain('again');
    // SCRUM-434: the creator's Play again: the room waits again (same seats); the friend has not
    // pressed yet: greyed "not back yet", Start waits.
    const back = { phase: 'waiting', board: [], scores: [3, 3], result: { winner: null } } as const;
    send(snap({ ...back, again: [true, false] }), { k: 'again', seat: 1 });
    expect(heading()).toHaveTextContent('Your game code');
    expect(screen.getByRole('img', { name: 'Blue player, not back yet' })).toBeInTheDocument();
    expect(button('Start')).toHaveAttribute('aria-disabled', 'true');
    send(snap({ ...back, again: [true, true] }), { k: 'again', seat: 2 });
    expect(button('Start')).not.toHaveAttribute('aria-disabled');
    wait(700);
    click(button('Start'));
    expect(client().calls.at(-1)).toBe('start');
    // Started: a new board.
    send(snap({ turn: 1 }), { k: 'start' });
    expect(cards()).toHaveLength(12);
    expect(heading()).toHaveFocus();
  });
  test('SCRUM-434: a joiner’s Play again before the creator: the waiting room, waiting for the creator', () => {
    play({ you: 2 });
    const found = Array.from({ length: 12 }, () => ({ p: 'ball', found: true, by: 1 }) as const);
    const end = {
      you: 2,
      phase: 'ended',
      board: found,
      scores: [4, 2],
      result: { winner: 1 },
    } as const;
    send(snap(end), { k: 'end' });
    expect(document.querySelector('.summary')).toBeInTheDocument();
    // The creator pressed first: this device still shows its end screen until it presses.
    send(snap({ ...end, phase: 'waiting', board: [], again: [true, false] }), {
      k: 'again',
      seat: 1,
    });
    expect(document.querySelector('.summary')).toBeInTheDocument();
    // SCRUM-439: it says the others wait already; Play again stays available.
    expect(document.querySelector('.duo-again-wait')).toHaveTextContent(
      'The others are in the waiting room.',
    );
    expect(button('Play again')).not.toHaveAttribute('aria-disabled');
    expect(button('Play again')).toHaveAccessibleDescription('The others are in the waiting room.');
    wait(700);
    click(button('Play again'));
    expect(client().calls.at(-1)).toBe('again');
    send(snap({ ...end, phase: 'waiting', board: [], again: [true, true] }), {
      k: 'again',
      seat: 2,
    });
    expect(heading()).toHaveTextContent('Your game code');
    expect(screen.getByText('Waiting for the creator to start…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  });
  test('a win and a loss say both counts; Back on the end screen leaves the room', () => {
    play({ you: 2 });
    send(snap({ you: 2, phase: 'ended', scores: [2, 4], result: { winner: 2 } }), { k: 'end' });
    expect(document.querySelector('.summary')).toHaveTextContent(
      '1st place: you, blue player, 4 pairs',
    );
    expect(document.querySelector('.summary')).toHaveTextContent('2nd place: red player, 2 pairs');
    // SCRUM-439: alone on top: "You found the most pairs!".
    expect(document.querySelector('.summary')).toHaveTextContent('You found the most pairs!');
    wait(700);
    // SCRUM-368 review: Back goes to the game list, so it says "Choose a game" (app bar too).
    expect(
      within(screen.getByRole('navigation')).getByRole('button', { name: 'Choose a game' }),
    ).toBeInTheDocument();
    click(
      within(document.querySelector<HTMLElement>('.summary')!).getByRole('button', {
        name: 'Choose a game',
      }),
    );
    expect(client().calls).toContain('leave');
    expect(heading()).toHaveTextContent('Choose a game');
  });
  test('leaving mid-game asks first (Leave confirmation); leaving tells the room', () => {
    play();
    expect(screen.queryByRole('button', { name: 'Choose level' })).toBeNull();
    click(screen.getByRole('button', { name: 'Choose a game' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Choose a new trail' }));
    expect(client().calls).toContain('leave');
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
    expect(heading()).toHaveTextContent('Choose a game');
  });
  test('Slovak: Back in the game and on the end screen says "Vyber si hru"', () => {
    toHub(6, 'sk');
    click(button('Súkromná'));
    send(snap(), { k: 'joined' });
    wait(700);
    expect(screen.queryByRole('button', { name: 'Vybrať úroveň' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Vyber si hru' })).toHaveAttribute(
      'title',
      'Vyber si hru',
    );
    send(snap({ phase: 'ended', scores: [2, 4], result: { winner: 2 } }), { k: 'end' });
    const summary = document.querySelector<HTMLElement>('.summary')!;
    expect(within(summary).getByRole('button', { name: 'Vyber si hru' })).toHaveTextContent(
      'Vyber si hru',
    );
    expect(within(summary).queryByRole('button', { name: 'Vybrať úroveň' })).toBeNull();
  });
});

describe('SCRUM-391: the card set (Cards) on the hub and on both boards', () => {
  /** Unmounts the app between two rounds of one test (a fresh home screen, no stored room). */
  const cleanupApp = () => {
    cleanup();
    h.clients.length = 0;
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  };
  const SECOND = PEXESO_SETS[1];
  const stored = () => localStorage.getItem(CARD_SET_KEY);
  /** The face/back wrappers of the board's cards. */
  const faces = () => [...document.querySelectorAll<HTMLElement>('.pexeso-card .pexeso-face')];

  test.each(['en', 'sk'] as const)(
    '%s: SCRUM-457 (Q1): the hub has no Pictures or Cards; opening it writes nothing',
    (lang) => {
      toHub(6, lang);
      expect(screen.queryByRole('group', { name: lang === 'sk' ? 'Karty' : 'Cards' })).toBeNull();
      expect(screen.queryByRole('group', { name: copy[lang].duo.pictures })).toBeNull();
      expect(screen.queryAllByRole('radio')).toEqual([]);
      expect(stored()).toBeNull();
    },
  );

  test('a new room starts with the set this device remembered (SCRUM-457: Q2)', () => {
    localStorage.setItem(CARD_SET_KEY, JSON.stringify(SECOND));
    toHub(10);
    click(button('Private'));
    expect(client().calls).toEqual([`create 10 ${SECOND}`]);
  });

  test('blocked storage: the hub still works, Start creates 6 pictures, Classic', () => {
    // localStorage only (the room code and tab id live in sessionStorage)
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', {
      getItem: blocked,
      setItem: blocked,
      removeItem: blocked,
      clear: () => {},
      key: () => null,
      length: 0,
    });
    toHub();
    click(button('Private'));
    expect(client().calls).toEqual(['create 6 classic']);
  });

  test("the joiner's board shows the room's set; the joiner's own remembered set never changes", () => {
    for (const [mine, room] of [
      ['classic', SECOND],
      [SECOND, 'classic'],
    ] as const) {
      localStorage.setItem(CARD_SET_KEY, JSON.stringify(mine));
      toHub();
      click(button('Join private game'));
      wait(700);
      for (const d of '3061') fireEvent.keyDown(window, { key: d });
      expect(client().calls).toEqual(['join 3061']); // no set when joining
      send(snap({ set: room, you: 2, turn: 1 }), { k: 'joined' });
      expect(cards()).toHaveLength(12);
      expect(faces().map((f) => f.dataset.set)).toEqual(Array(12).fill(room));
      // a face up and a found pair of the room's set
      const [p, q] = SET_PICTURES[room];
      const board = snap().board.slice();
      board[0] = { p, found: false };
      board[3] = { p: q, found: true, by: 1 };
      board[7] = { p: q, found: true, by: 1 };
      send(snap({ set: room, you: 2, board, open: [0], scores: [1, 0] }), {
        k: 'flip',
        i: 0,
        seat: 1,
      });
      expect(faces()[0].dataset.picture).toBe(p);
      expect(faces()[3].dataset.picture).toBe(q);
      expect(cards()[0]).toHaveAccessibleName(`Card 1, ${copy.en.pexeso.names[p]}`);
      expect(faces()[1].dataset.picture).toBeUndefined();
      expect(stored()).toBe(JSON.stringify(mine));
      act(() => client().emit({ type: 'ended', reason: 'expired' }));
      cleanupApp();
    }
  });

  test('both seats: every card back and face of the board is the room set (also the end state)', () => {
    for (const set of PEXESO_SETS) {
      toHub();
      click(button('Private'));
      send(snap({ set, phase: 'waiting', board: [] }));
      send(snap({ set }), { k: 'joined' });
      const downs = faces();
      expect(downs).toHaveLength(12);
      for (const f of downs) {
        expect(f.dataset.set).toBe(set);
        expect(f.dataset.picture).toBeUndefined();
      }
      // the back drawn is the set's own back (file or placeholder, whatever PexesoBack draws;
      // rendered by the same DOM renderer, since static markup adds image preload links)
      const probe = render(<PexesoBack set={set} />, {
        container: document.createElement('div'),
      });
      const back = probe.container.innerHTML;
      probe.unmount();
      for (const f of downs) expect(f.innerHTML).toBe(back);
      const found = SET_PICTURES[set]
        .slice(0, 6)
        .flatMap((p) => [p, p])
        .map((p) => ({ p, found: true, by: 1 }) as const);
      send(snap({ set, phase: 'ended', board: found, scores: [6, 0], result: { winner: 1 } }), {
        k: 'end',
      });
      for (const f of faces()) expect(f.dataset.set).toBe(set);
      act(() => client().emit({ type: 'ended', reason: 'expired' }));
      cleanupApp();
    }
  });

  test('the room set starts loading in the background once per room and set, when the room first shows it', () => {
    const preload = vi.spyOn(art, 'preloadRoomArt');
    toHub();
    click(button('Private'));
    send(snap({ set: SECOND, phase: 'waiting', board: [] }));
    expect(preload).toHaveBeenCalledTimes(1);
    expect(preload).toHaveBeenLastCalledWith(SECOND);
    send(snap({ set: SECOND }), { k: 'joined' });
    expect(preload).toHaveBeenCalledTimes(1); // same set: no second preload
    // The creator changes the set and back in the waiting room: nothing loads again.
    send(snap({ set: 'classic', phase: 'waiting', board: [] }));
    send(snap({ set: SECOND, phase: 'waiting', board: [] }));
    expect(preload.mock.calls.filter(([set]) => set === SECOND)).toHaveLength(1);
    act(() => client().emit({ type: 'ended', reason: 'expired' }));
    preload.mockRestore();
  });

  // Code review (part A, 1 and 2): what was loaded is remembered per room, until it is left.
  describe('the room set loads again for another room and after the room was left', () => {
    const waiting = { set: SECOND, phase: 'waiting', board: [] } as const;
    const joinCode = (code: string) => {
      click(button('Join private game'));
      wait(700);
      for (const d of code) fireEvent.keyDown(window, { key: d });
      expect(client().calls).toEqual([`join ${code}`]);
      send(snap({ ...waiting, code, you: 2 }), { k: 'joined' });
    };
    const loads = () => vi.mocked(art.preloadRoomArt).mock.calls.length;
    beforeEach(() => void vi.spyOn(art, 'preloadRoomArt'));

    test('a second room (another code) preloads, also on the same connection', () => {
      toHub();
      click(button('Private'));
      send(snap(waiting));
      expect(loads()).toBe(1);
      send(snap({ ...waiting, code: '4172' }));
      expect(loads()).toBe(2);
      expect(art.preloadRoomArt).toHaveBeenLastCalledWith(SECOND);
    });

    test('left with Back, then the same code again: preloads again', () => {
      toHub();
      joinCode('3061');
      expect(loads()).toBe(1);
      click(button('Back'));
      expect(client().calls).toContain('leave');
      wait(700);
      joinCode('3061');
      expect(loads()).toBe(2);
    });

    test('the room ended for this tab (a message), then the same code again: preloads again', () => {
      toHub();
      joinCode('3061');
      expect(loads()).toBe(1);
      act(() => client().emit({ type: 'ended', reason: 'expired' }));
      wait(700);
      click(button('Back'));
      wait(700);
      joinCode('3061');
      expect(loads()).toBe(2);
    });

    test('a lost connection that comes back is the same visit: nothing loads again', () => {
      toHub();
      joinCode('3061');
      act(() => client().emit({ type: 'status', status: 'reconnecting' }));
      act(() => client().emit({ type: 'status', status: 'open' }));
      send(snap({ ...waiting, you: 2 }));
      expect(loads()).toBe(1);
    });
  });

  test('Classic and the second set have different backs on the board', () => {
    const backOf = (set: (typeof PEXESO_SETS)[number]) => {
      toHub();
      click(button('Private'));
      send(snap({ set }), { k: 'joined' });
      const html = faces()[0].innerHTML;
      act(() => client().emit({ type: 'ended', reason: 'expired' }));
      cleanupApp();
      return html;
    };
    expect(backOf('classic')).not.toBe(backOf(SECOND));
  });

  test('a snapshot without a known set is dropped (the screen stays as it was)', () => {
    toHub();
    click(button('Private'));
    send({
      ...snap({ phase: 'waiting', board: [] }),
      settings: { size: 6, set: 'Classic' as never },
    });
    send({ ...snap({ phase: 'waiting', board: [] }), settings: { size: 6 } as never });
    expect(screen.queryByRole('list', { name: /^Game code/ })).toBeNull();
    send(snap({ phase: 'waiting', board: [] }));
    expect(screen.getByRole('list', { name: /^Game code/ })).toBeInTheDocument();
  });

  // SCRUM-386 review (server #2): a room keeps its card set. A snapshot of the open room (same
  // code) with another set can only be a server fault: it is dropped, so a Classic room never
  // draws the other set's faces; a new room (another code, or the same code after leaving) may
  // have any set.
  test('the open room keeps its set: a snapshot with another set for the same code is dropped', () => {
    const picture = SET_PICTURES[SECOND][0];
    const up = (p: string) => {
      const board = snap().board.slice();
      board[0] = { p, found: false };
      return board;
    };
    const flip = { k: 'flip', i: 0, seat: 1 } as const;
    toHub();
    click(button('Private'));
    send(snap({ set: SECOND }), { k: 'joined' });
    expect(new Set(faces().map((f) => f.dataset.set))).toEqual(new Set([SECOND]));
    // The same room with the other set (and a Classic face): dropped, the board stays as it was.
    send(snap({ set: 'classic', board: up('apple'), open: [0] }), flip);
    expect(new Set(faces().map((f) => f.dataset.set))).toEqual(new Set([SECOND]));
    expect(faces()[0].dataset.picture).toBeUndefined();
    // The room's own set still comes through.
    send(snap({ set: SECOND, board: up(picture), open: [0] }), flip);
    expect(faces()[0].dataset.picture).toBe(picture);
    expect(faces()[0].dataset.set).toBe(SECOND);
    // A snapshot of another room (another code) may have any set: shown.
    send(snap({ code: '4172', set: 'classic', board: up('apple'), open: [0] }), flip);
    expect(faces()[0].dataset.picture).toBe('apple');
    expect(new Set(faces().map((f) => f.dataset.set))).toEqual(new Set(['classic']));
  });
});

describe('SCRUM-456/457: room settings in the waiting room (protocol 7)', () => {
  const sizeRadio = (n: number) => screen.getByRole('radio', { name: `${n} pictures` });
  const setRadio = (name: string) => screen.getByRole('radio', { name });
  const waiting = (o: Legacy = {}) => snap({ phase: 'waiting', board: [], friend: 'none', ...o });

  test('the creator changes pictures and cards; the block shows only the server values; seat 1 remembers them', () => {
    toHub();
    click(button('Private'));
    send(waiting());
    expect(sizeRadio(6)).toBeChecked();
    expect(setRadio('Classic')).toBeChecked();
    expect(localStorage.getItem(PEXESO_SIZE_KEY)).toBeNull();
    // The tap that opened the room: nothing; a deliberate tap later sends the whole settings.
    click(sizeRadio(10));
    expect(client().calls).toEqual(['create 6 classic']);
    wait(700);
    click(sizeRadio(10));
    expect(client().calls.at(-1)).toBe('settings {"size":10,"set":"classic"}');
    // Not checked until the server says so.
    expect(sizeRadio(6)).toBeChecked();
    send(waiting({ size: 10 }), { k: 'settings', settings: { size: 10, set: 'classic' } });
    expect(sizeRadio(10)).toBeChecked();
    expect(localStorage.getItem(PEXESO_SIZE_KEY)).toBe('10');
    wait(600);
    click(setRadio('Pokémon'));
    expect(client().calls.at(-1)).toBe('settings {"size":10,"set":"pokemon"}');
    // The server ignored it (e.g. too soon): its next snapshot still says Classic: snaps back.
    send(waiting({ size: 10, seats: [...waiting().seats] }));
    expect(setRadio('Classic')).toBeChecked();
    expect(localStorage.getItem(CARD_SET_KEY)).not.toBe('"pokemon"');
    // The same value again is not sent.
    wait(600);
    const n = client().calls.length;
    click(sizeRadio(10));
    expect(client().calls).toHaveLength(n);
    // The server takes Pokémon: remembered (shared with one-player Pexeso).
    send(waiting({ size: 10, set: 'pokemon' }), {
      k: 'settings',
      settings: { size: 10, set: 'pokemon' },
    });
    expect(localStorage.getItem(CARD_SET_KEY)).toBe('"pokemon"');
    // The next new room starts with them.
    click(screen.getByRole('button', { name: 'Back' }));
    wait(700);
    click(button('Public'));
    expect(client().calls).toEqual(['create 10 pokemon public']);
  });

  test('Start deals the current settings; Play again keeps them, a change is used by the next Start', () => {
    toHub();
    click(button('Private'));
    send(waiting({ friend: 'here' }));
    wait(700);
    click(sizeRadio(15));
    send(waiting({ friend: 'here', size: 15 }), {
      k: 'settings',
      settings: { size: 15, set: 'classic' },
    });
    send(snap({ size: 15, board: Array.from({ length: 30 }, () => null) }), { k: 'start' });
    expect(cards()).toHaveLength(30);
    // The end, then Play again: the waiting room keeps 15 and the creator can change it.
    const found = SET_PICTURES.classic
      .slice(0, 15)
      .flatMap((p) => [p, p])
      .map((p) => ({ p, found: true, by: 1 }) as const);
    send(snap({ size: 15, phase: 'ended', board: found, scores: [15, 0], result: { winner: 1 } }), {
      k: 'end',
    });
    send(waiting({ friend: 'here', size: 15, again: [true, true] }), { k: 'again', seat: 1 });
    expect(heading()).toHaveTextContent('Your game code');
    expect(sizeRadio(15)).toBeChecked();
    wait(700);
    click(sizeRadio(10));
    expect(client().calls.at(-1)).toBe('settings {"size":10,"set":"classic"}');
    // SCRUM-457 rv-app #5: one-player Pexeso (another tab) chose Pokémon meanwhile: the room's
    // size change writes the size only, never the room's old set over it.
    localStorage.setItem(CARD_SET_KEY, JSON.stringify('pokemon'));
    send(waiting({ friend: 'here', size: 10 }), {
      k: 'settings',
      settings: { size: 10, set: 'classic' },
    });
    expect(localStorage.getItem(CARD_SET_KEY)).toBe('"pokemon"');
    send(snap({ size: 10, board: Array.from({ length: 20 }, () => null) }), { k: 'start' });
    expect(cards()).toHaveLength(20);
    expect(localStorage.getItem(PEXESO_SIZE_KEY)).toBe('10');
  });

  test('a joiner sees one read-only line with the card back, hears each change, and never saves', () => {
    localStorage.setItem(CARD_SET_KEY, JSON.stringify('classic'));
    toHub();
    click(button('Join private game'));
    wait(700);
    for (const d of '3061') fireEvent.keyDown(window, { key: d });
    send(waiting({ you: 2, friend: 'here', size: 6 }), { k: 'joined' });
    expect(screen.queryAllByRole('radio')).toEqual([]);
    expect(screen.getByText(readLine('6 pictures · Classic cards'))).toBeInTheDocument();
    const news = () => document.querySelector('.room-settings-news');
    expect(news()).toHaveTextContent('');
    expect(document.querySelector('.room-settings-back')).toHaveAttribute('data-set', 'classic');
    send(waiting({ you: 2, friend: 'here', size: 15, set: 'pokemon' }), {
      k: 'settings',
      settings: { size: 15, set: 'pokemon' },
    });
    expect(screen.getByText(readLine('15 pictures · Pokémon cards'))).toBeInTheDocument();
    expect(news()).toHaveTextContent('15 pictures, Pokémon cards chosen');
    expect(document.querySelector('.room-settings-back')).toHaveAttribute('data-set', 'pokemon');
    // The joiner's device keeps its own values.
    expect(localStorage.getItem(CARD_SET_KEY)).toBe('"classic"');
    expect(localStorage.getItem(PEXESO_SIZE_KEY)).toBeNull();
    expect(client().calls.filter((c) => c.startsWith('settings'))).toEqual([]);
  });

  // SCRUM-457 rv-app #1: a ready device (Play again on `ended`) that misses the waiting room (a
  // short blip) must follow the next game with the creator's new settings: only snapshots of one
  // running round (both `playing`) with other settings are a server fault.
  test('a ready joiner that missed the waiting room follows the next game with new settings', () => {
    toHub();
    click(button('Private'));
    send(snap({ you: 2 }), { k: 'joined' });
    wait(700);
    const found = Array.from({ length: 12 }, () => ({ p: 'ball', found: true, by: 1 }) as const);
    const end = {
      you: 2,
      phase: 'ended',
      board: found,
      scores: [4, 2],
      result: { winner: 1 },
    } as const;
    send(snap(end), { k: 'end' });
    wait(700);
    click(button('Play again'));
    // Ready while the room is still `ended`; the link drops; meanwhile the creator opened the
    // waiting room, chose 10 pictures and started.
    send(snap({ ...end, again: [false, true] }), { k: 'again', seat: 2 });
    act(() => client().emit({ type: 'status', status: 'reconnecting' }));
    send(snap({ you: 2, size: 10, board: Array.from({ length: 20 }, () => null) }));
    expect(cards()).toHaveLength(20);
  });

  test('StrictMode: one client, one settings message per change, nothing left after leaving', () => {
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    fireEvent.click(button('Games with friends'), { detail: 0 });
    fireEvent.click(button('Matching pairs'), { detail: 0 });
    fireEvent.click(button('Private'), { detail: 0 });
    expect(h.clients).toHaveLength(1);
    send(waiting());
    fireEvent.click(sizeRadio(10), { detail: 0 });
    expect(client().calls.filter((c) => c.startsWith('settings'))).toHaveLength(1);
    expect(client().listeners.size).toBe(1);
    click(screen.getByRole('button', { name: 'Back' }));
    expect(client().listeners.size).toBe(0);
  });

  test.each([
    ['remembered', '12', 'createTrail 12'],
    ['junk', '"x"', 'createTrail 9'],
    ['none', null, 'createTrail 9'],
  ] as const)('Trail race: a new room starts with the %s level', (_, stored, call) => {
    if (stored) localStorage.setItem(RACE_LEVEL_KEY, stored);
    openGamesForTwo();
    wait(700);
    click(button('Trail race'));
    wait(700);
    click(button('Private'));
    expect(client().calls).toEqual([call]);
  });
});

describe('SCRUM-490: a new board is drawn once', () => {
  /** Counts the board elements that came or went from now on (a board drawn twice = 2). */
  const countBoards = () => {
    const seen = new Set<Node>();
    const observer = new MutationObserver(() => {});
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      for (const r of observer.takeRecords())
        for (const node of [...r.addedNodes, ...r.removedNodes])
          if (node instanceof Element) {
            const board = node.matches('.duo-practice')
              ? node
              : node.querySelector('.duo-practice');
            if (board) seen.add(board);
          }
      observer.disconnect();
      return seen.size;
    };
  };
  const board = () => document.querySelector('.duo-practice');
  const found = Array.from({ length: 12 }, () => ({ p: 'ball', found: true, by: 1 }) as const);
  const end = { phase: 'ended', board: found, scores: [4, 2], result: { winner: 1 } } as const;

  test('the first game and the game after Play again; its heading has the focus', () => {
    toHub();
    click(button('Private'));
    send(snap({ phase: 'waiting', board: [] }), { k: 'joined' });
    let boards = countBoards();
    send(snap(), { k: 'start' });
    expect(boards()).toBe(1);
    expect(heading()).toHaveFocus();
    send(snap(end), { k: 'end' });
    wait(700);
    click(button('Play again'));
    send(snap({ phase: 'waiting', board: [] }), { k: 'again', seat: 1 });
    boards = countBoards();
    send(snap(), { k: 'start' });
    expect(boards()).toBe(1);
    expect(heading()).toHaveFocus();
  });
  test('a reload in the middle of a game', () => {
    sessionStorage.setItem(DUO_ROOM_KEY, '3061');
    render(<App />);
    const boards = countBoards();
    send(snap());
    expect(boards()).toBe(1);
    expect(heading()).toHaveFocus();
  });
  test('moves keep the board; the next game is a new one, also when the waiting room was missed', () => {
    toHub();
    click(button('Private'));
    send(snap({ you: 2 }), { k: 'joined' });
    const first = board();
    send(snap({ you: 2, turn: 2 }), { k: 'turn', seat: 2 });
    expect(board()).toBe(first);
    send(snap({ ...end, you: 2 }), { k: 'end' });
    send(snap({ you: 2 }));
    expect(board()).not.toBeNull();
    expect(board()).not.toBe(first);
  });
  test('the first tap counts 600 ms after the board appeared, not before', () => {
    toHub();
    click(button('Private'));
    send(snap(), { k: 'joined' });
    wait(599);
    click(cards()[0]);
    expect(client().calls).toEqual(['create 6 classic']);
    wait(1);
    click(cards()[0]);
    expect(client().calls).toEqual(['create 6 classic', 'flip 0']);
  });
});

describe('reload (AC 5)', () => {
  test('a stored room code joins again on load (same tab id = same seat)', () => {
    sessionStorage.setItem(DUO_ROOM_KEY, '0042');
    render(<App />);
    expect(client().calls).toEqual(['join 0042']);
    send(snap({ code: '0042', you: 2, turn: 2, scores: [1, 0] }));
    expect(cards()).toHaveLength(12);
    expect(screen.getByRole('img', { name: 'Red player, 1 pair' })).toBeInTheDocument();
    // The room is deleted meanwhile (both away 10 min): the game is over.
    act(() => client().emit({ type: 'ended', reason: 'expired' }));
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
    expect(heading()).toHaveTextContent('Everyone else left');
  });
  test('a reload after the room is gone: the game list, nothing stored; Back goes home', () => {
    sessionStorage.setItem(DUO_ROOM_KEY, '0042');
    render(<App />);
    act(() => client().emit({ type: 'ended', reason: 'no-game' }));
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
    expect(heading()).toHaveTextContent('Choose a game');
    click(screen.getByRole('button', { name: 'Back' }));
    expect(heading()).toHaveTextContent('What shall we learn today?');
  });
});

describe('points (AC 13)', () => {
  function signedIn(): Call[] {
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
  // A finished 10-picture board (the snapshot's board matches its size).
  const board = Array.from({ length: 20 }, () => ({ p: 'ball', found: true, by: 1 }) as const);
  async function game(you: 1 | 2, scores: [number, number], winner: 1 | 2 | null) {
    vi.useRealTimers();
    const calls = signedIn();
    render(<App />);
    await waitFor(() => expect(screen.getByRole('button', { name: /Leaderboard/ })).toBeVisible());
    // Keyboard activation (detail 0): the screens' settle guards do not apply.
    localStorage.setItem(PEXESO_SIZE_KEY, '10'); // SCRUM-457: the remembered size (no hub Pictures)
    fireEvent.click(button('Games with friends'), { detail: 0 });
    fireEvent.click(button('Matching pairs'), { detail: 0 });
    fireEvent.click(button('Private'), { detail: 0 });
    send(snap({ you, size: 10, board: Array.from({ length: 20 }, () => null) }), { k: 'joined' });
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/api/progress/lessons')).toHaveLength(1),
    );
    send(snap({ you, size: 10, phase: 'ended', scores, result: { winner }, board }), {
      k: 'end',
    });
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/api/progress/lessons/finish')).toHaveLength(1),
    );
    return calls;
  }
  test.each([
    [
      'top of 3 alone',
      2,
      [
        { seat: 1, pairs: 2 },
        { seat: 2, pairs: 5 },
        { seat: 3, pairs: 3 },
      ],
      2,
    ],
    [
      'shared top of 3',
      3,
      [
        { seat: 1, pairs: 4 },
        { seat: 2, pairs: 2 },
        { seat: 3, pairs: 4 },
      ],
      2,
    ],
    [
      'not top of 4',
      4,
      [
        { seat: 1, pairs: 3 },
        { seat: 2, pairs: 3 },
        { seat: 3, pairs: 3 },
        { seat: 4, pairs: 1 },
      ],
      1,
    ],
  ] as const)(
    'SCRUM-434: %s → %s points (most pairs incl. ties 2, others 1)',
    async (_, you, pairs, points) => {
      vi.useRealTimers();
      const calls = signedIn();
      render(<App />);
      await waitFor(() =>
        expect(screen.getByRole('button', { name: /Leaderboard/ })).toBeVisible(),
      );
      localStorage.setItem(PEXESO_SIZE_KEY, '10'); // SCRUM-457: the remembered size (no hub Pictures)
      fireEvent.click(button('Games with friends'), { detail: 0 });
      fireEvent.click(button('Matching pairs'), { detail: 0 });
      fireEvent.click(button('Private'), { detail: 0 });
      const seats = pairs.map(
        (p) =>
          ({
            seat: p.seat,
            look: null,
            presence: 'here',
            pairs: 0,
            ready: true,
            race: null,
          }) as const,
      );
      send(snap({ you, size: 10, seats, board: Array.from({ length: 20 }, () => null) }), {
        k: 'start',
      });
      await waitFor(() =>
        expect(calls.filter((c) => c.path === '/api/progress/lessons')).toHaveLength(1),
      );
      send(
        snap({
          you,
          size: 10,
          phase: 'ended',
          seats: seats.map((v) => ({ ...v, ready: false })),
          result: { pairs },
          board,
        }),
        { k: 'end' },
      );
      await waitFor(() =>
        expect(calls.filter((c) => c.path === '/api/progress/lessons/finish')).toHaveLength(1),
      );
      expect(calls.find((c) => c.path === '/api/progress/lessons/finish')!.body).toMatchObject({
        kind: 'duo',
        points,
      });
    },
  );
  test.each([
    ['win', 1, [6, 4], 1, 2],
    ['draw', 2, [5, 5], null, 2],
    ['loss', 2, [7, 3], 1, 1],
  ] as const)(
    '%s: saved once as a 2-player game, %s → points',
    async (_, you, scores, winner, points) => {
      const calls = await game(you, [...scores] as [number, number], winner);
      expect(calls.find((c) => c.path === '/api/progress/lessons')!.body).toEqual({
        size: 10,
        kind: 'duo',
      });
      expect(calls.find((c) => c.path === '/api/progress/lessons/finish')!.body).toEqual({
        lessonId: 'e'.repeat(32),
        size: 10,
        kind: 'duo',
        points,
      });
      // Not a play of Logic 7 (its repeat penalty counts single-player games only).
      expect(localStorage.getItem(PLAYS_KEY)).toBeNull();
      await waitFor(() =>
        expect(document.querySelector('.summary')).toHaveTextContent(
          points === 2 ? /\+2 points/ : /\+1 point/,
        ),
      );
      // Code review: the same ended room again (a reconnect), the friend's Play again and the
      // friend leaving the end screen save nothing more; the points stay on the summary.
      const end = { you, size: 10, phase: 'ended', scores, result: { winner }, board } as const;
      send(snap(end));
      send(snap({ ...end, again: you === 1 ? [false, true] : [true, false] }), {
        k: 'again',
        seat: you === 1 ? 2 : 1,
      });
      othersLeft();
      await act(() => new Promise((r) => setTimeout(r, 50)));
      expect(calls.filter((c) => c.path === '/api/progress/lessons')).toHaveLength(1);
      expect(calls.filter((c) => c.path === '/api/progress/lessons/finish')).toHaveLength(1);
      expect(document.querySelector('.summary')).toHaveTextContent(
        points === 2 ? /\+2 points/ : /\+1 point/,
      );
    },
  );
  test('SCRUM-439: saved once per game: a second game after Play again saves again; a reload of the end screen saves nothing', async () => {
    vi.useRealTimers();
    const calls = signedIn();
    const lessons = () => calls.filter((c) => c.path === '/api/progress/lessons').length;
    const finishes = () => calls.filter((c) => c.path === '/api/progress/lessons/finish');
    render(<App />);
    await waitFor(() => expect(screen.getByRole('button', { name: /Leaderboard/ })).toBeVisible());
    localStorage.setItem(PEXESO_SIZE_KEY, '10'); // SCRUM-457: the remembered size (no hub Pictures)
    fireEvent.click(button('Games with friends'), { detail: 0 });
    fireEvent.click(button('Matching pairs'), { detail: 0 });
    fireEvent.click(button('Private'), { detail: 0 });
    const three = [1, 2, 3].map(
      (seat) =>
        ({ seat, look: null, presence: 'here', pairs: 0, ready: true, race: null }) as SeatView,
    );
    const empty = Array.from({ length: 20 }, () => null);
    const ended = (pairs: number[]) =>
      snap({
        size: 10,
        phase: 'ended',
        seats: three.map((v, i) => ({ ...v, pairs: pairs[i], ready: false })),
        result: { pairs: pairs.map((p, i) => ({ seat: (i + 1) as Seat, pairs: p })) },
        board,
      });
    // Game 1: I am on top alone (2 points).
    send(snap({ size: 10, seats: three, board: empty }), { k: 'start' });
    await waitFor(() => expect(lessons()).toBe(1));
    send(ended([5, 3, 2]), { k: 'end' });
    await waitFor(() => expect(finishes()).toHaveLength(1));
    expect(finishes()[0].body).toMatchObject({ points: 2 });
    // Play again → the waiting room → Start → game 2: not on top (1 point), saved again.
    fireEvent.click(button('Play again'), { detail: 0 });
    expect(client().calls.at(-1)).toBe('again');
    send(
      snap({
        size: 10,
        phase: 'waiting',
        board: [],
        seats: three.map((v) => ({ ...v, ready: true })),
        result: ended([5, 3, 2]).result,
      }),
      { k: 'again', seat: 1 },
    );
    expect(heading()).toHaveTextContent('Your game code');
    send(snap({ size: 10, seats: three, board: empty }), { k: 'start' });
    await waitFor(() => expect(lessons()).toBe(2));
    send(ended([2, 6, 2]), { k: 'end' });
    await waitFor(() => expect(finishes()).toHaveLength(2));
    expect(finishes()[1].body).toMatchObject({ points: 1 });
    // A reload of the end screen (same tab, the room answers with the ended game): no new save.
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBe('3061');
    cleanup();
    render(<App />);
    await waitFor(() => expect(client().calls).toEqual(['join 3061']));
    send(ended([2, 6, 2]));
    await waitFor(() => expect(document.querySelector('.summary')).not.toBeNull());
    expect(document.querySelector('.summary')).toHaveTextContent('1st place: blue player, 6 pairs');
    await act(() => new Promise((r) => setTimeout(r, 80)));
    expect(lessons()).toBe(2);
    expect(finishes()).toHaveLength(2);
  });
  async function started() {
    vi.useRealTimers();
    const calls = signedIn();
    render(<App />);
    await waitFor(() => expect(screen.getByRole('button', { name: /Leaderboard/ })).toBeVisible());
    fireEvent.click(button('Games with friends'), { detail: 0 });
    fireEvent.click(button('Matching pairs'), { detail: 0 });
    fireEvent.click(button('Private'), { detail: 0 });
    send(snap(), { k: 'joined' });
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/api/progress/lessons')).toHaveLength(1),
    );
    return calls;
  }
  test('a game left mid-way saves no points: the friend leaves', async () => {
    const calls = await started();
    othersLeft();
    expect(heading()).toHaveTextContent('Everyone else left');
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(calls.filter((c) => c.path === '/api/progress/lessons/finish')).toHaveLength(0);
  });
  test('a game left mid-way saves no points: Back and Leave', async () => {
    const calls = await started();
    fireEvent.click(
      within(screen.getByRole('navigation')).getByRole('button', { name: 'Choose a game' }),
      { detail: 0 },
    );
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Choose a new trail' }),
      { detail: 0 },
    );
    expect(heading()).toHaveTextContent('Choose a game');
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(calls.filter((c) => c.path === '/api/progress/lessons/finish')).toHaveLength(0);
  });
  test('signed out: a whole game sends no points requests', async () => {
    vi.useRealTimers();
    const calls = fakeServer(() => reply({ error: 'not_signed_in' }, 401));
    render(<App />);
    fireEvent.click(button('Games with friends'), { detail: 0 });
    fireEvent.click(button('Matching pairs'), { detail: 0 });
    fireEvent.click(button('Private'), { detail: 0 });
    send(snap(), { k: 'joined' });
    const found = Array.from({ length: 12 }, () => ({ p: 'ball', found: true, by: 1 }) as const);
    send(snap({ phase: 'ended', board: found, scores: [4, 2], result: { winner: 1 } }), {
      k: 'end',
    });
    expect(document.querySelector('.summary')).not.toBeNull();
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(calls.filter((c) => c.path.startsWith('/api/progress/lessons'))).toHaveLength(0);
  });
});

// SCRUM-368 code review (app findings A1-A5 and the Lows): each test failed before its fix.
describe('code review fixes (SCRUM-373)', () => {
  const play = (o: Legacy = {}) => {
    toHub();
    click(button('Private'));
    send(snap(o), { k: 'joined' });
    wait(700);
  };
  const ended = (o: Legacy = {}) => {
    const found = Array.from({ length: 12 }, () => ({ p: 'ball', found: true, by: 1 }) as const);
    send(snap({ phase: 'ended', board: found, scores: [4, 2], result: { winner: 1 }, ...o }), {
      k: 'end',
    });
  };
  const askLeave = () => {
    click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Choose a game' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  };

  test('A1: the friend leaves while the leave question is open: it closes, the message stays', () => {
    play();
    askLeave();
    othersLeft();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(heading()).toHaveTextContent('Everyone else left');
    expect(heading()).toHaveFocus();
    wait(700);
    click(button('Back to menu'));
    expect(heading()).toHaveTextContent('Choose a game');
  });
  test('A1: the game ends while the leave question is open: it closes, the end screen stays', () => {
    play({ turn: 2 });
    askLeave();
    ended({ turn: 2, scores: [2, 4], result: { winner: 2 } });
    expect(screen.queryByRole('dialog')).toBeNull();
    const summary = document.querySelector<HTMLElement>('.summary')!;
    expect(summary).toHaveTextContent('1st place: blue player, 4 pairs');
    expect(summary).toHaveTextContent('2nd place: you, red player, 2 pairs');
    expect(heading()).toHaveTextContent('Look how far you’ve come!');
    expect(heading()).toHaveFocus();
    // A later Back is a plain Back again (no follow-up left over from the closed question).
    wait(700);
    click(within(summary).getByRole('button', { name: 'Choose a game' }));
    expect(heading()).toHaveTextContent('Choose a game');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test.each(['friend-left', 'closed snapshot'] as const)(
    'A2: the friend leaves the end screen (%s): this summary stays, Play again unavailable',
    (how) => {
      play();
      ended();
      const summary = document.querySelector<HTMLElement>('.summary')!;
      if (how === 'friend-left') othersLeft();
      else send(snap({ phase: 'closed', scores: [4, 2], result: { winner: 1 } }));
      expect(document.querySelector('.summary')).toBe(summary);
      expect(summary).toHaveTextContent('1st place: you, red player, 4 pairs');
      expect(summary).toHaveTextContent('You found the most pairs!');
      const note = summary.querySelector('.duo-again-wait')!;
      expect(note).toHaveTextContent('Everyone else left');
      const again = button('Play again');
      expect(again).toHaveAttribute('aria-disabled', 'true');
      expect(again).toHaveAccessibleDescription('Everyone else left');
      expect(client().calls).toContain('close');
      expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
      wait(700);
      click(again);
      expect(client().calls).not.toContain('again');
      expect(document.querySelector('.summary')).toBe(summary);
      click(within(summary).getByRole('button', { name: 'Choose a game' }));
      expect(heading()).toHaveTextContent('Choose a game');
      expect(heading()).toHaveFocus();
    },
  );
  test('A2: Slovak: the end screen says "Kamarát odišiel"', () => {
    toHub(6, 'sk');
    click(button('Súkromná'));
    send(snap(), { k: 'joined' });
    ended();
    othersLeft();
    expect(document.querySelector('.duo-again-wait')).toHaveTextContent('Ostatní odišli');
  });

  test('A3: no level pill and no Logic/level words in the 2-player game or its end screen', () => {
    play({ size: 10, board: Array.from({ length: 20 }, () => null) });
    expect(document.querySelector('.duo-practice')).not.toBeNull();
    expect(document.querySelector('.level-pill')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Level|Logic/);
    ended({
      size: 10,
      board: Array.from({ length: 20 }, () => ({ p: 'ball', found: true, by: 1 }) as const),
    });
    expect(document.querySelector('.summary')).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/Level|Logic/);
  });

  test('A4: StrictMode (dev double mount): a stored code still comes back; no socket left open', () => {
    sessionStorage.setItem(DUO_ROOM_KEY, '0042');
    const { unmount } = render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    // Every client but the live one was closed; the live one has exactly one listener.
    expect(h.clients.slice(0, -1).every((c) => c.calls.includes('close'))).toBe(true);
    expect(client().calls).toEqual(['join 0042']);
    expect(client().listeners.size).toBe(1);
    send(snap({ code: '0042', you: 2 }));
    expect(cards()).toHaveLength(12);
    unmount();
    expect(client().calls).toContain('close');
    expect(client().listeners.size).toBe(0);
  });
  test('A4: StrictMode with no answer: the 8 s fallback still says "doesn’t work right now"', () => {
    sessionStorage.setItem(DUO_ROOM_KEY, '0042');
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    expect(heading()).toHaveTextContent('Connecting again…');
    wait(DUO_GIVE_UP_MS);
    expect(heading()).toHaveTextContent('Playing with friends doesn’t work right now');
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
  });

  const typed = () => document.querySelector('.duo-tiles')!.getAttribute('aria-label');
  test('A5: the rest of the Join tap (double tap, quick second tap) types nothing', () => {
    toHub();
    click(button('Join private game'));
    fireEvent.click(screen.getByRole('button', { name: '7, owl' }), { detail: 2 });
    click(screen.getByRole('button', { name: '4, duck' }));
    expect(typed()).toBe('No number typed yet');
    // Keyboard activation (detail 0) is never held back.
    fireEvent.click(screen.getByRole('button', { name: '4, duck' }), { detail: 0 });
    expect(typed()).toBe('Code typed so far: 4, duck');
    fireEvent.click(screen.getByRole('button', { name: 'Erase' }), { detail: 0 });
    expect(typed()).toBe('No number typed yet');
  });
  test('A5: after "Type the code again" too; then fast repeated taps type 1111', () => {
    toHub();
    click(button('Join private game'));
    for (const k of '1234') fireEvent.keyDown(window, { key: k });
    act(() => client().emit({ type: 'ended', reason: 'no-game' }));
    wait(700);
    click(button('Type the code again'));
    fireEvent.click(screen.getByRole('button', { name: '7, owl' }), { detail: 2 });
    click(screen.getByRole('button', { name: '4, duck' }));
    click(screen.getByRole('button', { name: 'Erase' }));
    expect(typed()).toBe('No number typed yet');
    wait(700);
    // A fast child: four taps on the same key count as a quadruple click (detail 1..4).
    const one = screen.getByRole('button', { name: '1, dog' });
    for (const detail of [1, 2, 3, 4]) fireEvent.click(one, { detail });
    expect(client().calls).toEqual(['join 1111']);
  });

  test('keys: a held-down key (auto-repeat) types once; nothing is typed behind Settings', () => {
    toHub();
    click(button('Join private game'));
    fireEvent.keyDown(window, { key: '1' });
    for (let i = 0; i < 3; i++) fireEvent.keyDown(window, { key: '1', repeat: true });
    expect(typed()).toBe('Code typed so far: 1, dog');
    fireEvent.click(button('Settings'));
    fireEvent.keyDown(window, { key: '5' });
    fireEvent.keyDown(window, { key: 'Backspace' });
    fireEvent.click(button('Close settings'));
    expect(typed()).toBe('Code typed so far: 1, dog');
    fireEvent.keyDown(window, { key: '2' });
    expect(typed()).toBe('Code typed so far: 1, dog; 2, mouse');
  });

  test('leaving while connecting again: the leave goes out once the room answers', () => {
    play();
    const old = client();
    old.status = 'reconnecting';
    askLeave();
    click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Choose a new trail' }));
    expect(heading()).toHaveTextContent('Choose a game');
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
    expect(old.calls).not.toContain('leave');
    // The connection comes back (the server sends the snapshot): now the friend is told.
    old.status = 'open';
    act(() => old.emit({ type: 'state', state: snap() }));
    expect(old.calls.filter((c) => c === 'leave')).toHaveLength(1);
    // The app stays on the game list (the late snapshot is not shown).
    expect(heading()).toHaveTextContent('Choose a game');
    expect(document.querySelector('.duo-practice')).toBeNull();
  });
  test('leaving while connecting again: no answer in 3 s, the connection just closes', () => {
    play();
    const old = client();
    old.status = 'reconnecting';
    askLeave();
    click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Choose a new trail' }));
    wait(2900);
    expect(old.calls).not.toContain('close');
    wait(200);
    expect(old.calls).toContain('close');
    expect(old.calls).not.toContain('leave');
    expect(old.listeners.size).toBe(0);
  });

  test('the starter’s waiting room runs out: a gentle line and Start a game (not "No game")', () => {
    toHub(10);
    click(button('Private'));
    send(snap({ phase: 'waiting', size: 10, board: [] }));
    act(() => client().emit({ type: 'ended', reason: 'expired' }));
    expect(heading()).toHaveTextContent('That took too long');
    expect(document.querySelector('.duo-screen')).toHaveTextContent(
      'The game did not start in time. Start a new game.',
    );
    expect(heading()).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Type the code again' })).toBeNull();
    wait(700);
    click(button('Start a game'));
    expect(client().calls).toEqual(['create 10 classic']);
    expect(heading()).toHaveTextContent('Your game code');
    // Back from the message: the hub.
    act(() => client().emit({ type: 'ended', reason: 'no-game' }));
    expect(heading()).toHaveTextContent('That took too long');
    click(screen.getByRole('button', { name: 'Back' }));
    expect(heading()).toHaveTextContent('Play with friends');
  });
  test('a refused Start (many games starting on this connection): its own gentle line and Start a game', () => {
    toHub(10);
    click(button('Private'));
    act(() => client().emit({ type: 'ended', reason: 'slow-down' }));
    expect(heading()).toHaveTextContent('Let’s wait a moment');
    const text = document.querySelector('.duo-screen')!.textContent;
    expect(text).toContain('Lots of games are starting right now. Wait a minute, then try again.');
    expect(text).not.toContain('codes');
    expect(heading()).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Type the code again' })).toBeNull();
    wait(700);
    click(button('Start a game'));
    expect(client().calls).toEqual(['create 10 classic']);
    expect(heading()).toHaveTextContent('Your game code');
  });
  test('Slovak: a refused Start', () => {
    toHub(6, 'sk');
    click(button('Súkromná'));
    act(() => client().emit({ type: 'ended', reason: 'slow-down' }));
    expect(heading()).toHaveTextContent('Chvíľku počkajme');
    expect(document.querySelector('.duo-screen')).toHaveTextContent(
      'Práve sa začína veľa hier. Počkaj minútku a skús to znova.',
    );
  });
  test('Slovak: the starter’s waiting room runs out', () => {
    toHub(6, 'sk');
    click(button('Súkromná'));
    send(snap({ phase: 'waiting', board: [] }));
    act(() => client().emit({ type: 'ended', reason: 'expired' }));
    expect(heading()).toHaveTextContent('Trvalo to pridlho');
    expect(document.querySelector('.duo-screen')).toHaveTextContent(
      'Hra sa nezačala včas. Začni novú hru.',
    );
  });

  test.each([
    ['no board', { board: undefined }],
    ['short board', { board: [null] }],
    ['bad phase', { phase: 'dancing' }],
    ['bad seat', { you: 3 }],
    ['bad scores', { scores: [1] }],
    ['bad card', { board: Array.from({ length: 12 }, () => ({ p: 7 })) }],
  ])('a malformed snapshot (%s) is dropped', (_, bad) => {
    play();
    const before = document.querySelector('.duo-practice')!.innerHTML;
    send({ ...snap(), ...bad } as unknown as RoomSnapshot);
    expect(document.querySelector('.duo-practice')!.innerHTML).toBe(before);
    expect(cards()).toHaveLength(12);
  });
});

describe('SCRUM-430: public games on the hub (lobby, Private/Public, listed join)', () => {
  const live = () => h.lobbies.filter((l) => !l.closed);
  const lobby = () => h.lobbies[h.lobbies.length - 1];
  const G = (code: string, size: 6 | 10 | 15 = 10) => ({
    code,
    game: 'pexeso' as const,
    settings: { size, set: 'classic' as const },
    players: 1 as const,
  });
  const row = (code: string) =>
    document.querySelector<HTMLButtonElement>(`.duo-public-row[data-code="${code}"]`)!;

  test('one lobby connection while the hub is shown (the rooms address), none on any other screen', () => {
    openGamesForTwo();
    expect(h.lobbies).toHaveLength(0); // home and the game list: no lobby
    wait(700);
    click(button('Matching pairs'));
    expect(live()).toHaveLength(1);
    expect(lobby().baseUrl).toMatch(/^wss?:\/\//);
    // Start → the code screen: the lobby closes.
    wait(700);
    click(button('Private'));
    expect(live()).toHaveLength(0);
    click(screen.getByRole('button', { name: 'Back' }));
    expect(heading()).toHaveTextContent('Play with friends');
    expect(live()).toHaveLength(1);
    // The keypad: closed again; Back to the game list: none.
    wait(700);
    click(button('Join private game'));
    expect(live()).toHaveLength(0);
    click(screen.getByRole('button', { name: 'Back' }));
    expect(live()).toHaveLength(1);
    click(screen.getByRole('button', { name: 'Back' }));
    expect(heading()).toHaveTextContent('Choose a game');
    expect(live()).toHaveLength(0);
    expect(h.lobbies.every((l) => l.listeners.size === 0)).toBe(true);
  });
  test('StrictMode (dev double mount): one lobby connection left on the hub, none after leaving it', () => {
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    click(button('Games with friends'));
    wait(700);
    click(button('Matching pairs'));
    expect(live()).toHaveLength(1);
    expect(lobby().listeners.size).toBe(1);
    wait(700);
    click(button('Public'));
    expect(live()).toHaveLength(0);
  });
  test('the list follows the lobby: rows come and go, the count line updates', () => {
    toHub();
    expect(document.querySelector('.duo-public-status')).toHaveTextContent('Loading public games…');
    act(() => lobby().set({ status: 'open', games: [G('3701'), G('1234', 6)] }));
    expect(screen.getAllByRole('button', { name: /^Join game / })).toHaveLength(2);
    expect(document.querySelector('.duo-public-status')).toHaveTextContent('2 games waiting');
    act(() => lobby().set({ status: 'open', games: [G('1234', 6)] }));
    expect(screen.getAllByRole('button', { name: /^Join game / })).toHaveLength(1);
    act(() => lobby().set({ status: 'unavailable', games: [] }));
    expect(document.querySelector('.duo-public-status')).toHaveTextContent(
      'Public games can’t be shown right now.',
    );
    // AC9: Start and Join private still work.
    click(button('Public'));
    expect(client().calls).toEqual(['create 6 classic public']);
  });
  test('Private starts a private game, Public a public one (its code screen says it is listed); Back cancels both', () => {
    toHub(10);
    click(button('Private'));
    expect(client().calls).toEqual(['create 10 classic']);
    send(snap({ phase: 'waiting', size: 10, board: [], friend: 'none' }));
    expect(document.querySelector('.duo-code')).not.toHaveTextContent('list of public games');
    click(screen.getByRole('button', { name: 'Back' }));
    expect(client().calls).toContain('leave');
    wait(700);
    click(button('Public'));
    expect(client().calls).toEqual(['create 6 classic public'.replace('6', '10')]);
    send(snap({ phase: 'waiting', size: 10, board: [], friend: 'none' }));
    expect(document.querySelector('.duo-code')).toHaveTextContent(
      'Your game is in the list of public games.',
    );
    click(screen.getByRole('button', { name: 'Back' }));
    expect(client().calls).toContain('leave');
    expect(heading()).toHaveTextContent('Play with friends');
  });
  test('a double tap on Private or Public starts one game', () => {
    toHub();
    const pub = button('Public');
    fireEvent.click(pub, { detail: 1 });
    fireEvent.click(pub, { detail: 2 });
    expect(h.clients).toHaveLength(1);
    expect(client().calls).toEqual(['create 6 classic public']);
    expect(heading()).toHaveTextContent('Your game code');
  });
  test('a tapped row joins as a listed join and plays; nothing is typed', () => {
    toHub();
    act(() => lobby().set({ status: 'open', games: [G('3701')] }));
    wait(700);
    click(row('3701'));
    expect(client().calls).toEqual(['join 3701 listed']);
    expect(live()).toHaveLength(0);
    send(snap({ code: '3701', you: 2, size: 10, board: Array.from({ length: 20 }, () => null) }), {
      k: 'joined',
    });
    expect(cards()).toHaveLength(20);
  });
  test.each([
    ['full', 'This game is already full'],
    ['no-game', 'No game with this code'],
  ] as const)(
    'listed join → %s: "Choose another game" returns to the hub; the keypad join keeps "Type the code again"',
    (reason, title) => {
      toHub();
      act(() => lobby().set({ status: 'open', games: [G('3701')] }));
      wait(700);
      click(row('3701'));
      act(() => client().emit({ type: 'ended', reason }));
      expect(heading()).toHaveTextContent(title);
      expect(screen.queryByRole('button', { name: 'Type the code again' })).toBeNull();
      wait(700);
      click(button('Choose another game'));
      expect(heading()).toHaveTextContent('Play with friends');
      expect(live()).toHaveLength(1);
      // A keypad join that ends the same way: Type the code again → keypad.
      wait(700);
      click(button('Join private game'));
      wait(700);
      for (const n of [3, 7, 0, 1])
        click(screen.getByRole('button', { name: digitName(copy.en.duo.names, n) }));
      expect(client().calls).toEqual(['join 3701']);
      act(() => client().emit({ type: 'ended', reason }));
      expect(screen.queryByRole('button', { name: 'Choose another game' })).toBeNull();
      wait(700);
      click(button('Type the code again'));
      expect(heading()).toHaveTextContent('Type the game code');
    },
  );
  test('Slovak: Súkromná / Verejná, Pripojiť sa k súkromnej hre, Vyber si inú hru', () => {
    toHub(6, 'sk');
    act(() => lobby().set({ status: 'open', games: [G('3701', 15)] }));
    expect(
      screen.getByRole('button', {
        name: 'Pripojiť sa k hre 3 žaba, 7 sova, 0 mačka, 1 pes. 15 obrázkov, klasické karty, 1 zo 4 hráčov',
      }),
    ).toBeInTheDocument();
    expect(document.querySelector('.duo-public-status')).toHaveTextContent('Čaká 1 hra');
    wait(700);
    click(row('3701'));
    act(() => client().emit({ type: 'ended', reason: 'full' }));
    expect(heading()).toHaveTextContent('Táto hra je už plná');
    wait(700);
    click(button('Vyber si inú hru'));
    expect(heading()).toHaveTextContent('Hraj s kamarátmi');
  });
  test.each([
    ['Public', '1', 'create 6 classic public', true],
    ['Private', null, 'create 6 classic', false],
  ] as const)(
    'rv-app #7: %s is kept with the stored room: after a reload the code screen line and Start again keep the kind',
    (start, stored, again, line) => {
      toHub();
      click(button(start));
      send(snap({ phase: 'waiting', board: [] }));
      expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBe('3061');
      expect(sessionStorage.getItem(DUO_ROOM_PUBLIC_KEY)).toBe(stored);
      // Reload: the tab comes back to its room and still knows the kind.
      cleanup();
      render(<App />);
      expect(client().calls).toEqual(['join 3061']);
      send(snap({ phase: 'waiting', board: [] }));
      expect(heading()).toHaveTextContent('Your game code');
      const listed = 'Your game is in the list of public games.';
      if (line) expect(document.querySelector('.duo-code')).toHaveTextContent(listed);
      else expect(document.querySelector('.duo-code')).not.toHaveTextContent(listed);
      // Nobody came: Start a game starts the same kind again; the stored room is forgotten.
      act(() => client().emit({ type: 'ended', reason: 'expired' }));
      expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
      expect(sessionStorage.getItem(DUO_ROOM_PUBLIC_KEY)).toBeNull();
      wait(700);
      click(button('Start a game'));
      expect(client().calls).toEqual([again]);
    },
  );
  test('rv-app #7: Back forgets the kind; a join (keypad or list) is never stored as Public', () => {
    toHub();
    click(button('Public'));
    expect(sessionStorage.getItem(DUO_ROOM_PUBLIC_KEY)).toBe('1');
    click(screen.getByRole('button', { name: 'Back' }));
    expect(sessionStorage.getItem(DUO_ROOM_PUBLIC_KEY)).toBeNull();
    // A left-over mark (no room) never survives a join: the keypad...
    sessionStorage.setItem(DUO_ROOM_PUBLIC_KEY, '1');
    wait(700);
    click(button('Join private game'));
    wait(700);
    for (const n of [3, 7, 0, 1])
      click(screen.getByRole('button', { name: digitName(copy.en.duo.names, n) }));
    expect(client().calls).toEqual(['join 3701']);
    expect(sessionStorage.getItem(DUO_ROOM_PUBLIC_KEY)).toBeNull();
    // ...and a row of the list.
    click(screen.getByRole('button', { name: 'Back' }));
    act(() => lobby().set({ status: 'open', games: [G('3701')] }));
    wait(700);
    sessionStorage.setItem(DUO_ROOM_PUBLIC_KEY, '1');
    click(row('3701'));
    expect(client().calls).toEqual(['join 3701 listed']);
    expect(sessionStorage.getItem(DUO_ROOM_PUBLIC_KEY)).toBeNull();
  });
});

describe('SCRUM-434: 2-4 players on protocol v5', () => {
  const seats = (n: number, o: Partial<SeatView> = {}): SeatView[] =>
    ([1, 2, 3, 4] as const).slice(0, n).map((seat) => ({
      seat,
      look: null,
      presence: 'here',
      pairs: 0,
      ready: true,
      race: null,
      ...o,
    }));
  const waiting = (n: number, o: Legacy = {}) =>
    snap({ phase: 'waiting', board: [], seats: seats(n), ...o });
  const places = () =>
    within(screen.getByRole('list', { name: /^(Players|Hráči)$/ }))
      .getAllByRole('img')
      .map((p) => p.getAttribute('aria-label'));

  test('the creator: my bear in seat 1, joins appear in seat order and are announced; Start with 2-4', () => {
    toHub();
    click(button('Private'));
    send(waiting(1));
    expect(places()).toEqual(['You, red player', 'Free place', 'Free place', 'Free place']);
    expect(button('Start')).toHaveAttribute('aria-disabled', 'true');
    send(waiting(2), { k: 'joined', seat: 2 });
    expect(places()).toEqual(['You, red player', 'Blue player', 'Free place', 'Free place']);
    expect(document.querySelector('.duo-seat-news')).toHaveTextContent('Blue player joined');
    send(waiting(4), { k: 'joined', seat: 4 });
    expect(places()).toEqual(['You, red player', 'Blue player', 'Yellow player', 'Green player']);
    wait(700);
    click(button('Start'));
    expect(client().calls).toEqual(['create 6 classic', 'start']);
    send(snap({ seats: seats(4) }), { k: 'start' });
    expect(cards()).toHaveLength(12);
    // SCRUM-439: the bear row: all 4 seats in seat order, each with its shape.
    expect(
      [...document.querySelectorAll('.duo-bears .seat-place')].map((m) =>
        m.getAttribute('data-shape'),
      ),
    ).toEqual(['circle', 'triangle', 'square', 'star']);
  });
  test('a joiner (keypad) lands in the waiting room, not the game; waits for the creator', () => {
    toHub();
    click(button('Join private game'));
    wait(700);
    for (const d of ['3', '0', '6', '1']) fireEvent.keyDown(window, { key: d });
    expect(client().calls).toEqual(['join 3061']);
    send(waiting(3, { you: 3 }), { k: 'joined', seat: 3 });
    expect(heading()).toHaveTextContent('Your game code');
    expect(places()).toEqual(['Red player', 'Blue player', 'You, yellow player', 'Free place']);
    expect(screen.getByText('Waiting for the creator to start…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
    // My own join is not announced.
    expect(document.querySelector('.duo-seat-news')).toHaveTextContent('');
    send(snap({ you: 3, seats: seats(3) }), { k: 'start' });
    expect(cards()).toHaveLength(12);
  });
  test('signed in: create and join send the account’s bear look; a guest sends none', async () => {
    vi.useRealTimers();
    const look = { fur: 2, background: 3, head: 1, neck: 2, eyes: 1 };
    fakeServer(({ path }) =>
      path === '/api/me'
        ? reply({
            account: {
              kind: 'password',
              username: 'kid',
              nickname: 'Kid',
              look,
              email: null,
              leaderboard: true,
            },
          })
        : path === '/api/progress'
          ? reply({ points: 0 })
          : reply({ error: 'not_found' }, 404),
    );
    render(<App />);
    await waitFor(() => expect(screen.getByRole('button', { name: /Leaderboard/ })).toBeVisible());
    fireEvent.click(button('Games with friends'), { detail: 0 });
    fireEvent.click(button('Matching pairs'), { detail: 0 });
    fireEvent.click(button('Private'), { detail: 0 });
    expect(client().calls).toEqual([`create 6 classic look ${JSON.stringify(look)}`]);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }), { detail: 0 });
    fireEvent.click(button('Join private game'), { detail: 0 });
    for (const d of ['1', '2', '3', '4']) fireEvent.keyDown(window, { key: d });
    expect(client().calls).toEqual([`join 1234 look ${JSON.stringify(look)}`]);
  });
  test('a guest: no look; the plain bear', () => {
    toHub();
    click(button('Private'));
    expect(client().calls).toEqual(['create 6 classic']);
    send(waiting(1));
    expect(document.querySelector('.seat-place .bear-icon')?.getAttribute('data-look')).toBe(
      '0.0.0.0.0',
    );
  });
  test('a seat’s look is drawn (the same picture on every device)', () => {
    toHub();
    click(button('Private'));
    const look = { fur: 5, background: 1, head: 3, neck: 0, eyes: 2 };
    send(waiting(2, { seats: [seats(1)[0], { ...seats(2)[1], look }] }));
    expect(
      [...document.querySelectorAll('.seat-place .bear-icon')].map((b) =>
        b.getAttribute('data-look'),
      ),
    ).toEqual(['0.0.0.0.0', '5.1.3.0.2']);
  });
  test('Back in the waiting room leaves it at once for the creator alone (the server cancels it) and for a joiner (frees his seat): no question', () => {
    toHub();
    click(button('Private'));
    send(waiting(1));
    click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(client().calls).toEqual(['create 6 classic', 'leave']);
    expect(heading()).toHaveTextContent('Play with friends');
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
    wait(700);
    click(button('Join private game'));
    wait(700);
    for (const d of ['3', '0', '6', '1']) fireEvent.keyDown(window, { key: d });
    send(waiting(3, { you: 2 }));
    click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(client().calls).toEqual(['join 3061', 'leave']);
  });
  test.each([
    ['en', 'Cancel the game for everyone?', 'Stay', 'Cancel the game', 'Play with friends'],
    ['sk', 'Zrušiť hru pre všetkých?', 'Zostať', 'Zrušiť hru', 'Hraj s kamarátmi'],
  ] as const)(
    'Peter, rv-app 2 (%s): the creator’s Back with a friend seated asks first: Stay (and Escape) keeps the room, the confirm leaves (the server cancels it)',
    (lang, ask, stay, confirm, hub) => {
      toHub(6, lang);
      click(button(lang === 'sk' ? 'Súkromná' : 'Private'));
      send(waiting(2));
      const back = screen.getByRole('button', { name: lang === 'sk' ? 'Späť' : 'Back' });
      back.focus();
      click(back);
      const dialog = screen.getByRole('dialog', { name: ask });
      expect(within(dialog).getByRole('button', { name: stay })).toHaveFocus();
      expect(client().calls).toEqual(['create 6 classic']);
      // The rest of a double tap presses nothing in the question.
      fireEvent.click(within(dialog).getByRole('button', { name: confirm }), { detail: 2 });
      click(within(dialog).getByRole('button', { name: confirm }));
      expect(client().calls).toEqual(['create 6 classic']);
      wait(700);
      click(within(dialog).getByRole('button', { name: stay }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(back).toHaveFocus();
      expect(client().calls).toEqual(['create 6 classic']);
      expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBe('3061');
      // Escape is Stay.
      click(back);
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(client().calls).toEqual(['create 6 classic']);
      // The confirm: leave, the hub.
      click(back);
      wait(700);
      click(within(screen.getByRole('dialog')).getByRole('button', { name: confirm }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(client().calls).toEqual(['create 6 classic', 'leave']);
      expect(heading()).toHaveTextContent(hub);
      expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
    },
  );
  test('Peter, rv-app 2: the question closes when the room ends under it (the waiting room ran out)', () => {
    toHub();
    click(button('Private'));
    send(waiting(2));
    click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => client().emit({ type: 'ended', reason: 'expired' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(heading()).toHaveTextContent('That took too long');
  });
  test.each([
    ['en', 'The game was cancelled', 'Back to menu', 'Play with friends'],
    ['sk', 'Hra bola zrušená', 'Späť do menu', 'Hraj s kamarátmi'],
  ] as const)(
    '%s: the creator left the waiting room: "cancelled", Back to menu shows the hub',
    (lang, title, back, hub) => {
      toHub(6, lang);
      click(button(lang === 'sk' ? 'Pripojiť sa k súkromnej hre' : 'Join private game'));
      wait(700);
      for (const d of ['3', '0', '6', '1']) fireEvent.keyDown(window, { key: d });
      send(waiting(2, { you: 2 }));
      act(() => client().emit({ type: 'ended', reason: 'cancelled' }));
      expect(heading()).toHaveTextContent(title);
      expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
      wait(700);
      click(button(back));
      expect(heading()).toHaveTextContent(hub);
    },
  );
  test('cancelled while this end screen shows: the result stays, no Play again: the creator left, Back to menu', () => {
    toHub();
    click(button('Join private game'));
    wait(700);
    for (const d of ['3', '0', '6', '1']) fireEvent.keyDown(window, { key: d });
    send(snap({ you: 2, seats: seats(2) }), { k: 'start' });
    wait(700);
    const found = Array.from({ length: 12 }, () => ({ p: 'ball', found: true, by: 1 }) as const);
    send(
      snap({
        you: 2,
        phase: 'ended',
        board: found,
        seats: seats(2, { ready: false }),
        result: {
          pairs: [
            { seat: 1, pairs: 4 },
            { seat: 2, pairs: 2 },
          ],
        },
      }),
      { k: 'end' },
    );
    act(() => client().emit({ type: 'ended', reason: 'cancelled' }));
    const summary = document.querySelector<HTMLElement>('.summary')!;
    // SCRUM-439: the ranking stays; the creator's leave says so and hides Play again.
    expect(summary).toHaveTextContent('1st place: red player, 4 pairs');
    expect(summary).toHaveTextContent('The creator left. A new game is not possible here.');
    expect(screen.queryByRole('button', { name: 'Play again' })).toBeNull();
    const menu = within(summary).getByRole('button', { name: 'Back to menu' });
    expect(menu).toHaveClass('primary');
    expect(menu).toHaveAccessibleDescription('The creator left. A new game is not possible here.');
    wait(700);
    click(menu);
    expect(heading()).toHaveTextContent('Choose a game');
  });
  test('full (5th device or after Start): the size-neutral text', () => {
    toHub();
    click(button('Join private game'));
    wait(700);
    for (const d of ['3', '0', '6', '1']) fireEvent.keyDown(window, { key: d });
    act(() => client().emit({ type: 'ended', reason: 'full' }));
    expect(heading()).toHaveTextContent('This game is already full');
    expect(screen.getByText('All places are taken or the game has started.')).toBeInTheDocument();
  });
  test.each(['en', 'sk'] as const)(
    'rv-app 1 (%s): my seat freed at the creator’s Start while my end screen shows: the ranking stays, no Play again, "The others started a new game.", Back to menu',
    (lang) => {
      const sk = lang === 'sk';
      toHub(6, lang);
      click(button(sk ? 'Pripojiť sa k súkromnej hre' : 'Join private game'));
      wait(700);
      for (const d of ['3', '0', '6', '1']) fireEvent.keyDown(window, { key: d });
      send(snap({ you: 3, seats: seats(3) }), { k: 'start' });
      wait(700);
      const found = Array.from({ length: 12 }, () => ({ p: 'ball', found: true, by: 1 }) as const);
      send(
        snap({
          you: 3,
          phase: 'ended',
          board: found,
          seats: seats(3, { ready: false }),
          result: {
            pairs: [
              { seat: 1, pairs: 3 },
              { seat: 2, pairs: 2 },
              { seat: 3, pairs: 1 },
            ],
          },
        }),
        { k: 'end' },
      );
      // The creator and Blue pressed Play again: the waiting room for them; my end screen stays.
      send(
        snap({
          you: 3,
          phase: 'waiting',
          board: [],
          seats: seats(3).map((v) => ({ ...v, ready: v.seat !== 3 })),
          result: {
            pairs: [
              { seat: 1, pairs: 3 },
              { seat: 2, pairs: 2 },
              { seat: 3, pairs: 1 },
            ],
          },
        }),
      );
      // The creator's Start frees my seat: the server says `full` to my socket.
      act(() => client().emit({ type: 'ended', reason: 'full' }));
      const summary = document.querySelector<HTMLElement>('.summary')!;
      expect(summary).toHaveTextContent(
        sk ? '3. miesto: ty, žltý hráč, 1 dvojica' : '3rd place: you, yellow player, 1 pair',
      );
      const note = sk ? 'Ostatní začali novú hru.' : 'The others started a new game.';
      expect(summary.querySelector('.duo-again-wait')).toHaveTextContent(note);
      expect(screen.queryByRole('button', { name: sk ? 'Hrať znova' : 'Play again' })).toBeNull();
      expect(
        screen.queryByText(sk ? 'Táto hra je už plná' : 'This game is already full'),
      ).toBeNull();
      const menu = within(summary).getByRole('button', {
        name: sk ? 'Späť do menu' : 'Back to menu',
      });
      expect(menu).toHaveClass('primary');
      expect(menu).toHaveAccessibleDescription(note);
      expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
      wait(700);
      click(menu);
      expect(heading()).toHaveTextContent(sk ? 'Vyber si hru' : 'Choose a game');
    },
  );
  test('rv-app 1: a reload whose seat was freed meanwhile (rejoin answered `full`): "The others started a new game." + Back to menu (the hub), not "doesn’t work right now"', () => {
    sessionStorage.setItem(DUO_ROOM_KEY, '0042');
    render(<App />);
    act(() => client().emit({ type: 'ended', reason: 'full' }));
    expect(heading()).toHaveTextContent('The others started a new game.');
    expect(screen.getByText('Start a new game or join another one.')).toBeInTheDocument();
    expect(screen.queryByText('Playing with friends doesn’t work right now')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Type the code again' })).toBeNull();
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
    wait(700);
    click(button('Back to menu'));
    expect(heading()).toHaveTextContent('Play with friends');
  });
  test('rv-app 1: seated in the waiting room and freed (away too long, the connection comes back to `full`): the same message; Slovak', () => {
    toHub(6, 'sk');
    click(button('Pripojiť sa k súkromnej hre'));
    wait(700);
    for (const d of ['3', '0', '6', '1']) fireEvent.keyDown(window, { key: d });
    send(waiting(2, { you: 2 }));
    act(() => client().emit({ type: 'ended', reason: 'full' }));
    expect(heading()).toHaveTextContent('Ostatní začali novú hru.');
    expect(screen.getByText('Začni novú hru alebo sa pripoj k inej.')).toBeInTheDocument();
    wait(700);
    click(button('Späť do menu'));
    expect(heading()).toHaveTextContent('Hraj s kamarátmi');
  });
  test.each([
    ['waiting', { phase: 'waiting', board: [] }, 'room'],
    ['playing', {}, 'board'],
    ['ended, not pressed yet', { phase: 'ended', again: [false, false] }, 'end'],
    ['ended, pressed', { phase: 'ended', again: [false, true] }, 'room'],
    [
      'waiting after the creator pressed, I did not',
      { phase: 'waiting', board: [], again: [true, false] },
      'end',
    ],
  ] as const)('a reload lands on the right screen: %s', (_, o, where) => {
    sessionStorage.setItem(DUO_ROOM_KEY, '0042');
    render(<App />);
    const found = Array.from({ length: 12 }, () => ({ p: 'ball', found: true, by: 1 }) as const);
    const ended = 'again' in o;
    send(
      snap({
        code: '0042',
        you: 2,
        scores: [4, 2],
        ...(ended && { board: found, result: { winner: 1 } }),
        ...o,
      }),
    );
    if (where === 'room') expect(heading()).toHaveTextContent('Your game code');
    if (where === 'board') expect(cards()).toHaveLength(12);
    if (where === 'end') expect(document.querySelector('.summary')).toBeInTheDocument();
  });
  test('Everyone else left (closed) during a game', () => {
    toHub();
    click(button('Private'));
    send(snap({ seats: seats(3) }), { k: 'start' });
    send(snap({ phase: 'closed', seats: seats(3, { presence: 'left' }) }));
    expect(heading()).toHaveTextContent('Everyone else left');
  });
  test('SCRUM-439: the creator left during a 3-player game: it goes on; the end keeps the ranking, no Play again', () => {
    toHub();
    click(button('Join private game'));
    wait(700);
    for (const d of ['3', '0', '6', '1']) fireEvent.keyDown(window, { key: d });
    send(snap({ you: 2, seats: seats(3) }), { k: 'start' });
    wait(700);
    const gone = seats(3).map((v): SeatView =>
      v.seat === 1 ? { ...v, presence: 'left', pairs: 1 } : v,
    );
    send(snap({ you: 2, turn: 2, seats: gone }), { k: 'left', seat: 1 });
    // The game goes on: the red bear faded with "left", my turn now.
    expect(screen.getByRole('img', { name: 'Red player, 1 pair, left' })).toBeInTheDocument();
    expect(document.querySelector('.pexeso-message')).toHaveTextContent(
      'Red player left. Your turn.',
    );
    expect(cards()[0]).not.toHaveAttribute('aria-disabled');
    const found = Array.from({ length: 12 }, () => ({ p: 'ball', found: true, by: 2 }) as const);
    send(
      snap({
        you: 2,
        phase: 'ended',
        board: found,
        seats: gone.map((v) => ({ ...v, ready: false })),
        result: {
          pairs: [
            { seat: 2, pairs: 3 },
            { seat: 3, pairs: 2 },
          ],
        },
      }),
      { k: 'end' },
    );
    const summary = document.querySelector<HTMLElement>('.summary')!;
    expect(summary).toHaveTextContent('1st place: you, blue player, 3 pairs');
    expect(summary).toHaveTextContent('2nd place: yellow player, 2 pairs');
    expect(summary.querySelector('.duo-leavers')).toHaveTextContent('Red player, left, 1 pair');
    expect(summary).toHaveTextContent('The creator left. A new game is not possible here.');
    expect(screen.queryByRole('button', { name: 'Play again' })).toBeNull();
    expect(within(summary).getByRole('button', { name: 'Back to menu' })).toHaveClass('primary');
  });
  test('rv-app 3: the ranking stays as the game ended when the creator’s Play again frees a seat that left from its end screen', () => {
    toHub();
    click(button('Join private game'));
    wait(700);
    for (const d of ['3', '0', '6', '1']) fireEvent.keyDown(window, { key: d });
    send(snap({ you: 2, seats: seats(3) }), { k: 'start' });
    wait(700);
    const found = Array.from({ length: 12 }, () => ({ p: 'ball', found: true, by: 3 }) as const);
    const pairs = [1, 3, 4];
    const ended = (o: Partial<SeatView>[] = []) =>
      snap({
        you: 2,
        phase: 'ended',
        board: found,
        seats: seats(3).map((v, i) => ({ ...v, pairs: pairs[i], ready: false, ...o[i] })),
        result: { pairs: ([1, 2, 3] as const).map((seat) => ({ seat, pairs: pairs[seat - 1] })) },
      });
    send(ended(), { k: 'end' });
    const summary = () => document.querySelector<HTMLElement>('.summary')!;
    const rows = () =>
      [...summary().querySelectorAll('.duo-ranking:not(.duo-leavers) .duo-rank')].map(
        (r) => `${r.getAttribute('data-seat')}:${r.getAttribute('data-place')}`,
      );
    expect(rows()).toEqual(['3:1', '2:2', '1:3']);
    expect(summary().querySelector('.duo-end-head')).toHaveTextContent('Well played, everyone!');
    // Yellow leaves from its end screen (still in the result, marked left).
    send(ended([{}, {}, { presence: 'left' }]), { k: 'left', seat: 3 });
    expect(rows()).toEqual(['3:1', '2:2', '1:3']);
    // The creator presses Play again: the server frees seat 3 and filters it out of the result.
    send(
      snap({
        you: 2,
        phase: 'waiting',
        board: [],
        seats: [
          { seat: 1, look: null, presence: 'here', pairs: 0, ready: true, race: null },
          { seat: 2, look: null, presence: 'here', pairs: 0, ready: false, race: null },
        ],
        result: {
          pairs: [
            { seat: 1, pairs: 1 },
            { seat: 2, pairs: 3 },
          ],
        },
      }),
    );
    // Still the end screen with the ranking as the game ended (no "You found the most pairs!").
    expect(rows()).toEqual(['3:1', '2:2', '1:3']);
    expect(summary().querySelector('.duo-end-head')).toHaveTextContent('Well played, everyone!');
    expect(summary()).toHaveTextContent('1st place: yellow player, 4 pairs, left');
    expect(summary()).toHaveTextContent('The others are in the waiting room.');
    // My Play again, the creator's Start and a new end: a new ranking.
    wait(700);
    click(button('Play again'));
    send(
      snap({
        you: 2,
        seats: [
          { seat: 1, look: null, presence: 'here', pairs: 0, ready: true, race: null },
          { seat: 2, look: null, presence: 'here', pairs: 0, ready: true, race: null },
        ],
      }),
      { k: 'start' },
    );
    wait(700);
    send(
      snap({
        you: 2,
        phase: 'ended',
        board: found,
        seats: seats(2, { ready: false }),
        result: {
          pairs: [
            { seat: 1, pairs: 2 },
            { seat: 2, pairs: 4 },
          ],
        },
      }),
      { k: 'end' },
    );
    expect(rows()).toEqual(['2:1', '1:2']);
    expect(summary().querySelector('.duo-end-head')).toHaveTextContent('You found the most pairs!');
  });
  test.each(['en', 'sk'] as const)(
    'f1 outcome (%s): the creator’s Play again refused for now (again-slow-down, not an end): the end screen stays with the busy line, Play again stays usable; a new press clears it; the next waiting room comes',
    (lang) => {
      const sk = lang === 'sk';
      const busy = sk
        ? 'Práve sa začína veľa hier. Počkaj minútku a skús to znova.'
        : 'Lots of games are starting right now. Wait a minute, then try again.';
      const again = sk ? 'Hrať znova' : 'Play again';
      toHub(6, lang);
      click(button(sk ? 'Súkromná' : 'Private'));
      send(snap({ seats: seats(2) }), { k: 'start' });
      wait(700);
      const found = Array.from({ length: 12 }, () => ({ p: 'ball', found: true, by: 1 }) as const);
      const ended = snap({
        phase: 'ended',
        board: found,
        seats: seats(2, { ready: false }),
        result: {
          pairs: [
            { seat: 1, pairs: 4 },
            { seat: 2, pairs: 2 },
          ],
        },
      });
      send(ended, { k: 'end' });
      wait(700);
      click(button(again));
      expect(client().calls.filter((c) => c === 'again')).toHaveLength(1);
      act(() => client().emit({ type: 'again-slow-down' }));
      const summary = document.querySelector<HTMLElement>('.summary')!;
      expect(summary).toBeInTheDocument();
      expect(summary.querySelector('.duo-again-wait')).toHaveTextContent(busy);
      expect(summary.querySelector('.duo-again-wait')).toHaveAttribute('role', 'status');
      const play = within(summary).getByRole('button', { name: again });
      expect(play).not.toHaveAttribute('aria-disabled', 'true');
      expect(play).toHaveAccessibleDescription(busy);
      expect(summary).toHaveTextContent(
        sk ? '1. miesto: ty, červený hráč, 4 dvojice' : '1st place: you, red player, 4 pairs',
      );
      // Pressed again: the line goes, the press is sent.
      wait(700);
      click(play);
      expect(client().calls.filter((c) => c === 'again')).toHaveLength(2);
      expect(summary.querySelector('.duo-again-wait')).toHaveTextContent('');
      act(() => client().emit({ type: 'again-slow-down' }));
      expect(summary.querySelector('.duo-again-wait')).toHaveTextContent(busy);
      // Accepted later: the waiting room (the phase changed), no busy line left behind.
      send(
        snap({
          phase: 'waiting',
          board: [],
          seats: seats(2).map((v) => ({ ...v, ready: v.seat === 1 })),
          result: ended.result,
        }),
      );
      expect(heading()).toHaveTextContent(sk ? 'Kód tvojej hry' : 'Your game code');
      expect(document.querySelector('.duo-again-wait')).toBeNull();
    },
  );
  test('f1 outcome: the creator left at the end; 2 min later the room ends with `cancelled`: the ranking stays with the creator-left note, Back to menu', () => {
    toHub();
    click(button('Join private game'));
    wait(700);
    for (const d of ['3', '0', '6', '1']) fireEvent.keyDown(window, { key: d });
    send(snap({ you: 2, seats: seats(3) }), { k: 'start' });
    wait(700);
    const found = Array.from({ length: 12 }, () => ({ p: 'ball', found: true, by: 2 }) as const);
    const result = {
      pairs: [
        { seat: 1 as const, pairs: 1 },
        { seat: 2 as const, pairs: 3 },
        { seat: 3 as const, pairs: 2 },
      ],
    };
    const end = (creator: 'here' | 'left') =>
      snap({
        you: 2,
        phase: 'ended',
        board: found,
        seats: seats(3, { ready: false }).map((v) =>
          v.seat === 1 ? { ...v, presence: creator } : v,
        ),
        result,
      });
    send(end('here'), { k: 'end' });
    send(end('left'), { k: 'left', seat: 1 });
    const summary = document.querySelector<HTMLElement>('.summary')!;
    expect(summary).toHaveTextContent('The creator left. A new game is not possible here.');
    act(() => client().emit({ type: 'ended', reason: 'cancelled' }));
    expect(document.querySelector('.summary')).toBe(summary);
    expect(summary).toHaveTextContent('1st place: you, blue player, 3 pairs');
    expect(summary).toHaveTextContent('3rd place: red player, 1 pair, left');
    expect(summary).toHaveTextContent('The creator left. A new game is not possible here.');
    expect(screen.queryByRole('button', { name: 'Play again' })).toBeNull();
    expect(within(summary).getByRole('button', { name: 'Back to menu' })).toHaveClass('primary');
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
  });
  test('StrictMode: one room connection per create; none left after Back', () => {
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    click(button('Games with friends'));
    wait(700);
    click(button('Matching pairs'));
    wait(700);
    click(button('Private'));
    send(waiting(1));
    const open = h.clients.filter((c) => c.listeners.size > 0);
    expect(open).toHaveLength(1);
    click(screen.getByRole('button', { name: 'Back' }));
    expect(h.clients.filter((c) => c.listeners.size > 0)).toHaveLength(0);
  });
});
