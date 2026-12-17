import { render } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import HoneyIcon from './HoneyIcon';
import HoneyPour, { pourPlan } from './HoneyPour';
import { honeyTier, TIER_DAYS } from './tier';

describe('HoneyIcon', () => {
  test('is decorative and as tall as `size`; one jar is narrower than three jars or the hive', () => {
    const width = (days: number) => {
      const { container } = render(<HoneyIcon days={days} size={28} />);
      const svg = container.querySelector('svg')!;
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.getAttribute('height')).toBe('28');
      return Number(svg.getAttribute('width'));
    };
    expect(width(1)).toBe(19);
    expect(width(30)).toBe(26);
    expect(width(120)).toBe(26);
  });

  test('faded and frozen looks', () => {
    const { container } = render(
      <>
        <HoneyIcon days={14} look="faded" />
        <HoneyIcon days={14} look="frozen" />
        <HoneyIcon days={150} look="frozen" />
      </>,
    );
    const [faded, frozen, hive] = container.querySelectorAll('svg');
    expect(faded.classList).toContain('faded');
    expect(frozen.querySelectorAll('.honey-crystal').length).toBeGreaterThan(0);
    expect(frozen.querySelectorAll('.honey-sparkle').length).toBe(3);
    expect(hive.querySelector('.honey-zzz')).not.toBeNull();
  });
});

describe('pourPlan ends on the picture of the milestone day', () => {
  test.each(TIER_DAYS.filter((d) => d < 120))('%i days', (to) => {
    const tier = honeyTier(to);
    if (tier.kind !== 'jars') throw new Error('jars expected');
    const plan = pourPlan(to);
    // Jars that leave (move out) do not count; every other jar ends in its slot.
    const stay = plan.jars.filter((jar) => jar.move?.name !== 'honey-mv-out-right');
    const at = Object.fromEntries(stay.map((jar) => [jar.slot, jar.fill]));
    expect(at).toEqual({
      front: tier.front,
      ...(tier.backLeft ? { backLeft: tier.backLeft } : {}),
      ...(tier.backRight ? { backRight: tier.backRight } : {}),
    });
    expect(plan.pour).not.toBeNull();
    expect(plan.jars.filter((jar) => jar.rise)).toHaveLength(1);
  });

  test.each([30, 40, 60, 80])(
    '%i: the stream paints over both back jars and pours into the open neck of the front jar',
    (to) => {
      const { container } = render(<HoneyPour from={to - 1} to={to} line="x" onDone={() => {}} />);
      const stream = container.querySelector('.honey-stream')!;
      expect(stream).not.toBeNull();
      // The pouring jar: the one with the stream, its lid comes off and its neck is drawn.
      const pouring = stream.closest('.honey-slot')!;
      expect(pouring.querySelector('.honey-lid-off')).not.toBeNull();
      expect(pouring.querySelector('.honey-neck')).not.toBeNull();
      expect(pouring.querySelector('.honey-neck-front')).not.toBeNull();
      // Stream after the neck's opening, before the honey and the glass front (it enters the jar).
      const after = (a: Element, b: Element) =>
        Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING);
      expect(after(stream, pouring.querySelector('.honey-neck')!)).toBe(true);
      expect(after(pouring.querySelector('.honey-level')!, stream)).toBe(true);
      expect(after(pouring.querySelector('.honey-neck-front')!, stream)).toBe(true);
      // SVG paints in document order: both back jars come before the stream.
      const slots = [...container.querySelectorAll('.honey-slot')];
      const backs = slots.filter(
        (slot) => !slot.contains(stream) && !slot.classList.contains('front'),
      );
      expect(backs).toHaveLength(2);
      for (const back of backs) expect(after(stream, back)).toBe(true);
    },
  );

  test('6 and 14: the one jar opens with a neck and takes the stream', () => {
    for (const to of [6, 14]) {
      const { container, unmount } = render(
        <HoneyPour from={to - 1} to={to} line="x" onDone={() => {}} />,
      );
      const pouring = container.querySelector('.honey-stream')!.closest('.honey-slot')!;
      expect(pouring.classList).toContain('front');
      expect(pouring.querySelector('.honey-neck')).not.toBeNull();
      unmount();
    }
  });

  test('still pictures and reduced motion draw no neck (closed jars unchanged)', () => {
    const { container } = render(
      <>
        <HoneyIcon days={45} />
        <HoneyPour from={29} to={30} line="x" reduced onDone={() => {}} />
      </>,
    );
    expect(container.querySelector('.honey-neck')).toBeNull();
    expect(container.querySelector('.honey-stream')).toBeNull();
  });

  test('120: the hive pops out (no pipe)', () => {
    expect(pourPlan(120)).toEqual({ jars: [], pour: null, hive: true });
  });
});
