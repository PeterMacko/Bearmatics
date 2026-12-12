// SCRUM-386: the Cards choice (Classic / Pokémon): names, checked state, change, native radios.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { copy } from '../i18n';
import CardSetChoice from './CardSetChoice';
import { PexesoBack } from './PexesoArt';
import type { PexesoSet } from './pexeso';

const show = (language: 'en' | 'sk', value: PexesoSet = 'classic', onChange = vi.fn()) =>
  render(<CardSetChoice t={copy[language]} name="cards" value={value} onChange={onChange} />);

describe('Cards choice (SCRUM-386)', () => {
  it.each([
    ['en', 'Cards', 'Classic', 'Pokémon'],
    ['sk', 'Karty', 'Klasické', 'Pokémon'],
  ] as const)(
    '%s: a group named by its legend, one radio per set named by the set',
    (l, g, c, p) => {
      show(l);
      const group = screen.getByRole('group', { name: g });
      const radios = within(group).getAllByRole('radio');
      expect(radios.map((r) => r.getAttribute('value'))).toEqual(['classic', 'pokemon']);
      expect(within(group).getByRole('radio', { name: c })).toBe(radios[0]);
      expect(within(group).getByRole('radio', { name: p })).toBe(radios[1]);
    },
  );

  it('the chosen set is checked, the other not; a new value moves the check', () => {
    const { rerender } = show('en', 'classic');
    expect(screen.getByRole('radio', { name: 'Classic' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Pokémon' })).not.toBeChecked();
    rerender(<CardSetChoice t={copy.en} name="cards" value="pokemon" onChange={() => undefined} />);
    expect(screen.getByRole('radio', { name: 'Classic' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Pokémon' })).toBeChecked();
  });

  it('choosing a set (radio or its tile) calls onChange with it; the chosen one does not', () => {
    const onChange = vi.fn();
    show('en', 'classic', onChange);
    fireEvent.click(screen.getByRole('radio', { name: 'Pokémon' }));
    expect(onChange).toHaveBeenLastCalledWith('pokemon');
    expect(onChange).toHaveBeenCalledTimes(1);
    // Controlled: the parent did not change the value, so Classic is still the chosen one.
    expect(screen.getByRole('radio', { name: 'Classic' })).toBeChecked();
    fireEvent.click(screen.getByText('Classic'));
    expect(onChange).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('Pokémon'));
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith('pokemon');
  });

  it('arrow keys: native radios of one group (the browser moves and chooses, like 5/10/20)', () => {
    // jsdom does not move between radios on arrow keys; real Chromium and Firefox do for radios
    // that share a name, are enabled and keep the default tab order (checked with Playwright:
    // ArrowRight/Left/Down/Up move the check and the focus, and each move fires the change).
    show('en', 'pokemon');
    const radios = screen.getAllByRole('radio') as HTMLInputElement[];
    expect(radios).toHaveLength(2);
    for (const radio of radios) {
      expect(radio.type).toBe('radio');
      expect(radio.name).toBe('cards');
      expect(radio.disabled).toBe(false);
      expect(radio.hasAttribute('tabindex')).toBe(false);
      expect(radio.closest('fieldset')).toBe(screen.getByRole('group'));
    }
    // Exactly one radio is checked, so Tab lands on it and the arrows start from there.
    expect(radios.filter((r) => r.checked)).toEqual([radios[1]]);
  });

  it('each tile shows its set’s card back, decorative; the name is the only text', () => {
    const { container } = show('sk');
    const tiles = container.querySelectorAll('label.card-set');
    expect(tiles).toHaveLength(2);
    const backs = [...tiles].map((tile) => tile.querySelector('.card-set-back')!);
    for (const back of backs) {
      expect(back).toHaveClass('pexeso-card');
      expect(back.getAttribute('data-state')).toBe('down');
      expect(back.getAttribute('aria-hidden')).toBe('true');
    }
    const markup = (set: PexesoSet) => render(<PexesoBack set={set} />).container.innerHTML;
    expect(backs[0].querySelector('.pexeso-face')!.innerHTML).toBe(markup('classic'));
    expect(backs[1].querySelector('.pexeso-face')!.innerHTML).toBe(markup('pokemon'));
    expect([...tiles].map((t) => t.textContent)).toEqual(['Klasické', 'Pokémon']);
  });

  it('the radios carry the given name and the optional class', () => {
    const { container } = render(
      <CardSetChoice
        t={copy.en}
        name="duo-cards"
        value="classic"
        className="extra"
        onChange={() => undefined}
      />,
    );
    expect(container.querySelector('fieldset')).toHaveClass('card-sets', 'extra');
    for (const radio of screen.getAllByRole('radio'))
      expect(radio.getAttribute('name')).toBe('duo-cards');
  });

  it('compact (SCRUM-390): the low tiles’ class; same group, radios and names', () => {
    const { container } = render(
      <CardSetChoice t={copy.sk} name="c" value="classic" compact onChange={() => undefined} />,
    );
    expect(container.querySelector('fieldset')).toHaveClass('card-sets', 'card-sets-compact');
    expect(screen.getByRole('group', { name: copy.sk.pexeso.cardSets })).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    show('en');
    expect(container.querySelector('fieldset')).toHaveClass('card-sets-compact');
    expect(document.querySelectorAll('.card-sets-compact')).toHaveLength(1);
  });
});
