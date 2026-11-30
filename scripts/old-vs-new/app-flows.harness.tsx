// Old-vs-new jsdom harness (developer check, not in CI): the base revision's App (extracted by
// run.mjs into .old-vs-new/base/) and the working tree's App play the same scripted flows with
// the same seeded Math.random, mocked lesson generators, fake timers and performance.now. After
// every step it compares body.innerHTML (useId ids rebased), the focused element, every
// focus()/scrollTo() call, every feedback sound (FeedbackAudio stubbed: sound can be allowed and
// every play succeeds) and every word played or paused. Any difference fails the flow.
// Run: node scripts/old-vs-new/run.mjs.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import NewApp from '../../src/App';
import OldApp from '../../.old-vs-new/base/src/App';
import { FeedbackAudio as NewAudio } from '../../src/audio';
import { FeedbackAudio as OldAudio } from '../../.old-vs-new/base/src/audio';
import * as nMath from '../../src/math/engine';
import * as oMath from '../../.old-vs-new/base/src/math/engine';
import * as nBear from '../../src/logic/bearPath';
import * as oBear from '../../.old-vs-new/base/src/logic/bearPath';
import * as nPat from '../../src/logic/patterns';
import * as oPat from '../../.old-vs-new/base/src/logic/patterns';
import * as nPex from '../../src/logic/pexeso';
import * as oPex from '../../.old-vs-new/base/src/logic/pexeso';
import * as nGrid from '../../src/wordsearch/grid';
import * as oGrid from '../../.old-vs-new/base/src/wordsearch/grid';
import { seeded } from '../../src/testing/seeded';
import { appendStats, assertNoUnexpectedErrors, assertSameSteps, desc, pageStep } from './kit';

let now = 1000;
let log: string[] = [];
let snaps: string[] = [];
let seed = 1;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
async function step(label: string, fn: () => unknown) {
  snaps.push(await pageStep(label, fn, log));
  log = [];
}

const wait = (ms: number) => {
  now += ms;
  vi.advanceTimersByTime(ms);
};
const btn = (name: string | RegExp) => screen.getByRole('button', { name });
const tap = (name: string | RegExp, detail = 1) => fireEvent.click(btn(name), { detail });
const radio = (name: string | RegExp) => fireEvent.click(screen.getByRole('radio', { name }));
const q = <T extends Element = HTMLElement>(sel: string) => {
  const el = document.querySelector<T & HTMLElement>(sel);
  if (!el) throw new Error(`no ${sel}`);
  return el;
};
/** A lookup that finds nothing throws, so the step fails like any other (see the flow table). */
const must = <T,>(found: T | null | undefined, what: string): T => {
  if (found == null) throw new Error(`no ${what}`);
  return found;
};
const nextBtn = () => q('button.primary[data-state="correct"]');
const back = () => fireEvent.click(q('.back-button'), { detail: 1 });
const again = () => fireEvent.click(q('.summary button.primary'), { detail: 1 });
const leaveYes = () => {
  const dialog = document.querySelector('[role="dialog"]');
  const yes =
    dialog &&
    [...dialog.querySelectorAll('button')].find((b) =>
      /Choose a new|Leave/.test(b.textContent ?? ''),
    );
  fireEvent.click(must(yes, 'leave button'), { detail: 1 });
};

let played: string[] = [];
beforeEach(() => {
  now = 1000;
  played = [];
  vi.useFakeTimers({ now: 1_700_000_000_000 });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const focus = HTMLElement.prototype.focus;
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (
    this: HTMLElement,
    options?: FocusOptions,
  ) {
    log.push(`focus ${desc(this)} ${JSON.stringify(options)} args=${arguments.length}`);
    return focus.call(this, options);
  });
  window.scrollTo = ((...a: unknown[]) => log.push(`scrollTo ${JSON.stringify(a)}`)) as never;
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    const word = decodeURIComponent(this.src.split('/').pop()!.replace('.mp3', ''));
    played.push(word);
    log.push(`word play ${word}`);
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    log.push(`word pause ${decodeURIComponent(this.src.split('/').pop() ?? '')}`);
  });
  // Feedback sounds: jsdom has no AudioContext, so without the stub sound is never allowed and
  // no cue would ever play. Every allow succeeds, every cue plays and goes into the step log.
  for (const A of [NewAudio, OldAudio] as (typeof NewAudio)[]) {
    vi.spyOn(A.prototype, 'setEnabled').mockImplementation(async (value: boolean) => {
      log.push(`sound enabled ${value}`);
      return value;
    });
    vi.spyOn(A.prototype, 'play').mockImplementation((cue) => {
      log.push(`sound ${cue}`);
      return true;
    });
  }
  vi.spyOn(Math, 'random').mockImplementation(rnd);
  for (const m of [nMath, oMath])
    vi.spyOn(m, 'generateSession').mockImplementation((l, size) =>
      Array(size).fill(
        // Level 8 (Small maths take-away) shows the basket only for its own level.
        l === 8
          ? { level: 8, operation: '-', values: [3, 1, 2], blank: 2 }
          : { level: 1, operation: '+', values: [1, 2, 3], blank: 2 },
      ),
    );
  for (const m of [nBear, oBear])
    vi.spyOn(m, 'generateBearSession').mockImplementation((size) =>
      Array.from({ length: size }, () => ({ bear: { row: 1, col: 0 }, honey: { row: 2, col: 2 } })),
    );
  const row = (() => {
    const p = (motif: string) => ({ kind: 'motif', motif }) as never;
    return {
      level: 3,
      type: 'AB',
      places: [
        p('pirates'),
        p('bears'),
        p('pirates'),
        p('bears'),
        p('pirates'),
        p('bears'),
        p('pirates'),
      ],
      gap: 6,
      choices: [p('bears'), p('lollipops'), p('pirates')],
    } as never;
  })();
  for (const m of [nPat, oPat])
    vi.spyOn(m, 'generatePatternSession').mockImplementation((_l, size) =>
      Array.from({ length: size }, () => row),
    );
  // Word search grids from their own seeded stream: level 2 drew different grids in two runs of
  // the same build (base vs base) with the shared Math.random stream.
  for (const m of [nGrid, oGrid] as (typeof nGrid)[]) {
    const original = m.generateSearchLesson;
    vi.spyOn(m, 'generateSearchLesson').mockImplementation((level, size) =>
      original(level, size, seeded(size * 10 + level)),
    );
  }
  for (const m of [nPex, oPex] as (typeof nPex)[])
    vi.spyOn(m, 'newGame').mockImplementation((pairs) =>
      m.gameFromCards([...m.PEXESO_PICTURES.slice(0, pairs), ...m.PEXESO_PICTURES.slice(0, pairs)]),
    );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Flow = () => Promise<void>;
async function run(App: ComponentType, flow: Flow) {
  snaps = [];
  log = [];
  seed = 1;
  now = 1000;
  localStorage.clear();
  await step('render', () => {
    render(<App />);
  });
  await flow();
  const out = snaps;
  cleanup();
  localStorage.clear();
  return out;
}
async function compare(flow: Flow, expectedErrors: readonly string[] = []) {
  const before = await run(OldApp, flow);
  const after = await run(NewApp, flow);
  const errs = after.filter((s) => s.includes('\nERR ')).length;
  assertSameSteps(before, after);
  assertNoUnexpectedErrors(after, expectedErrors);
  const errLabels = after
    .filter((x) => x.includes('\nERR '))
    .map((x) => `${x.split('\n')[0]} :: ${x.split('\n').find((l) => l.startsWith('ERR '))}`);
  const summary = after.findIndex((x) => x.includes('class="summary') || x.includes('summary-'));
  const focusCalls = after.join('').split('\nfocus ').length - 1;
  const sounds = after.join('').split('\nsound ').length - 1;
  const words = after.join('').split('\nword ').length - 1;
  appendStats(
    `steps=${after.length} errSteps=${errs} focusCalls=${focusCalls} sounds=${sounds} words=${words} firstSummaryStep=${summary}`,
    errLabels,
    after,
  );
  expect(after.length).toBeGreaterThan(5);
}

// ---------- flows ----------
const maths: Flow = async () => {
  await step('open', () => tap(/^Maths$/));
  await step('size', () => radio('5 exercises'));
  await step('start', () => tap('Let’s count'));
  await step('wrong', () => {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '9' } });
    fireEvent.click(btn('Check answer'));
  });
  await step('hint', () => fireEvent.click(q('.hint-button'), { detail: 1 }));
  await step('shade too soon', () => {
    const shade = q('.hint-backdrop');
    fireEvent.pointerDown(shade);
    fireEvent.pointerUp(shade);
    fireEvent.click(shade, { detail: 1 });
  });
  await step('wait', () => wait(700));
  await step('shade', () => {
    const shade = q('.hint-backdrop');
    fireEvent.pointerDown(shade);
    fireEvent.pointerUp(shade);
    fireEvent.click(shade, { detail: 1 });
  });
  await step('stray', () => {
    fireEvent.click(btn('Check answer'), { detail: 2 });
  });
  await step('wait2', () => wait(700));
  for (let i = 0; i < 12 && !document.querySelector('.summary'); i++) {
    await step(`right ${i}`, () => {
      fireEvent.change(screen.getByRole('textbox'), { target: { value: '3' } });
      fireEvent.click(btn('Check answer'));
    });
    // Maths Next has no repeat guard (SCRUM-347): a double tap advances twice.
    await step(`next ${i}`, () => {
      const next = nextBtn();
      fireEvent.click(next, { detail: 1 });
      if (i === 1) fireEvent.click(next, { detail: 2 });
    });
    await step(`tick ${i}`, () => wait(50));
  }
  await step('summary back', () => back());
  await step('start2', () => tap('Let’s count'));
  await step('answer2', () => {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '3' } });
    fireEvent.click(btn('Check answer'));
  });
  await step('back mid', () => back());
  await step('leave', () => leaveYes());
};
const listen: Flow = async () => {
  await step('open', () => tap('English'));
  await step('size', () => radio('5 exercises'));
  await step('start', () => tap(/Let’s listen/));
  for (let i = 0; i < 8 && !document.querySelector('.summary'); i++) {
    await step(`choose ${i}`, () => {
      const word = played[played.length - 1].toLowerCase();
      const option = screen
        .getAllByRole('button')
        .find((b) => b.classList.contains('word-option') && b.textContent!.toLowerCase() === word)!;
      fireEvent.click(option);
    });
    await step(`check ${i}`, () => fireEvent.click(btn('Check answer')));
    await step(`next ${i}`, () => fireEvent.click(nextBtn(), { detail: i === 2 ? 0 : 1 }));
  }
  await step('again', () => again());
  await step('back', () => back());
  await step('leave', () => leaveYes());
};
const write: Flow = async () => {
  await step('open', () => tap('English'));
  await step('level', () => radio(/^Level 3 /));
  await step('size', () => radio('5 exercises'));
  await step('start', () => tap(/Let’s listen/));
  for (let i = 0; i < 8 && !document.querySelector('.summary'); i++) {
    await step(`write ${i}`, () => {
      const input = screen.getByRole('textbox');
      fireEvent.change(input, { target: { value: i === 0 ? 'zzz' : played[played.length - 1] } });
      fireEvent.submit(input.closest('form')!);
      if (i === 0) {
        fireEvent.change(input, { target: { value: played[played.length - 1] } });
        fireEvent.submit(input.closest('form')!);
      }
    });
    await step(`next ${i}`, () => fireEvent.click(nextBtn()));
  }
  await step('back', () => back());
};
const logic =
  (level: 1 | 3, demo: boolean): Flow =>
  async () => {
    await step('open', () => tap('Logic'));
    await step('level', () => radio(new RegExp(`^Level ${level} ·`)));
    await step('size', () => radio('5 exercises'));
    await step('start', () => tap('Let’s plan'));
    if (demo) {
      for (let k = 0; k < 6; k++) await step(`demo ${k}`, () => wait(1000));
    }
    await step('settle', () => wait(4600));
    for (let i = 0; i < 7 && !document.querySelector('.summary'); i++) {
      if (level === 1) {
        for (const arrow of ['Right', 'Right', 'Down'])
          await step(`plan ${i} ${arrow}`, () => tap(arrow));
        await step(`go ${i}`, () => tap('Go'));
        for (let k = 0; k < 4; k++) await step(`walk ${i} ${k}`, () => wait(700));
      } else {
        await step(`choose ${i}`, () => {
          const pick = screen
            .getAllByRole('button')
            .filter((b) => b.classList.contains('pattern-choice'))
            .find((b) => b.getAttribute('aria-label') === (i === 0 ? 'Bear' : 'Pirate'))!;
          fireEvent.click(pick, { detail: 1 });
          if (i === 0) fireEvent.click(pick, { detail: 2 });
        });
        await step(`settle ${i}`, () => wait(1000));
        if (i === 0) {
          await step('choose right', () => {
            const pick = screen
              .getAllByRole('button')
              .filter((b) => b.classList.contains('pattern-choice'))
              .find((b) => b.getAttribute('aria-label') === 'Pirate')!;
            fireEvent.click(pick, { detail: 1 });
          });
          await step('settle right', () => wait(1000));
        }
      }
      if (i === 1) {
        await step('show me', () => fireEvent.click(q('.logic-show-me'), { detail: 1 }));
        for (let k = 0; k < 6; k++) await step(`show ${k}`, () => wait(1000));
      }
      await step(`next ${i}`, () => {
        const next = nextBtn();
        fireEvent.click(next, { detail: 1 });
        fireEvent.click(next, { detail: i === 2 ? 0 : 2 });
      });
      await step(`after next ${i}`, () => wait(200));
    }
    await step('again', () => again());
    await step('settle again', () => wait(5000));
    // Bear path: one planned arrow is unsent work, so Back asks (patterns have none).
    if (level === 1) await step('plan again', () => tap('Right'));
    await step('back', () => back());
    await step('leave', () => leaveYes());
  };
const pexeso =
  (level: 6 | 7): Flow =>
  async () => {
    await step('open', () => tap('Logic'));
    await step('level', () => radio(new RegExp(`^Level ${level} ·`)));
    await step('start', () => tap('Let’s plan'));
    const cards = () =>
      [...document.querySelectorAll<HTMLElement>('.pexeso-card, .pexeso-board button')].filter(
        (c) => c.tagName === 'BUTTON',
      );
    await step('too soon', () => fireEvent.click(cards()[0], { detail: 1 }));
    await step('wait', () => wait(700));
    const pairs = cards().length / 2;
    await step('miss', () => {
      fireEvent.click(cards()[0], { detail: 1 });
    });
    await step('fast second', () => wait(100));
    await step('fast tap', () => fireEvent.click(cards()[1], { detail: 1 }));
    await step('gap', () => wait(310));
    await step('dbl', () => {
      fireEvent.click(cards()[1], { detail: 1 });
      fireEvent.click(cards()[1], { detail: 2 });
    });
    await step('close', () => wait(1600));
    await step('help', () => fireEvent.click(q('.pexeso-help-button'), { detail: 1 }));
    await step('help close', () => {
      wait(700);
      fireEvent.click(q('.dialog-close'), { detail: 1 });
    });
    for (let i = 0; i < pairs && !document.querySelector('.summary'); i++) {
      await step(`a ${i}`, () => {
        wait(310);
        fireEvent.click(cards()[i], { detail: i === 1 ? 0 : 1 });
      });
      await step(`b ${i}`, () => {
        wait(310);
        fireEvent.click(cards()[i + pairs], { detail: 1 });
      });
    }
    await step('end', () => wait(2000));
    await step('again', () => again());
    await step('again soon', () => fireEvent.click(cards()[0], { detail: 1 }));
    await step('again later', () => {
      wait(700);
      fireEvent.click(cards()[0], { detail: 1 });
    });
    await step('back', () => back());
    await step('leave', () => leaveYes());
  };
const cell = (r: number, c: number) =>
  document.querySelectorAll<HTMLElement>('.ws-cell')[r * 6 + c];
const letters = () =>
  [...document.querySelectorAll('.ws-cell')].map((c) => (c.textContent ?? '').trim());
const words = () =>
  [...document.querySelectorAll('.ws-word, .ws-words li, .ws-word-list button')]
    .map((w) =>
      (w.textContent ?? '')
        .trim()
        .toUpperCase()
        .replace(/[^A-ZÁ-Ž]/g, ''),
    )
    .filter(Boolean);
function locate(word: string): [number, number, number, number] | null {
  const L = letters().map((l) => l.toUpperCase());
  for (let r = 0; r < 6; r++)
    for (let c = 0; c < 6; c++)
      for (const [dr, dc] of [
        [0, 1],
        [1, 0],
        [1, 1],
        [-1, 1],
        [0, -1],
        [-1, 0],
        [-1, -1],
        [1, -1],
      ]) {
        let ok = true;
        for (let k = 0; k < word.length && ok; k++) {
          const rr = r + dr * k;
          const cc = c + dc * k;
          ok = rr >= 0 && rr < 6 && cc >= 0 && cc < 6 && L[rr * 6 + cc] === word[k];
        }
        if (ok) return [r, c, r + dr * (word.length - 1), c + dc * (word.length - 1)];
      }
  return null;
}
const search: Flow = async () => {
  await step('open', () =>
    fireEvent.click(screen.getByRole('button', { name: 'Word search', exact: true } as never)),
  );
  await step('size', () => radio('5 exercises'));
  await step('start', () => tap(/Let’s search/));
  await step('words', () => log.push(`words ${words().join(',')}`));
  for (let g = 0; g < 3 && !document.querySelector('.summary'); g++) {
    await step(`dbl ${g}`, () => {
      fireEvent.click(cell(0, 0), { detail: 1 });
      fireEvent.click(cell(0, 0), { detail: 2 });
    });
    await step(`quick ${g}`, () => fireEvent.click(cell(5, 5), { detail: 1 }));
    await step(`wait ${g}`, () => wait(600));
    await step(`wrong ${g}`, () => fireEvent.click(cell(5, 5), { detail: 1 }));
    for (const w of words()) {
      await step(`find ${g} ${w}`, () => {
        wait(600);
        const at = must(locate(w), `word ${w} in the grid`);
        fireEvent.click(cell(at[0], at[1]), { detail: 1 });
        wait(600);
        fireEvent.click(cell(at[2], at[3]), { detail: 1 });
      });
    }
    await step(`settle ${g}`, () => wait(1000));
    await step(`next ${g}`, () => {
      const next = nextBtn();
      fireEvent.click(next, { detail: 1 });
      fireEvent.click(next, { detail: 2 });
    });
    await step(`after ${g}`, () => wait(600));
  }
  await step('summary again', () => again());
  // A first letter tapped is unsent work, so Back asks.
  await step('letter again', () => {
    wait(700);
    fireEvent.click(cell(0, 0), { detail: 1 });
  });
  await step('back', () => back());
  await step('leave', () => leaveYes());
};
// Word search levels 2 and 3 (SCRUM-335 W3c, RF-12): arrow keys in the grid, the word list's
// speakers/words, letters mode (wrong letter, a spelled word, a half-spelled word kept while the
// mode is off, then cleared when that word is found in the grid).
const searchLevel =
  (level: 2 | 3): Flow =>
  async () => {
    await step('open', () =>
      fireEvent.click(screen.getByRole('button', { name: 'Word search', exact: true } as never)),
    );
    await step('level', () => radio(new RegExp(`^Level ${level} `)));
    await step('size', () => radio('5 exercises'));
    await step('start', () => tap(/Let’s search/));
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowUp', 'Enter'])
      await step(`key ${key}`, () => fireEvent.keyDown(document.activeElement!, { key }));
    await step('word 2', () => fireEvent.click(q('.ws-words li:nth-child(2) button')));
    await step('letters on', () => fireEvent.click(q('.ws-letters-toggle')));
    const target = async (label: string) => {
      played = [];
      await step(`${label} speaker`, () => fireEvent.click(q('.ws-letters .ws-speaker')));
      return (played[played.length - 1] ?? '').toUpperCase();
    };
    const letter = (l: string) =>
      [...document.querySelectorAll<HTMLElement>('.ws-letter')].find((b) => b.textContent === l);
    const first = await target('first');
    log.push(`target ${first}`);
    await step('letter wrong', () => {
      const wrong = [...document.querySelectorAll<HTMLElement>('.ws-letter')].find(
        (b) => b.textContent !== first[0],
      );
      fireEvent.click(wrong!);
    });
    for (const [k, l] of [...first].entries())
      await step(`letter ${k}`, () => fireEvent.click(letter(l) ?? q('.no-letter')));
    const second = await target('second');
    log.push(`target ${second}`);
    await step('half', () => fireEvent.click(letter(second[0]) ?? q('.no-letter')));
    await step('letters off', () => fireEvent.click(q('.ws-letters-toggle')));
    await step('letters on again', () => fireEvent.click(q('.ws-letters-toggle')));
    await step('grid find', () => {
      const at = locate(second);
      if (!at) throw new Error(`not in grid ${second}`);
      fireEvent.click(cell(at[0], at[1]), { detail: 1 });
      wait(600);
      fireEvent.click(cell(at[2], at[3]), { detail: 1 });
    });
    await step('grid settle', () => wait(1000));
    for (let w = 0; w < 5 && !document.querySelector('[data-solved]'); w++) {
      const word = await target(`spell ${w}`);
      for (const [k, l] of [...word].entries())
        await step(`spell ${w} ${k}`, () => fireEvent.click(letter(l) ?? q('.no-letter')));
    }
    await step('solved letter', () => {
      const any = document.querySelector<HTMLElement>('.ws-letter');
      if (any) fireEvent.click(any);
    });
    await step('words solved', () => fireEvent.click(q('.ws-words li:nth-child(1) button')));
    await step('settle', () => wait(1000));
    await step('back', () => back());
    await step('leave', () => leaveYes());
  };
// Logic by keyboard and wrong walks (SCRUM-335 W3c, RF-11): bump at the edge, a missed honey,
// new input and Show me during the walk back, Remove, keys that are ignored, Enter on Next.
const logicKeys: Flow = async () => {
  const key = (k: string, init: Record<string, unknown> = {}) =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ...init });
  await step('open', () => tap('Logic'));
  await step('level', () => radio(/^Level 1 ·/));
  await step('size', () => radio('5 exercises'));
  await step('start', () => tap('Let’s plan'));
  for (let k = 0; k < 6; k++) await step(`demo ${k}`, () => wait(1000));
  await step('settle', () => wait(4600));
  await step('up', () => key('ArrowUp'));
  await step('up 2', () => key('ArrowUp'));
  await step('enter go', () => key('Enter'));
  await step('enter while walking', () => key('Enter'));
  await step('arrow while walking', () => key('ArrowRight'));
  for (let k = 0; k < 4; k++) await step(`bump walk ${k}`, () => wait(300));
  await step('arrow during back', () => key('ArrowDown'));
  await step('back done', () => wait(800));
  for (let k = 0; k < 4; k++) await step(`backspace ${k}`, () => key('Backspace'));
  await step('ctrl arrow', () => key('ArrowRight', { ctrlKey: true }));
  await step('alt arrow', () => key('ArrowRight', { altKey: true }));
  await step('down', () => key('ArrowDown'));
  await step('enter repeat', () => key('Enter', { repeat: true }));
  await step('go click', () => tap('Go'));
  for (let k = 0; k < 3; k++) await step(`miss walk ${k}`, () => wait(300));
  await step('go again during back', () => tap('Go'));
  for (let k = 0; k < 3; k++) await step(`miss walk 2 ${k}`, () => wait(300));
  await step('show me during back', () => fireEvent.click(q('.logic-show-me'), { detail: 1 }));
  for (let k = 0; k < 6; k++) await step(`show ${k}`, () => wait(1000));
  await step('remove click', () => fireEvent.click(q('.logic-remove'), { detail: 1 }));
  await step('remove empty', () => fireEvent.click(q('.logic-remove'), { detail: 1 }));
  await step('pad right', () => tap('Right'));
  for (const k of ['ArrowRight', 'ArrowDown', 'ArrowDown']) await step(`plan ${k}`, () => key(k));
  await step('too many', () => key('ArrowUp'));
  await step('pad too many', () => tap('Left'));
  await step('fix', () => key('Backspace'));
  await step('enter go right', () => key('Enter'));
  for (let k = 0; k < 4; k++) await step(`right walk ${k}`, () => wait(400));
  await step('arrow solved', () => key('ArrowLeft'));
  await step('enter on Next', () => key('Enter'));
  await step('enter on body', () => fireEvent.keyDown(document.body, { key: 'Enter' }));
  await step('after next', () => wait(600));
  await step('back', () => back());
  await step('leave', () => leaveYes());
};
const picks: Flow = async () => {
  await step('open', () => tap('Bear picks a game'));
  const age = (n: string) =>
    must(
      screen.queryAllByRole('button').find((b) => (b.textContent ?? '').startsWith(n)),
      `age ${n}`,
    );
  await step('age soon', () => fireEvent.click(age('6'), { detail: 1 }));
  await step('wait', () => wait(700));
  await step('age', () => fireEvent.click(age('6'), { detail: 1 }));
  await step('another soon', () => fireEvent.click(q('.pick-another'), { detail: 1 }));
  await step('w', () => wait(700));
  await step('another', () => fireEvent.click(q('.pick-another'), { detail: 1 }));
  await step('another dbl', () => fireEvent.click(q('.pick-another'), { detail: 2 }));
  await step('w2', () => wait(700));
  await step('another kb', () => fireEvent.click(q('.pick-another'), { detail: 0 }));
  await step('another kb soon', () => fireEvent.click(q('.pick-another'), { detail: 0 }));
  await step('w3', () => wait(700));
  await step('play', () => fireEvent.click(q('.pick-play'), { detail: 1 }));
  await step('w4', () => wait(5000));
  await step('back', () => back());
  await step('leave', () => leaveYes());
  await step('again picks', () => tap('Bear picks a game'));
  await step('w5', () => wait(700));
  await step('stop soon', () => fireEvent.click(q('.pick-stop'), { detail: 1 }));
  await step('course soon', () => fireEvent.click(q('.course-math'), { detail: 1 }));
  await step('w6', () => wait(700));
  await step('course', () => fireEvent.click(q('.course-math'), { detail: 1 }));
};
const smallTake: Flow = async () => {
  await step('open', () => tap(/^Small maths$/));
  await step('level', () => radio(/^Level 2/));
  await step('size', () => radio('5 exercises'));
  await step('start', () => tap('Let’s count'));
  for (let k = 0; k < 4; k++)
    await step(`basket ${k}`, () => {
      fireEvent.click(q('.basket-picture'), { detail: 1 });
      if (k === 1) wait(400);
    });
  await step('back', () => back());
  await step('leave', () => leaveYes());
};

// Every course menu: each level radio, and after each level every count radio it shows (a
// Pexeso level hides the count, so the Logic counts are clicked before and after one), then
// back to the first level and its counts again.
const menus: Flow = async () => {
  const visible = () => screen.getAllByRole('radio');
  const counts = () => visible().filter((r) => r.closest('.session-options'));
  const levels = () => visible().filter((r) => !r.closest('.session-options'));
  const clickCounts = async (label: string) => {
    const n = counts().length;
    for (let i = 0; i < n; i++)
      await step(`${label} count ${i}`, () => fireEvent.click(counts()[i]));
  };
  for (const course of [/^Small maths$/, /^Logic$/, /^Maths$/, /^English$/, /^Word search$/]) {
    await step(`open ${course}`, () => tap(course));
    await clickCounts('first');
    const n = levels().length;
    for (let i = 0; i < n; i++) {
      await step(`level ${i}`, () => fireEvent.click(levels()[i]));
      await clickCounts(`level ${i}`);
    }
    await step('level 0 again', () => fireEvent.click(levels()[0]));
    await clickCounts('level 0 again');
    await step('age badge', () => fireEvent.click(q('.level-age')));
    await step('wait', () => wait(5000));
    await step('back', () => back());
  }
};
const picksAll: Flow = async () => {
  await step('open', () => tap('Bear picks a game'));
  await step('wait', () => wait(700));
  await step('age 9', () => {
    const age = screen.queryAllByRole('button').find((b) => (b.textContent ?? '').startsWith('9'));
    fireEvent.click(must(age, 'age 9'), { detail: 1 });
  });
  for (let i = 0; i < 24; i++) {
    await step(`w${i}`, () => wait(700));
    await step(`size ${i}`, () => {
      const r = document.querySelectorAll<HTMLInputElement>('input[name="pick-size"]');
      fireEvent.click(must(r[i % r.length], 'pick-size radio'));
    });
    if (i % 4 === 3) {
      await step(`play ${i}`, () => fireEvent.click(q('.pick-play'), { detail: 1 }));
      await step(`run ${i}`, () => wait(5000));
      await step(`back ${i}`, () => back());
      await step(`leave ${i}`, () => leaveYes());
      await step(`again ${i}`, () => tap('Bear picks a game'));
    } else await step(`another ${i}`, () => fireEvent.click(q('.pick-another'), { detail: 1 }));
  }
  await step('change age', () => {
    wait(700);
    fireEvent.click(q('.pick-change-age'), { detail: 1 });
  });
};

// W3d (Fable W3b f-up 8): the paths no flow walked: the hint's next stages, the pad / keyboard
// switch with keys and pad buttons, and a Bear picks lesson to its summary, then Next game and
// Stop.
const mathsTools: Flow = async () => {
  await step('open', () => tap(/^Maths$/));
  await step('size', () => radio('5 exercises'));
  await step('start', () => tap('Let’s count'));
  await step('hint', () => fireEvent.click(q('.hint-button'), { detail: 1 }));
  for (let i = 0; i < 4; i++)
    await step(`next hint ${i}`, () => fireEvent.click(q('.hint-dialog-actions button')));
  await step('close hint', () => fireEvent.click(q('.hint-dialog .dialog-close')));
  await step('pad on', () => fireEvent.click(q('.input-mode-button'), { detail: 1 }));
  const input = () => screen.getByRole('textbox');
  await step('key 9', () => fireEvent.keyDown(input(), { key: '9' }));
  await step('key ctrl', () => fireEvent.keyDown(input(), { key: '7', ctrlKey: true }));
  await step('key backspace', () => fireEvent.keyDown(input(), { key: 'Backspace' }));
  await step('key 1', () => fireEvent.keyDown(input(), { key: '1' }));
  await step('key delete', () => fireEvent.keyDown(input(), { key: 'Delete' }));
  await step('pad 3', () => {
    const pad = [...document.querySelectorAll('.number-pad button')];
    fireEvent.click(
      must(
        pad.find((b) => b.textContent === '3'),
        'pad 3',
      ),
    );
  });
  await step('pad off', () => fireEvent.click(q('.input-mode-button'), { detail: 1 }));
  await step('pad on again', () => fireEvent.click(q('.input-mode-button'), { detail: 1 }));
  await step('check', () => fireEvent.click(btn('Check answer')));
  await step('back', () => back());
  await step('leave', () => leaveYes());
};
const picksSummary: Flow = async () => {
  await step('open', () => tap('Bear picks a game'));
  await step('wait', () => wait(700));
  await step('age 9', () => {
    const age = screen.queryAllByRole('button').find((b) => (b.textContent ?? '').startsWith('9'));
    fireEvent.click(must(age, 'age 9'), { detail: 1 });
  });
  const toMaths = async (label: string) => {
    for (let i = 0; i < 40 && !document.querySelector('.pick-game.course-math'); i++) {
      await step(`${label} w${i}`, () => wait(700));
      await step(`${label} another ${i}`, () => fireEvent.click(q('.pick-another'), { detail: 1 }));
    }
    must(document.querySelector('.pick-game.course-math'), 'a maths pick');
    await step(`${label} w`, () => wait(700));
    await step(`${label} size 5`, () =>
      fireEvent.click(must(document.querySelector('input[name="pick-size"]'), 'pick-size')),
    );
    await step(`${label} play`, () => fireEvent.click(q('.pick-play'), { detail: 1 }));
    for (let i = 0; i < 12 && !document.querySelector('.summary'); i++) {
      await step(`${label} right ${i}`, () => {
        fireEvent.change(screen.getByRole('textbox'), { target: { value: '3' } });
        fireEvent.click(btn('Check answer'));
      });
      await step(`${label} next ${i}`, () => fireEvent.click(nextBtn(), { detail: 1 }));
    }
    await step(`${label} summary wait`, () => wait(5000));
  };
  await toMaths('first');
  await step('next game', () => tap('Next game'));
  await step('next game wait', () => wait(700));
  await toMaths('second');
  await step('stop', () => tap('Stop'));
  await step('course soon', () => fireEvent.click(q('.course-math'), { detail: 1 }));
  await step('stop wait', () => wait(700));
  await step('course', () => fireEvent.click(q('.course-math'), { detail: 1 }));
};

const reduced =
  (flow: Flow): Flow =>
  async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduce'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }));
    await flow();
  };

// Flow name, flow, and its steps that are expected to throw (find nothing), as `label :: error`.
// 'leave' after a back on a lesson without progress: the lesson ends at once, no dialog.
const NO_DIALOG = ['leave :: no leave button'];
const flows: [string, Flow, readonly string[]][] = [
  ['maths', maths, []],
  ['listen', listen, NO_DIALOG],
  ['write', write, []],
  ['bear path demo', logic(1, true), []],
  ['bear path', logic(1, false), []],
  ['patterns demo', logic(3, true), NO_DIALOG],
  ['pexeso 6', pexeso(6), []],
  ['pexeso 7', pexeso(7), []],
  ['word search', search, []],
  ['word search level 2 letters', searchLevel(2), []],
  ['word search level 3 letters', searchLevel(3), []],
  ['bear path keys and wrong walks', logicKeys, []],
  ['bear picks', picks, NO_DIALOG],
  ['small take-away', smallTake, NO_DIALOG],
  ['menus', menus, []],
  ['maths hint stages and pad keys', mathsTools, []],
  ['bear picks to summary, Next game, Stop', picksSummary, []],
  ['bear picks all', picksAll, [3, 7, 11, 15, 19, 23].map((i) => `leave ${i} :: no leave button`)],
  ['bear path demo reduced', reduced(logic(1, true)), []],
  ['patterns demo reduced', reduced(logic(3, true)), NO_DIALOG],
];

test.each(flows)('%s: base and head identical', async (_n, flow, expectedErrors) => {
  await compare(flow, expectedErrors);
});
