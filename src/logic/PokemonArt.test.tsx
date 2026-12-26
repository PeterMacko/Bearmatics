// SCRUM-386: the Pokémon set's art slot. Licensed files supplied by Peter when present, neutral
// numbered placeholders otherwise; never a drawn Pokémon.
import { render } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { copy } from '../i18n';
import { PexesoBack, PexesoFace } from './PexesoArt';
import { POKEMON_PICTURES, PEXESO_PICTURES, PEXESO_SETS, SET_PICTURES } from './pexeso';
import {
  CARD_ART_EXTENSIONS,
  PLACEHOLDER_COLOURS,
  PokemonBack,
  PokemonFace,
  cardArtUrl,
  heldArt,
  preloadRoomArt,
  preloadSetArt,
  type CardArtFiles,
} from './PokemonArt';

const markup = (ui: ReactElement) => {
  const { container, unmount } = render(ui);
  const html = container.innerHTML;
  unmount();
  return html;
};

const NAMES = POKEMON_PICTURES.flatMap((p) => [copy.en.pexeso.names[p], copy.sk.pexeso.names[p]]);

describe('art files (SCRUM-386)', () => {
  it('the resolver finds svg, png and webp files by id, and null when there is none', () => {
    for (const extension of ['svg', 'png', 'webp']) {
      const files = { [`./pokemon-cards/pikachu.${extension}`]: `/assets/p.${extension}` };
      expect(cardArtUrl(files, 'pikachu'), extension).toBe(`/assets/p.${extension}`);
      expect(cardArtUrl(files, 'eevee'), extension).toBeNull();
      expect(cardArtUrl(files, 'back'), extension).toBeNull();
    }
    expect(cardArtUrl({}, 'pikachu')).toBeNull();
    expect(cardArtUrl({ './pokemon-cards/back.webp': 'data:image/webp;base64,AA' }, 'back')).toBe(
      'data:image/webp;base64,AA',
    );
  });

  it('only exact names count; svg wins over png, png over webp', () => {
    const near: CardArtFiles = {
      './pokemon-cards/pikachu2.svg': 'x',
      './pokemon-cards/Pikachu.svg': 'x',
      './pokemon-cards/pikachu.gif': 'x',
      './pokemon-cards/pikachu.svg.png': 'x',
      './pokemon-cards/sub/pikachu.svg': 'x',
      './pikachu.svg': 'x',
    };
    expect(cardArtUrl(near, 'pikachu')).toBeNull();
    const all = {
      './pokemon-cards/eevee.webp': 'w',
      './pokemon-cards/eevee.png': 'p',
      './pokemon-cards/eevee.svg': 's',
    };
    expect(cardArtUrl(all, 'eevee')).toBe('s');
    expect(cardArtUrl({ ...all, './pokemon-cards/eevee.svg': '' }, 'eevee')).toBe('p');
    expect(CARD_ART_EXTENSIONS).toEqual(['svg', 'png', 'webp']);
  });

  it('the folder holds only the README and files of known ids, at most one per id', () => {
    const allowed = new Set(
      [...POKEMON_PICTURES, 'back'].flatMap((id) => CARD_ART_EXTENSIONS.map((e) => `${id}.${e}`)),
    );
    const files = readdirSync(join(dirname(fileURLToPath(import.meta.url)), 'pokemon-cards'));
    expect(files).toContain('README.md');
    for (const file of files) if (file !== 'README.md') expect(allowed, file).toContain(file);
    const ids = files.filter((f) => f !== 'README.md').map((f) => f.slice(0, f.lastIndexOf('.')));
    expect(ids.length, 'two files for one id').toBe(new Set(ids).size);
  });

  it('a present file shows as a decorative, not draggable image; others stay placeholders', () => {
    const files = {
      './pokemon-cards/gengar.png': '/assets/gengar-1a2b.png',
      './pokemon-cards/back.svg': '/assets/back-3c4d.svg',
    };
    const { container, unmount } = render(<PokemonFace picture="gengar" files={files} />);
    const img = container.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('/assets/gengar-1a2b.png');
    expect(img.getAttribute('alt')).toBe('');
    expect(img.getAttribute('aria-hidden')).toBe('true');
    expect(img.getAttribute('draggable')).toBe('false');
    expect(img).toHaveClass('pexeso-art-file');
    expect(img).not.toHaveClass('pexeso-set-back');
    expect(container.querySelector('svg')).toBeNull();
    unmount();

    const other = render(<PokemonFace picture="eevee" files={files} />);
    expect(other.container.querySelector('img')).toBeNull();
    expect(other.container.querySelector('svg')!.getAttribute('data-placeholder')).toBe('8');
    other.unmount();

    const back = render(<PokemonBack files={files} />);
    const backImg = back.container.querySelector('img')!;
    expect(backImg.getAttribute('src')).toBe('/assets/back-3c4d.svg');
    expect(backImg).toHaveClass('pexeso-set-back');
    expect(backImg.getAttribute('alt')).toBe('');
    expect(backImg.getAttribute('draggable')).toBe('false');
    back.unmount();
  });
});

describe('background preload of a room’s set (SCRUM-472, Pexeso with friends)', () => {
  const files = Object.fromEntries(
    [...POKEMON_PICTURES, 'back'].map((id) => [`./pokemon-cards/${id}.webp`, `/assets/${id}.webp`]),
  );
  it('the card back first at normal priority, then all 60 faces once each at low priority', () => {
    const load = vi.fn();
    const urls = preloadRoomArt('pokemon', files, load);
    expect(load.mock.calls[0]).toEqual(['/assets/back.webp']);
    expect(load.mock.calls.slice(1)).toEqual(
      POKEMON_PICTURES.map((id) => [`/assets/${id}.webp`, true]),
    );
    expect(urls).toEqual(load.mock.calls.map(([url]) => url));
  });
  it('only the files that are there; Classic and no files load nothing', () => {
    const load = vi.fn();
    expect(preloadRoomArt('classic', files, load)).toEqual([]);
    expect(preloadRoomArt('pokemon', {}, load)).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    const some = { './pokemon-cards/mew.webp': '/m.webp' };
    expect(preloadRoomArt('pokemon', some, load)).toEqual(['/m.webp']);
  });
  it('the browser is asked with fetchPriority low for the faces, before their src is set', () => {
    const asked: string[] = [];
    vi.stubGlobal(
      'Image',
      class {
        fetchPriority = 'auto';
        set src(url: string) {
          asked.push(`${this.fetchPriority} ${url}`);
        }
      },
    );
    preloadRoomArt('pokemon', {
      './pokemon-cards/back.webp': '/b.webp',
      './pokemon-cards/pikachu.webp': '/p.webp',
    });
    vi.unstubAllGlobals();
    expect(asked).toEqual(['auto /b.webp', 'low /p.webp']);
  });
  it('each preload lets the images of the one before go (they do not pile up)', () => {
    vi.stubGlobal(
      'Image',
      class {
        src = '';
      },
    );
    const only = (...ids: string[]) =>
      Object.fromEntries(ids.map((id) => [`./pokemon-cards/${id}.webp`, `/${id}.webp`]));
    preloadRoomArt('pokemon', only('back', 'mew'));
    expect(heldArt()).toEqual(['/back.webp', '/mew.webp']);
    preloadSetArt('pokemon', ['pikachu'], only('pikachu', 'back'));
    expect(heldArt()).toEqual(['/pikachu.webp', '/back.webp']);
    preloadRoomArt('pokemon', only('eevee'));
    expect(heldArt()).toEqual(['/eevee.webp']);
    // A set without files (the creator tries Classic) loads nothing and lets nothing go.
    preloadRoomArt('classic', only('mew'));
    expect(heldArt()).toEqual(['/eevee.webp']);
    vi.unstubAllGlobals();
  });
});

describe('placeholders (SCRUM-386)', () => {
  it('60 numbered placeholders: number = place in the list, the 15 colours in turn, distinct markup', () => {
    const drawings = POKEMON_PICTURES.map((picture, i) => {
      const { container, unmount } = render(<PokemonFace picture={picture} files={{}} />);
      const svg = container.querySelector('svg')!;
      expect(svg.getAttribute('aria-hidden'), picture).toBe('true');
      expect(svg.getAttribute('data-placeholder'), picture).toBe(String(i + 1));
      expect(svg.querySelector('text')!.textContent, picture).toBe(String(i + 1));
      expect(svg.querySelector('circle')!.getAttribute('fill'), picture).toBe(
        PLACEHOLDER_COLOURS[i % 15],
      );
      const html = svg.outerHTML;
      unmount();
      return html;
    });
    expect(new Set(drawings).size).toBe(60);
    expect(new Set(PLACEHOLDER_COLOURS).size).toBe(15);
  });

  it('PexesoFace delegates Pokémon ids; Classic faces are unchanged (no placeholder)', () => {
    // Whatever art files are there (none, some or all): PexesoFace draws what PokemonFace draws.
    for (const picture of POKEMON_PICTURES)
      expect(markup(<PexesoFace picture={picture} />), picture).toBe(
        markup(<PokemonFace picture={picture} />),
      );
    for (const picture of PEXESO_PICTURES) {
      const html = markup(<PexesoFace picture={picture} />);
      expect(html, picture).not.toContain('data-placeholder');
      expect(html, picture).not.toContain('<img');
    }
  });

  it('card backs: Classic = the paw back as before; Pokémon = its own back (file or placeholder)', () => {
    const paw = markup(<PexesoBack />);
    expect(markup(<PexesoBack set="classic" />)).toBe(paw);
    const pokemon = markup(<PexesoBack set="pokemon" />);
    expect(pokemon).toBe(markup(<PokemonBack />));
    expect(pokemon).not.toBe(paw);
    expect(pokemon).toContain('pexeso-set-back');
    expect(paw).not.toContain('pexeso-set-back');
    expect(pokemon).toContain('aria-hidden="true"');
    // Without a back file: the placeholder back.
    const placeholder = markup(<PokemonBack files={{}} />);
    expect(placeholder).toContain('data-placeholder="back"');
    expect(placeholder).toContain('class="pexeso-set-back"');
    // No face of either set looks like the set's back.
    for (const set of PEXESO_SETS)
      for (const picture of SET_PICTURES[set]) {
        expect(markup(<PexesoFace picture={picture} />)).not.toBe(pokemon);
        expect(markup(<PexesoFace picture={picture} />)).not.toBe(placeholder);
      }
  });

  it('no Pokémon name, picture or link anywhere in the placeholder art', () => {
    // The placeholders themselves (no files), whatever the folder holds.
    const art = [
      ...POKEMON_PICTURES.map((picture) => markup(<PokemonFace picture={picture} files={{}} />)),
      markup(<PokemonBack files={{}} />),
    ];
    for (const html of art) {
      const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
      for (const text of doc.querySelectorAll('text'))
        expect(text.textContent, html).toMatch(/^([1-9]|[1-5][0-9]|60)$/);
      const words = (doc.body.textContent ?? '').toLowerCase();
      for (const name of [...NAMES, 'pokémon', 'pokemon', 'poké', 'poke'])
        expect(words, name).not.toContain(name.toLowerCase());
      for (const banned of ['<image', 'href', 'url(', '<img', '<use'])
        expect(html).not.toContain(banned);
    }
  });
});

const css = (file: string) =>
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../styles', file), 'utf8');
/**
 * The declarations that `selector` gets from a style sheet: every rule whose selector list holds
 * exactly `selector` (comments removed; later rules win, like the cascade at equal specificity).
 */
const rule = (sheet: string, selector: string) => {
  const out = new Map<string, string>();
  const text = sheet.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, prelude, body] of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!prelude.split(',').some((s) => s.trim() === selector)) continue;
    for (const d of body.split(';').map((x) => x.trim()))
      if (d) out.set(d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim());
  }
  return out;
};

describe('long press on an art file (SCRUM-386 review M1)', () => {
  it('the image is never the touch target: pointer-events none, no callout or selection (as the bear)', () => {
    const art = rule(css('pexeso.css'), '.pexeso-art-file');
    expect(art.get('pointer-events')).toBe('none');
    const bear = rule(css('bear-moods.css'), '.bear');
    for (const property of ['-webkit-touch-callout', 'user-select', '-webkit-user-select']) {
      expect(bear.get(property), `bear ${property}`).toBe('none');
      expect(art.get(property), property).toBe('none');
    }
  });
  it('every supplied file (face and back) is drawn with that class', () => {
    const files = { './pokemon-cards/pikachu.png': '/p.png', './pokemon-cards/back.png': '/b.png' };
    for (const html of [
      markup(<PokemonFace picture="pikachu" files={files} />),
      markup(<PokemonBack files={files} />),
    ]) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const images = [...doc.querySelectorAll('img')];
      expect(images).toHaveLength(1);
      expect(images[0].classList.contains('pexeso-art-file')).toBe(true);
    }
  });
});

describe('art files keep their proportions (SCRUM-386 review)', () => {
  it('help window and board: an image file is scaled to fit, never stretched or cropped', () => {
    const sheet = css('pexeso.css');
    expect(rule(sheet, '.pexeso-help-card img').get('object-fit')).toBe('contain');
    expect(rule(sheet, '.pexeso-face img').get('object-fit')).toBe('contain');
  });
});
