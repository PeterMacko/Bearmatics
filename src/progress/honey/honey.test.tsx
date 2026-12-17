import { render } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import HoneyIcon from './HoneyIcon';
import { pourPlan } from './HoneyPour';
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

  test('120: the hive pops out (no pipe)', () => {
    expect(pourPlan(120)).toEqual({ jars: [], pour: null, hive: true });
  });
});
