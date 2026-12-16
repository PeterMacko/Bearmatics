import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import HintDialog from './HintDialog';
import { SCREEN_SETTLE_MS } from './tapGuard';
import { releaseStrayTaps } from './useShadeClose';

// SCRUM-430 review (rv-app #1): the window's × closes like a shade tap when the window has
// `closeOnShade` or `settleMs`: the second tap of a double tap on × must not press what the
// window uncovered (at 320x568 the public games window's × lies over the hub's "15 pictures").
// Windows without either keep the plain close (nothing swallowed after it).

let now = 1000;
const wait = (ms: number) => {
  now += ms;
  act(() => vi.advanceTimersByTime(ms));
};

beforeEach(() => {
  now = 1000;
  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  releaseStrayTaps();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function Page({ closeOnShade, settleMs }: { closeOnShade?: boolean; settleMs?: number }) {
  const [open, setOpen] = useState(true);
  const [pressed, setPressed] = useState(0);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={opener} type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <button type="button" onClick={() => setPressed((n) => n + 1)}>
        Under the x {pressed}
      </button>
      {open && (
        <HintDialog
          title="Window"
          closeLabel="Close window"
          onClose={() => setOpen(false)}
          triggerRef={opener}
          closeOnShade={closeOnShade}
          settleMs={settleMs}
        >
          <p>Text</p>
        </HintDialog>
      )}
    </>
  );
}

const x = () => screen.getByRole('button', { name: 'Close window' });
const under = () => screen.getByRole('button', { name: /Under the x/ });

describe('× close', () => {
  test.each([
    ['closeOnShade + settleMs', { closeOnShade: true, settleMs: SCREEN_SETTLE_MS }],
    ['closeOnShade only', { closeOnShade: true }],
    ['settleMs only', { settleMs: SCREEN_SETTLE_MS }],
  ])('%s: a pointer × close swallows the second tap of a double tap', (_, props) => {
    render(<Page {...props} />);
    wait(SCREEN_SETTLE_MS + 100);
    fireEvent.click(x(), { detail: 1 });
    expect(screen.queryByRole('dialog')).toBeNull();
    // The second tap lands on what the window uncovered: swallowed (mousedown and click).
    fireEvent.mouseDown(under());
    fireEvent.click(under(), { detail: 2 });
    fireEvent.click(under(), { detail: 1 });
    expect(under()).toHaveTextContent('Under the x 0');
    // Keyboard activation is never a stray tap.
    fireEvent.click(under(), { detail: 0 });
    expect(under()).toHaveTextContent('Under the x 1');
    // After the settle time a tap works again.
    wait(SCREEN_SETTLE_MS + 50);
    fireEvent.click(under(), { detail: 1 });
    expect(under()).toHaveTextContent('Under the x 2');
  });

  test('keyboard × (detail 0) closes and swallows nothing', () => {
    render(<Page closeOnShade settleMs={SCREEN_SETTLE_MS} />);
    fireEvent.click(x(), { detail: 0 });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(under(), { detail: 1 });
    expect(under()).toHaveTextContent('Under the x 1');
  });

  test('with settleMs, a × tap in the first moment or a second press does not close', () => {
    render(<Page closeOnShade settleMs={SCREEN_SETTLE_MS} />);
    fireEvent.click(x(), { detail: 1 });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    wait(SCREEN_SETTLE_MS + 100);
    fireEvent.click(x(), { detail: 2 });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(x(), { detail: 1 });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('a window without closeOnShade/settleMs closes plainly (the next tap counts)', () => {
    render(<Page />);
    fireEvent.click(x(), { detail: 1 });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(under(), { detail: 1 });
    expect(under()).toHaveTextContent('Under the x 1');
  });
});
