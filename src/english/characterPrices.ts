// SCRUM-484: card prices for the character info window (Cardmarket, via TCGdex).
// Written by scripts/refresh_character_info.py (see its header): do not edit by hand.
// Only CharacterPrice.tsx uses this file (README: how to leave the prices out).
import type { PokemonPicture } from '../logic/pexeso';

/** The month of every price below (year-month). */
export const PRICE_MONTH = '2026-12';

export type CharacterPrices = Readonly<{
  /** The median trend price of all its cards. */
  usualEur: number;
  /** The highest reliable 30-day average of one card. */
  rarestEur: number;
  /** How many different cards there are. */
  cards: number;
}>;

export const CHARACTER_PRICES: Readonly<Record<PokemonPicture, CharacterPrices>> = {
  pikachu: { usualEur: 7.99, rarestEur: 1161.87, cards: 219 },
  charmander: { usualEur: 1.45, rarestEur: 335.08, cards: 51 },
  squirtle: { usualEur: 2.42, rarestEur: 330.79, cards: 35 },
  bulbasaur: { usualEur: 2.27, rarestEur: 268.64, cards: 34 },
  jigglypuff: { usualEur: 0.84, rarestEur: 62.71, cards: 36 },
  gengar: { usualEur: 28.63, rarestEur: 3685.39, cards: 51 },
  snorlax: { usualEur: 10.73, rarestEur: 731.47, cards: 57 },
  eevee: { usualEur: 3.24, rarestEur: 504.62, cards: 110 },
  dragonite: { usualEur: 9.38, rarestEur: 363.28, cards: 46 },
  togepi: { usualEur: 1.33, rarestEur: 159.71, cards: 24 },
  magikarp: { usualEur: 1.95, rarestEur: 897.01, cards: 49 },
  poliwag: { usualEur: 0.39, rarestEur: 19.11, cards: 22 },
  oddish: { usualEur: 0.35, rarestEur: 19.98, cards: 29 },
  caterpie: { usualEur: 0.36, rarestEur: 110.02, cards: 23 },
  diglett: { usualEur: 0.18, rarestEur: 68.02, cards: 24 },
  zarude: { usualEur: 0.29, rarestEur: 17.25, cards: 12 },
  celebi: { usualEur: 24.23, rarestEur: 1037.33, cards: 36 },
  cramorant: { usualEur: 0.57, rarestEur: 9.26, cards: 17 },
  flapple: { usualEur: 2.2, rarestEur: 17.63, cards: 12 },
  hoothoot: { usualEur: 0.17, rarestEur: 14.13, cards: 19 },
  flygon: { usualEur: 3.94, rarestEur: 95.98, cards: 29 },
  pangoro: { usualEur: 0.15, rarestEur: 2.11, cards: 14 },
  drednaw: { usualEur: 0.46, rarestEur: 18.15, cards: 14 },
  falinks: { usualEur: 0.06, rarestEur: 7.4, cards: 14 },
  skwovet: { usualEur: 0.04, rarestEur: 6.98, cards: 11 },
  ariados: { usualEur: 0.19, rarestEur: 58.08, cards: 20 },
  wobbuffet: { usualEur: 1.69, rarestEur: 46.78, cards: 24 },
  meowth: { usualEur: 0.98, rarestEur: 68.68, cards: 50 },
  rillaboom: { usualEur: 1.31, rarestEur: 34.19, cards: 20 },
  inteleon: { usualEur: 2.45, rarestEur: 28.04, cards: 18 },
  gossifleur: { usualEur: 0.07, rarestEur: 8.55, cards: 9 },
  eldegoss: { usualEur: 0.32, rarestEur: 8.6, cards: 12 },
  arrokuda: { usualEur: 0.04, rarestEur: 5.77, cards: 8 },
  psyduck: { usualEur: 3.79, rarestEur: 507.74, cards: 33 },
  dedenne: { usualEur: 0.72, rarestEur: 31.92, cards: 31 },
  morpeko: { usualEur: 1.44, rarestEur: 45.51, cards: 37 },
  wooloo: { usualEur: 0.08, rarestEur: 4.9, cards: 10 },
  growlithe: { usualEur: 0.49, rarestEur: 75.2, cards: 40 },
  mewtwo: { usualEur: 17.13, rarestEur: 4675, cards: 77 },
  mew: { usualEur: 64.49, rarestEur: 4675, cards: 61 },
  venusaur: { usualEur: 18.23, rarestEur: 436.68, cards: 42 },
  blastoise: { usualEur: 16.8, rarestEur: 430.97, cards: 45 },
  charizard: { usualEur: 33.16, rarestEur: 4270.51, cards: 93 },
  golduck: { usualEur: 0.53, rarestEur: 64.01, cards: 24 },
  vulpix: { usualEur: 0.41, rarestEur: 82.81, cards: 40 },
  ninetales: { usualEur: 3.58, rarestEur: 222.99, cards: 45 },
  gyarados: { usualEur: 9.41, rarestEur: 844.15, cards: 59 },
  seadra: { usualEur: 0.59, rarestEur: 86.91, cards: 24 },
  nidoqueen: { usualEur: 2.14, rarestEur: 307.78, cards: 21 },
  tentacruel: { usualEur: 1.14, rarestEur: 126.51, cards: 18 },
  vaporeon: { usualEur: 7.78, rarestEur: 605.65, cards: 41 },
  pidgeot: { usualEur: 6.35, rarestEur: 117.66, cards: 32 },
  scyther: { usualEur: 1.12, rarestEur: 56.69, cards: 33 },
  hitmonlee: { usualEur: 0.9, rarestEur: 220.67, cards: 18 },
  sandslash: { usualEur: 0.56, rarestEur: 74.62, cards: 20 },
  rhyhorn: { usualEur: 0.2, rarestEur: 61.99, cards: 24 },
  dewgong: { usualEur: 0.69, rarestEur: 180.17, cards: 18 },
  wigglytuff: { usualEur: 2.33, rarestEur: 61.83, cards: 36 },
  vileplume: { usualEur: 7.55, rarestEur: 143.6, cards: 24 },
  rapidash: { usualEur: 1.04, rarestEur: 113.48, cards: 33 },
};
