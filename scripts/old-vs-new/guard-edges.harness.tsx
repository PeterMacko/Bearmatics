// Old-vs-new jsdom harness, part 2: the tap guards of single screens at the edges of their
// windows (599/600/601 ms after the screen or step appeared, 299/301 ms between Pexeso cards),
// for pointer taps (detail 1), double-tap repeats (detail 2) and keyboard clicks (detail 0).
// Base and working-tree components get the same props and steps; after each step the page,
// the focused element and every callback call must be the same. Run: scripts/old-vs-new/run.mjs.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createRef, type ReactElement } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as nProfile from '../../src/account/windows/GrownUpWindow';
import * as oProfile from '../../.old-vs-new/base/src/account/ProfileWindows';
import * as nFull from '../../src/account/BearFullScreen';
import * as oFull from '../../.old-vs-new/base/src/account/BearFullScreen';
import nCourseChoice from '../../src/CourseChoice';
import oCourseChoice from '../../.old-vs-new/base/src/CourseChoice';
import nHintDialog from '../../src/HintDialog';
import oHintDialog from '../../.old-vs-new/base/src/HintDialog';
import * as nI18n from '../../src/i18n';
import * as oI18n from '../../.old-vs-new/base/src/i18n';
import nPexesoView from '../../src/logic/PexesoView';
import oPexesoView from '../../.old-vs-new/base/src/logic/PexesoView';
import * as nPex from '../../src/logic/pexeso';
import * as oPex from '../../.old-vs-new/base/src/logic/pexeso';
import nStreakOffer from '../../src/progress/StreakOffer';
import oStreakOffer from '../../.old-vs-new/base/src/progress/StreakOffer';
import { appendStats, assertNoUnexpectedErrors, assertSameSteps } from './kit';

const SIDES = {
  base: {
    GrownUpWindow: oProfile.GrownUpWindow,
    BearFullScreen: oFull.BearFullScreen,
    CourseChoice: oCourseChoice,
    HintDialog: oHintDialog,
    PexesoView: oPexesoView,
    StreakOffer: oStreakOffer,
    copy: oI18n.copy,
    pexeso: oPex as unknown as typeof nPex,
  },
  head: {
    GrownUpWindow: nProfile.GrownUpWindow,
    BearFullScreen: nFull.BearFullScreen,
    CourseChoice: nCourseChoice,
    HintDialog: nHintDialog,
    PexesoView: nPexesoView,
    StreakOffer: nStreakOffer,
    copy: nI18n.copy,
    pexeso: nPex,
  },
};
type Side = (typeof SIDES)['head'];

let now = 1000;
let log: string[] = [];
let snaps: string[] = [];

const desc = (el: Element | null) =>
  el
    ? `${el.tagName}.${el.getAttribute('class') ?? ''}[${el.getAttribute('aria-label') ?? ''}](${(el.textContent ?? '').slice(0, 40)})`
    : 'null';
const norm = (html: string) => {
  const ids = new Map<string, string>();
  return html.replace(/(«r[0-9a-z]+»|:r[0-9a-z]+:|_r_[0-9a-z]+_)/g, (m) => {
    if (!ids.has(m)) ids.set(m, `ID${ids.size}`);
    return ids.get(m)!;
  });
};
const arg = (a: unknown) =>
  a instanceof Element
    ? desc(a)
    : a && typeof a === 'object' && 'nativeEvent' in a
      ? `event(${(a as unknown as { type: string }).type})`
      : JSON.stringify(a);
/** A callback prop that only records its calls. */
const spy =
  (name: string) =>
  (...args: unknown[]) =>
    void log.push(`${name}(${args.map(arg).join(', ')})`);
/** Moves performance.now and the fake timers on by `ms`. */
const wait = (ms: number) => {
  now += ms;
  vi.advanceTimersByTime(ms);
};
const q = (sel: string) => {
  const el = document.querySelector<HTMLElement>(sel);
  if (!el) throw new Error(`no ${sel}`);
  return el;
};
const click = (sel: string, detail: number) => fireEvent.click(q(sel), { detail });
const shadeTap = (sel: string, detail = 1) => {
  const shade = q(sel);
  fireEvent.pointerDown(shade);
  fireEvent.pointerUp(shade);
  fireEvent.click(shade, { detail });
};

async function step(label: string, fn: () => unknown) {
  try {
    await act(async () => {
      await fn();
    });
  } catch (e) {
    log.push(`ERR ${(e as Error).message.split('\n')[0]}`);
  }
  snaps.push(
    `${label}\n${norm(document.body.innerHTML)}\nACTIVE ${norm(desc(document.activeElement))}\n${log.join('\n')}`,
  );
  log = [];
}

type Flow = (side: Side) => Promise<void>;
async function run(side: Side, flow: Flow) {
  snaps = [];
  log = [];
  now = 1000;
  await flow(side);
  cleanup();
  return snaps;
}
async function compare(flow: Flow) {
  const before = await run(SIDES.base, flow);
  const after = await run(SIDES.head, flow);
  assertSameSteps(before, after);
  assertNoUnexpectedErrors(after);
  const errs = after.filter((s) => s.includes('\nERR ')).length;
  const calls = after
    .join('\n')
    .split('\n')
    .filter((l) => /^on[A-Z]\w*\(/.test(l)).length;
  appendStats(`steps=${after.length} errSteps=${errs} callbackCalls=${calls}`, [], after);
  expect(after.length).toBeGreaterThan(3);
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1_700_000_000_000 });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
  const focus = HTMLElement.prototype.focus;
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (
    this: HTMLElement,
    options?: FocusOptions,
  ) {
    log.push(`focus ${desc(this)} ${JSON.stringify(options)}`);
    return focus.call(this, options);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Renders, then for each detail: a click at 599, 600 and 601 ms after the screen appeared. */
const edges =
  (show: (side: Side) => ReactElement, target: string): Flow =>
  async (side) => {
    for (const detail of [0, 1, 2]) {
      for (const at of [599, 600, 601]) {
        now = 1000;
        await step(`render ${detail} ${at}`, () => {
          render(show(side));
        });
        await step(`click ${detail} at ${at}`, () => {
          wait(at);
          click(target, detail);
        });
        cleanup();
      }
    }
  };

const streakOffer = (side: Side) => (
  <side.StreakOffer
    t={side.copy.en.points}
    offer={{ streak: 3, missed: 1, cost: 10 }}
    points={100}
    onAnswered={spy('onAnswered')}
    onClose={spy('onClose')}
    onWarm={spy('onWarm')}
  />
);
const grownUp = (side: Side) => (
  <side.GrownUpWindow
    t={side.copy.en.account}
    kind="sign-out"
    random={() => 0}
    triggerRef={createRef()}
    onClose={spy('onClose')}
    onSignedOut={spy('onSignedOut')}
  />
);
const courseChoice = (side: Side) => (
  <side.CourseChoice
    t={side.copy.en}
    headingRef={createRef()}
    onChoose={spy('onChoose')}
    onBearPicks={spy('onBearPicks')}
    settleSince={1000}
    signedOut={false}
    signedIn={false}
  />
);
const pexesoView = (side: Side) => {
  const { gameFromCards, PEXESO_PICTURES } = side.pexeso;
  return (
    <side.PexesoView
      t={side.copy.en}
      level={6}
      game={gameFromCards([...PEXESO_PICTURES.slice(0, 6), ...PEXESO_PICTURES.slice(0, 6)])}
      signedIn={false}
      headingRef={createRef()}
      helpRef={createRef()}
      helpOpen={false}
      onTap={spy('onTap')}
      onHelp={spy('onHelp')}
    />
  );
};
const hintDialog = (side: Side) => (
  <side.HintDialog
    title="Help"
    closeLabel="Close"
    titleId="pexeso-help-title"
    closeOnShade
    settleMs={600}
    onClose={spy('onClose')}
    triggerRef={createRef()}
  >
    <p>text</p>
  </side.HintDialog>
);
const bearFull = (side: Side) => (
  <side.BearFullScreen
    look={{ fur: 'brown', eyes: 'dark', ears: 'round', hat: 'none' } as never}
    label="Bear"
    closeLabel="Close"
    triggerRef={createRef()}
    onClose={spy('onClose')}
  />
);

/** The Streak offer's later steps: each step restarts the settle time. */
const streakSteps: Flow = async (side) => {
  await step('render', () => {
    render(streakOffer(side));
  });
  const unlock = '.streak-offer-actions .primary';
  for (const [label, at, detail] of [
    ['offer 599 key', 599, 0],
    ['offer 601 key', 2, 0],
    ['confirm 300 tap', 300, 1],
    ['confirm 599 dbl', 299, 2],
    ['confirm 601 tap', 2, 1],
    ['error 599 tap', 599, 1],
    ['error 601 tap', 2, 1],
    ['later', 700, 0],
  ] as const)
    await step(label, async () => {
      wait(at);
      click(unlock, detail);
      await Promise.resolve();
    });
  await step('settled', () => wait(1000));
};

/** Pexeso cards: 300 ms between accepted taps, keyboard included. */
const pexesoGap: Flow = async (side) => {
  await step('render', () => {
    render(pexesoView(side));
  });
  const card = (i: number) => document.querySelectorAll<HTMLElement>('.pexeso-board button')[i];
  for (const [label, at, i, detail] of [
    ['key at once', 0, 0, 0],
    ['key 299', 299, 1, 0],
    ['key 301', 2, 2, 0],
    ['tap 601 since shown', 300, 3, 1],
    ['tap 299 later', 299, 4, 1],
    ['tap 301 later', 2, 5, 1],
    ['dbl', 400, 6, 2],
  ] as const)
    await step(label, () => {
      wait(at);
      fireEvent.click(card(i), { detail });
    });
};

/** Shade and close button of dialogs with a settle time (useShadeClose). */
const shadeEdges =
  (show: (side: Side) => ReactElement, shade: string, closeButton: string): Flow =>
  async (side) => {
    for (const at of [599, 600, 601]) {
      for (const how of ['shade', 'button', 'button key', 'shade dbl']) {
        now = 1000;
        await step(`render ${how} ${at}`, () => {
          render(show(side));
        });
        await step(`${how} at ${at}`, () => {
          wait(at);
          if (how === 'shade') shadeTap(shade);
          else if (how === 'shade dbl') shadeTap(shade, 2);
          else click(closeButton, how === 'button key' ? 0 : 1);
        });
        await step(`after ${how} ${at}`, () => wait(700));
        cleanup();
      }
    }
  };

test.each([
  ['streak offer edges', edges(streakOffer, '.streak-offer-actions .primary')],
  ['streak offer steps', streakSteps],
  ['grown-up window edges', edges(grownUp, 'button[type="submit"]')],
  ['course choice edges', edges(courseChoice, '.course-math')],
  ['pexeso card edges', edges(pexesoView, '.pexeso-board button')],
  ['pexeso card gap', pexesoGap],
  ['hint dialog edges', shadeEdges(hintDialog, '.hint-backdrop', '.dialog-close')],
  ['full-screen bear edges', shadeEdges(bearFull, '.bear-full', '.bear-full button')],
] as const)('%s: base and head identical', async (_name, flow) => {
  await compare(flow);
});
