import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { copy } from '../i18n';
import { closeTopWindow } from '../routing/backWindows';
import { releaseStrayTaps } from '../useShadeClose';
import DuoScreens from './DuoScreens';
import type { LobbyGame, LobbyView } from './lobbyView';
import { compactName, gameName, LOBBY_LOADING_DELAY_MS, statusText } from './PublicGames';
import type { RoomSettings } from './settings/types';

// SCRUM-430: the hub's Private / Public start, the public games list (inline and in the compact
// button's window) and Join private game. The lobby view comes from a fake usePublicGames (its
// connection is tested in Duo.test.tsx and src/rooms/lobbyClient.test.tsx).

const lobby = vi.hoisted(() => ({ view: { status: 'open', games: [] } as LobbyView }));
vi.mock('./usePublicGames', () => ({ usePublicGames: () => lobby.view }));

let now = 1000;
const wait = (ms: number) => {
  now += ms;
  act(() => vi.advanceTimersByTime(ms));
};
let shortLandscape = false;
beforeEach(() => {
  now = 1000;
  shortLandscape = false;
  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: shortLandscape && query.includes('max-height: 500px'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  releaseStrayTaps();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const G = (
  code: string,
  size: 6 | 10 | 15 = 10,
  set: 'classic' | 'pokemon' = 'classic',
): LobbyGame => ({
  code,
  game: 'pexeso',
  settings: { size, set },
  players: 1,
});
const open = (...games: LobbyGame[]): LobbyView => ({ status: 'open', games });

type Over = Partial<Parameters<typeof DuoScreens>[0]> & { lobby?: LobbyView };
function props(lang: 'en' | 'sk', over: Over = {}) {
  const base = {
    t: copy[lang],
    screen: { kind: 'hub' } as const,
    shownAt: 1,
    code: null,
    seats: null,
    you: null,
    onStart: vi.fn(),
    signedIn: false,
    headingRef: createRef<HTMLHeadingElement>(),
    keysActive: true,
    onPexeso: vi.fn(),
    game: 'pexeso' as const,
    onRace: vi.fn(),
    settings: { size: 6, set: 'classic' } as RoomSettings,
    onSettings: vi.fn(),
    onCreate: vi.fn(),
    onJoin: vi.fn(),
    onDigit: vi.fn(),
    onErase: vi.fn(),
    onRetry: vi.fn(),
    onPlayAlone: vi.fn(),
    onMenu: vi.fn(),
    publicGame: false,
    onJoinListed: vi.fn(),
    listedJoin: false,
    onHub: vi.fn(),
  };
  return { ...base, ...over } as typeof base;
}
function hub(lang: 'en' | 'sk' = 'en', { lobby: games = open(), ...over }: Over = {}) {
  lobby.view = games;
  const p = props(lang, over);
  const view = render(<DuoScreens {...p} />);
  return {
    p,
    ...view,
    update: ({ lobby: next, ...o }: Over) => {
      if (next) lobby.view = next;
      view.rerender(<DuoScreens {...p} {...o} />);
    },
  };
}
const tap = (el: Element, detail = 1) => fireEvent.click(el, { detail });
const rows = () => screen.queryAllByRole('button', { name: /^(Join game|Pripojiť sa k hre) / });

describe('hub order and names (AC 1)', () => {
  test.each([
    [
      'en',
      'Pictures',
      'Cards',
      'Start a game',
      'Private',
      'Public',
      'Public games',
      'Join private game',
    ],
    [
      'sk',
      'Obrázky',
      'Karty',
      'Začať hru',
      'Súkromná',
      'Verejná',
      'Verejné hry',
      'Pripojiť sa k súkromnej hre',
    ],
  ] as const)(
    '%s: Start a game [Private | Public], Public games, Join private game (SCRUM-457: no Pictures or Cards)',
    (lang, pics, cards, start, priv, pub, list, join) => {
      const { p } = hub(lang, { signedIn: true });
      const group = screen.getByRole('group', { name: start });
      const [privateBtn, publicBtn] = within(group).getAllByRole('button');
      expect(privateBtn).toHaveAccessibleName(priv);
      expect(publicBtn).toHaveAccessibleName(pub);
      expect(privateBtn).toHaveClass('primary');
      expect(publicBtn).toHaveClass('secondary');
      expect(privateBtn.querySelector('svg')).toHaveAttribute('data-icon', 'lock');
      expect(publicBtn.querySelector('svg')).toHaveAttribute('data-icon', 'lockOpen');
      // rv-app #4: the open lock is a different drawing (shackle swung out), not the closed one.
      expect(publicBtn.querySelector('svg')!.innerHTML).not.toBe(
        privateBtn.querySelector('svg')!.innerHTML,
      );
      expect(publicBtn.querySelector('svg path')).toHaveAttribute(
        'd',
        'M12 11V5.8a3.5 3.5 0 0 0-7 0v2.4',
      );
      const joinBtn = screen.getByRole('button', { name: join });
      expect(joinBtn).toHaveClass('secondary');
      expect(joinBtn.querySelector('svg')).toHaveAttribute('data-icon', 'lock');
      for (const svg of document.querySelectorAll('.duo-hub button svg'))
        expect(svg).toHaveAttribute('aria-hidden', 'true');
      expect(screen.queryByRole('group', { name: pics })).toBeNull();
      expect(screen.queryByRole('group', { name: cards })).toBeNull();
      expect(screen.queryAllByRole('radio')).toEqual([]);
      const order = [
        group,
        screen.getByRole('region', { name: list }),
        joinBtn,
        document.querySelector('.duo-points-note')!,
      ];
      for (let i = 1; i < order.length; i++)
        expect(
          order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      wait(700);
      tap(privateBtn);
      tap(publicBtn);
      tap(joinBtn);
      expect(p.onCreate.mock.calls).toEqual([[false], [true]]);
      expect(p.onJoin).toHaveBeenCalledTimes(1);
    },
  );
  test('Private and Public: the second tap of a double tap and taps in the first 600 ms do nothing; keyboard works', () => {
    const { p } = hub();
    tap(screen.getByRole('button', { name: 'Public' })); // the rest of the tap that opened the hub
    tap(screen.getByRole('button', { name: 'Private' }), 2);
    expect(p.onCreate).not.toHaveBeenCalled();
    tap(screen.getByRole('button', { name: 'Public' }), 0);
    expect(p.onCreate.mock.calls).toEqual([[true]]);
  });
  test('the code screen of a public game says it is in the list; a private one does not', () => {
    const { update } = hub('en', { screen: { kind: 'code' }, code: '3061', publicGame: true });
    expect(document.querySelector('.duo-code')).toHaveTextContent(
      'Your game is in the list of public games.',
    );
    expect(document.querySelector('.duo-code')).toHaveTextContent(
      'Tell your friends this code. They tap Join private game and type it.',
    );
    update({ publicGame: false });
    expect(document.querySelector('.duo-code')).not.toHaveTextContent('public games');
    update({ t: copy.sk, publicGame: true });
    expect(document.querySelector('.duo-code')).toHaveTextContent(
      'Tvoja hra je v zozname verejných hier.',
    );
    expect(document.querySelector('.duo-code')).toHaveTextContent(
      'Povedz kamarátom tento kód. Ťuknú na Pripojiť sa k súkromnej hre a napíšu ho.',
    );
  });
});

describe('public games list (AC 3, 9, 11)', () => {
  test('row names: the 4 code pictures, the size and the cards (EN/SK, Slovak plural)', () => {
    expect(gameName(copy.en, G('3701', 10))).toBe(
      'Join game 3 frog, 7 owl, 0 cat, 1 dog. 10 pictures, Classic cards, 1 of 4 players',
    );
    expect(gameName(copy.sk, G('3701', 10))).toBe(
      'Pripojiť sa k hre 3 žaba, 7 sova, 0 mačka, 1 pes. 10 obrázkov, klasické karty, 1 zo 4 hráčov',
    );
    expect(gameName(copy.sk, G('0000', 6))).toContain('. 6 obrázkov,');
    expect(gameName(copy.sk, G('0000', 15))).toContain('. 15 obrázkov,');
    expect(gameName(copy.en, G('0000', 6, 'pokemon'))).toContain('6 pictures, Pokémon cards');
    // The cards words are the Cards choice's set names.
    for (const lang of ['en', 'sk'] as const)
      for (const set of ['classic', 'pokemon'] as const)
        expect(copy[lang].duo.listCards[set].toLowerCase()).toContain(
          copy[lang].pexeso.setNames[set].toLowerCase(),
        );
  });
  test('rows show the tiles, the size and the card back; one button each, in server order', () => {
    hub('en', { lobby: open(G('3701', 10), G('5555', 6, 'pokemon')) });
    expect(rows().map((r) => r.getAttribute('data-code'))).toEqual(['3701', '5555']);
    const [first, second] = rows();
    expect(first.querySelectorAll('.duo-public-tile')).toHaveLength(4);
    expect(first.querySelector('.duo-public-size')).toHaveTextContent('10 pictures');
    expect(first.querySelector('.duo-public-back')).toHaveAttribute('data-set', 'classic');
    expect(second.querySelector('.duo-public-back')).toHaveAttribute('data-set', 'pokemon');
    for (const r of rows()) expect(r.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });
  test.each([
    ['en', 0, 'No public games are waiting. Start one!'],
    ['en', 1, '1 game waiting'],
    ['en', 2, '2 games waiting'],
    ['en', 5, '5 games waiting'],
    ['sk', 0, 'Žiadna verejná hra nečaká. Začni ju!'],
    ['sk', 1, 'Čaká 1 hra'],
    ['sk', 2, 'Čakajú 2 hry'],
    ['sk', 4, 'Čakajú 4 hry'],
    ['sk', 5, 'Čaká 5 hier'],
  ] as const)(
    '%s status with %i games: "%s" (polite live region, not on the rows)',
    (lang, n, text) => {
      const games = Array.from({ length: n }, (_, i) => G(String(1000 + i)));
      expect(statusText(copy[lang], open(...games), false)).toBe(text);
      hub(lang, { lobby: open(...games) });
      const status = document.querySelector('.duo-public-status')!;
      expect(status).toHaveAttribute('role', 'status');
      expect(status).toHaveAttribute('aria-live', 'polite');
      expect(status).toHaveTextContent(text);
      for (const r of rows()) expect(r).not.toHaveAttribute('aria-live');
    },
  );
  test('connecting: nothing first, "Loading public games…" after 400 ms; unavailable: the message, Start and Join private still work', () => {
    const { p, update } = hub('en', { lobby: { status: 'connecting', games: [] } });
    const status = () => document.querySelector('.duo-public-status')!;
    expect(status()).toHaveTextContent(/^$/);
    wait(LOBBY_LOADING_DELAY_MS - 50);
    expect(status()).toHaveTextContent(/^$/);
    wait(60);
    expect(status()).toHaveTextContent('Loading public games…');
    update({ lobby: { status: 'unavailable', games: [] } });
    expect(status()).toHaveTextContent('Public games can’t be shown right now.');
    expect(rows()).toHaveLength(0);
    wait(300);
    tap(screen.getByRole('button', { name: 'Private' }));
    tap(screen.getByRole('button', { name: 'Join private game' }));
    expect(p.onCreate).toHaveBeenCalledWith(false);
    expect(p.onJoin).toHaveBeenCalled();
    expect(statusText(copy.sk, { status: 'connecting', games: [] }, true)).toBe(
      'Načítavam verejné hry…',
    );
    expect(statusText(copy.sk, { status: 'unavailable', games: [] }, false)).toBe(
      'Verejné hry sa teraz nedajú zobraziť.',
    );
  });
  test('a row tap joins its code once; double taps, taps in the first 600 ms and on a row that just moved are ignored; keyboard always works', () => {
    const { p, update } = hub('en', { lobby: open(G('1111'), G('2222'), G('3333')) });
    tap(rows()[1]); // the list just appeared
    expect(p.onJoinListed).not.toHaveBeenCalled();
    wait(700);
    tap(rows()[1], 2);
    expect(p.onJoinListed).not.toHaveBeenCalled();
    // 1111 leaves: 2222 and 3333 move up under the finger.
    update({ lobby: open(G('2222'), G('3333')) });
    tap(rows()[0]);
    expect(p.onJoinListed).not.toHaveBeenCalled();
    wait(310);
    tap(rows()[0]);
    expect(p.onJoinListed.mock.calls).toEqual([['2222']]);
    tap(rows()[1], 0); // one join per hub: the screen is changing
    expect(p.onJoinListed).toHaveBeenCalledTimes(1);
  });
  test('keyboard (detail 0) joins at once, also right after the list appeared', () => {
    const { p } = hub('sk', { lobby: open(G('4321')) });
    tap(rows()[0], 0);
    expect(p.onJoinListed.mock.calls).toEqual([['4321']]);
  });
});

describe('compact button and window (AC 6, 11)', () => {
  test.each([
    ['en', 0, 'Public games, none waiting'],
    ['en', 1, 'Public games, 1 waiting'],
    ['en', 3, 'Public games, 3 waiting'],
    ['sk', 0, 'Verejné hry, žiadna nečaká'],
    ['sk', 1, 'Verejné hry, čaká 1'],
    ['sk', 3, 'Verejné hry, čakajú 3'],
    ['sk', 5, 'Verejné hry, čaká 5'],
  ] as const)('%s, %i games: the button is "%s" with the visible count', (lang, n, name) => {
    expect(compactName(copy[lang], n)).toBe(name);
    shortLandscape = true;
    hub(lang, { lobby: open(...Array.from({ length: n }, (_, i) => G(String(2000 + i)))) });
    const button = screen.getByRole('button', { name });
    expect(button).toHaveTextContent(`${copy[lang].duo.publicTitle}${n}`);
    expect(button.querySelector('.duo-public-badge')).toHaveTextContent(String(n));
    expect(button.querySelector('svg')).toHaveAttribute('data-icon', 'list');
    expect(rows()).toHaveLength(0);
    expect(screen.queryByRole('region', { name: copy[lang].duo.publicTitle })).toBeNull();
  });
  test('opens the list in a window (also with 0 games); X and Escape close it, focus back on the button; the window stays live', () => {
    shortLandscape = true;
    const { update } = hub('en', { lobby: open() });
    wait(700);
    const opener = screen.getByRole('button', { name: 'Public games, none waiting' });
    tap(opener);
    const dialog = screen.getByRole('dialog', { name: 'Public games' });
    expect(dialog).toHaveTextContent('No public games are waiting. Start one!');
    wait(700);
    tap(within(dialog).getByRole('button', { name: 'Close public games' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
    // rv-app #1: a pointer × close swallows taps for a moment (the rest of a double tap).
    tap(opener);
    expect(screen.queryByRole('dialog')).toBeNull();
    wait(700);
    tap(opener);
    update({ lobby: open(G('1234'), G('5678')) });
    expect(
      within(screen.getByRole('dialog')).getAllByRole('button', { name: /^Join game/ }),
    ).toHaveLength(2);
    update({ lobby: open(G('5678')) });
    expect(
      within(screen.getByRole('dialog')).getAllByRole('button', { name: /^Join game/ }),
    ).toHaveLength(1);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Public games, 1 waiting' })).toHaveFocus();
  });
  test('one open per tap; the second tap of a double tap presses nothing in the window', () => {
    shortLandscape = true;
    hub('en', { lobby: open(G('1234')) });
    wait(700);
    const opener = screen.getByRole('button', { name: 'Public games, 1 waiting' });
    tap(opener);
    tap(opener, 2);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    const dialog = screen.getByRole('dialog');
    tap(within(dialog).getByRole('button', { name: 'Close public games' }), 2);
    tap(within(dialog).getByRole('button', { name: 'Close public games' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
  test('a tap outside closes it (not in its first 600 ms, not a second tap); browser Back closes it; focus back on the button', () => {
    shortLandscape = true;
    hub('en', { lobby: open(G('1234')) });
    wait(700);
    const opener = screen.getByRole('button', { name: 'Public games, 1 waiting' });
    const shadeTap = (detail = 1) => {
      const shade = document.querySelector('.hint-backdrop')!;
      fireEvent.pointerDown(shade);
      fireEvent.pointerUp(shade);
      fireEvent.click(shade, { detail });
    };
    tap(opener);
    shadeTap(); // the rest of the opening tap
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    wait(700);
    shadeTap(2);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    shadeTap();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
    wait(700);
    tap(opener);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => void closeTopWindow());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });
  test('keyboard: the window holds × then the rows in list order, × focused; Enter on a row joins at once', () => {
    shortLandscape = true;
    hub('en', { lobby: open(G('1111'), G('2222')) });
    wait(700);
    fireEvent.click(screen.getByRole('button', { name: 'Public games, 2 waiting' }), { detail: 0 });
    const dialog = screen.getByRole('dialog', { name: 'Public games' });
    const buttons = within(dialog).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Close public games',
      gameName(copy.en, G('1111')),
      gameName(copy.en, G('2222')),
    ]);
    expect(buttons[0]).toHaveFocus();
    fireEvent.click(buttons[2], { detail: 0 }); // keyboard: at once
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  test('growing to inline (rotation) closes the window; the list stays on the page', () => {
    shortLandscape = true;
    const { update } = hub('en', { lobby: open(G('1111')) });
    wait(700);
    tap(screen.getByRole('button', { name: 'Public games, 1 waiting' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    shortLandscape = false;
    act(() => void window.dispatchEvent(new Event('resize')));
    act(() => vi.advanceTimersByTime(50));
    update({});
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('region', { name: 'Public games' })).toBeInTheDocument();
    expect(rows()).toHaveLength(1);
    // rv-app #6: the opener left with compact mode; focus goes to the list's heading, not body.
    const heading = screen.getByRole('heading', { name: 'Public games' });
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(heading).toHaveFocus();
  });
  test('a row in the window closes it and joins', () => {
    shortLandscape = true;
    const { p } = hub('sk', { lobby: open(G('3701')) });
    wait(700);
    tap(screen.getByRole('button', { name: 'Verejné hry, čaká 1' }));
    wait(700);
    tap(
      within(screen.getByRole('dialog', { name: 'Verejné hry' })).getByRole('button', {
        name: /^Pripojiť sa k hre 3 žaba, 7 sova, 0 mačka, 1 pes\./,
      }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(p.onJoinListed.mock.calls).toEqual([['3701']]);
  });
});

describe('listed join outcomes (choice 6)', () => {
  test.each(['full', 'no-game'] as const)(
    '%s after a listed join: "Choose another game" goes to the hub; after the keypad "Type the code again"',
    (message) => {
      const { p, update } = hub('en', { screen: { kind: 'message', message }, listedJoin: true });
      wait(700);
      tap(screen.getByRole('button', { name: 'Choose another game' }));
      expect(p.onHub).toHaveBeenCalledTimes(1);
      update({ listedJoin: false, shownAt: 2 });
      expect(screen.queryByRole('button', { name: 'Choose another game' })).toBeNull();
      wait(700);
      tap(screen.getByRole('button', { name: 'Type the code again' }));
      expect(p.onRetry).toHaveBeenCalledTimes(1);
      update({ t: copy.sk, listedJoin: true, shownAt: 3 });
      expect(screen.getByRole('button', { name: 'Vyber si inú hru' })).toBeInTheDocument();
    },
  );
});

describe('SCRUM-434: the player count in a row', () => {
  const withPlayers = (code: string, players: 1 | 2 | 3) => ({ ...G(code), players }) as LobbyGame;
  test.each([
    ['en', 1, ', 1 of 4 players'],
    ['en', 2, ', 2 of 4 players'],
    ['en', 3, ', 3 of 4 players'],
    ['sk', 1, ', 1 zo 4 hráčov'],
    ['sk', 2, ', 2 zo 4 hráčov'],
    ['sk', 3, ', 3 zo 4 hráčov'],
  ] as const)('%s %i players: the spoken name ends with the count', (lang, n, end) => {
    const name = gameName(copy[lang], withPlayers('3701', n));
    expect(name.endsWith(end)).toBe(true);
    expect(name.startsWith(lang === 'en' ? 'Join game 3 frog' : 'Pripojiť sa k hre 3 žaba')).toBe(
      true,
    );
  });
  test('the row shows a small bear and "2/4" (hidden: the name says it)', () => {
    hub('en', { lobby: open(withPlayers('3701', 2)) });
    const row = rows()[0];
    const count = row.querySelector('.duo-public-players')!;
    expect(count.textContent).toBe('2/4');
    expect(count.getAttribute('aria-hidden')).toBe('true');
    expect(count.querySelector('.bear-icon')).toBeTruthy();
    expect(row.getAttribute('aria-label')).toContain(', 2 of 4 players');
  });
});

describe('SCRUM-448: game choice, race create screen and race rows', () => {
  test('the game list offers Pexeso and Trail race (icon, name, detail); Trail race opens its screen', () => {
    const { p } = hub('en', { screen: { kind: 'games' } });
    const list = screen.getByRole('list', { name: 'Games with friends' });
    const race = within(list).getByRole('button', { name: 'Trail race' });
    expect(race).toHaveAccessibleDescription('Everyone draws the same trail against the clock');
    expect(race.querySelector('.race-icon .race-stopwatch')).not.toBeNull();
    wait(700);
    tap(race);
    expect(p.onRace).toHaveBeenCalledOnce();
  });
  test('SK: Preteky na cestičke', () => {
    hub('sk', { screen: { kind: 'games' } });
    expect(screen.getByRole('button', { name: 'Preteky na cestičke' })).toBeInTheDocument();
  });
  test('race create screen: Private/Public, Join and the one public list, no pictures or cards', () => {
    const race = {
      code: '1234',
      game: 'trail' as const,
      settings: { level: 12 as const },
      players: 1 as const,
    };
    const { p } = hub('en', {
      game: 'trail',
      lobby: { status: 'open', games: [G('5678'), race] },
    });
    expect(document.querySelector('.duo-screen .eyebrow')).toHaveTextContent(
      'Trail race with friends',
    );
    expect(screen.queryByRole('group', { name: 'Pictures' })).toBeNull();
    expect(screen.queryAllByRole('radio')).toEqual([]);
    expect(screen.getByRole('button', { name: 'Join private game' })).toBeInTheDocument();
    const row = screen.getByRole('button', { name: /Trail race, level 4/ });
    expect(row).toHaveAttribute('data-game', 'trail');
    expect(row.querySelector('.duo-public-size')).toHaveTextContent('L4');
    expect(row.querySelector('.race-icon')).not.toBeNull();
    expect(screen.getByRole('button', { name: /10 pictures, Classic cards/ })).toBeInTheDocument();
    wait(700);
    tap(screen.getByRole('button', { name: 'Public' }));
    expect(p.onCreate).toHaveBeenCalledWith(true);
  });
});
