import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  CARD_SET_KEY,
  chooseSettings,
  duoPage,
  joinGame,
  openHub,
  PEXESO_SIZE_KEY,
  playToEnd,
  pressStart,
  RACE_LEVEL_KEY,
  readCode,
  startGame,
  takenPlaces,
} from './support/duo';
import { chooseLevel, openRaceHub, racePuzzleData, startRace } from './support/race';
import { SETTLE_WAIT_MS } from './support/timing';

// SCRUM-456/457 (AC 1-5, 8-12, 14): the room settings in the waiting room against the REAL local
// rooms server (protocol 7), 2-3 browser contexts. Pexeso: no Pictures/Cards on the hub, a new
// room starts with the device's remembered values, the creator changes them any number of times,
// the others' read-only line and card back follow within 1 s, Start deals the current values,
// Play again keeps them, the joiner's storage never changes. Trail race: the remembered level.
// Cards are identified by data attributes only (never by looking at the art).

test.describe.configure({ timeout: 180_000 });

const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);
const boardSets = (page: Page) =>
  page
    .locator('.duo-practice .pexeso-card .pexeso-face')
    .evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('data-set')))]);
const line = (p: Page) => p.locator('.room-settings-line');
const sizeInput = (p: Page, n: number) =>
  p.locator(`.room-settings input[name="duo-size"][value="${n}"]`);
const setInput = (p: Page, set: string) =>
  p.locator(`.room-settings input[name="duo-cards"][value="${set}"]`);
/** A page whose localStorage is blocked (reading `localStorage` throws, as in some privacy modes). */
async function blockedPage(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  // localStorage only (the room code and tab id live in sessionStorage).
  await context.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
  });
  return context.newPage();
}
/** Counts the settings messages a page sends to the rooms server. */
function countSettingsSent(page: Page) {
  const sent = { n: 0 };
  page.on('websocket', (ws) =>
    ws.on('framesent', (f) => {
      if (typeof f.payload === 'string' && f.payload.includes('"t":"settings"')) sent.n++;
    }),
  );
  return sent;
}

test('Pexeso: remembered start, the creator changes pictures and cards, the joiner follows within 1 s, Start / Play again / Start use the current values; the joiner never saves', async ({
  browser,
}) => {
  // The creator's device remembered 10 pictures and Pokémon (set before the app loads).
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(
    ([k1, k2]) => {
      localStorage.setItem('bearmatics-logic-demo-seen', '1');
      if (!sessionStorage.getItem('seeded')) {
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem(k1, '10');
        localStorage.setItem(k2, JSON.stringify('pokemon'));
      }
    },
    [PEXESO_SIZE_KEY, CARD_SET_KEY],
  );
  const a = await ctx.newPage();
  const b = await duoPage(browser);
  await openHub(a);
  // AC1: no Pictures or Cards on the hub.
  await expect(a.locator('.duo-hub fieldset, .duo-hub input[type="radio"]')).toHaveCount(0);
  const code = await startGame(a);
  // AC2: the room starts with the remembered values.
  await expect(sizeInput(a, 10)).toBeChecked();
  await expect(setInput(a, 'pokemon')).toBeChecked();
  await openHub(b, { set: 'classic' });
  await joinGame(b, code);
  await expect(takenPlaces(a)).toHaveCount(2);
  // AC4: the joiner reads one line with the card back (no radios), nothing announced yet.
  await expect(b.locator('.room-settings input')).toHaveCount(0);
  await expect(line(b)).toHaveText('10 pictures · Pokémon cards');
  await expect(b.locator('.room-settings-back')).toHaveAttribute('data-set', 'pokemon');
  await expect(b.locator('.room-settings-back')).toHaveAttribute('aria-hidden', 'true');
  await expect(b.locator('.room-settings-news')).toHaveText('');
  // AC3: several changes; each reaches the joiner within 1 s (line, card back, polite news).
  for (const [size, set] of [
    [15, 'pokemon'],
    [15, 'classic'],
    [6, 'classic'],
  ] as const) {
    await chooseSettings(a, { size, set });
    await expect(line(b)).toHaveText(
      `${size} pictures · ${set === 'pokemon' ? 'Pokémon' : 'Classic'} cards`,
      { timeout: 1000 },
    );
    await expect(b.locator('.room-settings-back')).toHaveAttribute('data-set', set, {
      timeout: 1000,
    });
    await expect(b.locator('.room-settings-news')).toHaveText(
      `${size} pictures, ${set === 'pokemon' ? 'Pokémon' : 'Classic'} cards chosen`,
    );
  }
  // Start deals the current values on both devices (12 cards, Classic).
  await pressStart(a, 2, [a, b]);
  for (const p of [a, b]) {
    await expect(p.locator('.pexeso-card')).toHaveCount(12);
    expect(await boardSets(p)).toEqual(['classic']);
  }
  await playToEnd([a, b]);
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await a.getByRole('button', { name: 'Play again' }).click();
  await b.waitForTimeout(SETTLE_WAIT_MS);
  await b.getByRole('button', { name: 'Play again' }).click();
  // AC5: the waiting room keeps the values; the creator changes them; the next Start uses them.
  await expect(a.locator('.duo-waiting')).toBeVisible();
  await expect(sizeInput(a, 6)).toBeChecked();
  await expect(setInput(a, 'classic')).toBeChecked();
  await expect(line(b)).toHaveText('6 pictures · Classic cards');
  await chooseSettings(a, { size: 10, set: 'pokemon' });
  await expect(line(b)).toHaveText('10 pictures · Pokémon cards', { timeout: 1000 });
  await pressStart(a, 2, [a, b]);
  for (const p of [a, b]) {
    await expect(p.locator('.pexeso-card')).toHaveCount(20);
    expect(await boardSets(p)).toEqual(['pokemon']);
  }
  // AC9: the creator's device remembers its last choice; the joiner's storage is unchanged.
  expect(await stored(a, PEXESO_SIZE_KEY)).toBe('10');
  expect(await stored(a, CARD_SET_KEY)).toBe('"pokemon"');
  expect(await stored(b, PEXESO_SIZE_KEY)).toBeNull();
  expect(await stored(b, CARD_SET_KEY)).toBe('"classic"');
});

test('Pexeso: empty storage starts at 6 / Classic; blocked storage too (and the room still works)', async ({
  browser,
}) => {
  const fresh = await duoPage(browser);
  await openHub(fresh);
  await startGame(fresh);
  await expect(sizeInput(fresh, 6)).toBeChecked();
  await expect(setInput(fresh, 'classic')).toBeChecked();
  const blocked = await blockedPage(browser);
  await openHub(blocked);
  await startGame(blocked);
  await expect(sizeInput(blocked, 6)).toBeChecked();
  await expect(setInput(blocked, 'classic')).toBeChecked();
  // A change still works (only the remembering is lost).
  await chooseSettings(blocked, { size: 15 });
});

test('AC8: a public row follows a change; a join from a just-changed row lands with the current settings', async ({
  browser,
}) => {
  const a = await duoPage(browser);
  await openHub(a);
  await a.locator('.duo-start-public').click();
  const code = await readCode(a);
  const c = await duoPage(browser);
  await openHub(c);
  if (await c.locator('.duo-public-open').count()) await c.locator('.duo-public-open').click();
  const row = c.locator(`.duo-public-row[data-code="${code}"]`);
  await expect(row.locator('.duo-public-size')).toHaveText('6 pictures');
  await expect(row.locator('.duo-public-back')).toHaveAttribute('data-set', 'classic');
  await chooseSettings(a, { size: 15, set: 'pokemon' });
  // The row follows (the server sends at most one row update per second).
  await expect(row.locator('.duo-public-size')).toHaveText('15 pictures', { timeout: 3000 });
  await expect(row.locator('.duo-public-back')).toHaveAttribute('data-set', 'pokemon');
  await expect(row).toHaveAttribute('aria-label', /15 pictures, Pokémon cards, 1 of 4 players/);
  // A change right before the join: the joiner lands with the room's current settings.
  await chooseSettings(a, { size: 10 });
  await c.waitForTimeout(SETTLE_WAIT_MS);
  await row.click();
  await expect(takenPlaces(a)).toHaveCount(2);
  await expect(line(c)).toHaveText('10 pictures · Pokémon cards');
});

test('AC10: the tap that opened the waiting room changes nothing; a quick double tap sends at most one change', async ({
  browser,
}) => {
  const a = await duoPage(browser);
  const sent = countSettingsSent(a);
  await openHub(a);
  // As soon as the creator's block appears (the room answered), a tap lands on "15 pictures".
  const early = a.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const fire = () => {
          const label = document.querySelectorAll<HTMLElement>(
            '.room-settings .duo-sizes label',
          )[2];
          if (!label) return false;
          for (const detail of [1, 2])
            label.dispatchEvent(
              new MouseEvent('click', { bubbles: true, cancelable: true, detail }),
            );
          resolve('tapped');
          return true;
        };
        const ob = new MutationObserver(() => fire() && ob.disconnect());
        ob.observe(document.body, { childList: true, subtree: true });
      }),
  );
  await a.locator('.duo-start-private').click();
  expect(await early).toBe('tapped');
  await a.waitForTimeout(800);
  await expect(sizeInput(a, 6)).toBeChecked();
  expect(sent.n).toBe(0);
  // A deliberate double click after the settle time: one change only.
  const label = a.locator('.room-settings .duo-sizes label').nth(1);
  const box = (await label.boundingBox())!;
  await a.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await a.mouse.down({ clickCount: 1 });
  await a.mouse.up({ clickCount: 1 });
  await a.mouse.down({ clickCount: 2 });
  await a.mouse.up({ clickCount: 2 });
  await expect(sizeInput(a, 10)).toBeChecked();
  // Card-set tiles: same guard (a double tap on a tile = one change).
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await a.locator('.room-settings .card-set[data-set="pokemon"]').dblclick();
  await expect(setInput(a, 'pokemon')).toBeChecked();
  await a.waitForTimeout(300);
  expect(sent.n).toBe(2);
});

test('rv-app #1: a joiner who pressed Play again and missed the waiting room follows the next game with the new size', async ({
  browser,
}) => {
  const a = await duoPage(browser);
  const b = await duoPage(browser);
  // B's link goes quiet for a while (server → B held back and never delivered), as after a short
  // screen lock or network blip; then the next server message reaches B again.
  let quiet = false;
  await b.routeWebSocket(/\/ws\?/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((m) => {
      if (!quiet) ws.send(m);
    });
  });
  await openHub(a);
  const code = await startGame(a);
  await openHub(b);
  await joinGame(b, code);
  await pressStart(a, 2, [a, b]);
  await expect(b.locator('.pexeso-card')).toHaveCount(12);
  await playToEnd([a, b]);
  await b.waitForTimeout(SETTLE_WAIT_MS);
  await b.getByRole('button', { name: 'Play again' }).click();
  await expect(b.locator('.duo-waiting')).toBeVisible();
  quiet = true;
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await a.getByRole('button', { name: 'Play again' }).click();
  await expect(a.locator('.duo-waiting')).toBeVisible();
  await chooseSettings(a, { size: 10 });
  await pressStart(a, 2, [a]);
  await expect(a.locator('.pexeso-card')).toHaveCount(20);
  quiet = false;
  // A's flip makes the server send B the running game (10 pictures, 20 cards).
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await a.locator('.duo-practice .pexeso-card').first().click();
  await expect(b.locator('.duo-practice .pexeso-card')).toHaveCount(20, { timeout: 5000 });
  await expect(b.locator('.duo-waiting')).toHaveCount(0);
});

test('AC12: keyboard: arrows move the picture count (focus follows the server value), Tab to Cards and Start', async ({
  browser,
}) => {
  const a = await duoPage(browser);
  await openHub(a);
  await startGame(a);
  await a.waitForTimeout(SETTLE_WAIT_MS);
  await sizeInput(a, 6).focus();
  await a.keyboard.press('ArrowRight');
  await expect(sizeInput(a, 10)).toBeChecked();
  await expect(sizeInput(a, 10)).toBeFocused();
  await a.waitForTimeout(600);
  await a.keyboard.press('ArrowRight');
  await expect(sizeInput(a, 15)).toBeChecked();
  await expect(a.getByRole('group', { name: 'Pictures' })).toBeVisible();
  await a.keyboard.press('Tab');
  await expect(setInput(a, 'classic')).toBeFocused();
  await a.keyboard.press('Tab');
  await expect(a.locator('.duo-room-start')).toBeFocused();
});

test('Trail race: a new room starts with the remembered level (L1 with none or blocked storage); the creator saves, the joiner does not', async ({
  browser,
}) => {
  const a = await duoPage(browser);
  await openRaceHub(a);
  await a.evaluate((k) => localStorage.setItem(k, '11'), RACE_LEVEL_KEY);
  await a.locator('.duo-start-private').click();
  const code = await readCode(a);
  await expect(a.locator('input[name="race-level"]').nth(2)).toBeChecked();
  const b = await duoPage(browser);
  await openRaceHub(b);
  await joinGame(b, code);
  await expect(b.locator('.race-level-line')).toHaveText('Level 3 · 6×6');
  await chooseLevel(a, 2);
  await expect(b.locator('.race-level-line')).toHaveText('Level 2 · 4×4 with walls', {
    timeout: 1000,
  });
  expect(await stored(a, RACE_LEVEL_KEY)).toBe('10');
  expect(await stored(b, RACE_LEVEL_KEY)).toBeNull();
  await startRace(a, [a, b]);
  for (const p of [a, b]) expect((await racePuzzleData(p)).size).toBe('4');
  const blocked = await blockedPage(browser);
  await openRaceHub(blocked);
  await blocked.locator('.duo-start-private').click();
  // (a slow first room on a loaded runner: the room's answer may take a few seconds)
  await expect(blocked.locator('input[name="race-level"]').first()).toBeChecked({
    timeout: 15_000,
  });
});
