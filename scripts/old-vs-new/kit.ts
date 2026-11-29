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

/** Throws at the first step whose snapshot differs, with the differing lines around the change. */
export function assertSameSteps(before: string[], after: string[]) {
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
 * A step that throws (its snapshot has an `ERR` line; a lookup that finds nothing throws too)
 * fails the run, even when base and head throw alike: a flow that silently stops doing what it
 * says proves nothing. `expected` lists the labels of the steps that must throw; one of them that
 * no longer throws fails the run as well, so the list cannot go stale.
 */
export function assertNoUnexpectedErrors(steps: string[], expected: readonly string[] = []) {
  const all = steps
    .filter((s) => s.includes('\nERR '))
    .map((s) => ({
      label: s.split('\n')[0],
      error: s.split('\n').find((l) => l.startsWith('ERR ')),
    }));
  const thrown = all.filter(({ label }) => !expected.includes(label));
  if (thrown.length)
    throw new Error(`steps threw:\n${thrown.map((t) => `  ${t.label} :: ${t.error}`).join('\n')}`);
  const quiet = expected.filter((label) => !all.some((t) => t.label === label));
  if (quiet.length) throw new Error(`expected to throw but did not: ${quiet.join(', ')}`);
}
