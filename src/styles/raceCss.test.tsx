import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// SCRUM-449 (Dev's review 5a): on the frozen race board the solved trail is one unbroken line:
// a keyboard-focused square is not raised over it (the one-player rule raises it to z-index 3).

// A variable path: Vite rewrites `new URL('literal', import.meta.url)` into an asset URL.
const file = 'race.css';
const css = readFileSync(new URL(file, import.meta.url), 'utf8');

describe('race board CSS', () => {
  test('a focused square of the finished board stays under the solved line', () => {
    expect(css).toMatch(
      /\n\.race-practice\[data-finished\] \.trail-square:focus-visible \{\n {2}z-index: auto;\n\}/,
    );
  });
});
