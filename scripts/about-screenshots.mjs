#!/usr/bin/env node
// SCRUM-222: phone screenshots for the About page (SCRUM-218), 10 per language (SCRUM-262: Logic;
// SCRUM-289: Logic level 2; SCRUM-241: Word search; SCRUM-299: Logic level 3 patterns;
// SCRUM-324: the Logic menu with Levels 6-8 and a Pexeso board; SCRUM-403: the menu tree, Home ->
// subject -> topic -> levels: a subject screen, and the Matching pairs menu instead of Logic's;
// SCRUM-426: the Pexeso-with-a-friend hub with the public games list, inline and compact, and
// the public games window, with a faked lobby of two Classic games; SCRUM-434: Pexeso with
// friends for 2-4 players: the waiting room with 4 bears, a 4-player game and the end screen
// with a tie at the top, with a faked rooms socket; the Demo Bear is the creator, seat 1;
// SCRUM-444: rooms protocol 6, the game choice of Games with friends and Trail race: the waiting
// room with the level choice, a race with one bear finished, my frozen board and the recap with a
// tie at the top, +2 points; the race clock is paused, so its times are the same every run;
// SCRUM-453: rooms protocol 7 (`settings`); the hub without Pictures and Cards, the creator's
// Pexeso waiting room with 3 bears and Pictures + Cards, a joiner's waiting room with the
// read-only line and the card back; the small-phone compact hub shots are gone: since the hub lost
// Pictures and Cards, small phones show the list on the page, and only phones held sideways get
// the Public games button).
// Take them from a build WITHOUT the owner's Pokémon card files (README, equivalence check).
// Usage: npm run about:shots  (builds, then runs this script), or
//        node scripts/about-screenshots.mjs [--dist dist] [--langs en,sk] [--shots course,leaderboard]
// Renders the built app (dist/) in Chromium at 390 x 844 (phone, portrait, touch) with /api mocked
// by made-up demo data (scripts/about-demo.json: player "Demo Bear" and a 14-player leaderboard;
// no real children, no server or database needed), a seeded Math.random (same exercises every
// run), a fixed clock and reduced motion. Writes public/about/<lang>/<name>.webp (WebP encoded by
// the browser itself, quality lowered step by step until each image is under 60 KB).
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { settle } from './equivalence/capture.mjs';
import {
  drawTrail,
  duoHub,
  duoRoom,
  FROZEN,
  initScript,
  raceHub,
  raceRoom,
  skipTrailDemo,
  startTrail,
  trailSolution,
} from './equivalence/states.mjs';

const root = resolve(import.meta.dirname, '..');
const demo = JSON.parse(readFileSync(join(root, 'scripts', 'about-demo.json'), 'utf8'));
const { values: args } = parseArgs({
  options: {
    dist: { type: 'string', default: join(root, 'dist') },
    out: { type: 'string', default: join(root, 'public', 'about') },
    langs: { type: 'string', default: 'en,sk' },
    // Default: every screenshot in STEPS (SCRUM-423: the one list here).
    shots: { type: 'string' },
  },
});
const VIEWPORT = { width: 390, height: 844 };
/**
 * SCRUM-426: shots taken on a small phone (320 x 568; the same list as SMALL_SHOTS in
 * src/about/aboutCopy.ts; About.test reads every file's size). None since SCRUM-453.
 */
const SMALL_VIEWPORT = { width: 320, height: 568 };
const SMALL_SHOTS = [];
const MAX_BYTES = 60 * 1024;
const CLOCK = new Date('2026-06-15T09:00:00+02:00');
/** Demo lesson time on the summary shot (SCRUM-211). */
const LESSON_MS = 65_000;
/** SCRUM-434: demo game time on the Pexeso-with-friends end screen (3:25). */
const DUO_GAME_MS = 205_000;

/** The built app with the same fallback as the Worker's assets: unknown paths get index.html. */
function serve(dir) {
  const types = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.mp3': 'audio/mpeg',
  };
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = resolve(dir, `.${path}`);
    if (!file.startsWith(dir) || !existsSync(file) || statSync(file).isDirectory())
      file = join(dir, 'index.html');
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  return new Promise((done) =>
    server.listen(0, '127.0.0.1', () =>
      done({ server, url: `http://127.0.0.1:${server.address().port}` }),
    ),
  );
}

/** /api answers for the signed-in demo player. `summary` starts 5 points lower (see summary). */
async function mockApi(page, { summary = false } = {}) {
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (body, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/api/me') return json({ account: demo.account });
    if (path === '/api/progress') return json(summary ? demo.summary.before : demo.progress);
    if (path === '/api/progress/lessons') return json({ lessonId: 'demo-lesson' });
    if (path === '/api/progress/lessons/finish') return json(demo.summary.after);
    if (path === '/api/leaderboard') return json(demo.leaderboard);
    return json({ available: false });
  });
}

/** SCRUM-403: the subject (Home card `.subject-<s>`) of each topic (card `.topic-<t>`). */
const SUBJECT_OF = {
  'small-maths': 'maths',
  'add-subtract': 'maths',
  'multiply-divide': 'maths',
  'honey-hunt': 'logic',
  'what-comes-next': 'logic',
  'word-search': 'logic',
  'matching-pairs': 'memory',
  'pokemon-names': 'memory',
  words: 'english',
  'number-trail': 'logic',
};

async function home(page, lang) {
  await page.goto('/');
  await page.locator('.course-option').first().waitFor();
  await page.locator('.streak-chip').waitFor();
  if (lang === 'sk') {
    await page.locator('.settings-button').click();
    await page.getByRole('button', { name: 'Slovenčina', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.locator('[role=dialog]').waitFor({ state: 'detached' });
    // Closing Settings returns focus to the gear: no focus ring in the picture (QA224-02).
    await page.evaluate(() => document.activeElement?.blur?.());
  }
}

/** Home -> a subject's screen (its topic cards). */
async function openSubject(page, subject) {
  await page.locator(`.subject-${subject}`).click();
  await page.locator('.subject-choice').waitFor();
}

/**
 * Home -> the topic's subject -> the topic's level menu (/<lang>/<subject>/<topic>). The topic
 * card is pressed with Enter: a tap within 600 ms of the subject tap is ignored as the rest of
 * a double tap, and the summary shot holds the fake clock.
 */
async function openTopic(page, topic) {
  await openSubject(page, SUBJECT_OF[topic]);
  await page.locator(`.topic-${topic}`).press('Enter');
  await page.locator('.selection .start-button').waitFor();
}

async function startLesson(page, topic, levelIndex, size) {
  await openTopic(page, topic);
  await page.locator('.level-option').nth(levelIndex).click();
  await page
    .locator('.session-options label')
    .filter({ hasText: new RegExp(`^${size}\\b`) })
    .click();
  await page.locator('.start-button').click();
  await page.locator('.practice').waitFor();
}

/** Numbers of the equation on screen and the position of the blank (0, 1 or 2 = result). */
function terms(page) {
  return page.locator('.equation').evaluate((element) => {
    const parts = [...element.querySelectorAll('[data-term]')];
    return {
      numbers: parts.map((p) => Number(p.textContent)),
      blank: parts.findIndex((p) => p.querySelector('input')),
    };
  });
}

/**
 * Starts lessons until the first exercise is a good example (e.g. groups big enough to show
 * pictures). Deterministic: the seeded Math.random gives the same lessons in the same order.
 */
async function startExample(page, topic, levelIndex, wanted) {
  await openTopic(page, topic);
  for (let tries = 0; tries < 50; tries++) {
    await page.locator('.level-option').nth(levelIndex).click();
    await page.locator('.start-button').click();
    await page.locator('.practice').waitFor();
    if (wanted(await terms(page))) return;
    await page.locator('.back-button').click();
    await page.locator('.level-option').first().waitFor();
  }
  throw new Error(`no good example for ${topic} level ${levelIndex + 1}`);
}

/** The right answer of the maths exercise on screen, read from the equation. */
function answer(page) {
  return page.locator('.equation').evaluate((element) => {
    const parts = [...element.querySelectorAll('[data-term]')];
    const blank = parts.findIndex((p) => p.querySelector('input'));
    const [a, b, c] = parts.map((p) => Number(p.textContent));
    const op = element.querySelector('.operator').textContent.trim();
    const ops = {
      '+': [c - b, c - a, a + b],
      '−': [c + b, a - c, a - b],
      '×': [c / b, c / a, a * b],
      '÷': [c * b, a / c, a / b],
      ':': [c * b, a / c, a / b],
    };
    return ops[op][blank];
  });
}

async function solve(page) {
  for (const digit of String(await answer(page)))
    await page
      .locator('.number-pad button')
      .filter({ hasText: new RegExp(`^${digit}$`) })
      .click();
  await page.locator('.answer-button').click();
  await page.locator('.feedback-correct').first().waitFor();
}

/** How each screenshot is reached with real controls (selectors work in both languages). */
const STEPS = {
  course: home,
  // SCRUM-403: a subject's screen (Logic: Honey hunt, What comes next?, Word search, with ages;
  // SCRUM-418: and Number trail).
  subject: async (page, lang) => {
    await home(page, lang);
    await openSubject(page, 'logic');
  },
  // SCRUM-309: "Bear picks a game", age 7, a game with the table's sign (★ or 1/2) next to x1.5.
  'bear-picks': async (page, lang) => {
    await home(page, lang);
    await page.locator('.bear-picks-button').click();
    await page.locator('.pick-age').waitFor();
    await page.clock.runFor(1_000); // the screen ignores taps in its first 600 ms
    await page.locator('.pick-age-button').nth(2).click();
    await page.locator('.pick-next').waitFor();
    await page.clock.runFor(1_000);
    for (let tries = 0; tries < 50 && !(await page.locator('.pick-tag-table').count()); tries++) {
      await page.locator('.pick-another').click();
      // Choose another ignores a tap right after the screen changed: let the fake clock move on.
      await page.clock.runFor(1_000);
    }
    await page.locator('.pick-tag-table').waitFor();
  },
  'small-maths': async (page, lang) => {
    await home(page, lang);
    // Two groups of pictures, the result to find.
    await startExample(
      page,
      'small-maths',
      0,
      ({ numbers: [a, b], blank }) => blank === 2 && a >= 2 && b >= 2 && a !== b,
    );
  },
  'take-away': async (page, lang) => {
    await home(page, lang);
    // A full basket; the child has already taken some pictures out.
    await startExample(
      page,
      'small-maths',
      1,
      ({ numbers: [a, b], blank }) => blank === 2 && a >= 4 && b >= 2 && b < a,
    );
    const { numbers } = await terms(page);
    for (let i = 0; i < numbers[1]; i++) {
      await page.locator('.in-basket .basket-picture').first().click();
      // Quick repeated taps are ignored by the app: let the (fake) clock move on between taps.
      await page.clock.runFor(1_000);
    }
    await page
      .locator('.taken-out .basket-picture')
      .nth(numbers[1] - 1)
      .waitFor();
    // Back to the answer box, as when the child goes on to type the answer.
    await page.locator('.equation input').focus();
  },
  logic: async (page, lang) => {
    await home(page, lang);
    // SCRUM-289: Honey hunt level 2 (stones). Puzzles 1-3 of a 5-puzzle lesson are solved; the 4th (a way
    // round of 6 moves) gets its six arrows planned.
    await startLesson(page, 'honey-hunt', 1, 5);
    await page.clock.runFor(6_000); // the demo
    await page.locator('.logic-board').waitFor();
    // The shortest way from the board's accessible name (bear, honey, then the stones).
    const path = async () => {
      const label = await page.locator('.logic-board').getAttribute('aria-label');
      const [bearRow, bearCol, honeyRow, honeyCol, ...rest] = label.match(/\d+/g).map(Number);
      const stones = new Set();
      for (let i = 0; i < rest.length; i += 2) stones.add(`${rest[i]},${rest[i + 1]}`);
      const moves = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] };
      const queue = [[bearRow, bearCol, []]];
      const seen = new Set([`${bearRow},${bearCol}`]);
      while (queue.length) {
        const [row, col, way] = queue.shift();
        if (row === honeyRow && col === honeyCol) return way;
        for (const [name, [dr, dc]] of Object.entries(moves)) {
          const next = `${row + dr},${col + dc}`;
          if (row + dr < 1 || row + dr > 4 || col + dc < 1 || col + dc > 4) continue;
          if (stones.has(next) || seen.has(next)) continue;
          seen.add(next);
          queue.push([row + dr, col + dc, [...way, name]]);
        }
      }
      throw new Error('no way to the honey');
    };
    for (let i = 0; i < 3; i++) {
      for (const arrow of await path()) await page.locator(`.arrow-${arrow}`).click();
      await page.locator('.logic-go').click();
      await page.clock.runFor(4_000);
      await page.locator('.logic-actions .answer-button').click();
    }
    for (const arrow of await path()) await page.locator(`.arrow-${arrow}`).click();
  },
  patterns: async (page, lang) => {
    await home(page, lang);
    // SCRUM-299: "What comes next?" level 1, the first row of a lesson (after the demo).
    await startLesson(page, 'what-comes-next', 0, 5);
    await page.clock.runFor(6_000); // the demo (reduced motion: still steps)
    await page.locator('.pattern-row').waitFor();
    await page.evaluate(() => document.activeElement?.blur?.());
  },
  // SCRUM-403: Memory -> Matching pairs, its 3 levels, Level 2 chosen (no exercise count);
  // SCRUM-390: in the count's place the Cards choice, with Classic chosen. Taken from a build
  // without the owner's card files: the other choice shows the neutral stand-in back.
  'matching-pairs-menu': async (page, lang) => {
    await home(page, lang);
    await page.evaluate(() => localStorage.setItem('bearmatics-pexeso-cards', '"classic"'));
    await openTopic(page, 'matching-pairs');
    await page.locator('.level-option').nth(1).click();
    await page.evaluate(() => document.activeElement?.blur?.());
  },
  // SCRUM-324: a Matching pairs board (Level 1) in the middle of a game: two pairs found from
  // memory, then two cards of a miss still open (the clock holds them).
  pexeso: async (page, lang) => {
    await home(page, lang);
    // Never the owner's Pokémon cards in a screenshot: the Classic set, chosen explicitly.
    await page.evaluate(() => localStorage.setItem('bearmatics-pexeso-cards', '"classic"'));
    await openTopic(page, 'matching-pairs');
    await page.locator('.level-option').nth(0).click();
    await page.locator('.start-button').click();
    await page.locator('.pexeso-card').first().waitFor();
    await page.clock.runFor(1_000); // the board ignores taps for its first 600 ms
    const names = () =>
      page
        .locator('.pexeso-card')
        .evaluateAll((cards) => cards.map((c) => c.getAttribute('aria-label')));
    // "Card 3, apple" / "Karta 3, jablko" when open, "apple, found" once its pair is found.
    const picture = (name) => /^\S+ \d+, (.*)$/.exec(name)?.[1] ?? name.split(', ')[0];
    const open = async (i) => {
      await page.locator('.pexeso-card').nth(i).click();
      await page.clock.runFor(400); // taps closer than 300 ms are ignored
      return picture((await names())[i]);
    };
    // Played from memory (never a forgotten miss, so the points stay full). Two pairs, then one
    // miss left open.
    const known = new Map(); // index -> picture of a seen card not found yet
    const partner = (i) =>
      [...known].find(([j, p]) => j !== i && p !== null && p === known.get(i))?.[0];
    const next = () => Array.from({ length: 12 }, (_, i) => i).find((i) => !known.has(i));
    let pairs = 0;
    for (let turn = 0; turn < 12; turn++) {
      // A pair already seen (both cards) first, else a new card and then its partner or a new one.
      const seenPair = [...known.keys()].find((i) => partner(i) !== undefined);
      const a = seenPair ?? next();
      known.set(a, await open(a));
      const b = partner(a) ?? next();
      known.set(b, await open(b));
      if (known.get(a) === known.get(b)) {
        known.set(a, null).set(b, null); // found: never opened again
        pairs++;
      } else if (pairs >= 2) break; // the miss stays open (the clock is held)
      await page.clock.runFor(2_000); // a miss closes after 1.5 s
    }
    await page.evaluate(() => document.activeElement?.blur?.());
  },
  english: async (page, lang) => {
    await home(page, lang);
    await startLesson(page, 'words', 0, 10);
    await page.locator('.word-option').first().waitFor();
  },
  wordsearch: async (page, lang) => {
    await home(page, lang);
    // SCRUM-241: Level 1, two of the five listed words found (the first two of the list).
    await startLesson(page, 'word-search', 0, 5);
    await page.locator('.ws-board').waitFor();
    const ends = await page.evaluate(() => {
      const letters = [...document.querySelectorAll('.ws-cell')].map((c) => c.textContent);
      const words = [...document.querySelectorAll('.ws-word')].map((b) => b.textContent);
      const at = (r, c) => (r >= 0 && r < 6 && c >= 0 && c < 6 ? letters[r * 6 + c] : '');
      return words.slice(0, 2).map((word) => {
        for (let r = 0; r < 6; r++)
          for (let c = 0; c < 6; c++)
            for (const [dr, dc] of [
              [0, 1],
              [1, 0],
            ])
              if ([...word].every((ch, i) => at(r + i * dr, c + i * dc) === ch))
                return [r * 6 + c, (r + (word.length - 1) * dr) * 6 + c + (word.length - 1) * dc];
        throw new Error(`${word} not in the grid`);
      });
    });
    for (const [first, last] of ends) {
      await page.locator('.ws-cell').nth(first).click();
      await page.locator('.ws-cell').nth(last).click();
    }
  },
  // SCRUM-418: Number trail Level 2 (4 x 4 with walls), the picture demo already seen: the first
  // half of a solving line drawn with the mouse (8 of 16 squares), no Next step glow.
  'number-trail': async (page, lang) => {
    await skipTrailDemo(page);
    await home(page, lang);
    await startTrail(page, 2);
    await page.locator('.trail-board').waitFor();
    await page.clock.runFor(4_000); // the board's 600 ms tap guard and the first "?" balloon (3 s)
    const line = await trailSolution(page);
    const half = line.slice(0, line.length / 2);
    await drawTrail(page, half);
    await page.locator(`.trail-square[data-end][data-square="${half.at(-1)}"]`).waitFor();
    if (await page.locator('.trail-square[data-hint]').count()) throw new Error('Next step glow');
  },
  summary: async (page, lang) => {
    await home(page, lang);
    // SCRUM-211: the lesson time is a demo value too: Date.now is held at the start and moved
    // 65 s on before the last tap ("Time 1:05 · about 13 s per exercise"); timers keep running.
    await page.clock.setFixedTime(CLOCK);
    await startLesson(page, 'add-subtract', 0, 5);
    for (let i = 0; i < 5; i++) {
      await solve(page);
      if (i === 4) await page.clock.setFixedTime(new Date(CLOCK.getTime() + LESSON_MS));
      await page.locator('.answer-button').click();
    }
    await page.locator('.summary').waitFor();
    // Points, badge and streak animations run on timers after the (mocked) save: run them out.
    await page.locator('.summary-streak-days').waitFor();
    await page.clock.runFor(10_000);
    await page.locator('.summary-streak-days.switched').waitFor();
    await page.clock.runFor(10_000);
  },
  // SCRUM-403: the Add & subtract level menu (Maths -> Add & subtract) under the app bar.
  'app-bar': async (page, lang) => {
    await home(page, lang);
    await openTopic(page, 'add-subtract');
  },
  // SCRUM-468: the streak window (a tap on the honey in the top bar): the demo player's jar,
  // "5 days in a row. 1 more day to the next jar!". The mocked /api has no test setter, so the
  // preview-only Test streak form is not there.
  'streak-window': async (page, lang) => {
    await home(page, lang);
    await page.locator('.app-bar .streak-chip').click();
    await page.locator('[role=dialog] .honey-scene').waitFor();
    if (await page.locator('[role=dialog] form').count()) throw new Error('Test streak form shown');
  },
  leaderboard: async (page, lang) => {
    await home(page, lang);
    await page.locator('.app-bar .bar-progress').click();
    await page.locator('.leaderboard-table').waitFor();
  },
  // SCRUM-426: the hub with Private / Public, the public games list with two waiting games
  // inline (390 x 844) and Join private game; the lobby is faked (LOBBY_GAMES in states.mjs).
  // SCRUM-453: no Pictures and Cards on the hub any more.
  'duo-hub': (page, lang) => duoHub(page, lang, 'inline'),
  // SCRUM-434: the waiting room of the creator (the Demo Bear, seat 1); SCRUM-453: 2 friends
  // joined (a dressed bear and a plain guest bear), Pictures (6 chosen) and Cards (Classic
  // chosen), and Start.
  'duo-waiting': (page, lang) =>
    duoRoom(page, lang, 'waiting', { mine: demo.account.look, players: 3 }),
  // SCRUM-453: the same waiting room seen by a friend who joined (seat 2): the read-only line
  // "6 pictures · Classic cards" with the card back, and Waiting for the creator to start.
  'duo-waiting-joiner': (page, lang) => duoRoom(page, lang, 'waiting', { you: 2, players: 3 }),
  // SCRUM-434: a 4-player game: the blue player's turn (glowing frame, one card open), the
  // green player away (his turns are skipped), found cards in the finders' colours and shapes.
  'duo-game': (page, lang) => duoRoom(page, lang, 'game', { mine: demo.account.look }),
  // SCRUM-434: the end screen: a tie at the top (2, 2, 1, 1 pairs: places 1, 1, 3, 3), the
  // points saved as the real server answers a finished 'duo' game of the top (+2 points, the
  // streak already lit today) and a demo game time.
  'duo-end': async (page, lang) => {
    await page.clock.setFixedTime(CLOCK);
    await page.route('**/api/progress/lessons/finish', (route) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          ...demo.progress,
          points: demo.progress.points + 2,
          added: 2,
          warmUp: null,
          streakBefore: demo.progress.streak,
        }),
      }),
    );
    await duoRoom(page, lang, 'end', {
      mine: demo.account.look,
      beforeEnd: () => page.clock.setFixedTime(new Date(CLOCK.getTime() + DUO_GAME_MS)),
    });
    // The points animation runs on timers after the (mocked) save: run it out.
    await page.clock.runFor(10_000);
    await page.clock.runFor(10_000);
  },
  // SCRUM-444: Games with friends: the game choice (Pexeso and Trail race).
  'friends-games': (page, lang) => raceHub(page, lang),
  // SCRUM-444: the Trail race waiting room of the creator (the Demo Bear, seat 1) with 2 friends
  // joined and the level choice at Level 3 (6 x 6).
  'race-waiting': (page, lang) => raceRoom(page, lang, 'waiting', { mine: demo.account.look }),
  // SCRUM-444: a race of 4 at 1:23 of 6:00: the blue player finished in 1:01, my line half
  // drawn (the clock is paused, so the time is the same every run).
  'race-game': (page, lang) => raceRoom(page, lang, 'playing', { mine: demo.account.look }),
  // SCRUM-444: my board frozen after my finish (1:34), waiting for the others.
  'race-frozen': (page, lang) => raceRoom(page, lang, 'frozen', { mine: demo.account.look }),
  // SCRUM-444: the recap: a tie at the top (1:01, 1:01: places 1, 1), 1:23 and didn't finish;
  // the points saved as the real server answers a 'duo' game of the fastest (+2 points).
  'race-end': async (page, lang) => {
    await page.route('**/api/progress/lessons/finish', (route) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          ...demo.progress,
          points: demo.progress.points + 2,
          added: 2,
          warmUp: null,
          streakBefore: demo.progress.streak,
        }),
      }),
    );
    await raceRoom(page, lang, 'end', { mine: demo.account.look });
    // The points animation runs on timers after the (mocked) save: run it out.
    await page.clock.runFor(10_000);
    await page.clock.runFor(10_000);
  },
};

/** PNG -> WebP in the browser (no extra tools): the best quality that stays under MAX_BYTES. */
async function toWebp(page, png) {
  for (const quality of [0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.5, 0.4]) {
    const data = await page.evaluate(
      async ([base64, q]) => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.getContext('2d').drawImage(image, 0, 0);
        return canvas.toDataURL('image/webp', q).split(',')[1];
      },
      [png.toString('base64'), quality],
    );
    const webp = Buffer.from(data, 'base64');
    if (webp.length <= MAX_BYTES) return { webp, quality };
  }
  throw new Error('could not get the screenshot under 60 KB');
}

const seedOf = (name) => [...name].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

async function shoot(browser, url, lang, name) {
  const context = await browser.newContext({
    baseURL: url,
    viewport: SMALL_SHOTS.includes(name) ? SMALL_VIEWPORT : VIEWPORT,
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
    locale: 'en-US',
    timezoneId: 'Europe/Bratislava',
  });
  try {
    await context.clock.install({ time: CLOCK });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await page.addInitScript(initScript, seedOf(`${lang}:${name}`));
    await mockApi(page, { summary: name === 'summary' });
    await STEPS[name](page, lang);
    // Nothing hovered from the last tap; animations finished or paused.
    await page.mouse.move(0, 0);
    // No focus ring on a control left focused by the steps (QA224-02); an answer box the child
    // is typing in stays focused, as in real use.
    await page.evaluate(() => {
      const active = document.activeElement;
      if (active && active !== document.body && !active.matches('input, textarea')) active.blur();
    });
    await page.evaluate(settle, !FROZEN.has(page));
    const png = await page.screenshot({ animations: 'disabled', caret: 'hide' });
    const { webp, quality } = await toWebp(page, png);
    const dir = join(args.out, lang);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${name}.webp`), webp);
    return { lang, name, bytes: webp.length, quality };
  } finally {
    await context.close();
  }
}

const { server, url } = await serve(resolve(args.dist));
const browser = await chromium.launch();
const results = [];
try {
  for (const lang of args.langs.split(','))
    for (const name of args.shots?.split(',') ?? Object.keys(STEPS)) {
      if (!STEPS[name]) throw new Error(`unknown screenshot ${name}`);
      const result = await shoot(browser, url, lang, name);
      results.push(result);
      console.log(
        `${lang}/${name}.webp  ${(result.bytes / 1024).toFixed(1)} KB  (quality ${result.quality})`,
      );
    }
} finally {
  await browser.close();
  server.close();
}
const total = results.reduce((sum, r) => sum + r.bytes, 0);
console.log(`${results.length} images, ${(total / 1024).toFixed(1)} KB in ${args.out}`);
