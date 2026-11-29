import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { fakeLayout, px, refits } from '../testing/fakeLayout';
import useBoardFit from './useBoardFit';
import usePatternFit from './usePatternFit';
import usePexesoFit from './usePexesoFit';
import type { PexesoPairs } from './pexeso';

// SCRUM-335 RF-03: pins how the Logic fit hooks size their boards (written before they share
// one loop). The layout is made up (jsdom has none): widths, the viewport and where the parts
// end, as a function of the size the hook has just set.

let stop = () => {};
afterEach(() => stop());
/** A second layout in the same test: unmount the first and drop its spies. */
const fresh = () => {
  cleanup();
  stop();
  vi.restoreAllMocks();
};

const section = () => document.querySelector('section')!;

describe('useBoardFit (bear path --cell)', () => {
  function Board({ keys = [] as unknown[], compact = false, gap = '', pad = '' }) {
    const ref = useBoardFit(...keys);
    const style = { ...(gap && { '--cell-gap': gap }), ...(pad && { '--board-pad': pad }) };
    return (
      <div className={compact ? 'compact-practice' : undefined}>
        <section ref={ref} style={style as React.CSSProperties}>
          <div className="logic-play">
            <div className="logic-stage" />
            <div className="logic-side" />
          </div>
        </section>
      </div>
    );
  }
  type Setup = {
    width?: number;
    height?: number;
    /** Bottom of the stage for a cell size. */
    stage?: (cell: number) => number;
    side?: number;
    scroll?: (cell: number) => number;
  };
  const setup = ({ width = 500, height = 800, stage, side = 100, scroll }: Setup) => {
    const cell = () => px(section(), '--cell');
    const layout = fakeLayout({
      viewport: { width: 1000, height },
      scrollHeight: scroll && (() => scroll(cell())),
      clientWidth: (el) => (el.classList.contains('logic-stage') ? width : undefined),
      rect: (el) =>
        el.classList.contains('logic-stage')
          ? { bottom: stage ? stage(cell()) : 50 + 4 * cell() }
          : el.classList.contains('logic-side')
            ? { bottom: side }
            : undefined,
    });
    stop = layout.stop;
    return layout;
  };

  test('without layout (no stage width) it only sets the smallest cell', () => {
    const layout = setup({ width: 0 });
    render(<Board />);
    expect(layout.values('--cell')).toEqual(['56px']);
  });

  test('the largest cell that fits the width: 96 on larger windows, 76 on phones', () => {
    const layout = setup({});
    render(<Board />);
    expect(layout.values('--cell')).toEqual(['56px', '96px']);
    fresh();
    const phone = setup({});
    render(<Board compact />);
    expect(phone.values('--cell').slice(-2)).toEqual(['56px', '76px']);
  });

  test('by width: (stage - 2 x pad - 4 - 3 gaps) / 4, gap 4 and pad 6 unless CSS says else', () => {
    // (300 - 12 - 4 - 12) / 4 = 68
    const layout = setup({ width: 300 });
    render(<Board />);
    expect(layout.values('--cell')).toEqual(['56px', '68px']);
    fresh();
    // (300 - 20 - 4 - 15) / 4 = 65.25 -> 65
    const css = setup({ width: 300 });
    render(<Board gap="5px" pad="10px" />);
    expect(css.values('--cell').slice(-2)).toEqual(['56px', '65px']);
  });

  test('shrinks by a quarter of the overflow (bottom + 8 px), at most 3 times', () => {
    // The stage always ends 10 px too low: 96 -> 93 -> 90 -> 87, then it stops.
    const layout = setup({ height: 800, stage: () => 802 });
    render(<Board />);
    expect(layout.values('--cell')).toEqual(['56px', '96px', '93px', '90px', '87px']);
  });

  test('less than half a pixel of overflow is no overflow', () => {
    const layout = setup({ height: 800, stage: () => 792.4 });
    render(<Board />);
    expect(layout.values('--cell')).toEqual(['56px', '96px']);
  });

  test('the overflow follows the cell: one step when the first one fits', () => {
    // bottom = 50 + 4 cell: 434 + 8 - 400 = 42 -> 96 - 10.5 = 85.5 -> 85 (390 + 8 fits)
    const layout = setup({ height: 400 });
    render(<Board />);
    expect(layout.values('--cell')).toEqual(['56px', '96px', '85px']);
  });

  test('the page scroll height counts too, and the scrolled page is measured from the top', () => {
    const layout = setup({ height: 800, scroll: (cell) => 700 + cell });
    render(<Board />);
    // 796 - 800 < 0: fits
    expect(layout.values('--cell')).toEqual(['56px', '96px']);
    fresh();
    const tall = setup({ height: 800, scroll: (cell) => 720 + cell });
    render(<Board />);
    // 816 - 800 = 16 -> 92; 812 -> 89; 809 -> 86.75 -> 86
    expect(tall.values('--cell').slice(-4)).toEqual(['96px', '92px', '89px', '86px']);
    fresh();
    const scrolled = setup({ height: 800, stage: () => 700 });
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(100);
    render(<Board />);
    // 700 + 100 + 8 - 800 = 8 -> 94, 92, 90
    expect(scrolled.values('--cell').slice(-4)).toEqual(['96px', '94px', '92px', '90px']);
  });

  test('never below 56 px (the page may scroll then), or the width when that is smaller', () => {
    const layout = setup({ height: 400, stage: () => 1000 });
    render(<Board />);
    expect(layout.values('--cell')).toEqual(['56px', '96px', '56px']);
    fresh();
    // (200 - 12 - 4 - 12) / 4 = 43: 43 is the floor
    const narrow = setup({ width: 200, height: 400, stage: () => 1000 });
    render(<Board />);
    expect(narrow.values('--cell').slice(-2)).toEqual(['56px', '43px']);
  });

  test('refits on a window resize and when a key changes, not on a re-render alone', () => {
    const layout = setup({});
    const { rerender } = render(<Board keys={[1]} />);
    layout.clear();
    layout.resize();
    expect(layout.values('--cell')).toEqual(['56px', '96px']);
    layout.clear();
    layout.observe();
    expect(layout.values('--cell')).toEqual(['56px', '96px']);
    layout.clear();
    rerender(<Board keys={[1]} />);
    expect(layout.values('--cell')).toEqual([]);
    rerender(<Board keys={[2]} />);
    expect(layout.values('--cell')).toEqual(['56px', '96px']);
  });

  test("watches the section's parent and web fonts; nothing refits after unmount", () => {
    const layout = setup({});
    const { unmount } = render(<Board />);
    expect(layout.observed()).toEqual([section().parentElement]);
    const after = refits(layout);
    expect(after.resize.length).toBeGreaterThan(0);
    expect(after.fonts).toEqual(after.resize);
    expect(after.observer).toEqual(after.resize);
    unmount();
    expect(layout.observed()).toEqual([]);
    expect(refits(layout)).toEqual({ resize: [], fonts: [], observer: [] });
  });
});

describe('usePatternFit (pattern row --place, --cols, --place-gap)', () => {
  function Row({ places = 7, dice = false, compact = false, keys = [] as unknown[] }) {
    const ref = usePatternFit(...keys);
    return (
      <div className={compact ? 'compact-practice' : undefined}>
        <section ref={ref} data-places={places} data-dice={dice || undefined}>
          <div className="pattern-play">
            <div className="pattern-stage" />
            <div className="pattern-choices" />
          </div>
        </section>
      </div>
    );
  }
  const setup = (width: number, height = 800, choices?: (place: number) => number) => {
    const place = () => px(section(), '--place');
    const layout = fakeLayout({
      viewport: { width: 1000, height },
      clientWidth: (el) => (el.classList.contains('pattern-stage') ? width : undefined),
      rect: (el) =>
        el.classList.contains('pattern-choices')
          ? { bottom: choices ? choices(place()) : 100 }
          : el.classList.contains('pattern-stage')
            ? { bottom: 50 + place() }
            : undefined,
    });
    stop = layout.stop;
    return layout;
  };
  const fitted = (layout: ReturnType<typeof setup>) => ({
    cols: layout.values('--cols'),
    gap: layout.values('--place-gap'),
    place: layout.values('--place'),
  });

  test('without layout it sets nothing', () => {
    const layout = setup(0);
    render(<Row />);
    expect(layout.calls).toEqual([]);
  });

  test('7 pictures: the largest place across (84 wide, 76 on phones), gap 6', () => {
    const layout = setup(800);
    render(<Row />);
    expect(fitted(layout)).toEqual({ cols: ['7'], gap: ['6px'], place: ['84px'] });
    fresh();
    const phone = setup(800);
    render(<Row compact />);
    expect(fitted(phone)).toEqual({ cols: ['7'], gap: ['6px'], place: ['76px'] });
    fresh();
    // (504 - 4 - 6 x 6) / 7 = 66.3 -> 66
    const mid = setup(504);
    render(<Row />);
    expect(fitted(mid)).toEqual({ cols: ['7'], gap: ['6px'], place: ['66px'] });
  });

  test('the gap narrows to 3 when 6 px gaps leave less than the smallest place', () => {
    // (300 - 4 - 36) / 7 = 37 < 40 -> gap 3: (296 - 18) / 7 = 39.7 -> 39
    const layout = setup(300);
    render(<Row />);
    expect(fitted(layout)).toEqual({ cols: ['7'], gap: ['3px'], place: ['39px'] });
    fresh();
    // Level 4, 8 places: smallest 28. (260 - 4 - 42) / 8 = 26.75 < 28 -> (256 - 21) / 8 = 29
    const eight = setup(260);
    render(<Row places={8} />);
    expect(fitted(eight)).toEqual({ cols: ['8'], gap: ['3px'], place: ['29px'] });
    fresh();
    // 8 places at 300: (296 - 42) / 8 = 31.75 >= 28 -> gap 6, 31
    const eightWide = setup(300);
    render(<Row places={8} />);
    expect(fitted(eightWide)).toEqual({ cols: ['8'], gap: ['6px'], place: ['31px'] });
  });

  test('dice (Level 5): 120 wide, 96 on phones, smallest 56', () => {
    const layout = setup(1200);
    render(<Row places={5} dice />);
    expect(fitted(layout)).toEqual({ cols: ['5'], gap: ['6px'], place: ['120px'] });
    fresh();
    const phone = setup(1200);
    render(<Row places={5} dice compact />);
    expect(fitted(phone).place).toEqual(['96px']);
    fresh();
    // (300 - 4 - 24) / 5 = 54.4 < 56 -> gap 3: (296 - 12) / 5 = 56.8 -> 56
    const narrow = setup(300);
    render(<Row places={5} dice />);
    expect(fitted(narrow)).toEqual({ cols: ['5'], gap: ['3px'], place: ['56px'] });
  });

  test('shrinks by overflow / 2.3 (one line + the choices), at most 4 times', () => {
    // The choices always end 10 px too low: 84 -> 79 -> 74 -> 69 -> 64.
    const layout = setup(800, 800, () => 802);
    render(<Row />);
    expect(fitted(layout).place).toEqual(['84px', '79px', '74px', '69px', '64px']);
  });

  test('the shrink stops at the smallest place (or the width when smaller)', () => {
    const layout = setup(800, 400, () => 2000);
    render(<Row />);
    expect(fitted(layout).place).toEqual(['84px', '40px']);
    fresh();
    const eight = setup(800, 400, () => 2000);
    render(<Row places={8} />);
    expect(fitted(eight).place).toEqual(['84px', '28px']);
    fresh();
    const narrow = setup(260, 400, () => 2000);
    render(<Row places={7} />);
    // gap 3: (256 - 18) / 7 = 34 -> floor 34
    expect(fitted(narrow).place).toEqual(['34px']);
  });

  test('the overflow follows the place', () => {
    // choices end at 300 + 2 place: 468 + 8 - 400 = 76 -> 84 - 33.04 -> 50; 400 + 8 - 400 = 8
    // -> 50 - 3.5 -> 46; 392 fits
    const layout = setup(800, 400, (place) => 300 + 2 * place);
    render(<Row />);
    expect(fitted(layout).place).toEqual(['84px', '50px', '46px']);
  });

  test('refits on resize and on key changes', () => {
    const layout = setup(800);
    const { rerender } = render(<Row keys={['a']} />);
    layout.clear();
    layout.resize();
    expect(fitted(layout)).toEqual({ cols: ['7'], gap: ['6px'], place: ['84px'] });
    layout.clear();
    rerender(<Row keys={['a']} />);
    expect(layout.calls).toEqual([]);
    rerender(<Row keys={['b']} />);
    expect(fitted(layout).place).toEqual(['84px']);
  });

  test("watches the section's parent and web fonts; nothing refits after unmount", () => {
    const layout = setup(800);
    const { unmount } = render(<Row />);
    expect(layout.observed()).toEqual([section().parentElement]);
    const after = refits(layout);
    expect(after.resize.length).toBeGreaterThan(0);
    expect(after.fonts).toEqual(after.resize);
    expect(after.observer).toEqual(after.resize);
    unmount();
    expect(layout.observed()).toEqual([]);
    expect(refits(layout)).toEqual({ resize: [], fonts: [], observer: [] });
  });
});

describe('usePexesoFit (board --card, --cols, --rows, data-shape)', () => {
  function Board({ pairs = 6 as PexesoPairs, compact = false, keys = [] as unknown[] }) {
    const ref = usePexesoFit(pairs, ...keys);
    return (
      <div className={compact ? 'compact-practice' : undefined}>
        <section ref={ref}>
          <div className="pexeso-stage">
            <div className="pexeso-board" />
          </div>
        </section>
      </div>
    );
  }
  type Setup = { width?: number; viewport?: [number, number]; bottom?: (card: number) => number };
  const setup = ({ width = 1000, viewport = [1200, 800], bottom }: Setup) => {
    const card = () => px(section(), '--card');
    const layout = fakeLayout({
      viewport: { width: viewport[0], height: viewport[1] },
      clientWidth: (el) => (el.classList.contains('pexeso-stage') ? width : undefined),
      rect: (el) =>
        el.tagName === 'SECTION' ? { bottom: bottom ? bottom(card()) : 100 } : undefined,
    });
    stop = layout.stop;
    return layout;
  };
  const shape = (layout: ReturnType<typeof setup>) => ({
    cols: layout.values('--cols'),
    rows: layout.values('--rows'),
    card: layout.values('--card'),
    data: section().dataset.shape,
  });

  test('the shape follows the layout viewport: landscape 4x3 / 5x4 / 6x5, portrait turned', () => {
    const layout = setup({});
    render(<Board />);
    expect(shape(layout)).toEqual({
      cols: ['4'],
      rows: ['3'],
      card: ['48px', '128px'],
      data: '4x3',
    });
    fresh();
    const ten = setup({});
    render(<Board pairs={10} />);
    expect(shape(ten).data).toBe('5x4');
    fresh();
    const portrait = setup({ width: 360, viewport: [400, 800] });
    render(<Board pairs={15} />);
    // 5 x 6; (360 - 2 - 24) / 5 = 66.8 -> 66
    expect(shape(portrait)).toEqual({
      cols: ['5'],
      rows: ['6'],
      card: ['48px', '66px'],
      data: '5x6',
    });
    fresh();
    // A square viewport is not landscape.
    const square = setup({ width: 360, viewport: [600, 600] });
    render(<Board />);
    expect(shape(square).data).toBe('3x4');
  });

  test('without layout it sets the shape and the smallest card only', () => {
    const layout = setup({ width: 0 });
    render(<Board />);
    expect(shape(layout)).toEqual({ cols: ['4'], rows: ['3'], card: ['48px'], data: '4x3' });
  });

  test('largest card on phones: 96 (larger windows: 128, see the shape test)', () => {
    const phone = setup({});
    render(<Board compact />);
    expect(shape(phone).card).toEqual(['48px', '96px']);
  });

  test('shrinks by overflow / rows from the section bottom + 8, at most 4 times', () => {
    // Always 9 px too low with 3 rows: 128 -> 125 -> 122 -> 119 -> 116.
    const layout = setup({ bottom: () => 801 });
    render(<Board />);
    expect(shape(layout).card).toEqual(['48px', '128px', '125px', '122px', '119px', '116px']);
    fresh();
    const floor = setup({ bottom: () => 5000 });
    render(<Board />);
    expect(shape(floor).card).toEqual(['48px', '128px', '48px']);
    fresh();
    // bottom = 300 + 3 card: 684 + 8 - 600 = 92 -> 128 - 30.7 -> 97; 591 + 8 fits
    const follows = setup({ viewport: [1200, 600], bottom: (card) => 300 + 3 * card });
    render(<Board />);
    expect(shape(follows).card).toEqual(['48px', '128px', '97px']);
  });

  test('refits on resize (also into the other shape) and when pairs or a key change', () => {
    let viewport = [1200, 800];
    const layout = fakeLayout({
      viewport: {
        get width() {
          return viewport[0];
        },
        get height() {
          return viewport[1];
        },
      },
      clientWidth: (el) => (el.classList.contains('pexeso-stage') ? 360 : undefined),
    });
    stop = layout.stop;
    const { rerender } = render(<Board keys={['x']} />);
    expect(section().dataset.shape).toBe('4x3');
    viewport = [400, 800];
    layout.clear();
    layout.resize();
    expect(section().dataset.shape).toBe('3x4');
    // (360 - 2 - 12) / 3 = 115.3
    expect(layout.values('--card')).toEqual(['48px', '115px']);
    layout.clear();
    rerender(<Board keys={['x']} />);
    expect(layout.calls).toEqual([]);
    rerender(<Board keys={['y']} />);
    expect(layout.values('--card')).toEqual(['48px', '115px']);
    layout.clear();
    rerender(<Board keys={['y']} pairs={10} />);
    expect(section().dataset.shape).toBe('4x5');
  });
  test("watches the section's parent and web fonts; nothing refits after unmount", () => {
    const layout = setup({});
    const { unmount } = render(<Board />);
    expect(layout.observed()).toEqual([section().parentElement]);
    const after = refits(layout);
    expect(after.resize.length).toBeGreaterThan(0);
    expect(after.fonts).toEqual(after.resize);
    expect(after.observer).toEqual(after.resize);
    unmount();
    expect(layout.observed()).toEqual([]);
    expect(refits(layout)).toEqual({ resize: [], fonts: [], observer: [] });
  });
});
