// Screen states: how each one is reached with real controls. Selectors avoid visible text so
// the same steps work in English and Slovak.

/** Defined devices (Bearmatics test scope). touch = phone/tablet context like the e2e specs. */
export const DEVICES = [
  [390, 844, true],
  [360, 640, true],
  [320, 568, true],
  [369, 700, true],
  [844, 390, true],
  [568, 320, true],
  [820, 1180, true],
  [1180, 820, true],
  [884, 1004, true],
  [884, 838, true],
  [884, 600, true],
  [742, 702, true],
  [1280, 520, false],
  [733, 500, false],
  [1366, 900, false],
].map(([width, height, touch]) => ({ id: `${width}x${height}`, width, height, touch }));

/** --quick: one upright phone, one landscape phone, one desktop. */
export const QUICK = ['390x844', '844x390', '1366x900'];

export const LANGUAGES = ['en', 'sk'];

/** Fixed wall clock (streak days, lesson time) shared by both builds; run.mjs installs it. */
export const CLOCK = new Date('2026-06-15T09:00:00+02:00');
const CLOCK_TIME = CLOCK.getTime();

const ACCOUNT = {
  kind: 'password',
  username: 'kid',
  nickname: 'Brave Cub',
  look: { fur: 1, background: 1, head: 2, neck: 0, eyes: 0 },
  email: null,
};

/** Mocks /api so screens do not depend on a server: signed out, or signed in with progress. */
export async function mockApi(page, signedIn) {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = (body, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (path === '/api/me') return json({ account: signedIn ? ACCOUNT : null });
    if (!signedIn) return json({ error: 'unauthorized' }, 401);
    if (path === '/api/progress')
      return json({ points: 40, streak: 3, frozen: false, today: false });
    if (path === '/api/progress/lessons') return json({ lessonId: 'lesson-1' });
    if (path === '/api/progress/lessons/finish')
      return json({
        points: 52,
        streak: 4,
        frozen: false,
        today: true,
        added: 12,
        warmUp: null,
        streakBefore: 3,
      });
    if (path === '/api/leaderboard')
      return json({
        rows: [
          {
            place: 1,
            nickname: 'Speedy Otter',
            look: { fur: 0, background: 0, head: 3, neck: 0, eyes: 0 },
            points: 960,
            streak: 12,
            frozen: false,
            me: false,
          },
          {
            place: 2,
            nickname: 'Quiet Fox',
            look: { fur: 3, background: 2, head: 0, neck: 3, eyes: 0 },
            points: 410,
            streak: 0,
            frozen: true,
            me: false,
          },
          {
            place: 7,
            nickname: ACCOUNT.nickname,
            bear: ACCOUNT.bear,
            points: 40,
            streak: 3,
            frozen: false,
            me: true,
          },
        ],
        gapBefore: 7,
      });
    return json({ available: false });
  });
}

/** Deterministic Math.random (mulberry32) and a word-audio stub that records the target. */
export function initScript(seed) {
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const played = [];
  window.__played = played;
  // Word audio: no real playback (timing would differ between runs); the word stays "playing".
  HTMLMediaElement.prototype.play = function () {
    played.push(decodeURIComponent(this.src.split('/').pop().replace('.mp3', '')));
    return Promise.resolve();
  };
  HTMLMediaElement.prototype.pause = function () {};
  HTMLMediaElement.prototype.load = function () {};
}

// SCRUM-403: the menu tree Home -> subject -> topic -> levels. Cards by class, not by position:
// Home's subject cards are `.subject-<subject>`, a subject screen's topic cards `.topic-<topic>`
// (the address words, /<lang>/<subject>/<topic>).
export const SUBJECTS = ['maths', 'logic', 'memory', 'english'];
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
  // SCRUM-418: Number trail (Logic's 4th topic) gets its level menu state 'menu-number-trail'.
  'number-trail': 'logic',
};
export const TOPICS = Object.keys(SUBJECT_OF);

/** Pages of the 200% text variants (see large()). */
const LARGE = new WeakSet();

/**
 * Pages whose fake clock is paused (see pause()). The capture must not wait for animation frames
 * there: requestAnimationFrame is part of the fake clock and would never fire.
 */
export const FROZEN = new WeakSet();

/**
 * Pauses the page's fake clock, so a screen that a timer would end (a Pexeso miss closing after
 * 1.5 s, the picture demo) stays as it is until the capture. Afterwards time only moves with
 * tick(); no timer fires on its own.
 */
async function pause(page) {
  const now = await page.evaluate(() => performance.now());
  await page.clock.pauseAt(new Date(CLOCK_TIME + Math.ceil(now) + 50));
  FROZEN.add(page);
}

/** Moves the fake clock on (runs due timers and frames): taps that wait out a guard time. */
const tick = (page, ms) => page.clock.runFor(ms);

/**
 * SCRUM-425: taps a level row and makes sure its radio is checked before Start. A tap within the
 * menu's settle time (600 ms after it opens) is ignored, and before pause() the fake clock runs
 * in real time, so under load the tap can land inside that window and Start opens the default
 * level (one false difference in SCRUM-424). If the radio is not checked, move the clock past
 * the settle time and tap again; fail loudly after 3 tries.
 */
async function pickLevel(page, row) {
  const radio = row.locator('input[type="radio"]');
  for (let attempt = 0; attempt < 3; attempt++) {
    await row.click();
    if (await radio.isChecked()) return;
    await tick(page, 700);
  }
  throw new Error('pickLevel: the level row stayed unselected after 3 taps');
}

async function home(page, lang) {
  await page.goto('/');
  // 200% text only once the document exists: an init script cannot style <html> in Chromium.
  if (LARGE.has(page)) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.locator('.course-option').first().waitFor();
  if (lang === 'sk') {
    await page.locator('.settings-button').click();
    await page.getByRole('button', { name: 'Slovenčina', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.locator('[role=dialog]').waitFor({ state: 'detached' });
  }
}

/** Home -> a subject's screen (its topic cards). */
async function openSubject(page, subject) {
  await page.locator(`.subject-${subject}`).click();
  await page.locator('.subject-choice').waitFor();
}

/**
 * Home -> the topic's subject -> the topic's level menu. The topic card is pressed with Enter
 * (click detail 0): a tap within 600 ms of the subject tap is ignored as the rest of a double
 * tap, and the fake clock does not move by itself.
 */
async function openTopic(page, topic) {
  await openSubject(page, SUBJECT_OF[topic]);
  await page.locator(`.topic-${topic}`).press('Enter');
  await page.locator('.selection .start-button').waitFor();
}

/** A topic's lesson: level row `levelIndex` (0 = the topic's Level 1) and the exercise count. */
async function startLesson(page, topic, levelIndex, size = 5) {
  await openTopic(page, topic);
  await pickLevel(page, page.locator('.level-option').nth(levelIndex));
  await page
    .locator('.session-options label')
    .filter({ hasText: new RegExp(`^${size}\\b`) })
    .click();
  await page.locator('.start-button').click();
  await page.locator('.practice').waitFor();
}

/** The correct answer of the shown maths exercise, read from the equation like foundation.spec. */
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

async function type(page, value) {
  const box = page.locator('.equation input');
  if ((await box.getAttribute('readonly')) !== null)
    for (const digit of String(value))
      await page
        .locator('.number-pad button')
        .filter({ hasText: new RegExp(`^${digit}$`) })
        .click();
  else await box.fill(String(value));
  await page.locator('.answer-button').click();
}

async function solve(page) {
  await type(page, await answer(page));
  await page.locator('.feedback-correct').first().waitFor();
}

async function finishLesson(page, size = 5) {
  for (let i = 0; i < size; i++) {
    await solve(page);
    await page.locator('.answer-button').click();
  }
  await page.locator('.summary').waitFor();
}

/**
 * State id -> { signedIn, steps(page, lang) }. Each state starts in a fresh browser context.
 * Keep ids stable: they name the output files and the report rows.
 */
export const STATES = {
  course: { steps: home },
  settings: {
    async steps(page, lang) {
      await home(page, lang);
      await page.locator('.settings-button').click();
      await page.locator('[role=dialog]').waitFor();
    },
  },
  signin: {
    async steps(page, lang) {
      await home(page, lang);
      await page.locator('.account-button').click();
      await page.locator('.account-screen').waitFor();
    },
  },
  privacy: {
    async steps(page, lang) {
      await home(page, lang);
      await page.locator('.account-button').click();
      await page.locator('.account-screen .link-button').last().click();
      await page.locator('.account-screen .link-button').waitFor({ state: 'detached' });
    },
  },
  // SCRUM-403: each subject's screen ('subject-<subject>') and each topic's level menu
  // ('menu-<topic>'; were 'menu-small', 'menu-maths', 'menu-english', 'menu-logic' and
  // 'menu-wordsearch', the course menus).
  ...Object.fromEntries(
    SUBJECTS.map((subject) => [
      `subject-${subject}`,
      {
        async steps(page, lang) {
          await home(page, lang);
          await openSubject(page, subject);
        },
      },
    ]),
  ),
  ...Object.fromEntries(
    TOPICS.map((topic) => [
      `menu-${topic}`,
      {
        async steps(page, lang) {
          await home(page, lang);
          await openTopic(page, topic);
        },
      },
    ]),
  ),
  'small1-lesson': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'small-maths', 0);
    },
  },
  'small1-hint': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'small-maths', 0);
      await page.locator('.hint-button').click();
      await page.locator('[role=dialog]').waitFor();
    },
  },
  'small1-wrong': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'small-maths', 0);
      const right = await answer(page);
      await type(page, right === 1 ? 2 : right - 1);
      await page.locator('.feedback-incorrect').first().waitFor();
    },
  },
  'small1-correct': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'small-maths', 0);
      await solve(page);
    },
  },
  'small2-lesson': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'small-maths', 1);
    },
  },
  'small3-lesson': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'small-maths', 2);
    },
  },
  'small3-solved': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'small-maths', 2);
      await solve(page);
      await page.locator('.dice-pair').first().waitFor();
    },
  },
  'maths1-lesson': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'add-subtract', 0);
    },
  },
  'maths1-leave': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'add-subtract', 0);
      await solve(page);
      await page.locator('.back-button').click();
      await page.locator('.leave-dialog').waitFor();
    },
  },
  'english1-lesson': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'words', 0);
    },
  },
  'english1-chosen': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'words', 0);
      await page.locator('.word-option').first().click();
    },
  },
  'english3-write': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'words', 2);
      await page.locator('.write-input').waitFor();
    },
  },
  'english1-wrong': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'words', 0);
      const target = await page.evaluate(() => window.__played.at(-1));
      await page
        .locator('.word-option')
        .filter({ hasNotText: new RegExp(`^${target}$`) })
        .first()
        .click();
      await page.locator('.answer-button').click();
      await page.locator('.feedback-incorrect').waitFor();
    },
  },
  'english1-solved': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'words', 0);
      const target = await page.evaluate(() => window.__played.at(-1));
      await page
        .locator('.word-option')
        .filter({ hasText: new RegExp(`^${target}$`) })
        .click();
      await page.locator('.answer-button').click();
      await page.locator('.feedback-correct').waitFor();
    },
  },
  'english1-playfail': {
    async steps(page, lang) {
      await home(page, lang);
      // Word playback is blocked: the feedback line becomes the play-error alert.
      await page.evaluate(() => {
        HTMLMediaElement.prototype.play = () => Promise.reject(new Error('blocked'));
      });
      await startLesson(page, 'words', 0);
      await page.locator('.play-error').waitFor();
    },
  },
  'english3-wrong': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'words', 2);
      await page.locator('.write-input').fill('zzz');
      await page.locator('.answer-button').click();
      await page.locator('.write-wrong').waitFor();
    },
  },
  'english3-solved': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'words', 2);
      const target = await page.evaluate(() => window.__played.at(-1));
      await page.locator('.write-input').fill(target);
      await page.locator('.answer-button').click();
      await page.locator('.answer-button[data-state="correct"]').waitFor();
    },
  },
  'english3-playfail': {
    async steps(page, lang) {
      await home(page, lang);
      await page.evaluate(() => {
        HTMLMediaElement.prototype.play = () => Promise.reject(new Error('blocked'));
      });
      await startLesson(page, 'words', 2);
      await page.locator('.play-error').waitFor();
    },
  },
  'small1-summary': {
    async steps(page, lang) {
      await home(page, lang);
      await startLesson(page, 'small-maths', 0);
      await finishLesson(page);
    },
  },
  'in-course': { signedIn: true, steps: signedInHome },
  'in-menu-add-subtract': {
    signedIn: true,
    async steps(page, lang) {
      await signedInHome(page, lang);
      await openTopic(page, 'add-subtract');
    },
  },
  'in-maths1-lesson': {
    signedIn: true,
    async steps(page, lang) {
      await signedInHome(page, lang);
      await startLesson(page, 'add-subtract', 0);
    },
  },
  'in-maths1-summary': {
    signedIn: true,
    async steps(page, lang) {
      await signedInHome(page, lang);
      await startLesson(page, 'add-subtract', 0);
      await finishLesson(page);
      // Points animation, streak count-up and badge chime run on timers that start only after
      // the (mocked) save answered: wait for the saved summary, then run the timers out.
      await page.locator('.summary-streak-days').waitFor();
      await page.clock.runFor(10_000);
      await page.locator('.summary-streak-days.switched').waitFor();
      await page.clock.runFor(10_000);
    },
  },
};

async function signedInHome(page, lang) {
  await home(page, lang);
  await page.locator('.streak-chip').waitFor();
}

STATES['in-profile'] = {
  signedIn: true,
  async steps(page, lang) {
    await signedInHome(page, lang);
    await page.locator('.account-button').click();
    // The profile (SCRUM-281) has no badge any more: its rows mark the screen.
    await page.locator('.profile-screen .profile-rows').waitFor();
  },
};
STATES['in-leaderboard'] = {
  signedIn: true,
  async steps(page, lang) {
    await signedInHome(page, lang);
    await page.locator('.app-bar .bar-progress').click();
    await page.locator('.leaderboard-table').waitFor();
  },
};

// ---------------------------------------------------------------------------------------------
// SCRUM-335 Wave 0: the screens added since refactoring round 1 (Logic, patterns, Pexeso, Word
// search, Bear picks, Dress your bear, the profile windows). Timers are moved on with tick() (the
// fake clock), never waited out, so every state ends in the same place in both builds.

/**
 * Starts a game of today's Logic course levels 1-8 (the engine's level ids, which name these
 * states): SCRUM-403 Honey hunt 1-2, What comes next? 1-3 (3-5), Matching pairs 1-3 (6-8), each
 * opened through its topic. Matching pairs has no exercise count.
 */
async function startLogic(page, level, size = 5) {
  const [topic, shown] =
    level <= 2
      ? ['honey-hunt', level]
      : level <= 5
        ? ['what-comes-next', level - 2]
        : ['matching-pairs', level - 5];
  await openTopic(page, topic);
  await pickLevel(page, page.locator(`.logic-home .level-${shown}`));
  if (level < 6)
    await page
      .locator('.logic-home .session-options label')
      .filter({ hasText: new RegExp(`^${size}\\b`) })
      .click();
  await page.locator('.logic-home .start-button').click();
}

/**
 * Starts a bear path level (1 or 2) and runs the clock past the picture demo (reduced motion:
 * still steps for 4.5 s) and the "?" balloon of the first puzzle (3 s and its fade).
 */
async function startBearPath(page, level, size = 5) {
  await startLogic(page, level, size);
  await tick(page, 4_600);
  await page.locator('.logic-board').waitFor();
  await tick(page, 3_500);
}

/** Bear, honey and stones (0-based) from the board's accessible name (digits only). */
async function bearPuzzle(page) {
  const label = await page.locator('.logic-board').getAttribute('aria-label');
  const [bearRow, bearCol, honeyRow, honeyCol, ...rest] = label
    .match(/\d+/g)
    .map((n) => Number(n) - 1);
  const stones = [];
  for (let i = 0; i < rest.length; i += 2) stones.push([rest[i], rest[i + 1]]);
  return { bear: [bearRow, bearCol], honey: [honeyRow, honeyCol], stones };
}

const MOVES = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] };

/** Arrow selectors of the shortest way from the bear to the honey around the stones (4 x 4). */
async function wayToHoney(page) {
  const p = await bearPuzzle(page);
  const key = ([r, c]) => `${r},${c}`;
  const stones = new Set(p.stones.map(key));
  const queue = [[p.bear, []]];
  const seen = new Set([key(p.bear)]);
  while (queue.length) {
    const [cell, way] = queue.shift();
    for (const [name, [dr, dc]] of Object.entries(MOVES)) {
      const next = [cell[0] + dr, cell[1] + dc];
      if (next.some((n) => n < 0 || n > 3) || seen.has(key(next)) || stones.has(key(next)))
        continue;
      if (key(next) === key(p.honey)) return [...way, `.arrow-${name}`];
      seen.add(key(next));
      queue.push([next, [...way, `.arrow-${name}`]]);
    }
  }
  throw new Error('no way to the honey');
}

/** Plans the given arrows and presses Go; the walk runs out on the clock (400 ms a step). */
async function walk(page, arrows) {
  for (const arrow of arrows) await page.locator(arrow).click();
  await page.locator('.logic-go').click();
  await tick(page, 6_000);
  await page.locator('.logic-practice:not([data-walking])').waitFor();
}

async function solveBearPath(page) {
  await walk(page, await wayToHoney(page));
  await page.locator('.logic-practice[data-solved]').waitFor();
}

/** Plays a whole bear path lesson to its summary, every puzzle first try. */
async function finishBearPath(page, size = 5) {
  for (let i = 0; i < size; i++) {
    await solveBearPath(page);
    await page.locator('.logic-actions .answer-button:not(.logic-go)').click();
    await tick(page, 500);
  }
  await page.locator('.summary').waitFor();
}

/** Starts a pattern level (3-5) and runs the clock past its picture demo. */
async function startPatterns(page, level, size = 5) {
  await startLogic(page, level, size);
  await tick(page, 4_600);
  await page.locator('.pattern-choice:not([aria-disabled])').first().waitFor();
}

// Arrow names in both languages (the rows' accessible names), for the rule check below.
const ARROW_TURN = { up: 0, right: 1, down: 2, left: 3, nahor: 0, doprava: 1, nadol: 2, doľava: 3 };

/** Is `candidate` right for the "?" place (from the visible names, like the e2e helper)? */
function fits(names, gap, candidate) {
  const row = names.map((n, i) => (i === gap ? candidate.toLowerCase() : n.toLowerCase()));
  const arrows = row.map((n) => ARROW_TURN[n.split(' ').at(-1)]);
  if (arrows.every((a) => a !== undefined)) {
    const step = (arrows[1] - arrows[0] + 4) % 4;
    return (
      (step === 1 || step === 3) &&
      arrows.every((a, i) => i === 0 || (a - arrows[i - 1] + 4) % 4 === step)
    );
  }
  const counts = row.map((n) => Number(n.split(' ')[0]));
  if (counts.every((c) => Number.isInteger(c))) {
    const step = counts[1] - counts[0];
    return Math.abs(step) === 1 && counts.every((c, i) => i === 0 || c - counts[i - 1] === step);
  }
  for (let p = 2; p <= 4 && 2 * p <= row.length; p++)
    if (row.every((n, i) => i < p || n === row[i - p])) return true;
  return false;
}

async function solvePattern(page) {
  const names = (await page.locator('.pattern-row').getAttribute('aria-label')).split(', ');
  const gap = names.findIndex((n) => /^(question mark|otáznik)$/i.test(n));
  const choices = await page
    .locator('.pattern-choice')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  const right = choices.map((c, i) => (fits(names, gap, c) ? i : -1)).filter((i) => i >= 0);
  if (right.length !== 1) throw new Error(`${right.length} right pattern choices`);
  await page.locator('.pattern-choice').nth(right[0]).click();
  await tick(page, 1_000);
  await page.locator('.pattern-actions .answer-button[data-state="correct"]').waitFor();
}

/** Starts a Pexeso level (6 / 7 / 8 = 6 / 10 / 15 pairs) past the board's 600 ms tap guard. */
async function startPexeso(page, level) {
  await startLogic(page, level);
  await page.locator('.pexeso-card').first().waitFor();
  await tick(page, 700);
}

/** Turns card i after the 300 ms between card taps; returns its picture (the face's markup). */
async function turnCard(page, i) {
  await tick(page, 320);
  await page.locator('.pexeso-card').nth(i).click();
  const card = page.locator('.pexeso-card').nth(i);
  if (!(await card.count())) return null; // the last pair: the summary replaced the board
  return card.locator('.pexeso-face').innerHTML();
}

/**
 * Plays from memory until `stop` says so after a turn (or the board is done): an unseen card,
 * then its seen partner or the next unseen card. A miss closes on the clock (1.5 s).
 */
async function playPexeso(page, stop = () => false) {
  const known = new Map();
  const found = new Set();
  const total = await page.locator('.pexeso-card').count();
  const partnerOf = (i) =>
    [...known.entries()].find(
      ([j, face]) => j !== i && !found.has(j) && face === known.get(i),
    )?.[0];
  const unseen = () =>
    Array.from({ length: total }, (_, i) => i).filter((i) => !known.has(i) && !found.has(i));
  while (found.size < total) {
    const pair = [...known.keys()].find((i) => !found.has(i) && partnerOf(i) !== undefined);
    const first = pair ?? unseen()[0];
    known.set(first, await turnCard(page, first));
    const second = partnerOf(first) ?? unseen()[0];
    const face = await turnCard(page, second);
    if (face === null) return;
    known.set(second, face);
    const kind = known.get(first) === face ? 'pair' : 'miss';
    if (kind === 'pair') found.add(first).add(second);
    if (stop(kind)) return;
    if (kind === 'miss') await tick(page, 1_600);
  }
}

const SEARCH_WORDS = [
  'seven',
  'ten',
  'blue',
  'pink',
  'red',
  'dog',
  'cat',
  'Suzy',
  'eleven',
  'book',
  'green',
  'desk',
  'yellow',
  'girl',
  'boy',
  'pencil',
  'ruler',
  'sister',
  'star',
  'grey',
];

/** Opens Logic -> Word search and starts a level (1-3); 5 words = one grid. */
async function startSearch(page, level, size = 5) {
  await openTopic(page, 'word-search');
  await pickLevel(page, page.locator('.wordsearch-home .level-option').nth(level - 1));
  await page
    .locator('.wordsearch-home .session-options label')
    .filter({ hasText: new RegExp(`^${size}\\b`) })
    .click();
  await page.locator('.wordsearch-home .start-button').click();
  await page.locator('.ws-board').waitFor();
  await tick(page, 700);
}

/** The grid's words with their first and last cells (index 0-35), scanned in all 8 directions. */
async function gridWords(page) {
  const letters = await page.locator('.ws-cell').allTextContents();
  const at = (r, c) => (r >= 0 && r < 6 && c >= 0 && c < 6 ? letters[r * 6 + c] : '');
  const out = [];
  for (const word of SEARCH_WORDS) {
    const target = word.toUpperCase();
    for (let r = 0; r < 6; r++)
      for (let c = 0; c < 6; c++)
        for (const [dr, dc] of Object.values(MOVES).concat([
          [1, 1],
          [-1, 1],
          [1, -1],
          [-1, -1],
        ]))
          if ([...target].every((ch, i) => at(r + i * dr, c + i * dc) === ch))
            out.push({
              word: target,
              first: r * 6 + c,
              last: (r + (target.length - 1) * dr) * 6 + c + (target.length - 1) * dc,
            });
  }
  if (out.length !== 5) throw new Error(`${out.length} words found in the grid`);
  return out;
}

/** Taps the first, then the last letter of a word (the next tap after the tap guard). */
async function findWord(page, word) {
  await page.locator('.ws-cell').nth(word.first).click();
  await tick(page, 600);
  await page.locator('.ws-cell').nth(word.last).click();
  await tick(page, 700);
}

/** Signed in: waits for the saved summary and runs its count-ups and chime out. */
async function savedSummary(page) {
  await page.locator('.summary').waitFor();
  await page.locator('.summary-streak-days').waitFor();
  await tick(page, 10_000);
  await page.locator('.summary-streak-days.switched').waitFor();
  await tick(page, 10_000);
}

/** Signed in: the profile (account button). */
async function openProfile(page, lang) {
  await signedInHome(page, lang);
  await page.locator('.account-button').click();
  await page.locator('.profile-screen .profile-rows').waitFor();
}

/** A profile window, opened by its button; the window's 600 ms press guard runs out. */
function profileWindow(opener, name) {
  return {
    signedIn: true,
    async steps(page, lang) {
      await openProfile(page, lang);
      await page.locator(opener).click();
      await page.locator(`.profile-window-${name}`).waitFor();
      await tick(page, 700);
    },
  };
}

Object.assign(STATES, {
  // The picture demo of a fresh device (not seen yet), reduced motion: three still steps. The
  // clock is paused so its 4.5 s end cannot come before the capture.
  'logic1-demo': {
    async steps(page, lang) {
      await home(page, lang);
      await openTopic(page, 'honey-hunt');
      await tick(page, 700);
      await pause(page);
      await page.locator('.logic-home .start-button').click();
      await page.locator('.logic-demo-still .demo-frame').nth(2).waitFor();
    },
  },
  'logic1-ready': {
    async steps(page, lang) {
      await home(page, lang);
      await startBearPath(page, 1);
    },
  },
  'logic1-planned': {
    async steps(page, lang) {
      await home(page, lang);
      await startBearPath(page, 1);
      for (const arrow of await wayToHoney(page)) await page.locator(arrow).click();
    },
  },
  // One arrow away from the bear, never onto the honey (it is 2-4 moves away): paw dot, retry.
  'logic1-wrong': {
    async steps(page, lang) {
      await home(page, lang);
      await startBearPath(page, 1);
      const { bear } = await bearPuzzle(page);
      await walk(page, [bear[1] < 3 ? '.arrow-right' : '.arrow-left']);
      await page.locator('.logic-go[data-state="incorrect"]').waitFor();
    },
  },
  'logic1-solved': {
    async steps(page, lang) {
      await home(page, lang);
      await startBearPath(page, 1);
      await solveBearPath(page);
    },
  },
  'logic1-summary': {
    async steps(page, lang) {
      await home(page, lang);
      await startBearPath(page, 1);
      await finishBearPath(page);
    },
  },
  'logic2-ready': {
    async steps(page, lang) {
      await home(page, lang);
      await startBearPath(page, 2);
    },
  },
  'logic2-solved': {
    async steps(page, lang) {
      await home(page, lang);
      await startBearPath(page, 2);
      await solveBearPath(page);
    },
  },
  'pattern3-ready': {
    async steps(page, lang) {
      await home(page, lang);
      await startPatterns(page, 3);
    },
  },
  'pattern3-solved': {
    async steps(page, lang) {
      await home(page, lang);
      await startPatterns(page, 3);
      await solvePattern(page);
    },
  },
  'pattern4-ready': {
    async steps(page, lang) {
      await home(page, lang);
      await startPatterns(page, 4);
    },
  },
  'pattern5-ready': {
    async steps(page, lang) {
      await home(page, lang);
      await startPatterns(page, 5);
    },
  },
  'pexeso6-board': {
    async steps(page, lang) {
      await home(page, lang);
      await startPexeso(page, 6);
    },
  },
  'pexeso7-board': {
    async steps(page, lang) {
      await home(page, lang);
      await startPexeso(page, 7);
    },
  },
  'pexeso8-board': {
    async steps(page, lang) {
      await home(page, lang);
      await startPexeso(page, 8);
    },
  },
  'pexeso6-open': {
    async steps(page, lang) {
      await home(page, lang);
      await startPexeso(page, 6);
      await turnCard(page, 0);
      await page.locator('.pexeso-card[data-state="open"]').waitFor();
    },
  },
  // Two different pictures face up: the clock is paused, so the 1.5 s close does not come.
  'pexeso6-miss': {
    async steps(page, lang) {
      await home(page, lang);
      await startPexeso(page, 6);
      await pause(page);
      await playPexeso(page, (kind) => kind === 'miss');
      await page.locator('.pexeso-card[data-state="open"]').nth(1).waitFor();
    },
  },
  'pexeso6-pair': {
    async steps(page, lang) {
      await home(page, lang);
      await startPexeso(page, 6);
      await playPexeso(page, (kind) => kind === 'pair');
      await tick(page, 1_000);
    },
  },
  'pexeso6-summary': {
    async steps(page, lang) {
      await home(page, lang);
      await startPexeso(page, 6);
      await playPexeso(page);
      await page.locator('.summary').waitFor();
      await tick(page, 3_000);
    },
  },
  'ws1-ready': {
    async steps(page, lang) {
      await home(page, lang);
      await startSearch(page, 1);
    },
  },
  'ws2-ready': {
    async steps(page, lang) {
      await home(page, lang);
      await startSearch(page, 2);
    },
  },
  'ws3-ready': {
    async steps(page, lang) {
      await home(page, lang);
      await startSearch(page, 3);
    },
  },
  'ws1-marked': {
    async steps(page, lang) {
      await home(page, lang);
      await startSearch(page, 1);
      const [word] = await gridWords(page);
      await page.locator('.ws-cell').nth(word.first).click();
      await page.locator('.ws-cell[aria-pressed="true"]').waitFor();
    },
  },
  'ws1-found': {
    async steps(page, lang) {
      await home(page, lang);
      await startSearch(page, 1);
      const [word] = await gridWords(page);
      await findWord(page, word);
      await page.locator('.ws-cell[data-word]').first().waitFor();
    },
  },
  'ws2-found': {
    async steps(page, lang) {
      await home(page, lang);
      await startSearch(page, 2);
      const [word] = await gridWords(page);
      await findWord(page, word);
      await page.locator('.ws-revealed').waitFor();
    },
  },
  // Letters-in-order mode: on, and the first right letter of the word to spell chosen.
  'ws1-letters': {
    async steps(page, lang) {
      await home(page, lang);
      await startSearch(page, 1);
      // The switch shows only when focused (keyboard): focus it and press Enter.
      await page.locator('.ws-letters-toggle').focus();
      await page.locator('.ws-letters-toggle').press('Enter');
      const word = await page
        .locator('.ws-words li:not([data-found]) .ws-word')
        .first()
        .innerText();
      await page
        .locator('.ws-letter')
        .filter({ hasText: new RegExp(`^${word.trim()[0]}$`) })
        .click();
      await tick(page, 700);
    },
  },
  // Level 2 hides the word: the letters prompt has no word, only the speaker.
  'ws2-letters': {
    async steps(page, lang) {
      await home(page, lang);
      await startSearch(page, 2);
      // The switch shows only when focused (keyboard): focus it and press Enter.
      await page.locator('.ws-letters-toggle').focus();
      await page.locator('.ws-letters-toggle').press('Enter');
      await page.locator('.ws-letter-buttons').waitFor();
      await tick(page, 700);
    },
  },
  'ws1-solved': {
    async steps(page, lang) {
      await home(page, lang);
      await startSearch(page, 1);
      for (const word of await gridWords(page)) await findWord(page, word);
      await page.locator('.wordsearch-practice[data-solved]').waitFor();
      await tick(page, 1_000);
    },
  },
  'ws1-summary': {
    async steps(page, lang) {
      await home(page, lang);
      await startSearch(page, 1);
      for (const word of await gridWords(page)) await findWord(page, word);
      await page.locator('.ws-actions .answer-button').click();
      await page.locator('.summary').waitFor();
      await tick(page, 3_000);
    },
  },
  'picks-age': {
    async steps(page, lang) {
      await home(page, lang);
      await page.locator('.bear-picks-button').click();
      await page.locator('.pick-age').waitFor();
      await tick(page, 700);
    },
  },
  'picks-next': {
    async steps(page, lang) {
      await home(page, lang);
      await page.locator('.bear-picks-button').click();
      await tick(page, 700);
      await page.locator('.pick-age-button').nth(3).click();
      await page.locator('.pick-next').waitFor();
      await tick(page, 700);
    },
  },
  // A Maths game (SCRUM-403: an Add & subtract one; Choose another by keyboard until one comes
  // up), played to its summary.
  'picks-summary': {
    async steps(page, lang) {
      await home(page, lang);
      await page.locator('.bear-picks-button').click();
      await tick(page, 700);
      await page.locator('.pick-age-button').nth(3).click();
      await page.locator('.pick-next').waitFor();
      const maths = page.locator('.pick-game.topic-add-subtract');
      for (let i = 0; i < 50 && !(await maths.count()); i++)
        await page.locator('.pick-another').press('Enter');
      await tick(page, 700);
      await maths.waitFor();
      await page.locator('.pick-play').click();
      await page.locator('.practice').waitFor();
      await finishLesson(page);
      await tick(page, 3_000);
    },
  },
  'in-logic1-summary': {
    signedIn: true,
    async steps(page, lang) {
      await signedInHome(page, lang);
      await startBearPath(page, 1);
      await finishBearPath(page);
      await savedSummary(page);
    },
  },
  'in-pexeso6-summary': {
    signedIn: true,
    async steps(page, lang) {
      await signedInHome(page, lang);
      await startPexeso(page, 6);
      await playPexeso(page);
      await savedSummary(page);
    },
  },
  'in-ws1-summary': {
    signedIn: true,
    async steps(page, lang) {
      await signedInHome(page, lang);
      await startSearch(page, 1);
      for (const word of await gridWords(page)) await findWord(page, word);
      await page.locator('.ws-actions .answer-button').click();
      await savedSummary(page);
    },
  },
  'in-dress': {
    signedIn: true,
    async steps(page, lang) {
      await openProfile(page, lang);
      await page.locator('.profile-dress').click();
      await page.locator('.dress-screen').waitFor();
      await tick(page, 700);
    },
  },
  'in-window-nickname': profileWindow('.profile-row:nth-child(1) .profile-edit', 'nickname'),
  'in-window-email': profileWindow('.profile-row:nth-child(2) .profile-edit', 'email'),
  'in-window-leaderboard': profileWindow('.profile-row:nth-child(3) .profile-edit', 'leaderboard'),
  'in-window-password': profileWindow(
    '.profile-buttons .secondary-button:nth-of-type(1)',
    'password',
  ),
  // The grown-up question (sign out and delete account ask it; seeded numbers).
  'in-window-sign-out': profileWindow(
    '.profile-buttons .secondary-button:nth-of-type(2)',
    'sign-out',
  ),
  'in-window-delete': profileWindow('.profile-buttons .danger-button', 'delete'),
  // SCRUM-335 W3a (before the game hooks, W0-W2a follow-up 6): a patterns summary, the Pexeso
  // help window and the streak warm-up full screen after a signed-in summary.
  'pattern3-summary': {
    async steps(page, lang) {
      await home(page, lang);
      await startPatterns(page, 3);
      for (let i = 0; i < 5; i++) {
        await solvePattern(page);
        await page.locator('.pattern-actions .answer-button[data-state="correct"]').click();
        await tick(page, 500);
        if (i < 4) await page.locator('.pattern-choice:not([aria-disabled])').first().waitFor();
      }
      await page.locator('.summary').waitFor();
      await tick(page, 3_000);
    },
  },
  'pexeso6-help': {
    async steps(page, lang) {
      await home(page, lang);
      await startPexeso(page, 6);
      await page.locator('.pexeso-help-button').click();
      await page.locator('[role=dialog]').waitFor();
      await tick(page, 700);
    },
  },
  'in-maths1-warm-up': {
    signedIn: true,
    async steps(page, lang) {
      // SCRUM-467: a frozen streak warms up by itself; the finished lesson's answer carries the
      // warm-up (the later routes win over mockApi's).
      await page.route('**/api/progress', (route) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({ points: 40, streak: 12, frozen: true, today: false }),
        }),
      );
      await page.route('**/api/progress/lessons/finish', (route) =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            points: 38,
            streak: 12,
            frozen: false,
            today: true,
            added: 12,
            warmUp: { cost: 14, missed: 2 },
            streakBefore: 12,
          }),
        }),
      );
      await signedInHome(page, lang);
      await startLesson(page, 'add-subtract', 0);
      await finishLesson(page);
      // The warm-up's full screen opens once the points have filled the bar (timers after the
      // save); reduced motion holds its final picture 2.2 s.
      for (let i = 0; i < 20 && !(await page.locator('.honey-full').count()); i++)
        await tick(page, 500);
      await page.locator('.honey-full').waitFor();
      await tick(page, 700);
    },
  },
  'in-bear-full': {
    signedIn: true,
    async steps(page, lang) {
      await openProfile(page, lang);
      await page.locator('.profile-bear-button').click();
      await page.locator('.bear-full').waitFor();
      await tick(page, 700);
    },
  },
});

// ---------------------------------------------------------------------------------------------
// SCRUM-418: Number trail (Logic topic 4, engine levels 9-12). Levels by their row's class
// (`.level-<shown>`), buttons by their own class; never by position.

/** Number trail's picture demo flag: set before the page loads to get the board at once. */
export const TRAIL_DEMO_KEY = 'bearmatics-trail-demo-seen';

/** Marks the trail demo as seen on this page's device (before `home`, which loads the page). */
export const skipTrailDemo = (page) =>
  page.addInitScript((key) => localStorage.setItem(key, '1'), TRAIL_DEMO_KEY);

/**
 * Logic -> Number trail, level `shown` (1-4), Start. The board ignores taps for its first
 * 600 ms (the rest of the Start tap): move the clock on before drawing.
 */
export async function startTrail(page, shown) {
  await openTopic(page, 'number-trail');
  await pickLevel(page, page.locator(`.logic-home .level-${shown}`));
  await page.locator('.logic-home .start-button').click();
  await page.locator('.trail-practice').waitFor();
}

/**
 * A full line for the board on screen: read from `data-number` / `data-wall` (as the child sees
 * it) and solved by a small depth-first search from "1" (numbers in order, no wall crossed, the
 * last number on the last square).
 */
export async function trailSolution(page) {
  const { n, numbers, walls } = await page.locator('.trail-board').evaluate((board) => ({
    n: Number(board.dataset.size),
    numbers: [...board.querySelectorAll('.trail-square[data-number]')].map((b) => [
      Number(b.dataset.square),
      Number(b.dataset.number),
    ]),
    walls: [...board.querySelectorAll('.trail-wall')].map((w) => w.getAttribute('data-wall')),
  }));
  const numberAt = new Map(numbers);
  const last = Math.max(...numberAt.values());
  const blocked = new Set(walls.flatMap((w) => [w, w.split('-').reverse().join('-')]));
  const first = numbers.find(([, number]) => number === 1)[0];
  const line = [first];
  const used = new Set(line);
  const search = (want) => {
    if (line.length === n * n) return true;
    const at = line.at(-1);
    const row = Math.floor(at / n);
    const col = at % n;
    for (const [dr, dc] of Object.values(MOVES)) {
      const r = row + dr;
      const c = col + dc;
      const next = r * n + c;
      if (r < 0 || r >= n || c < 0 || c >= n || used.has(next) || blocked.has(`${at}-${next}`))
        continue;
      const number = numberAt.get(next);
      if (number !== undefined && number !== want) continue;
      if (number === last && line.length + 1 !== n * n) continue;
      line.push(next);
      used.add(next);
      if (search(number === undefined ? want : want + 1)) return true;
      line.pop();
      used.delete(next);
    }
    return false;
  };
  if (!search(2)) throw new Error('no line through the board on screen');
  return line;
}

/** Draws `squares` (from the line's end) with the mouse: press, move through each, release. */
export async function drawTrail(page, squares) {
  const centre = async (square) => {
    const box = await page.locator(`.trail-square[data-square="${square}"]`).boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const start = await centre(squares[0]);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (const square of squares.slice(1)) {
    const { x, y } = await centre(square);
    await page.mouse.move(x, y, { steps: 3 });
  }
  await page.mouse.up();
}

/**
 * A board with the demo seen; the board's 600 ms tap guard and the first puzzle's "?" balloon
 * (3 s and its fade) run out on the clock, as for the bear path.
 */
async function trailBoard(page, lang, shown) {
  await skipTrailDemo(page);
  await home(page, lang);
  await startTrail(page, shown);
  await page.locator('.trail-board').waitFor();
  await tick(page, 700);
  await tick(page, 3_500);
}

/** The first half of a solving line drawn (8 of 16 squares on a 4 x 4 board). */
async function halfTrail(page, lang, shown) {
  await trailBoard(page, lang, shown);
  const line = await trailSolution(page);
  const half = line.slice(0, line.length / 2);
  await drawTrail(page, half);
  await page.locator(`.trail-square[data-end][data-square="${half.at(-1)}"]`).waitFor();
  return line;
}

Object.assign(STATES, {
  // A fresh device: the picture demo (reduced motion: still steps), clock paused before its end.
  'trail1-demo': {
    async steps(page, lang) {
      await home(page, lang);
      await openTopic(page, 'number-trail');
      await tick(page, 700);
      await pause(page);
      await page.locator('.logic-home .start-button').click();
      await page.locator('.trail-demo').waitFor();
    },
  },
  'trail1-ready': { steps: (page, lang) => trailBoard(page, lang, 1) },
  'trail2-ready': { steps: (page, lang) => trailBoard(page, lang, 2) },
  'trail3-ready': { steps: (page, lang) => trailBoard(page, lang, 3) },
  'trail4-ready': { steps: (page, lang) => trailBoard(page, lang, 4) },
  'trail2-drawn': { steps: (page, lang) => halfTrail(page, lang, 2) },
  // Next step after half a line: the next square glows (static ring, reduced motion).
  'trail2-next': {
    async steps(page, lang) {
      await halfTrail(page, lang, 2);
      await tick(page, 700);
      await page.locator('.trail-next-step').click();
      await page.locator('.trail-square[data-hint]').waitFor();
    },
  },
  // Solved: the glowing line before the summary (the clock is paused so its 1.6 s cannot end it).
  'trail2-solved': {
    async steps(page, lang) {
      await trailBoard(page, lang, 2);
      const line = await trailSolution(page);
      await pause(page);
      await drawTrail(page, line);
      await page.locator('.trail-practice[data-solved]').waitFor();
    },
  },
  'trail1-summary': {
    async steps(page, lang) {
      await trailBoard(page, lang, 1);
      await drawTrail(page, await trailSolution(page));
      await tick(page, 2_000);
      await page.locator('.summary').waitFor();
      await tick(page, 3_000);
    },
  },
  'in-trail3-summary': {
    signedIn: true,
    async steps(page, lang) {
      await skipTrailDemo(page);
      await signedInHome(page, lang);
      await startTrail(page, 3);
      await page.locator('.trail-board').waitFor();
      await tick(page, 700);
      await drawTrail(page, await trailSolution(page));
      await tick(page, 2_000);
      await savedSummary(page);
    },
  },
});

// SCRUM-426: the Pexeso-with-a-friend hub with Private / Public, the public games list and Join
// private game. The rooms server's lobby socket is faked (no rooms server needed, the same list
// every run); the About screenshots (scripts/about-screenshots.mjs) use the same steps.

/**
 * The made-up public games list (lobby message, exact keys; SCRUM-434: protocol 5 adds the
 * players 1-3, shown as "2/4"; SCRUM-444: protocol 6 adds the game, and a Trail race row has
 * its level instead of size and set; SCRUM-453: protocol 7 puts them in the row's `settings`);
 * a Classic Pexeso game and a race at L3.
 */
export const LOBBY_GAMES = [
  { code: '3701', game: 'pexeso', settings: { size: 10, set: 'classic' }, players: 2 },
  { code: '5248', game: 'trail', settings: { level: 11 }, players: 1 },
];
/** SCRUM-434: the rooms protocol of the app (shared/roomsProtocol.ts ROOMS_PROTOCOL_VERSION). */
export const ROOMS_V = 7;

/**
 * Defined devices where the hub shows the list on the page (signed out, 100% text). SCRUM-453:
 * without Pictures and Cards the hub is shorter, so every upright phone (369x700 too), 884x600
 * and 1280x520 show it inline now (measured in both engines, EN and SK).
 */
export const DUO_INLINE = [
  '390x844',
  '360x640',
  '320x568',
  '369x700',
  '820x1180',
  '1180x820',
  '884x1004',
  '884x838',
  '884x600',
  '742x702',
  '1280x520',
  '1366x900',
];
/**
 * Defined devices where the hub shows the compact Public games button instead: the short
 * landscape windows (useCompactList's SHORT_LANDSCAPE rule; SCRUM-453: only these).
 */
export const DUO_COMPACT = ['844x390', '568x320', '733x500'];

/**
 * Opens the hub at its address with Classic cards chosen and the lobby socket answering
 * LOBBY_GAMES at once (heartbeats answered), waits for the list and past the hub's tap guard.
 * mode: 'inline' (the list on the page), 'compact' (the button with the count) or 'window' (the
 * button tapped: the public games window open); a hub in the other mode fails the state.
 */
export async function duoHub(page, lang, mode, games = LOBBY_GAMES) {
  await page.routeWebSocket(/\/lobby\?/, (ws) => {
    ws.onMessage((message) => {
      if (message === 'hb') ws.send('hb-ok');
    });
    ws.send(JSON.stringify({ v: ROOMS_V, t: 'lobby', games }));
  });
  await page.addInitScript(() => {
    localStorage.setItem('bearmatics-pexeso-cards', '"classic"');
    localStorage.setItem('bearmatics-logic-demo-seen', '1');
  });
  await page.goto(`/${lang}/games-for-two/pexeso`);
  if (LARGE.has(page)) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.locator('.duo-hub').waitFor();
  await page.locator('.duo-public-row, .duo-public-badge').first().waitFor();
  await tick(page, 1_000); // the hub ignores taps in its first 600 ms
  const inline = (await page.locator('.duo-public-inline').count()) > 0;
  if (inline !== (mode === 'inline'))
    throw new Error(`duoHub: expected ${mode}, the hub is ${inline ? 'inline' : 'compact'}`);
  if (inline) {
    await page
      .locator('.duo-public-inline .duo-public-row')
      .nth(games.length - 1)
      .waitFor();
    return;
  }
  await page
    .locator('.duo-public-compact .duo-public-badge')
    .filter({ hasText: String(games.length) })
    .waitFor();
  if (mode !== 'window') return;
  await page.locator('.duo-public-open').click();
  await page
    .locator('[role=dialog] .duo-public-row')
    .nth(games.length - 1)
    .waitFor();
  await tick(page, 1_000);
}

Object.assign(STATES, {
  // Only on the devices where the hub has that mode (run.mjs skips the others).
  'duo-hub-inline': { devices: DUO_INLINE, steps: (page, lang) => duoHub(page, lang, 'inline') },
  'duo-hub-compact': {
    devices: DUO_COMPACT,
    steps: (page, lang) => duoHub(page, lang, 'compact'),
  },
  'duo-hub-window': { devices: DUO_COMPACT, steps: (page, lang) => duoHub(page, lang, 'window') },
});

// SCRUM-434: Pexeso with friends for 2-4 players: the waiting room with 4 bears (creator), a
// 4-player game (another player's turn, one player away) and the end screen with a tie at the
// top. The rooms socket is faked (one snapshot per screen, as the server sends it; protocol 7);
// the About screenshots use the same steps.

/** Bear looks of the 4 seats (null = a guest: the plain bear); `mine` replaces seat 1's. */
const SEAT_LOOKS = [
  null,
  { fur: 3, background: 2, head: 0, neck: 3, eyes: 0 },
  null,
  { fur: 5, background: 4, head: 4, neck: 1, eyes: 1 },
];

/**
 * A 6-picture board of the 4-player game: found pairs (apple and boat by seat 1, fish by seat 2,
 * star by seat 3) and, while playing, one card open (ball) for the player on turn.
 */
function roomBoard(ended) {
  if (ended) {
    const by = [1, 2, 1, 2, 3, 4]; // seats 1 and 2: 2 pairs each, seats 3 and 4: 1 each
    const pics = ['apple', 'fish', 'boat', 'tree', 'star', 'ball'];
    const order = [0, 3, 1, 4, 2, 5, 5, 2, 4, 1, 3, 0];
    return order.map((i) => ({ p: pics[i], found: true, by: by[i] }));
  }
  const board = Array.from({ length: 12 }, () => null);
  const pair = (a, b, p, by) => (board[a] = board[b] = { p, found: true, by });
  pair(0, 7, 'apple', 1);
  pair(3, 10, 'boat', 1);
  pair(2, 9, 'fish', 2);
  pair(5, 11, 'star', 3);
  board[4] = { p: 'ball', found: false };
  return board;
}

/**
 * The protocol 7 snapshot of `kind` ('waiting', 'game' or 'end'); I am seat `you` (1 = the
 * creator, the default; seat 2 sees the read-only settings line). SCRUM-453: the room's settings
 * (6 pictures, Classic cards) are in `settings`. `players` (waiting only): how many seats are taken.
 */
export function roomSnapshot(kind, mine = null, { you = 1, players = 4 } = {}) {
  const looks = [mine, ...SEAT_LOOKS.slice(1)].slice(0, kind === 'waiting' ? players : 4);
  const pairs = { waiting: [0, 0, 0, 0], game: [2, 1, 1, 0], end: [2, 2, 1, 1] }[kind];
  const seats = looks.map((look, i) => ({
    seat: i + 1,
    look,
    presence: kind === 'game' && i === 3 ? 'away' : 'here',
    pairs: pairs[i],
    ready: kind !== 'end',
    race: null, // SCRUM-444: protocol 6 (only Trail race rooms fill it)
  }));
  return {
    game: 'pexeso',
    code: '3061',
    settings: { size: 6, set: 'classic' },
    phase: { waiting: 'waiting', game: 'playing', end: 'ended' }[kind],
    you,
    seats,
    board: kind === 'waiting' ? [] : roomBoard(kind === 'end'),
    open: kind === 'game' ? [4] : [],
    closing: false,
    turn: kind === 'game' ? 2 : 1,
    result: kind === 'end' ? { pairs: seats.map((v) => ({ seat: v.seat, pairs: v.pairs })) } : null,
  };
}

/**
 * Opens the hub (Classic cards, an empty public list), taps Private and answers the create with
 * the waiting room of 4 players; 'game' then sends the started game and 'end' the finished one
 * (after the started game, so the app plays a whole game, as a points save needs). `mine` is my
 * own bear look (a signed-in player) or null; `beforeEnd` runs right before the end snapshot (the
 * About shot moves the clock there, for a real game time). Waits until the screen shows it.
 * SCRUM-453: the waiting room shows the room's settings: Pictures and Cards for the creator, the
 * read-only line with the card back for `you: 2` (a joiner; the faked create is answered with
 * seat 2); `players` = taken seats in the waiting room (4 by default).
 */
export async function duoRoom(
  page,
  lang,
  kind,
  { mine = null, beforeEnd, you = 1, players = 4 } = {},
) {
  let sock = null;
  const send = (s, ev) => sock.send(JSON.stringify({ v: ROOMS_V, t: 'state', now: 0, s, ev }));
  await page.routeWebSocket(/\/lobby\?/, (ws) => {
    ws.onMessage((message) => {
      if (message === 'hb') ws.send('hb-ok');
    });
    ws.send(JSON.stringify({ v: ROOMS_V, t: 'lobby', games: [] }));
  });
  await page.routeWebSocket(/\/ws\?/, (ws) => {
    sock = ws;
    ws.onMessage((message) => {
      if (message === 'hb') ws.send('hb-ok');
    });
    send(roomSnapshot('waiting', mine, { you, players }), { k: 'joined', seat: players });
  });
  await page.addInitScript(() => {
    localStorage.setItem('bearmatics-pexeso-cards', '"classic"');
    localStorage.setItem('bearmatics-logic-demo-seen', '1');
  });
  await page.goto(`/${lang}/games-for-two/pexeso`);
  if (LARGE.has(page)) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.locator('.duo-hub').waitFor();
  await tick(page, 1_000); // the hub ignores taps in its first 600 ms
  await page.locator('.duo-start-private').click();
  await page.locator(`.seat-places .seat-place[data-seat="${players}"][data-presence]`).waitFor();
  await page
    .locator(
      `.room-settings.pexeso-settings.room-settings-${you === 1 ? 'edit' : 'read'}[data-size="6"][data-set="classic"]`,
    )
    .waitFor();
  if (kind === 'waiting') return;
  send(roomSnapshot('game', mine), kind === 'game' ? { k: 'away', seat: 4 } : { k: 'start' });
  await page.locator('.duo-bears .seat-place[data-seat="2"][data-turn]').waitFor();
  await tick(page, 1_000);
  if (kind === 'game') return;
  await beforeEnd?.();
  send(roomSnapshot('end', mine), { k: 'end' });
  await page.locator('.duo-ranking .duo-rank').nth(3).waitFor();
  await tick(page, 3_000);
}

Object.assign(STATES, {
  'duo-waiting-4': { steps: (page, lang) => duoRoom(page, lang, 'waiting') },
  // SCRUM-453: a joiner's waiting room (seat 2 of 4): the read-only line with the card back.
  'duo-waiting-joiner': { steps: (page, lang) => duoRoom(page, lang, 'waiting', { you: 2 }) },
  'duo-game-4': { steps: (page, lang) => duoRoom(page, lang, 'game') },
  'duo-end-tie': { steps: (page, lang) => duoRoom(page, lang, 'end') },
});

// SCRUM-444: Trail race with friends: the game choice of Games with friends, the creator's
// waiting room with the level choice (3 bears, L3 chosen), a race mid-way (one bear finished),
// my frozen board and the recap with a tie at the top. The rooms socket is faked with protocol 7
// race snapshots; the clock is paused before the race so its m:ss is the same every run (the
// state's `now` = the page's clock, so the app's server-clock offset is 0; pings get no pong).
// The About screenshots use the same steps.

/** A 6 x 6 race puzzle (L3, no walls): a snake through every row, 8 numbers on it. */
export function snakePuzzle(size = 6) {
  const line = [];
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++) line.push(r * size + (r % 2 ? size - 1 - c : c));
  const count = size === 4 ? 5 : 8;
  const clues = Array.from(
    { length: count },
    (_, k) => line[Math.round((k * (line.length - 1)) / (count - 1))],
  );
  return { puzzle: { size, clues, walls: [] }, line };
}

/** Race times of the recap: a tie at the top (1:01 and 1:01), 1:23 and didn't finish. */
export const RACE_TIE = [
  { seat: 1, state: 'finished', ms: 61_200 },
  { seat: 2, state: 'finished', ms: 61_900 },
  { seat: 3, state: 'finished', ms: 83_000 },
  { seat: 4, state: 'dnf', ms: null },
];

/**
 * The protocol 7 race snapshot (I am seat `you`, 1 = the creator; L3 = level 11, 6 minutes, in
 * `settings` since SCRUM-453). `kind`:
 * 'waiting' (3 players, or `players`), 'playing' (4 players, the blue one finished in 1:01),
 * 'frozen' (I finished in 1:34 too: `mine` = my line) or 'end' (RACE_TIE). `goAt` in page ms.
 */
export function raceSnapshot(kind, { mine = null, goAt = null, players = 4, you = 1 } = {}) {
  const { puzzle, line } = snakePuzzle(6);
  const looks = [mine, ...SEAT_LOOKS.slice(1)].slice(0, kind === 'waiting' ? players : 4);
  const raceOf = (seat) => {
    if (kind === 'waiting') return null;
    if (kind === 'end') {
      const t = RACE_TIE.find((x) => x.seat === seat);
      return { state: t.state, ms: t.ms };
    }
    if (seat === 2) return { state: 'finished', ms: 61_000 };
    if (seat === 1 && kind === 'frozen') return { state: 'finished', ms: 94_000 };
    return { state: 'solving', ms: null };
  };
  return {
    game: 'trail',
    code: '5248',
    phase: { waiting: 'waiting', playing: 'playing', frozen: 'playing', end: 'ended' }[kind],
    you,
    seats: looks.map((look, i) => ({
      seat: i + 1,
      look,
      presence: 'here',
      pairs: 0,
      ready: kind !== 'end',
      race: raceOf(i + 1),
    })),
    settings: { level: 11 },
    goAt: kind === 'waiting' ? null : goAt,
    limitMs: 360_000,
    puzzle: kind === 'waiting' ? null : puzzle,
    mine: kind === 'frozen' ? line : null,
    result: kind === 'end' ? { times: RACE_TIE } : null,
  };
}

/**
 * Games with friends -> Trail race -> Private (the faked rooms socket answers the create with the
 * waiting room of 3 players at L3); 'playing', 'frozen' and 'end' then pause the clock and send
 * the race (go 1:23 ago; the first 9 squares of my line drawn with the mouse), 'frozen' my
 * finish and 'end' the round's end with the tie (after the race, as a points save needs a round
 * on this device). `mine` is my bear look (signed in) or null; `beforeEnd` runs right before
 * the end snapshot. Waits until the screen shows it.
 */
export async function raceRoom(page, lang, kind, { mine = null, beforeEnd } = {}) {
  let sock = null;
  const send = (s, ev, now) =>
    sock.send(JSON.stringify({ v: ROOMS_V, t: 'state', now, s, ...(ev ? { ev } : {}) }));
  const pageNow = () => page.evaluate(() => Date.now());
  await page.routeWebSocket(/\/lobby\?/, (ws) => {
    ws.onMessage((message) => {
      if (message === 'hb') ws.send('hb-ok');
    });
    ws.send(JSON.stringify({ v: ROOMS_V, t: 'lobby', games: [] }));
  });
  let created = null;
  const opened = new Promise((done) => (created = done));
  await page.routeWebSocket(/\/ws\?/, (ws) => {
    sock = ws;
    ws.onMessage((message) => {
      if (message === 'hb') ws.send('hb-ok');
    });
    created();
  });
  await page.addInitScript((key) => {
    localStorage.setItem('bearmatics-logic-demo-seen', '1');
    localStorage.setItem(key, '1');
  }, TRAIL_DEMO_KEY);
  await page.goto(`/${lang}/games-for-two/trail-race`);
  if (LARGE.has(page)) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.locator('.duo-race-hub').waitFor();
  await tick(page, 1_000); // the hub ignores taps in its first 600 ms
  await page.locator('.duo-start-private').click();
  await opened;
  send(raceSnapshot('waiting', { mine, players: 3 }), { k: 'joined', seat: 3 }, await pageNow());
  await page.locator('.seat-places .seat-place[data-seat="3"][data-presence]').waitFor();
  await page.locator('.room-settings.race-level[data-level="11"]').waitFor();
  if (kind === 'waiting') return;
  // A 4th friend joins, then the race runs (go 1:23 ago).
  send(raceSnapshot('waiting', { mine, players: 4 }), { k: 'joined', seat: 4 }, await pageNow());
  await page.locator('.seat-places .seat-place[data-seat="4"][data-presence]').waitFor();
  await pause(page);
  let now = await pageNow();
  const goAt = now - 81_000; // with the 2 s of taps below, the clock shows 1:23
  send(raceSnapshot('playing', { mine, goAt }), { k: 'go' }, now);
  await page.locator('.race-practice[data-phase="playing"] .trail-board').waitFor();
  await tick(page, 1_000); // the board ignores taps in its first 600 ms
  await drawTrail(page, snakePuzzle(6).line.slice(0, 9));
  await page.locator('.trail-square[data-end][data-square="9"]').waitFor();
  await tick(page, 1_000);
  if (kind === 'playing') return;
  if (kind === 'frozen') {
    await tick(page, 11_000); // I finish at 1:34
    now = await pageNow();
    send(raceSnapshot('frozen', { mine, goAt }), { k: 'finished', seat: 1, ms: 94_000 }, now);
    await page.locator('.race-practice[data-finished]').waitFor();
    await tick(page, 1_000);
    return;
  }
  await beforeEnd?.();
  send(raceSnapshot('end', { mine, goAt }), { k: 'end' }, await pageNow());
  await page.locator('.summary .race-ranking .duo-rank').nth(3).waitFor();
  await tick(page, 3_000);
}

/** Games with friends: the game choice (Pexeso and Trail race), past its tap guard. */
async function gameChoice(page, lang) {
  await page.routeWebSocket(/\/lobby\?/, (ws) => {
    ws.onMessage((message) => {
      if (message === 'hb') ws.send('hb-ok');
    });
    ws.send(JSON.stringify({ v: ROOMS_V, t: 'lobby', games: [] }));
  });
  await page.goto(`/${lang}/games-for-two`);
  if (LARGE.has(page)) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await page.locator('.duo-games .duo-game-race').waitFor();
  await tick(page, 1_000);
}
export { gameChoice as raceHub };

Object.assign(STATES, {
  'race-hub': { steps: gameChoice },
  'race-waiting': { steps: (page, lang) => raceRoom(page, lang, 'waiting') },
  'race-playing': { steps: (page, lang) => raceRoom(page, lang, 'playing') },
  'race-frozen': { steps: (page, lang) => raceRoom(page, lang, 'frozen') },
  'race-recap-tie': { steps: (page, lang) => raceRoom(page, lang, 'end') },
});

/** The same state with the page text at 200% (browser text-size setting). */
function large(state) {
  return {
    ...state,
    async steps(page, lang) {
      LARGE.add(page);
      await state.steps(page, lang);
    },
  };
}
for (const id of [
  'course',
  // SCRUM-403: a level menu (Add & subtract, was the Maths course menu) and a subject screen
  'menu-add-subtract',
  'subject-maths',
  'small1-lesson',
  'in-maths1-summary',
  'in-profile',
  // SCRUM-335 Wave 0
  'logic1-ready',
  'pexeso8-board',
  'ws3-ready',
  'in-dress',
  'in-window-nickname',
  // SCRUM-335 W2b: the shared fit loop (RF-03) also on patterns and Level 2 at 200% text
  'pattern3-ready',
  'logic2-ready',
  // SCRUM-335 W2c: an English lesson at 200%, and the 8-place pattern row
  'english1-lesson',
  'pattern4-ready',
  // SCRUM-418: the 6 x 6 board with walls at 200% text
  'trail4-ready',
])
  STATES[`${id}-200`] = large(STATES[id]);
