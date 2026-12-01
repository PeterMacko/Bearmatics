import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { RoomSnapshot } from '../../shared/roomsProtocol';
import App from '../App';
import { FeedbackAudio } from '../audio';
import { copy } from '../i18n';
import { PEXESO_PICTURES } from '../logic/pexeso';
import { PLAYS_KEY } from '../progress/playCounts';
import type { RoomClientEvent } from '../rooms/roomClient';
import { fakeServer, reply, type Call } from '../testing/fakeServer';
import { openGamesForTwo, openLogic } from '../testing/openCourse';
import { COURSE_MENU, courseCards } from '../courseMenus';
import { button } from '../testing/ui';
import { CODE_PICTURES, digitName } from './codePictures';
import { DUO_GIVE_UP_MS, DUO_ROOM_KEY } from './useDuoState';

// SCRUM-372/373: Pexeso with a friend in the app, against a fake rooms client (the server's
// rules are tested in rooms/; here: screens, code pictures, keypad, turn lock, messages,
// end screen, Play again, reload, leaving and the points of a game).

type Fake = {
  calls: string[];
  emit: (e: RoomClientEvent) => void;
};
const h = vi.hoisted(() => ({ clients: [] as Fake[] }));
vi.mock('../rooms/roomClient', () => ({
  createRoomClient: () => {
    const listeners = new Set<(e: RoomClientEvent) => void>();
    const fake: Fake = {
      calls: [],
      emit: (e) => listeners.forEach((fn) => fn(e)),
    };
    h.clients.push(fake);
    const log = (s: string) => () => void fake.calls.push(s);
    return {
      create: (size: number) => fake.calls.push(`create ${size}`),
      join: (code: string) => fake.calls.push(`join ${code}`),
      flip: (i: number) => fake.calls.push(`flip ${i}`),
      playAgain: log('again'),
      leave: log('leave'),
      close: log('close'),
      ping: () => {},
      subscribe: (fn: (e: RoomClientEvent) => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      state: null,
      status: 'open',
    };
  },
}));

const client = () => h.clients[h.clients.length - 1];
const snap = (o: Partial<RoomSnapshot> = {}): RoomSnapshot => ({
  code: '3061',
  size: 6,
  phase: 'playing',
  you: 1,
  board: Array.from({ length: 12 }, () => null),
  open: [],
  closing: false,
  turn: 1,
  scores: [0, 0],
  again: [false, false],
  result: null,
  friend: 'here',
  ...o,
});
const send = (s: RoomSnapshot, ev?: Extract<RoomClientEvent, { type: 'state' }>['ev']) =>
  act(() => client().emit(ev ? { type: 'state', state: s, ev } : { type: 'state', state: s }));

let now = 1000;
const wait = (ms: number) => {
  now += ms;
  act(() => vi.advanceTimersByTime(ms));
};
beforeEach(() => {
  now = 1000;
  h.clients.length = 0;
  sessionStorage.clear();
  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  localStorage.setItem('bearmatics-logic-demo-seen', '1');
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
  openGamesForTwo(lang);
  wait(700);
  click(button(lang === 'sk' ? 'Pexeso' : 'Matching pairs'));
  wait(700);
  if (size !== 6) click(screen.getByRole('radio', { name: new RegExp(`^${size} `) }));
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
  test('Logic 6-8 are main’s again: no players choice, Start plays the single-player board', () => {
    openLogic();
    click(screen.getByRole('radio', { name: /^Level 7 ·/ }));
    expect(screen.queryByRole('radio', { name: /^(Alone|With a friend)$/ })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Players' })).toBeNull();
    // The count keeps its room, invisible and inert (main's SCRUM-324 menu).
    expect(document.querySelector('.session-options-off')).toHaveAttribute('inert');
    click(document.querySelector('.start-button')!);
    expect(document.querySelectorAll('.pexeso-card')).toHaveLength(20);
    expect(h.clients).toHaveLength(0);
  });
  test('the last home card, after the five courses; not a course (no levels, no Bear picks)', () => {
    render(<App />);
    const titles = [...document.querySelectorAll('.course-options .course-title')].map(
      (e) => e.textContent,
    );
    expect(titles).toEqual([
      'Small maths',
      'Logic',
      'Maths',
      'English',
      'Word search',
      'Games for two',
    ]);
    expect(button('Games for two')).toHaveAccessibleDescription(
      'Play with a friend on two devices',
    );
    // The course registry (menus, points, play counts, ages, Bear picks) has the five courses only.
    for (const lang of ['en', 'sk'] as const)
      expect(courseCards(copy[lang]).map((c) => c.id)).toEqual([
        'small',
        'logic',
        'math',
        'english',
        'wordsearch',
      ]);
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
    expect(document.querySelector('.duo-screen .eyebrow')).toHaveTextContent('Games for two');
    const list = screen.getByRole('list', { name: 'Games for two' });
    expect(within(list).getAllByRole('button')).toHaveLength(1);
    expect(button('Matching pairs')).toHaveAccessibleDescription(
      '6, 10 or 15 pictures: take turns finding the pairs',
    );
    wait(700);
    click(button('Matching pairs'));
    expect(heading()).toHaveTextContent('Play with a friend');
    expect(heading()).toHaveFocus();
    expect(screen.getByRole('radio', { name: /^6 pictures/ })).toBeChecked();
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
    click(button('Games for two'));
    fireEvent.click(button('Matching pairs'), { detail: 2 });
    click(button('Matching pairs')); // within 600 ms of the screen change
    expect(heading()).toHaveTextContent('Choose a game');
  });
});

describe('menu and Start (AC 1, 2)', () => {
  test('Pexeso: the hub, its heading focused, 6 pictures chosen; Start with another count', () => {
    toHub();
    expect(heading()).toHaveTextContent('Play with a friend');
    expect(heading()).toHaveFocus();
    expect(screen.getByRole('radio', { name: /^6 pictures/ })).toBeChecked();
    click(screen.getByRole('radio', { name: /^10 pictures/ }));
    click(button('Start a game'));
    expect(client().calls).toEqual(['create 10']);
    expect(heading()).toHaveTextContent('Your game code');
    send(snap({ phase: 'waiting', size: 10, board: [] }));
    expect(screen.getByRole('list', { name: /^Game code/ })).toHaveAccessibleName(
      'Game code: 3, frog; 0, cat; 6, rabbit; 1, dog',
    );
    expect(screen.getAllByRole('listitem').map((t) => t.textContent)).toEqual([
      '33, frog',
      '00, cat',
      '66, rabbit',
      '11, dog',
    ]);
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for your friend to join…');
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBe('3061');
    // Back leaves the waiting room (deleted on the server) and shows the hub again.
    click(screen.getByRole('button', { name: 'Back' }));
    expect(client().calls).toContain('leave');
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
    expect(heading()).toHaveTextContent('Play with a friend');
  });
  test('a double tap on Pexeso does not also press the button under it on the hub', () => {
    openGamesForTwo();
    wait(700);
    click(button('Matching pairs'));
    fireEvent.click(button('Start a game'), { detail: 2 });
    click(button('Start a game')); // within 600 ms of the screen change
    expect(h.clients).toHaveLength(0);
  });
});

describe('Join keypad (AC 2, 11)', () => {
  test('every key has number + picture names; typing by number, picture and hardware keys', () => {
    toHub(6, 'sk');
    click(button('Pripojiť sa'));
    expect(heading()).toHaveTextContent('Napíš kód od kamaráta');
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
    click(button('Join a game'));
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
    expect(heading()).toHaveTextContent('Type your friend’s code');
  });
  test('cannot connect (no answer in 8 s or a version mismatch): Play alone / Back to menu', () => {
    toHub(10);
    click(button('Start a game'));
    wait(DUO_GIVE_UP_MS);
    expect(heading()).toHaveTextContent('Playing with a friend doesn’t work right now');
    expect(client().calls).toContain('close');
    wait(700);
    click(button('Play alone'));
    expect(document.querySelectorAll('.pexeso-card')).toHaveLength(20);
    expect(document.querySelector('.duo-practice')).toBeNull();
    // A single-player Logic lesson (10 pictures = Logic 7): its Back shows the Logic menu.
    click(screen.getByRole('button', { name: 'Choose level' }));
    expect(heading()).toHaveTextContent('Which puzzle shall we try?');
    expect(screen.getByRole('radio', { name: /^Level 7 ·/ })).toBeChecked();
  });
  test('the friend leaves: "Your friend left", Back to menu shows the game list', () => {
    toHub();
    click(button('Start a game'));
    send(snap());
    act(() => client().emit({ type: 'friend', status: 'left' }));
    expect(heading()).toHaveTextContent('Your friend left');
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
    wait(700);
    click(button('Back to menu'));
    expect(heading()).toHaveTextContent('Choose a game');
    expect(heading()).toHaveFocus();
  });
});

describe('the game (AC 3, 4, 7, 11)', () => {
  const play = (o: Partial<RoomSnapshot> = {}) => {
    toHub();
    click(button('Start a game'));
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
  test("friend's turn: cards are inert (aria-disabled), taps send nothing; own turn sends", () => {
    play({ turn: 2 });
    expect(document.querySelector('.duo-turn')).toHaveTextContent('Friend’s turn');
    expect(cards()[0]).toHaveAttribute('aria-disabled', 'true');
    click(cards()[0]);
    expect(client().calls).toEqual(['create 6']);
    send(snap({ turn: 1 }), { k: 'turn', seat: 1 });
    expect(document.querySelector('.duo-turn')).toHaveTextContent('Your turn');
    expect(document.querySelector('.pexeso-message')).toHaveTextContent('Your turn');
    click(cards()[4]);
    expect(client().calls).toEqual(['create 6', 'flip 4']);
  });
  test('found pairs carry the finder’s mark and name; scores say whose they are', () => {
    play();
    const board = snap().board.slice();
    board[0] = { p: 'apple', found: true, by: 2 };
    board[5] = { p: 'apple', found: true, by: 2 };
    send(snap({ board, scores: [0, 1], turn: 2 }), { k: 'pair', seat: 2 });
    expect(cards()[0]).toHaveAccessibleName('apple, found by your friend');
    expect(cards()[0]).toHaveAttribute('data-by', 'friend');
    expect(cards()[0].querySelector('.duo-mark-friend')).not.toBeNull();
    expect(document.querySelector('.pexeso-message')).toHaveTextContent(
      'Your friend found a pair: apple.',
    );
    expect(document.querySelector('.duo-score-friend')).toHaveTextContent('Friend: 1 pair');
    expect(document.querySelector('.duo-score-you')).toHaveTextContent('You: 0 pairs');
  });
  test('friend away: "Waiting for your friend…", cards inert', () => {
    play();
    send(snap({ friend: 'away' }));
    expect(document.querySelector('.duo-wait-banner')).toHaveTextContent(
      'Waiting for your friend…',
    );
    expect(document.querySelector('.pexeso-message')).toHaveTextContent('Waiting for your friend…');
    expect(cards()[3]).toHaveAttribute('aria-disabled', 'true');
    click(cards()[3]);
    expect(client().calls).toEqual(['create 6']);
  });
  test('end: both counts, the draw message; Play again waits for the friend', () => {
    play();
    const found = Array.from({ length: 12 }, () => ({ p: 'ball', found: true, by: 1 }) as const);
    send(snap({ phase: 'ended', board: found, scores: [3, 3], result: { winner: null } }), {
      k: 'end',
    });
    const summary = document.querySelector('.summary')!;
    expect(summary).toHaveTextContent('You found 3, Friend found 3');
    expect(summary).toHaveTextContent('Same number, you both win!');
    wait(700);
    click(button('Play again'));
    expect(client().calls).toContain('again');
    send(
      snap({
        phase: 'ended',
        board: found,
        scores: [3, 3],
        result: { winner: null },
        again: [true, false],
      }),
    );
    expect(summary).toHaveTextContent('Waiting for your friend to press Play again');
    expect(button('Play again')).toHaveAttribute('aria-disabled', 'true');
    click(button('Play again'));
    expect(client().calls.filter((c) => c === 'again')).toHaveLength(1);
    // Both pressed: a new board.
    send(snap({ turn: 2 }), { k: 'new-game' });
    expect(cards()).toHaveLength(12);
    expect(heading()).toHaveFocus();
  });
  test('a win and a loss say both counts; Back on the end screen leaves the room', () => {
    play({ you: 2 });
    send(snap({ you: 2, phase: 'ended', scores: [2, 4], result: { winner: 2 } }), { k: 'end' });
    expect(document.querySelector('.summary')).toHaveTextContent('You found 4, Friend found 2');
    expect(document.querySelector('.summary')).toHaveTextContent('Well played, both of you!');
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
    click(button('Začať hru'));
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

describe('reload (AC 5)', () => {
  test('a stored room code joins again on load (same tab id = same seat)', () => {
    sessionStorage.setItem(DUO_ROOM_KEY, '0042');
    render(<App />);
    expect(client().calls).toEqual(['join 0042']);
    send(snap({ code: '0042', you: 2, turn: 2, scores: [1, 0] }));
    expect(cards()).toHaveLength(12);
    expect(document.querySelector('.duo-score-friend')).toHaveTextContent('Friend: 1 pair');
    // The room is deleted meanwhile (both away 10 min): the game is over.
    act(() => client().emit({ type: 'ended', reason: 'expired' }));
    expect(sessionStorage.getItem(DUO_ROOM_KEY)).toBeNull();
    expect(heading()).toHaveTextContent('Your friend left');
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
  async function game(you: 1 | 2, scores: [number, number], winner: 1 | 2 | null) {
    vi.useRealTimers();
    const calls = signedIn();
    render(<App />);
    await waitFor(() => expect(screen.getByRole('button', { name: /Leaderboard/ })).toBeVisible());
    // Keyboard activation (detail 0): the screens' settle guards do not apply.
    fireEvent.click(button('Games for two'), { detail: 0 });
    fireEvent.click(button('Matching pairs'), { detail: 0 });
    fireEvent.click(screen.getByRole('radio', { name: /^10 pictures/ }));
    fireEvent.click(button('Start a game'), { detail: 0 });
    send(snap({ you, size: 10, board: Array.from({ length: 20 }, () => null) }), { k: 'joined' });
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/api/progress/lessons')).toHaveLength(1),
    );
    send(snap({ you, size: 10, phase: 'ended', scores, result: { winner } }), { k: 'end' });
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/api/progress/lessons/finish')).toHaveLength(1),
    );
    return calls;
  }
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
    },
  );
});
