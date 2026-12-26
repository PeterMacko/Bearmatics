// SCRUM-472: the character groups and families, against the lists approved in Jira (names copied
// from the ticket, not from the code).
import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { aboutCopy } from '../about/aboutCopy';
import { copy } from '../i18n';
import { pokemonNames } from '../i18n/logic';
import { POKEMON_PICTURES, type PokemonPicture } from '../logic/pexeso';
import { familyOf, GROUP_CHARACTERS, GROUP_PICTURE, isNameGroup, NAME_GROUPS } from './nameGroups';

const APPROVED = {
  favourites:
    'Pikachu, Charmander, Squirtle, Bulbasaur, Jigglypuff, Gengar, Snorlax, Eevee, Dragonite, Togepi, Magikarp, Poliwag, Oddish, Caterpie, Diglett',
  jungle:
    'Zarude, Celebi, Pikachu, Cramorant, Flapple, Hoothoot, Flygon, Pangoro, Drednaw, Falinks, Skwovet, Ariados, Wobbuffet, Meowth, Rillaboom, Inteleon, Gossifleur, Eldegoss, Arrokuda, Psyduck, Jigglypuff, Dedenne, Morpeko, Wooloo, Growlithe',
  mewtwo:
    'Mewtwo, Mew, Pikachu, Bulbasaur, Venusaur, Squirtle, Blastoise, Charizard, Psyduck, Golduck, Vulpix, Ninetales, Meowth, Gyarados, Seadra, Nidoqueen, Tentacruel, Vaporeon, Pidgeot, Scyther, Hitmonlee, Sandslash, Rhyhorn, Dewgong, Wigglytuff, Vileplume, Rapidash',
};

test('the groups have exactly the approved characters: 15, 25 and 27', () => {
  expect(NAME_GROUPS).toEqual(['favourites', 'jungle', 'mewtwo']);
  for (const group of NAME_GROUPS) {
    const characters = GROUP_CHARACTERS[group];
    expect(characters.map((id) => pokemonNames[id]).join(', ')).toBe(APPROVED[group]);
    expect(new Set(characters).size, group).toBe(characters.length);
    expect(characters, group).toContain(GROUP_PICTURE[group]);
  }
  expect(NAME_GROUPS.map((group) => GROUP_CHARACTERS[group].length)).toEqual([15, 25, 27]);
  expect(GROUP_PICTURE).toEqual({ favourites: 'pikachu', jungle: 'zarude', mewtwo: 'mewtwo' });
});

test('together the groups are the 60 characters of the Pexeso card set, each with a name', () => {
  const all = new Set(NAME_GROUPS.flatMap((group) => GROUP_CHARACTERS[group]));
  expect(POKEMON_PICTURES).toHaveLength(60);
  expect([...all].sort()).toEqual([...POKEMON_PICTURES].sort());
  expect(Object.keys(pokemonNames).sort()).toEqual([...POKEMON_PICTURES].sort());
});

test('families: the 9 approved pairs, everyone else alone (Mew and Mewtwo too)', () => {
  const byFamily = new Map<string, PokemonPicture[]>();
  for (const id of POKEMON_PICTURES)
    byFamily.set(familyOf(id), [...(byFamily.get(familyOf(id)) ?? []), id]);
  const shared = [...byFamily.values()].filter((ids) => ids.length > 1);
  expect(shared.map((ids) => ids.join('/')).sort()).toEqual([
    'bulbasaur/venusaur',
    'charmander/charizard',
    'eevee/vaporeon',
    'gossifleur/eldegoss',
    'jigglypuff/wigglytuff',
    'oddish/vileplume',
    'psyduck/golduck',
    'squirtle/blastoise',
    'vulpix/ninetales',
  ]);
  expect(byFamily.size).toBe(51);
});

test('isNameGroup accepts only the three group ids', () => {
  for (const group of NAME_GROUPS) expect(isNameGroup(group)).toBe(true);
  for (const x of ['Jungle', '', 'all', 'toString', null, undefined, 0, ['jungle']])
    expect(isNameGroup(x), String(x)).toBe(false);
});

test('the group names (EN, SK)', () => {
  expect(copy.en.nameGroupNames).toEqual({
    favourites: 'Favourites',
    jungle: 'Secrets of the Jungle',
    mewtwo: 'Mewtwo Strikes Back',
  });
  expect(copy.sk.nameGroupNames).toEqual({
    favourites: 'Obľúbené',
    jungle: 'Tajomstvá džungle',
    mewtwo: 'Mewtwo vracia úder',
  });
});

test('the rooms Worker’s own code never imports the groups (only the names game needs them)', () => {
  const files = ['rooms', 'shared', 'src/logic'].flatMap((dir) =>
    readdirSync(dir)
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => `${dir}/${file}`),
  );
  expect(files).toContain('src/logic/pexeso.ts');
  for (const file of files) expect(readFileSync(file, 'utf8'), file).not.toMatch(/nameGroups?'/);
});

test('About and What we store name the three groups, the 60 characters and what is remembered (EN, SK)', () => {
  for (const [language, characters, remembered] of [
    ['en', '60', 'For Pokémon names the app remembers on this device only which group'],
    ['sk', '60', 'Pre Mená Pokémonov si aplikácia pamätá len na tomto zariadení, ktorá skupina'],
  ] as const) {
    const about = aboutCopy[language];
    expect(about.topicLeads['pokemon-names']).toContain(characters);
    const line = about.lesson.filter((l) => l.includes(copy[language].nameGroups));
    expect(line, language).toHaveLength(1);
    for (const group of NAME_GROUPS)
      expect(line[0]).toContain(copy[language].nameGroupNames[group]);
    const { privacy } = copy[language].account;
    expect(privacy.filter((l) => l.startsWith(remembered))).toHaveLength(1);
  }
});
