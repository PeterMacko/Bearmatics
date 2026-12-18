import { expect, test, type Browser, type Page } from '@playwright/test';
import { ROOMS_PROTOCOL_VERSION } from '../../shared/roomsProtocol';
import { ROOMS, duoPage, openHub, pressStart } from './support/duo';
import { ALL_DEVICES } from './support/devices';
import { mockSignedOut } from './support/mockApi';
import { signedIn, signedOut } from './support/pexeso';
import { SETTLE_WAIT_MS } from './support/timing';

// SCRUM-430 (feature SCRUM-426): Pexeso with a friend's hub with Private / Public start, the live
// public games list (inline or the compact button's window) and Join private game. Two-player
// parts run against the REAL local rooms server (protocol 4, Lobby object); the public list is
// shared by every worker, so assertions follow this test's own codes, never a total count.
// Window and layout parts fake the lobby socket in the page (`routeWebSocket` on /lobby).

test.describe.configure({ timeout: 120_000 });

// rv-app #8a: every context a test opened closes with it (a creator left connected stays listed
// in the shared local lobby, and only 12 games are sent: leaked games could push a later test's
// own game off the list).
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close().catch(() => {})));
});

/** How long a listed change may take to reach another hub (AC 3, 4: within 2 s). */
const LIST_WAIT_MS = 2000;

const row = (page: Page, code: string) => page.locator(`.duo-public-row[data-code="${code}"]`);
const codeOf = async (page: Page) => {
  const tiles = page.locator('.duo-code .duo-tiles');
  await expect(tiles).toHaveAttribute('aria-label', /\d.*\d.*\d.*\d/);
  return ((await tiles.getAttribute('aria-label')) ?? '').match(/\d/g)!.join('');
};
/** Private or Public on the hub: the code of the new game. */
async function start(page: Page, kind: 'private' | 'public') {
  await page.locator(kind === 'public' ? '.duo-start-public' : '.duo-start-private').click();
  return codeOf(page);
}
/** A hub (real rooms server) in a fresh signed-out context. */
async function hub(
  browser: Browser,
  o: Parameters<typeof openHub>[1] & { width?: number; height?: number } = {},
) {
  const page = await duoPage(browser, {
    viewport: { width: o.width ?? 390, height: o.height ?? 844 },
  });
  await openHub(page, o);
  return page;
}
/**
 * A deliberate tap on this game's row. Other workers' public games share the list: when one
 * above leaves just before the tap, the row moves and the app ignores the tap (by design, a row
 * must stay at its place 300 ms); a child would tap again, and so does this helper, but only
 * then (rv-app #8b): a tap on a row whose list did not change at all is never retried, so a
 * swallowed deliberate tap fails the test.
 */
async function tapRow(page: Page, code: string) {
  const list = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.duo-public-row')]
        .map((r) => `${r.dataset.code}@${Math.round(r.getBoundingClientRect().top)}`)
        .join(' '),
    );
  for (let i = 0; i < 3; i++) {
    const before = await list();
    await page.waitForTimeout(SETTLE_WAIT_MS);
    const atTap = await list();
    await row(page, code).click();
    await page.waitForTimeout(800);
    if (!(await row(page, code).count())) return;
    if (before === atTap && atTap === (await list()))
      throw new Error(`a deliberate tap on row ${code} of a stable list was ignored`);
  }
  throw new Error(`row ${code} never joined`);
}
/** Board card sets (face wrappers carry data-set). */
const boardSets = (page: Page) =>
  page
    .locator('.duo-practice .pexeso-card .pexeso-face')
    .evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('data-set')))]);

/** SCRUM-448: a Pexeso lobby row says its game; SCRUM-456 (protocol 7): `settings`. */
const v6 = (games: { code: string; size: number; set: string; players: number }[]) =>
  games.map(({ code, size, set, players }) => ({
    code,
    game: 'pexeso',
    settings: { size, set },
    players,
  }));

/** A fake lobby in the page: the list it sends, and `send()` for a new list. */
async function fakeLobby(
  page: Page,
  games: { code: string; size: number; set: string; players: number }[],
) {
  const socks: { send: (m: string) => void }[] = [];
  let opened = 0;
  await page.routeWebSocket(/\/lobby/, (ws) => {
    opened++;
    socks.push(ws);
    ws.onMessage((m) => {
      if (m === 'hb') ws.send('hb-ok');
    });
    ws.send(JSON.stringify({ v: ROOMS_PROTOCOL_VERSION, t: 'lobby', games: v6(games) }));
  });
  return {
    send: (list: typeof games) =>
      socks
        .at(-1)!
        .send(JSON.stringify({ v: ROOMS_PROTOCOL_VERSION, t: 'lobby', games: v6(list) })),
    opened: () => opened,
  };
}
const GAMES = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    code: String(1000 + i * 731).slice(-4),
    size: [6, 10, 15][i % 3],
    set: 'classic',
    // SCRUM-434: the players already in it (1-3), shown as "2/4".
    players: (i % 3) + 1,
  }));
const pageScroll = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
  );

test.describe('AC 2, 3: Private is never listed, Public is, one tap joins', () => {
  for (const setup of ['contexts', 'same context'] as const)
    test(`${setup}: private never in the list; public listed within 2 s with its tiles, size and back; a tap joins and both play its set`, async ({
      browser,
    }) => {
      const a = await hub(browser, { size: 10, set: 'pokemon' });
      let b: Page;
      if (setup === 'contexts') b = await hub(browser);
      else {
        b = await a.context().newPage();
        await mockSignedOut(b, '401');
        await openHub(b);
      }
      // AC 2: a private game never shows up in the other hub.
      const privateCode = await start(a, 'private');
      await b.waitForTimeout(LIST_WAIT_MS);
      await expect(row(b, privateCode)).toHaveCount(0);
      await a.getByRole('button', { name: 'Back' }).click();
      await expect(a.locator('.duo-hub')).toBeVisible();
      await a.waitForTimeout(SETTLE_WAIT_MS);
      // AC 3: a public game is listed within 2 s.
      const t0 = Date.now();
      const code = await start(a, 'public');
      await expect(a.locator('.duo-code')).toContainText(
        'Your game is in the list of public games.',
      );
      await expect(row(b, code)).toBeVisible({ timeout: LIST_WAIT_MS });
      const listedMs = Date.now() - t0;
      console.log(`[AC3 ${setup}] listed after ${listedMs} ms`);
      const r = row(b, code);
      await expect(r).toHaveAccessibleName(
        new RegExp(
          `^Join game ${[...code].map((d) => `${d} \\w+`).join(', ')}\\. 10 pictures, Pokémon cards, 1 of 4 players$`,
        ),
      );
      await expect(r.locator('.duo-public-tile')).toHaveCount(4);
      await expect(r.locator('.duo-public-size')).toHaveText('10 pictures');
      await expect(r.locator('.duo-public-back')).toHaveAttribute('data-set', 'pokemon');
      await expect(r.locator('.duo-public-players')).toHaveText('1/4');
      // Firefox: 47.99997 px once the row sits at a fractional y (SCRUM-434: shorter hub intro).
      expect(Math.round((await r.boundingBox())!.height)).toBeGreaterThanOrEqual(48);
      await tapRow(b, code);
      // SCRUM-434: the joiner waits in the waiting room until the creator presses Start.
      await expect(b.locator('.duo-waiting')).toBeVisible();
      // Same context: A is a background tab now (like a second window behind).
      await a.bringToFront();
      await pressStart(a, 2);
      await expect(a.locator('.duo-practice')).toBeVisible({ timeout: 10_000 });
      await expect(b.locator('.duo-practice')).toBeVisible();
      expect(await boardSets(a)).toEqual(['pokemon']);
      expect(await boardSets(b)).toEqual(['pokemon']);
      await expect(b.locator('.pexeso-card')).toHaveCount(20);
    });

  test('copied page (same tab id): the copy is the creator coming back, not a second player (accepted, SCRUM-386)', async ({
    browser,
  }) => {
    const a = await hub(browser);
    const code = await start(a, 'public');
    const store = await a.evaluate(() => JSON.stringify(Object.entries(sessionStorage)));
    const b = await a.context().newPage();
    await b.addInitScript((s) => {
      if (sessionStorage.length) return;
      for (const [k, v] of JSON.parse(s) as [string, string][]) sessionStorage.setItem(k, v);
    }, store);
    await mockSignedOut(b, '401');
    await b.goto(`/?rooms=${encodeURIComponent(ROOMS)}`);
    // The copied room code brings the copy back to the creator's waiting room (no board).
    await expect(b.locator('.duo-code, .duo-message')).toBeVisible();
    await expect(b.locator('.duo-practice')).toHaveCount(0);
    expect(code).toMatch(/^\d{4}$/);
  });
});

test('AC 4: a listed game leaves every hub on join, on the creator’s Back and when the creator’s page closes; it comes back when the creator reloads', async ({
  browser,
}) => {
  const watcher = await hub(browser);
  const timed = async (what: string, step: () => Promise<unknown>, check: () => Promise<void>) => {
    const t0 = Date.now();
    await step();
    await check();
    console.log(`[AC4] ${what}: ${Date.now() - t0} ms`);
  };
  // Creator Back.
  let a = await hub(browser);
  let code = await start(a, 'public');
  await expect(row(watcher, code)).toBeVisible({ timeout: LIST_WAIT_MS });
  await timed(
    'creator Back',
    () => a.getByRole('button', { name: 'Back' }).click(),
    () => expect(row(watcher, code)).toHaveCount(0, { timeout: LIST_WAIT_MS }),
  );
  // Creator closes the page, then (a new game) reloads.
  await a.waitForTimeout(SETTLE_WAIT_MS);
  code = await start(a, 'public');
  await expect(row(watcher, code)).toBeVisible({ timeout: LIST_WAIT_MS });
  await timed(
    'creator reload (gone, then back)',
    async () => {
      await a.reload();
    },
    async () => {
      await expect(a.locator('.duo-code')).toBeVisible();
      await expect(row(watcher, code)).toBeVisible({ timeout: LIST_WAIT_MS });
    },
  );
  await timed(
    'creator page closed',
    () => a.context().close(),
    () => expect(row(watcher, code)).toHaveCount(0, { timeout: LIST_WAIT_MS }),
  );
  // SCRUM-434: joined: the row stays (a free place left) and counts 1/4 → 2/4; Start unlists it.
  a = await hub(browser);
  code = await start(a, 'public');
  const b = await hub(browser);
  await expect(row(b, code)).toBeVisible({ timeout: LIST_WAIT_MS });
  await expect(row(watcher, code)).toBeVisible({ timeout: LIST_WAIT_MS });
  await expect(row(watcher, code).locator('.duo-public-players')).toHaveText('1/4');
  await b.waitForTimeout(SETTLE_WAIT_MS);
  await timed(
    'joined: 2/4 (incl. the 1.45 s deliberate-tap waits)',
    () => tapRow(b, code),
    () =>
      expect(row(watcher, code).locator('.duo-public-players')).toHaveText('2/4', {
        timeout: LIST_WAIT_MS,
      }),
  );
  await expect(row(watcher, code)).toHaveAccessibleName(/, 2 of 4 players$/);
  await expect(a.locator('.duo-waiting')).toBeVisible();
  await timed(
    'Start (AC 2: unlisted)',
    () => pressStart(a, 2, [a, b]),
    () => expect(row(watcher, code)).toHaveCount(0, { timeout: LIST_WAIT_MS }),
  );
});

test('AC 5: four hubs tap the same row of a 1/4 game: three get a place, the 4th sees "already full" and goes back to the hub', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const a = await hub(browser);
  const code = await start(a, 'public');
  const hubs = [await hub(browser), await hub(browser), await hub(browser), await hub(browser)];
  for (const p of hubs) await expect(row(p, code)).toBeVisible({ timeout: LIST_WAIT_MS });
  await hubs[0].waitForTimeout(SETTLE_WAIT_MS);
  // All at once: each row focused, then Enter on every page together (keyboard activation does
  // not wait for the row, which leaves the list as soon as the room is full, and is not held
  // back by the moved-row guard when other workers' games come and go above it).
  for (const p of hubs) await row(p, code).focus();
  await Promise.all(hubs.map((p) => p.keyboard.press('Enter')));
  const room = (p: Page) => p.locator('.duo-waiting');
  const full = (p: Page) => p.locator('.duo-message-full');
  await expect(async () => {
    const states = await Promise.all(
      hubs.map(async (p) =>
        (await room(p).count())
          ? 'room'
          : (await full(p).count())
            ? 'full'
            : await p.locator('main h2').first().innerText(),
      ),
    );
    expect(states.sort()).toEqual(['full', 'room', 'room', 'room']);
  }).toPass({ timeout: 10_000 });
  await expect(a.locator('.seat-places .seat-place:not([data-empty])')).toHaveCount(4);
  const loser = (await full(hubs[0]).count())
    ? hubs[0]
    : (await full(hubs[1]).count())
      ? hubs[1]
      : (await full(hubs[2]).count())
        ? hubs[2]
        : hubs[3];
  await expect(loser.locator('.duo-message-full h2')).toHaveText('This game is already full');
  await expect(loser.getByRole('button', { name: 'Type the code again' })).toHaveCount(0);
  await loser.waitForTimeout(SETTLE_WAIT_MS);
  await loser.getByRole('button', { name: 'Choose another game' }).click();
  await expect(loser.locator('.duo-hub h2')).toHaveText('Play with friends');
  await pressStart(a, 4, [a, ...hubs.filter((p) => p !== loser)]);
});

test.describe('AC 6: compact button and window on small screens, inline list on larger ones', () => {
  // SCRUM-457: without Pictures and Cards the 320x568 hub has room for the inline list; the
  // compact button is checked on the short landscape phones (always compact).
  for (const [w, h] of [
    [568, 320],
    [844, 390],
  ] as const)
    test(`${w}x${h}: the compact button with the live count, no page scroll; the window lists, scrolls inside and closes by X, Escape, outside tap and Back with focus back`, async ({
      browser,
    }) => {
      const page = await duoPage(browser, { viewport: { width: w, height: h } });
      const lobby = await fakeLobby(page, GAMES(12));
      await openHub(page);
      const opener = page.locator('.duo-public-open');
      await expect(opener).toHaveAccessibleName('Public games, 12 waiting');
      await expect(opener.locator('.duo-public-badge')).toHaveText('12');
      await expect(page.locator('.duo-public-row')).toHaveCount(0);
      expect(await pageScroll(page)).toBe(0);
      lobby.send(GAMES(3));
      await expect(opener).toHaveAccessibleName('Public games, 3 waiting');
      lobby.send(GAMES(12));
      const dialog = page.getByRole('dialog', { name: 'Public games' });
      const closeBy = async (how: 'x' | 'escape' | 'outside' | 'back') => {
        await opener.click();
        await expect(dialog).toBeVisible();
        await expect(dialog.locator('.duo-public-row')).toHaveCount(12);
        await page.waitForTimeout(SETTLE_WAIT_MS);
        if (how === 'x') await dialog.getByRole('button', { name: 'Close public games' }).click();
        if (how === 'escape') await page.keyboard.press('Escape');
        if (how === 'outside') await page.mouse.click(4, h - 4);
        if (how === 'back') await page.goBack();
        await expect(dialog).toHaveCount(0);
        await expect(opener).toBeFocused();
        await page.waitForTimeout(SETTLE_WAIT_MS);
      };
      // Scrolls inside (12 rows do not fit), the page does not.
      await opener.click();
      const scroller = dialog.locator('.hint-dialog-content');
      expect(await scroller.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeGreaterThan(0);
      expect(await pageScroll(page)).toBe(0);
      // The window stays live.
      lobby.send(GAMES(12).slice(1));
      await expect(dialog.locator('.duo-public-row')).toHaveCount(11);
      lobby.send(GAMES(12));
      await page.keyboard.press('Escape');
      await page.waitForTimeout(SETTLE_WAIT_MS);
      for (const how of ['x', 'escape', 'outside', 'back'] as const) await closeBy(how);
      await expect(page.locator('.duo-hub')).toBeVisible();
      expect(lobby.opened()).toBe(1);
    });

  test('390x844: inline list (scrolls inside with 12 games, no page scroll); rotating to 844x390 switches to compact and back without losing the list or reconnecting', async ({
    browser,
  }) => {
    const page = await duoPage(browser);
    const lobby = await fakeLobby(page, GAMES(12));
    await openHub(page);
    const list = page.getByRole('region', { name: 'Public games' });
    await expect(list.locator('.duo-public-row')).toHaveCount(12);
    expect(
      await list.locator('.duo-public-rows').evaluate((e) => e.scrollHeight - e.clientHeight),
    ).toBeGreaterThan(0);
    expect(await pageScroll(page)).toBe(0);
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator('.duo-public-open')).toHaveAccessibleName('Public games, 12 waiting');
    expect(await pageScroll(page)).toBe(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(list.locator('.duo-public-row')).toHaveCount(12);
    expect(lobby.opened()).toBe(1);
  });

  test('a row in the window closes it and joins (real rooms server)', async ({ browser }) => {
    const a = await hub(browser);
    const code = await start(a, 'public');
    const b = await hub(browser, { width: 568, height: 320 });
    await b.locator('.duo-public-open').click();
    const dialog = b.getByRole('dialog', { name: 'Public games' });
    await expect(row(b, code)).toBeVisible({ timeout: LIST_WAIT_MS });
    await tapRow(b, code);
    await expect(dialog).toHaveCount(0);
    await expect(b.locator('.duo-waiting')).toBeVisible();
    await pressStart(a, 2, [a, b]);
  });
});

test('AC 9: the lobby unreachable: a message in the list area; Private, Public and Join private still work', async ({
  browser,
}) => {
  for (const [w, h] of [
    [390, 844],
    [320, 568],
  ] as const) {
    const page = await duoPage(browser, { viewport: { width: w, height: h } });
    await page.routeWebSocket(/\/lobby/, (ws) => ws.close({ code: 1011 }));
    await openHub(page);
    // SCRUM-457: 320x568 may be inline now (no Pictures/Cards): the window only when compact.
    if (await page.locator('.duo-public-open').count()) {
      await page.locator('.duo-public-open').click();
      await expect(page.getByRole('dialog')).toContainText(
        'Public games can’t be shown right now.',
      );
      await page.waitForTimeout(SETTLE_WAIT_MS);
      await page.keyboard.press('Escape');
    } else
      await expect(page.locator('.duo-public-status')).toHaveText(
        'Public games can’t be shown right now.',
        { timeout: 8000 },
      );
    await page.waitForTimeout(SETTLE_WAIT_MS);
    const code = await start(page, 'public');
    expect(code).toMatch(/^\d{4}$/);
    await page.getByRole('button', { name: 'Back' }).click();
    await page.waitForTimeout(SETTLE_WAIT_MS);
    await page.getByRole('button', { name: 'Join private game' }).click();
    await expect(page.locator('.duo-keypad')).toBeVisible();
    await page.context().close();
  }
});

test('AC 1, 11: order, names and keyboard: Tab goes Private → Public → the rows → Join private game; Enter on a row joins (EN and SK)', async ({
  browser,
}) => {
  for (const sk of [false, true]) {
    const page = await duoPage(browser);
    await fakeLobby(page, GAMES(2));
    await openHub(page, { sk });
    const group = page.getByRole('group', { name: sk ? 'Začať hru' : 'Start a game' });
    await expect(group.getByRole('button')).toHaveText(
      sk ? ['Súkromná', 'Verejná'] : ['Private', 'Public'],
    );
    await page.locator('.duo-start-private').focus();
    const order: string[] = [];
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Tab');
      order.push(
        await page.evaluate(
          () =>
            document.activeElement?.getAttribute('aria-label') ??
            document.activeElement?.textContent ??
            '',
        ),
      );
    }
    expect(order[0]).toBe(sk ? 'Verejná' : 'Public');
    expect(order[1]).toMatch(
      sk
        ? /^Pripojiť sa k hre 1 pes, 0 mačka, 0 mačka, 0 mačka\. 6 obrázkov, klasické karty, 1 zo 4 hráčov$/
        : /^Join game 1 dog, 0 cat, 0 cat, 0 cat\. 6 pictures, Classic cards, 1 of 4 players$/,
    );
    expect(order[2]).toMatch(sk ? /^Pripojiť sa k hre / : /^Join game /);
    expect(order[3]).toBe(sk ? 'Pripojiť sa k súkromnej hre' : 'Join private game');
    await expect(page.locator('.duo-public-status')).toHaveAttribute('aria-live', 'polite');
    await expect(page.locator('.duo-public-status')).toHaveText(
      sk ? 'Čakajú 2 hry' : '2 games waiting',
    );
    for (const icon of await page.locator('.duo-hub .button-icon').all())
      await expect(icon).toHaveAttribute('aria-hidden', 'true');
    await page.context().close();
  }
});

test('tap guards: a double tap on Public starts one game; a quick second tap on the compact button opens one window that stays', async ({
  browser,
}) => {
  const page = await duoPage(browser, { viewport: { width: 568, height: 320 } });
  await fakeLobby(page, GAMES(2));
  await openHub(page);
  // One window per tap: the second click of a double click lands on the open window's shade.
  const box = (await page.locator('.duo-public-open').boundingBox())!;
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(SETTLE_WAIT_MS);
  let creates = 0;
  page.on('websocket', (ws) => {
    if (ws.url().includes('op=create')) creates++;
  });
  const pub = (await page.locator('.duo-start-public').boundingBox())!;
  await page.mouse.dblclick(pub.x + pub.width / 2, pub.y + pub.height / 2);
  await expect(page.locator('.duo-code')).toBeVisible();
  await page.waitForTimeout(1000);
  expect(creates).toBe(1);
  await expect(page.locator('.duo-code')).toBeVisible();
});

/** Numbers of the hub for the layout checks (and the report). */
const hubNumbers = (page: Page) =>
  page.evaluate(() => {
    const d = document.documentElement;
    const box = (s: string) => document.querySelector(s)?.getBoundingClientRect() ?? null;
    const priv = box('.duo-start-private')!;
    const pub = box('.duo-start-public')!;
    const heights = [
      ...document.querySelectorAll<HTMLElement>(
        '.duo-start-row > button, .duo-public-open, .duo-public-row, .duo-join',
      ),
    ].map((e) => e.offsetHeight);
    const rows = document.querySelector('.duo-public-rows');
    // SCRUM-457 rv-app #6: the list scrolls inside (its own overflow scrolls and has more to
    // show), or every row is wholly visible (inside the list's box and the window): a clipped
    // list (overflow hidden) fails both.
    const listBox = rows?.getBoundingClientRect();
    const scrollsInside =
      !!rows &&
      ['auto', 'scroll'].includes(getComputedStyle(rows).overflowY) &&
      rows.scrollHeight - rows.clientHeight > 0;
    const allRowsVisible =
      !!listBox &&
      [...document.querySelectorAll('.duo-public-row')].every((r) => {
        const b = r.getBoundingClientRect();
        return (
          b.top >= listBox.top - 0.5 &&
          b.bottom <= listBox.bottom + 0.5 &&
          b.top >= 0 &&
          b.bottom <= d.clientHeight + 0.5
        );
      });
    // rv-app #3 follow-up: the title never under the app bar (the inline area grows upwards on
    // vertically centred hubs).
    const h2 = box('.duo-hub h2')!;
    const bar = box('.app-bar');
    const underBar =
      !!bar &&
      h2.left < bar.right &&
      bar.left < h2.right &&
      h2.top < bar.bottom &&
      bar.top < h2.bottom;
    return {
      scroll: d.scrollHeight - d.clientHeight,
      side: d.scrollWidth - d.clientWidth,
      oneRow: Math.abs(priv.top - pub.top) < 1 && priv.right <= pub.left,
      mode: document.querySelector('.duo-public-compact') ? 'compact' : 'inline',
      smallest: Math.min(...heights),
      listScroll: rows ? rows.scrollHeight - rows.clientHeight : null,
      scrollsInside,
      allRowsVisible,
      underBar,
    };
  });

// Choice 10: every defined device, EN/SK, signed out and in (12-character nickname), 0/2/12
// games: no page scroll, the start buttons on one row, every button >= 48 px; inline at 390x844
// and larger upright/desktop windows, compact on short landscape phones (SCRUM-457: 320x568 is
// not pinned any more: without Pictures and Cards it has room for the inline list).
const INLINE = [
  'phone',
  'tablet',
  'tablet landscape',
  'foldable unfolded',
  'foldable with browser bar',
  'desktop',
];
const COMPACT = ['phone landscape', 'small phone landscape'];
for (const device of ALL_DEVICES)
  test(`layout at ${device.name} ${device.width}x${device.height}: no page scroll, one start row, 48 px buttons, EN/SK, signed in/out, 0/2/12 games`, async ({
    browser,
  }) => {
    test.setTimeout(300_000);
    for (const sk of [false, true])
      for (const account of ['out', 'in'] as const)
        for (const n of [0, 2, 12]) {
          const where = `${device.width}x${device.height} ${sk ? 'sk' : 'en'} signed ${account} ${n} games`;
          const context = await browser.newContext({
            viewport: { width: device.width, height: device.height },
            hasTouch: device.touch,
          });
          await context.addInitScript(() =>
            localStorage.setItem('bearmatics-logic-demo-seen', '1'),
          );
          const page = await context.newPage();
          await (account === 'in' ? signedIn(page) : signedOut(page));
          await fakeLobby(page, GAMES(n));
          await openHub(page, { sk });
          if (account === 'in') await expect(page.locator('.duo-points-note')).toBeVisible();
          await expect(page.locator('.duo-public-status, .duo-public-open')).not.toHaveCount(0);
          await page.waitForTimeout(200);
          const m = await hubNumbers(page);
          expect(m.scroll, `${where} page scroll`).toBe(0);
          expect(m.side, `${where} side scroll`).toBe(0);
          // Inline (the always-full list); compact hubs are as before (1280x520 signed in, Firefox:
          // the title was already 1-11 px into the bar's box before the review fixes).
          if (m.mode === 'inline')
            expect(m.underBar, `${where} title under the app bar`).toBe(false);
          expect(m.oneRow, `${where} start row`).toBe(true);
          expect(m.smallest, `${where} smallest button`).toBeGreaterThanOrEqual(48);
          if (INLINE.includes(device.name)) expect(m.mode, where).toBe('inline');
          if (COMPACT.includes(device.name)) expect(m.mode, where).toBe('compact');
          // SCRUM-457: the list scrolls inside only where 12 rows do not fit (the taller hub of
          // before always scrolled; tablets now show all 12 rows); the page never scrolls (above).
          // rv-app #6: either it scrolls inside or every row is wholly visible (never clipped).
          if (m.mode === 'inline' && n === 12)
            expect(
              m.scrollsInside || m.allRowsVisible,
              `${where} list scrolls inside or shows all rows (list scroll ${m.listScroll})`,
            ).toBe(true);
          await context.close();
        }
  });

test('200% text (320x568, 390x844, 1280x520): compact; Private and Public stack (they do not fit side by side), nothing sideways', async ({
  browser,
}) => {
  for (const [w, h] of [
    [320, 568],
    [390, 844],
    [1280, 520],
  ] as const)
    for (const sk of [false, true]) {
      const page = await duoPage(browser, { viewport: { width: w, height: h } });
      await fakeLobby(page, GAMES(2));
      await openHub(page, { sk });
      await page.addStyleTag({ content: 'html{font-size:200% !important}' });
      await page.waitForTimeout(300);
      const m = await hubNumbers(page);
      const where = `${w}x${h} 200% ${sk ? 'sk' : 'en'}`;
      expect(m.mode, where).toBe('compact');
      // Brief choice 1: one row unless the words cannot fit; at 200% they stack, Private first.
      const [pr, pu] = await Promise.all(
        ['.duo-start-private', '.duo-start-public'].map((sel) =>
          page.locator(sel).evaluate((e) => e.getBoundingClientRect().toJSON()),
        ),
      );
      expect(pr.bottom, `${where} Private above Public`).toBeLessThanOrEqual(pu.top + 1);
      expect(Math.round(pr.width), where).toBe(Math.round(pu.width));
      expect(m.side, `${where} side scroll`).toBe(0);
      expect(m.smallest, where).toBeGreaterThanOrEqual(48);
      await page.context().close();
    }
});

test('negative control: the no-scroll and one-row checks catch a taller compact button and a wrapped start row', async ({
  browser,
}) => {
  const page = await duoPage(browser, { viewport: { width: 320, height: 568 } });
  await fakeLobby(page, GAMES(2));
  await openHub(page);
  expect(await pageScroll(page)).toBe(0);
  const top = (sel: string) => page.locator(sel).evaluate((e) => e.getBoundingClientRect().top);
  expect(await top('.duo-start-private')).toBe(await top('.duo-start-public'));
  // The public list adapts to the room it gets (useCompactList re-measures on a resize: the
  // inline list scrolls inside, or the compact button shows), so a wrapped start row alone can be
  // absorbed by the time the page is read (seen on a loaded runner). Taller start buttons too: no
  // list size can make up for them; read after the layout settled.
  await page.addStyleTag({
    content:
      '.duo-public .duo-public-open{min-height:120px !important} .duo-start-row{grid-template-columns:1fr !important} .duo-start-row > button{min-height:200px !important}',
  });
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  await page.waitForTimeout(300);
  expect(await pageScroll(page)).toBeGreaterThan(0);
  expect(await top('.duo-start-private')).not.toBe(await top('.duo-start-public'));
});

// SCRUM-430 review fixes (rv-app findings 1-8; the lobby is faked unless noted).
test.describe('review fixes (rv-app)', () => {
  /** A hub with a faked lobby in a fresh context (optionally a touch screen). */
  async function fakeHub(
    browser: Browser,
    {
      width = 390,
      height = 844,
      games = 2,
      sk = false,
      touch = false,
      account = 'out' as 'out' | 'in',
      direct = false,
    } = {},
  ) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch });
    await context.addInitScript(() => localStorage.setItem('bearmatics-logic-demo-seen', '1'));
    const page = await context.newPage();
    await (account === 'in' ? signedIn(page) : mockSignedOut(page, '401'));
    const lobby = await fakeLobby(page, GAMES(games));
    // `direct`: the hub's own address (a reload): the account and points arrive while it shows.
    if (direct) {
      await page.goto(
        `/${sk ? 'sk' : 'en'}/games-for-two/pexeso?rooms=${encodeURIComponent(ROOMS)}`,
      );
      await expect(page.locator('.duo-hub h2')).toBeVisible();
    } else await openHub(page, { sk });
    if (account === 'in') await expect(page.locator('.duo-points-note')).toBeVisible();
    return { page, lobby };
  }
  /** SCRUM-457: the hub has no Pictures any more: "nothing changed" = still the hub, no game. */
  const unchanged = async (page: Page) => {
    await expect(page.locator('.duo-hub')).toBeVisible();
    await expect(page.locator('.duo-waiting, .duo-keypad')).toHaveCount(0);
  };

  for (const how of ['mouse double click', 'two touch taps 150 ms apart'] as const)
    test(`#1: a double tap on the window's × at 568x320 closes it and changes nothing under it (${how})`, async ({
      browser,
    }) => {
      const touch = how !== 'mouse double click';
      // SCRUM-457: the compact window at 568x320 (320x568 shows the list inline now).
      const { page } = await fakeHub(browser, { width: 568, height: 320, touch });
      await unchanged(page);
      const opener = page.locator('.duo-public-open');
      if (touch) {
        const o = (await opener.boundingBox())!;
        await page.touchscreen.tap(o.x + o.width / 2, o.y + o.height / 2);
      } else await opener.click();
      const dialog = page.getByRole('dialog', { name: 'Public games' });
      await expect(dialog).toBeVisible();
      await page.waitForTimeout(SETTLE_WAIT_MS);
      const x = (await dialog.getByRole('button', { name: 'Close public games' }).boundingBox())!;
      const [cx, cy] = [x.x + x.width / 2, x.y + x.height / 2];
      if (touch) {
        await page.touchscreen.tap(cx, cy);
        await page.waitForTimeout(150);
        await page.touchscreen.tap(cx, cy);
      } else await page.mouse.dblclick(cx, cy);
      await expect(dialog).toHaveCount(0);
      // What the window uncovered under the × (the review found the "15 pictures" radio).
      console.log(
        `[#1 ${how}] under the x:`,
        await page.evaluate(
          ([x, y]) => document.elementFromPoint(x, y)?.closest('label')?.textContent ?? 'no label',
          [cx, cy],
        ),
      );
      await page.waitForTimeout(SETTLE_WAIT_MS);
      await unchanged(page);
    });

  test('#2: list rows look the same inline (390x844) and in the window (568x320): light blue, not the native button', async ({
    browser,
  }) => {
    const LOOK = [
      'backgroundColor',
      'color',
      'borderTopWidth',
      'borderTopStyle',
      'borderTopColor',
      'borderBottomWidth',
      'borderRadius',
      'fontSize',
      'fontWeight',
      'lineHeight',
      'fontFamily',
    ] as const;
    const look = (page: Page, sel: string) =>
      page
        .locator(sel)
        .first()
        .evaluate(
          (el, props) => {
            const cs = getComputedStyle(el);
            const size = getComputedStyle(el.querySelector('.duo-public-size')!);
            return {
              ...Object.fromEntries(props.map((p) => [p, cs[p as keyof CSSStyleDeclaration]])),
              sizeWeight: size.fontWeight,
            };
          },
          [...LOOK] as string[],
        );
    const inline = await fakeHub(browser);
    const a = await look(inline.page, '.duo-public-inline .duo-public-row');
    const compact = await fakeHub(browser, { width: 568, height: 320 });
    await compact.page.locator('.duo-public-open').click();
    // (at 568x320 the window's first row opens under the pointer: move it off, no hover look)
    await compact.page.mouse.move(1, 1);
    const b = await look(compact.page, '.hint-dialog .duo-public-row');
    expect(a).toEqual(b);
    expect(a).toMatchObject({
      backgroundColor: 'rgb(222, 237, 255)',
      borderTopWidth: '1px',
      borderTopStyle: 'solid',
      borderTopColor: 'rgb(145, 175, 210)',
      borderRadius: '10px',
      sizeWeight: '700',
    });
    // Hover: its own hover look (not the native one).
    await inline.page.locator('.duo-public-inline .duo-public-row').first().hover();
    expect(
      await inline.page
        .locator('.duo-public-inline .duo-public-row')
        .first()
        .evaluate((e) => getComputedStyle(e).backgroundColor),
    ).toBe('rgb(207, 227, 251)');
  });

  // QA L1 (SCRUM-432): signed in, Firefox re-centred the 1366x900 and 1180x820 hubs by 8 px when
  // the first games arrived (the bar's points came after the first measure and moved the
  // heading); so the hub is checked signed out, signed in, and signed in loaded at its own
  // address (the account and points arrive while the hub shows).
  for (const [w, h] of [
    [390, 844],
    [820, 1180],
    [1180, 820],
    [1366, 900],
  ] as const)
    test(`#3: ${w}x${h} inline: Join private game stays put with 0, 1, 2, 12 games (the list scrolls inside), signed out and in`, async ({
      browser,
    }) => {
      const setups = [
        { account: 'out', direct: false },
        { account: 'in', direct: false },
        { account: 'in', direct: true },
      ] as const;
      for (const { account, direct } of setups)
        for (const sk of [false, true]) {
          const { page, lobby } = await fakeHub(browser, {
            width: w,
            height: h,
            games: 0,
            sk,
            account,
            direct,
          });
          const join = page.locator('.duo-join');
          const where = `${w}x${h} ${sk ? 'sk' : 'en'} signed ${account}${direct ? ' direct' : ''}`;
          await expect(page.locator('.duo-public-status')).not.toBeEmpty();
          await page.waitForTimeout(500);
          const at: number[] = [(await join.boundingBox())!.y];
          for (const n of [0, 1, 2, 12, 1, 0]) {
            lobby.send(GAMES(n));
            await expect(page.locator('.duo-public-inline .duo-public-row')).toHaveCount(n);
            await page.waitForTimeout(150);
            at.push((await join.boundingBox())!.y);
            expect(await pageScroll(page), `${where} ${n} games`).toBe(0);
          }
          console.log(`[#3 ${where}] Join private game top: ${at.join(', ')}`);
          const spread = Math.max(...at) - Math.min(...at);
          expect(spread, `${where}: ${at.join(', ')}`).toBeLessThanOrEqual(0.5);
          await page.context().close();
        }
    });

  test('#3 #8b: a single deliberate click on a stable row starts the join at once (no retry)', async ({
    browser,
  }) => {
    const { page } = await fakeHub(browser, { games: 2 });
    const joins: string[] = [];
    await page.routeWebSocket(/\/ws\?/, (ws) => {
      joins.push(ws.url());
    });
    const target = page.locator('.duo-public-inline .duo-public-row').nth(1);
    await expect(target).toBeVisible();
    await page.waitForTimeout(SETTLE_WAIT_MS);
    const code = await target.getAttribute('data-code');
    await target.click();
    await expect.poll(() => joins.length, { timeout: 2000 }).toBe(1);
    expect(joins[0]).toContain(`code=${code}`);
    expect(joins[0]).toContain('from=list');
  });

  // QA L2 (SCRUM-432): in Firefox the scrolling list itself was an unnamed Tab stop before the
  // first row once the rows overflow (5+ games at 390x844).
  // SCRUM-457: 5 rows fit at 390x844 now (no Pictures/Cards on the hub): 12 games only.
  test('L2: with the list scrolling (12 games, 390x844) Tab from Public goes straight to the first row, and on through the rows (EN/SK)', async ({
    browser,
  }) => {
    for (const sk of [false, true])
      for (const n of [12]) {
        const { page } = await fakeHub(browser, { width: 390, height: 844, games: n, sk });
        const rows = page.locator('.duo-public-inline .duo-public-row');
        await expect(rows).toHaveCount(n);
        const list = page.locator('.duo-public-inline .duo-public-rows');
        expect(
          await list.evaluate((e) => e.scrollHeight - e.clientHeight),
          `${n} games scroll`,
        ).toBeGreaterThan(0);
        await page.locator('.duo-start-public').focus();
        const focused = () =>
          page.evaluate(() => {
            const e = document.activeElement as HTMLElement | null;
            return `${e?.tagName}.${e?.className}@${e?.dataset.code ?? ''}`;
          });
        await page.keyboard.press('Tab');
        expect(await focused(), `${sk ? 'sk' : 'en'} ${n}: first Tab`).toBe(
          `BUTTON.duo-public-row@${GAMES(n)[0].code}`,
        );
        await page.keyboard.press('Tab');
        expect(await focused(), `${sk ? 'sk' : 'en'} ${n}: second Tab`).toBe(
          `BUTTON.duo-public-row@${GAMES(n)[1].code}`,
        );
        // Out of the Tab order, still focusable by script (no scroll stop of its own).
        await expect(list).toHaveAttribute('tabindex', '-1');
        await page.context().close();
      }
  });

  test('#4: Private and Public keep one row at 320 px (EN/SK) with 1.4em locks; Public has the open lock', async ({
    browser,
  }) => {
    for (const sk of [false, true]) {
      const { page } = await fakeHub(browser, { width: 320, height: 568, sk });
      const m = await hubNumbers(page);
      expect(m.oneRow, sk ? 'sk' : 'en').toBe(true);
      expect(m.side).toBe(0);
      for (const sel of ['.duo-start-private', '.duo-start-public']) {
        const r = await page.locator(sel).evaluate((b) => {
          const icon = b.querySelector('svg')!;
          return {
            em: icon.getBoundingClientRect().width / parseFloat(getComputedStyle(b).fontSize),
            icon: icon.dataset.icon,
            overflow: b.scrollWidth - b.clientWidth,
          };
        });
        expect(r.em, sel).toBeCloseTo(1.4, 2);
        expect(r.overflow, sel).toBe(0);
        expect(r.icon).toBe(sel === '.duo-start-public' ? 'lockOpen' : 'lock');
      }
      await page.context().close();
    }
  });

  test('#5: at 390 wide the hub switches from compact to inline once as the window grows (600-800 px, EN/SK)', async ({
    browser,
  }) => {
    test.setTimeout(400_000);
    for (const sk of [false, true]) {
      const modes: string[] = [];
      for (let h = 600; h <= 800; h += 10) {
        const { page } = await fakeHub(browser, { width: 390, height: h, sk });
        await expect(page.locator('.duo-public-status, .duo-public-open')).not.toHaveCount(0);
        const m = await hubNumbers(page);
        expect(m.scroll, `390x${h}`).toBe(0);
        modes.push(`${h}:${m.mode[0]}`);
        await page.context().close();
      }
      const seq = modes.map((s) => s.slice(-1)).join('');
      console.log(`[#5 ${sk ? 'sk' : 'en'}] ${modes.join(' ')}`);
      expect(seq, modes.join(' ')).toMatch(/^c*i*$/);
      expect(seq.endsWith('i'), 'inline by 800 px').toBe(true);
    }
  });

  test('#6: growing from compact to inline with the window open: the window closes, focus goes to the list heading', async ({
    browser,
  }) => {
    // SCRUM-457: compact at 568x320 (320x568 is inline now), then 390x844.
    const { page } = await fakeHub(browser, { width: 568, height: 320 });
    await page.locator('.duo-public-open').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const heading = page.getByRole('region', { name: 'Public games' }).getByRole('heading');
    await expect(heading).toBeFocused();
    await expect(heading).toHaveAttribute('tabindex', '-1');
  });

  test('#7 (real rooms server): a Public game keeps "in the list" after a reload of its code screen', async ({
    browser,
  }) => {
    const a = await hub(browser);
    const code = await start(a, 'public');
    const line = a.locator('.duo-public-line');
    await expect(line).toHaveText('Your game is in the list of public games.');
    await a.reload();
    await expect(a.locator('.duo-code')).toBeVisible();
    expect(await codeOf(a)).toBe(code);
    await expect(line).toHaveText('Your game is in the list of public games.');
    // A private one stays without the line after a reload.
    await a.getByRole('button', { name: 'Back' }).click();
    await expect(a.locator('.duo-hub')).toBeVisible();
    await a.waitForTimeout(SETTLE_WAIT_MS);
    await start(a, 'private');
    await a.reload();
    await expect(a.locator('.duo-code')).toBeVisible();
    await expect(a.locator('.duo-code .duo-tiles')).toBeVisible();
    await expect(line).toHaveCount(0);
  });
});
