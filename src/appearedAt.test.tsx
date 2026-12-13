import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { createRef, useLayoutEffect } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { GrownUpWindow } from './account/windows/GrownUpWindow';
import CourseChoice from './CourseChoice';
import HintDialog from './HintDialog';
import { copy } from './i18n';
import PexesoView from './logic/PexesoView';
import { gameFromCards, PEXESO_PICTURES } from './logic/pexeso';
import StreakOffer from './progress/StreakOffer';
import { useAppearedAt } from './tapGuard';
import { releaseStrayTaps } from './useShadeClose';

// SCRUM-335 W2c (review RF-05): useAppearedAt holds each screen's "when did I appear" time.
// Per screen, a pointer tap 599 ms after it appeared is ignored and one at 601 ms counts.

const t = copy.en;
let now = 1000;
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
// A shade tap that closes swallows stray taps for a while; the next test starts without.
afterEach(releaseStrayTaps);
const tap = (el: Element) => fireEvent.click(el, { detail: 1 });
/** Renders at `now`, so the screen appears at 1000. */
const after = (ms: number) => {
  now = 1000 + ms;
};

describe('useAppearedAt', () => {
  test('the time of the first effect, again when the reset key changes, not on a re-render', () => {
    const { result, rerender } = renderHook(({ key }) => useAppearedAt({ resetKey: key }), {
      initialProps: { key: 'a' },
    });
    expect(result.current.current).toBe(1000);
    now = 1500;
    rerender({ key: 'a' });
    expect(result.current.current).toBe(1000);
    rerender({ key: 'b' });
    expect(result.current.current).toBe(1500);
  });

  test('layout: taken in the layout effect, the same time on mount', () => {
    const { result } = renderHook(() => useAppearedAt({ layout: true }));
    expect(result.current.current).toBe(1000);
  });

  // W3c follow-up 8: what the option is for. A later layout effect of the same screen (before
  // paint) already sees the time with `layout`, and still sees null without it.
  test.each([
    [true, 1000],
    [false, null],
  ])('layout %s: a later layout effect of the screen reads %s', (layout, seen) => {
    const read: (number | null)[] = [];
    function Screen() {
      const at = useAppearedAt({ layout });
      useLayoutEffect(() => {
        read.push(at.current);
      }, [at]);
      return null;
    }
    render(<Screen />);
    expect(read).toEqual([seen]);
  });
});

describe('599 ms after appearing a tap is ignored, at 601 ms it counts', () => {
  test.each([599, 601])('Pexeso card at %i ms', (ms) => {
    const onTap = vi.fn();
    render(
      <PexesoView
        t={t}
        level={6}
        game={gameFromCards([...PEXESO_PICTURES.slice(0, 6), ...PEXESO_PICTURES.slice(0, 6)])}
        signedIn={false}
        headingRef={createRef()}
        helpRef={createRef()}
        helpOpen={false}
        onTap={onTap}
        onHelp={vi.fn()}
      />,
    );
    after(ms);
    tap(screen.getByRole('button', { name: /^Card 1\b/ }));
    expect(onTap).toHaveBeenCalledTimes(ms > 600 ? 1 : 0);
  });

  test.each([599, 601])('profile Sign out window at %i ms', (ms) => {
    render(
      <GrownUpWindow
        t={t.account}
        kind="sign-out"
        random={() => 0}
        triggerRef={createRef()}
        onClose={vi.fn()}
        onSignedOut={vi.fn()}
      />,
    );
    const dialog = screen.getByRole('dialog');
    after(ms);
    tap(within(dialog).getByRole('button', { name: 'Sign out' }));
    const alert = within(dialog).getByRole('alert');
    if (ms > 600) expect(alert).toHaveTextContent('Type the answer first.');
    else expect(alert).toBeEmptyDOMElement();
  });

  test.each([599, 601])('Streak offer, the offer and then the next step, at %i ms', (ms) => {
    render(
      <StreakOffer
        t={t.points}
        offer={{ streak: 3, missed: 1, cost: 10 }}
        points={100}
        onAnswered={vi.fn()}
        onClose={vi.fn()}
        onWarm={vi.fn()}
      />,
    );
    const offer = () => document.querySelector('.streak-offer')!;
    const main = () => offer().querySelector<HTMLElement>('.streak-offer-actions .primary')!;
    const back = () => offer().querySelector<HTMLElement>('.streak-offer-actions .secondary')!;
    after(ms);
    tap(main());
    if (ms < 600) {
      expect(offer()).toHaveClass('step-offer');
      return;
    }
    expect(offer()).toHaveClass('step-confirm');
    // The confirm step appeared at 1601: its own settle time.
    now += 599;
    tap(back());
    expect(offer()).toHaveClass('step-confirm');
    now += 2;
    tap(back());
    expect(offer()).toHaveClass('step-offer');
  });

  test.each([599, 601])('a dialog with a settle time (shade tap) at %i ms', (ms) => {
    const onClose = vi.fn();
    render(
      <HintDialog
        title="Help"
        closeLabel="Close"
        closeOnShade
        settleMs={600}
        onClose={onClose}
        triggerRef={createRef()}
      >
        <p>text</p>
      </HintDialog>,
    );
    const shade = document.querySelector('.hint-backdrop')!;
    after(ms);
    fireEvent.pointerDown(shade);
    fireEvent.pointerUp(shade);
    tap(shade);
    expect(onClose).toHaveBeenCalledTimes(ms > 600 ? 1 : 0);
  });

  test.each([599, 601])('course choice after Stop at %i ms; without Stop at once', (ms) => {
    const onChoose = vi.fn();
    const props = {
      t,
      headingRef: createRef<HTMLHeadingElement>(),
      onChoose,
      onBearPicks: vi.fn(),
      onGamesForTwo: vi.fn(),
      signedOut: false,
      signedIn: false,
    };
    const { rerender } = render(<CourseChoice {...props} settleSince={1000} />);
    after(ms);
    tap(document.querySelector('.subject-maths')!);
    expect(onChoose).toHaveBeenCalledTimes(ms > 600 ? 1 : 0);
    onChoose.mockClear();
    rerender(<CourseChoice {...props} settleSince={null} />);
    now = 1000;
    tap(document.querySelector('.subject-maths')!);
    expect(onChoose).toHaveBeenCalledTimes(1);
  });
});
