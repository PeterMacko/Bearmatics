// SCRUM-472: the character groups of the Pokémon names game and the characters' families. Groups
// are lists of ids: the pictures, names and audio files belong to the characters (one of each, in
// every group). Only the names game uses them: Pexeso deals from all `POKEMON_PICTURES`, and the
// rooms Worker (which bundles src/logic/pexeso.ts) must not import this file.
import type { PokemonPicture } from '../logic/pexeso';

/** The groups in the order of their tiles; the first is the default. */
export const NAME_GROUPS = ['favourites', 'jungle', 'mewtwo'] as const;
export type NameGroup = (typeof NAME_GROUPS)[number];

export const isNameGroup = (x: unknown): x is NameGroup =>
  (NAME_GROUPS as readonly unknown[]).includes(x);

/** Each group's characters. Together they are all of `POKEMON_PICTURES` (nameGroups.test). */
export const GROUP_CHARACTERS: Readonly<Record<NameGroup, readonly PokemonPicture[]>> = {
  favourites: [
    'pikachu',
    'charmander',
    'squirtle',
    'bulbasaur',
    'jigglypuff',
    'gengar',
    'snorlax',
    'eevee',
    'dragonite',
    'togepi',
    'magikarp',
    'poliwag',
    'oddish',
    'caterpie',
    'diglett',
  ],
  jungle: [
    'zarude',
    'celebi',
    'pikachu',
    'cramorant',
    'flapple',
    'hoothoot',
    'flygon',
    'pangoro',
    'drednaw',
    'falinks',
    'skwovet',
    'ariados',
    'wobbuffet',
    'meowth',
    'rillaboom',
    'inteleon',
    'gossifleur',
    'eldegoss',
    'arrokuda',
    'psyduck',
    'jigglypuff',
    'dedenne',
    'morpeko',
    'wooloo',
    'growlithe',
  ],
  mewtwo: [
    'mewtwo',
    'mew',
    'pikachu',
    'bulbasaur',
    'venusaur',
    'squirtle',
    'blastoise',
    'charizard',
    'psyduck',
    'golduck',
    'vulpix',
    'ninetales',
    'meowth',
    'gyarados',
    'seadra',
    'nidoqueen',
    'tentacruel',
    'vaporeon',
    'pidgeot',
    'scyther',
    'hitmonlee',
    'sandslash',
    'rhyhorn',
    'dewgong',
    'wigglytuff',
    'vileplume',
    'rapidash',
  ],
};

/** The character on each group's tile. */
export const GROUP_PICTURE: Readonly<Record<NameGroup, PokemonPicture>> = {
  favourites: 'pikachu',
  jungle: 'zarude',
  mewtwo: 'mewtwo',
};

/**
 * Characters that look alike: a wrong name never comes from the shown character's family. Only
 * these share one (the first id names it); everyone else is alone (Mew and Mewtwo too).
 */
const FAMILIES: readonly (readonly [PokemonPicture, ...PokemonPicture[]])[] = [
  ['charmander', 'charizard'],
  ['squirtle', 'blastoise'],
  ['bulbasaur', 'venusaur'],
  ['jigglypuff', 'wigglytuff'],
  ['eevee', 'vaporeon'],
  ['oddish', 'vileplume'],
  ['psyduck', 'golduck'],
  ['vulpix', 'ninetales'],
  ['gossifleur', 'eldegoss'],
];

/** The family of a character: its family's first id, or its own id when it is alone. */
export const familyOf = (id: PokemonPicture): PokemonPicture =>
  FAMILIES.find((family) => family.includes(id))?.[0] ?? id;
