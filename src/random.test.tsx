import { expect, test } from 'vitest';
import { pickOne, randomIndex, shuffled } from '../shared/random';

// SCRUM-335 W2c: the shared random helpers at the edges of an rng's range. An rng of exactly 1
// (allowed by some seeded sources, never by Math.random) must stay in range, and every pick uses
// exactly one rng() value.

/** An rng that always returns `value` and counts its calls. */
function fixed(value: number) {
  const rng = () => {
    rng.calls++;
    return value;
  };
  rng.calls = 0;
  return rng;
}

test.each([
  // [rng value, index below 4]
  [0, 0],
  [0.25, 1],
  [0.5, 2],
  [0.999, 3],
  [1, 3],
] as const)('rng %s: index %s of 4, one rng() value per pick', (value, index) => {
  const rng = fixed(value);
  expect(randomIndex(4, rng)).toBe(index);
  expect(pickOne(['a', 'b', 'c', 'd'], rng)).toBe('abcd'[index]);
  expect(rng.calls).toBe(2);
  // Fisher-Yates: one rng() value per position after the first, every item kept once.
  const order = shuffled(['a', 'b', 'c', 'd'] as const, rng);
  expect([...order].sort()).toEqual(['a', 'b', 'c', 'd']);
  expect(rng.calls).toBe(5);
});
