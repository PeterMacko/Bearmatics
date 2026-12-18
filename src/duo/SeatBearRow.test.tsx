import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { copy, type Copy } from '../i18n';
import { DuoBearRow } from './DuoGameView';
import { RaceBearRow } from './RaceParts';
import SeatBearRow, { SeatRankItem } from './SeatBearRow';

// SCRUM-453 (owner review): ONE bear row for both games with friends (Pexeso's pairs, Trail
// race's "solving…" / "✓ 1:23" / "didn't finish"): the same list, places, frames and line.

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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
      expect(code, file).toMatch(/import SeatBearRow(, \{[^}]*\})? from '\.\/SeatBearRow';/);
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
            settings: { size: 15, set: 'classic' },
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

// SCRUM-453 (owner review 2, Peter): "Can we have some animation when the turn passes from one
// player to another?" A seat-coloured marker on the on-turn frame; when the turn passes live it
// slides from the old frame to the new one (data-slide while it runs). Not on the first render,
// a reconnect's snapshot (no live event), a language change, or with reduced motion.
describe('the turn marker', () => {
  const row = (
    t: Copy = copy.en,
    turn: number | null = 2,
    live?: number,
    onTurnPass?: () => void,
  ) => (
    <SeatBearRow
      t={t}
      you={1}
      turnLive={live}
      onTurnPass={onTurnPass}
      seats={([1, 2, 3, 4] as const).map((seat) => ({ seat, onTurn: seat === turn, line: '0' }))}
    />
  );
  const markers = () => [...document.querySelectorAll<HTMLElement>('.duo-turn-marker')];
  const markedSeat = () => markers().map((m) => m.closest<HTMLElement>('.duo-bear')?.dataset.seat);
  const reduced = (on: boolean) =>
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: on && query.includes('reduce'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

  test('one marker, on the on-turn frame (inside its place: the frame centres it), decorative; it follows the turn; none without a turn', () => {
    reduced(false);
    const { rerender } = render(row(copy.en, 2));
    expect(markedSeat()).toEqual(['2']);
    expect(markers()[0].parentElement?.classList.contains('seat-place')).toBe(true);
    expect(markers()[0].getAttribute('aria-hidden')).toBe('true');
    rerender(row(copy.en, 4));
    expect(markedSeat()).toEqual(['4']);
    rerender(row(copy.en, null));
    expect(markers()).toEqual([]);
  });
  test('a live turn pass slides it (data-slide) and calls onTurnPass(from, to) once; first render, a reconnect snapshot and a language change do not', () => {
    reduced(false);
    const pass = vi.fn();
    const { rerender } = render(row(copy.en, 2, 1, pass));
    // First render: no slide.
    expect(markers()[0].hasAttribute('data-slide')).toBe(false);
    // The turn passes with a new live event: the marker slides.
    rerender(row(copy.en, 3, 2, pass));
    expect(markedSeat()).toEqual(['3']);
    expect(markers()[0].hasAttribute('data-slide')).toBe(true);
    expect(pass).toHaveBeenCalledTimes(1);
    expect(pass).toHaveBeenCalledWith(2, 3);
    // A reconnect: the turn changed but no new live event came with it: no slide.
    rerender(row(copy.en, 4, 2, pass));
    expect(markedSeat()).toEqual(['4']);
    expect(markers()[0].hasAttribute('data-slide')).toBe(false);
    // No live event at all (undefined): no slide.
    rerender(row(copy.en, 1, undefined, pass));
    expect(markers()[0].hasAttribute('data-slide')).toBe(false);
    // A language change (same turn, same event): no slide.
    rerender(row(copy.sk, 1, undefined, pass));
    expect(markers()[0].hasAttribute('data-slide')).toBe(false);
    expect(pass).toHaveBeenCalledTimes(1);
  });
  test('reduced motion: the marker moves at once (no slide, no onTurnPass)', () => {
    reduced(true);
    const pass = vi.fn();
    const { rerender } = render(row(copy.en, 2, 1, pass));
    rerender(row(copy.en, 3, 2, pass));
    expect(markedSeat()).toEqual(['3']);
    expect(markers()[0].hasAttribute('data-slide')).toBe(false);
    expect(pass).not.toHaveBeenCalled();
  });
  test('the slide is CSS-free motion (Web Animations) only; the marker is absolutely placed (no layout size)', () => {
    const css = readFileSync(join(dir, '../styles/duo.css'), 'utf8');
    const rule = css.match(/\.duo-turn-marker \{[^}]*\}/)?.[0] ?? '';
    expect(rule).toMatch(/position: absolute/);
    expect(source('SeatBearRow.tsx')).toMatch(/prefersReducedMotion\(\)/);
  });
});
