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
// Env PROBE_ONLY=lobby runs only the public games part.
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
const socket = (viaProxy) => (url) =>
  new WebSocket(viaProxy ? url.replace(/^wss?:\/\/[^/]+/, PROXY) : url, {
    headers: { Origin: ORIGIN },
  });

function player(name, { viaProxy = false, id = tab() } = {}) {
  const c = createRoomClient({ url: base, tab: id, socket: socket(viaProxy), page: null });
  const p = { name, c, id, log: [], lastSend: -Infinity };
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
      sets.add(e.state.set);
      for (const c of e.state.board)
        if (c && !SET_PICTURES[e.state.set]?.includes(c.p)) foreign.add(c.p);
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
const view = (s) => JSON.stringify({ ...s, you: 0, friend: 0 });
const out = { base, origin: ORIGIN, at: new Date().toISOString(), checks: {}, problems: [] };
const check = (name, ok, detail) => {
  out.checks[name] = detail === undefined ? ok : { ok, ...detail };
  if (!ok) out.problems.push(name);
};

async function pairUp(size, set) {
  const A = player('A');
  const B = player('B', { viaProxy: true });
  const t0 = now();
  A.c.create(size, set, false);
  const w = await A.waitFor((e) => isState(e) && e.state.phase === 'waiting');
  const code = w.state.code;
  const created = now() - t0;
  const t1 = now();
  B.c.join(code);
  await B.waitFor((e) => isState(e) && e.state.phase === 'playing');
  await A.waitFor((e) => isState(e) && e.state.phase === 'playing');
  return { A, B, code, createMs: +created.toFixed(1), joinMs: +(now() - t1).toFixed(1) };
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
  Pv.c.create(6, 'classic', false);
  const pv = (await Pv.waitFor((e) => isState(e))).state.code;
  await sleep(2500);
  check('privateNeverListed', !H1.codes().includes(pv) && !H2.codes().includes(pv), { code: pv });
  Pv.c.leave();

  // public: listed on another hub within 2 s, exact shape
  const P = player('P');
  const tP = now();
  P.c.create(10, SECOND, true);
  const pc = (await P.waitFor((e) => isState(e))).state.code;
  const listedMs = await H2.until(has(pc), tP);
  await sleep(200);
  const exact = `{"v":${V},"t":"lobby","games":[{"code":"${pc}","size":10,"set":"${SECOND}"}]}`;
  const rawHit = raw.msgs.find((m) => m.includes(`"${pc}"`));
  check('publicListedWithin2s', listedMs !== null && listedMs <= 2000, { code: pc, ms: listedMs });
  check('lobbyMessageExactShape', rawHit === exact, { got: rawHit, want: exact });

  // a listed join: both play, removed from the hubs within 2 s
  const J = player('J');
  const tJ = now();
  J.c.join(pc, { listed: true });
  await J.waitFor((e) => isState(e) && e.state.phase === 'playing');
  const goneMs = await H1.until(hasNot(pc), tJ);
  check('listedJoinPlaysAndRemoves', goneMs !== null && goneMs <= 2000, { ms: goneMs });
  P.c.close();
  J.c.close();

  // creator disconnects -> unlisted; reconnects (same tab id) within the wait -> listed again
  const Q = player('Q');
  Q.c.create(6, 'classic', true);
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
    p.c.create(6, 'classic', true);
    await p.waitFor((e) => isState(e) || e.type === 'ended');
    Ps.push(p);
  }
  const P4 = player('Pub4');
  P4.c.create(6, 'classic', true);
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

  // old app (protocol 3) on /lobby: version; bad origin: 403
  const old = rawHub('v=3');
  await sleep(1500);
  check(
    'lobbyV3GetsVersion',
    old.msgs.length === 1 && JSON.parse(old.msgs[0]).t === 'version' && old.close === CLOSE.version,
    { msgs: old.msgs, close: old.close },
  );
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

if (process.env.PROBE_ONLY === 'lobby') {
  try {
    await lobbyChecks();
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
  check('gameEnds', g.final.phase === 'ended' && g.final.scores[0] + g.final.scores[1] === 15, {
    flips: g.flips,
    scores: g.final.scores,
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
      R.A.c.state.set === SECOND &&
      R.B.c.state.set === SECOND &&
      seen1.foreign.length === 0,
    { wanted: SECOND, ...seen1 },
  );

  // 2. Play again: both press -> new board, the loser starts (after a draw seat 2).
  const w = g.final.result.winner;
  const nA = R.A.log.length;
  await Promise.all([R.A.act(() => R.A.c.playAgain()), R.B.act(() => R.B.c.playAgain())]);
  const ng = await R.A.waitFor((e) => isState(e) && e.ev?.k === 'new-game', 5000, nA);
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
    ng.state.set === SECOND &&
      seenAgain.sets.length === 1 &&
      seenAgain.sets[0] === SECOND &&
      seenAgain.foreign.length === 0,
    { ...seenAgain },
  );
  check(
    'playAgainLoserStarts',
    ng.state.phase === 'playing' &&
      ng.state.turn === (w === null ? 2 : w === 1 ? 2 : 1) &&
      ng.state.board.every((c) => c === null),
    {
      winner: w,
      nextTurn: ng.state.turn,
    },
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
            friendAway: R.A.count((e) => e.type === 'friend' && e.status === 'away') > 0,
            friendBack: R.A.log.slice(nA2).some((e) => e.type === 'friend' && e.status === 'back'),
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
  await R.A.waitFor((e) => e.type === 'friend' && e.status === 'away', 10000, nA3);
  const t0 = now();
  const B2 = player('B2', { id: R.B.id });
  B2.c.join(R.code);
  const r = await B2.waitFor(isState);
  await R.A.waitFor((e) => e.type === 'friend' && e.status === 'back', 10000, nA3);
  check('reloadKeepsSeat', r.state.you === 2 && view(r.state) === view(R.A.c.state), {
    reloadToStateMs: +(r.at - t0).toFixed(0),
  });

  // 5. A third device is refused (full).
  const C = player('C');
  C.c.join(R.code);
  const cEnd = await C.waitFor((e) => e.type === 'ended', 10000);
  check('thirdDeviceFull', cEnd.reason === 'full', { reason: cEnd.reason });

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

  // 7. Leave: the other gets friend-left, the game is closed.
  const nA4 = R2.A.log.length;
  R2.B.c.leave();
  await R2.A.waitFor((e) => e.type === 'friend' && e.status === 'left', 10000, nA4);
  const closed = await R2.A.waitFor((e) => isState(e) && e.state.phase === 'closed', 10000, nA4);
  check('leaveFriendLeft', closed.state.friend === 'left');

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
    badSets[name] = await firstAnswer(`v=${V}&op=create&size=6&public=0${q}&tab=${tab()}`);
  check(
    'badSetRefused',
    Object.values(badSets).every((a) => a?.msg === 'bad' && a?.close === CLOSE.bad),
    badSets,
  );
  const v2 = await firstAnswer(`v=2&op=create&size=6&tab=${tab()}`);
  check('protocol2CreateGetsVersion', v2?.msg === 'version' && v2?.close === CLOSE.version, v2);

  // 8b. SCRUM-429: public games list (before the wrong-code limit blocks this address).
  await lobbyChecks();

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
