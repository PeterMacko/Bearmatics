import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { copy } from '../i18n';
import SeatBear, { seatBearName, SEAT_BEAR_MIN } from './SeatBear';
import { SEAT_NUMBERS, SEATS_TABLE, seatName, type SeatNumber } from './seats';

// SCRUM-434/438: the seat table (one colour + shape + spoken name per seat, the same on every
// device) and the bear frame [[bear] You] in all its states (fixed-size "stories").

afterEach(cleanup);

const dir = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(dir, '../styles/duo.css'), 'utf8');

function lum(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe('seat table', () => {
  test('seat 1 red ●, 2 blue ▲, 3 yellow ■, 4 green ★', () => {
    expect(SEAT_NUMBERS.map((s) => [SEATS_TABLE[s].colour, SEATS_TABLE[s].shape])).toEqual([
      ['red', 'circle'],
      ['blue', 'triangle'],
      ['yellow', 'square'],
      ['green', 'star'],
    ]);
  });
  test('the CSS tokens --seat-1..4 are the table colours (one table)', () => {
    for (const s of SEAT_NUMBERS) {
      expect(css).toContain(`--seat-${s}: ${SEATS_TABLE[s].hex};`);
      expect(SEATS_TABLE[s].token).toBe(`var(--seat-${s})`);
    }
    // The device-relative You/Friend colours are gone.
    expect(css).not.toMatch(/--duo-(you|friend)/);
  });
  test('every seat colour is at least 3:1 on the page and the paper', () => {
    for (const s of SEAT_NUMBERS) {
      expect(contrast(SEATS_TABLE[s].hex, '#fff8ec')).toBeGreaterThanOrEqual(3);
      expect(contrast(SEATS_TABLE[s].hex, '#fffdf8')).toBeGreaterThanOrEqual(3);
    }
  });
  test('Peter: my own frame’s fill (--seat-N-own) carries white bold "You" at >= 4.5:1, still >= 3:1 on the page; only seat 3 differs from its seat colour', () => {
    for (const s of SEAT_NUMBERS) {
      expect(css).toContain(`--seat-${s}-own: ${SEATS_TABLE[s].own};`);
      expect(contrast('#ffffff', SEATS_TABLE[s].own)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(SEATS_TABLE[s].own, '#fff8ec')).toBeGreaterThanOrEqual(3);
      if (s !== 3) expect(SEATS_TABLE[s].own).toBe(SEATS_TABLE[s].hex);
    }
    // The old golden yellow does not reach 4.5:1 with white (why seat 3 has its own fill).
    expect(contrast('#ffffff', SEATS_TABLE[3].hex)).toBeLessThan(4.5);
  });
  test.each([
    ['en', ['red player', 'blue player', 'yellow player', 'green player'], 'Red player'],
    ['sk', ['červený hráč', 'modrý hráč', 'žltý hráč', 'zelený hráč'], 'Červený hráč'],
  ] as const)('%s spoken names, capitalised at a sentence start', (lang, names, first) => {
    const n = copy[lang].duo.seatNames;
    expect(SEAT_NUMBERS.map((s) => seatName(n, s))).toEqual(names);
    expect(seatName(n, 1, true)).toBe(first);
  });
});

const look = { fur: 2, background: 3, head: 1, neck: 2, eyes: 1 };

describe('SeatBear (the bear frame)', () => {
  test.each([
    ['en', 'You, red player', 'Blue player', 'Yellow player, away', 'Green player, left', 'You'],
    ['sk', 'Ty, červený hráč', 'Modrý hráč', 'Žltý hráč, preč', 'Zelený hráč, odišiel', 'Ty'],
  ] as const)(
    '%s: one spoken name per frame; only my own frame holds the word',
    (lang, a, b, c, d, you) => {
      const t = copy[lang];
      render(
        <ul>
          <li>
            <SeatBear t={t} seat={1} look={look} mine />
          </li>
          <li>
            <SeatBear t={t} seat={2} look={null} />
          </li>
          <li>
            <SeatBear t={t} seat={3} presence="away" />
          </li>
          <li>
            <SeatBear t={t} seat={4} presence="left" />
          </li>
        </ul>,
      );
      const frames = screen.getAllByRole('img');
      expect(frames.map((f) => f.getAttribute('aria-label'))).toEqual([a, b, c, d]);
      // The word is inside the frame's border (the .seat-bear box), right of the bear.
      const mine = frames[0].querySelector('.seat-bear')!;
      expect(mine.lastElementChild?.previousElementSibling?.textContent).toBe(you);
      expect(mine.querySelector('.seat-bear-pic')?.nextElementSibling?.textContent).toBe(you);
      // Only mine has it.
      expect(document.querySelectorAll('.seat-bear-you')).toHaveLength(1);
      for (const f of frames.slice(1)) expect(within(f).queryByText(you)).toBeNull();
      // The picture is decorative.
      for (const svg of document.querySelectorAll('.bear-icon'))
        expect(svg.getAttribute('aria-hidden')).toBe('true');
    },
  );
  test('colour, shape and seat as data on the frame and the badge; look or the plain bear', () => {
    render(
      <>
        {SEAT_NUMBERS.map((s: SeatNumber) => (
          <SeatBear key={s} t={copy.en} seat={s} look={s === 2 ? look : null} />
        ))}
      </>,
    );
    const frames = screen.getAllByRole('img');
    expect(frames.map((f) => [f.dataset.seat, f.dataset.colour, f.dataset.shape])).toEqual([
      ['1', 'red', 'circle'],
      ['2', 'blue', 'triangle'],
      ['3', 'yellow', 'square'],
      ['4', 'green', 'star'],
    ]);
    expect(
      frames.map((f) =>
        f.querySelector('.seat-bear-badge .seat-shape')?.getAttribute('data-shape'),
      ),
    ).toEqual(['circle', 'triangle', 'square', 'star']);
    expect(frames.map((f) => f.querySelector('.bear-icon')?.getAttribute('data-look'))).toEqual([
      '0.0.0.0.0',
      '2.3.1.2.1',
      '0.0.0.0.0',
      '0.0.0.0.0',
    ]);
  });
  test('the bear is at least 40 px (a smaller size is raised)', () => {
    render(<SeatBear t={copy.en} seat={1} size={30} />);
    expect(document.querySelector('.bear-icon')?.getAttribute('width')).toBe(String(SEAT_BEAR_MIN));
  });
  test('on turn: data-turn (the CSS draws the thicker border and the glow); away ⏳; left word', () => {
    render(
      <>
        <SeatBear t={copy.sk} seat={1} onTurn mine />
        <SeatBear t={copy.sk} seat={2} presence="away" />
        <SeatBear t={copy.sk} seat={3} presence="left" />
        <SeatBear t={copy.sk} seat={4} notBack />
      </>,
    );
    const [a, b, c, d] = screen.getAllByRole('img');
    expect(a.dataset.turn).toBe('true');
    expect(b.dataset.turn).toBeUndefined();
    expect(b.querySelector('.seat-bear-wait')?.textContent).toBe('⏳');
    expect(c.querySelector('.seat-bear-note')?.textContent).toBe('odišiel');
    expect(c.querySelector('.seat-bear-wait')).toBeNull();
    expect(d.querySelector('.seat-bear-wait')?.textContent).toBe('⏳');
    expect(d.querySelector('.seat-bear-note')?.textContent).toBe('ešte nie je späť');
    expect(d.getAttribute('aria-label')).toBe('Zelený hráč, ešte nie je späť');
    expect(css).toMatch(/\.seat-place\[data-turn\] \.seat-bear \{[^}]*border-width: 5px/);
    // Reduced motion: the glow's animation only with no-preference (the thicker border stays).
    expect(css).toMatch(/prefers-reduced-motion: no-preference\)\s*\{\s*\.seat-place\[data-turn\]/);
  });
  test('an empty place: dotted, no bear, "Free place" / "Voľné miesto"', () => {
    render(
      <>
        <SeatBear t={copy.en} seat={3} empty />
        <SeatBear t={copy.sk} seat={4} empty />
      </>,
    );
    const [en, sk] = screen.getAllByRole('img');
    expect(en.getAttribute('aria-label')).toBe('Free place');
    expect(sk.getAttribute('aria-label')).toBe('Voľné miesto');
    expect(document.querySelector('.bear-icon')).toBeNull();
    expect(en.dataset.empty).toBe('true');
    expect(css).toMatch(/\.seat-bear-empty \{[^}]*border-style: dotted/);
  });
  test('Peter (SCRUM-453 owner review): every frame is filled with its seat colour (no white ring); a free place stays dotted on the page; the badge stays a paper disc', () => {
    const rule = (selector: string) => {
      const at = css.indexOf(`\n${selector} {`);
      expect(at, selector).toBeGreaterThanOrEqual(0);
      return css.slice(at, css.indexOf('}', at));
    };
    // Every frame (not only my own): the padding between the border and the bear is the seat
    // colour.
    expect(rule('.seat-bear')).toMatch(/\n {2}background: var\(--seat\);/);
    expect(rule('.seat-bear')).not.toContain('var(--paper)');
    // My own frame keeps its own fill (seat 3 a darker yellow for the white "You").
    expect(rule('.seat-place[data-mine] .seat-bear')).toMatch(/background: var\(--seat-own\);/);
    // A free place: dotted grey, no fill (the page shows through).
    expect(rule('.seat-bear-empty')).toMatch(/background: transparent;/);
    expect(css.indexOf('\n.seat-bear-empty {')).toBeGreaterThan(css.indexOf('\n.seat-bear {'));
    // The shape badge is a paper disc with an ink edge: >= 3:1 on every seat colour (the
    // seat table test above), so it shows on the filled frame.
    expect(rule('.seat-bear-badge')).toMatch(/background: var\(--paper\);/);
    for (const s of SEAT_NUMBERS)
      expect(contrast(SEATS_TABLE[s].hex, '#fffdf8')).toBeGreaterThanOrEqual(3);
  });
  test('the name takes more words after the seat (SCRUM-439: pairs, on turn)', () => {
    expect(seatBearName(copy.en, { seat: 2, mine: false, extra: '3 pairs, on turn' })).toBe(
      'Blue player, 3 pairs, on turn',
    );
    expect(seatBearName(copy.sk, { seat: 1, mine: true, presence: 'away' })).toBe(
      'Ty, červený hráč, preč',
    );
  });
});
