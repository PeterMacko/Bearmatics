import { afterEach, describe, expect, test, vi } from 'vitest';
import { copy } from '../../i18n';
import { CARD_SET_KEY, readCardSet, writeCardSet } from '../../logic/cardSet';
import { PEXESO_SIZE_KEY, RACE_LEVEL_KEY, readRemembered, remember } from './rememberedSettings';
import { settingsUi } from './roomSettingsUi';

// SCRUM-456/457: the remembered room settings (one helper for both games) and the public list row
// words from the settings definitions.

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('remembered settings', () => {
  test('a fresh device: 6 pictures, Classic, Level 1', () => {
    expect(readRemembered('pexeso')).toEqual({ size: 6, set: 'classic' });
    expect(readRemembered('trail')).toEqual({ level: 9 });
  });
  test("the creator's last values come back; one entry per field (JSON)", () => {
    remember('pexeso', { size: 15, set: 'pokemon' });
    remember('trail', { level: 11 });
    expect(readRemembered('pexeso')).toEqual({ size: 15, set: 'pokemon' });
    expect(readRemembered('trail')).toEqual({ level: 11 });
    expect(localStorage.getItem(PEXESO_SIZE_KEY)).toBe('15');
    expect(localStorage.getItem(CARD_SET_KEY)).toBe('"pokemon"');
    expect(localStorage.getItem(RACE_LEVEL_KEY)).toBe('11');
  });
  test('the card set is the one-player Pexeso entry (both directions)', () => {
    remember('pexeso', { size: 10, set: 'pokemon' });
    expect(readCardSet()).toBe('pokemon');
    writeCardSet('classic');
    expect(readRemembered('pexeso')).toEqual({ size: 10, set: 'classic' });
  });
  // SCRUM-457 rv-app #5: only the fields that changed are written, so a size change in the room
  // never writes the room's old set over a newer one-player choice (another tab).
  test('with the previous settings: only changed fields are written', () => {
    remember('pexeso', { size: 6, set: 'classic' });
    writeCardSet('pokemon'); // one-player Pexeso in another tab
    remember('pexeso', { size: 10, set: 'classic' }, { size: 6, set: 'classic' });
    expect(localStorage.getItem(PEXESO_SIZE_KEY)).toBe('10');
    expect(localStorage.getItem(CARD_SET_KEY)).toBe('"pokemon"');
    // A changed set is written.
    remember('pexeso', { size: 10, set: 'classic' }, { size: 10, set: 'pokemon' });
    expect(localStorage.getItem(CARD_SET_KEY)).toBe('"classic"');
  });
  test.each([
    ['7', '"gold"', '8'],
    ['"10"', '42', '"11"'],
    ['not json', 'not json', 'not json'],
    ['null', 'null', 'null'],
    ['[6]', '{"set":"pokemon"}', '[11]'],
  ])('junk values (%s, %s, %s) give each field its default', (size, set, level) => {
    localStorage.setItem(PEXESO_SIZE_KEY, size);
    localStorage.setItem(CARD_SET_KEY, set);
    localStorage.setItem(RACE_LEVEL_KEY, level);
    expect(readRemembered('pexeso')).toEqual({ size: 6, set: 'classic' });
    expect(readRemembered('trail')).toEqual({ level: 9 });
  });
  test('one bad field keeps the other', () => {
    localStorage.setItem(PEXESO_SIZE_KEY, '15');
    localStorage.setItem(CARD_SET_KEY, '"gold"');
    expect(readRemembered('pexeso')).toEqual({ size: 15, set: 'classic' });
  });
  test('blocked storage: reading gives the defaults, saving does not throw', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(readRemembered('pexeso')).toEqual({ size: 6, set: 'classic' });
    expect(readRemembered('trail')).toEqual({ level: 9 });
    expect(() => remember('pexeso', { size: 15, set: 'pokemon' })).not.toThrow();
    expect(() => remember('trail', { level: 12 })).not.toThrow();
  });
  test('invalid values are never saved', () => {
    remember('pexeso', { size: 7, set: 'gold' } as never);
    remember('trail', { level: 3 } as never);
    expect(localStorage.length).toBe(0);
  });
});

describe('public list row words from the definitions', () => {
  test.each([
    [
      'en',
      'pexeso',
      { size: 10, set: 'classic' },
      'Join game C. 10 pictures, Classic cards',
      '10 pictures',
    ],
    [
      'sk',
      'pexeso',
      { size: 15, set: 'pokemon' },
      'Pripojiť sa k hre C. 15 obrázkov, karty Pokémon',
      '15 obrázkov',
    ],
    ['en', 'trail', { level: 11 }, 'Join game C. Trail race, level 3', 'L3'],
    ['sk', 'trail', { level: 9 }, 'Pripojiť sa k hre C. Preteky na cestičke, úroveň 1', 'L1'],
  ] as const)('%s %s', (lang, game, s, name, short) => {
    const ui = settingsUi(game);
    expect(ui.rowName(copy[lang], 'C', s)).toBe(name);
    expect(ui.rowShort(copy[lang], s)).toBe(short);
  });
});
