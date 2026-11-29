// Old-vs-new jsdom harness, part 4 (SCRUM-335 W3c, RF-10): the base revision's useLessonPoints
// and the working tree's run the same scripted lessons against the same fake server (fetch),
// with fake timers. After every step it compares every request (method, path, body, in order),
// the hook's returned values (and `nextMultiplier`), the badge chimes and localStorage.
// Run: node scripts/old-vs-new/run.mjs.
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Account } from '../../src/account/api';
import { useLessonPoints as newHook } from '../../src/progress/useLessonPoints';
import { useLessonPoints as oldHook } from '../../.old-vs-new/base/src/progress/useLessonPoints';
import { appendStats, assertNoUnexpectedErrors, assertSameSteps } from './kit';

const KID: Account = {
  kind: 'password',
  username: 'kid',
  nickname: 'Cub',
  look: { fur: 0, background: 0, head: 3, neck: 0, eyes: 0 },
  email: null,
  leaderboard: true,
};
const GOOGLE: Account = { ...KID, kind: 'google', username: null, nickname: 'Fox' };
const MATHS = { course: 'math', level: 4 } as const;
const PICKS = { course: 'logic', level: 6, bearPicks: true } as const;

type Reply = { status: number; body: unknown } | 'offline' | 'hold';
let replies: Record<string, Reply[]> = {};
let held: (() => void)[] = [];
let log: string[] = [];
let snaps: string[] = [];
let reduced = false;

const progress = (points: number, day?: string) => ({
  points,
  streak: 3,
  frozen: false,
  today: true,
  ...(day && { day }),
});
const json = (body: unknown, status = 200) => ({ status, body });

function fakeFetch(path: string, init: RequestInit) {
  log.push(`fetch ${init.method} ${path} ${init.body ?? ''}`);
  const key = `${init.method} ${path}`;
  const reply = replies[key]?.shift() ?? json({ error: 'not_found' }, 404);
  const respond = (r: Exclude<Reply, 'hold'>) =>
    r === 'offline'
      ? Promise.reject(new TypeError('offline'))
      : Promise.resolve(
          new Response(JSON.stringify(r.body), {
            status: r.status,
            headers: { 'content-type': 'application/json' },
          }),
        );
  if (reply !== 'hold') return respond(reply);
  return new Promise<Response>((resolve) => {
    held.push(() => resolve(respond(replies[`${key} held`]?.shift() ?? json({}, 500))));
  });
}

type Props = { account: Account | null; accountKnown: boolean; finishedFirstTry: number | null };
type Hook = typeof newHook;
type Api = ReturnType<Hook>;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-11-29T10:00:00Z') });
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('reduce'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Script = (
  rerender: (p: Partial<Props>) => void,
  hook: () => Api,
  step: (label: string, fn: () => unknown) => Promise<void>,
) => Promise<void>;

async function run(useHook: Hook, initial: Props, setReplies: () => void, script: Script) {
  log = [];
  snaps = [];
  held = [];
  localStorage.clear();
  vi.setSystemTime(new Date('2026-11-29T10:00:00Z'));
  setReplies();
  let props = initial;
  const playBadge = () => log.push(`badge chime at ${Date.now()}`);
  const { result, rerender, unmount } = renderHook((p: Props) => useHook({ ...p, playBadge }), {
    initialProps: props,
  });
  const snap = (label: string) => {
    const r = result.current;
    const values = {
      points: r.points,
      streak: r.streak,
      streakAtStart: r.streakAtStart.current,
      offer: r.offer,
      offerOpen: r.offerOpen,
      warming: r.warming,
      lessonSave: r.lessonSave,
      newBadge: r.newBadge,
      shownFrame: r.shownFrame,
      next: [r.nextMultiplier(MATHS), r.nextMultiplier(PICKS)],
      storage: Object.entries(localStorage),
    };
    snaps.push(`${label}\n${JSON.stringify(values)}\n${log.join('\n')}`);
    log = [];
  };
  const step = async (label: string, fn: () => unknown) => {
    try {
      await act(async () => {
        await fn();
        await vi.advanceTimersByTimeAsync(0);
      });
    } catch (e) {
      log.push(`ERR ${(e as Error).message.split('\n')[0]}`);
    }
    snap(label);
  };
  await step('render', () => {});
  await script(
    (p) => {
      props = { ...props, ...p };
      rerender(props);
    },
    () => result.current,
    step,
  );
  await step('unmount', () => unmount());
  await step('after unmount', () => vi.advanceTimersByTimeAsync(5000));
  return snaps;
}

/** Runs the clock in 100 ms steps (each a snapshot) for `ms`. */
const ticks = async (step: Parameters<Script>[2], label: string, ms: number) => {
  for (let t = 100; t <= ms; t += 100)
    await step(`${label} +${t}`, () => vi.advanceTimersByTimeAsync(100));
};

const finishAt = (points: number, added: number, offer: unknown = null, day?: string) =>
  json({ ...progress(points, day), added, offer });
const OFFER = { kind: 'unlock', cost: 10, streak: 4 };

const cases: [string, Props, () => void, Script][] = [
  [
    'signed in: start, save with an offer and a new badge, next multipliers, warm-up',
    { account: KID, accountKnown: true, finishedFirstTry: null },
    () => {
      replies = {
        'GET /api/progress': [json(progress(40, '2026-11-29'))],
        'POST /api/progress/lessons': [json({ lessonId: 'L1' }), json({ lessonId: 'L2' })],
        'POST /api/progress/lessons/finish': [finishAt(160, 120, OFFER), finishAt(170, 10)],
      };
    },
    async (rerender, hook, step) => {
      await step('begin', () => hook().beginLesson(5, MATHS));
      await step('finish', () => rerender({ finishedFirstTry: 4 }));
      await ticks(step, 'summary', 6000);
      await step('close offer', () => hook().closeOffer());
      await step('warm', () => hook().setWarming(true));
      await ticks(step, 'warm', 1800);
      await step('end', () => hook().endLesson());
      await step('reset', () => rerender({ finishedFirstTry: null }));
      await step('begin 2', () => hook().beginLesson(5, MATHS));
      await step('finish 2', () => rerender({ finishedFirstTry: 9 }));
      await ticks(step, 'summary 2', 3000);
    },
  ],
  [
    'account unknown at Start, then signed in; Bear picks place',
    { account: null, accountKnown: false, finishedFirstTry: null },
    () => {
      replies = {
        'GET /api/progress': [json(progress(5))],
        'POST /api/progress/lessons': [json({ lessonId: 'L9' })],
        'POST /api/progress/lessons/finish': [finishAt(14, 9)],
      };
    },
    async (rerender, hook, step) => {
      await step('begin', () => hook().beginLesson(10, PICKS));
      await step('known', () => rerender({ account: GOOGLE, accountKnown: true }));
      await step('finish', () => rerender({ finishedFirstTry: 7 }));
      await ticks(step, 'summary', 3000);
    },
  ],
  [
    'account unknown at Start, then signed out: nothing is sent',
    { account: null, accountKnown: false, finishedFirstTry: null },
    () => {
      replies = {};
    },
    async (rerender, hook, step) => {
      await step('begin', () => hook().beginLesson(5, MATHS));
      await step('finish early', () => rerender({ finishedFirstTry: 5 }));
      await step('known', () => rerender({ accountKnown: true }));
      await ticks(step, 'summary', 1000);
      await step('retry', () => hook().saveLesson(5));
    },
  ],
  [
    'lost answers: no ID at Start, finish offline, retry finds it already counted',
    { account: KID, accountKnown: true, finishedFirstTry: null },
    () => {
      replies = {
        'GET /api/progress': ['offline'],
        'POST /api/progress/lessons': ['offline', json({ lessonId: 'L3' })],
        'POST /api/progress/lessons/finish': ['offline', finishAt(60, 0)],
      };
    },
    async (rerender, hook, step) => {
      await step('begin', () => hook().beginLesson(5, MATHS));
      await step('finish', () => rerender({ finishedFirstTry: 3 }));
      await ticks(step, 'failed', 500);
      await step('retry', () => hook().saveLesson(3));
      await ticks(step, 'saved', 3000);
    },
  ],
  [
    'leaving while the save is on its way; server error; signed out after',
    { account: KID, accountKnown: true, finishedFirstTry: null },
    () => {
      replies = {
        'GET /api/progress': [json(progress(20))],
        'POST /api/progress/lessons': [json({ lessonId: 'L4' }), json({ lessonId: 'L5' })],
        'POST /api/progress/lessons/finish': ['hold', json({ error: 'server_error' }, 500)],
        'POST /api/progress/lessons/finish held': [finishAt(30, 10, OFFER)],
      };
    },
    async (rerender, hook, step) => {
      await step('begin', () => hook().beginLesson(5, MATHS));
      await step('finish', () => rerender({ finishedFirstTry: 5 }));
      await step('leave', () => hook().endLesson());
      await step('answer', () => held.shift()?.());
      await ticks(step, 'after', 1500);
      await step('reset', () => rerender({ finishedFirstTry: null }));
      await step('begin 2', () => hook().beginLesson(5, PICKS));
      await step('finish 2', () => rerender({ finishedFirstTry: 2 }));
      await ticks(step, 'error', 500);
      await step('sign out', () => rerender({ account: null }));
      await step('begin 3', () => hook().beginLesson(5, MATHS));
    },
  ],
];

test.each(
  cases.flatMap(([name, ...rest]) => [
    [`${name} (reduced motion false)`, ...rest, false] as const,
    [`${name} (reduced motion true)`, ...rest, true] as const,
  ]),
)('%s: base and head identical', async (_name, initial, setReplies, script, reduce) => {
  reduced = reduce;
  const before = await run(oldHook, initial, setReplies, script);
  const after = await run(newHook, initial, setReplies, script);
  assertSameSteps(before, after);
  assertNoUnexpectedErrors(after);
  const requests = after.join('\n').split('\nfetch ').length - 1;
  const chimes = after.join('\n').split('badge chime').length - 1;
  appendStats(`steps=${after.length} requests=${requests} chimes=${chimes}`, [], after);
});
