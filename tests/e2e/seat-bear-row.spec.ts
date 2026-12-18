import { appendFileSync, mkdirSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { ALL_DEVICES, DEVICE, type Device } from './support/devices';
import { MOCK_ROOMS, mockBoard, mockRooms, mockSnap, openHub } from './support/duo';
import { mockSignedOut } from './support/mockApi';
import { skipTrailDemo } from './support/numberTrail';
import { signedIn } from './support/pexeso';
import { mockRace, openRaceHub, raceSnap, snakePuzzle } from './support/race';

// SCRUM-453 (owner review, Peter): "On small mobiles the icons are aligned to the center and it
// is jumping in the list a lot because of changing text; please align it left." Both games'
// bear rows (the one SeatBearRow) on upright phones and the unfolded foldable, EN signed in and
// SK signed out, a mocked rooms server, 4 players:
// - the row starts at the left edge of the game's column and the first frame at the row's left
//   (±2 px);
// - every frame keeps its x while the lines under the bears change (race: solving… → ✓ 1:23 /
//   ✓ 12:34 → didn't finish; Pexeso: pairs 9 → 10 → 15);
// - the 4 bears keep one row (also at 320 px), no line is cut or runs into the next place, no
//   page scroll, nothing sideways.
// Every other defined device (two columns, short landscape, tablets): no frame moves while the
// lines change (their row's place in the layout is unchanged).
// Negative controls (injected CSS, SEATROW_NEGATIVE=center|jump|pairs) prove the checks fail.

test.describe.configure({ timeout: 480_000 });

const NEGATIVE = process.env.SEATROW_NEGATIVE ?? '';
const NEGATIVE_CSS: Record<string, string> = {
  // The old centred row.
  center: '.duo-bears { justify-content: center !important; margin-inline: auto !important; }',
  // Places as wide as their line again (the race row moves).
  jump: '.duo-bear[data-widest]::after { display: none !important; } .race-bear-state { width: auto !important; }',
  // A Pexeso pairs line wider than its frame (the Pexeso row moves).
  pairs: '.duo-practice .duo-bear-pairs { font-size: 3rem !important; }',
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
      viewW: document.documentElement.clientWidth,
      scrollY: document.documentElement.scrollHeight - document.documentElement.clientHeight,
      scrollX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });

/** What is wrong with one state of the row (empty = fine). */
function problems(p: Probe): string[] {
  const out: string[] = [];
  if (Math.abs(p.frames[0].x - p.rowLeft) > 2)
    out.push(`first frame ${p.frames[0].x} not at the row's left ${p.rowLeft}`);
  if (Math.abs(p.rowLeft - p.columnLeft) > 2)
    out.push(`row left ${p.rowLeft} not at the column's left ${p.columnLeft}`);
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
    test(`bear row left and steady: ${d.name} ${d.width}x${d.height} ${sk ? 'SK signed out' : 'EN signed in'}, Trail race and Pexeso, 4 players`, async ({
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

test('every other defined device, EN and SK, both games: no frame moves while the lines change', async ({
  browser,
}, info) => {
  for (const d of ALL_DEVICES.filter((x) => !DEVICES.includes(x)))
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
