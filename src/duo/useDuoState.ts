// SCRUM-372/373: Pexeso with friends (SCRUM-434: 2-4 players, rooms protocol v5), as App runs it. Two hooks like the single-player game:
// useDuoState holds the room connection, the screen and the game's progress for the shell (it
// sits where the other games' states sit in App); useDuoLesson builds the lesson screen and
// starts a points run for every new board (it needs the lesson run and sounds that come later).
// The rooms server owns the rules (turns, pairs, 1.5 s close, Play again); this file only shows
// its snapshots and sends taps. Nothing about the child is sent but a random tab id, the code
// and (signed in, SCRUM-434) the account's bear look; guests send no look (the plain bear).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BearLook } from '../../shared/bearLook';
import type {
  PexesoSnapshot,
  RoomEvent,
  RoomSize,
  RoomSnapshot,
  TrailSnapshot,
} from '../../shared/roomsProtocol';
import { isRoomGame, isSeat, ROOM_CODE_RE } from '../../shared/roomsProtocol';
import type { RunningLesson } from '../lesson/types';
import { readRemembered, remember } from './settings/rememberedSettings';
import {
  settingsEqual,
  settingsValid,
  type PexesoSettings,
  type RoomGame,
  type RoomSettings,
} from './settings/types';
import type { PexesoLevel } from '../logic/pexeso';
import { isSolved, type TrailPuzzle } from '../logic/numberTrail';
import type { Line } from '../logic/trailBoard';
import { preloadRoomArt } from '../logic/PokemonArt';
import {
  createRoomClient,
  type ConnectionStatus,
  type RoomClient,
  type RoomClientEvent,
} from '../rooms/roomClient';
import { roomsUrl, tabId } from '../rooms/roomsUrl';
import type { LessonProgress } from '../session';
import { clearRaceLine, restoreRaceLine, roundKey, storeRaceLine, toTrailPuzzle } from './raceLine';
import { racePoints } from './raceRank';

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
 * The child-friendly message screens. `expired`: the waiting room ran out (no Start in 10 min).
 * `busy`: Start was refused (too many games starting on this connection, e.g. a whole class);
 * `slow-down` is the wrong-codes one for Join. `left`: everyone else left the game.
 * `cancelled` (SCRUM-434): the creator left the waiting room. `restarted` (rv-app 1): this tab
 * was seated in the room, and its seat was freed (not back at the creator's Start, or away too
 * long): the others started a new game without it.
 */
export type DuoMessage =
  | 'no-game'
  | 'full'
  | 'slow-down'
  | 'busy'
  | 'left'
  | 'offline'
  | 'expired'
  | 'cancelled'
  | 'restarted';

/** Why Play again went away under an end screen (rv-app 1: `restarted`, see DuoMessage). */
export type DuoGone = null | 'left' | 'cancelled' | 'restarted';

export type DuoScreen =
  /** "Games with friends" from the home screen: the list of games (today Pexeso). */
  | Readonly<{ kind: 'games' }>
  /** Start a game (with the picture count) or Join a game. */
  | Readonly<{ kind: 'hub' }>
  /**
   * SCRUM-434: the waiting room (the code when it arrived, the 4 places, Start for the creator)
   * for the creator and the joiners; also after Play again until the creator starts.
   */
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

/** A seat's pairs in the last finished game (0 when it did not play it). */
export const resultPairs = (room: PexesoSnapshot, seat: number) =>
  room.result?.pairs.find((p) => p.seat === seat)?.pairs ?? 0;

/** The most pairs in the last finished game. */
const topPairs = (room: PexesoSnapshot) =>
  Math.max(0, ...(room.result?.pairs ?? []).map((p) => p.pairs));

/** This device's seat has the most pairs (ties at the top included) in the last finished game. */
export const onTop = (room: PexesoSnapshot) => resultPairs(room, room.you) === topPairs(room);

/** Points of a finished game for this device: the most pairs (ties too) 2, everyone else 1. */
function duoPoints(room: PexesoSnapshot): number {
  return onTop(room) ? 2 : 1;
}

/** My seat in the room. */
export const mySeat = (room: RoomSnapshot) => room.seats.find((v) => v.seat === room.you);

/**
 * rv-app 3: the frozen end of a game, with the players who left since then marked left (a seat
 * the creator's Play again freed is gone from `now`; a new player in it later stays unseen).
 */
function leftSince(frozen: RoomSnapshot, now: RoomSnapshot): RoomSnapshot {
  const gone = new Set(now.seats.filter((v) => v.presence === 'left').map((v) => v.seat));
  if (!frozen.seats.some((v) => gone.has(v.seat) && v.presence !== 'left')) return frozen;
  return {
    ...frozen,
    seats: frozen.seats.map((v) => (gone.has(v.seat) ? { ...v, presence: 'left' } : v)),
  };
}

/**
 * Which screen a snapshot belongs on: the board while playing; after a game the end screen
 * until this player pressed Play again (`ready`), then the waiting room (SCRUM-434).
 */
function viewOf(room: RoomSnapshot): 'room' | 'game' {
  // SCRUM-448: a race's countdown is on the race screen already (the board comes at go).
  if (room.phase === 'playing' || room.phase === 'countdown') return 'game';
  if (room.phase === 'ended') return mySeat(room)?.ready ? 'room' : 'game';
  return mySeat(room)?.ready === false && room.result ? 'game' : 'room';
}

/** The game as lesson progress: one "exercise" per pair; done once the game ended. */
function duoProgress(room: RoomSnapshot): LessonProgress {
  if (room.game === 'trail') return raceProgress(room);
  const done = room.phase !== 'playing';
  const found = done
    ? (room.result?.pairs ?? []).reduce((n, p) => n + p.pairs, 0)
    : room.seats.reduce((n, v) => n + v.pairs, 0);
  return {
    exercises: Array.from({ length: room.settings.size }, (_, i) => i),
    index: found,
    firstTry: done ? duoPoints(room) : 0,
    attempts: 0,
    solved: false,
    done,
    feedback: 'ready',
    reviewing: false,
  };
}

/**
 * SCRUM-448: a race as lesson progress: one "exercise" (the puzzle), done once the round ended.
 * SCRUM-449: its first-try score is this device's points of the round (AC10, `racePoints` of
 * the ended round's times: fastest 2, the others still there 1, left 0 = nothing saved).
 */
function raceProgress(room: TrailSnapshot): LessonProgress {
  const done = room.phase !== 'playing' && room.phase !== 'countdown';
  return {
    exercises: [0],
    index: 0,
    firstTry: done ? racePoints(room.result?.times ?? [], room.you) : 0,
    attempts: 0,
    solved: false,
    done,
    feedback: 'ready',
    reviewing: false,
  };
}

/** SCRUM-448: the server ignores a solved line (a rule mismatch): drawing again after this. */
export const RACE_CHECK_MS = 3000;

/** A race in a round (countdown, playing or its end). */
const inRound = (room: RoomSnapshot | null): room is TrailSnapshot =>
  room?.game === 'trail' && (room.phase === 'countdown' || room.phase === 'playing');

export function useDuoState() {
  const [screen, setScreenState] = useState<DuoScreen | null>(null);
  const screenRef = useRef<DuoScreen | null>(null);
  /**
   * SCRUM-448: the game of the screens past the game list (Pexeso or Trail race): the hub, the
   * waiting room, the messages and the address. A joined room's game comes from its snapshot.
   */
  const [game, setGame] = useState<RoomGame>('pexeso');
  /**
   * SCRUM-456: the settings of the current game: this device's remembered ones before a room
   * (create sends them), then always the room's (its snapshot; kept after leaving for Play alone).
   * Joining never reads or writes the remembered ones.
   */
  const [settings, setSettings] = useState<RoomSettings>(() => readRemembered('pexeso'));
  /** SCRUM-448: the server clock minus this device's (the client's best sample; 0 before). */
  const [offset, setOffset] = useState(0);
  /** SCRUM-448: this round's puzzle (the server's, adapted once per round) and its key. */
  const [race, setRace] = useState<{ key: string; puzzle: TrailPuzzle } | null>(null);
  const raceRef = useRef<{ key: string; puzzle: TrailPuzzle } | null>(null);
  /** SCRUM-448: my line on the race board (kept per tab while unfinished). */
  const [raceLine, setRaceLineState] = useState<Line>([]);
  const raceLineRef = useRef<Line>([]);
  /** SCRUM-448: my solved line went to the server; waiting for its `finished` (or 3 s). */
  const [checking, setChecking] = useState(false);
  const checkTimer = useRef(0);
  /**
   * The solved line sent (`key|line`): not sent again while its check runs. SCRUM-449 (rv-app
   * #1): cleared when the check time runs out or the connection opens again (a send can be
   * lost in a drop; the server ignores a second accepted line, so sending again is safe).
   */
  const sentLine = useRef<string | null>(null);
  /**
   * SCRUM-449 (rv-app #1): a snapshot already sent my solved line again on this connection
   * (snapshots resend it at most once per open; a new open or round allows one more).
   */
  const resentOnOpen = useRef(false);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [conn, setConnState] = useState<ConnectionStatus>('connecting');
  /** The connection as last heard (no line is sent while it is not open). */
  const connRef = useRef<ConnectionStatus>('connecting');
  const setConn = useCallback((next: ConnectionStatus) => {
    connRef.current = next;
    setConnState(next);
  }, []);
  const [news, setNews] = useState<DuoNews | null>(null);
  /** Counts boards that started on this device (each one is a points run). */
  const [boardRun, setBoardRun] = useState(0);
  /**
   * After the game ended the room went away (everyone else left, or the creator cancelled it):
   * the end screen stays (this child's result), Play again is unavailable; the reason is shown.
   */
  const [gone, setGone] = useState<DuoGone>(null);
  /**
   * f1 (SCRUM-437 review #1/#2): the creator's Play again was refused for now (too many games
   * waiting: the non-terminal `again-slow-down`). The end screen stays, Play again stays usable,
   * the busy line shows under it until the phase changes or he presses again.
   */
  const [againBusy, setAgainBusy] = useState(false);
  /**
   * rv-app 3: the end screen's ranking is frozen per finished game: the first snapshot with a
   * result seen since the last board (its result and the seats' looks/pairs draw the ranking),
   * so a later Play again by the creator (it frees seats and filters the result) does not
   * rewrite the places or the headline. Cleared when a new board starts or the room is dropped.
   */
  const [endRoom, setEndRoom] = useState<RoomSnapshot | null>(null);
  /** SCRUM-434: this device's bear look (signed in) or null (a guest); sent with create/join. */
  const look = useRef<BearLook | null>(null);
  const setLook = useCallback((next: BearLook | null) => {
    look.current = next;
  }, []);
  const client = useRef<RoomClient | null>(null);
  const off = useRef<(() => void) | null>(null);
  const giveUp = useRef(0);
  const last = useRef<RoomSnapshot | null>(null);
  /** SCRUM-472: the room's card sets (`code:set`) whose pictures were loaded, until it is left. */
  const loadedArt = useRef(new Set<string>());
  const seq = useRef(0);
  /** Changes every time the screen changes (the screens' focus and tap guards key on it). */
  const [shownAt, setShownAt] = useState(0);
  /**
   * Peter (rv-app 2): the creator's "Cancel the game for everyone?" is up (Back in the waiting
   * room with at least one friend seated).
   */
  const [cancelAsk, setCancelAsk] = useState(false);

  const setScreen = useCallback((next: DuoScreen | null) => {
    screenRef.current = next;
    setScreenState(next);
    setShownAt((n) => n + 1);
    setCancelAsk(false); // a question about the old screen goes with it
  }, []);

  /** Stops listening to the room connection and closes it; the shown room stays. */
  const release = useCallback((how: 'leave' | 'close') => {
    window.clearTimeout(giveUp.current);
    window.clearTimeout(checkTimer.current);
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
      setGone(null);
      setAgainBusy(false);
      setEndRoom(null);
      // SCRUM-448: the race goes with the room (its stored line too).
      raceRef.current = null;
      setRace(null);
      raceLineRef.current = [];
      setRaceLineState([]);
      setChecking(false);
      sentLine.current = null;
      resentOnOpen.current = false;
      // Leaving forgets this tab's line and which pictures the room loaded (SCRUM-472 review: a
      // rejoin loads them again); a close (reconnect, unmount, reload) keeps them.
      if (how === 'leave') {
        clearRaceLine();
        loadedArt.current.clear();
      }
    },
    [release],
  );

  /** The room is over for this tab: show a message (or none: back to the game list). */
  const finish = useCallback(
    (message: DuoMessage | null) => {
      drop('close');
      storeCode(null);
      clearRaceLine();
      loadedArt.current.clear();
      setScreen(message ? { kind: 'message', message } : { kind: 'games' });
    },
    [drop, setScreen],
  );

  /**
   * The room is over for the others (everyone else left, or the creator cancelled it). During a
   * game or in the waiting room it is over (a message); on the end screen this child's result
   * stays and only Play again goes away (SCRUM-368 review).
   */
  const roomGone = useCallback(
    (why: 'left' | 'cancelled' | 'restarted') => {
      const room = last.current;
      // SCRUM-449: a race's countdown is part of the round (not its end): over, as mid-game.
      const onEnd =
        screenRef.current?.kind === 'game' &&
        !!room &&
        room.phase !== 'playing' &&
        room.phase !== 'countdown';
      if (!onEnd) return finish(why);
      release('close');
      storeCode(null);
      setGone(why);
    },
    [finish, release],
  );

  const setRaceLine = useCallback((line: Line) => {
    raceLineRef.current = line;
    setRaceLineState(line);
  }, []);

  /**
   * SCRUM-448: sends my solved line (the server measures the time) and shows "Checking…" until
   * its `finished` for me or RACE_CHECK_MS. SCRUM-449 (rv-app #1): when the time runs out the
   * same line may go again (it may have been lost on the way).
   */
  const sendSolved = useCallback((key: string, line: Line) => {
    sentLine.current = `${key}|${line.join(',')}`;
    client.current?.sendLine(line);
    setChecking(true);
    window.clearTimeout(checkTimer.current);
    checkTimer.current = window.setTimeout(() => {
      sentLine.current = null;
      setChecking(false);
    }, RACE_CHECK_MS);
  }, []);

  /**
   * SCRUM-448: a race snapshot: the round's puzzle (once per round: restore this tab's stored
   * line, or my accepted line after a reload), my finish (stop checking, the frozen line) and the
   * end of a round (the stored line goes).
   */
  const raceSnapshot = useCallback(
    (s: TrailSnapshot) => {
      const key = roundKey(s);
      const mine = s.seats.find((v) => v.seat === s.you)?.race;
      if (!inRound(s) || !key || !s.puzzle) {
        if (s.phase !== 'countdown') {
          // Between rounds (waiting, ended): nothing to restore any more.
          clearRaceLine();
          window.clearTimeout(checkTimer.current);
          setChecking(false);
        }
        if (s.phase === 'waiting') {
          raceRef.current = null;
          setRace(null);
          sentLine.current = null;
          setRaceLine([]);
        }
        return;
      }
      if (raceRef.current?.key !== key) {
        // A new round on this device (go, or a reload mid-race): my accepted line, else the
        // line this tab kept, else the start.
        const puzzle = toTrailPuzzle(s.settings.level, s.puzzle);
        raceRef.current = { key, puzzle };
        setRace(raceRef.current);
        sentLine.current = null;
        resentOnOpen.current = false;
        window.clearTimeout(checkTimer.current);
        setChecking(false);
        const accepted = s.mine && isSolved(puzzle, s.mine) ? s.mine : null;
        setRaceLine(accepted ?? restoreRaceLine(key, puzzle));
      }
      if (mine?.state === 'finished') {
        window.clearTimeout(checkTimer.current);
        setChecking(false);
        if (s.mine) setRaceLine(s.mine);
        clearRaceLine();
        return;
      }
      // SCRUM-449 (rv-app #1): the server still says I am solving, but my line is solved (its
      // send was lost in a drop, or a reload restored it): send it again, once per connection.
      const line = raceLineRef.current;
      const r = raceRef.current;
      if (s.phase !== 'playing' || mine?.state !== 'solving' || !r || !isSolved(r.puzzle, line))
        return;
      if (connRef.current !== 'open' || resentOnOpen.current) return;
      if (sentLine.current === `${r.key}|${line.join(',')}`) return;
      resentOnOpen.current = true;
      sendSolved(r.key, line);
    },
    [setRaceLine, sendSolved],
  );

  const onEvent = useCallback(
    (e: RoomClientEvent) => {
      // SCRUM-448: every server message may bring a better clock sample (the client keeps it).
      const sample = client.current?.serverOffset;
      if (typeof sample === 'number') setOffset(sample);
      if (e.type === 'status') {
        // SCRUM-449 (rv-app #1): a new socket: a line sent on the old one may be lost; the next
        // snapshot sends it again if the server still says I am solving.
        if (e.status === 'open') {
          sentLine.current = null;
          resentOnOpen.current = false;
        }
        return setConn(e.status);
      }
      if (e.type === 'pong') return;
      // f1: not an end: the creator's Play again must wait a little (the end screen stays).
      if (e.type === 'again-slow-down') return setAgainBusy(true);
      if (e.type === 'ended') {
        const kind = screenRef.current?.kind;
        switch (e.reason) {
          case 'left':
            return;
          case 'cancelled':
            return roomGone('cancelled');
          case 'no-game':
          case 'expired':
            // A deleted room: after a reload just the game list; during a game it is over; the
            // waiting room ran out (no Start in time).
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
            // rv-app 1: this tab was seated in this room (a reload or reconnect of its stored
            // code, or a snapshot of it came): its seat was freed and the others started a new
            // game. The end screen keeps its ranking; elsewhere a message. A fresh join (keypad
            // or list: never seated in this code) is full as before.
            if (kind === 'rejoin' || (!!last.current && (kind === 'game' || kind === 'code')))
              return roomGone('restarted');
            return finish('full');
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
      // A room keeps its game: a snapshot of the open room (same code) with another game can only
      // be a server fault: drop it. SCRUM-386 review + SCRUM-456: its settings change only in the
      // waiting room (the creator); other settings between two snapshots of ONE running round
      // (both `playing`) can only be a server fault too: dropped. SCRUM-457 rv-app #1: anywhere
      // else the server is the truth (a device that missed the waiting room after Play again /
      // Next game goes from `ended` straight to the next game with the creator's new settings).
      if (before && before.code === s.code && before.game !== s.game) return;
      if (
        before?.code === s.code &&
        before.phase === 'playing' &&
        s.phase === 'playing' &&
        !sameRoomSettings(before, s)
      )
        return;
      window.clearTimeout(giveUp.current);
      setConn('open'); // a snapshot came through: connected
      if (s.phase === 'closed') return roomGone('left');
      last.current = s;
      storeCode(s.code);
      setRoom(s);
      if (s.phase !== before?.phase) setAgainBusy(false); // f1: the next waiting room or game
      setGame(s.game); // SCRUM-448: a joined code lands on its game's screens and address
      if (s.phase === 'playing' || s.phase === 'countdown') setEndRoom(null);
      else if (s.result) setEndRoom((frozen) => (frozen ? leftSince(frozen, s) : s));
      // SCRUM-456: the room's settings (always the server's; Play alone later uses them too).
      setSettings(s.settings);
      // SCRUM-456 (Q2/Q6): the creator's own change in this room is remembered on this device
      // (seat 1 only; a joiner never writes; the first snapshot holds what create sent). SCRUM-457
      // rv-app #5: only the fields that changed (the same game here: checked above).
      if (s.you === 1 && before?.code === s.code && !sameRoomSettings(before, s))
        remember(s.game, s.settings, before.settings);
      if (s.game === 'pexeso') {
        // The room's set starts loading in the background when the room first shows it, once per
        // room and set (the creator may change the set back and forth in the waiting room).
        const art = `${s.code}:${s.settings.set}`;
        if (!loadedArt.current.has(art)) {
          loadedArt.current.add(art);
          preloadRoomArt(s.settings.set);
        }
      } else raceSnapshot(s);
      if (e.ev) {
        let picture: string | undefined;
        if (s.game === 'pexeso' && (e.ev.k === 'pair' || e.ev.k === 'end')) {
          const old = before?.game === 'pexeso' ? before.board : [];
          const i = s.board.findIndex((c, k) => c?.found && !old[k]?.found);
          picture = i >= 0 ? (s.board[i]?.p ?? undefined) : undefined;
        }
        setNews({ seq: ++seq.current, ev: e.ev, ...(picture && { picture }) });
      }
      // A new board on this device (first deal, Play again, or a reload mid-game): a new run.
      // SCRUM-448: a race's run starts with its countdown (or a reload mid-race).
      const inGame = (r: RoomSnapshot | null) =>
        !!r && (r.phase === 'playing' || r.phase === 'countdown');
      if (inGame(s) && !inGame(before)) setBoardRun((n) => n + 1);
      const kind = viewOf(s) === 'room' ? 'code' : 'game';
      if (screenRef.current?.kind !== kind) setScreen({ kind });
    },
    [finish, roomGone, setScreen, raceSnapshot, setConn],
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
    [drop, finish, onEvent, setConn],
  );

  // A reload during a game comes back to it (same tab id = same seat). Unmounting closes the
  // connection (no socket, heartbeat or timer left behind); React's StrictMode mounts twice in
  // development, so the second mount connects again (the stored code is still there).
  useEffect(() => {
    const code = storedRoomCode();
    if (code) {
      setScreen({ kind: 'rejoin' });
      connect((c) => c.join(code, { look: look.current }));
    }
    return () => drop('close');
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once per mount
  }, []);

  /** "Games with friends" on the home screen: the list of games. */
  const openGames = () => setScreen({ kind: 'games' });
  /** A game in the game list: its hub (SCRUM-457: no settings there; the waiting room has them). */
  const openGame = (g: RoomGame) => {
    setGame(g);
    setSettings(readRemembered(g));
    setScreen({ kind: 'hub' });
  };
  const openHub = () => openGame('pexeso');
  /** SCRUM-448: Trail race in the game list: its create screen. */
  const openRace = () => openGame('trail');
  /**
   * SCRUM-456: the creator's settings change in the waiting room (every game). SCRUM-449: only
   * sent; the block shows the server's settings from its next snapshot (it ignores a change from
   * anyone else, after Start, or too soon after the last one).
   */
  const chooseSettings = (next: RoomSettings) => {
    const room = last.current;
    if (!room || room.phase !== 'waiting' || room.you !== 1) return;
    if (!settingsValid(room.game, next) || settingsEqual(room.game, next, room.settings)) return;
    client.current?.setSettings(next);
  };
  /**
   * SCRUM-448: my line changed on the race board: kept for a reload; a solved line goes to the
   * server (it measures the time). "Checking…" until its `finished` for me; if it does not
   * come within RACE_CHECK_MS (the server did not accept it, or the send was lost), the line is
   * editable again and may be sent again. SCRUM-449 (rv-app #1): never sent while the
   * connection is not open (the board is locked then; the next snapshot sends a solved line).
   */
  const drawLine = (line: Line) => {
    const room = last.current;
    const r = raceRef.current;
    if (!r || room?.game !== 'trail' || room.phase !== 'playing') return;
    const me = room.seats.find((v) => v.seat === room.you);
    if (me?.race?.state !== 'solving' || checking) return;
    setRaceLine(line);
    storeRaceLine(r.key, line);
    if (!isSolved(r.puzzle, line) || connRef.current !== 'open') return;
    if (sentLine.current === `${r.key}|${line.join(',')}`) return;
    sendSolved(r.key, line);
  };
  const latestRaceLine = useCallback(() => raceLineRef.current, []);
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
    // SCRUM-456 (Q2/Q6): a new room starts with this device's remembered settings.
    const first = readRemembered(game);
    setSettings(first);
    connect((c) => c.create(game, first, isPublic, look.current));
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
    connect((c) => c.join(code, { listed: true, look: look.current }));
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
        connect((c) => c.join(digits, { look: look.current }));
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
  /** SCRUM-448: the race's board puzzle this round (null before go). */
  const racePuzzle = race?.puzzle ?? null;
  const playAgain = () => {
    setAgainBusy(false); // a new try: the busy line goes until the server answers again
    client.current?.playAgain();
  };
  /** SCRUM-434: the creator's Start in the waiting room (the server checks who and how many). */
  const start = () => client.current?.start();
  /**
   * Leaves the room for good (the others see the seat free or left; the creator's leave cancels
   * the room for everyone, SCRUM-434). Leaving the game or its end
   * screen shows the game list (like a lesson's Back shows its level menu); any other screen
   * closes (the profile, the About page, Play alone).
   */
  const end = () => {
    drop('leave');
    storeCode(null);
    const s = screenRef.current;
    if (s) setScreen(s.kind === 'game' ? { kind: 'games' } : null);
  };
  /** "Back to menu" on the everyone-left and can't-connect screens: the game list. */
  const toGames = () => {
    drop('leave');
    storeCode(null);
    setScreen({ kind: 'games' });
  };
  /**
   * Peter (rv-app 2): leaving the waiting room as its creator cancels the game for everyone, so
   * with at least one friend seated Back asks first. Opens the question and says so (true); the
   * creator alone, a joiner (it only frees its seat) and every other screen: false.
   */
  const askCancel = () => {
    const room = last.current;
    if (screenRef.current?.kind !== 'code' || !room || room.you !== 1) return false;
    if (room.phase !== 'waiting') return false;
    if (room.seats.filter((v) => v.presence !== 'left').length < 2) return false;
    setCancelAsk(true);
    return true;
  };
  /** Browser/Android Back (useScreenRoutes): 'stay' while the creator's question is asked. */
  const popBack = (): 'stay' | 'show' => (cancelAsk || askCancel() ? 'stay' : 'show');
  /** The question's Stay (and Escape): everything stays as it was. */
  const stayInRoom = () => setCancelAsk(false);
  /** The question's "Cancel the game": the creator leaves (the server cancels it), the hub. */
  const cancelGame = () => {
    setCancelAsk(false);
    if (screenRef.current?.kind !== 'code') return;
    drop('leave');
    storeCode(null);
    setScreen({ kind: 'hub' });
  };
  /** App bar Back on the duo screens (not the game: that asks first, like every lesson). */
  const back = () => {
    const s = screenRef.current;
    if (!s) return;
    // Peter (rv-app 2): the creator with friends in the waiting room is asked first.
    if (s.kind === 'code' && askCancel()) return;
    if (s.kind === 'code' || s.kind === 'join' || s.kind === 'rejoin') {
      drop('leave');
      storeCode(null);
      setScreen(s.kind === 'rejoin' ? { kind: 'games' } : { kind: 'hub' });
    } else if (
      s.kind === 'message' &&
      s.message !== 'left' &&
      s.message !== 'offline' &&
      s.message !== 'cancelled' &&
      s.message !== 'restarted'
    )
      setScreen({ kind: 'hub' });
    else if (s.kind === 'games') setScreen(null);
    else setScreen({ kind: 'games' });
  };

  const running = useMemo<RunningLesson | null>(
    () =>
      screen?.kind === 'game' &&
      room &&
      (room.phase === 'playing' || room.phase === 'countdown' || !!room.result)
        ? {
            // rv-app 3: a finished game counts with its frozen result.
            progress: duoProgress(
              room.phase === 'playing' || room.phase === 'countdown' ? room : (endRoom ?? room),
            ),
            sounds: 'fanfare-only',
            summaryFocus: { preventScroll: true },
          }
        : null,
    [screen, room, endRoom],
  );

  return {
    screen,
    shownAt,
    room,
    /** rv-app 3: the finished game the end screen draws its ranking from (frozen per game). */
    endRoom,
    conn,
    news,
    boardRun,
    running,
    openGames,
    openHub,
    openRace,
    game,
    /**
     * SCRUM-456: the game's settings. In a room always the server's (its snapshot): the server
     * may ignore a change (e.g. one < 500 ms after the last), so a tap shows nothing until the
     * server confirms it.
     */
    settings: room?.settings ?? settings,
    chooseSettings,
    /** SCRUM-448: the race (server clock offset, puzzle, my line, checking). */
    offset,
    racePuzzle,
    raceLine,
    latestRaceLine,
    drawLine,
    checking,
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
    start,
    end,
    back,
    cancelAsk,
    popBack,
    stayInRoom,
    cancelGame,
    setLook,
    /** The room went away while this end screen showed: Play again is unavailable (and why). */
    gone,
    /** f1: the creator's Play again was refused for now (the busy line under it). */
    againBusy,
    /** A menu-like duo screen is up (not the game). */
    menuScreen: screen !== null && screen.kind !== 'game',
  };
}

export type DuoState = ReturnType<typeof useDuoState>;

/** The same room with the same settings (no new choice to remember). */
const sameRoomSettings = (a: RoomSnapshot | null, b: RoomSnapshot) =>
  !!a && a.code === b.code && a.game === b.game && settingsEqual(b.game, a.settings, b.settings);

const PHASES: readonly unknown[] = ['waiting', 'countdown', 'playing', 'ended', 'closed'];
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
 * A light shape check of a server snapshot (what the screens read; the client checks the seats
 * already): a malformed one is dropped instead of breaking the screen.
 */
function isSnapshot(s: unknown): s is RoomSnapshot {
  if (typeof s !== 'object' || s === null) return false;
  const o = s as Record<string, unknown>;
  const base =
    typeof o.code === 'string' &&
    ROOM_CODE_RE.test(o.code) &&
    PHASES.includes(o.phase) &&
    isSeat(o.you) &&
    Array.isArray(o.seats) &&
    o.seats.some((v) => (v as { seat?: unknown } | null)?.seat === o.you);
  if (!base) return false;
  // SCRUM-456: the room's settings, valid for its game (shared definition).
  if (!isRoomGame(o.game) || !settingsValid(o.game, o.settings)) return false;
  // SCRUM-448: a race: (after go) its puzzle; the rest is the client's check.
  if (o.game === 'trail')
    return (
      (o.puzzle === null || typeof o.puzzle === 'object') &&
      (o.phase !== 'playing' || (o.puzzle !== null && typeof o.goAt === 'number'))
    );
  const size = (o.settings as PexesoSettings).size;
  const board = o.board;
  const empty = o.phase !== 'playing' && o.phase !== 'ended';
  return (
    o.phase !== 'countdown' &&
    isSeat(o.turn) &&
    Array.isArray(board) &&
    (board.length === size * 2 || (empty && board.length === 0)) &&
    board.every(isCard) &&
    Array.isArray(o.open) &&
    o.open.every((i) => Number.isInteger(i)) &&
    typeof o.closing === 'boolean' &&
    (o.result === null ||
      (typeof o.result === 'object' && Array.isArray((o.result as { pairs?: unknown }).pairs)))
  );
}
