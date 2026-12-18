import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { copy, type Copy } from '../../i18n';
import RoomSettingsBlock, { SETTINGS_GAP_MS } from './RoomSettingsBlock';
import { levelLine, settingsUi } from './roomSettingsUi';
import type { RoomGame, RoomSettings } from './types';

// SCRUM-456/457: one settings block for every room game, driven by the per-game definitions:
// creator = one group per field (radios with a legend, the card-set tiles), the others = one
// read-only line (+ the card back for Pexeso) and a polite news line on a change. The Trail race
// cases are SCRUM-448/449's level-block tests (RaceLevelChoice), now through the generic block.

const en = copy.en;
const sk = copy.sk;
/** SCRUM-457 rv-app #2: the read-only line is in parts (none breaks inside): match it whole. */
const readLine = (text: string) => (_: string, el: Element | null) =>
  !!el?.classList.contains('room-settings-line') && el.textContent === text;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const block = (
  game: RoomGame,
  settings: RoomSettings,
  o: { creator?: boolean; onSettings?: (s: RoomSettings) => void; shownAt?: number; t?: Copy } = {},
) => (
  <RoomSettingsBlock
    t={o.t ?? en}
    game={game}
    settings={settings}
    creator={o.creator ?? true}
    onSettings={o.onSettings ?? (() => {})}
    shownAt={o.shownAt}
  />
);

describe('Trail race (SCRUM-448 level block through the generic block)', () => {
  test('creator: a radio group of L1-L4 with the one-player names, L1 chosen, arrows move it', () => {
    const onSettings = vi.fn();
    render(block('trail', { level: 9 }, { onSettings }));
    const group = screen.getByRole('group', { name: 'Level' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual([
      'Level 1 · 4×4',
      'Level 2 · 4×4 with walls',
      'Level 3 · 6×6',
      'Level 4 · 6×6 with walls',
    ]);
    expect(radios[0]).toBeChecked();
    // One radio group (same name): the browser moves the choice with the arrow keys.
    expect(new Set(radios.map((r) => (r as HTMLInputElement).name))).toEqual(
      new Set(['race-level']),
    );
    fireEvent.click(radios[2]);
    expect(onSettings).toHaveBeenCalledWith({ level: 11 });
  });
  test('SK names', () => {
    render(block('trail', { level: 12 }, { t: sk }));
    expect(screen.getByRole('radio', { name: 'Úroveň 4 · 6×6 so stenami' })).toBeChecked();
  });
  test('the others: one read-only line (no radios) and a polite "Level 3 chosen" on change', () => {
    const { rerender } = render(block('trail', { level: 9 }, { creator: false }));
    expect(screen.queryAllByRole('radio')).toEqual([]);
    expect(screen.getByText(readLine('Level 1 · 4×4'))).toHaveClass('race-level-line');
    expect(screen.getByRole('status')).toHaveTextContent('');
    rerender(block('trail', { level: 11 }, { creator: false }));
    expect(screen.getByText(readLine('Level 3 · 6×6'))).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Level 3 chosen');
    rerender(block('trail', { level: 10 }, { creator: false, t: sk }));
    expect(screen.getByRole('status')).toHaveTextContent('Zvolená úroveň 2');
    expect(levelLine(sk, 10)).toBe('Úroveň 2 · 4×4 so stenami');
  });
});

describe('Pexeso (SCRUM-457): Pictures 6/10/15 + Cards', () => {
  test.each([
    [
      'en',
      'Pictures',
      ['6 pictures', '10 pictures', '15 pictures'],
      'Cards',
      ['Classic', 'Pokémon'],
    ],
    [
      'sk',
      'Obrázky',
      ['6 obrázkov', '10 obrázkov', '15 obrázkov'],
      'Karty',
      ['Klasické', 'Pokémon'],
    ],
  ] as const)(
    '%s creator: two groups with legends, the server values checked',
    (lang, pics, sizes, cards, sets) => {
      const onSettings = vi.fn();
      vi.spyOn(performance, 'now').mockReturnValue(10_000);
      render(
        <RoomSettingsBlock
          t={copy[lang]}
          game="pexeso"
          settings={{ size: 10, set: 'pokemon' }}
          creator
          onSettings={onSettings}
        />,
      );
      const groups = screen.getAllByRole('group');
      expect(groups.map((g) => g.querySelector('legend')?.textContent)).toEqual([pics, cards]);
      const sizeRadios = within(screen.getByRole('group', { name: pics })).getAllByRole('radio');
      expect(sizeRadios.map((r) => r.getAttribute('aria-label'))).toEqual(sizes);
      expect(sizeRadios[1]).toBeChecked();
      const setRadios = within(screen.getByRole('group', { name: cards })).getAllByRole('radio');
      expect(setRadios.map((r) => r.closest('label')?.textContent)).toEqual(sets);
      expect(setRadios[1]).toBeChecked();
      // The tiles show the set's card back (decorative).
      for (const tile of screen.getAllByRole('radio', { name: /Classic|Klasické|Pokémon/ }))
        expect(tile.closest('label')?.querySelector('.card-set-back')).toHaveAttribute(
          'aria-hidden',
          'true',
        );
      // Each change sends the whole settings with the one field changed.
      vi.spyOn(performance, 'now').mockReturnValue(20_000);
      fireEvent.click(sizeRadios[2]);
      vi.spyOn(performance, 'now').mockReturnValue(21_000);
      fireEvent.click(setRadios[0]);
      expect(onSettings.mock.calls).toEqual([
        [{ size: 15, set: 'pokemon' }],
        [{ size: 10, set: 'classic' }],
      ]);
    },
  );
  test.each([
    [
      'en',
      { size: 10, set: 'pokemon' },
      '10 pictures · Pokémon cards',
      '15 pictures, Classic cards chosen',
    ],
    [
      'sk',
      { size: 10, set: 'pokemon' },
      '10 obrázkov · karty Pokémon',
      'Zvolené: 15 obrázkov, klasické karty',
    ],
  ] as const)(
    '%s others: one read-only line with the card back and polite news on change',
    (lang, s, line, news) => {
      const t = copy[lang];
      const { container, rerender } = render(block('pexeso', s, { creator: false, t }));
      expect(screen.queryAllByRole('radio')).toEqual([]);
      expect(screen.queryAllByRole('group')).toEqual([]);
      expect(screen.getByText(readLine(line))).toHaveClass('room-settings-line');
      // rv-app #2: the parts never break inside; a wrap is only possible at " · ".
      expect(
        [...container.querySelectorAll('.room-settings-part')].map((e) => e.textContent),
      ).toEqual(line.split(' · '));
      const back = container.querySelector('.room-settings-back')!;
      expect(back).toHaveAttribute('aria-hidden', 'true');
      expect(back).toHaveAttribute('data-set', 'pokemon');
      // The line comes after the card back in reading order and the news is empty on first look.
      expect(screen.getByRole('status')).toHaveTextContent('');
      rerender(block('pexeso', { size: 15, set: 'classic' }, { creator: false, t }));
      expect(screen.getByRole('status')).toHaveTextContent(news);
      expect(container.querySelector('.room-settings-back')).toHaveAttribute('data-set', 'classic');
      expect(container.querySelector('.room-settings')).toHaveAttribute('data-size', '15');
    },
  );
});

describe.each([
  ['pexeso', { size: 6, set: 'classic' }, { size: 10, set: 'classic' }],
  ['trail', { level: 9 }, { level: 11 }],
] as const)('%s: news only on a change', (game, a, b) => {
  test('nothing on the first look, a language change or the same settings again (reconnect)', () => {
    const { rerender } = render(block(game, a, { creator: false }));
    expect(screen.getByRole('status')).toHaveTextContent('');
    rerender(block(game, a, { creator: false, t: sk }));
    expect(screen.getByRole('status')).toHaveTextContent('');
    rerender(block(game, { ...a }, { creator: false, t: sk }));
    expect(screen.getByRole('status')).toHaveTextContent('');
    rerender(block(game, b, { creator: false, t: sk }));
    expect(screen.getByRole('status').textContent).toBe(settingsUi(game).chosen(sk, b));
    // The creator hears nothing (the radios show it).
    cleanup();
    const view = render(block(game, a));
    view.rerender(block(game, b));
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('SCRUM-449 taps and quick choices, for every field kind', () => {
  let now = 1000;
  beforeEach(() => {
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });
  const settle = () => {
    now += 700;
  };
  test('rv-app #3: the double tap that opened the waiting room does not choose a level; keyboard passes', () => {
    const onSettings = vi.fn();
    render(block('trail', { level: 9 }, { onSettings, shownAt: 1 }));
    const radios = screen.getAllByRole('radio');
    // The second click of a double tap (Chromium: on the radio itself, detail 2) ...
    fireEvent.click(radios[2], { detail: 2 });
    // ... and Firefox touch: a second detail-1 click right after the screen appeared.
    fireEvent.click(radios[2].closest('label')!, { detail: 1 });
    fireEvent.click(radios[1], { detail: 1 });
    expect(onSettings).not.toHaveBeenCalled();
    // Keyboard (detail 0) is never held back.
    fireEvent.click(radios[1], { detail: 0 });
    expect(onSettings).toHaveBeenCalledWith({ level: 10 });
    // After the settle time a deliberate tap chooses; a double tap's second click does not.
    settle();
    fireEvent.click(radios[3], { detail: 1 });
    fireEvent.click(radios[2], { detail: 2 });
    expect(onSettings.mock.calls).toEqual([[{ level: 10 }], [{ level: 12 }]]);
  });
  test.each(['duo-size', 'duo-cards'])(
    'Pexeso %s: the opening tap and a double tap change nothing; keyboard passes',
    (name) => {
      const onSettings = vi.fn();
      const { container } = render(
        block('pexeso', { size: 6, set: 'classic' }, { onSettings, shownAt: 1 }),
      );
      const radios = [...container.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)];
      fireEvent.click(radios[1], { detail: 2 });
      fireEvent.click(radios[1].closest('label')!, { detail: 1 });
      fireEvent.click(radios[1], { detail: 1 });
      expect(onSettings).not.toHaveBeenCalled();
      settle();
      fireEvent.click(radios[1], { detail: 2 });
      expect(onSettings).not.toHaveBeenCalled();
      fireEvent.click(radios[1], { detail: 0 });
      expect(onSettings).toHaveBeenCalledTimes(1);
      expect(onSettings.mock.calls[0][0]).toEqual(
        name === 'duo-size' ? { size: 10, set: 'classic' } : { size: 6, set: 'pokemon' },
      );
    },
  );
  test('rv-app #7: a new choice within 500 ms of the last is ignored; focus stays with the value that will be checked', () => {
    const onSettings = vi.fn();
    const { rerender } = render(block('trail', { level: 9 }, { onSettings }));
    settle();
    const radios = screen.getAllByRole('radio');
    // Arrow down twice quickly (keyboard: the browser moves focus, then clicks with detail 0).
    radios[1].focus();
    fireEvent.click(radios[1], { detail: 0 });
    now += 100;
    radios[2].focus();
    fireEvent.click(radios[2], { detail: 0 });
    expect(onSettings.mock.calls).toEqual([[{ level: 10 }]]);
    expect(radios[1]).toHaveFocus();
    // The server's level 10 arrives: checked and focus together on L2.
    rerender(block('trail', { level: 10 }, { onSettings }));
    expect(radios[1]).toBeChecked();
    expect(radios[1]).toHaveFocus();
    // 500 ms later the next choice goes.
    now += SETTINGS_GAP_MS - 100;
    radios[2].focus();
    fireEvent.click(radios[2], { detail: 0 });
    expect(onSettings.mock.calls).toEqual([[{ level: 10 }], [{ level: 11 }]]);
    // A server level that is not the focused one (e.g. it ignored that choice): focus follows.
    rerender(block('trail', { level: 12 }, { onSettings }));
    expect(radios[3]).toHaveFocus();
    expect(radios[3]).toBeChecked();
  });
  // SCRUM-457 rv-app #4: the server ignored a keyboard change (no new settings within ~1 s):
  // focus goes back to the checked (server) value, in both games; a server update or unmount
  // first clears that timer.
  describe('rv-app #4: focus after an ignored keyboard change', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const cases = [
      ['trail', { level: 9 }, 'race-level', { level: 10 }],
      ['pexeso', { size: 6, set: 'classic' }, 'duo-size', { size: 10, set: 'classic' }],
    ] as const;
    test.each(cases)('%s: no answer in 1 s: focus back on the checked value', (game, s, name) => {
      const onSettings = vi.fn();
      const { container } = render(block(game, s as RoomSettings, { onSettings }));
      settle();
      const radios = [...container.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)];
      radios[1].focus();
      fireEvent.click(radios[1], { detail: 0 });
      expect(onSettings).toHaveBeenCalledTimes(1);
      expect(radios[0]).toBeChecked();
      act(() => vi.advanceTimersByTime(900));
      expect(radios[1]).toHaveFocus();
      act(() => vi.advanceTimersByTime(200));
      expect(radios[0]).toHaveFocus();
      expect(radios[0]).toBeChecked();
    });
    test.each(cases)(
      '%s: the server answers in time: focus stays with it',
      (game, s, name, next) => {
        const onSettings = vi.fn();
        const { container, rerender, unmount } = render(
          block(game, s as RoomSettings, { onSettings }),
        );
        settle();
        const radios = [...container.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)];
        radios[1].focus();
        fireEvent.click(radios[1], { detail: 0 });
        act(() => vi.advanceTimersByTime(300));
        rerender(block(game, next as RoomSettings, { onSettings }));
        expect(radios[1]).toBeChecked();
        act(() => vi.advanceTimersByTime(2000));
        expect(radios[1]).toHaveFocus();
        // Unmount with a change pending: nothing left running.
        now += SETTINGS_GAP_MS;
        radios[2].focus();
        fireEvent.click(radios[2], { detail: 0 });
        unmount();
        expect(vi.getTimerCount()).toBe(0);
      },
    );
  });
  test('the block shows the server value: an ignored change snaps back (Pexeso cards)', () => {
    const onSettings = vi.fn();
    const { container, rerender } = render(
      block('pexeso', { size: 6, set: 'classic' }, { onSettings }),
    );
    settle();
    const [classic, pokemon] =
      container.querySelectorAll<HTMLInputElement>('input[name="duo-cards"]');
    pokemon.focus();
    fireEvent.click(pokemon, { detail: 0 });
    expect(onSettings).toHaveBeenCalledWith({ size: 6, set: 'pokemon' });
    // The server ignored it: its next snapshot still says Classic.
    rerender(block('pexeso', { size: 6, set: 'classic' }, { onSettings }));
    expect(classic).toBeChecked();
    expect(pokemon).not.toBeChecked();
    // A change of the other field keeps the server's card set.
    now += 600;
    fireEvent.click(container.querySelectorAll('input[name="duo-size"]')[2], { detail: 0 });
    expect(onSettings).toHaveBeenLastCalledWith({ size: 15, set: 'classic' });
  });
});
