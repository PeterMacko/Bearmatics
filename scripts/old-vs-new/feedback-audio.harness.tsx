// Old-vs-new jsdom harness, part 6 (SCRUM-335 W3c, RF-25): the base revision's
// useFeedbackAudio and the working tree's get the same feedback/attempt/done changes, Mute
// toggles, sound activations and play calls, with FeedbackAudio stubbed (a play may fail). After
// every step it compares the returned flags and every FeedbackAudio call. Also the points
// animation frames (named timings in progress/animation.ts) for many totals.
// Run: node scripts/old-vs-new/run.mjs.
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { FeedbackAudio as NewAudio } from '../../src/audio';
import { FeedbackAudio as OldAudio } from '../../.old-vs-new/base/src/audio';
import { pointsFrames as newFrames } from '../../src/progress/animation';
import { pointsFrames as oldFrames } from '../../.old-vs-new/base/src/progress/animation';
import type { Feedback } from '../../src/session';
import { useFeedbackAudio as newHook } from '../../src/useFeedbackAudio';
import { useFeedbackAudio as oldHook } from '../../.old-vs-new/base/src/useFeedbackAudio';
import { appendStats, assertNoUnexpectedErrors, assertSameSteps } from './kit';

let log: string[] = [];
let snaps: string[] = [];
let failPlays = new Set<string>();
let allow = true;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type Props = { feedback: Feedback | undefined; attempts: number | undefined; done: boolean };
type Hook = typeof newHook;

async function run(useHook: Hook, Audio: typeof NewAudio) {
  log = [];
  snaps = [];
  failPlays = new Set();
  allow = true;
  vi.spyOn(Audio.prototype, 'setEnabled').mockImplementation(async (value: boolean) => {
    log.push(`setEnabled ${value}`);
    return value && allow;
  });
  vi.spyOn(Audio.prototype, 'play').mockImplementation((cue: string) => {
    log.push(`play ${cue}`);
    return !failPlays.has(cue);
  });
  vi.spyOn(Audio.prototype, 'dispose').mockImplementation(() => log.push('dispose'));
  let props: Props = { feedback: 'ready', attempts: 0, done: false };
  const { result, rerender, unmount } = renderHook(
    (p: Props) => useHook(p.feedback, p.attempts, p.done),
    {
      initialProps: props,
    },
  );
  const step = async (label: string, fn: () => unknown) => {
    try {
      await act(async () => {
        await fn();
      });
    } catch (e) {
      log.push(`ERR ${(e as Error).message.split('\n')[0]}`);
    }
    const r = result.current;
    const flags = [r.soundEnabled, r.soundReady, r.soundBusy, r.audioUnavailable];
    snaps.push(`${label}\n${JSON.stringify(flags)}\n${log.join('\n')}`);
    log = [];
  };
  const set = (p: Partial<Props>) => () => {
    props = { ...props, ...p };
    rerender(props);
  };
  const plays = () => {
    // Since SCRUM-335 W3b one play(cue) instead of playBadge/playPop/playStep/playFlip.
    const r = result.current as unknown as Record<string, ((cue?: string) => void) | undefined>;
    for (const cue of ['badge', 'pop', 'step', 'flip'])
      if (r.play) r.play(cue);
      else r[`play${cue[0].toUpperCase()}${cue.slice(1)}`]!();
    r.playGrowl!();
  };
  await step('render', () => {});
  await step('plays before sound is allowed', plays);
  await step('wrong before sound', set({ feedback: 'incorrect', attempts: 1 }));
  await step('activate', () => result.current.activateSound());
  await step('activate again', () => result.current.activateSound());
  await step('plays', plays);
  await step('right', set({ feedback: 'correct', attempts: 2 }));
  await step('same again', set({ feedback: 'correct', attempts: 2 }));
  await step('ready', set({ feedback: 'ready' }));
  await step('right again', set({ feedback: 'correct', attempts: 2 }));
  await step('done', set({ done: true }));
  await step('done stays', set({ done: true, attempts: 3 }));
  await step('mute', () => result.current.toggleSound());
  await step('plays muted', plays);
  await step('wrong muted', set({ feedback: 'incorrect', attempts: 4 }));
  await step('unmute', () => result.current.toggleSound());
  await step('new session', () => result.current.resetForNewSession());
  await step('not done', set({ done: false, feedback: 'ready' }));
  failPlays = new Set(['incorrect']);
  await step('wrong fails', set({ feedback: 'incorrect', attempts: 5 }));
  await step('plays after failure', plays);
  await step('growl activates', () => result.current.playGrowl());
  failPlays = new Set(['complete']);
  await step('done fails', set({ done: true }));
  allow = false;
  await step('blocked growl', () => result.current.playGrowl());
  await step('mute while blocked', () => result.current.toggleSound());
  await step('unmute blocked', () => result.current.toggleSound());
  allow = true;
  await step('mute pending', () => {
    void result.current.activateSound();
    result.current.toggleSound();
  });
  await step('unmount', () => unmount());
  return snaps;
}

test('feedback sounds: base and head identical', async () => {
  const before = await run(oldHook, OldAudio as unknown as typeof NewAudio);
  const after = await run(newHook, NewAudio);
  assertSameSteps(before, after);
  assertNoUnexpectedErrors(after);
  const calls = after.join('\n').split('\nplay ').length - 1;
  appendStats(`steps=${after.length} plays=${calls}`, [], after);
});

test('points animation frames: base and head identical', () => {
  let compared = 0;
  for (let before = 0; before <= 260; before += 7)
    for (let after = 0; after <= 520; after += 3) {
      expect(newFrames(before, after), `${before} -> ${after}`).toEqual(oldFrames(before, after));
      compared++;
    }
  appendStats(`${compared} totals compared`, [], []);
});
