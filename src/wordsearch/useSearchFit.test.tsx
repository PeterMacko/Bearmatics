import { act, cleanup, render } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { fakeLayout, px, refits, type FakeLayout } from '../testing/fakeLayout';
import useSearchFit from './useSearchFit';

// SCRUM-335 RF-03: pins how Word search sizes its grid (--cell) and when Next moves below the
// lesson (written before the fit hooks share one loop). The layout is made up (jsdom has none).

let stop = () => {};
afterEach(() => stop());
const fresh = () => {
  cleanup();
  stop();
  vi.restoreAllMocks();
};

const section = () => document.querySelector('section')!;
const has = (el: Element, name: string) => el.classList.contains(name);

function Actions() {
  return (
    <div className="answer-actions ws-actions">
      <button type="button" className="answer-button">
        Next
      </button>
    </div>
  );
}

function Grid({
  keys = [] as unknown[],
  compact = false,
  columns = '',
  below = false,
  place,
}: {
  keys?: unknown[];
  compact?: boolean;
  columns?: string;
  below?: boolean;
  place?: { below: boolean; setBelow: (below: boolean) => void };
}) {
  const ref = useSearchFit(keys, place);
  const play = columns ? { gridTemplateColumns: columns, columnGap: '20px' } : undefined;
  return (
    <div className={compact ? 'compact-practice' : undefined}>
      <section ref={ref} className="practice wordsearch-practice">
        <div className="ws-play" style={play}>
          <div className="ws-stage">
            <div className="ws-board" />
          </div>
          <div className="ws-side">
            <ul className="ws-words" />
            {!below && <Actions />}
          </div>
        </div>
        {below && <Actions />}
      </section>
    </div>
  );
}

/** A solved grid whose Next moves with real state, as WordSearchView does. */
const moves: boolean[] = [];
function Solved({ keys = [] as unknown[] }) {
  const [below, setBelow] = useState(false);
  const place = {
    below,
    setBelow: (next: boolean) => {
      moves.push(next);
      setBelow(next);
    },
  };
  return <Grid keys={keys} below={below} place={place} />;
}

type Setup = Partial<FakeLayout> & {
  stage?: number;
  play?: number;
  board?: (cell: number) => number;
};
const setup = ({ stage = 500, play = 800, board, ...rest }: Setup = {}) => {
  const cell = () => px(section(), '--cell');
  const layout = fakeLayout({
    viewport: { width: 1000, height: 800 },
    clientWidth: (el) => (has(el, 'ws-stage') ? stage : has(el, 'ws-play') ? play : undefined),
    rect: (el) => (has(el, 'ws-board') ? { bottom: board ? board(cell()) : 100 } : undefined),
    ...rest,
  });
  stop = layout.stop;
  return layout;
};

describe('useSearchFit: the grid cell', () => {
  test('without layout only the smallest cell', () => {
    const layout = setup({ stage: 0 });
    render(<Grid />);
    expect(layout.values('--cell')).toEqual(['48px']);
  });

  test('the largest cell: 64 on larger windows, 56 on phones, never below 48', () => {
    const layout = setup();
    render(<Grid />);
    expect(layout.values('--cell')).toEqual(['48px', '64px']);
    fresh();
    const phone = setup();
    render(<Grid compact />);
    expect(phone.values('--cell')).toEqual(['48px', '56px']);
    fresh();
    // (290 - 4) / 6 = 47.7: still 48
    const narrow = setup({ stage: 290 });
    render(<Grid />);
    expect(narrow.values('--cell')).toEqual(['48px', '48px']);
  });

  test('by width: (stage - 2 x pad - 4 - 5 gaps) / 6 with the CSS gap and pad (default 0)', () => {
    // (340 - 4) / 6 = 56
    const layout = setup({ stage: 340 });
    render(<Grid />);
    expect(layout.values('--cell')).toEqual(['48px', '56px']);
  });

  test('two columns: the row minus the column gap minus 170 px for the words', () => {
    // (560 - 20 - 170 - 4) / 6 = 61
    const layout = setup({ stage: 1000, play: 560 });
    render(<Grid columns="1fr 200px" />);
    expect(layout.values('--cell')).toEqual(['48px', '61px']);
    fresh();
    const one = setup({ stage: 340, play: 560 });
    render(<Grid columns="1fr" />);
    expect(one.values('--cell')).toEqual(['48px', '56px']);
  });

  test('shrinks by overflow / 6 (grid, word list, actions; + 8 px), at most 3 times', () => {
    // Always 12 px too low: 64 -> 62 -> 60 -> 58.
    const layout = setup({ board: () => 804 });
    render(<Grid />);
    expect(layout.values('--cell')).toEqual(['48px', '64px', '62px', '60px', '58px']);
    fresh();
    const words = setup({
      rect: (el) => (has(el, 'ws-words') ? { bottom: 804 } : undefined),
    });
    render(<Grid />);
    expect(words.values('--cell').slice(-1)).toEqual(['58px']);
    fresh();
    const actions = setup({
      rect: (el) => (has(el, 'ws-actions') ? { bottom: 804 } : undefined),
    });
    render(<Grid below />);
    expect(actions.values('--cell').slice(-1)).toEqual(['58px']);
    fresh();
    const floor = setup({ board: () => 5000 });
    render(<Grid />);
    expect(floor.values('--cell')).toEqual(['48px', '64px', '48px']);
    fresh();
    // board ends at 400 + 6 cell
    const follows = setup({ viewport: { width: 1000, height: 760 }, board: (c) => 400 + 6 * c });
    render(<Grid />);
    // 784 + 8 - 760 = 32 -> 64 - 5.3 -> 58; 748 + 8 fits
    expect(follows.values('--cell')).toEqual(['48px', '64px', '58px']);
  });

  test('refits on resize and key changes only', () => {
    const layout = setup();
    const { rerender } = render(<Grid keys={[1]} />);
    layout.clear();
    layout.resize();
    expect(layout.values('--cell')).toEqual(['48px', '64px']);
    layout.clear();
    rerender(<Grid keys={[1]} />);
    expect(layout.calls).toEqual([]);
    rerender(<Grid keys={[2]} />);
    expect(layout.values('--cell')).toEqual(['48px', '64px']);
  });

  test("watches the section's parent and web fonts; nothing refits after unmount", () => {
    const layout = setup();
    const { unmount } = render(<Grid />);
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

describe('useSearchFit: Next in its place or below', () => {
  const misplaced = (rest: Setup) => {
    moves.length = 0;
    setup(rest);
    render(<Solved />);
    const result = [...moves];
    fresh();
    return result;
  };
  const button = (el: Element) => has(el, 'answer-button');

  test('it moves below when a word of its label sticks out', () => {
    expect(misplaced({})).toEqual([]);
    expect(misplaced({ scrollWidth: (el) => (button(el) ? 1 : undefined) })).toEqual([true]);
    expect(misplaced({ scrollWidth: (el) => (button(el) ? 0.5 : undefined) })).toEqual([]);
  });

  test('it moves below when it runs out of the window or its column', () => {
    const at = (box: Partial<DOMRect>, holder?: Partial<DOMRect>) =>
      misplaced({
        rect: (el) => (button(el) ? box : has(el, 'ws-side') ? holder : undefined),
      });
    expect(at({ left: 900, right: 1000 }, { left: 0, right: 1000 })).toEqual([]);
    expect(at({ left: 900, right: 1001 }, { left: 0, right: 1001 })).toEqual([true]);
    expect(at({ left: -1, right: 100 }, { left: -1, right: 1000 })).toEqual([true]);
    expect(at({ left: 500, right: 700 }, { left: 520, right: 1000 })).toEqual([true]);
    expect(at({ left: 500, right: 700 }, { left: 400, right: 690 })).toEqual([true]);
    expect(at({ left: 500, right: 700 }, { left: 500, right: 700 })).toEqual([]);
  });

  test('it moves below when it covers the letter grid', () => {
    const at = (box: Partial<DOMRect>) =>
      misplaced({
        rect: (el) =>
          button(el)
            ? box
            : has(el, 'ws-side')
              ? { left: 0, right: 1000 }
              : has(el, 'ws-board')
                ? { left: 0, right: 400, top: 0, bottom: 400 }
                : undefined,
      });
    expect(at({ left: 300, right: 500, top: 100, bottom: 150 })).toEqual([true]);
    expect(at({ left: 400, right: 500, top: 100, bottom: 150 })).toEqual([]);
    expect(at({ left: 300, right: 500, top: 400, bottom: 450 })).toEqual([]);
  });

  test('once below it stays there until the window or the text size changes', () => {
    moves.length = 0;
    const viewport = { width: 1000, height: 800 };
    const layout = setup({ viewport, scrollWidth: (el) => (button(el) ? 1 : undefined) });
    render(<Solved />);
    expect(moves).toEqual([true]);
    // Below: the lesson's own changes (observer, same window) refit only.
    layout.clear();
    act(() => layout.observe());
    act(() => layout.resize());
    expect(moves).toEqual([true]);
    expect(layout.values('--cell')).toEqual(['48px', '64px', '48px', '64px']);
    // A new window size: Next goes back, is checked again and (still too wide) moves again.
    viewport.width = 900;
    act(() => layout.resize());
    expect(moves).toEqual([true, false, true]);
    // A new text size does the same.
    act(() => section().style.setProperty('font-size', '20px'));
    act(() => layout.resize());
    expect(moves).toEqual([true, false, true, false, true]);
  });
});
