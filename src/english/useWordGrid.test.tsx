import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { fakeLayout, refits, type FakeLayout } from '../testing/fakeLayout';
import useWordGrid from './useWordGrid';

// SCRUM-335 RF-03: pins how the English word squares are sized (written before the fit hooks
// share their page measure). The layout is made up (jsdom has none).

let stop = () => {};
afterEach(() => stop());
/** jsdom's Range has no getClientRects (the hook then skips the font check): give it one. */
const textWidths = (widths: (word: string | null) => number[]) =>
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    value(this: Range) {
      return widths(this.startContainer.textContent).map((width) => ({ width }));
    },
  });
afterEach(() => {
  delete (Range.prototype as { getClientRects?: unknown }).getClientRects;
});
const fresh = () => {
  cleanup();
  stop();
  vi.restoreAllMocks();
};

const grid = () => document.querySelector<HTMLElement>('.word-options')!;
const width = () => parseFloat(grid().style.width);

function Words({ cols = 2, compact = false, keyValue = 'a' as unknown, refit = false }) {
  const ref = useWordGrid(keyValue, refit);
  const style = { gridTemplateColumns: Array(cols).fill('1fr').join(' '), columnGap: '10px' };
  return (
    <div className={compact ? 'compact-practice' : undefined}>
      <section>
        <form>
          <div ref={ref} className="word-options" style={style}>
            {['cat', 'dog'].map((word) => (
              <button
                key={word}
                type="button"
                className="word-option"
                style={{ padding: '0 10px' }}
              >
                {word}
              </button>
            ))}
          </div>
          <div className="answer-actions" />
        </form>
      </section>
    </div>
  );
}

type Setup = Partial<FakeLayout> & {
  /** Bottom of the grid for its width. */
  bottom?: (width: number) => number;
  actions?: number;
  parent?: number;
  button?: number;
};
const setup = ({ bottom, actions = 0, parent = 1000, button = 0, ...rest }: Setup = {}) => {
  const layout = fakeLayout({
    viewport: { width: 1200, height: 900 },
    clientWidth: (el) =>
      el.tagName === 'FORM' ? parent : el.classList.contains('word-option') ? button : undefined,
    rect: (el) => {
      if (el.classList.contains('word-options')) {
        const w = parseFloat((el as HTMLElement).style.width) || 0;
        return { width: w, left: 10, right: 10 + w, bottom: bottom ? bottom(w) : 100 };
      }
      if (el.classList.contains('answer-actions')) return { bottom: actions };
      return undefined;
    },
    ...rest,
  });
  stop = layout.stop;
  return layout;
};

describe('useWordGrid', () => {
  test('room enough: 440 px (340 on phones, 560 for one row of 4), font from the square', () => {
    const layout = setup();
    render(<Words />);
    expect(width()).toBe(440);
    expect(grid().style.minWidth).toBe('0px');
    expect(layout.values('--word-block')).toEqual(['440px']);
    // square (440 - 10) / 2 = 215 -> 215 / 6 = 35.8, at most 1.75 rem = 28
    expect(layout.values('--word-font')).toEqual(['28px']);
    fresh();
    setup();
    render(<Words compact />);
    expect(width()).toBe(340);
    fresh();
    const four = setup();
    render(<Words cols={4} />);
    expect(width()).toBe(560);
    // (560 - 30) / 4 = 132.5 -> 22.08
    expect(four.values('--word-font')).toEqual([`${132.5 / 6}px`]);
  });

  test('shrinks by the overflow (bottom + 8), 4x for one row of 4', () => {
    setup({ viewport: { width: 1200, height: 500 }, bottom: (w) => 100 + w });
    render(<Words />);
    // 540 + 8 - 500 = 48
    expect(width()).toBe(392);
    fresh();
    setup({ viewport: { width: 1200, height: 700 }, bottom: (w) => 100 + w / 2 });
    render(<Words cols={4} />);
    // 380 + 8 - 700 < 0: fits
    expect(width()).toBe(560);
    fresh();
    setup({ viewport: { width: 1200, height: 380 }, bottom: (w) => 100 + w / 2 });
    render(<Words cols={4} />);
    // 380 + 8 - 380 = 8 -> 560 - 32
    expect(width()).toBe(528);
  });

  test('the form parts and the page height count too; the page may be scrolled', () => {
    setup({ viewport: { width: 1200, height: 500 }, actions: 510 });
    render(<Words />);
    expect(width()).toBe(422);
    fresh();
    setup({ viewport: { width: 1200, height: 500 }, scrollHeight: () => 530 });
    render(<Words />);
    expect(width()).toBe(410);
    fresh();
    setup({ viewport: { width: 1200, height: 500 }, actions: 400 });
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(100);
    render(<Words />);
    expect(width()).toBe(432);
  });

  test('never narrower than 6.5 rem a square (or the form), never past the right edge', () => {
    setup({ viewport: { width: 1200, height: 300 }, bottom: () => 5000 });
    render(<Words />);
    // 2 x 6.5 x 16 + 10
    expect(width()).toBe(218);
    fresh();
    setup({ viewport: { width: 1200, height: 300 }, bottom: () => 5000, parent: 200 });
    render(<Words />);
    expect(width()).toBe(200);
    fresh();
    // right = 10 + 440 = 450 > 400 - 8: 440 - 58 = 382
    setup({ viewport: { width: 400, height: 900 } });
    render(<Words />);
    expect(width()).toBe(382);
  });

  test('the font shrinks until the widest word fits the button, never below 1 rem', () => {
    textWidths((word) => [word === 'dog' ? 200 : 50]);
    const layout = setup({ button: 150 });
    render(<Words />);
    // inner 150 - 20 = 130; 28 x 128 / 200 = 17.92 -> 17.9
    expect(layout.values('--word-font')).toEqual(['28px', '17.9px']);
    fresh();
    textWidths(() => [1000]);
    const tiny = setup({ button: 150 });
    render(<Words />);
    expect(tiny.values('--word-font')).toEqual(['28px', '16px']);
    fresh();
    textWidths(() => [60, 50]);
    const fits = setup({ button: 150 });
    render(<Words />);
    expect(fits.values('--word-font')).toEqual(['28px']);
  });

  test('refits on resize and when the key or refit changes', () => {
    const viewport = { width: 1200, height: 900 };
    const layout = setup({ viewport, bottom: (w) => 100 + w });
    const { rerender } = render(<Words />);
    expect(width()).toBe(440);
    viewport.height = 500;
    layout.resize();
    expect(width()).toBe(392);
    viewport.height = 520;
    rerender(<Words />);
    expect(width()).toBe(392);
    rerender(<Words refit />);
    // 100 + 440 + 8 - 520 = 28 (it starts from the largest again)
    expect(width()).toBe(412);
    viewport.height = 540;
    rerender(<Words refit keyValue="b" />);
    expect(width()).toBe(432);
  });
  test("watches the lesson section's parent, not web fonts; nothing refits after unmount", () => {
    const layout = setup();
    const { unmount } = render(<Words />);
    expect(layout.observed()).toEqual([document.querySelector('section')!.parentElement]);
    const after = refits(layout);
    expect(after.resize.length).toBeGreaterThan(0);
    expect(after.observer).toEqual(after.resize);
    // No font listener (the hook watches sizes only; the app uses system fonts).
    expect(after.fonts).toEqual([]);
    unmount();
    expect(layout.observed()).toEqual([]);
    expect(refits(layout)).toEqual({ resize: [], fonts: [], observer: [] });
  });
});
