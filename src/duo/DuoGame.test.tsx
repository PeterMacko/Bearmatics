import { cleanup, render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { PexesoSnapshot, RoomEvent, Seat, SeatView } from '../../shared/roomsProtocol';

type RoomSnapshot = PexesoSnapshot;
import { copy, type Copy } from '../i18n';
import DuoGameView, { newsText, turnText } from './DuoGameView';
import type { DuoNews } from './useDuoState';

// SCRUM-439: the game screen with friends (2-4 players): the bear row in seat order with the
// pairs and the turn glow, the spoken names, the turn line, the colour-name messages and the
// found cards' names; no "friend"/"two" wording left.

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const en = copy.en;
const sk = copy.sk;

const seat = (n: Seat, o: Partial<SeatView> = {}): SeatView => ({
  seat: n,
  look: null,
  presence: 'here',
  pairs: 0,
  ready: true,
  race: null,
  ...o,
});
const room = (o: Partial<RoomSnapshot> = {}): RoomSnapshot => ({
  game: 'pexeso',
  code: '3061',
  settings: { size: 6, set: 'classic' },
  phase: 'playing',
  you: 1,
  seats: [seat(1), seat(2), seat(3), seat(4)],
  board: Array.from({ length: 12 }, () => null),
  open: [],
  closing: false,
  turn: 1,
  result: null,
  ...o,
});
const view = (
  t: Copy,
  r: RoomSnapshot,
  news: DuoNews | null = null,
  conn: 'open' | 'reconnecting' = 'open',
) => (
  <DuoGameView
    t={t}
    room={r}
    news={news}
    conn={conn}
    headingRef={createRef<HTMLHeadingElement>()}
    onFlip={() => {}}
  />
);
const frames = () => [...document.querySelectorAll<HTMLElement>('.duo-bears .seat-place')];
const names = () => frames().map((f) => f.getAttribute('aria-label'));
const news = (ev: Record<string, unknown>, picture?: string): DuoNews => ({
  seq: 1,
  ev: ev as RoomEvent,
  ...(picture && { picture }),
});

describe('the bear row', () => {
  test('one bear per taken seat in seat order; pairs under each; names with pairs, on turn, away, left', () => {
    const r = room({
      turn: 2,
      seats: [
        seat(1, { pairs: 3 }),
        seat(2, { pairs: 1 }),
        seat(3, { pairs: 0, presence: 'away' }),
        seat(4, { pairs: 2, presence: 'left' }),
      ],
    });
    render(view(en, r));
    expect(frames().map((f) => f.dataset.seat)).toEqual(['1', '2', '3', '4']);
    expect(names()).toEqual([
      'You, red player, 3 pairs',
      'Blue player, 1 pair, on turn',
      'Yellow player, 0 pairs, away',
      'Green player, 2 pairs, left',
    ]);
    expect([...document.querySelectorAll('.duo-bear-pairs')].map((e) => e.textContent)).toEqual([
      '3',
      '1',
      '0',
      '2',
    ]);
    // Away: ⏳; left: the word under the frame.
    expect(frames()[2].querySelector('.seat-bear-wait')).not.toBeNull();
    expect(frames()[3].querySelector('.seat-bear-note')).toHaveTextContent('left');
    // The row is a list of players (each frame one spoken name).
    expect(screen.getByRole('list', { name: 'Players' })).toBeInTheDocument();
  });
  test('2 and 3 players: only the taken seats', () => {
    render(view(en, room({ seats: [seat(1), seat(2)] })));
    expect(frames().map((f) => f.dataset.seat)).toEqual(['1', '2']);
    cleanup();
    render(view(en, room({ you: 3, seats: [seat(1), seat(2), seat(3)] })));
    expect(frames().map((f) => f.dataset.seat)).toEqual(['1', '2', '3']);
    expect(names()[2]).toBe('You, yellow player, 0 pairs');
  });
  test('Slovak: pairs 0, 1, 2, 5 (dvojíc, dvojica, dvojice, dvojíc); "Ty", "na ťahu", "preč", "odišiel"', () => {
    const r = room({
      turn: 1,
      seats: [
        seat(1, { pairs: 0 }),
        seat(2, { pairs: 1 }),
        seat(3, { pairs: 2, presence: 'away' }),
        seat(4, { pairs: 5, presence: 'left' }),
      ],
    });
    render(view(sk, r));
    expect(names()).toEqual([
      'Ty, červený hráč, 0 dvojíc, na ťahu',
      'Modrý hráč, 1 dvojica',
      'Žltý hráč, 2 dvojice, preč',
      'Zelený hráč, 5 dvojíc, odišiel',
    ]);
  });
  test('the glow (data-turn) follows the turn on a re-render, on one frame only; never on the end', () => {
    const r = room({ turn: 2 });
    const { rerender } = render(view(en, r));
    const glowing = () =>
      frames()
        .filter((f) => f.dataset.turn)
        .map((f) => f.dataset.seat);
    expect(glowing()).toEqual(['2']);
    rerender(view(en, { ...r, turn: 3 }));
    expect(glowing()).toEqual(['3']);
    expect(names()[2]).toBe('Yellow player, 0 pairs, on turn');
    expect(names()[1]).toBe('Blue player, 0 pairs');
    rerender(view(en, { ...r, turn: 1 }));
    expect(glowing()).toEqual(['1']);
    rerender(view(en, { ...r, turn: 1, phase: 'ended' }));
    expect(glowing()).toEqual([]);
  });
  test('only my frame holds the word You / Ty (whatever my seat)', () => {
    for (const you of [1, 2, 3, 4] as Seat[])
      for (const t of [en, sk]) {
        render(view(t, room({ you })));
        const words = [...document.querySelectorAll('.duo-bears .seat-bear-you')];
        expect(words).toHaveLength(1);
        expect(words[0]).toHaveTextContent(t.duo.you);
        expect(words[0].closest<HTMLElement>('.seat-place')!.dataset.seat).toBe(String(you));
        expect(words[0].closest('.seat-bear')).not.toBeNull();
        cleanup();
      }
  });
});

describe('the turn line', () => {
  test('my turn: "Your turn"; someone else’s: "Blue player is playing" / "Hrá modrý hráč"', () => {
    expect(turnText(en, room({ turn: 1 }))).toBe('Your turn');
    expect(turnText(en, room({ turn: 2 }))).toBe('Blue player is playing');
    expect(turnText(en, room({ turn: 4 }))).toBe('Green player is playing');
    expect(turnText(sk, room({ turn: 1 }))).toBe('Hráš ty');
    expect(turnText(sk, room({ turn: 2 }))).toBe('Hrá modrý hráč');
    expect(turnText(sk, room({ turn: 3 }))).toBe('Hrá žltý hráč');
    render(view(en, room({ turn: 3 })));
    expect(document.querySelector('.duo-turn')).toHaveTextContent('Yellow player is playing');
  });
});

// SCRUM-453 (owner review 2, Peter): "move the 'who is playing' text to the next line and centre
// both. Can we have some animation when the turn passes?"
describe('the turn line on its own line, the turn marker and the fade', () => {
  const css = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '../styles/duo.css'),
    'utf8',
  );
  const reduced = (on: boolean) =>
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: on && query.includes('reduce'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  const line = () => document.querySelector<HTMLElement>('.duo-turn')!;
  const marker = () => document.querySelector<HTMLElement>('.duo-turn-marker');
  const ev = (seq: number, e: Record<string, unknown>): DuoNews => ({ seq, ev: e as RoomEvent });

  test('the turn line is its own element right after the bear row (not inside it); the status is a centred column', () => {
    render(view(en, room({ turn: 2 })));
    const row = document.querySelector('.duo-bears')!;
    expect(row.nextElementSibling).toBe(line());
    expect(row.contains(line())).toBe(false);
    const status = css.match(/\n\.duo-status \{[^}]*\}/)?.[0] ?? '';
    expect(status).toMatch(/flex-direction: column/);
    expect(status).toMatch(/align-items: center/);
    // The left alignment of the first owner round is gone.
    expect(css).not.toMatch(/\.duo-status \{\s*justify-content: flex-start/);
  });
  test('Pexeso places are as wide as the widest pairs (the room size), so the pairs never move a bear', () => {
    render(view(en, room({ turn: 2, settings: { size: 10, set: 'classic' } })));
    const places = [...document.querySelectorAll<HTMLElement>('.duo-bears > li')];
    expect(places.map((p) => p.dataset.widest)).toEqual(['10', '10', '10', '10']);
  });
  test('a live turn pass ("turn" news): the marker slides to the new frame and the turn line fades from the old words (data-was)', () => {
    reduced(false);
    const r = room({ turn: 2 });
    const { rerender } = render(view(en, r, ev(1, { k: 'flip', i: 0, seat: 2 })));
    expect(marker()?.closest<HTMLElement>('.duo-bear')?.dataset.seat).toBe('2');
    expect(marker()?.hasAttribute('data-slide')).toBe(false);
    expect(line().hasAttribute('data-was')).toBe(false);
    rerender(view(en, { ...r, turn: 1 }, ev(2, { k: 'turn', seat: 1 })));
    expect(marker()?.closest<HTMLElement>('.duo-bear')?.dataset.seat).toBe('1');
    expect(marker()?.hasAttribute('data-slide')).toBe(true);
    expect(line()).toHaveTextContent('Your turn');
    expect(line().dataset.was).toBe('Blue player is playing');
    // The old words are no text of the line (screen readers and tests read the new ones).
    expect(line().textContent).toBe('Your turn');
  });
  test('a player leaving passes the turn live too ("left" news)', () => {
    reduced(false);
    const r = room({ turn: 2 });
    const { rerender } = render(view(en, r, ev(1, { k: 'flip', i: 0, seat: 2 })));
    rerender(view(en, { ...r, turn: 3 }, ev(2, { k: 'left', seat: 2 })));
    expect(marker()?.hasAttribute('data-slide')).toBe(true);
  });
  test('no slide or fade: the first render, a reconnect (new turn, no new event), a language change, reduced motion', () => {
    reduced(false);
    const r = room({ turn: 2 });
    const turn = ev(5, { k: 'turn', seat: 2 });
    const { rerender } = render(view(en, r, turn));
    expect(marker()?.hasAttribute('data-slide')).toBe(false);
    expect(line().hasAttribute('data-was')).toBe(false);
    // Reconnecting, then the reconnect snapshot with another turn and the same old news.
    rerender(view(en, r, turn, 'reconnecting'));
    rerender(view(en, { ...r, turn: 3 }, turn, 'open'));
    expect(marker()?.closest<HTMLElement>('.duo-bear')?.dataset.seat).toBe('3');
    expect(marker()?.hasAttribute('data-slide')).toBe(false);
    expect(line().hasAttribute('data-was')).toBe(false);
    // Language change.
    rerender(view(sk, { ...r, turn: 3 }, turn));
    expect(marker()?.hasAttribute('data-slide')).toBe(false);
    expect(line().hasAttribute('data-was')).toBe(false);
    cleanup();
    reduced(true);
    const again = render(view(en, r, ev(1, { k: 'flip', i: 0, seat: 2 })));
    again.rerender(view(en, { ...r, turn: 1 }, ev(2, { k: 'turn', seat: 1 })));
    expect(marker()?.closest<HTMLElement>('.duo-bear')?.dataset.seat).toBe('1');
    expect(marker()?.hasAttribute('data-slide')).toBe(false);
    expect(line().hasAttribute('data-was')).toBe(false);
  });
  test('reduced motion in CSS too: no fade of the turn line', () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{[^@]*\.duo-turn\[data-was\]/);
  });
});

describe('messages (polite, one at a time)', () => {
  const r = room({ turn: 2 });
  test('English: mine say "You…", the others’ use the colour name', () => {
    const m = (ev: Record<string, unknown>, o: Partial<RoomSnapshot> = {}, pic?: string) =>
      newsText(en, { ...r, ...o }, news(ev, pic));
    expect(m({ k: 'pair', seat: 1 }, {}, 'apple')).toBe('You found a pair: apple. Play again!');
    expect(m({ k: 'pair', seat: 2 }, {}, 'apple')).toBe('Blue player found a pair: apple.');
    expect(m({ k: 'miss', seat: 1 })).toBe('Not a pair.');
    expect(m({ k: 'miss', seat: 3 })).toBe('Yellow player did not find a pair.');
    expect(m({ k: 'away', seat: 2 }, { turn: 3 })).toBe(
      'Blue player is away. Their turns are skipped.',
    );
    // The away player had the turn and it is mine now (one message: no own turn event).
    expect(m({ k: 'away', seat: 2 }, { turn: 1 })).toBe(
      'Blue player is away. Their turns are skipped. Your turn.',
    );
    expect(m({ k: 'back', seat: 2 })).toBe('Blue player is back.');
    expect(m({ k: 'left', seat: 4 }, { turn: 3 })).toBe('Green player left.');
    expect(m({ k: 'start' }, { turn: 1 })).toBe('The game starts. You begin.');
    expect(m({ k: 'start' }, { you: 2, turn: 1 })).toBe('The game starts. Red player begins.');
    expect(m({ k: 'turn', seat: 1 }, { turn: 1 })).toBe('Your turn');
    expect(m({ k: 'turn', seat: 3 }, { turn: 3 })).toBe('Yellow player is playing');
    // My own seat's presence events and flips: nothing to say.
    expect(m({ k: 'back', seat: 1 })).toBe('');
    expect(m({ k: 'flip', i: 3, seat: 2 })).toBe('');
    expect(newsText(en, r, null)).toBe('');
  });
  test('Slovak', () => {
    const m = (ev: Record<string, unknown>, o: Partial<RoomSnapshot> = {}, pic?: string) =>
      newsText(sk, { ...r, ...o }, news(ev, pic));
    expect(m({ k: 'pair', seat: 1 }, {}, 'apple')).toBe('Máš dvojicu: jablko. Hráš znova!');
    expect(m({ k: 'pair', seat: 2 }, {}, 'apple')).toBe('Modrý hráč má dvojicu: jablko.');
    expect(m({ k: 'miss', seat: 1 })).toBe('Nie je to dvojica.');
    expect(m({ k: 'miss', seat: 2 })).toBe('Modrý hráč nemá dvojicu.');
    expect(m({ k: 'away', seat: 2 }, { turn: 3 })).toBe(
      'Modrý hráč je preč. Jeho ťahy preskočíme.',
    );
    expect(m({ k: 'back', seat: 2 })).toBe('Modrý hráč je späť.');
    expect(m({ k: 'left', seat: 2 }, { turn: 3 })).toBe('Modrý hráč odišiel.');
    expect(m({ k: 'start' }, { you: 2, turn: 1 })).toBe('Hra začína. Začína červený hráč.');
    expect(m({ k: 'start' }, { turn: 1 })).toBe('Hra začína. Začínaš ty.');
  });
  test('the message shows in the polite status line of the board', () => {
    render(view(en, room({ turn: 2 }), news({ k: 'miss', seat: 3 })));
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Yellow player did not find a pair.');
  });
});

describe('found cards', () => {
  test('name the finder: "found by you" / "found by Blue player" / "dvojica modrého hráča"; the seat mark', () => {
    const board = room().board.slice();
    board[0] = { p: 'apple', found: true, by: 1 };
    board[1] = { p: 'apple', found: true, by: 1 };
    board[2] = { p: 'ball', found: true, by: 2 };
    board[3] = { p: 'ball', found: true, by: 2 };
    board[4] = { p: 'car', found: true, by: 4 };
    board[5] = { p: 'car', found: true, by: 4 };
    const r = room({ board });
    render(view(en, r));
    const cards = within(screen.getByRole('group', { name: 'Cards' })).getAllByRole('button');
    expect(cards[0]).toHaveAccessibleName('apple, found by you');
    expect(cards[2]).toHaveAccessibleName('ball, found by Blue player');
    expect(cards[4]).toHaveAccessibleName('car, found by Green player');
    expect(cards[4]).toHaveAttribute('data-by', '4');
    expect(cards[4].querySelector('.duo-mark[data-shape="star"]')).not.toBeNull();
    cleanup();
    render(view(sk, r));
    const kart = within(screen.getByRole('group', { name: 'Karty' })).getAllByRole('button');
    expect(kart[0]).toHaveAccessibleName('jablko, tvoja dvojica');
    expect(kart[2]).toHaveAccessibleName('lopta, dvojica modrého hráča');
  });
});

describe('no "friend" / "for two" wording left (AC 13)', () => {
  const strings = (o: unknown, path = ''): [string, string][] =>
    typeof o === 'string'
      ? [[path, o]]
      : Array.isArray(o)
        ? o.flatMap((v, i) => strings(v, `${path}.${i}`))
        : o && typeof o === 'object'
          ? Object.entries(o).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k))
          : [];
  test('the game screens never show it (4 players, every state)', () => {
    for (const t of [en, sk]) {
      const board = room().board.slice();
      board[0] = { p: 'apple', found: true, by: 2 };
      board[1] = { p: 'apple', found: true, by: 2 };
      render(
        view(
          t,
          room({
            board,
            turn: 2,
            seats: [seat(1), seat(2), seat(3, { presence: 'away' }), seat(4, { presence: 'left' })],
          }),
          news({ k: 'pair', seat: 2 }, 'apple'),
        ),
      );
      const text = [
        document.body.textContent,
        ...[...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')),
      ].join(' ');
      expect(text).not.toMatch(/friend|kamarát|\btwo\b|dvoch/i);
      cleanup();
    }
  });
  test('the duo copy: only the listed survivors (plural "friends" texts, the approved Start hint, the About key)', () => {
    const hits = (t: Copy) =>
      strings(t.duo)
        .filter(([, s]) => /friend|kamarát|\btwo\b|dvoch/i.test(s))
        .map(([k]) => k)
        .sort();
    // Plural (size-neutral): gamesTitle, gamesDetail, gamesIntro, eyebrow, hubTitle, codeIntro,
    // offlineTitle. startHint: the approved text ("at least one friend"). (The unused `friend`
    // key is gone since the docs no longer read it.)
    const both = [
      'codeIntro',
      'eyebrow',
      'gamesDetail',
      'gamesIntro',
      'gamesTitle',
      'hubTitle',
      'offlineTitle',
      // SCRUM-448: "Trail race with friends" (plural).
      'race.eyebrow',
      'startHint',
    ];
    expect(hits(en)).toEqual(both);
    // SK offlineText "bez kamaráta" (Peter reviewed it, SCRUM-438 kept it).
    expect(hits(sk)).toEqual([...both, 'offlineText'].sort());
    expect(
      strings(en.duo).filter(([, s]) => /friend’s|your friend\b|\bfor two\b|\ba friend\b/i.test(s)),
    ).toEqual([]);
  });
});
