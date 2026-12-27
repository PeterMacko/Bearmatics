/**
 * English course level: 1-2 listen and choose (english/words.ts ListenLevel), 3 listen and write,
 * 4-5 Pokémon names (SCRUM-399, english/pokemonNames.ts).
 */
export type EnglishLevel = 1 | 2 | 3 | 4 | 5;
export const ENGLISH_LEVELS: readonly EnglishLevel[] = [1, 2, 3, 4, 5];

/** SCRUM-399: the Pokémon names levels (4 = 2 name buttons, 5 = 4; english/pokemonNames.ts). */
export type NameLevel = 4 | 5;

/** Whether `level` is one of the Pokémon names levels. */
export const isNameLevel = (level: unknown): level is NameLevel => level === 4 || level === 5;
