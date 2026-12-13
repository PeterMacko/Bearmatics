// SCRUM-386 review (app #6): a Logic menu that opens shows the card set remembered on this device
// in its very FIRST render, so no frame paints the set the menu showed before (changed meanwhile
// by Pexeso with a friend, or forgotten because the browser refuses storage). The Cards choice
// is wrapped to record the value of every render of the menu's choice.
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copy } from '../i18n';
import { button } from '../testing/ui';
import { openLogic } from '../testing/openCourse';
import { CARD_SET_KEY } from './cardSet';
import { PEXESO_SETS, type PexesoSet } from './pexeso';

const h = vi.hoisted(() => ({ renders: [] as string[] }));
vi.mock('./CardSetChoice', async (importOriginal) => {
  const real = await importOriginal<typeof import('./CardSetChoice')>();
  return {
    default: (props: Parameters<typeof real.default>[0]) => {
      if (props.name === 'pexeso-cards') h.renders.push(props.value);
      return real.default(props);
    },
  };
});

const OTHER = PEXESO_SETS.find((s) => s !== 'classic')!;
const en = copy.en.pexeso;

let now = 1000;
beforeEach(() => {
  now = 1000;
  h.renders.length = 0;
  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const level = (n: number) =>
  fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^Level ${n} ·`) }));
const setRadio = (set: PexesoSet) =>
  within(screen.getByRole('group', { name: en.cardSets })).getByRole('radio', {
    name: en.setNames[set],
  });
/** Leaves the menu and opens it again; returns the values of the choice's renders meanwhile. */
const reopen = (between?: () => void) => {
  // SCRUM-403: Back to Memory, then Matching pairs again.
  fireEvent.click(button('Back'));
  between?.();
  h.renders.length = 0;
  fireEvent.click(button(/^Matching pairs/));
  act(() => vi.advanceTimersByTime(50));
  return [...h.renders];
};

describe('the reopened menu shows the remembered set at once (no frame with the old one)', () => {
  it('the set changed on this device while the menu was closed (e.g. Pexeso with a friend)', () => {
    openLogic('en', 'matching-pairs');
    level(1);
    fireEvent.click(setRadio(OTHER));
    expect(localStorage.getItem(CARD_SET_KEY)).toBe(JSON.stringify(OTHER));
    const renders = reopen(() => localStorage.setItem(CARD_SET_KEY, '"classic"'));
    expect(renders.length).toBeGreaterThan(0);
    expect(renders).toEqual(renders.map(() => 'classic'));
    expect(setRadio('classic')).toBeChecked();
    // And back: the other set remembered, the first render shows it.
    const again = reopen(() => localStorage.setItem(CARD_SET_KEY, JSON.stringify(OTHER)));
    expect(again).toEqual(again.map(() => OTHER));
    expect(again.length).toBeGreaterThan(0);
  });

  it('blocked storage: after a choice that could not be remembered, the reopened menu shows Classic from its first render', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => undefined,
      key: () => null,
      length: 0,
      clear: () => undefined,
    });
    openLogic('en', 'matching-pairs');
    level(2);
    fireEvent.click(setRadio(OTHER));
    expect(setRadio(OTHER)).toBeChecked();
    const renders = reopen();
    expect(renders.length).toBeGreaterThan(0);
    expect(renders).toEqual(renders.map(() => 'classic'));
    expect(setRadio('classic')).toBeChecked();
  });

  it('within one opening the menu keeps the child’s choice (also re-rendered by other taps)', () => {
    localStorage.setItem(CARD_SET_KEY, '"classic"');
    openLogic('en', 'matching-pairs');
    level(1);
    fireEvent.click(setRadio(OTHER));
    level(2);
    level(3);
    expect(setRadio(OTHER)).toBeChecked();
    expect(h.renders.at(-1)).toBe(OTHER);
  });
});
