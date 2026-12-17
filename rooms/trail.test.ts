// SCRUM-447: Trail race room rules (pure functions in room.ts), with fake time and a seeded
// puzzle: level, countdown -> go, line check, server timing, round end, time limit, leaving,
// creator leaving, Play again, reload snapshot and the alarm deadlines.
import { describe, expect, it } from 'vitest';
import { generateTrail, isSolved, type TrailLevel } from '../src/logic/numberTrail';
import {
  ROOM_AWAY_MS,
  ROOM_CREATOR_GONE_MS,
  ROOM_MAX_AGE_MS,
  ROOM_WAIT_MS,
  SNAPSHOT_KEYS,
  TRAIL_COUNTDOWN_MS,
  TRAIL_LIMIT_MS,
  parseServerMessage,
  encode,
  type Seat,
  type TrailSnapshot,
} from '../shared/roomsProtocol';
import {
  connect,
  createRoom,
  disconnect,
  flip,
  isRoomState,
  leave,
  nextDeadline,
  playAgain,
  sendLine,
  setSettings,
  snapshot,
  start,
  tick,
  ROOM_SETTINGS_GAP_MS,
  type RoomState,
  type Step,
} from './room';

const T0 = 1_800_000_000_000;
const PX6 = { game: 'pexeso', settings: { size: 6, set: 'classic' } } as const;
const TABS = ['tabaaaaaaaaaaaa1', 'tabbbbbbbbbbbbb2', 'tabccccccccccccc3', 'tabdddddddddddd4'];
const LOOK = { fur: 7, background: 0, head: 5, neck: 1, eyes: 3 };

function seeded(seed = 1): () => number {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
}

const must = (s: Step): RoomState => {
  if (!s.state) throw new Error('room deleted');
  return s.state;
};
const snap = (s: RoomState, you: Seat) => snapshot(s, you) as TrailSnapshot;
/** The JSON a seat receives (what reaches the network). */
const wire = (s: RoomState, you: Seat) => encode({ t: 'state', s: snapshot(s, you), now: T0 });

function waiting(n: number, level: TrailLevel = 9): RoomState {
  let s = createRoom('1234', { game: 'trail', settings: { level } }, TABS[0], T0, false, LOOK);
  s = must(connect(s, 1, TABS[0]));
  for (let k = 1; k < n; k++) s = must(connect(s, (k + 1) as Seat, TABS[k]));
  return s;
}
const START = T0 + 1000;
const GO = START + TRAIL_COUNTDOWN_MS;
const counting = (n = 3, level: TrailLevel = 9) =>
  must(start(waiting(n, level), 1, seeded(9), START));
/** A running round (go fired with a seeded puzzle). */
const playing = (n = 3, level: TrailLevel = 9, seed = 1) =>
  must(tick(counting(n, level), GO, seeded(seed)));
const solution = (s: RoomState) => [...s.trail!.puzzle!.solution];

describe('trail room: create and the waiting room', () => {
  it('create: a trail room at the level; snapshot = exact keys, no goAt/puzzle/race yet', () => {
    const s = waiting(1, 11);
    expect(s.kind).toBe('trail');
    expect(isRoomState(structuredClone(s))).toBe(true);
    expect(snapshot(s, 1)).toEqual({
      code: '1234',
      phase: 'waiting',
      you: 1,
      seats: [{ seat: 1, look: LOOK, presence: 'here', pairs: 0, ready: true, race: null }],
      game: 'trail',
      settings: { level: 11 },
      goAt: null,
      limitMs: TRAIL_LIMIT_MS[11],
      puzzle: null,
      mine: null,
      result: null,
    });
    expect(Object.keys(snapshot(s, 1))).toEqual(SNAPSHOT_KEYS.trail);
    // the client parser takes it as is
    expect(parseServerMessage(wire(s, 1))).toMatchObject({ t: 'state', s: snapshot(s, 1) });
  });

  it('level: seat 1, waiting, a valid other level -> changed + event; else ignored', () => {
    const s = waiting(2);
    const step = setSettings(s, 1, { level: 12 }, T0);
    expect(step.changed).toBe(true);
    expect(step.ev).toEqual({ k: 'settings', settings: { level: 12 } });
    expect(snap(must(step), 2)).toMatchObject({
      settings: { level: 12 },
      limitMs: TRAIL_LIMIT_MS[12],
    });
    for (const ignored of [
      setSettings(s, 1, { level: 9 }, T0), // same level
      setSettings(s, 2, { level: 12 }, T0), // not the creator
      setSettings(s, 1, { level: 13 }, T0),
      setSettings(s, 1, { level: 8 }, T0),
      setSettings(s, 1, { level: 9.5 }, T0),
      setSettings(counting(), 1, { level: 12 }, T0), // after Start
      setSettings(playing(), 1, { level: 12 }, T0),
      setSettings(
        must(connect(createRoom('1234', PX6, TABS[0], T0), 1, TABS[0])),
        1,
        { level: 12 },
        T0,
      ),
    ]) {
      expect(ignored.changed).toBe(false);
      expect(ignored.ev).toBeUndefined();
    }
    expect(setSettings(s, 1, { level: 9 }, T0).state).toBe(s); // no new object = no write
  });

  it('review #1: a change < 500 ms after the last accepted one is ignored (no write); 600 ms apart all count', () => {
    let s = waiting(2);
    s = must(setSettings(s, 1, { level: 10 }, T0));
    expect(s.settingsAt).toBe(T0);
    const fast = setSettings(s, 1, { level: 11 }, T0 + ROOM_SETTINGS_GAP_MS - 1);
    expect(fast.state).toBe(s);
    expect(fast.changed).toBe(false);
    expect(must(setSettings(s, 1, { level: 11 }, T0 + ROOM_SETTINGS_GAP_MS)).settings).toEqual({
      level: 11,
    });
    // a child tapping L9 -> L12 at a normal speed: every tap counts
    let t = waiting(2);
    const seen: number[] = [];
    for (const [k, level] of [10, 11, 12].entries()) {
      const step = setSettings(t, 1, { level: level }, T0 + k * 600);
      expect(step.ev).toEqual({ k: 'settings', settings: { level } });
      t = must(step);
      seen.push(snap(t, 2).settings.level);
    }
    expect(seen).toEqual([10, 11, 12]);
    // never on the wire
    expect(wire(t, 1)).not.toContain('settingsAt');
    expect(Object.keys(snap(t, 1))).toEqual(SNAPSHOT_KEYS.trail);
    expect(isRoomState(structuredClone(t))).toBe(true);
  });

  it('a trail room ignores flips; a pexeso room ignores lines', () => {
    const p = playing();
    expect(flip(p, 1, 0, GO + 10).state).toBe(p);
    let px = createRoom('1234', PX6, TABS[0], T0);
    px = must(connect(must(connect(px, 1, TABS[0])), 2, TABS[1]));
    px = must(start(px, 1, seeded(1)));
    expect(sendLine(px, 1, [0, 1, 2], T0).state).toBe(px);
  });
});

describe('trail room: Start -> countdown -> go', () => {
  it('Start (creator, >= 2 ready + here): countdown, goAt = now + 3 s, no puzzle, race null, unlisted', () => {
    const w = waiting(3);
    expect(start(w, 2, seeded(1), START).state).toBe(w); // non-creator: ignored
    expect(start(waiting(1), 1, seeded(1), START).changed).toBe(false); // alone
    const step = start(w, 1, seeded(1), START);
    expect(step.ev).toEqual({ k: 'countdown' });
    const s = must(step);
    expect(s.phase).toBe('countdown');
    expect(s.trail!.goAt).toBe(START + TRAIL_COUNTDOWN_MS);
    expect(s.trail!.puzzle).toBeNull();
    for (const you of [1, 2, 3] as Seat[]) {
      const v = snap(s, you);
      expect(v.goAt).toBe(GO);
      expect(v.puzzle).toBeNull();
      expect(v.mine).toBeNull();
      expect(v.seats.map((x) => x.race)).toEqual([null, null, null]);
      expect(wire(s, you)).not.toMatch(/clues|walls|solution/);
    }
    expect(nextDeadline(s)).toBe(GO);
  });

  it('seats not ready (did not press Next game) are freed at Start, as in Pexeso', () => {
    let s = playing(3);
    for (const seat of [1, 2, 3] as Seat[]) s = must(sendLine(s, seat, solution(s), GO + 1000));
    expect(s.phase).toBe('ended');
    s = must(playAgain(s, 1, GO + 2000));
    s = must(playAgain(s, 2, GO + 2000));
    s = must(start(s, 1, seeded(1), GO + 3000));
    expect(snap(s, 1).seats.map((x) => x.seat)).toEqual([1, 2]);
  });

  it('nothing before goAt; at goAt the puzzle is generated now (seeded rng), every seat solving, event go', () => {
    const c = counting();
    expect(tick(c, GO - 1, seeded(1)).state).toBe(c);
    const step = tick(c, GO, seeded(5));
    expect(step.ev).toEqual({ k: 'go' });
    const s = must(step);
    expect(s.phase).toBe('playing');
    expect(s.trail!.puzzle).toEqual(generateTrail(9, seeded(5)));
    const views = ([1, 2, 3] as Seat[]).map((you) => snap(s, you));
    for (const v of views) {
      expect(v.puzzle).toEqual(views[0].puzzle); // identical for everyone
      expect(v.puzzle).toEqual({
        size: 4,
        clues: s.trail!.puzzle!.clues,
        walls: s.trail!.puzzle!.walls,
      });
      expect(v.seats.map((x) => x.race)).toEqual([
        { state: 'solving', ms: null },
        { state: 'solving', ms: null },
        { state: 'solving', ms: null },
      ]);
      expect(v.goAt).toBe(GO);
      expect(v.limitMs).toBe(TRAIL_LIMIT_MS[9]);
    }
    for (const you of [1, 2, 3] as Seat[]) expect(wire(s, you)).not.toContain('solution');
    expect(nextDeadline(s)).toBe(GO + TRAIL_LIMIT_MS[9]);
  });

  it('a late alarm moves goAt to when the puzzle went out', () => {
    const s = must(tick(counting(), GO + 700, seeded(5)));
    expect(s.trail!.goAt).toBe(GO + 700);
  });

  it('each level makes its own board size; a new round = a new puzzle', () => {
    for (const level of [9, 10, 11, 12] as const) {
      const s = playing(2, level);
      expect(snap(s, 1).puzzle!.size).toBe(level <= 10 ? 4 : 6);
      expect(snap(s, 1).limitMs).toBe(TRAIL_LIMIT_MS[level]);
    }
    expect(playing(2, 12, 1).trail!.puzzle).not.toEqual(playing(2, 12, 2).trail!.puzzle);
  });
});

describe('trail room: lines and server time', () => {
  it('the solved line is accepted once: finished, ms = now - goAt (server time), line kept for me only', () => {
    const s0 = playing();
    const line = solution(s0);
    expect(isSolved(s0.trail!.puzzle!, line)).toBe(true);
    const step = sendLine(s0, 2, line, GO + 12_345);
    expect(step.ev).toEqual({ k: 'finished', seat: 2, ms: 12_345 });
    const s = must(step);
    expect(s.phase).toBe('playing');
    expect(snap(s, 2).mine).toEqual(line);
    expect(snap(s, 1).mine).toBeNull();
    expect(snap(s, 3).mine).toBeNull();
    for (const you of [1, 3] as Seat[]) {
      expect(snap(s, you).seats[1].race).toEqual({ state: 'finished', ms: 12_345 });
      expect(wire(s, you)).not.toContain(JSON.stringify(line));
    }
    // a second line: ignored (no change)
    expect(sendLine(s, 2, line, GO + 20_000).state).toBe(s);
  });

  it('wrong, incomplete, malformed lines, before go, after the limit, from a left seat: ignored', () => {
    const s = playing();
    const line = solution(s);
    const ignored: number[][] = [
      [...line].reverse(), // ends on 1: not solved
      line.slice(0, -1), // incomplete
      [line[0]], // just the start
      [...line.slice(0, -1), 99], // off the board
      [...line.slice(0, -1), line[0]], // a square twice
      [],
    ];
    for (const bad of ignored) {
      const step = sendLine(s, 1, bad, GO + 1000);
      expect(step.state, JSON.stringify(bad)).toBe(s);
      expect(step.changed).toBe(false);
    }
    expect(sendLine(counting(), 1, line, GO - 1).changed).toBe(false); // before go
    expect(sendLine(s, 1, line, GO + TRAIL_LIMIT_MS[9]).changed).toBe(false); // too late
    const left = must(leave(playing(4), 4, GO + 10));
    expect(sendLine(left, 4, solution(left), GO + 20).changed).toBe(false);
    expect(sendLine(s, 4 as Seat, line, GO + 20).changed).toBe(false); // free seat
  });

  it('any valid line counts (not only the stored solution)', () => {
    // a 4x4 puzzle with no walls and clues only at both ends of a snake: the reversed-row snake
    // is another valid answer whenever it visits the clues in order.
    const s = playing();
    const p = s.trail!.puzzle!;
    const alt: number[] | null = (() => {
      // brute force: every Hamiltonian path from clue 1 on 4x4 (small), first one != solution
      const n = 16;
      const path = [p.clues[0]];
      const used = new Set(path);
      let found: number[] | null = null;
      const go = (): void => {
        if (found) return;
        if (path.length === n) {
          if (isSolved(p, path) && path.join() !== p.solution.join()) found = [...path];
          return;
        }
        const cur = path[path.length - 1];
        for (const nb of [cur - 4, cur + 4, cur % 4 ? cur - 1 : -1, cur % 4 < 3 ? cur + 1 : -1]) {
          if (nb < 0 || nb >= n || used.has(nb)) continue;
          path.push(nb);
          used.add(nb);
          go();
          path.pop();
          used.delete(nb);
        }
      };
      go();
      return found;
    })();
    if (alt) expect(sendLine(s, 1, alt, GO + 5).ev).toEqual({ k: 'finished', seat: 1, ms: 5 });
  });
});

describe('trail room: round end', () => {
  it('all finished -> ended (event end, the last finished goes out first); times in seat order', () => {
    let s = playing(3);
    const line = solution(s);
    s = must(sendLine(s, 3, line, GO + 9000));
    s = must(sendLine(s, 1, line, GO + 5000));
    const last = sendLine(s, 2, line, GO + 7000);
    expect(last.ev).toEqual({ k: 'end' });
    expect(last.before?.ev).toEqual({ k: 'finished', seat: 2, ms: 7000 });
    expect(last.before?.state.phase).toBe('playing');
    const e = must(last);
    expect(e.phase).toBe('ended');
    expect(snap(e, 1).result).toEqual({
      times: [
        { seat: 1, state: 'finished', ms: 5000 },
        { seat: 2, state: 'finished', ms: 7000 },
        { seat: 3, state: 'finished', ms: 9000 },
      ],
    });
    // the frozen board stays on reload: puzzle + my line
    expect(snap(e, 3)).toMatchObject({ phase: 'ended', mine: line, goAt: GO });
    expect(snap(e, 3).puzzle).not.toBeNull();
    expect(snap(e, 1).seats.every((x) => !x.ready)).toBe(true);
    expect(nextDeadline(e)).toBeLessThan(Infinity);
  });

  it('an away seat still solving keeps the round open; the time limit then makes it dnf', () => {
    let s = playing(3);
    const line = solution(s);
    s = must(disconnect(s, 3, GO + 100));
    s = must(sendLine(s, 1, line, GO + 2000));
    s = must(sendLine(s, 2, line, GO + 3000));
    expect(s.phase).toBe('playing');
    expect(snap(s, 1).seats[2]).toMatchObject({
      presence: 'away',
      race: { state: 'solving', ms: null },
    });
    // back after a reload: same puzzle and goAt
    const back = must(connect(s, 3, TABS[2]));
    expect(snap(back, 3)).toMatchObject({ phase: 'playing', goAt: GO, mine: null });
    expect(snap(back, 3).puzzle).toEqual(snap(s, 1).puzzle);
    const up = tick(s, GO + TRAIL_LIMIT_MS[9], seeded(1));
    expect(up.ev).toEqual({ k: 'timeup' });
    const e = must(up);
    expect(e.phase).toBe('ended');
    expect(snap(e, 1).result!.times).toEqual([
      { seat: 1, state: 'finished', ms: 2000 },
      { seat: 2, state: 'finished', ms: 3000 },
      { seat: 3, state: 'dnf', ms: null },
    ]);
    expect(snap(e, 1).seats[2].race).toEqual({ state: 'dnf', ms: null });
  });

  it('time limit with nobody finished: everyone dnf', () => {
    const e = must(tick(playing(2), GO + TRAIL_LIMIT_MS[9], seeded(1)));
    expect(snap(e, 2).result!.times.map((t) => t.state)).toEqual(['dnf', 'dnf']);
    expect(tick(playing(2), GO + TRAIL_LIMIT_MS[9] - 1, seeded(1)).changed).toBe(false);
  });

  it('a seat that leaves is not waited for: left in the times, the round ends at once', () => {
    let s = playing(3);
    const line = solution(s);
    s = must(sendLine(s, 1, line, GO + 1000));
    s = must(sendLine(s, 3, line, GO + 2000));
    const step = leave(s, 2, GO + 3000);
    expect(step.ev).toEqual({ k: 'end' });
    expect(step.before?.ev).toEqual({ k: 'left', seat: 2 });
    const e = must(step);
    expect(snap(e, 1).result!.times).toEqual([
      { seat: 1, state: 'finished', ms: 1000 },
      { seat: 2, state: 'left', ms: null },
      { seat: 3, state: 'finished', ms: 2000 },
    ]);
    expect(snap(e, 1).seats[1].presence).toBe('left');
  });

  it('away for ROOM_AWAY_MS counts as leaving (here: during a long local limit)', () => {
    let s = must(start(waitingLimit(3, 20 * 60_000), 1, seeded(1), START));
    s = must(tick(s, GO, seeded(1)));
    s = must(sendLine(s, 1, solution(s), GO + 10));
    s = must(sendLine(s, 2, solution(s), GO + 20));
    s = must(disconnect(s, 3, GO + 30));
    const step = tick(s, GO + 30 + ROOM_AWAY_MS, seeded(1));
    expect(must(step).phase).toBe('ended');
    expect(snap(must(step), 1).result!.times[2]).toEqual({ seat: 3, state: 'left', ms: null });
  });

  it('fewer than 2 seats not left: closed (during the race and the countdown)', () => {
    const s = must(leave(playing(2), 2, GO + 10));
    expect(s.phase).toBe('closed');
    expect(snap(s, 1)).toMatchObject({ phase: 'closed', puzzle: null, mine: null });
    expect(must(leave(counting(2), 2, START + 10)).phase).toBe('closed');
    // 3 players, one leaves in the countdown: the round goes on without him
    const c = must(leave(counting(3), 3, START + 10));
    expect(c.phase).toBe('countdown');
    const p = must(tick(c, GO, seeded(1)));
    expect(snap(p, 1).seats[2]).toMatchObject({ presence: 'left', race: null });
    let e = must(sendLine(p, 1, solution(p), GO + 100));
    e = must(sendLine(e, 2, solution(p), GO + 200));
    expect(e.phase).toBe('ended');
    expect(snap(e, 1).result!.times[2]).toEqual({ seat: 3, state: 'left', ms: null });
  });

  it('a seat that finished and then left keeps its time', () => {
    let s = playing(3);
    s = must(sendLine(s, 2, solution(s), GO + 4000));
    s = must(leave(s, 2, GO + 5000));
    s = must(sendLine(s, 1, solution(s), GO + 6000));
    s = must(sendLine(s, 3, solution(s), GO + 7000));
    expect(snap(s, 1).result!.times[1]).toEqual({ seat: 2, state: 'finished', ms: 4000 });
  });
});

describe('trail room: creator leaving, Next game', () => {
  it('creator leaves mid-race: the round goes on to ended; then cancelled after ROOM_CREATOR_GONE_MS', () => {
    let s = must(leave(playing(3), 1, GO + 100));
    expect(s.phase).toBe('playing');
    s = must(sendLine(s, 2, solution(s), GO + 1000));
    const end = sendLine(s, 3, solution(s), GO + 2000);
    const e = must(end);
    expect(e.phase).toBe('ended');
    expect(e.endBy).toBe(GO + 2000 + ROOM_CREATOR_GONE_MS);
    expect(snap(e, 2).result!.times[0]).toEqual({ seat: 1, state: 'left', ms: null });
    expect(playAgain(e, 2, GO + 3000).state).toBe(e); // nobody can open the next waiting room
    expect(nextDeadline(e)).toBe(GO + 2000 + ROOM_CREATOR_GONE_MS);
    const gone = tick(e, GO + 2000 + ROOM_CREATOR_GONE_MS, seeded(1));
    expect(gone).toMatchObject({ state: null, gone: 'cancelled' });
  });

  it("creator's Back in the waiting room cancels; after a round (ended) too", () => {
    expect(leave(waiting(3), 1, T0 + 5)).toMatchObject({ state: null, gone: 'cancelled' });
    let s = playing(2);
    s = must(sendLine(s, 1, solution(s), GO + 1));
    s = must(sendLine(s, 2, solution(s), GO + 2));
    expect(leave(s, 1, GO + 3)).toMatchObject({ state: null, gone: 'cancelled' });
  });

  it('Next game (creator) -> waiting: same seats, level kept, no goAt/puzzle/mine/race, result kept until Start', () => {
    let s = playing(3, 10);
    for (const seat of [1, 2, 3] as Seat[])
      s = must(sendLine(s, seat, solution(s), GO + seat * 1000));
    const result = snap(s, 1).result;
    s = must(playAgain(s, 2, GO + 5000)); // ready, still ended
    expect(s.phase).toBe('ended');
    s = must(playAgain(s, 1, GO + 6000));
    expect(s.phase).toBe('waiting');
    const v = snap(s, 1);
    expect(v).toMatchObject({
      settings: { level: 10 },
      goAt: null,
      puzzle: null,
      mine: null,
      result,
    });
    expect(v.seats.map((x) => [x.seat, x.ready, x.race])).toEqual([
      [1, true, null],
      [2, true, null],
      [3, false, null],
    ]);
    expect(s.trail!.puzzle).toBeNull();
    expect(s.trail!.races).toEqual([null, null, null, null]);
    // the creator may change the level now
    s = must(setSettings(s, 1, { level: 11 }, T0));
    // Start: a new puzzle at the next go; the old result is gone
    const c = must(start(s, 1, seeded(1), GO + 9000));
    expect(snap(c, 1).result).toBeNull();
    const p = must(tick(c, GO + 9000 + TRAIL_COUNTDOWN_MS, seeded(77)));
    expect(p.trail!.puzzle!.size).toBe(6);
    expect(snap(p, 1).seats.map((x) => x.seat)).toEqual([1, 2]);
  });
});

describe('trail room: one alarm for every deadline', () => {
  it('countdown: goAt is the earliest; playing: the limit, or an earlier away deadline', () => {
    expect(nextDeadline(waiting(2))).toBe(T0 + ROOM_WAIT_MS);
    expect(nextDeadline(counting())).toBe(GO);
    // seat 2 went away in the waiting room (ready, kept at Start): its 10 min run out first
    let s = waiting(3, 9);
    s = must(disconnect(s, 2, T0));
    const startAt = T0 + 9 * 60_000;
    s = must(start(s, 1, seeded(1), startAt));
    const go = startAt + TRAIL_COUNTDOWN_MS;
    s = must(tick(s, go, seeded(1)));
    expect(nextDeadline(s)).toBe(T0 + ROOM_AWAY_MS); // before go + 3 min
    s = must(tick(s, T0 + ROOM_AWAY_MS, seeded(1)));
    expect(snap(s, 1).seats[1].presence).toBe('left');
    expect(s.phase).toBe('playing');
    expect(nextDeadline(s)).toBe(go + TRAIL_LIMIT_MS[9]);
    // the max age still wins when it is earlier
    const old = { ...counting(), created: GO - ROOM_MAX_AGE_MS - 1 };
    expect(nextDeadline(old)).toBe(GO - 1);
  });

  it('a late alarm past go and the limit: go now, the limit at the next wake', () => {
    const late = GO + TRAIL_LIMIT_MS[9] + 5;
    const s = must(tick(counting(), late, seeded(1)));
    expect(s.phase).toBe('playing');
    expect(nextDeadline(s)).toBe(late + TRAIL_LIMIT_MS[9]); // goAt moved to the late go
  });

  it('review #4: one alarm that turns away -> left AND fires go sends the left first (before)', () => {
    // seat 3 went away in the waiting room; the countdown ends after its 10 min, one late alarm
    let s = waiting(3, 9);
    s = must(disconnect(s, 3, T0));
    const startAt = T0 + ROOM_AWAY_MS - TRAIL_COUNTDOWN_MS - 10;
    s = must(start(s, 1, seeded(1), startAt));
    const step = tick(s, T0 + ROOM_AWAY_MS, seeded(1));
    expect(step.ev).toEqual({ k: 'go' });
    expect(step.before?.ev).toEqual({ k: 'left', seat: 3 });
    expect(step.before!.state.phase).toBe('countdown');
    expect(snap(step.before!.state, 1).puzzle).toBeNull(); // nothing of the puzzle before go
    expect(snap(step.before!.state, 1).seats[2].presence).toBe('left');
    expect(must(step).trail!.races[2]).toBeNull(); // left: not in the race
  });

  it('review #4: one alarm that turns away -> left AND hits the time limit sends the left first', () => {
    // seat 3 away at go (still solving), seat 2 finished; the limit and the 10 min in one alarm
    let s = waitingLimit(3, ROOM_AWAY_MS);
    const startAt = T0 + 1000;
    s = must(start(s, 1, seeded(1), startAt));
    const go = startAt + TRAIL_COUNTDOWN_MS;
    s = must(tick(s, go, seeded(1)));
    s = must(disconnect(s, 3, go + 1));
    s = must(sendLine(s, 2, solution(s), go + 10));
    const step = tick(s, go + 1 + ROOM_AWAY_MS, seeded(1));
    expect(step.ev).toEqual({ k: 'timeup' });
    expect(step.before?.ev).toEqual({ k: 'left', seat: 3 });
    expect(step.before!.state.phase).toBe('playing');
    expect(must(step).phase).toBe('ended');
  });
});

describe('trail room: stored data', () => {
  it('stores only room data, goAt, limit, puzzle, per seat race state/ms/line (level: in settings)', () => {
    let s = playing(2);
    s = must(sendLine(s, 1, solution(s), GO + 1));
    expect(Object.keys(s.trail!).sort()).toEqual(
      ['goAt', 'limitMs', 'puzzle', 'races', 'times'].sort(),
    );
    expect(Object.keys(s.trail!.races[0]!).sort()).toEqual(['line', 'ms', 'state']);
    expect(s.settings).toEqual({ level: 9 });
    expect(JSON.stringify(s)).not.toMatch(/name|nick|account|ip"|addr/i);
    expect(isRoomState(structuredClone(s))).toBe(true);
  });
});

/** A waiting trail room with a local e2e time limit. */
function waitingLimit(n: number, limitMs: number): RoomState {
  let s = createRoom(
    '1234',
    { game: 'trail', settings: { level: 9 } },
    TABS[0],
    T0,
    false,
    null,
    limitMs,
  );
  s = must(connect(s, 1, TABS[0]));
  for (let k = 1; k < n; k++) s = must(connect(s, (k + 1) as Seat, TABS[k]));
  return s;
}

describe('trail room: local e2e time limit', () => {
  it('a limit override is kept through level changes and rounds', () => {
    let s = waitingLimit(2, 5000);
    expect(snap(s, 1).limitMs).toBe(5000);
    s = must(setSettings(s, 1, { level: 12 }, T0));
    expect(snap(s, 1).limitMs).toBe(5000);
    s = must(start(s, 1, seeded(1), START));
    s = must(tick(s, GO, seeded(1)));
    expect(nextDeadline(s)).toBe(GO + 5000);
    expect(must(tick(s, GO + 5000, seeded(1))).phase).toBe('ended');
  });
});
