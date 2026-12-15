// SCRUM-372/373: Pexeso with a friend, as App runs it. Two hooks like the single-player game:
// useDuoState holds the room connection, the screen and the game's progress for the shell (it
// sits where the other games' states sit in App); useDuoLesson builds the lesson screen and
// starts a points run for every new board (it needs the lesson run and sounds that come later).
// The rooms server owns the rules (turns, pairs, 1.5 s close, Play again); this file only shows
// its snapshots and sends taps. Nothing about the child is sent: a random tab id and the code.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RoomEvent, RoomSize, RoomSnapshot } from '../../shared/roomsProtocol';
import { ROOM_CODE_RE } from '../../shared/roomsProtocol';
import type { RunningLesson } from '../lesson/types';
import { readCardSet, writeCardSet } from '../logic/cardSet';
import { isPexesoSet, SET_PICTURES, type PexesoLevel, type PexesoSet } from '../logic/pexeso';
import { preloadSetArt } from '../logic/PokemonArt';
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
/**
 * rv-app #7: "1" while this tab's stored room is a game it started with Public (missing =
 * Private or joined). Next to the code, so a reload keeps the code screen's "in the list" line
 * and Start again on the expired/busy screens starts the same kind. Cleared with the code.
 */
export const DUO_ROOM_PUBLIC_KEY = 'bearmatics-rooms-room-public';
/** No answer from the rooms server this long after Start/Join: "doesn't work right now". */
export const DUO_GIVE_UP_MS = 8000;

/** Leaving while the connection is down: wait this long for it to come back to say so. */
export const DUO_LEAVE_WAIT_MS = 3000;

/**
 * The child-friendly message screens. `expired`: the starter's waiting room ran out (nobody
 * joined with the code). `busy`: Start was refused (too many games starting on this
 * connection, e.g. a whole class); `slow-down` is the wrong-codes one for Join.
 */
export type DuoMessage = 'no-game' | 'full' | 'slow-down' | 'busy' | 'left' | 'offline' | 'expired';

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

const browserClient = () => createRoomClient({ url: roomsUrl(window.location), tab: tabId() });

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
    else {
      storage()?.removeItem(DUO_ROOM_KEY);
      storage()?.removeItem(DUO_ROOM_PUBLIC_KEY);
    }
  } catch {
    // blocked storage: a reload simply does not come back to the game
  }
};
/** rv-app #7: the kind of the game this tab starts (Public = "1"; Private and joins: none). */
const storePublic = (isPublic: boolean) => {
  try {
    if (isPublic) storage()?.setItem(DUO_ROOM_PUBLIC_KEY, '1');
    else storage()?.removeItem(DUO_ROOM_PUBLIC_KEY);
  } catch {
    // blocked storage: after a reload the game counts as private on this screen
  }
};
const storedPublic = () => {
  try {
    return storage()?.getItem(DUO_ROOM_PUBLIC_KEY) === '1';
  } catch {
    return false;
  }
};
const storedRoomCode = () => {
  let code: string | null = null;
  try {
    code = storage()?.getItem(DUO_ROOM_KEY) ?? null;
  } catch {
    // blocked storage: no game to come back to
  }
  return code && ROOM_CODE_RE.test(code) ? code : null;
};

/** Points of a finished game for this device: win or draw 2, loss 1. */
function duoPoints(room: RoomSnapshot): number {
  const winner = room.result?.winner ?? null;
  return winner === null || winner === room.you ? 2 : 1;
}

/** The game as lesson progress: one "exercise" per pair; done when the room ended. */
function duoProgress(room: RoomSnapshot): LessonProgress {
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

export function useDuoState() {
  const [screen, setScreenState] = useState<DuoScreen | null>(null);
  const screenRef = useRef<DuoScreen | null>(null);
  const [size, setSize] = useState<RoomSize>(6);
  /**
   * SCRUM-391: the hub's Cards choice (this device's remembered set; Start sends it). Joining
   * never reads or writes it: a joined room shows the creator's set (`room.set`).
   */
  const [cardSet, setCardSet] = useState<PexesoSet>(() => readCardSet());
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [conn, setConn] = useState<ConnectionStatus>('connecting');
  const [news, setNews] = useState<DuoNews | null>(null);
  /** Counts boards that started on this device (each one is a points run). */
  const [boardRun, setBoardRun] = useState(0);
  /**
   * The friend left after the game ended: the end screen stays (this child's result), the room
   * is gone, so Play again is unavailable.
   */
  const [friendGone, setFriendGone] = useState(false);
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

  /** Stops listening to the room connection and closes it; the shown room stays. */
  const release = useCallback((how: 'leave' | 'close') => {
    window.clearTimeout(giveUp.current);
    off.current?.();
    off.current = null;
    const c = client.current;
    client.current = null;
    if (!c) return;
    if (how === 'close') return c.close();
    if (c.status === 'open' || c.status === 'ended') return c.leave();
    // Connecting (again): a leave now would be lost and the friend would wait up to 10 minutes.
    // Keep the connection a moment and leave as soon as the room answers.
    let timer = 0;
    const stop = c.subscribe((e) => {
      if (e.type === 'state') {
        stop();
        window.clearTimeout(timer);
        c.leave();
      } else if (e.type === 'ended') {
        stop();
        window.clearTimeout(timer);
      }
    });
    timer = window.setTimeout(() => {
      stop();
      c.close();
    }, DUO_LEAVE_WAIT_MS);
  }, []);

  const drop = useCallback(
    (how: 'leave' | 'close') => {
      release(how);
      last.current = null;
      setRoom(null);
      setNews(null);
      setFriendGone(false);
    },
    [release],
  );

  /** The room is over for this tab: show a message (or none: back to the game list). */
  const finish = useCallback(
    (message: DuoMessage | null) => {
      drop('close');
      storeCode(null);
      setScreen(message ? { kind: 'message', message } : { kind: 'games' });
    },
    [drop, setScreen],
  );

  /**
   * The friend left. During a game it is over ("Your friend left"); on the end screen this
   * child's result stays and only Play again goes away (SCRUM-368 review).
   */
  const friendLeft = useCallback(
    (ended: boolean) => {
      if (!ended || screenRef.current?.kind !== 'game') return finish('left');
      release('close');
      storeCode(null);
      setFriendGone(true);
    },
    [finish, release],
  );

  const onEvent = useCallback(
    (e: RoomClientEvent) => {
      if (e.type === 'status') return setConn(e.status);
      if (e.type === 'friend') {
        if (e.status === 'left') friendLeft(last.current?.phase === 'ended');
        return;
      }
      if (e.type === 'ended') {
        const kind = screenRef.current?.kind;
        switch (e.reason) {
          case 'left':
            return;
          case 'no-game':
          case 'expired':
            // A deleted room: after a reload just the game list; during a game it is over; the
            // starter's waiting room ran out (nobody joined).
            return finish(
              kind === 'rejoin'
                ? null
                : kind === 'game'
                  ? 'left'
                  : kind === 'code'
                    ? 'expired'
                    : 'no-game',
            );
          case 'full':
            return finish(kind === 'rejoin' ? 'offline' : 'full');
          case 'slow-down':
            // A refused Start (no code yet) is not about codes the child typed.
            return finish(kind === 'code' && !last.current ? 'busy' : 'slow-down');
          default:
            return finish('offline');
        }
      }
      if (e.type !== 'state') return;
      const s = e.state;
      // The server is ours, but a broken snapshot must not break the screen: drop it.
      if (!isSnapshot(s)) return;
      const before = last.current;
      // SCRUM-386 review: a room keeps its card set. A snapshot of the open room (same code) with
      // another set can only be a server fault: drop it too (a new room or code may have any set;
      // leaving a room forgets it).
      if (before && before.code === s.code && before.set !== s.set) return;
      window.clearTimeout(giveUp.current);
      setConn('open'); // a snapshot came through: connected
      if (s.phase === 'closed') return friendLeft(before?.phase === 'ended');
      last.current = s;
      storeCode(s.code);
      setRoom(s);
      // The room's set: its card pictures start loading when the board first shows it.
      if (s.set !== before?.set) preloadSetArt(s.set, SET_PICTURES[s.set]);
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
    [finish, friendLeft, setScreen],
  );

  const connect = useCallback(
    (start: (c: RoomClient) => void) => {
      drop('close');
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        finish('offline');
        return;
      }
      const c = browserClient();
      client.current = c;
      off.current = c.subscribe(onEvent);
      setConn('connecting');
      giveUp.current = window.setTimeout(() => {
        if (client.current === c && !last.current) finish('offline');
      }, DUO_GIVE_UP_MS);
      start(c);
    },
    [drop, finish, onEvent],
  );

  // A reload during a game comes back to it (same tab id = same seat). Unmounting closes the
  // connection (no socket, heartbeat or timer left behind); React's StrictMode mounts twice in
  // development, so the second mount connects again (the stored code is still there).
  useEffect(() => {
    const code = storedRoomCode();
    if (code) {
      setScreen({ kind: 'rejoin' });
      connect((c) => c.join(code));
    }
    return () => drop('close');
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once per mount
  }, []);

  /** "Games for two" on the home screen: the list of 2-player games. */
  const openGames = () => setScreen({ kind: 'games' });
  /** Pexeso in the game list: the hub, 6 pictures and this device's remembered card set chosen. */
  const openHub = () => {
    setSize(6);
    setCardSet(readCardSet());
    setScreen({ kind: 'hub' });
  };
  /** The hub's Cards choice: remembered on this device (like one-player Pexeso's). */
  const chooseSet = (set: PexesoSet) => {
    setCardSet(set);
    writeCardSet(set);
  };
  /**
   * SCRUM-430: the last Start's kind (Private/Public): the code screen's "in the list" line and
   * the expired/busy screens' Start again. rv-app #7: kept with the tab's stored room (a reload
   * of a Public game's code screen keeps it).
   */
  const [publicGame, setPublicGame] = useState(() => storedRoomCode() !== null && storedPublic());
  /** SCRUM-430: the current join came from a tap in the public list (full/no-game → the hub). */
  const [listedJoin, setListedJoin] = useState(false);
  const create = (isPublic: boolean) => {
    setPublicGame(isPublic);
    setListedJoin(false);
    setScreen({ kind: 'code' });
    connect((c) => c.create(size, cardSet, isPublic));
    // After connect (it drops the old room): this tab's new room is Public or Private.
    storePublic(isPublic);
  };
  const openJoin = () => {
    setListedJoin(false);
    setScreen({ kind: 'join', digits: '', joining: false });
  };
  /** SCRUM-430: a row of the public list: join that game (no keypad). */
  const joinListed = (code: string) => {
    if (!ROOM_CODE_RE.test(code)) return;
    setListedJoin(true);
    setScreen({ kind: 'join', digits: code, joining: true });
    connect((c) => c.join(code, { listed: true }));
    storePublic(false);
  };
  /** SCRUM-430: "Choose another game" after a listed join that was full or gone: the hub. */
  const toHub = () => {
    setListedJoin(false);
    setScreen({ kind: 'hub' });
  };
  // Stable (the keypad's hardware-key listener subscribes once per screen).
  const typeDigit = useCallback(
    (digit: number) => {
      const s = screenRef.current;
      if (s?.kind !== 'join' || s.joining || s.digits.length >= 4) return;
      const digits = s.digits + String(digit);
      const next = { kind: 'join', digits, joining: digits.length === 4 } as const;
      screenRef.current = next;
      setScreenState(next);
      if (digits.length === 4) {
        connect((c) => c.join(digits));
        storePublic(false);
      }
    },
    [connect],
  );
  const erase = useCallback(() => {
    const s = screenRef.current;
    if (s?.kind !== 'join' || s.joining || !s.digits) return;
    const next = { ...s, digits: s.digits.slice(0, -1) };
    screenRef.current = next;
    setScreenState(next);
  }, []);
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
    cardSet,
    chooseSet,
    room,
    conn,
    news,
    boardRun,
    running,
    openGames,
    openHub,
    toGames,
    create,
    publicGame,
    listedJoin,
    joinListed,
    toHub,
    openJoin,
    typeDigit,
    erase,
    flip,
    playAgain,
    end,
    back,
    /** The friend left the end screen: Play again is unavailable. */
    friendGone,
    /** A menu-like duo screen is up (not the game). */
    menuScreen: screen !== null && screen.kind !== 'game',
  };
}

export type DuoState = ReturnType<typeof useDuoState>;

const PHASES: readonly unknown[] = ['waiting', 'playing', 'ended', 'closed'];
const isSeat = (v: unknown) => v === 1 || v === 2;
const isPair = (v: unknown, item: (x: unknown) => boolean) =>
  Array.isArray(v) && v.length === 2 && v.every(item);
const isCard = (c: unknown) => {
  if (c === null) return true;
  if (typeof c !== 'object') return false;
  const o = c as Record<string, unknown>;
  return (
    typeof o.p === 'string' &&
    (o.found === false || (o.found === true && (o.by === null || isSeat(o.by))))
  );
};

/**
 * A light shape check of a server snapshot (what the screens read): a malformed one is dropped
 * instead of breaking the screen.
 */
function isSnapshot(s: unknown): s is RoomSnapshot {
  if (typeof s !== 'object' || s === null) return false;
  const o = s as Record<string, unknown>;
  const size = o.size;
  if (size !== 6 && size !== 10 && size !== 15) return false;
  if (!isPexesoSet(o.set)) return false;
  const board = o.board;
  const waiting = o.phase === 'waiting' || o.phase === 'closed';
  return (
    typeof o.code === 'string' &&
    ROOM_CODE_RE.test(o.code) &&
    PHASES.includes(o.phase) &&
    isSeat(o.you) &&
    isSeat(o.turn) &&
    Array.isArray(board) &&
    (board.length === size * 2 || (waiting && board.length === 0)) &&
    board.every(isCard) &&
    Array.isArray(o.open) &&
    o.open.every((i) => Number.isInteger(i)) &&
    typeof o.closing === 'boolean' &&
    isPair(o.scores, (n) => Number.isInteger(n)) &&
    isPair(o.again, (b) => typeof b === 'boolean') &&
    (o.result === null ||
      (typeof o.result === 'object' && isSeatOrNull((o.result as { winner?: unknown }).winner))) &&
    typeof o.friend === 'string'
  );
}
const isSeatOrNull = (v: unknown) => v === null || isSeat(v);
