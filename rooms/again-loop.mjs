// SCRUM-385: repeat "play to the end, both press Play again at once, first flip of the new
// game" with the app's real client module, and log every message on failure.
// Protocol 5 (SCRUM-437): the joiner lands in the waiting room and the creator presses Start;
// Play again (both at once) goes back to the waiting room, and the creator starts again once
// both seats are ready.
// Usage: node rooms/again-loop.mjs <rooms base url> <games> [size] [paceMs] [out.json]
//   paceMs: pause before each flip (0 = as fast as the echo allows, like probe.mjs)
// Protocol 7 (SCRUM-456): create(game, settings); the snapshot's `settings` holds size + set.
// Protocol 3 (SCRUM-391): every create sends a card set; the games take the sets in turn
// (ROOM_SET=<set> plays only that one) and a game fails when a seat sees another set (after the
// join and after Play again).
// Env PROBE_ORIGIN (default http://localhost:5173), LOOP_GAP_MS (pause between games),
// SEND_GAP_MS (least time between two game messages of one player, default 60 like probe.mjs;
// 0 = unpaced, which goes over the server's 20 messages per second per socket on long streaks).
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.argv[2] ?? 'ws://127.0.0.1:8790').replace(/\/$/, '');
const GAMES = +(process.argv[3] ?? 20);
const SIZE = +(process.argv[4] ?? 6);
const PACE = +(process.argv[5] ?? 0);
const OUT = process.argv[6];
const GAP = +(process.env.LOOP_GAP_MS ?? 0);
const SEND_GAP = +(process.env.SEND_GAP_MS ?? 60);
const ORIGIN = process.env.PROBE_ORIGIN ?? 'http://localhost:5173';

const bundled = await build({
  stdin: {
    contents: [
      "export { createRoomClient } from './src/rooms/roomClient.ts';",
      "export { PEXESO_SETS, SET_PICTURES } from './src/logic/pexeso.ts';",
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  write: false,
});
const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'rooms-loop-'));
writeFileSync(join(dir, 'client.mjs'), bundled.outputFiles[0].text);
const { createRoomClient, PEXESO_SETS } = await import(pathToFileURL(join(dir, 'client.mjs')).href);
if (process.env.ROOM_SET && !PEXESO_SETS.includes(process.env.ROOM_SET))
  throw new Error(`ROOM_SET must be one of ${PEXESO_SETS.join(', ')}`);
/** The card set of game g. */
const setOf = (g) => process.env.ROOM_SET ?? PEXESO_SETS[g % PEXESO_SETS.length];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t00 = performance.now();
const now = () => +(performance.now() - t00).toFixed(1);
const tab = () =>
  Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10).padEnd(8, '0');
const isState = (e) => e.type === 'state';

function player(name) {
  const p = { name, log: [], sent: [], lastSend: -Infinity };
  p.act = async (fn) => {
    const wait = p.lastSend + SEND_GAP - performance.now();
    if (wait > 0) await sleep(wait);
    p.lastSend = performance.now();
    fn();
  };
  const socket = (url) => {
    const ws = new WebSocket(url, { headers: { Origin: ORIGIN } });
    const send = ws.send.bind(ws);
    ws.send = (d) => {
      if (d !== 'hb') p.sent.push({ at: now(), d });
      send(d);
    };
    return ws;
  };
  p.c = createRoomClient({ url: base, tab: tab(), socket, page: null });
  p.c.subscribe((e) =>
    p.log.push(
      isState(e)
        ? {
            at: now(),
            type: 'state',
            ev: e.ev ?? null,
            phase: e.state.phase,
            turn: e.state.turn,
            ready: e.state.seats.map((x) => x.ready),
            pairs: e.state.seats.map((x) => x.pairs),
          }
        : { at: now(), ...e },
    ),
  );
  p.waitFor = async (pred, timeout, from = 0) => {
    const t0 = performance.now();
    for (;;) {
      const hit = p.log.slice(from).find(pred);
      if (hit) return hit;
      if (performance.now() - t0 > timeout) throw new Error(`${name}: timeout`);
      await sleep(2);
    }
  };
  return p;
}

/** Messages this player sent in the 1000 ms before `at` (the server's per-socket window is 1 s). */
const sentInLastSecond = (p, at) => p.sent.filter((s) => s.at > at - 1000 && s.at <= at).length;

async function flip(A, B, by, i) {
  const n = [A.log.length, B.log.length];
  if (PACE) await sleep(PACE);
  await by.act(() => by.c.flip(i));
  const pred = (e) => isState(e) && e.ev && ['flip', 'pair', 'miss', 'end'].includes(e.ev.k);
  await A.waitFor(pred, 5000, n[0]);
  await B.waitFor(pred, 5000, n[1]);
}

async function playToEnd(A, B) {
  const known = new Map();
  for (let guard = 0; guard < 400; guard++) {
    const st = A.c.state;
    if (st.phase !== 'playing') return st;
    if (st.closing) {
      const n = A.log.length;
      await A.waitFor((e) => isState(e) && e.ev?.k === 'turn', 5000, n - 1);
      await sleep(5);
      continue;
    }
    const by = st.turn === 1 ? A : B;
    const s = by.c.state;
    s.board.forEach((c, i) => c && !c.found && known.set(i, c.p));
    const down = s.board.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0);
    let pick;
    if (s.open.length === 1) {
      const pic = s.board[s.open[0]].p;
      pick = [...known].find(([i, p]) => p === pic && i !== s.open[0] && !s.board[i])?.[0];
    } else {
      const seen = new Map();
      for (const [i, p] of known) {
        if (s.board[i]) continue;
        if (seen.has(p)) pick = seen.get(p);
        else seen.set(p, i);
      }
    }
    if (pick === undefined) pick = down.find((i) => !known.has(i)) ?? down[0];
    await flip(A, B, by, pick);
  }
  throw new Error('game did not end');
}

const results = [];
const failures = [];
for (let g = 0; g < GAMES; g++) {
  const A = player('A');
  const B = player('B');
  const r = { g, stage: 'create', set: setOf(g) };
  /** Both seats show the game's card set. */
  const sameSet = (when) => {
    const seen = [A.c.state?.settings.set, B.c.state?.settings.set];
    if (seen[0] !== r.set || seen[1] !== r.set)
      throw new Error(`set ${when}: A ${seen[0]}, B ${seen[1]}, wanted ${r.set}`);
  };
  try {
    A.c.create('pexeso', { size: SIZE, set: r.set }, false, null);
    const w = await A.waitFor((e) => isState(e) && e.phase === 'waiting', 10000);
    void w;
    r.code = A.c.state.code;
    r.stage = 'join';
    B.c.join(r.code);
    await B.waitFor((e) => isState(e) && e.phase === 'waiting', 10000);
    await A.waitFor((e) => isState(e) && e.ev?.k === 'joined', 10000);
    r.stage = 'start';
    await A.act(() => A.c.start());
    await B.waitFor((e) => isState(e) && e.phase === 'playing', 10000);
    await A.waitFor((e) => isState(e) && e.phase === 'playing', 10000);
    r.stage = 'set';
    sameSet('after join');
    r.stage = 'first-flip';
    const st0 = A.c.state;
    await flip(A, B, st0.turn === 1 ? A : B, 0);
    r.stage = 'play';
    const end = await playToEnd(A, B);
    r.pairs = end.seats.map((x) => x.pairs);
    r.stage = 'again';
    const nA = A.log.length;
    const nB = B.log.length;
    const tAgain = now();
    r.sentLastSecond = [sentInLastSecond(A, tAgain), sentInLastSecond(B, tAgain)];
    await Promise.all([A.act(() => A.c.playAgain()), B.act(() => B.c.playAgain())]);
    const ready = (e) => isState(e) && e.phase === 'waiting' && e.ready.every(Boolean);
    await A.waitFor(ready, 5000, nA);
    await A.act(() => A.c.start());
    await A.waitFor((e) => isState(e) && e.ev?.k === 'start', 5000, nA);
    await B.waitFor((e) => isState(e) && e.ev?.k === 'start', 5000, nB);
    r.stage = 'set-2';
    sameSet('after Play again');
    r.stage = 'first-flip-2';
    const st1 = A.c.state;
    await flip(A, B, st1.turn === 1 ? A : B, 1);
    r.ok = true;
  } catch (e) {
    r.ok = false;
    r.error = String(e.message ?? e);
    const tail = (arr, k) => arr.slice(-k);
    failures.push({
      ...r,
      A: { sent: tail(A.sent, 30), got: tail(A.log, 30) },
      B: { sent: tail(B.sent, 30), got: tail(B.log, 30) },
    });
  }
  results.push(r);
  for (const p of [A, B]) {
    try {
      p.c.leave();
    } catch {
      // ignore
    }
  }
  if (GAP) await sleep(GAP);
}
const fails = results.filter((r) => !r.ok);
const summary = {
  base,
  games: GAMES,
  size: SIZE,
  sets: [...new Set(results.map((r) => r.set))],
  paceMs: PACE,
  sendGapMs: SEND_GAP,
  ok: results.length - fails.length,
  failed: fails.length,
  failedStages: fails.map((r) => `${r.g}:${r.stage}`),
  maxSentLastSecond: Math.max(...results.map((r) => Math.max(...(r.sentLastSecond ?? [0])))),
  okSentLastSecondMax: Math.max(
    0,
    ...results.filter((r) => r.ok).map((r) => Math.max(...(r.sentLastSecond ?? [0]))),
  ),
};
if (OUT) writeFileSync(OUT, JSON.stringify({ summary, results, failures }, null, 1));
console.log(JSON.stringify({ summary, failures: failures.slice(0, 2) }, null, 1));
process.exit(fails.length ? 1 : 0);
