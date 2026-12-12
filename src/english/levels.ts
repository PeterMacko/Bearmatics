/** English course level: 1-2 listen and choose (english/words.ts ListenLevel), 3 listen and write. */
export type EnglishLevel = 1 | 2 | 3;
export const ENGLISH_LEVELS: readonly EnglishLevel[] = [1, 2, 3];

/** SCRUM-399: the Pokémon names levels (4 = 2 name buttons, 5 = 4; english/pokemonNames.ts). */
export type NameLevel = 4 | 5;
