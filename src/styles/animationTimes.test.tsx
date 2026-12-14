import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { DEMO_MS } from '../lesson/PictureDemo';
import { BALLOON_FADE_MS } from '../logic/useIdleBalloon';
import { TRAIL_SOLVED_MS } from '../logic/useTrailLesson';
import { BEAR_REACTION_MS, BEAR_TAP_MS } from '../useBearTap';
import { FLASH_MS } from '../wordsearch/WordSearchView';

// SCRUM-335 RF-19: animation times live in TypeScript (timers) and in CSS (the animation).
// CSS cannot read a TS constant without a new style attribute in the markup, so this test keeps
// each CSS copy equal to its constant: change one, and it fails until the other follows.

// Beside this test file, whatever the working directory of the run.
const css = (file: string) =>
  readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The value of `property` in the first top-level rule written exactly as `selector`. */
function declaration(file: string, selector: string, property: string): string {
  const text = css(file);
  // Prettier writes every rule as `selector {` on its own line.
  const at = text.indexOf(`\n${selector} {`);
  if (at < 0) throw new Error(`${selector} not found in ${file}`);
  const body = text.slice(text.indexOf('{', at) + 1, text.indexOf('}', at));
  const line = body.split(';').find((part) => part.trim().startsWith(`${property}:`));
  if (!line) throw new Error(`${property} not found in ${selector} (${file})`);
  return line.slice(line.indexOf(':') + 1).trim();
}

/** The first time in a value ('demo 3.2s ease' -> 3200), in ms. */
function ms(value: string): number {
  const time = value.match(/(^|\s)(\d*\.?\d+)(ms|s)(\s|$)/);
  if (!time) throw new Error(`no time in "${value}"`);
  return Math.round(Number(time[2]) * (time[3] === 's' ? 1000 : 1));
}

const animation = (file: string, selector: string) => ms(declaration(file, selector, 'animation'));

describe('DEMO_MS (the moving demo timer) = the demo animations', () => {
  test.each([
    ['logic-demo.css', '.logic-demo-moving .demo-finger'],
    ['logic-demo.css', '.logic-demo-moving .demo-slot-arrow'],
    ['logic-demo.css', '.logic-demo-moving .demo-go'],
    ['logic-demo.css', '.logic-demo-moving .demo-bear'],
    ['patterns.css', '.pattern-demo-moving .pattern-demo-finger'],
    ['patterns.css', '.pattern-demo-moving .pattern-demo-mover'],
    ['patterns.css', '.pattern-demo-moving .pattern-demo-question'],
    ['patterns.css', '.pattern-demo-moving .pattern-demo-choice[data-right]'],
  ])('%s %s', (file, selector) => {
    expect(animation(file, selector)).toBe(DEMO_MS);
  });
});

test('FLASH_MS (Word search wrong pair) = the flash animation', () => {
  expect(animation('wordsearch.css', '.ws-cell[data-flash]')).toBe(FLASH_MS);
});

test('BALLOON_FADE_MS (Logic "?" balloon) = its pop-in animation and its fade transition', () => {
  expect(animation('logic.css', '.logic-balloon')).toBe(BALLOON_FADE_MS);
  expect(ms(declaration('logic.css', '.logic-balloon', 'transition'))).toBe(BALLOON_FADE_MS);
});

test('BEAR_REACTION_MS = the cheer, and the wave and think end within it', () => {
  expect(animation('bear-moods.css', '.bear-happy .bear-character')).toBe(BEAR_REACTION_MS);
  expect(animation('bear-moods.css', '.bear-happy .bear-arm-right')).toBeLessThanOrEqual(
    BEAR_REACTION_MS,
  );
  expect(animation('bear-moods.css', '.bear-sad .bear-character')).toBeLessThanOrEqual(
    BEAR_REACTION_MS,
  );
});

test('the bear tap hop (1 s) ends within BEAR_TAP_MS', () => {
  expect(animation('bear-moods.css', '.bear[data-tap-hop] .bear-hop')).toBe(1000);
  expect(BEAR_TAP_MS).toBeGreaterThanOrEqual(1000);
});

// SCRUM-417 review I5: Number trail's timed animations.
describe('Number trail', () => {
  test.each([
    ['number-trail.css', '.trail-demo-moving .trail-demo-line'],
    ['number-trail.css', '.trail-demo-moving .trail-demo-finger'],
  ])('DEMO_MS = %s %s', (file, selector) => {
    expect(animation(file, selector)).toBe(DEMO_MS);
  });
  test('BALLOON_FADE_MS = the "?" balloon pop-in and fade-out', () => {
    expect(animation('number-trail.css', '.trail-balloon')).toBe(BALLOON_FADE_MS);
    expect(animation('number-trail.css', ".trail-balloon[data-phase='fading']")).toBe(
      BALLOON_FADE_MS,
    );
  });
  test('the solved glow (duration × count) ends exactly at TRAIL_SOLVED_MS (the summary)', () => {
    const value = declaration(
      'number-trail.css',
      '.trail-board[data-solved] .trail-line',
      'animation',
    );
    const count = Number(value.match(/\s(\d+)(\s|$)/)?.[1]);
    expect(ms(value) * count).toBe(TRAIL_SOLVED_MS);
  });
});

test('the reader finds times and refuses unknown rules', () => {
  expect(ms('x 0.65s ease-in-out')).toBe(650);
  expect(ms('x 300ms ease')).toBe(300);
  expect(() => declaration('logic.css', '.no-such-rule', 'animation')).toThrow();
});
