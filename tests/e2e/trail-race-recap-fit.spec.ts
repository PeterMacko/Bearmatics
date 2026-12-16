import { appendFileSync, mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ALL_DEVICES, DEVICE, type Device } from './support/devices';
import { CASES, recapPage, type Case } from './support/raceRecap';

// SCRUM-449: the race recap fits like Pexeso's end screen (mocked rooms server, any recap at
// once): 4 rows (a tie on top + didn't finish; finished + didn't finish + 2 left; the creator
// left with its note and only Back to menu), EN/SK, signed out/in (12-character nickname, the
// "+2 points" line). Checks: nothing sideways, the ranking in one row, bears >= 40, buttons >=
// 48, page scroll within Pexeso's end-screen budget (duo-game4.spec END_SCROLL_MAX: none on the
// other devices), Next game starting in the window at 320x568. 200% text (320x568, 390x844,
// 1280x520): usable. The tie shares 1st place (1, 1, 3) with the cup. Negative controls prove
// the checks fail.

test.describe.configure({ timeout: 300_000 });

/** Pexeso's end screen budget (duo-game4.spec, h3's measured 4-player end screen). */
const END_SCROLL_MAX: Record<string, number> = {
  '360x640': 54,
  '320x568': 67,
  '844x390': 17,
  '568x320': 146,
};
const DEVICES: Device[] = ALL_DEVICES.filter(
  (d) => d !== DEVICE.phone369 && d !== DEVICE.foldableNarrow,
);

const OUT = 'test-results/race-recap-fit.jsonl';
const record = (row: object) => {
  mkdirSync('test-results', { recursive: true });
  appendFileSync(OUT, `${JSON.stringify(row)}\n`);
};

type Probe = {
  scrollX: number;
  scrollY: number;
  viewH: number;
  viewW: number;
  rows: number;
  bear: number;
  buttons: number[];
  againTop: number | null;
  frameRight: number;
};

const probe = (page: Page): Promise<Probe> =>
  page.evaluate(() => {
    const doc = document.documentElement;
    const frames = [...document.querySelectorAll('.race-ranking .seat-place')].map((e) =>
      e.getBoundingClientRect(),
    );
    const buttons = [...document.querySelectorAll<HTMLElement>('.summary button')];
    const again = buttons.find((b) => /^(Next game|Ďalšia hra)$/.test(b.textContent?.trim() ?? ''));
    return {
      scrollX: doc.scrollWidth - doc.clientWidth,
      scrollY: doc.scrollHeight - doc.clientHeight,
      viewH: doc.clientHeight,
      viewW: doc.clientWidth,
      rows: new Set(frames.map((r) => Math.round(r.top))).size,
      bear: Math.min(
        ...[...document.querySelectorAll('.race-ranking .bear-icon')].map(
          (e) => e.getBoundingClientRect().width,
        ),
      ),
      buttons: buttons.map((b) => b.offsetHeight),
      againTop: again ? again.getBoundingClientRect().top + window.scrollY : null,
      frameRight: Math.max(...frames.map((r) => r.right)),
    };
  });

function problems(p: Probe, d: { width: number; height: number }, c: Case): string[] {
  const out: string[] = [];
  const budget = END_SCROLL_MAX[`${d.width}x${d.height}`] ?? 0;
  if (p.scrollX > 0) out.push(`sideways ${p.scrollX}`);
  if (p.scrollY > budget) out.push(`page scroll ${p.scrollY} > ${budget}`);
  if (p.rows !== 1) out.push(`ranking rows ${p.rows}`);
  if (p.bear < 40) out.push(`bear ${p.bear}`);
  if (p.buttons.some((h) => h < 48)) out.push(`button ${Math.min(...p.buttons)}`);
  const noAgain = c.name === 'creator left';
  if (noAgain !== (p.againTop === null)) out.push(`Next game shown ${p.againTop !== null}`);
  if (!noAgain && d.width === 320 && d.height === 568 && (p.againTop ?? 1e9) >= p.viewH)
    out.push(`Next game top ${p.againTop} outside ${p.viewH}`);
  return out;
}

for (const d of DEVICES)
  test(`recap fits: ${d.name} ${d.width}x${d.height}, 4 rows, EN/SK, signed out/in`, async ({
    browser,
  }, info) => {
    for (const account of ['out', 'in'] as const)
      for (const sk of [false, true]) {
        const { page, show } = await recapPage(browser, d, { sk, account });
        for (const c of CASES) {
          await show(c);
          const p = await probe(page);
          record({
            engine: info.project.name,
            w: d.width,
            h: d.height,
            sk,
            account,
            c: c.name,
            ...p,
          });
          expect(problems(p, d, c), `${d.name} ${sk ? 'sk' : 'en'} ${account} ${c.name}`).toEqual(
            [],
          );
        }
        await page.context().close();
      }
  });

test('the tie shares 1st place with the cup; the creator-left recap shows the note and Back to menu only', async ({
  browser,
}) => {
  const { page, show } = await recapPage(browser, DEVICE.phone);
  await show(CASES[0]);
  const rows = page.locator('.race-end-row');
  await expect(rows).toHaveCount(4);
  expect(
    await rows.evaluateAll((r) => r.map((li) => (li as HTMLElement).dataset.place ?? '-')),
  ).toEqual(['1', '1', '3', '-']);
  expect(await rows.evaluateAll((r) => r.map((li) => !!li.querySelector('.race-cup')))).toEqual([
    true,
    true,
    false,
    false,
  ]);
  await expect(page.locator('.race-place-said')).toHaveText('You are 1st: 1:01');
  await expect(page.locator('.summary h2')).toBeFocused();
  await show(CASES[2]);
  await expect(page.locator('.duo-again-wait')).toHaveText(
    'The creator left. A new game is not possible here.',
  );
  await expect(page.locator('.summary button')).toHaveText(['Back to menu']);
  await page.context().close();
});

test('200% text (320x568, 390x844, 1280x520), EN/SK signed in, 4 rows: usable (nothing sideways, frames inside the window, buttons >= 48)', async ({
  browser,
}) => {
  for (const d of [DEVICE.smallPhone, DEVICE.phone, DEVICE.wideShort])
    for (const sk of [false, true]) {
      const { page, show } = await recapPage(browser, d, { sk, account: 'in' });
      for (const c of CASES) {
        await show(c, 200);
        const p = await probe(page);
        record({ engine: 'big', w: d.width, h: d.height, sk, c: c.name, ...p });
        const where = `${d.name} ${sk ? 'sk' : 'en'} 200% ${c.name}`;
        expect(p.scrollX, where).toBe(0);
        expect(p.frameRight, where).toBeLessThanOrEqual(p.viewW);
        expect(Math.min(...p.buttons), where).toBeGreaterThanOrEqual(48);
      }
      await page.context().close();
    }
});

test('negative control: the recap checks fail when the screen grows, stacks or shrinks', async ({
  browser,
}) => {
  for (const [d, css, expected] of [
    [
      DEVICE.smallPhone,
      '.race-ranking-box{margin-bottom:400px !important}',
      /page scroll .*Next game top/,
    ],
    [DEVICE.phone, '.race-ranking .race-end-row{flex-basis:100% !important}', /ranking rows/],
    [
      DEVICE.desktop,
      '.race-ranking .seat-bear-pic .bear-icon.bear-icon{width:20px !important}',
      /bear 20/,
    ],
    [
      DEVICE.smallPhoneLandscape,
      '.summary button{min-height:0 !important;height:30px !important;padding:0 !important}',
      /button 30/,
    ],
    [DEVICE.phone360, '.race-ranking-box{min-width:900px !important}', /sideways/],
  ] as const) {
    const { page, show } = await recapPage(browser, d, { account: 'in' });
    await show(CASES[0]);
    expect(problems(await probe(page), d, CASES[0]), 'before').toEqual([]);
    await page.addStyleTag({ content: css });
    await page.waitForTimeout(250);
    expect(problems(await probe(page), d, CASES[0]).join('; '), css).toMatch(expected);
    await page.context().close();
  }
});
