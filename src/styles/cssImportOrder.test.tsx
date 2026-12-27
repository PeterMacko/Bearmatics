import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

// SCRUM-335 Wave 4 (review follow-up 2): index.css is the only thing that puts the app's style
// sheets in cascade order (later files win ties), and 15 of them are consecutive parts of a longer
// sheet that are right only directly after it. This test fails when a sheet is dropped, imported
// twice, moved or sorted by name. A deliberate new sheet or move: update ORDER in the same commit.

// Read beside this test, whatever the working directory of the run.
const dir = dirname(fileURLToPath(import.meta.url));
const read = (file: string) => readFileSync(join(dir, file), 'utf8');

/** The `@import` list of a style sheet, in order (commented-out lines do not count). */
const imports = (css: string) =>
  Array.from(
    css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/^@import '\.\/([\w-]+\.css)';$/gm),
    (m) => m[1],
  );

const ORDER = [
  'base.css',
  'shell.css',
  'practice.css',
  'bear-moods.css',
  'number-pad.css',
  'compact-practice.css',
  'dialogs.css',
  'wide.css',
  'menu.css',
  'pictures.css',
  'courses.css',
  'english.css',
  'character-info.css', // SCRUM-485
  'account.css',
  'dress-bear.css',
  'profile.css',
  'profile-windows.css',
  'app-bar.css',
  'progress.css',
  'streak.css',
  'leaderboard.css',
  'multipliers.css',
  'level-age.css',
  'lesson-time.css',
  'small-maths.css',
  'logic.css',
  'logic-two-column.css',
  'logic-demo.css',
  'logic-phones.css',
  'logic-level2.css',
  'patterns.css',
  'pexeso.css',
  'number-trail.css', // SCRUM-417
  'wordsearch.css',
  'wordsearch-layouts.css',
  'bear-picks.css',
  'duo.css',
  'race.css',
];

describe('index.css import order', () => {
  const index = read('index.css');
  const list = imports(index);
  const sheets = readdirSync(dir)
    .filter((file) => file.endsWith('.css') && file !== 'index.css')
    .sort();

  test('every style sheet in src/styles is imported exactly once', () => {
    expect([...list].sort()).toEqual(sheets);
    expect(new Set(list).size).toBe(list.length);
  });

  test('index.css holds only comments and the imports', () => {
    const rest = index
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^@import '\.\/[\w-]+\.css';$/gm, '')
      .trim();
    expect(rest).toBe('');
  });

  test('the imports keep the frozen cascade order', () => {
    expect(list).toEqual(ORDER);
  });

  test('each part comes right after the sheet its header names', () => {
    const parts = sheets
      .map((file) => {
        const header = read(file).match(/^\/\*[\s\S]*?\*\//)?.[0] ?? '';
        const after = header
          .replace(/\s+/g, ' ')
          .match(/Part of index\.css, right after ([\w-]+\.css)/);
        return after ? { file, after: after[1] } : null;
      })
      .filter((p): p is { file: string; after: string } => p !== null);
    expect(parts).toHaveLength(15);
    for (const { file, after } of parts)
      expect(list[list.indexOf(file) - 1], `${file} must follow ${after}`).toBe(after);
  });

  test('the import reader sees every import line and nothing else', () => {
    const sample = `/*\n@import './no.css';\n*/\n@import './a.css';\n@import './b-c.css';\n`;
    expect(imports(sample)).toEqual(['a.css', 'b-c.css']);
  });
});
