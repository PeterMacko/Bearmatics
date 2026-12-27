// SCRUM-324: 15 card pictures + a card back, with SK/EN names (screen readers).
import { render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { copy } from '../i18n';
import { CLASSIC_ART_MAIN } from './classicArtMain.fixture';
import { PexesoBack, PexesoFace } from './PexesoArt';
import { PEXESO_PICTURES, PEXESO_SETS, POKEMON_PICTURES, SET_PICTURES } from './pexeso';

const keysDeep = (value: unknown, prefix = ''): string[] =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.entries(value).flatMap(([k, v]) => keysDeep(v, `${prefix}${k}.`))
    : [prefix];

describe('Pexeso pictures (SCRUM-324)', () => {
  it('15 different pictures, each a decorative svg with its own drawing', () => {
    expect(PEXESO_PICTURES).toHaveLength(15);
    expect(new Set(PEXESO_PICTURES).size).toBe(15);
    const drawings = PEXESO_PICTURES.map((picture) => {
      const { container, unmount } = render(<PexesoFace picture={picture} />);
      const svg = container.querySelector('svg')!;
      expect(svg.getAttribute('aria-hidden'), picture).toBe('true');
      expect(svg.children.length, picture).toBeGreaterThan(0);
      const html = svg.innerHTML;
      unmount();
      return html;
    });
    expect(new Set(drawings).size).toBe(15);
    const { container } = render(<PexesoBack />);
    expect(container.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    expect(drawings).not.toContain(container.querySelector('svg')!.innerHTML);
  });
  it('SK and EN name every picture, all names different', () => {
    for (const language of ['en', 'sk'] as const) {
      const names = PEXESO_PICTURES.map((p) => copy[language].pexeso.names[p]);
      expect(names.every((n) => n.length > 0)).toBe(true);
      expect(new Set(names).size, language).toBe(15);
    }
    expect(copy.sk.pexeso.names.boat).toBe('loďka');
    expect(copy.en.pexeso.names.umbrella).toBe('umbrella');
  });
  it('SCRUM-386: every picture of both sets has SK and EN names; Pokémon names are the same', () => {
    for (const set of PEXESO_SETS)
      for (const language of ['en', 'sk'] as const) {
        const names = SET_PICTURES[set].map((p) => copy[language].pexeso.names[p]);
        expect(
          names.every((n) => typeof n === 'string' && n.length > 0),
          set,
        ).toBe(true);
        expect(new Set(names).size, `${set} ${language}`).toBe(set === 'classic' ? 15 : 60);
      }
    for (const p of POKEMON_PICTURES) expect(copy.sk.pexeso.names[p]).toBe(copy.en.pexeso.names[p]);
    expect(copy.en.pexeso.names.pikachu).toBe('Pikachu');
    expect(copy.en.pexeso.setNames).toEqual({ classic: 'Classic', pokemon: 'Pokémon' });
    expect(copy.sk.pexeso.setNames).toEqual({ classic: 'Klasické', pokemon: 'Pokémon' });
    expect([copy.en.pexeso.cardSets, copy.sk.pexeso.cardSets]).toEqual(['Cards', 'Karty']);
  });
  it('SK and EN have the same Pexeso texts', () => {
    expect(keysDeep(copy.sk.pexeso)).toEqual(keysDeep(copy.en.pexeso));
    for (const level of [6, 7, 8] as const) {
      expect(copy.en.logicLevels[level]).toBe('Matching pairs');
      expect(copy.sk.logicLevels[level]).toBe('Pexeso');
    }
    expect([6, 7, 8].map((l) => copy.en.logicDetails[l as 6].split(' ')[0])).toEqual([
      '6',
      '10',
      '15',
    ]);
    expect([6, 7, 8].map((l) => copy.sk.logicDetails[l as 6].split(' ')[0])).toEqual([
      '6',
      '10',
      '15',
    ]);
  });
});

// SCRUM-386 review (app #8): the Classic faces and the paw back are pinned to main 3ed28e4's
// rendered markup (not to the app itself), as the components render it and as the board shows
// it (the board's face wrapper only gained the agreed data-set / data-picture).
describe('Classic art = main 3ed28e4 (SCRUM-386 review)', () => {
  const main = CLASSIC_ART_MAIN;
  it('the same 15 Classic pictures, in main’s order', () => {
    expect(main.commit).toBe('3ed28e4');
    expect([...SET_PICTURES.classic]).toEqual([...main.pictures]);
    expect([...PEXESO_PICTURES]).toEqual([...main.pictures]);
  });
  it.each(CLASSIC_ART_MAIN.pictures.map((picture) => [picture]))(
    '%s: PexesoFace renders main’s markup',
    (picture) => {
      expect(renderToStaticMarkup(<PexesoFace picture={picture} />)).toBe(main.faces[picture]);
    },
  );
  it('the paw back (no set and set="classic") renders main’s markup', () => {
    expect(renderToStaticMarkup(<PexesoBack />)).toBe(main.back);
    expect(renderToStaticMarkup(<PexesoBack set="classic" />)).toBe(main.back);
  });
});
