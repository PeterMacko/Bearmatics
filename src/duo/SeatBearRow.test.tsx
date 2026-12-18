import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { copy } from '../i18n';
import { DuoBearRow } from './DuoGameView';
import { RaceBearRow } from './RaceParts';
import SeatBearRow, { SeatRankItem } from './SeatBearRow';

// SCRUM-453 (owner review): ONE bear row for both games with friends (Pexeso's pairs, Trail
// race's "solving…" / "✓ 1:23" / "didn't finish"): the same list, places, frames and line.

afterEach(cleanup);

const dir = dirname(fileURLToPath(import.meta.url));
const source = (file: string) => readFileSync(join(dir, file), 'utf8');
const look = { fur: 2, background: 3, head: 1, neck: 2, eyes: 1 };

describe('SeatBearRow', () => {
  test('a list "Players" with one place per seat: the frame (mine with "You"), the line under it (hidden from screen readers: the frame says it), extra data', () => {
    render(
      <SeatBearRow
        t={copy.en}
        you={2}
        className="x-row"
        itemClassName="x-place"
        lineClassName="x-line"
        seats={[
          { seat: 1, look, line: 'one', extra: 'first', data: { 'data-x': 'a' } },
          { seat: 2, line: '' },
          { seat: 3, presence: 'away', onTurn: true, line: <b>3</b> },
        ]}
      />,
    );
    const list = screen.getByRole('list', { name: 'Players' });
    expect(list.className).toBe('duo-bears x-row');
    const items = within(list).getAllByRole('listitem');
    expect(items.map((i) => [i.className, i.dataset.seat])).toEqual([
      ['duo-bear x-place', '1'],
      ['duo-bear x-place', '2'],
      ['duo-bear x-place', '3'],
    ]);
    expect(items[0].dataset.x).toBe('a');
    expect(within(items[0]).getByRole('img').getAttribute('aria-label')).toBe('Red player, first');
    expect(within(items[1]).getByRole('img').getAttribute('aria-label')).toBe('You, blue player');
    expect(items[1].querySelector('.seat-bear-you')?.textContent).toBe('You');
    expect(items[2].querySelector('.seat-place')?.hasAttribute('data-turn')).toBe(true);
    expect(within(items[2]).getByRole('img').getAttribute('aria-label')).toBe(
      'Yellow player, away',
    );
    // The line: under the frame, decorative; an empty line is no element.
    const lines = items.map((i) => i.querySelector('.duo-bear-line'));
    expect(lines[0]?.className).toBe('duo-bear-line x-line');
    expect(lines[0]?.getAttribute('aria-hidden')).toBe('true');
    expect(lines[0]?.textContent).toBe('one');
    expect(lines[1]).toBeNull();
    expect(lines[2]?.innerHTML).toBe('<b>3</b>');
    // No widest lines given: the places carry none.
    expect(items.every((i) => !i.hasAttribute('data-widest'))).toBe(true);
  });
  test("widest: every place carries the row's widest lines (one per line) for its fixed width", () => {
    render(
      <SeatBearRow
        t={copy.sk}
        you={1}
        widest={['rieši…', 'nestihnuté']}
        seats={[{ seat: 1 }, { seat: 2, line: 'rieši…' }]}
      />,
    );
    const items = screen.getAllByRole('listitem');
    expect(items.map((i) => i.dataset.widest)).toEqual([
      'rieši…\nnestihnuté',
      'rieši…\nnestihnuté',
    ]);
    // Not text of the place (screen readers and tests read the frame and the line only).
    expect(items[1].textContent).not.toContain('nestihnuté');
  });
});

describe('both games use the one row', () => {
  test('Pexeso and Trail race draw their bear row with SeatBearRow (no own list markup)', () => {
    for (const file of ['DuoGameView.tsx', 'RaceParts.tsx']) {
      const code = source(file);
      expect(code, file).toMatch(/import SeatBearRow from '\.\/SeatBearRow';/);
      expect(code, file).toContain('<SeatBearRow');
      expect(code, file).not.toMatch(/<ul className="duo-bears/);
      expect(code, file).not.toMatch(/<li[\s\S]{0,80}className="duo-bear/);
    }
  });
  test('the same row in both: list, places, frames, line', () => {
    const { container: pexeso } = render(
      <DuoBearRow
        t={copy.en}
        room={
          {
            phase: 'playing',
            turn: 2,
            you: 1,
            seats: [
              { seat: 1, look: null, presence: 'here', pairs: 9, ready: true, race: null },
              { seat: 2, look: null, presence: 'here', pairs: 10, ready: true, race: null },
            ],
          } as never
        }
      />,
    );
    const { container: race } = render(
      <RaceBearRow
        t={copy.en}
        you={1}
        seats={[
          {
            seat: 1,
            look: null,
            presence: 'here',
            ready: true,
            race: { state: 'solving', ms: null },
          },
          {
            seat: 2,
            look: null,
            presence: 'here',
            ready: true,
            race: { state: 'finished', ms: 83_000 },
          },
        ]}
      />,
    );
    const shape = (root: HTMLElement) =>
      [...root.querySelectorAll('ul.duo-bears > li.duo-bear')].map((li) => [
        li.children[0].className,
        li.children[1]?.className.split(' ')[0],
        li.children[1]?.getAttribute('aria-hidden'),
      ]);
    expect(shape(pexeso)).toEqual(shape(race));
    expect(shape(pexeso)).toEqual([
      ['seat-place', 'duo-bear-line', 'true'],
      ['seat-place', 'duo-bear-line', 'true'],
    ]);
    expect([...pexeso.querySelectorAll('.duo-bear-line')].map((e) => e.textContent)).toEqual([
      '9',
      '10',
    ]);
    expect([...race.querySelectorAll('.duo-bear-line')].map((e) => e.textContent)).toEqual([
      'solving…',
      '✓ 1:23',
    ]);
  });
});

describe('SeatRankItem (both end screens)', () => {
  test('[cup] place. [frame] value, read as one sentence; left: the faded frame', () => {
    render(
      <ol>
        <SeatRankItem
          t={copy.en}
          seat={2}
          mine
          place={1}
          className="x-row"
          data={{ 'data-place': 1, 'data-mine': true }}
          before={<i>cup</i>}
          after={<b>3</b>}
          sentence="1st place, you, blue player, 3 pairs"
        />
        <SeatRankItem t={copy.en} seat={4} left sentence="Green player left" />
      </ol>,
    );
    const [a, b] = screen.getAllByRole('listitem');
    expect([a.className, a.dataset.seat, a.dataset.place, a.dataset.mine]).toEqual([
      'duo-rank x-row',
      '2',
      '1',
      'true',
    ]);
    const row = a.querySelector('.duo-rank-row')!;
    expect(row.getAttribute('aria-hidden')).toBe('true');
    expect([...row.children].map((e) => e.className || e.tagName)).toEqual([
      'I',
      'duo-rank-place',
      'seat-place',
      'B',
    ]);
    expect(row.querySelector('.duo-rank-place')?.textContent).toBe('1.');
    expect(a.querySelector('.sr-only')?.textContent).toBe('1st place, you, blue player, 3 pairs');
    expect(b.querySelector('.duo-rank-place')).toBeNull();
    expect(b.querySelector('.seat-place')?.getAttribute('data-presence')).toBe('left');
  });
  test('Pexeso and Trail race draw their ranking places with SeatRankItem', () => {
    for (const file of ['DuoEnd.tsx', 'RaceEnd.tsx']) {
      const code = source(file);
      expect(code, file).toMatch(/import \{ SeatRankItem \} from '\.\/SeatBearRow';/);
      expect(code, file).not.toContain('className="duo-rank-row"');
      expect(code, file).not.toMatch(/<SeatBear\b/);
    }
  });
});
