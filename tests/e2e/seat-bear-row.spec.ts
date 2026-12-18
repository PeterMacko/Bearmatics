import { appendFileSync, mkdirSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { ALL_DEVICES, DEVICE, type Device } from './support/devices';
import { MOCK_ROOMS, mockBoard, mockRooms, mockSnap, openHub } from './support/duo';
import { mockSignedOut } from './support/mockApi';
import { skipTrailDemo } from './support/numberTrail';
import { signedIn } from './support/pexeso';
import { mockRace, openRaceHub, raceSnap, snakePuzzle } from './support/race';

// SCRUM-453 (owner review, Peter): "On small mobiles ... it is jumping in the list a lot because
// of changing text." Owner review 2: "move the 'who is playing' text to the next line and centre
// both. Can we have some animation when the turn passes from one player to another?"
// Both games' bear rows (the one SeatBearRow), EN signed in and SK signed out, a mocked rooms
// server:
// 1. Line changes, 4 players, upright phones + unfolded foldable: the row is centred in the
//    game's column (its places' middle = the column's middle ±2 px); every frame keeps its x
//    while the lines under the bears change (race: solving… → ✓ 1:23 / ✓ 12:34 → didn't finish;
//    Pexeso: pairs 9 → 10 → 15); the 4 bears keep one row (also at 320 px), no line cut or
//    running into the next place, no page scroll, nothing sideways. Every other defined device:
//    no frame moves while the lines change.
// 2. Pexeso turn changes, 2/3/4 players, 320x568, 360x640, 390x844, 844x390, 568x320, 884x1004,
//    1366x900: every frame keeps its x while the turn passes (and the pairs change); the turn
//    line is below the row; the row and the turn line are centred on each other and on the
//    column (±2 px), except the short landscape side column (568x320, 844x390: left, as before);
//    the turn marker ends on the new on-turn frame and is half way between the frames mid-slide;
//    no page scroll (f814da9 had 0 at all of these, probe owner2/probe-base). Reduced motion: no
//    slide.
// Negative controls (injected CSS, SEATROW_NEGATIVE=left|jump|pairs|sameline|turnleft|marker)
// prove the checks fail.

test.describe.configure({ timeout: 480_000 });

const NEGATIVE = process.env.SEATROW_NEGATIVE ?? '';
const NEGATIVE_CSS: Record<string, string> = {
  // The rows at the left again (the first owner round).
  left: '.race-side .race-bears { justify-content: flex-start !important; } .duo-practice .duo-status { align-items: flex-start !important; width: 100% !important; }',
  // Places as wide as their line again (the race row moves).
  jump: '.duo-bear[data-widest]::after { display: none !important; } .race-bear-state { width: auto !important; }',
  // A Pexeso pairs line wider than its frame and no widest pairs (the Pexeso row moves).
  pairs:
    '.duo-practice .duo-bear[data-widest]::after { display: none !important; } .duo-practice .duo-bear-pairs { width: auto !important; font-size: 3rem !important; }',
  // The turn line back beside the row where it fits (f814da9).
  sameline:
    '.duo-practice .duo-status { flex-direction: row !important; flex-wrap: wrap !important; justify-content: center !important; } .duo-practice .duo-status > .duo-turn { align-self: auto !important; }',
  // The turn line at the left under a centred row.
  turnleft: '.duo-practice .duo-status > .duo-turn { text-align: left !important; }',
  // The marker not on the on-turn frame.
  marker: '.duo-turn-marker { left: auto !important; right: -60px !important; }',
};
const DEVICES: Device[] = [DEVICE.smallPhone, DEVICE.phone360, DEVICE.phone, DEVICE.foldable];

const OUT = 'test-results/seat-bear-row.jsonl';
const record = (row: object) => {
  mkdirSync('test-results', { recursive: true });
  appendFileSync(OUT, `${JSON.stringify(row)}\n`);
};

type Probe = {
  frames: { x: number; y: number; r: number }[];
  places: { l: number; r: number }[];
  lines: { l: number; r: number; text: string }[];
  rowLeft: number;
  columnLeft: number;
  columnRight: number;
  viewW: number;
  scrollY: number;
  scrollX: number;
};

/** Where the row, its places, frames and lines are. */
const probe = (page: Page): Promise<Probe> =>
  page.evaluate(() => {
    const row = document.querySelector('.duo-bears')!;
    const box = (e: Element) => e.getBoundingClientRect();
    const round = (n: number) => Math.round(n * 100) / 100;
    return {
      frames: [...row.querySelectorAll('.seat-bear')].map((e) => ({
        x: round(box(e).left),
        y: round(box(e).top),
        r: round(box(e).right),
      })),
      places: [...row.querySelectorAll(':scope > li')].map((e) => ({
        l: round(box(e).left),
        r: round(box(e).right),
      })),
      lines: [...row.querySelectorAll(':scope > li')].map((li) => {
        // (abb3e1e had no shared line class: the games' own classes too.)
        const line = li.querySelector('.duo-bear-line, .duo-bear-pairs, .race-bear-state');
        // The text's own width (the line box may be the place's width).
        const range = document.createRange();
        if (line) range.selectNodeContents(line);
        const r = line ? range.getBoundingClientRect() : null;
        return { l: round(r?.left ?? 0), r: round(r?.right ?? 0), text: line?.textContent ?? '' };
      }),
      rowLeft: round(box(row).left),
      columnLeft: round(box(document.querySelector('.practice')!).left),
      columnRight: round(box(document.querySelector('.practice')!).right),
      viewW: document.documentElement.clientWidth,
      scrollY: document.documentElement.scrollHeight - document.documentElement.clientHeight,
      scrollX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });

/** What is wrong with one state of the row (empty = fine). */
function problems(p: Probe): string[] {
  const out: string[] = [];
  // Centred: the places' middle (first place's left .. last place's right) = the column's middle.
  const mid = (p.places[0].l + p.places[p.places.length - 1].r) / 2;
  const columnMid = (p.columnLeft + p.columnRight) / 2;
  if (Math.abs(mid - columnMid) > 2)
    out.push(`row middle ${mid.toFixed(1)} not at the column's middle ${columnMid.toFixed(1)}`);
  if (new Set(p.frames.map((f) => Math.round(f.y))).size !== 1) out.push('frames not in one row');
  if (p.frames.some((f) => f.r > p.viewW)) out.push('a frame cut at the right');
  p.lines.forEach((l, i) => {
    if (l.text && l.r > p.viewW) out.push(`line ${i + 1} cut at the right`);
    const next = p.places[i + 1];
    if (l.text && next && l.r > next.l + 0.5) out.push(`line ${i + 1} runs into place ${i + 2}`);
  });
  if (p.scrollY > 1) out.push(`page scroll ${p.scrollY}`);
  if (p.scrollX > 0) out.push(`sideways ${p.scrollX}`);
  return out;
}

async function newPage(browser: Browser, d: Device, sk: boolean) {
  const ctx = await browser.newContext({
    viewport: { width: d.width, height: d.height },
    hasTouch: d.touch,
  });
  await ctx.addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
  const page = await ctx.newPage();
  await skipTrailDemo(page);
  if (sk) await mockSignedOut(page, '401');
  else await signedIn(page);
  return page;
}

const solving = { state: 'solving', ms: null };
/** The race's line changes (seat 1 = mine, always solving: my own finish freezes the board). */
const RACE_STEPS: [string, Record<number, object>][] = [
  ['all solving', {}],
  [
    '✓ 1:23 and ✓ 12:34',
    { 2: { state: 'finished', ms: 83_000 }, 4: { state: 'finished', ms: 754_000 } },
  ],
  [
    "didn't finish",
    {
      2: { state: 'dnf', ms: null },
      3: { state: 'dnf', ms: null },
      4: { state: 'finished', ms: 754_000 },
    },
  ],
];
/** Pexeso's pairs (seat 2 on turn all the time, so no glow change). */
const PEXESO_STEPS: [string, number[]][] = [
  ['pairs 1 9 0 0', [1, 9, 0, 0]],
  ['pairs 1 10 0 0', [1, 10, 0, 0]],
  ['pairs 15 10 15 15', [15, 10, 15, 15]],
];

async function raceSteps(page: Page, sk: boolean) {
  const m = await mockRace(page);
  await page.goto(`/?rooms=${encodeURIComponent(MOCK_ROOMS)}${sk ? '&lang=sk' : ''}`);
  await openRaceHub(page, { goto: false, sk });
  await page.locator('.duo-start-private').click();
  await page.locator('.duo-waiting').waitFor();
  const p = snakePuzzle(6);
  const out: [string, Probe][] = [];
  for (const [name, states] of RACE_STEPS) {
    await m.state(
      raceSnap({
        phase: 'playing',
        level: 11,
        limitMs: 360_000,
        goAt: Date.now() - 83_000,
        puzzle: { size: 6, clues: p.clues, walls: [] },
        seats: ([1, 2, 3, 4] as const).map((seat) => ({ seat, race: states[seat] ?? solving })),
      }),
      out.length ? undefined : { k: 'go' },
    );
    await expect(page.locator('.trail-board')).toBeVisible();
    await expect(page.locator('.race-bear[data-seat="2"]')).toHaveAttribute(
      'data-race',
      (states[2] as { state?: string } | undefined)?.state ?? 'solving',
    );
    if (NEGATIVE && !out.length) await page.addStyleTag({ content: NEGATIVE_CSS[NEGATIVE] });
    await page.waitForTimeout(400);
    out.push([name, await probe(page)]);
  }
  return out;
}

async function pexesoSteps(page: Page, sk: boolean) {
  const rooms = await mockRooms(page);
  await page.goto(`/?rooms=${encodeURIComponent(MOCK_ROOMS)}${sk ? '&lang=sk' : ''}`);
  await openHub(page, { rooms: MOCK_ROOMS, sk, goto: false });
  await page.locator('.duo-start').click();
  await expect(page.locator('.seat-places')).toBeVisible();
  rooms.state(mockSnap(15, { phase: 'waiting', board: [], open: [], scores: [0, 0] }));
  const out: [string, Probe][] = [];
  for (const [name, pairs] of PEXESO_STEPS) {
    rooms.state(
      {
        code: '3061',
        size: 15,
        set: 'classic',
        phase: 'playing',
        you: 1,
        seats: pairs.map((n, i) => ({
          seat: i + 1,
          look: i === 1 ? { fur: 1, background: 1, head: 2, neck: 0, eyes: 0 } : null,
          presence: 'here',
          pairs: n,
          ready: true,
        })),
        board: mockBoard(15),
        open: [4],
        closing: false,
        turn: 2,
        result: null,
      },
      out.length ? undefined : { k: 'turn', seat: 2 },
    );
    await expect(page.locator('.duo-practice[data-players="4"]')).toBeVisible();
    await expect(page.locator('.duo-bear[data-seat="2"] .duo-bear-pairs')).toHaveText(
      String(pairs[1]),
    );
    if (NEGATIVE && !out.length) await page.addStyleTag({ content: NEGATIVE_CSS[NEGATIVE] });
    await page.waitForTimeout(400);
    out.push([name, await probe(page)]);
  }
  return out;
}

for (const d of DEVICES)
  for (const sk of [false, true])
    test(`bear row centred and steady: ${d.name} ${d.width}x${d.height} ${sk ? 'SK signed out' : 'EN signed in'}, Trail race and Pexeso, 4 players`, async ({
      browser,
    }, info) => {
      for (const game of ['race', 'pexeso'] as const) {
        const page = await newPage(browser, d, sk);
        const steps = game === 'race' ? await raceSteps(page, sk) : await pexesoSteps(page, sk);
        const where = `${game} ${d.width}x${d.height} ${sk ? 'sk' : 'en'}`;
        const first = steps[0][1].frames.map((f) => f.x);
        for (const [name, p] of steps) {
          record({
            engine: info.project.name,
            game,
            device: `${d.width}x${d.height}`,
            sk,
            step: name,
            negative: NEGATIVE || undefined,
            ...p,
          });
          expect(p.frames, `${where} ${name}: 4 frames`).toHaveLength(4);
          expect.soft(problems(p), `${where} ${name}`).toEqual([]);
          // Soft: every state's problems are listed. Every frame stays where it was in the first
          // state (the lines changed under it).
          expect
            .soft(
              p.frames.map((f, i) => Math.abs(f.x - first[i]) <= 0.5),
              `${where} ${name}: frames x ${JSON.stringify(p.frames.map((f) => f.x))} vs ${JSON.stringify(first)}`,
            )
            .toEqual([true, true, true, true]);
        }
        await page.context().close();
      }
    });

// One test per device (all 11 in one test hit the 480 s limit in Firefox on a loaded runner).
for (const d of ALL_DEVICES.filter((x) => !DEVICES.includes(x)))
  test(`every other defined device: ${d.name} ${d.width}x${d.height}, EN and SK, both games: no frame moves while the lines change`, async ({
    browser,
  }, info) => {
    for (const sk of [false, true])
      for (const game of ['race', 'pexeso'] as const) {
        const page = await newPage(browser, d, sk);
        const steps = game === 'race' ? await raceSteps(page, sk) : await pexesoSteps(page, sk);
        const where = `${game} ${d.width}x${d.height} ${sk ? 'sk' : 'en'}`;
        const first = steps[0][1].frames.map((f) => [f.x, f.y]);
        for (const [name, p] of steps) {
          record({
            engine: info.project.name,
            game,
            device: `${d.width}x${d.height}`,
            sk,
            step: name,
            ...p,
          });
          const at = p.frames.map((f) => [f.x, f.y]);
          expect
            .soft(
              at.map((xy, i) => Math.max(...xy.map((v, k) => Math.abs(v - first[i][k]))) <= 0.5),
              `${where} ${name}: frames ${JSON.stringify(at)} vs ${JSON.stringify(first)}`,
            )
            .toEqual([true, true, true, true]);
          expect.soft(p.scrollX, `${where} ${name}: sideways`).toBe(0);
        }
        await page.context().close();
      }
  });

// 2. Pexeso turn changes (owner review 2).
const TURN_DEVICES: Device[] = [
  DEVICE.smallPhone,
  DEVICE.phone360,
  DEVICE.phone,
  DEVICE.phoneLandscape,
  DEVICE.smallPhoneLandscape,
  DEVICE.foldable,
  DEVICE.desktop,
];
/** The short landscape side column keeps its left layout (row and turn line at its left). */
const sideColumn = (d: Device) => d.height <= 500;

type TurnProbe = {
  frames: { l: number; r: number; t: number }[];
  places: { l: number; r: number }[];
  row: { l: number; r: number; t: number; b: number };
  status: { l: number; r: number };
  turn: { l: number; r: number; t: number; b: number; text: string };
  marker: { x: number; t: number; b: number } | null;
  markerSeat: string | null;
  sliding: boolean;
  onTurn: { x: number; t: number } | null;
  columnMid: number;
  scrollY: number;
  scrollX: number;
};

const turnProbe = (page: Page): Promise<TurnProbe> =>
  page.evaluate(() => {
    const round = (n: number) => Math.round(n * 100) / 100;
    const box = (e: Element) => e.getBoundingClientRect();
    const row = document.querySelector('.duo-bears')!;
    const line = document.querySelector('.duo-turn')!;
    // The text's own box (the line's box is the column's width).
    const range = document.createRange();
    range.selectNodeContents(line);
    const text = range.getBoundingClientRect();
    const marker = document.querySelector('.duo-turn-marker');
    const on = document.querySelector('.duo-bears .seat-place[data-turn] .seat-bear');
    const column = box(document.querySelector('.duo-practice')!);
    return {
      frames: [...row.querySelectorAll('.seat-bear')].map((e) => ({
        l: round(box(e).left),
        r: round(box(e).right),
        t: round(box(e).top),
      })),
      places: [...row.querySelectorAll(':scope > li')].map((e) => ({
        l: round(box(e).left),
        r: round(box(e).right),
      })),
      row: {
        l: round(box(row).left),
        r: round(box(row).right),
        t: round(box(row).top),
        b: round(box(row).bottom),
      },
      status: {
        l: round(box(document.querySelector('.duo-status')!).left),
        r: round(box(document.querySelector('.duo-status')!).right),
      },
      turn: {
        l: round(text.left),
        r: round(text.right),
        t: round(text.top),
        b: round(text.bottom),
        text: line.textContent ?? '',
      },
      marker: marker
        ? {
            x: round(box(marker).left + box(marker).width / 2),
            t: round(box(marker).top),
            b: round(box(marker).bottom),
          }
        : null,
      markerSeat: marker?.closest<HTMLElement>('.duo-bear')?.dataset.seat ?? null,
      sliding: !!marker?.hasAttribute('data-slide'),
      onTurn: on ? { x: round(box(on).left + box(on).width / 2), t: round(box(on).top) } : null,
      columnMid: round(column.left + column.width / 2),
      scrollY: document.documentElement.scrollHeight - document.documentElement.clientHeight,
      scrollX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });

/** What is wrong with one turn state (empty = fine). */
function turnProblems(p: TurnProbe, d: Device, turn: number): string[] {
  const out: string[] = [];
  if (p.turn.t < p.row.b - 1) out.push(`turn line top ${p.turn.t} not below the row ${p.row.b}`);
  const rowMid = (p.places[0].l + p.places[p.places.length - 1].r) / 2;
  const turnMid = (p.turn.l + p.turn.r) / 2;
  if (sideColumn(d)) {
    if (Math.abs(p.turn.l - p.places[0].l) > 2)
      out.push(`side column: turn line left ${p.turn.l} not at the row's left ${p.places[0].l}`);
  } else {
    if (Math.abs(rowMid - turnMid) > 2)
      out.push(`row middle ${rowMid.toFixed(1)} vs turn line middle ${turnMid.toFixed(1)}`);
    if (Math.abs(rowMid - p.columnMid) > 2)
      out.push(`row middle ${rowMid.toFixed(1)} vs column middle ${p.columnMid}`);
  }
  if (p.markerSeat !== String(turn)) out.push(`marker on seat ${p.markerSeat}, turn ${turn}`);
  if (!p.marker || !p.onTurn) out.push('no marker or no on-turn frame');
  else {
    if (Math.abs(p.marker.x - p.onTurn.x) > 1)
      out.push(`marker middle ${p.marker.x} not on the on-turn frame ${p.onTurn.x}`);
    if (p.marker.b > p.onTurn.t + 1 || p.marker.t < p.row.t - 1)
      out.push(`marker ${p.marker.t}-${p.marker.b} not above the frame ${p.onTurn.t} in the row`);
  }
  if (p.scrollY > 1) out.push(`page scroll ${p.scrollY}`);
  if (p.scrollX > 0) out.push(`sideways ${p.scrollX}`);
  return out;
}

const pexesoRoom = (n: number, turn: number, pairs: number[]) => ({
  code: '3061',
  size: 15,
  set: 'classic',
  phase: 'playing',
  you: 1,
  seats: Array.from({ length: n }, (_, i) => ({
    seat: i + 1,
    look: i === 1 ? { fur: 1, background: 1, head: 2, neck: 0, eyes: 0 } : null,
    presence: 'here',
    pairs: pairs[i] ?? 0,
    ready: true,
  })),
  board: mockBoard(15),
  open: [4],
  closing: false,
  turn,
  result: null,
});

/** Mine, another's (2 players: back), with the pairs changing on the way. */
const TURNS: Record<number, number[]> = { 2: [2, 1, 2], 3: [2, 1, 3], 4: [2, 1, 4, 3] };

async function openPexeso(page: Page, sk: boolean) {
  const rooms = await mockRooms(page);
  await page.goto(`/?rooms=${encodeURIComponent(MOCK_ROOMS)}${sk ? '&lang=sk' : ''}`);
  await openHub(page, { rooms: MOCK_ROOMS, sk, goto: false });
  await page.locator('.duo-start').click();
  await expect(page.locator('.seat-places')).toBeVisible();
  rooms.state(mockSnap(15, { phase: 'waiting', board: [], open: [], scores: [0, 0] }));
  return rooms;
}

/**
 * Catch the marker's next slide as soon as it starts (a MutationObserver pauses it in the same
 * task), so the half-way check does not race the 300 ms slide.
 */
const catchSlide = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { slide: Animation | null };
    w.slide = null;
    const mo = new MutationObserver(() => {
      const a = document.querySelector('.duo-turn-marker[data-slide]')?.getAnimations()[0];
      if (!a || w.slide) return;
      a.pause();
      w.slide = a;
      mo.disconnect();
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true });
  });

/** The caught slide half way (150 of 300 ms): the marker's middle; then it runs to its end. */
const midSlide = async (page: Page) => {
  const caught = await page
    .waitForFunction(() => !!(window as unknown as { slide: Animation | null }).slide, null, {
      timeout: 3000,
    })
    .then(() => true)
    .catch(() => false);
  if (!caught) return null;
  return page.evaluate(() => {
    const slide = (window as unknown as { slide: Animation }).slide;
    slide.currentTime = 150;
    const b = document.querySelector('.duo-turn-marker')!.getBoundingClientRect();
    slide.finish();
    return Math.round((b.left + b.width / 2) * 100) / 100;
  });
};

for (const d of TURN_DEVICES)
  for (const sk of [false, true])
    test(`Pexeso turn passes: ${d.name} ${d.width}x${d.height} ${sk ? 'SK signed out' : 'EN signed in'}, 2/3/4 players: bears steady, turn line under the row, centred, the marker slides`, async ({
      browser,
    }, info) => {
      for (const n of [2, 3, 4]) {
        const page = await newPage(browser, d, sk);
        const rooms = await openPexeso(page, sk);
        const where = `${d.width}x${d.height} ${sk ? 'sk' : 'en'} ${n} players`;
        let first: number[] | null = null;
        let seq = 0;
        for (const turn of TURNS[n]) {
          const before = first ? await turnProbe(page) : null;
          if (before) await catchSlide(page);
          rooms.state(pexesoRoom(n, turn, [1, 9 + seq, 0, 15]), { k: 'turn', seat: turn });
          seq++;
          await expect(page.locator(`.duo-practice[data-players="${n}"]`)).toBeVisible();
          // (The glow: the turn arrived; the marker is checked with the layout below.)
          await expect(
            page.locator(`.duo-bear[data-seat="${turn}"] .seat-place[data-turn]`),
          ).toHaveCount(1);
          if (NEGATIVE && !first) await page.addStyleTag({ content: NEGATIVE_CSS[NEGATIVE] });
          let mid: number | null = null;
          // A live turn pass: the marker slides; half way it is between the two frames.
          if (before) mid = await midSlide(page);
          await page.waitForTimeout(450);
          const p = await turnProbe(page);
          record({
            engine: info.project.name,
            kind: 'turn',
            device: `${d.width}x${d.height}`,
            sk,
            n,
            turnSeat: turn,
            mid,
            negative: NEGATIVE || undefined,
            ...p,
          });
          expect(p.frames, `${where} turn ${turn}: frames`).toHaveLength(n);
          expect.soft(turnProblems(p, d, turn), `${where} turn ${turn}`).toEqual([]);
          expect.soft(p.sliding, `${where} turn ${turn}: slide over`).toBe(false);
          first ??= p.frames.map((f) => f.l);
          expect
            .soft(
              p.frames.map((f, i) => Math.abs(f.l - first![i]) <= 0.5),
              `${where} turn ${turn}: frames x ${JSON.stringify(p.frames.map((f) => f.l))} vs ${JSON.stringify(first)}`,
            )
            .toEqual(p.frames.map(() => true));
          if (before?.marker && p.marker) {
            const [a, b] = [before.marker.x, p.marker.x];
            const ok = mid !== null && Math.min(a, b) + 2 < mid && mid < Math.max(a, b) - 2;
            // The side column: the frames are under each other (x the same): only y moves.
            if (Math.abs(a - b) > 4)
              expect
                .soft(ok, `${where} turn ${turn}: mid-slide ${mid} between ${a} and ${b}`)
                .toBe(true);
          }
        }
        await page.context().close();
      }
    });

test('reduced motion: the turn passes at once (no slide, the marker on the new frame), 390x844 EN', async ({
  browser,
}) => {
  const page = await newPage(browser, DEVICE.phone, false);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const rooms = await openPexeso(page, false);
  rooms.state(pexesoRoom(4, 2, [1, 2, 0, 0]), { k: 'turn', seat: 2 });
  await expect(page.locator('.duo-bear[data-seat="2"] .duo-turn-marker')).toHaveCount(1);
  rooms.state(pexesoRoom(4, 3, [1, 2, 0, 0]), { k: 'turn', seat: 3 });
  await expect(page.locator('.duo-bear[data-seat="3"] .duo-turn-marker')).toHaveCount(1);
  const p = await turnProbe(page);
  expect(p.sliding).toBe(false);
  expect(
    await page.evaluate(() => document.querySelector('.duo-turn-marker')!.getAnimations().length),
  ).toBe(0);
  expect(await page.locator('.duo-turn').getAttribute('data-was')).toBeNull();
  expect(Math.abs(p.marker!.x - p.onTurn!.x)).toBeLessThanOrEqual(1);
  await page.context().close();
});
