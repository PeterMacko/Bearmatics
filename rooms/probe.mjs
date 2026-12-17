// SCRUM-368: 2-player probe for the rooms Worker, using the app's real client module
// (src/rooms/roomClient.ts, bundled with esbuild) on Node's global WebSocket.
// Usage: node rooms/probe.mjs <rooms base url> [flipsCap]
//   local:   node rooms/probe.mjs ws://127.0.0.1:8790
//   preview: node rooms/probe.mjs wss://bearmatics-rooms-preview.pro22.workers.dev
// Player B goes through a local TCP proxy that can cut the network (silent hang or reset).
// Protocol 3 (SCRUM-391): room 1 is created with the second card set, room 2 with Classic; both
// seats must get the room's set in every state and see only its pictures (Play again too); a
// create with a missing, unknown or differently written set is refused (`bad`).
// Protocol 4 (SCRUM-429): public games list (`/lobby?v=4`, the app's lobbyClient module): a
// public create is listed on another hub within 2 s with the exact message shape, a private one
// never; a listed join removes it; the creator's disconnect unlists it and a reconnect within
// the wait relists it; the 4th public waiting game of one client is refused (`slow-down`; run
// against a server WITHOUT ROOMS_LOCAL_NO_LIMITS); a v3 hub gets `version`.
// Protocol 5 (SCRUM-437): 2-4 seats. Joins land in the waiting room; the creator starts. The
// 4-player part: join order + bear looks in the snapshot, the 5th device full, a start by a
// non-creator ignored, start with 4, a join after Start full, the player on turn goes away (turn
// passes, his turns are skipped) and comes back, a player leaves (keeps his marks, no turns),
// play to the end (cheat-free: only pictures the server revealed), Play again -> the waiting
// room with the same seats, the creator starts again; the public list row counts players
// 1 -> 2 -> 3 and is gone at 4 and on Start; the creator's Back in a waiting room cancels it
// for everyone; a v4 app gets `version` on /ws and /lobby. Counts every message and connect of
// the 4-player room's lifecycle (request budget).
// Protocol 6 (SCRUM-447): a 3-player Trail race: a public trail room is listed with its game and
// level and a level change updates the row; a start by a non-creator is ignored; Start gives the
// countdown to all 3 within 1 s with no puzzle in any raw message before go; go gives identical
// puzzles (never a solution); a wrong line is ignored; the solved line (probe-side solveTrail)
// shows as finished on the others within 2 s with the server's time; a player drops and comes
// back (same seat, goAt + puzzle); one leaves (left); the last one finishes -> ended with times;
// Next game -> waiting; a second round has another puzzle. A v5 app gets `version` on /ws and
// /lobby. Counts messages and connects of the race (request budget). Time limit: only against a
// local server started with `--var ROOMS_LOCAL_NO_LIMITS:1 --var ROOMS_LOCAL_TRAIL_LIMIT_MS:<ms>`
// (PROBE_ONLY=trail-limit); deployed servers never shorten it.
// Protocol 7 (SCRUM-456): settings through one path for both games (PROBE_ONLY=settings, also in
// the full run): Pexeso 10/second set -> 15/classic seen by both joiners within 1 s and on the
// row; a joiner's change ignored; Start = 30 classic cards; Play again keeps 15/classic; 6 -> 12
// cards. Trail L1 -> L3 -> Start = 6x6; Next game keeps it; L2 -> 4x4. 5 changes in 200 ms ->
// only the gap-allowed one goes out. A v6 app gets `version` on /ws and /lobby.
// Env PROBE_ONLY=lobby runs only the public games part; PROBE_ONLY=four only the 4-player part;
// PROBE_ONLY=trail only the trail race; PROBE_ONLY=trail-limit only the time-limit round;
// PROBE_ONLY=level-spam only the level-spam check (SCRUM-444 review #1: 20 level toggles/s for
// 3 s on a public trail room; counts accepted changes and the hub's row pushes). The full run
// does it too, after the trail race.
// Prints one JSON object with the results; exit code 1 when a check failed.
import { build } from 'esbuild';
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.argv[2] ?? 'ws://127.0.0.1:8790').replace(/\/$/, '');
const ORIGIN = process.env.PROBE_ORIGIN ?? 'http://localhost:5173';
const target = new URL(base.replace(/^ws/, 'http'));
const secure = target.protocol === 'https:';
const tPort = +target.port || (secure ? 443 : 80);

// ---- the real client module
const bundled = await build({
  stdin: {
    contents: [
      "export { createRoomClient } from './src/rooms/roomClient.ts';",
      "export { createLobbyClient } from './src/rooms/lobbyClient.ts';",
      "export { ROOMS_PROTOCOL_VERSION, CLOSE, PUBLIC_WAITING_PER_CLIENT } from './shared/roomsProtocol.ts';",
      "export { randomLook } from './shared/bearLook.ts';",
      "export { PEXESO_SETS, SET_PICTURES } from './src/logic/pexeso.ts';",
      "export { solveTrail, isSolved } from './src/logic/numberTrail.ts';",
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  write: false,
});
const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'rooms-probe-'));
writeFileSync(join(dir, 'client.mjs'), bundled.outputFiles[0].text);
const {
  createRoomClient,
  createLobbyClient,
  ROOMS_PROTOCOL_VERSION,
  CLOSE,
  PUBLIC_WAITING_PER_CLIENT,
  PEXESO_SETS,
  SET_PICTURES,
  randomLook,
  solveTrail,
  isSolved,
} = await import(pathToFileURL(join(dir, 'client.mjs')).href);
const V = ROOMS_PROTOCOL_VERSION;
/** The set that is not Classic (room 1). */
const SECOND = PEXESO_SETS.find((s) => s !== 'classic');

// ---- network-cut proxy for player B (plain ws on loopback -> ws/wss upstream)
const conns = new Set();
let down = false;
const proxy = net.createServer((c) => {
  if (down) return c.destroy();
  const u = secure
    ? tls.connect({ host: target.hostname, port: tPort, servername: target.hostname })
    : net.connect(tPort, target.hostname === 'localhost' ? '127.0.0.1' : target.hostname);
  const p = { c, u, dead: false };
  conns.add(p);
  let first = true;
  c.on('data', (d) => {
    if (p.dead) return;
    if (first) {
      first = false;
      d = Buffer.from(
        d.toString('latin1').replace(/\r\nhost: [^\r]*/i, `\r\nHost: ${target.host}`),
        'latin1',
      );
    }
    u.write(d);
  });
  u.on('data', (d) => {
    if (!p.dead) c.write(d);
  });
  const end = () => {
    conns.delete(p);
    c.destroy();
    u.destroy();
  };
  for (const s of [c, u]) {
    s.on('close', end);
    s.on('error', end);
  }
});
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
const PROXY = `ws://127.0.0.1:${proxy.address().port}`;
async function cut(kind, ms) {
  down = true;
  for (const p of conns) {
    if (kind === 'rst') {
      p.c.resetAndDestroy?.();
      p.u.destroy();
    } else p.dead = true; // silent: the old connection hangs, like a Wi-Fi switch
  }
  await sleep(ms);
  down = false;
}

// ---- helpers
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now();
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? +s[Math.floor((s.length - 1) / 2)].toFixed(1) : null;
};
const worst = (a) => (a.length ? +Math.max(...a).toFixed(1) : null);
/**
 * SCRUM-385: least time between two game messages of one player. The rooms server ignores more
 * than 20 messages per second from one socket (`MessageRate` in rooms/guard.ts, anti-spam); the
 * app itself sends at most one card tap per 300 ms (`TAP_GAP_MS.card`). Unpaced, this scripted
 * player flipped as fast as the echo came back (5 ms local, ~30 ms live), so a long winning
 * streak sent the 21st message of a second - a flip or Play again - and the server ignored it
 * (lost new game on live, flip timeout locally). 60 ms keeps it at <= 17 per second.
 */
const SEND_GAP_MS = 60;
const tab = () =>
  Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10).padEnd(8, '0');
/** Traffic of every probe socket (request budget): connects and messages sent by type. */
const traffic = { connects: 0, sent: {} };
const socket = (viaProxy, sink) => (url) => {
  const ws = new WebSocket(viaProxy ? url.replace(/^wss?:\/\/[^/]+/, PROXY) : url, {
    headers: { Origin: ORIGIN },
  });
  traffic.connects++;
  // SCRUM-447: every raw message as received (the client drops what it cannot parse).
  if (sink) ws.addEventListener('message', (e) => sink.push(String(e.data)));
  const send = ws.send.bind(ws);
  ws.send = (d) => {
    const t = d === 'hb' ? 'hb' : (JSON.parse(d).t ?? '?');
    traffic.sent[t] = (traffic.sent[t] ?? 0) + 1;
    send(d);
  };
  return ws;
};
const snapTraffic = () => ({ connects: traffic.connects, sent: { ...traffic.sent } });
const diffTraffic = (a, b) => {
  const sent = {};
  for (const k of new Set([...Object.keys(a.sent), ...Object.keys(b.sent)]))
    sent[k] = (b.sent[k] ?? 0) - (a.sent[k] ?? 0);
  return { connects: b.connects - a.connects, sent };
};

function player(name, { viaProxy = false, id = tab() } = {}) {
  const raw = [];
  const c = createRoomClient({ url: base, tab: id, socket: socket(viaProxy, raw), page: null });
  const p = { name, c, id, log: [], lastSend: -Infinity, raw };
  /** Send a game message (flip, again) no sooner than SEND_GAP_MS after this player's last one. */
  p.act = async (fn) => {
    const wait = p.lastSend + SEND_GAP_MS - now();
    if (wait > 0) await sleep(wait);
    p.lastSend = now();
    fn();
  };
  c.subscribe((e) => p.log.push({ at: now(), ...e }));
  p.count = (pred) => p.log.filter(pred).length;
  p.waitFor = async (pred, timeout = 15000, from = 0) => {
    const t0 = now();
    for (;;) {
      const hit = p.log.slice(from).find(pred);
      if (hit) return hit;
      if (now() - t0 > timeout)
        throw new Error(`${name}: timeout waiting (${pred.toString().slice(0, 90)})`);
      await sleep(5);
    }
  };
  return p;
}
const isState = (e) => e.type === 'state';
/**
 * SCRUM-391: every state either player got carries `set` and shows only that set's pictures.
 * Returns the sets seen and any picture of another set.
 */
function setsSeen(players, from = []) {
  const sets = new Set();
  const foreign = new Set();
  players.forEach((p, k) => {
    for (const e of p.log.slice(from[k] ?? 0)) {
      if (!isState(e)) continue;
      sets.add(e.state.settings.set);
      for (const c of e.state.board)
        if (c && !SET_PICTURES[e.state.settings.set]?.includes(c.p)) foreign.add(c.p);
    }
  });
  return { sets: [...sets], foreign: [...foreign] };
}
/** The first message a raw socket gets for `query` and its close code (a refused create answers
 * and closes; the close is awaited up to 2 s after the message). */
const firstAnswer = (query) =>
  new Promise((resolve) => {
    const ws = new WebSocket(`${base}/ws?${query}`, { headers: { Origin: ORIGIN } });
    let msg;
    ws.onmessage = (e) => {
      msg ??= JSON.parse(e.data).t;
      setTimeout(() => resolve({ msg, close: null }), 2000);
    };
    ws.onclose = (e) => resolve({ msg, close: e.code });
    setTimeout(() => resolve('timeout'), 5000);
  });
const view = (s) => JSON.stringify({ ...s, you: 0 });
const out = { base, origin: ORIGIN, at: new Date().toISOString(), checks: {}, problems: [] };
const check = (name, ok, detail) => {
  out.checks[name] = detail === undefined ? ok : { ok, ...detail };
  if (!ok) out.problems.push(name);
};

async function pairUp(size, set) {
  const A = player('A');
  const B = player('B', { viaProxy: true });
  const t0 = now();
  A.c.create('pexeso', { size: size, set: set }, false, null);
  const w = await A.waitFor((e) => isState(e) && e.state.phase === 'waiting');
  const code = w.state.code;
  const created = now() - t0;
  const t1 = now();
  B.c.join(code);
  await B.waitFor((e) => isState(e) && e.state.phase === 'waiting');
  await A.waitFor((e) => isState(e) && e.ev?.k === 'joined');
  const joinMs = +(now() - t1).toFixed(1);
  await A.act(() => A.c.start());
  await B.waitFor((e) => isState(e) && e.state.phase === 'playing');
  await A.waitFor((e) => isState(e) && e.state.phase === 'playing');
  return { A, B, code, createMs: +created.toFixed(1), joinMs };
}

/** Expect no message to anybody for `ms` after an illegal tap. */
async function ignored(players, tap, ms = 500) {
  const before = players.map((p) => p.log.length);
  await tap();
  await sleep(ms);
  return players.every((p, k) => p.log.length === before[k]);
}

const lat = { other: [], echo: [], closeDelay: [] };

/** One flip by the player on turn; measures send -> other screen and send -> own screen. */
async function flipAndMeasure(R, by, i) {
  const other = by === R.A ? R.B : R.A;
  const nb = by.log.length;
  const no = other.log.length;
  let t0 = 0;
  await by.act(() => {
    t0 = now();
    by.c.flip(i);
  });
  const eo = await other.waitFor(
    (e) => isState(e) && e.ev && ['flip', 'pair', 'miss', 'end'].includes(e.ev.k),
    5000,
    no,
  );
  const eb = await by.waitFor(
    (e) => isState(e) && e.ev && ['flip', 'pair', 'miss', 'end'].includes(e.ev.k),
    5000,
    nb,
  );
  lat.other.push(eo.at - t0);
  lat.echo.push(eb.at - t0);
  if (view(eo.state) !== view(eb.state)) out.problems.push(`state differs after flip ${i}`);
  return eb;
}

/** Play the whole game with perfect memory; returns flips done and illegal-tap results. */
async function playGame(R, illegal) {
  const known = new Map();
  let flips = 0;
  let st = R.A.c.state;
  const remember = (s) => s.board.forEach((c, i) => c && !c.found && known.set(i, c.p));
  while (st.phase === 'playing') {
    const by = st.turn === 1 ? R.A : R.B;
    const other = by === R.A ? R.B : R.A;
    const faceDown = st.board.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0);
    let a;
    let b;
    const byPic = new Map();
    for (const [i, p] of known) {
      if (st.board[i]?.found) continue;
      if (byPic.has(p)) [a, b] = [byPic.get(p), i];
      else byPic.set(p, i);
    }
    if (illegal && !illegal.notOnTurn) {
      illegal.notOnTurn = await ignored([R.A, R.B], () =>
        other.act(() => other.c.flip(faceDown[0])),
      );
    }
    if (a === undefined) a = faceDown.find((i) => !known.has(i));
    let e = await flipAndMeasure(R, by, a);
    flips++;
    remember(e.state);
    if (illegal && !illegal.openCard)
      illegal.openCard = await ignored([R.A, R.B], () => by.act(() => by.c.flip(a)));
    if (b === undefined) {
      const pic = e.state.board[a].p;
      b = [...known].find(([i, p]) => p === pic && i !== a)?.[0];
      if (b === undefined)
        b = e.state.board.map((c, i) => (c ? -1 : i)).find((i) => i >= 0 && !known.has(i));
    }
    e = await flipAndMeasure(R, by, b);
    flips++;
    remember(e.state);
    if (e.ev.k === 'pair' || e.ev.k === 'end') {
      known.delete(a);
      known.delete(b);
      if (illegal && !illegal.foundCard && e.ev.k === 'pair') {
        illegal.foundCard = await ignored([R.A, R.B], () => by.act(() => by.c.flip(a)));
      }
    }
    if (e.ev.k === 'miss') {
      const t0 = e.at;
      if (illegal && !illegal.duringClose) {
        const free = e.state.board.map((c, i) => (c ? -1 : i)).find((i) => i >= 0);
        illegal.duringClose = await ignored([R.A, R.B], () => by.act(() => by.c.flip(free)), 300);
      }
      const n = by.log.length;
      const t = await by.waitFor((x) => isState(x) && x.ev?.k === 'turn', 5000, n - 1);
      lat.closeDelay.push(t.at - t0);
      await other.waitFor(
        (x) => isState(x) && x.ev?.k === 'turn' && x.state.turn === t.state.turn,
        5000,
      );
    }
    st = e.ev.k === 'miss' ? by.c.state : e.state;
    if (flips > 400) throw new Error('game did not end');
  }
  return { flips, final: st };
}

// ---- SCRUM-429: public games list
/** A hub on the app's lobby client; keeps every view with its time. */
function hubClient(name) {
  const c = createLobbyClient({ baseUrl: base, socket: socket(false), page: null });
  const h = { name, c, log: [{ at: now(), view: c.view }] };
  c.subscribe((view) => h.log.push({ at: now(), view }));
  h.codes = () => h.c.view.games.map((g) => g.code);
  /** Time from `t0` until `pred(view)` holds (ms), or null after `timeout`. */
  h.until = async (pred, t0, timeout = 5000) => {
    for (;;) {
      if (pred(h.c.view)) return +(now() - t0).toFixed(0);
      if (now() - t0 > timeout) return null;
      await sleep(5);
    }
  };
  return h;
}
/** A raw lobby socket: every message as text. */
function rawHub(query = `v=${V}`) {
  const ws = new WebSocket(`${base}/lobby?${query}`, { headers: { Origin: ORIGIN } });
  const r = { ws, msgs: [], close: null };
  ws.onmessage = (e) => r.msgs.push(String(e.data));
  ws.onclose = (e) => (r.close = e.code);
  return r;
}
const has = (code) => (v) => v.status === 'open' && v.games.some((g) => g.code === code);
const hasNot = (code) => (v) => v.status === 'open' && !v.games.some((g) => g.code === code);

async function lobbyChecks() {
  const L = (out.lobby = {});
  const H1 = hubClient('H1');
  const H2 = hubClient('H2');
  const raw = rawHub();
  L.hubOpenMs = await H1.until((v) => v.status === 'open', now(), 8000);
  await H2.until((v) => v.status === 'open', now(), 8000);
  check('lobbyOpens', L.hubOpenMs !== null, { ms: L.hubOpenMs, status: H1.c.view.status });

  // private: never listed
  const Pv = player('Pv');
  Pv.c.create('pexeso', { size: 6, set: 'classic' }, false, null);
  const pv = (await Pv.waitFor((e) => isState(e))).state.code;
  await sleep(2500);
  check('privateNeverListed', !H1.codes().includes(pv) && !H2.codes().includes(pv), { code: pv });
  Pv.c.leave();

  // public: listed on another hub within 2 s, exact shape
  const P = player('P');
  const tP = now();
  P.c.create('pexeso', { size: 10, set: SECOND }, true, null);
  const pc = (await P.waitFor((e) => isState(e))).state.code;
  const listedMs = await H2.until(has(pc), tP);
  await sleep(200);
  const exact = `{"v":${V},"t":"lobby","games":[{"code":"${pc}","game":"pexeso","settings":{"size":10,"set":"${SECOND}"},"players":1}]}`;
  const rawHit = raw.msgs.find((m) => m.includes(`"${pc}"`));
  check('publicListedWithin2s', listedMs !== null && listedMs <= 2000, { code: pc, ms: listedMs });
  check('lobbyMessageExactShape', rawHit === exact, { got: rawHit, want: exact });

  // a listed join: in the waiting room, the row shows 2 players within 2 s; Start removes it
  const J = player('J');
  const tJ = now();
  J.c.join(pc, { listed: true });
  await J.waitFor((e) => isState(e) && e.state.phase === 'waiting');
  const twoMs = await H1.until(
    (v) => v.status === 'open' && v.games.some((g) => g.code === pc && g.players === 2),
    tJ,
  );
  check('listedJoinShowsTwoPlayers', twoMs !== null && twoMs <= 2000, { ms: twoMs });
  const tS = now();
  await P.act(() => P.c.start());
  await J.waitFor((e) => isState(e) && e.state.phase === 'playing');
  const goneMs = await H1.until(hasNot(pc), tS);
  check('startRemovesFromList', goneMs !== null && goneMs <= 2000, { ms: goneMs });
  P.c.close();
  J.c.close();

  // creator disconnects -> unlisted; reconnects (same tab id) within the wait -> listed again
  const Q = player('Q');
  Q.c.create('pexeso', { size: 6, set: 'classic' }, true, null);
  const qc = (await Q.waitFor((e) => isState(e))).state.code;
  await H1.until(has(qc), now());
  const tD = now();
  Q.c.close(); // socket closes without leave (phone locked)
  const unlistMs = await H1.until(hasNot(qc), tD);
  const Q2 = player('Q2', { id: Q.id });
  const tR = now();
  Q2.c.join(qc);
  await Q2.waitFor((e) => isState(e));
  const relistMs = await H1.until(has(qc), tR);
  check(
    'disconnectUnlistsReconnectRelists',
    unlistMs !== null && unlistMs <= 2000 && relistMs !== null && relistMs <= 2000,
    { unlistMs, relistMs },
  );
  const tL = now();
  Q2.c.leave();
  const leaveMs = await H1.until(hasNot(qc), tL);
  check('creatorLeaveRemoves', leaveMs !== null && leaveMs <= 2000, { ms: leaveMs });

  // limits: the 4th public waiting game of this client is refused
  const Ps = [];
  for (let k = 0; k < PUBLIC_WAITING_PER_CLIENT; k++) {
    const p = player(`Pub${k}`);
    p.c.create('pexeso', { size: 6, set: 'classic' }, true, null);
    await p.waitFor((e) => isState(e) || e.type === 'ended');
    Ps.push(p);
  }
  const P4 = player('Pub4');
  P4.c.create('pexeso', { size: 6, set: 'classic' }, true, null);
  const p4 = await P4.waitFor((e) => isState(e) || e.type === 'ended');
  const okFirst = Ps.every((p) => p.c.state?.phase === 'waiting');
  check('fourthPublicRefused', okFirst && p4.type === 'ended' && p4.reason === 'slow-down', {
    firstThree: okFirst,
    fourth: p4.type === 'ended' ? p4.reason : 'created',
  });
  await H1.until((v) => Ps.every((p) => v.games.some((g) => g.code === p.c.state?.code)), now());
  L.listedAtOnce = H1.c.view.games.length;
  for (const p of Ps) p.c.leave();
  if (p4.type !== 'ended') P4.c.leave();
  await H1.until((v) => v.status === 'open' && v.games.length === 0, now());

  // old apps (protocol 3 and 4) on /lobby: version; bad origin: 403
  for (const ov of [3, 4]) {
    const old = rawHub(`v=${ov}`);
    await sleep(1500);
    check(
      `lobbyV${ov}GetsVersion`,
      old.msgs.length === 1 &&
        JSON.parse(old.msgs[0]).t === 'version' &&
        old.close === CLOSE.version,
      { msgs: old.msgs, close: old.close },
    );
  }
  const status = await upgradeStatus('/lobby?v=' + V, 'https://evil.example');
  check('lobbyBadOrigin403', status === 403, { status });
  L.hubViews = H1.log.length;
  L.rawMessages = raw.msgs.length;
  H1.c.close();
  H2.c.close();
  raw.ws.close();
}

/** HTTP status of a WebSocket upgrade to `path` with `origin`. */
function upgradeStatus(path, origin) {
  return new Promise((resolve) => {
    const lib = secure ? https : http;
    const req = lib.request(
      {
        host: target.hostname,
        port: tPort,
        path,
        headers: {
          Origin: origin,
          Upgrade: 'websocket',
          Connection: 'Upgrade',
          'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
          'Sec-WebSocket-Version': '13',
        },
      },
      (res) => resolve(res.statusCode),
    );
    req.on('upgrade', (res, s) => {
      s.destroy();
      resolve(res.statusCode);
    });
    req.on('error', (e) => resolve(String(e)));
    req.end();
  });
}

// ---- SCRUM-437: 4 players
async function fourPlayers() {
  const F = (out.four = {});
  const t0traffic = snapTraffic();
  const tStart = now();
  const H = hubClient('H4');
  await H.until((v) => v.status === 'open', now(), 8000);
  const looks = [randomLook(), null, randomLook(), randomLook()];
  const P = [player('F1'), player('F2'), player('F3'), player('F4')];
  /** The players by seat (index 0 = seat 1); P[k] takes seat k + 1 by join order. */
  const bySeat = (seat) => G.seats[seat - 1];
  const G = { seats: [...P], known: new Map(), turns: [] };
  P[0].c.create('pexeso', { size: 6, set: 'classic' }, true, looks[0]);
  const code = (await P[0].waitFor(isState)).state.code;
  F.code = code;
  const rowPlayers = () => H.c.view.games.find((g) => g.code === code)?.players ?? 0;
  const counts = [];
  counts.push((await H.until(has(code), now())) !== null ? rowPlayers() : 'missing');
  for (let k = 1; k < 4; k++) {
    P[k].c.join(code, { look: looks[k] });
    const st = await P[k].waitFor(isState);
    if (st.state.you !== k + 1) out.problems.push(`four: join ${k + 1} got seat ${st.state.you}`);
    if (k < 3) {
      await H.until(
        (v) => v.status === 'open' && v.games.some((g) => g.code === code && g.players === k + 1),
        now(),
      );
      counts.push(rowPlayers());
    }
  }
  const goneAt4 = await H.until(hasNot(code), now());
  check(
    'fourLobbyPlayers123GoneAt4',
    counts.join() === '1,2,3' && goneAt4 !== null && goneAt4 <= 2000,
    {
      counts,
      goneAt4Ms: goneAt4,
    },
  );
  await P[0].waitFor((e) => isState(e) && e.state.seats.length === 4);
  const seats = P[0].c.state.seats;
  check(
    'fourJoinOrderAndLooks',
    seats.map((x) => x.seat).join() === '1,2,3,4' &&
      seats.every((x, k) => JSON.stringify(x.look) === JSON.stringify(looks[k])) &&
      P.every((p, k) => p.c.state.you === k + 1),
    { seats: seats.map((x) => ({ seat: x.seat, look: x.look, presence: x.presence })) },
  );
  // 5th = full
  const P5 = player('F5');
  P5.c.join(code);
  const e5 = await P5.waitFor((e) => e.type === 'ended', 10000);
  check('fifthDeviceFull', e5.reason === 'full', { reason: e5.reason });
  // start by a non-creator: ignored (no message to anybody)
  const ign = await ignored(P, () => P[1].act(() => P[1].c.start()), 700);
  check('startByNonCreatorIgnored', ign && P[0].c.state.phase === 'waiting');
  // start with 4
  const n0 = P.map((p) => p.log.length);
  await P[0].act(() => P[0].c.start());
  await Promise.all(
    P.map((p, k) => p.waitFor((e) => isState(e) && e.ev?.k === 'start', 5000, n0[k])),
  );
  check(
    'startWithFour',
    P.every((p) => p.c.state.phase === 'playing' && p.c.state.turn === 1),
  );
  // join after Start = full
  const P6 = player('F6');
  P6.c.join(code);
  const e6 = await P6.waitFor((e) => e.type === 'ended', 10000);
  check('fourJoinAfterStartFull', e6.reason === 'full', { reason: e6.reason });

  const ref = P[0];
  const remember = (s) => s.board.forEach((c, i) => c && !c.found && G.known.set(i, c.p));
  /** One flip by `by`; waits for the echo on `by` and on the creator (ref). */
  async function flipBy(by, i) {
    const nb = by.log.length;
    const nr = ref.log.length;
    await by.act(() => by.c.flip(i));
    const pred = (e) => isState(e) && e.ev && ['flip', 'pair', 'miss', 'end'].includes(e.ev.k);
    const e = await by.waitFor(pred, 5000, nb);
    if (by !== ref) await ref.waitFor(pred, 5000, nr);
    remember(e.state);
    return e;
  }
  /** One turn by the seat on turn. `want`: 'pair' plays from memory, 'miss' avoids a known pair. */
  async function turn(want = 'pair') {
    const st = ref.c.state;
    const seat = st.turn;
    G.turns.push(seat);
    const by = bySeat(seat);
    const down = st.board.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0);
    let a;
    let b;
    if (want === 'pair') {
      const byPic = new Map();
      for (const [i, p] of G.known) {
        if (st.board[i]?.found) continue;
        if (byPic.has(p)) [a, b] = [byPic.get(p), i];
        else byPic.set(p, i);
      }
    }
    if (a === undefined) a = down.find((i) => !G.known.has(i)) ?? down[0];
    const nr = ref.log.length;
    let e = await flipBy(by, a);
    const pic = e.state.board[a].p;
    if (b === undefined) {
      if (want === 'pair') b = [...G.known].find(([i, p]) => p === pic && i !== a)?.[0];
      else b = [...G.known].find(([i, p]) => p !== pic && i !== a && !e.state.board[i])?.[0];
      b ??= e.state.board
        .map((c, i) => (c ? -1 : i))
        .find((i) => i >= 0 && i !== a && !(want === 'miss' && G.known.get(i) === pic));
    }
    e = await flipBy(by, b);
    if (e.ev.k === 'pair' || e.ev.k === 'end') {
      G.known.delete(a);
      G.known.delete(b);
    }
    if (e.ev.k === 'miss') await ref.waitFor((x) => isState(x) && x.ev?.k === 'turn', 5000, nr);
    return e.ev.k;
  }
  /** Miss turns until the turn moved (a lucky pair keeps it). */
  async function missTurn() {
    for (let k = 0; k < 6; k++) if ((await turn('miss')) === 'miss') return;
    throw new Error('four: no miss in 6 tries');
  }
  // rotation 1 -> 2 -> 3
  await missTurn();
  await missTurn();
  const rot = [...G.turns];
  check('fourTurnsInSeatOrder', ref.c.state.turn === 3 && rot.at(-1) === 2, { turns: rot });
  // seat 3 is on turn and goes away (closes his app): the turn passes at once to 4
  const nAway = ref.log.length;
  const tAway = now();
  P[2].c.close();
  const away = await ref.waitFor(
    (e) => isState(e) && e.ev?.k === 'away' && e.ev.seat === 3,
    10000,
    nAway,
  );
  check('onTurnAwayPassesTurn', away.state.turn === 4 && away.state.open.length === 0, {
    turn: away.state.turn,
    ms: +(away.at - tAway).toFixed(0),
  });
  const before = G.turns.length;
  await missTurn(); // 4 -> 1
  await missTurn(); // 1 -> 2
  await missTurn(); // 2 -> 4 (3 skipped)
  const skipped = G.turns.slice(before);
  check('awaySeatSkipped', !skipped.includes(3) && ref.c.state.turn === 4, {
    turns: skipped,
    now: ref.c.state.turn,
  });
  // seat 3 comes back (same tab id): back, in the rotation again
  const nBack = ref.log.length;
  const P3b = player('F3b', { id: P[2].id });
  P3b.c.join(code, { look: looks[2] });
  await P3b.waitFor(isState);
  await ref.waitFor((e) => isState(e) && e.ev?.k === 'back' && e.ev.seat === 3, 10000, nBack);
  G.seats[2] = P3b;
  check('backSameSeat', P3b.c.state.you === 3);
  const b2 = G.turns.length;
  for (let k = 0; k < 3 && ref.c.state.turn !== 3; k++) await missTurn();
  check('backInRotation', ref.c.state.turn === 3, { turns: G.turns.slice(b2) });
  // play from memory until a non-creator has a pair, then he leaves: keeps his marks
  let leaver = null;
  for (let k = 0; k < 60 && ref.c.state.phase === 'playing'; k++) {
    const s = ref.c.state;
    leaver = s.seats.find((x) => x.seat > 1 && x.pairs > 0 && x.presence === 'here')?.seat ?? null;
    if (leaver) break;
    await turn('pair');
  }
  if (leaver) {
    const nL = ref.log.length;
    const marks = ref.c.state.board
      .map((c, i) => (c?.found && c.by === leaver ? i : -1))
      .filter((i) => i >= 0);
    bySeat(leaver).c.leave();
    const left = await ref.waitFor(
      (e) => isState(e) && e.ev?.k === 'left' && e.ev.seat === leaver,
      10000,
      nL,
    );
    const tAfter = G.turns.length;
    while (ref.c.state.phase === 'playing' && G.turns.length < tAfter + 80) await turn('pair');
    const end = ref.c.state;
    check(
      'leftKeepsMarksNoTurns',
      left.state.seats.find((x) => x.seat === leaver)?.presence === 'left' &&
        marks.length > 0 &&
        marks.every((i) => end.board[i]?.found && end.board[i].by === leaver) &&
        !G.turns.slice(tAfter).includes(leaver) &&
        left.state.phase === 'playing',
      { leaver, marks: marks.length, turnsAfter: G.turns.length - tAfter },
    );
  } else {
    check('leftKeepsMarksNoTurns', false, { reason: 'no non-creator found a pair before the end' });
  }
  // the end: result pairs per seat that played to the end
  if (ref.c.state.phase === 'playing') while (ref.c.state.phase === 'playing') await turn('pair');
  const end = ref.c.state;
  // the leaver's pairs stay on his seat (and his marks on the board), not in the result
  const leftPairs = end.seats.find((x) => x.seat === leaver)?.pairs ?? 0;
  const sum = (end.result?.pairs.reduce((n, p) => n + p.pairs, 0) ?? 0) + leftPairs;
  check(
    'fourGameEnds',
    end.phase === 'ended' && sum === 6 && !end.result.pairs.some((p) => p.seat === leaver),
    {
      result: end.result,
      leftPairs,
    },
  );
  // Play again: the creator first -> waiting with the same seats (the leaver's seat freed)
  const stay = [1, 2, 3, 4].filter((x) => x !== leaver);
  const nA = ref.log.length;
  await ref.act(() => ref.c.playAgain());
  const w = await ref.waitFor((e) => isState(e) && e.state.phase === 'waiting', 5000, nA);
  const relistMs = await H.until(
    (v) => v.status === 'open' && v.games.some((g) => g.code === code && g.players === stay.length),
    now(),
  );
  check(
    'playAgainWaitingSameSeats',
    w.state.seats.map((x) => x.seat).join() === stay.join() &&
      w.state.seats.map((x) => x.ready).join() === stay.map((x) => x === 1).join() &&
      w.state.result !== null,
    { seats: w.state.seats.map((x) => [x.seat, x.ready]) },
  );
  check('playAgainRelisted', relistMs !== null && relistMs <= 2000, {
    ms: relistMs,
    players: rowPlayers(),
  });
  for (const seat of stay.slice(1)) {
    const p = bySeat(seat);
    await p.act(() => p.c.playAgain());
  }
  await ref.waitFor(
    (e) => isState(e) && e.state.phase === 'waiting' && e.state.seats.every((x) => x.ready),
    5000,
    nA,
  );
  const nS = ref.log.length;
  const tS = now();
  await ref.act(() => ref.c.start());
  const again = await ref.waitFor((e) => isState(e) && e.ev?.k === 'start', 5000, nS);
  const gone = await H.until(hasNot(code), tS);
  check(
    'creatorStartsAgain',
    again.state.phase === 'playing' &&
      again.state.seats.length === stay.length &&
      gone !== null &&
      gone <= 2000,
    { seats: again.state.seats.length, unlistedMs: gone },
  );
  F.turns = G.turns.length;
  F.lifecycleMs = +(now() - tStart).toFixed(0);
  F.traffic = diffTraffic(t0traffic, snapTraffic());
  for (const p of G.seats) p.c.close();
  P5.c.close();
  P6.c.close();

  // the creator's Back in a waiting room: cancelled for everyone
  const C = [player('C1'), player('C2'), player('C3')];
  C[0].c.create('pexeso', { size: 6, set: 'classic' }, false, null);
  const cc = (await C[0].waitFor(isState)).state.code;
  for (const p of C.slice(1)) {
    p.c.join(cc);
    await p.waitFor(isState);
  }
  C[0].c.leave();
  const ends = await Promise.all(C.slice(1).map((p) => p.waitFor((e) => e.type === 'ended', 5000)));
  check(
    'creatorBackCancelsForAll',
    ends.every((e) => e.reason === 'cancelled'),
    {
      reasons: ends.map((e) => e.reason),
    },
  );
  H.c.close();
}

// ---- SCRUM-447: Trail race (3 players)
/** A full line for a puzzle as the snapshot shows it (probe-side solver; never from the server). */
function solve(view, level) {
  return solveTrail(
    { level, size: view.size, clues: view.clues, walls: view.walls, solution: [] },
    [],
  );
}
const stateEv = (k) => (e) => isState(e) && e.ev?.k === k;
/** No state message to anybody for `ms` (pongs of the clock sample do not count). */
async function ignoredStates(players, act, ms = 500) {
  const before = players.map((p) => p.log.length);
  await act();
  await sleep(ms);
  const extra = players.flatMap((p, k) => p.log.slice(before[k]).filter(isState));
  if (extra.length)
    out.problems.push(`unexpected: ${JSON.stringify(extra.map((e) => [e.ev, e.state.phase]))}`);
  return extra.length === 0;
}

async function trailRace() {
  const T = (out.trail = {});
  const t0traffic = snapTraffic();
  const H = hubClient('HT');
  await H.until((v) => v.status === 'open', now(), 8000);
  const A = player('TA');
  const B = player('TB');
  const C = player('TC');
  A.c.create('trail', { level: 11 }, true, randomLook());
  const code = (await A.waitFor(isState)).state.code;
  T.code = code;
  const row = () => H.c.view.games.find((g) => g.code === code);
  const listedMs = await H.until(has(code), now());
  check(
    'trailListedWithGameAndLevel',
    listedMs !== null &&
      listedMs <= 2000 &&
      row()?.game === 'trail' &&
      row()?.settings.level === 11,
    {
      ms: listedMs,
      row: row(),
    },
  );
  const tL = now();
  await A.act(() => A.c.setSettings({ level: 12 }));
  const levelMs = await H.until(
    (v) => v.games.some((g) => g.code === code && g.settings.level === 12),
    tL,
  );
  check('trailLevelChangeUpdatesRow', levelMs !== null && levelMs <= 2000, {
    ms: levelMs,
    row: row(),
  });
  B.c.join(code);
  await B.waitFor(isState);
  C.c.join(code, { listed: true });
  await C.waitFor(isState);
  await A.waitFor((e) => isState(e) && e.state.seats.length === 3);
  check(
    'trailLevelSeenByAll',
    [A, B, C].every((p) => p.c.state.settings.level === 12),
    {
      levels: [A, B, C].map((p) => p.c.state.settings.level),
    },
  );
  // a start by a non-creator: nothing happens
  check(
    'trailStartByNonCreatorIgnored',
    await ignoredStates([A, B, C], () => B.act(() => B.c.start())),
  );
  // Start: the countdown on all 3 within 1 s; no puzzle before go
  const from = [A, B, C].map((p) => p.log.length);
  const rawFrom = [A, B, C].map((p) => p.raw.length);
  await A.act(() => A.c.start());
  const cds = await Promise.all(
    [A, B, C].map((p, k) => p.waitFor(stateEv('countdown'), 5000, from[k])),
  );
  const spread = Math.max(...cds.map((e) => e.at)) - Math.min(...cds.map((e) => e.at));
  const plannedGoAt = cds[0].state.goAt;
  check(
    'trailCountdownAllWithin1s',
    spread <= 1000 && cds.every((e) => e.state.goAt === plannedGoAt),
    {
      spreadMs: +spread.toFixed(1),
    },
  );
  const gos = await Promise.all([A, B, C].map((p, k) => p.waitFor(stateEv('go'), 10000, from[k])));
  // goAt of the round (a late alarm moves it to when the puzzle went out)
  const goAt = gos[0].state.goAt;
  T.goAtMovedMs = goAt - plannedGoAt;
  const beforeGo = [A, B, C].flatMap((p, k) => {
    const goIdx = p.raw.findIndex((m, i) => i >= rawFrom[k] && m.includes('"k":"go"'));
    return p.raw.slice(rawFrom[k], goIdx);
  });
  check(
    'trailNoPuzzleBeforeGo',
    beforeGo.length >= 3 && beforeGo.every((m) => !/clues|walls/.test(m)),
    {
      messagesBeforeGo: beforeGo.length,
    },
  );
  const puzzles = gos.map((e) => JSON.stringify(e.state.puzzle));
  check(
    'trailIdenticalPuzzles',
    puzzles.every((p) => p === puzzles[0]) && gos[0].state.puzzle.size === 6,
    {
      clues: gos[0].state.puzzle.clues.length,
      walls: gos[0].state.puzzle.walls.length,
    },
  );
  // the go message reaches the players this long after goAt (server clock; alarm + generation + network)
  T.goLateMs = gos.map((e) => {
    const p = [A, B, C][gos.indexOf(e)];
    return Math.round(p.c.serverNow() - (now() - e.at) - plannedGoAt);
  });
  const view = gos[0].state.puzzle;
  const line = solve(view, 12);
  check('trailProbeSolved', !!line && isSolved({ level: 12, ...view, solution: [] }, line), {});
  // a wrong line: ignored
  check(
    'trailWrongLineIgnored',
    await ignoredStates([A, B, C], () => A.act(() => A.c.sendLine([...line].reverse()))),
  );
  // A finishes: B sees it within 2 s with the server time
  const nB = B.log.length;
  const tA = now();
  await A.act(() => A.c.sendLine(line));
  const fin = await B.waitFor(stateEv('finished'), 5000, nB);
  const finMs = now() - tA;
  check('trailFinishedSeenWithin2s', finMs <= 2000 && fin.ev.seat === 1 && fin.ev.ms > 0, {
    ms: +finMs.toFixed(1),
    serverMs: fin.ev.ms,
    race: fin.state.seats[0].race,
  });
  check(
    'trailMineOnlyMine',
    JSON.stringify(A.c.state.mine) === JSON.stringify(line) && B.c.state.mine === null,
  );
  // C drops (away) and comes back: same seat, goAt + puzzle
  const nA = A.log.length;
  C.c.close();
  await A.waitFor(stateEv('away'), 5000, nA);
  const C2 = player('TC2', { id: C.id });
  C2.c.join(code);
  const back = await C2.waitFor(isState);
  check(
    'trailReloadSameSeatGoAtPuzzle',
    back.state.you === 3 &&
      back.state.goAt === goAt &&
      JSON.stringify(back.state.puzzle) === puzzles[0] &&
      back.state.seats[2].race?.state === 'solving',
    {
      you: back.state.you,
      phase: back.state.phase,
      goAtSame: back.state.goAt === goAt,
      puzzleSame: JSON.stringify(back.state.puzzle) === puzzles[0],
      race: back.state.seats[2]?.race,
    },
  );
  // B leaves: left; the round goes on (C still solving)
  const nA2 = A.log.length;
  B.c.leave();
  const left = await A.waitFor(stateEv('left'), 5000, nA2);
  check(
    'trailLeaveShowsLeft',
    left.state.seats[1].presence === 'left' && left.state.phase === 'playing',
  );
  // C finishes: ended with times
  const nA3 = A.log.length;
  await C2.act(() => C2.c.sendLine(line));
  const end = await A.waitFor(stateEv('end'), 5000, nA3);
  const times = end.state.result?.times ?? [];
  check(
    'trailEndedWithTimes',
    end.state.phase === 'ended' &&
      times.map((t) => t.state).join() === 'finished,left,finished' &&
      times[0].ms > 0 &&
      times[2].ms >= times[0].ms,
    { times },
  );
  // no solution and no other seat's line ever on the wire
  const allRaw = [A, B, C, C2].flatMap((p) => p.raw);
  const otherLine = [B, C].flatMap((p) => p.raw).filter((m) => m.includes(JSON.stringify(line)));
  check(
    'trailNoSolutionOnWire',
    allRaw.every((m) => !m.includes('solution')) && otherLine.length === 0,
    {
      messages: allRaw.length,
    },
  );
  T.round1 = diffTraffic(t0traffic, snapTraffic());
  // Next game -> waiting (level kept); the second round has a new puzzle
  const nA4 = A.log.length;
  await A.act(() => A.c.playAgain());
  const w = await A.waitFor((e) => isState(e) && e.state.phase === 'waiting', 5000, nA4);
  check(
    'trailNextGameWaiting',
    w.state.settings.level === 12 &&
      w.state.puzzle === null &&
      w.state.goAt === null &&
      !!w.state.result,
  );
  await C2.act(() => C2.c.playAgain());
  await A.waitFor(
    (e) => isState(e) && e.state.seats.length === 2 && e.state.seats.every((x) => x.ready),
    5000,
    nA4,
  );
  const nA5 = A.log.length;
  await A.act(() => A.c.start());
  const go2 = await A.waitFor(stateEv('go'), 10000, nA5);
  check('trailSecondRoundNewPuzzle', JSON.stringify(go2.state.puzzle) !== puzzles[0], {});
  const line2 = solve(go2.state.puzzle, 12);
  await A.act(() => A.c.sendLine(line2));
  await C2.act(() => C2.c.sendLine(line2));
  const end2 = await A.waitFor(stateEv('end'), 5000, nA5);
  check('trailSecondRoundEnds', end2.state.phase === 'ended');
  T.traffic = diffTraffic(t0traffic, snapTraffic());
  for (const p of [A, C2]) p.c.close();
  H.c.close();
  // a v5 app: version on /ws and /lobby
  const v5c = await firstAnswer(`v=5&op=create&size=6&set=classic&public=0&tab=${tab()}`);
  const v5j = await firstAnswer(`v=5&op=join&code=1234&tab=${tab()}`);
  const v5l = await new Promise((resolve) => {
    const r = rawHub('v=5');
    setTimeout(() => resolve({ msgs: r.msgs, close: r.close }), 2000);
  });
  check(
    'protocol5GetsVersion',
    [v5c, v5j].every((a) => a?.msg === 'version' && a?.close === CLOSE.version) &&
      v5l.msgs.length === 1 &&
      JSON.parse(v5l.msgs[0]).t === 'version',
    { create: v5c, join: v5j, lobby: v5l },
  );
}

/** Local server with a short trail limit only: the time limit ends the round (dnf). */
async function trailLimit() {
  const T = (out.trailLimit = {});
  const A = player('LA');
  const B = player('LB');
  A.c.create('trail', { level: 9 }, false, null);
  const code = (await A.waitFor(isState)).state.code;
  B.c.join(code);
  await A.waitFor((e) => isState(e) && e.state.seats.length === 2);
  T.limitMs = A.c.state.limitMs;
  if (T.limitMs > 60_000) {
    check('trailLimitSkipped (server without a short limit)', true, { limitMs: T.limitMs });
    return;
  }
  await A.act(() => A.c.start());
  const go = await A.waitFor(stateEv('go'), 10000);
  await A.act(() => A.c.sendLine(solve(go.state.puzzle, 9)));
  const up = await B.waitFor(stateEv('timeup'), T.limitMs + 10000);
  check(
    'trailTimeLimitDnf',
    up.state.phase === 'ended' &&
      up.state.result.times.map((t) => t.state).join() === 'finished,dnf',
    { times: up.state.result.times },
  );
  for (const p of [A, B]) p.c.close();
}

/**
 * SCRUM-444 review #1: the creator of a public trail room toggles the level 20 times a second
 * for 3 s. The server takes at most one change per 500 ms, and the Lobby gets a level change at
 * most once a second (held back by the Room alarm, latest level wins): a raw hub socket counts
 * the pushes that change this room's row; the row ends at the creator's level within 2 s.
 */
async function levelSpam() {
  const S = (out.levelSpam = {});
  const raw = rawHub();
  const H = hubClient('HS');
  await H.until((v) => v.status === 'open', now(), 8000);
  const A = player('SA');
  A.c.create('trail', { level: 9 }, true, null);
  const code = (await A.waitFor(isState)).state.code;
  await H.until(has(code), now());
  const rowOf = (text) => {
    try {
      return JSON.parse(text).games?.find((g) => g.code === code) ?? null;
    } catch {
      return null;
    }
  };
  const fromRaw = raw.msgs.length;
  const fromLog = A.log.length;
  const t0 = now();
  let sent = 0;
  while (now() - t0 < 3000) {
    A.c.setSettings({ level: sent % 2 ? 11 : 10 });
    sent++;
    await sleep(50);
  }
  const spamMs = now() - t0;
  const accepted = A.log.slice(fromLog).filter(stateEv('settings')).length;
  const tEnd = now();
  const settled = await H.until(
    (v) => v.games.some((g) => g.code === code && g.settings.level === A.c.state?.settings.level),
    tEnd,
    4000,
  );
  await sleep(2500); // a held-back sync that comes late would show here
  let last = null;
  let rowPushes = 0;
  for (const text of raw.msgs.slice(fromRaw)) {
    const r = rowOf(text);
    if (r && last && r.settings.level !== last.settings.level) rowPushes++;
    if (r) last = r;
  }
  Object.assign(S, {
    code,
    sent,
    spamMs: +spamMs.toFixed(0),
    perSecond: +((sent * 1000) / spamMs).toFixed(1),
    acceptedLevelChanges: accepted,
    hubMessages: raw.msgs.length - fromRaw,
    rowLevelPushes: rowPushes,
    finalRow: last,
    creatorLevel: A.c.state?.settings.level ?? null,
    rowSettledAfterSpamMs: settled,
    creatorSocket: A.c.status ?? null,
  });
  check('levelSpamThrottled', accepted >= 2 && accepted <= Math.ceil(spamMs / 500) + 1, {
    accepted,
    sent,
  });
  check('levelSpamLobbyCoalesced', rowPushes <= Math.ceil(spamMs / 1000) + 1, {
    rowPushes,
  });
  check(
    'levelSpamRowEndsAtCreatorLevel',
    settled !== null && settled <= 2000 && last?.settings.level === A.c.state?.settings.level,
    { settled, row: last, creatorLevel: A.c.state?.settings.level },
  );
  A.c.close();
  H.c.close();
  raw.ws.close();
}

/**
 * SCRUM-456 (protocol 7): settings in the waiting room through the one settings path, for both
 * games. Pexeso: a public room 10 / second set, 2 joiners; the hub row shows it; the creator
 * changes to 15 / classic -> both joiners see the `settings` event within 1 s and the row follows;
 * a joiner's change is ignored; Start deals 30 classic cards; Play again keeps 15 / classic;
 * 6 -> the next Start deals 12 cards. Trail: L1 -> L3 -> Start = 6x6; Next game keeps L3; L2 ->
 * Start = 4x4. Rapid: 5 changes in 200 ms from the creator -> only the gap-allowed one goes out.
 */
async function settingsFlow() {
  const S = (out.settings = {});
  const t0traffic = snapTraffic();
  const raw = rawHub();
  const H = hubClient('HG');
  await H.until((v) => v.status === 'open', now(), 8000);
  const evSettings = stateEv('settings');
  const latSaved = { other: lat.other.length, echo: lat.echo.length, close: lat.closeDelay.length };

  // ---- Pexeso
  const A = player('GA');
  const B = player('GB');
  const C = player('GC');
  A.c.create('pexeso', { size: 10, set: SECOND }, true, null);
  const code = (await A.waitFor(isState)).state.code;
  S.pexesoCode = code;
  B.c.join(code);
  await B.waitFor(isState);
  C.c.join(code, { listed: true });
  await C.waitFor(isState);
  await A.waitFor((e) => isState(e) && e.state.seats.length === 3);
  const row = () => H.c.view.games.find((g) => g.code === code);
  const rowMs = await H.until(
    (v) =>
      v.games.some(
        (g) =>
          g.code === code && g.players === 3 && g.settings.size === 10 && g.settings.set === SECOND,
      ),
    now(),
  );
  check('settingsRowShowsStart', rowMs !== null, { row: row() });
  const rowRaw = raw.msgs.filter((m) => m.includes(`"code":"${code}"`)).at(-1) ?? '';
  check(
    'settingsRowExactShape',
    rowRaw.includes(
      `{"code":"${code}","game":"pexeso","settings":{"size":10,"set":"${SECOND}"},"players":3}`,
    ),
    { row: rowRaw },
  );
  let from = [B, C].map((p) => p.log.length);
  let t = now();
  await A.act(() => A.c.setSettings({ size: 15, set: 'classic' }));
  const seen = await Promise.all([B, C].map((p, k) => p.waitFor(evSettings, 5000, from[k])));
  const seenMs = Math.max(...seen.map((e) => e.at - t));
  check(
    'settingsJoinersSeeWithin1s',
    seenMs <= 1000 &&
      seen.every(
        (e) =>
          e.ev.settings.size === 15 &&
          e.ev.settings.set === 'classic' &&
          e.state.settings.size === 15 &&
          e.state.settings.set === 'classic',
      ),
    { ms: +seenMs.toFixed(1) },
  );
  const rowChangeMs = await H.until(
    (v) =>
      v.games.some(
        (g) => g.code === code && g.settings.size === 15 && g.settings.set === 'classic',
      ),
    t,
  );
  check('settingsRowFollows', rowChangeMs !== null && rowChangeMs <= 2000, { ms: rowChangeMs });
  // a joiner's change: ignored (no state to anybody)
  check(
    'settingsByJoinerIgnored',
    await ignoredStates([A, B, C], () => B.act(() => B.c.setSettings({ size: 6, set: SECOND }))),
  );
  check(
    'settingsByJoinerNoChange',
    A.c.state.settings.size === 15 && A.c.state.settings.set === 'classic',
  );
  // C leaves the waiting room (the 2-player game below is played with perfect memory)
  C.c.leave();
  await A.waitFor((e) => isState(e) && e.state.seats.length === 2);
  await sleep(600);
  from = [A, B].map((p) => p.log.length);
  await A.act(() => A.c.start());
  const started = await Promise.all(
    [A, B].map((p, k) =>
      p.waitFor((e) => isState(e) && e.state.phase === 'playing', 5000, from[k]),
    ),
  );
  check(
    'settingsStartDeals30Classic',
    started.every((e) => e.state.board.length === 30 && e.state.settings.set === 'classic'),
    { cards: started.map((e) => e.state.board.length) },
  );
  const R = { A, B, code };
  const g = await playGame(R, null);
  check('settingsGameEnds', g.final.phase === 'ended', { flips: g.flips });
  const seenSets = setsSeen([A, B], from);
  check(
    'settingsOnlyClassicPictures',
    seenSets.foreign.length === 0 && seenSets.sets.join() === 'classic',
    seenSets,
  );
  from = [A, B].map((p) => p.log.length);
  await A.act(() => A.c.playAgain());
  await B.act(() => B.c.playAgain());
  const w2 = await A.waitFor(
    (e) => isState(e) && e.state.phase === 'waiting' && e.state.seats.every((x) => x.ready),
    10000,
    from[0],
  );
  check(
    'settingsAgainKeeps',
    w2.state.settings.size === 15 && w2.state.settings.set === 'classic',
    { settings: w2.state.settings },
  );
  await sleep(600);
  await A.act(() => A.c.setSettings({ size: 6, set: 'classic' }));
  await B.waitFor((e) => evSettings(e) && e.ev.settings.size === 6, 5000, from[1]);
  from = [A, B].map((p) => p.log.length);
  await A.act(() => A.c.start());
  const s2 = await B.waitFor((e) => isState(e) && e.state.phase === 'playing', 5000, from[1]);
  check('settingsNextStartDeals12', s2.state.board.length === 12, { cards: s2.state.board.length });
  // ---- rapid: 5 changes in 200 ms (back in a waiting room: B leaves, A plays nothing)
  for (const p of [A, B]) p.c.close();
  const RA = player('RA');
  const RB = player('RB');
  RA.c.create('pexeso', { size: 6, set: 'classic' }, false, null);
  const rc = (await RA.waitFor(isState)).state.code;
  RB.c.join(rc);
  await RB.waitFor(isState);
  await RA.waitFor((e) => isState(e) && e.state.seats.length === 2);
  await sleep(600);
  const fromR = RB.log.length;
  const rapid = [10, 15, 10, 15, 10];
  const tr = now();
  for (const size of rapid) {
    RA.c.setSettings({ size, set: 'classic' });
    await sleep(40);
  }
  S.rapidSendMs = +(now() - tr).toFixed(0);
  await sleep(1500);
  const rapidSeen = RB.log.slice(fromR).filter(evSettings);
  check(
    'settingsRapidOnlyGapAllowed',
    S.rapidSendMs <= 250 && rapidSeen.length === 1 && RB.c.state.settings.size === 10,
    { sent: rapid.length, broadcast: rapidSeen.length, final: RB.c.state.settings },
  );
  for (const p of [RA, RB]) p.c.close();

  // ---- Trail
  const TA = player('GTA');
  const TB = player('GTB');
  TA.c.create('trail', { level: 9 }, false, null);
  const tc = (await TA.waitFor(isState)).state.code;
  TB.c.join(tc);
  await TB.waitFor(isState);
  await TA.waitFor((e) => isState(e) && e.state.seats.length === 2);
  await sleep(600);
  from = [TA, TB].map((p) => p.log.length);
  t = now();
  await TA.act(() => TA.c.setSettings({ level: 11 }));
  const tl = await TB.waitFor(evSettings, 5000, from[1]);
  check('settingsTrailLevelSeenWithin1s', tl.at - t <= 1000 && tl.state.settings.level === 11, {
    ms: +(tl.at - t).toFixed(1),
    limitMs: tl.state.limitMs,
  });
  check(
    'settingsTrailJoinerIgnored',
    await ignoredStates([TA, TB], () => TB.act(() => TB.c.setSettings({ level: 12 }))),
  );
  const round = async (level, size) => {
    const f = [TA, TB].map((p) => p.log.length);
    await TA.act(() => TA.c.start());
    const go = await Promise.all([TA, TB].map((p, k) => p.waitFor(stateEv('go'), 10000, f[k])));
    const ok = go.every((e) => e.state.puzzle.size === size && e.state.settings.level === level);
    const line = solve(go[0].state.puzzle, level);
    await TA.act(() => TA.c.sendLine(line));
    await TB.act(() => TB.c.sendLine(line));
    await TA.waitFor(stateEv('end'), 10000, f[0]);
    return { ok, size: go[0].state.puzzle.size, limitMs: go[0].state.limitMs };
  };
  const r1 = await round(11, 6);
  check('settingsTrailStartL3Is6x6', r1.ok, r1);
  from = [TA, TB].map((p) => p.log.length);
  await TA.act(() => TA.c.playAgain());
  await TB.act(() => TB.c.playAgain());
  const tw = await TA.waitFor(
    (e) => isState(e) && e.state.phase === 'waiting' && e.state.seats.every((x) => x.ready),
    10000,
    from[0],
  );
  check('settingsTrailNextGameKeeps', tw.state.settings.level === 11, {
    settings: tw.state.settings,
  });
  await sleep(600);
  await TA.act(() => TA.c.setSettings({ level: 10 }));
  await TB.waitFor((e) => evSettings(e) && e.ev.settings.level === 10, 5000, from[1]);
  const r2 = await round(10, 4);
  check('settingsTrailStartL2Is4x4', r2.ok, r2);
  for (const p of [TA, TB]) p.c.close();
  H.c.close();
  raw.ws.close();
  // the latency stats stay those of the main 2-player game
  lat.other.length = latSaved.other;
  lat.echo.length = latSaved.echo;
  lat.closeDelay.length = latSaved.close;
  S.traffic = diffTraffic(t0traffic, snapTraffic());

  // ---- a v6 app gets `version` on /ws and /lobby
  const v6c = await firstAnswer(
    `v=6&op=create&game=pexeso&size=6&set=classic&public=0&tab=${tab()}`,
  );
  const v6t = await firstAnswer(`v=6&op=create&game=trail&level=9&public=0&tab=${tab()}`);
  const v6j = await firstAnswer(`v=6&op=join&code=1234&tab=${tab()}`);
  const v6l = await new Promise((resolve) => {
    const r = rawHub('v=6');
    setTimeout(() => resolve({ msgs: r.msgs, close: r.close }), 2000);
  });
  check(
    'protocol6GetsVersion',
    [v6c, v6t, v6j].every((a) => a?.msg === 'version' && a?.close === CLOSE.version) &&
      v6l.msgs.length === 1 &&
      JSON.parse(v6l.msgs[0]).t === 'version',
    { create: v6c, createTrail: v6t, join: v6j, lobby: v6l },
  );
}

if (process.env.PROBE_ONLY === 'trail' || process.env.PROBE_ONLY === 'trail-limit') {
  try {
    if (process.env.PROBE_ONLY === 'trail') await trailRace();
    else await trailLimit();
  } catch (e) {
    out.error = String(e?.stack ?? e);
    out.problems.push('error');
  }
  out.ok = out.problems.length === 0;
  proxy.close();
  console.log(JSON.stringify(out, null, 1));
  process.exit(out.ok ? 0 : 1);
}

if (
  process.env.PROBE_ONLY === 'lobby' ||
  process.env.PROBE_ONLY === 'four' ||
  process.env.PROBE_ONLY === 'level-spam' ||
  process.env.PROBE_ONLY === 'settings'
) {
  try {
    if (process.env.PROBE_ONLY === 'lobby') await lobbyChecks();
    else if (process.env.PROBE_ONLY === 'settings') await settingsFlow();
    else if (process.env.PROBE_ONLY === 'level-spam') await levelSpam();
    else await fourPlayers();
  } catch (e) {
    out.error = String(e?.stack ?? e);
    out.problems.push('error');
  }
  out.ok = out.problems.length === 0;
  proxy.close();
  console.log(JSON.stringify(out, null, 1));
  process.exit(out.ok ? 0 : 1);
}

try {
  // 1. Create (the second card set) + join, full game with latency on every flip (15 pictures).
  const R = await pairUp(15, SECOND);
  out.room1 = { code: R.code, set: SECOND, createMs: R.createMs, joinMs: R.joinMs };
  const illegal = {};
  const g = await playGame(R, illegal);
  const pairsSum = g.final.result?.pairs.reduce((n, p) => n + p.pairs, 0);
  check('gameEnds', g.final.phase === 'ended' && pairsSum === 15, {
    flips: g.flips,
    result: g.final.result,
  });
  check(
    'sameStateBothScreens',
    view(R.A.c.state) === view(R.B.c.state) &&
      !out.problems.some((p) => p.startsWith('state differs')),
  );
  check(
    'illegalTapsIgnoredByServer',
    Object.values(illegal).every(Boolean) && Object.keys(illegal).length === 4,
    illegal,
  );
  out.latency = {
    flips: lat.other.length,
    otherScreenMedianMs: median(lat.other),
    otherScreenWorstMs: worst(lat.other),
    ownScreenMedianMs: median(lat.echo),
    ownScreenWorstMs: worst(lat.echo),
    missCloseDelayMedianMs: median(lat.closeDelay),
    missCloseDelayWorstMs: worst(lat.closeDelay),
  };
  check('medianUnder300ms', median(lat.other) < 300);
  const seen1 = setsSeen([R.A, R.B]);
  check(
    'bothSeatsSameSet',
    seen1.sets.length === 1 &&
      seen1.sets[0] === SECOND &&
      R.A.c.state.settings.set === SECOND &&
      R.B.c.state.settings.set === SECOND &&
      seen1.foreign.length === 0,
    { wanted: SECOND, ...seen1 },
  );

  // 2. Play again: both press at once -> the waiting room (both ready) -> the creator starts a
  // new board of the same set (seat 1 begins).
  const nA = R.A.log.length;
  await Promise.all([R.A.act(() => R.A.c.playAgain()), R.B.act(() => R.B.c.playAgain())]);
  await R.A.waitFor(
    (e) => isState(e) && e.state.phase === 'waiting' && e.state.seats.every((x) => x.ready),
    5000,
    nA,
  );
  const waitingAgain = R.A.c.state;
  await R.A.act(() => R.A.c.start());
  const ng = await R.A.waitFor((e) => isState(e) && e.ev?.k === 'start', 5000, nA);
  // SCRUM-391: the new board is the same set; play a few turns of it to see its pictures.
  const nB = R.B.log.length;
  for (let i = 0; i < 4; i++) {
    const s = R.A.c.state;
    if (s.phase !== 'playing') break;
    if (s.closing) {
      await sleep(1700);
      continue;
    }
    const by = s.turn === 1 ? R.A : R.B;
    await flipAndMeasure(
      R,
      by,
      s.board.findIndex((c) => c === null),
    );
  }
  const seenAgain = setsSeen([R.A, R.B], [nA, nB]);
  check(
    'playAgainKeepsSet',
    ng.state.settings.set === SECOND &&
      seenAgain.sets.length === 1 &&
      seenAgain.sets[0] === SECOND &&
      seenAgain.foreign.length === 0,
    { ...seenAgain },
  );
  check(
    'playAgainWaitingThenStart',
    waitingAgain.result?.pairs.length === 2 &&
      ng.state.phase === 'playing' &&
      ng.state.turn === 1 &&
      ng.state.result === null &&
      ng.state.seats.every((x) => x.pairs === 0) &&
      ng.state.board.every((c) => c === null),
    { waitingResult: waitingAgain.result, nextTurn: ng.state.turn },
  );
  // SCRUM-386 review: the set flips above usually leave a card open or a miss closing. Settle the
  // board for step 3 again (no card open, no miss closing, A's turn), so its "A flips while B is
  // offline" flip runs and B must get it from the snapshot (`flippedWhileAway`).
  for (let k = 0; k < 40; k++) {
    const s = R.A.c.state;
    if (s.phase !== 'playing') break;
    if (s.closing) {
      await sleep(1700);
      continue;
    }
    if (s.open.length === 0 && s.turn === 1) break;
    await flipAndMeasure(
      R,
      s.turn === 1 ? R.A : R.B,
      s.board.findIndex((c) => c === null),
    );
  }
  const settled = R.A.c.state;
  out.beforeDrops = { open: settled.open.length, closing: settled.closing, turn: settled.turn };

  // 3. Network drops on B: reset (A sees away/back) and an 8 s silent hang. Same seat and state after.
  out.drops = [];
  for (const [kind, ms] of [
    ['rst', 8000],
    ['silent', 8000],
  ]) {
    const nB = R.B.log.length;
    const nA2 = R.A.log.length;
    const tCut = now();
    const cutDone = cut(kind, ms);
    // A plays one flip while B is offline (if it is A's turn) so B must get it from the snapshot.
    await sleep(1000);
    let flippedWhileAway = null;
    const s = R.A.c.state;
    if (s.turn === 1 && s.open.length === 0) {
      flippedWhileAway = s.board.findIndex((c) => c === null);
      await R.A.act(() => R.A.c.flip(flippedWhileAway));
    }
    await cutDone;
    const back = now();
    const open = await R.B.waitFor((e) => e.type === 'status' && e.status === 'open', 45000, nB);
    const st = await R.B.waitFor((e) => isState(e), 10000, R.B.log.indexOf(open));
    await sleep(300);
    const same = view(R.A.c.state) === view(R.B.c.state);
    const awayBack =
      kind === 'rst'
        ? {
            friendAway: R.A.count((e) => isState(e) && e.ev?.k === 'away' && e.ev.seat === 2) > 0,
            friendBack: R.A.log
              .slice(nA2)
              .some((e) => isState(e) && e.ev?.k === 'back' && e.ev.seat === 2),
          }
        : {};
    out.drops.push({
      kind,
      outageMs: ms,
      detectedAfterMs: +(
        (R.B.log.slice(nB).find((e) => e.type === 'status' && e.status === 'reconnecting')?.at ??
          NaN) - tCut
      ).toFixed(0),
      playingAgainAfterNetworkBackMs: +(st.at - back).toFixed(0),
      seat: st.state.you,
      flippedWhileAway,
      sameStateAfter: same,
      ...awayBack,
    });
  }
  check(
    'dropReconnectKeepsSeatAndState',
    out.drops.every(
      (d) => d.seat === 2 && d.sameStateAfter && d.friendAway !== false && d.friendBack !== false,
    ),
    { drops: out.drops.length },
  );
  // SCRUM-386 review: the first drop flips while B is away again (the board was settled).
  check('flipWhileAway', out.drops[0]?.flippedWhileAway != null, { ...out.beforeDrops });

  // 4. Reload of B (new client, same tab id): same seat and state; A sees away then back.
  const nA3 = R.A.log.length;
  R.B.c.close();
  await R.A.waitFor((e) => isState(e) && e.ev?.k === 'away' && e.ev.seat === 2, 10000, nA3);
  const t0 = now();
  const B2 = player('B2', { id: R.B.id });
  B2.c.join(R.code);
  const r = await B2.waitFor(isState);
  await R.A.waitFor((e) => isState(e) && e.ev?.k === 'back' && e.ev.seat === 2, 10000, nA3);
  check('reloadKeepsSeat', r.state.you === 2 && view(r.state) === view(R.A.c.state), {
    reloadToStateMs: +(r.at - t0).toFixed(0),
  });

  // 5. A join after Start is refused (full).
  const C = player('C');
  C.c.join(R.code);
  const cEnd = await C.waitFor((e) => e.type === 'ended', 10000);
  check('joinAfterStartFull', cEnd.reason === 'full', { reason: cEnd.reason });

  // 6. Two rooms at the same time never mix (room 2: Classic).
  const R2 = await pairUp(6, 'classic');
  const before = [R.A.log.length, B2.log.length];
  let k = 0;
  for (let i = 0; i < 6; i++) {
    const s = R2.A.c.state;
    if (s.phase !== 'playing') break;
    const by = s.turn === 1 ? R2.A : R2.B;
    if (s.closing) {
      await sleep(1700);
      continue;
    }
    const idx = s.board.findIndex((c) => c === null);
    await flipAndMeasure(R2, by, idx);
    k++;
  }
  await sleep(500);
  const seen2 = setsSeen([R2.A, R2.B]);
  check(
    'room2ClassicBothSeats',
    seen2.sets.length === 1 && seen2.sets[0] === 'classic' && seen2.foreign.length === 0,
    { ...seen2 },
  );
  check(
    'twoRoomsIsolated',
    R2.code !== R.code && R.A.log.length === before[0] && B2.log.length === before[1],
    {
      room2: R2.code,
      room2Flips: k,
      room1MessagesMeanwhile: R.A.log.length - before[0] + B2.log.length - before[1],
    },
  );

  // 7. Leave with 2 players: the game is closed ("Everyone else left"), seat 2 shows left.
  const nA4 = R2.A.log.length;
  R2.B.c.leave();
  const closed = await R2.A.waitFor((e) => isState(e) && e.state.phase === 'closed', 10000, nA4);
  check(
    'leaveClosesTwoPlayerGame',
    closed.state.seats.find((x) => x.seat === 2)?.presence === 'left',
    { seats: closed.state.seats.map((x) => x.presence) },
  );

  // 8. Origin allowlist (403) and protocol version mismatch.
  const status = await new Promise((resolve) => {
    const lib = secure ? https : http;
    const req = lib.request(
      {
        host: target.hostname,
        port: tPort,
        path: `/ws?v=1&op=join&code=1234&tab=${tab()}`,
        headers: {
          Origin: 'https://evil.example',
          Upgrade: 'websocket',
          Connection: 'Upgrade',
          'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
          'Sec-WebSocket-Version': '13',
        },
      },
      (res) => resolve(res.statusCode),
    );
    req.on('upgrade', (res, s) => {
      s.destroy();
      resolve(res.statusCode);
    });
    req.on('error', (e) => resolve(String(e)));
    req.end();
  });
  check('badOrigin403', status === 403, { status });
  const vMsg = await new Promise((resolve) => {
    const ws = new WebSocket(`${base}/ws?v=999&op=join&code=1234&tab=${tab()}`, {
      headers: { Origin: ORIGIN },
    });
    ws.onmessage = (e) => resolve({ msg: JSON.parse(e.data) });
    ws.onclose = (e) => resolve({ close: e.code });
    setTimeout(() => resolve('timeout'), 5000);
  });
  check('versionMismatch', vMsg?.msg?.t === 'version', vMsg);
  // SCRUM-391: a create without a known set is refused (message `bad`, close 4007); a v2 create
  // gets `version` (close 4003).
  const badSets = {};
  for (const [name, q] of [
    ['missing', ''],
    ['unknown', '&set=animals'],
    ['caseVariant', '&set=Classic'],
    ['twoSets', `&set=classic&set=${SECOND}`],
  ])
    badSets[name] = await firstAnswer(
      `v=${V}&op=create&game=pexeso&size=6&public=0${q}&tab=${tab()}`,
    );
  check(
    'badSetRefused',
    Object.values(badSets).every((a) => a?.msg === 'bad' && a?.close === CLOSE.bad),
    badSets,
  );
  const v2 = await firstAnswer(`v=2&op=create&size=6&tab=${tab()}`);
  check('protocol2CreateGetsVersion', v2?.msg === 'version' && v2?.close === CLOSE.version, v2);
  // SCRUM-437: a v4 app on /ws (create, join) gets version
  const v4c = await firstAnswer(`v=4&op=create&size=6&set=classic&public=0&tab=${tab()}`);
  const v4j = await firstAnswer(`v=4&op=join&code=1234&tab=${tab()}`);
  check(
    'protocol4GetsVersion',
    [v4c, v4j].every((a) => a?.msg === 'version' && a?.close === CLOSE.version),
    { create: v4c, join: v4j },
  );
  // a look out of range is refused as bad
  const badLook = await firstAnswer(
    `v=${V}&op=create&game=pexeso&size=6&set=classic&public=0&tab=${tab()}&look=8.0.0.0.0`,
  );
  check('badLookRefused', badLook?.msg === 'bad' && badLook?.close === CLOSE.bad, badLook);

  // 8b. SCRUM-429: public games list (before the wrong-code limit blocks this address).
  await lobbyChecks();
  // 8c. SCRUM-437: 4 players.
  await fourPlayers();
  // 8d. SCRUM-447: Trail race with 3 players.
  await trailRace();
  // 8e. SCRUM-444 review #1: level spam on a public trail room.
  await levelSpam();
  // 8f. SCRUM-456: settings in the waiting room for both games (protocol 7).
  await settingsFlow();
  // 9. Wrong codes and the rate limit (last: it blocks this address for a minute).
  const used = new Set([R.code, R2.code]);
  const reasons = [];
  for (let n = 0; n < 25; n++) {
    let code;
    do code = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
    while (used.has(code));
    const W = player(`W${n}`);
    W.c.join(code);
    const e = await W.waitFor((x) => x.type === 'ended' || isState(x), 10000);
    reasons.push(e.type === 'ended' ? e.reason : `joined ${code}?`);
    if (e.type !== 'ended') W.c.close();
    if (e.reason === 'slow-down') break;
  }
  const wrongBefore = reasons.filter((x) => x === 'no-game').length;
  // even the right code is refused while slowed down
  const Q = player('Q');
  Q.c.join(R.code);
  const q = await Q.waitFor((x) => x.type === 'ended' || isState(x), 10000);
  check('wrongCodeNoGame', reasons[0] === 'no-game', { first: reasons[0] });
  check(
    'rateLimitAfter20Wrong',
    reasons.at(-1) === 'slow-down' && wrongBefore === 20 && q.reason === 'slow-down',
    {
      wrongBeforeSlowDown: wrongBefore,
      rightCodeWhileSlowed: q.type === 'ended' ? q.reason : 'joined',
    },
  );
  for (const p of [R.A, B2, R2.A, R2.B]) p.c.close();
} catch (e) {
  out.error = String(e?.stack ?? e);
  out.problems.push('error');
}
out.ok = out.problems.length === 0;
proxy.close();
for (const p of conns) {
  p.c.destroy();
  p.u.destroy();
}
console.log(JSON.stringify(out, null, 1));
process.exit(out.ok ? 0 : 1);
