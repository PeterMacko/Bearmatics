// Shared by the harness files: the step comparison, and one stats line per test in
// .old-vs-new/stats.txt (with OLD_VS_NEW_DUMP=1 also every head step in dump-<test>.txt).
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from '@testing-library/react';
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

/** One element in a few words: tag, class, aria-label and the start of its text. */
export const desc = (el: Element | null) =>
  el
    ? `${el.tagName}.${el.getAttribute('class') ?? ''}[${el.getAttribute('aria-label') ?? ''}](${(el.textContent ?? '').slice(0, 40)})`
    : 'null';

/** React's useId ids renumbered from the first one seen (each build counts from its own). */
export function norm(html: string) {
  const ids = new Map<string, string>();
  return html.replace(/(«r[0-9a-z]+»|:r[0-9a-z]+:|_r_[0-9a-z]+_)/g, (m) => {
    if (!ids.has(m)) ids.set(m, `ID${ids.size}`);
    return ids.get(m)!;
  });
}

/**
 * Runs one step inside act(); a throwing step logs an `ERR` line into `log` instead. Then the
 * page snapshot: the label, the page HTML, the focused element and the step's log lines.
 */
export async function pageStep(label: string, fn: () => unknown, log: string[]) {
  try {
    await act(async () => {
      await fn();
    });
  } catch (e) {
    log.push(`ERR ${(e as Error).message.split('\n')[0]}`);
  }
  return `${label}\n${norm(document.body.innerHTML)}\nACTIVE ${norm(desc(document.activeElement))}\n${log.join('\n')}`;
}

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
 * A step that throws (its snapshot has an `ERR` line; a lookup that finds nothing throws too)
 * fails the run, even when base and head throw alike: a flow that silently stops doing what it
 * says proves nothing. `expected` lists the steps that must throw, as `label` or
 * `label :: message` (then the error must contain the message too, so a step that throws for
 * another reason still fails); one of them that no longer throws fails the run as well, so the
 * list cannot go stale.
 */
export function assertNoUnexpectedErrors(steps: string[], expected: readonly string[] = []) {
  const all = steps
    .filter((s) => s.includes('\nERR '))
    .map((s) => ({
      label: s.split('\n')[0],
      error: s.split('\n').find((l) => l.startsWith('ERR ')) ?? '',
    }));
  const matches = (entry: string, t: { label: string; error: string }) => {
    const [label, message] = entry.split(' :: ');
    return t.label === label && (message === undefined || t.error.includes(message));
  };
  const thrown = all.filter((t) => !expected.some((entry) => matches(entry, t)));
  if (thrown.length)
    throw new Error(`steps threw:\n${thrown.map((t) => `  ${t.label} :: ${t.error}`).join('\n')}`);
  const quiet = expected.filter((entry) => !all.some((t) => matches(entry, t)));
  if (quiet.length) throw new Error(`expected to throw but did not: ${quiet.join(', ')}`);
}
