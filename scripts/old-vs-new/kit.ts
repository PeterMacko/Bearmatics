// Shared by the harness files: the step comparison, and one stats line per test in
// .old-vs-new/stats.txt (with OLD_VS_NEW_DUMP=1 also every head step in dump-<test>.txt).
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';

// run.mjs starts vitest in the repository root.
const OUT = join(process.cwd(), '.old-vs-new');

export function appendStats(line: string, notes: string[], steps: string[]) {
  const name = expect.getState().currentTestName ?? 'unknown';
  appendFileSync(
    join(OUT, 'stats.txt'),
    `${name}: ${line}\n${notes.map((n) => `  ${n}\n`).join('')}`,
  );
  if (process.env.OLD_VS_NEW_DUMP)
    writeFileSync(join(OUT, `dump-${name.replace(/\W+/g, '_')}.txt`), steps.join('\n=====\n'));
}

/**
 * Intended markup changes (run.mjs `--replace 'FROM=>TO'`, like the equivalence tool's
 * `--dom-replace`): FROM is replaced by TO in the base snapshots before comparing; the count goes
 * into stats.txt, so a replacement that never matched shows as 0.
 */
const REPLACE: [string, string][] = JSON.parse(process.env.OLD_VS_NEW_REPLACE ?? '[]');

/** Throws at the first step whose snapshot differs, with the differing lines around the change. */
export function assertSameSteps(base: string[], after: string[]) {
  let replaced = 0;
  const before = base.map((snap) =>
    REPLACE.reduce((text, [from, to]) => {
      const parts = text.split(from);
      replaced += parts.length - 1;
      return parts.join(to);
    }, snap),
  );
  if (REPLACE.length) {
    const name = expect.getState().currentTestName ?? 'unknown';
    appendFileSync(join(OUT, 'stats.txt'), `${name}: replaced ${replaced}\n`);
  }
  for (let i = 0; i < Math.max(before.length, after.length); i++) {
    if (before[i] === after[i]) continue;
    const a = (before[i] ?? '').split('\n');
    const b = (after[i] ?? '').split('\n');
    const lines = [];
    for (let j = 0; j < Math.max(a.length, b.length); j++) {
      if (a[j] === b[j]) continue;
      const x = a[j] ?? '';
      const y = b[j] ?? '';
      let k = 0;
      while (k < x.length && x[k] === y[k]) k++;
      const around = (text: string) => text.slice(Math.max(0, k - 200), k + 200);
      lines.push(`AT ${k}: - ${around(x)}\n+ ${around(y)}`);
    }
    throw new Error(`step ${i} "${a[0]}" differs:\n${lines.slice(0, 6).join('\n')}`);
  }
}

/**
 * A step that throws (its snapshot has an `ERR` line) fails the run, even when base and head
 * throw alike: a flow that silently stops doing what it says proves nothing. `expected` lists
 * the labels of steps that may throw.
 */
export function assertNoUnexpectedErrors(steps: string[], expected: readonly string[] = []) {
  const thrown = steps
    .filter((s) => s.includes('\nERR '))
    .map((s) => ({
      label: s.split('\n')[0],
      error: s.split('\n').find((l) => l.startsWith('ERR ')),
    }))
    .filter(({ label }) => !expected.includes(label));
  if (thrown.length)
    throw new Error(`steps threw:\n${thrown.map((t) => `  ${t.label} :: ${t.error}`).join('\n')}`);
}
