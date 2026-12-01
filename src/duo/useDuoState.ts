// SCRUM-372/373: Pexeso with a friend, as App runs it. Two hooks like the single-player game:
// useDuoState holds the room connection, the screen and the game's progress for the shell (it
// sits where the other games' states sit in App); useDuoLesson builds the lesson screen and
// starts a points run for every new board (it needs the lesson run and sounds that come later).
// The rooms server owns the rules (turns, pairs, 1.5 s close, Play again); this file only shows
// its snapshots and sends taps. Nothing about the child is sent: a random tab id and the code.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RoomEvent, RoomSize, RoomSnapshot, Seat } from '../../shared/roomsProtocol';
import { ROOM_CODE_RE } from '../../shared/roomsProtocol';
import type { RunningLesson } from '../lesson/types';
import type { PexesoLevel } from '../logic/pexeso';
import {
  createRoomClient,
  type ConnectionStatus,
  type RoomClient,
  type RoomClientEvent,
} from '../rooms/roomClient';
import { roomsUrl, tabId } from '../rooms/roomsUrl';
import type { LessonProgress } from '../session';

/** The room code of the game this tab is in (a reload comes back to it; cleared on leave/end). */
export const DUO_ROOM_KEY = 'bearmatics-rooms-room';
/** No answer from the rooms server this long after Start/Join: "doesn't work right now". */
export const DUO_GIVE_UP_MS = 8000;

/** The child-friendly message screens. */
export type DuoMessage = 'no-game' | 'full' | 'slow-down' | 'left' | 'offline';

export type DuoScreen =
  /** "Games for two" from the home screen: the list of 2-player games (today Pexeso). */
  | Readonly<{ kind: 'games' }>
  /** Start a game (with the picture count) or Join a game. */
  | Readonly<{ kind: 'hub' }>
  /** Start: the code (when it arrived) while waiting for the friend. */
  | Readonly<{ kind: 'code' }>
  /** Join: the keypad; `joining` once 4 digits were typed. */
  | Readonly<{ kind: 'join'; digits: string; joining: boolean }>
  /** After a page reload, until the room answers. */
  | Readonly<{ kind: 'rejoin' }>
  | Readonly<{ kind: 'message'; message: DuoMessage }>
  /** The board or the end screen (a lesson for the shell). */
  | Readonly<{ kind: 'game' }>;

/** What the last move was, for the polite message and the sounds. */
export type DuoNews = Readonly<{
  seq: number;
  ev: RoomEvent;
  /** The picture of a pair just found. */
  picture?: string;
}>;

/** Pexeso level (as the Logic menu shows it) for a board size (Play alone). */
export const levelOfSize = (size: RoomSize): PexesoLevel => (size === 6 ? 6 : size === 10 ? 7 : 8);

export type ClientFactory = () => RoomClient;
const browserClient: ClientFactory = () =>
  createRoomClient({ url: roomsUrl(window.location), tab: tabId() });

function storage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}
const storeCode = (code: string | null) => {
  try {
    if (code) storage()?.setItem(DUO_ROOM_KEY, code);
    else storage()?.removeItem(DUO_ROOM_KEY);
  } catch {
    // blocked storage: a reload simply does not come back to the game
  }
};
export const storedRoomCode = () => {
  let code: string | null = null;
  try {
    code = storage()?.getItem(DUO_ROOM_KEY) ?? null;
  } catch {
    // blocked storage: no game to come back to
  }
  return code && ROOM_CODE_RE.test(code) ? code : null;
};

const other = (s: Seat): Seat => (s === 1 ? 2 : 1);

/** Points of a finished game for this device: win or draw 2, loss 1. */
export function duoPoints(room: RoomSnapshot): number {
  const winner = room.result?.winner ?? null;
  return winner === null || winner === room.you ? 2 : 1;
}

/** The game as lesson progress: one "exercise" per pair; done when the room ended. */
export function duoProgress(room: RoomSnapshot): LessonProgress {
  const found = room.scores[0] + room.scores[1];
  const done = room.phase === 'ended';
  return {
    exercises: Array.from({ length: room.size }, (_, i) => i),
    index: found,
    firstTry: done ? duoPoints(room) : 0,
    attempts: 0,
    solved: false,
    done,
    feedback: 'ready',
    reviewing: false,
  };
}

export function useDuoState({
  makeClient = browserClient,
}: {
  makeClient?: ClientFactory;
} = {}) {
  const [screen, setScreenState] = useState<DuoScreen | null>(null);
  const screenRef = useRef<DuoScreen | null>(null);
  const [size, setSize] = useState<RoomSize>(6);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [conn, setConn] = useState<ConnectionStatus>('connecting');
  const [news, setNews] = useState<DuoNews | null>(null);
  /** Counts boards that started on this device (each one is a points run). */
  const [boardRun, setBoardRun] = useState(0);
  const client = useRef<RoomClient | null>(null);
  const off = useRef<(() => void) | null>(null);
  const giveUp = useRef(0);
  const last = useRef<RoomSnapshot | null>(null);
  const seq = useRef(0);
  /** Changes every time the screen changes (the screens' focus and tap guards key on it). */
  const [shownAt, setShownAt] = useState(0);

  const setScreen = useCallback((next: DuoScreen | null) => {
    screenRef.current = next;
    setScreenState(next);
    setShownAt((n) => n + 1);
  }, []);

  const drop = useCallback((how: 'leave' | 'close') => {
    window.clearTimeout(giveUp.current);
    off.current?.();
    off.current = null;
    const c = client.current;
    client.current = null;
    if (c) {
      if (how === 'leave') c.leave();
      else c.close();
    }
    last.current = null;
    setRoom(null);
    setNews(null);
  }, []);

  /** The room is over for this tab: show a message (or none: back to the game list). */
  const finish = useCallback(
    (message: DuoMessage | null) => {
      drop('close');
      storeCode(null);
      setScreen(message ? { kind: 'message', message } : { kind: 'games' });
    },
    [drop, setScreen],
  );

  const onEvent = useCallback(
    (e: RoomClientEvent) => {
      if (e.type === 'status') return setConn(e.status);
      if (e.type === 'friend') {
        if (e.status === 'left') finish('left');
        return;
      }
      if (e.type === 'ended') {
        const rejoining = screenRef.current?.kind === 'rejoin';
        const inGame = screenRef.current?.kind === 'game';
        switch (e.reason) {
          case 'left':
            return;
          case 'no-game':
          case 'expired':
            // A deleted room: after a reload just the game list; during a game it is over.
            return finish(rejoining ? null : inGame ? 'left' : 'no-game');
          case 'full':
            return finish(rejoining ? 'offline' : 'full');
          case 'slow-down':
            return finish('slow-down');
          default:
            return finish('offline');
        }
      }
      if (e.type !== 'state') return;
      window.clearTimeout(giveUp.current);
      setConn('open'); // a snapshot came through: connected
      const s = e.state;
      const before = last.current;
      last.current = s;
      if (s.phase === 'closed') return finish('left');
      storeCode(s.code);
      setRoom(s);
      setSize(s.size); // Play alone later uses the same board size
      if (e.ev) {
        let picture: string | undefined;
        if (e.ev.k === 'pair' || e.ev.k === 'end') {
          const i = s.board.findIndex((c, k) => c?.found && !before?.board[k]?.found);
          picture = i >= 0 ? (s.board[i]?.p ?? undefined) : undefined;
        }
        setNews({ seq: ++seq.current, ev: e.ev, ...(picture && { picture }) });
      }
      // A new board on this device (first deal, Play again, or a reload mid-game): a new run.
      if (s.phase === 'playing' && before?.phase !== 'playing') setBoardRun((n) => n + 1);
      if (s.phase === 'waiting') {
        if (screenRef.current?.kind !== 'code') setScreen({ kind: 'code' });
      } else if (screenRef.current?.kind !== 'game') setScreen({ kind: 'game' });
    },
    [finish, setScreen],
  );

  const connect = useCallback(
    (start: (c: RoomClient) => void) => {
      drop('close');
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        finish('offline');
        return;
      }
      const c = makeClient();
      client.current = c;
      off.current = c.subscribe(onEvent);
      setConn('connecting');
      giveUp.current = window.setTimeout(() => {
        if (client.current === c && !last.current) finish('offline');
      }, DUO_GIVE_UP_MS);
      start(c);
    },
    [drop, finish, makeClient, onEvent],
  );

  // A reload during a game comes back to it (same tab id = same seat).
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    const code = storedRoomCode();
    if (!code) return;
    setScreen({ kind: 'rejoin' });
    connect((c) => c.join(code));
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once, on the first render
  }, []);
  useEffect(
    () => () => {
      window.clearTimeout(giveUp.current);
      off.current?.();
    },
    [],
  );

  /** "Games for two" on the home screen: the list of 2-player games. */
  const openGames = () => setScreen({ kind: 'games' });
  /** Pexeso in the game list: the hub, 6 pictures chosen. */
  const openHub = () => {
    setSize(6);
    setScreen({ kind: 'hub' });
  };
  const create = () => {
    setScreen({ kind: 'code' });
    connect((c) => c.create(size));
  };
  const openJoin = () => setScreen({ kind: 'join', digits: '', joining: false });
  const typeDigit = (digit: number) => {
    const s = screenRef.current;
    if (s?.kind !== 'join' || s.joining || s.digits.length >= 4) return;
    const digits = s.digits + String(digit);
    const next = { kind: 'join', digits, joining: digits.length === 4 } as const;
    screenRef.current = next;
    setScreenState(next);
    if (digits.length === 4) connect((c) => c.join(digits));
  };
  const erase = () => {
    const s = screenRef.current;
    if (s?.kind !== 'join' || s.joining || !s.digits) return;
    const next = { ...s, digits: s.digits.slice(0, -1) };
    screenRef.current = next;
    setScreenState(next);
  };
  const flip = (index: number) => client.current?.flip(index);
  const playAgain = () => client.current?.playAgain();
  /**
   * Leaves the room for good (the friend sees "Your friend left"). Leaving the game or its end
   * screen shows the game list (like a lesson's Back shows its level menu); any other screen
   * closes (the profile, the About page, Play alone).
   */
  const end = () => {
    drop('leave');
    storeCode(null);
    const s = screenRef.current;
    if (s) setScreen(s.kind === 'game' ? { kind: 'games' } : null);
  };
  /** "Back to menu" on the friend-left and can't-connect screens: the game list. */
  const toGames = () => {
    drop('leave');
    storeCode(null);
    setScreen({ kind: 'games' });
  };
  /** App bar Back on the duo screens (not the game: that asks first, like every lesson). */
  const back = () => {
    const s = screenRef.current;
    if (!s) return;
    if (s.kind === 'code' || s.kind === 'join' || s.kind === 'rejoin') {
      drop('leave');
      storeCode(null);
      setScreen(s.kind === 'rejoin' ? { kind: 'games' } : { kind: 'hub' });
    } else if (s.kind === 'message' && s.message !== 'left' && s.message !== 'offline')
      setScreen({ kind: 'hub' });
    else if (s.kind === 'games') setScreen(null);
    else setScreen({ kind: 'games' });
  };

  const running = useMemo<RunningLesson | null>(
    () =>
      screen?.kind === 'game' && room && (room.phase === 'playing' || room.phase === 'ended')
        ? {
            progress: duoProgress(room),
            sounds: 'fanfare-only',
            summaryFocus: { preventScroll: true },
          }
        : null,
    [screen, room],
  );

  return {
    screen,
    shownAt,
    size,
    setSize,
    room,
    conn,
    news,
    boardRun,
    running,
    openGames,
    openHub,
    toGames,
    create,
    openJoin,
    typeDigit,
    erase,
    flip,
    playAgain,
    end,
    back,
    /** A menu-like duo screen is up (not the game). */
    menuScreen: screen !== null && screen.kind !== 'game',
    friendSeat: room ? other(room.you) : null,
  };
}

export type DuoState = ReturnType<typeof useDuoState>;
