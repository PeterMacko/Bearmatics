#!/usr/bin/env node
// Old-vs-new jsdom harness for behaviour-preserving refactors (developer check, not in CI):
//   node scripts/old-vs-new/run.mjs [--base <git ref>] [--replace 'FROM=>TO' ...] [vitest args,
//   e.g. a harness file or -t name]
// Extracts src/ and shared/ of the base revision (default: main) into .old-vs-new/base/, then
// runs scripts/old-vs-new/*.harness.tsx, which render the base and the working tree side by
// side with the same steps and fail on the first difference. Stats: .old-vs-new/stats.txt.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
let base = 'main';
const at = args.indexOf('--base');
if (at >= 0) [, base] = args.splice(at, 2);
// An intended markup change: FROM in the base snapshots reads as TO (repeatable; see kit.ts).
const replace = [];
for (let r = args.indexOf('--replace'); r >= 0; r = args.indexOf('--replace')) {
  const [, spec] = args.splice(r, 2);
  const split = spec.indexOf('=>');
  if (split < 1) throw new Error(`--replace expects FROM=>TO, got ${spec}`);
  replace.push([spec.slice(0, split), spec.slice(split + 2)]);
}

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const sha = execFileSync('git', ['rev-parse', '--short', `${base}^{commit}`], {
  cwd: root,
  encoding: 'utf8',
}).trim();
const out = join(root, '.old-vs-new');
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'base'), { recursive: true });
const archive = execFileSync('git', ['archive', sha, 'src', 'shared'], {
  cwd: root,
  maxBuffer: 1 << 30,
});
execFileSync('tar', ['-x', '-C', join(out, 'base')], { input: archive });
console.log(`old-vs-new: base ${base} (${sha}) vs the working tree`);

const vitest = join(root, 'node_modules', 'vitest', 'vitest.mjs');
const config = join(root, 'scripts', 'old-vs-new', 'vitest.config.ts');
const run = spawnSync(process.execPath, [vitest, 'run', '--config', config, ...args], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, OLD_VS_NEW_REPLACE: JSON.stringify(replace) },
});
process.exit(run.status ?? 1);
