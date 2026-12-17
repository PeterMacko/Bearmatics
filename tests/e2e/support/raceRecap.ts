import { expect, type Browser } from '@playwright/test';
import { MOCK_ROOMS } from './duo';
import { mockSignedOut } from './mockApi';
import { skipTrailDemo } from './numberTrail';
import { signedIn } from './pexeso';
import { mockRace, openRaceHub, raceSnap, snakePuzzle } from './race';

// SCRUM-449: the race recap on a mocked rooms server (any recap at once): the recap cases of
// the fit spec and the About/equivalence shots, and a page that shows them.

export type Times = { seat: number; state: string; ms: number | null }[];
export type Case = { name: string; you: number; times: Times; left?: number[] };
export const CASES: Case[] = [
  {
    name: 'tie on top + dnf',
    you: 1,
    times: [
      { seat: 1, state: 'finished', ms: 61_200 },
      { seat: 2, state: 'finished', ms: 61_900 },
      { seat: 3, state: 'finished', ms: 83_000 },
      { seat: 4, state: 'dnf', ms: null },
    ],
  },
  {
    name: 'finished, dnf, 2 left',
    you: 2,
    times: [
      { seat: 1, state: 'finished', ms: 152_000 },
      { seat: 2, state: 'dnf', ms: null },
      { seat: 3, state: 'left', ms: null },
      { seat: 4, state: 'left', ms: null },
    ],
  },
  {
    name: 'creator left',
    you: 2,
    times: [
      { seat: 1, state: 'left', ms: null },
      { seat: 2, state: 'finished', ms: 40_000 },
      { seat: 3, state: 'finished', ms: 52_000 },
      { seat: 4, state: 'dnf', ms: null },
    ],
  },
];

export async function recapPage(
  browser: Browser,
  d: { width: number; height: number; touch?: boolean },
  { sk = false, account = 'out' as 'out' | 'in' } = {},
) {
  const context = await browser.newContext({
    viewport: { width: d.width, height: d.height },
    hasTouch: d.touch ?? false,
  });
  await context.addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
  const page = await context.newPage();
  await skipTrailDemo(page);
  if (account === 'in') await signedIn(page);
  else await mockSignedOut(page, '401');
  const m = await mockRace(page);
  await page.goto(`/?rooms=${encodeURIComponent(MOCK_ROOMS)}${sk ? '&lang=sk' : ''}`);
  await openRaceHub(page, { goto: false, sk });
  await page.locator('.duo-start-private').click();
  await page.locator('.duo-waiting').waitFor();
  const p = snakePuzzle(4);
  const show = async (c: Case, pct = 100) => {
    const seats = c.times.map((t) => ({ seat: t.seat as 1 | 2 | 3 | 4 }));
    await m.state(
      raceSnap({
        you: c.you,
        phase: 'playing',
        goAt: Date.now() - 20_000,
        puzzle: { size: 4, clues: p.clues, walls: [] },
        seats: seats.map((s) => ({ ...s, race: { state: 'solving', ms: null } })),
      }),
      { k: 'go' },
    );
    await expect(page.locator('.trail-board')).toBeVisible();
    await m.state(
      raceSnap({
        you: c.you,
        phase: 'ended',
        goAt: Date.now() - 200_000,
        result: { times: c.times },
        seats: seats.map((s) => ({
          ...s,
          ready: false,
          presence:
            c.times.find((t) => t.seat === s.seat)?.state === 'left' || c.left?.includes(s.seat)
              ? 'left'
              : 'here',
        })),
      }),
      { k: 'end' },
    );
    await expect(page.locator('.summary .race-ranking')).toBeVisible();
    if (account === 'in') await expect(page.locator('.summary')).toContainText(/\+\d (point|bod)/);
    if (pct !== 100) await page.addStyleTag({ content: `html{font-size:${pct}% !important}` });
    await page.waitForTimeout(400);
  };
  return { page, show };
}
