// SCRUM-386: the card set is remembered on this device (default Classic, never throws).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CARD_SET_KEY, readCardSet, writeCardSet } from './cardSet';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('card set device memory (SCRUM-386)', () => {
  it('the key and a fresh device: Classic', () => {
    expect(CARD_SET_KEY).toBe('bearmatics-pexeso-cards');
    expect(readCardSet()).toBe('classic');
  });

  it('remembers Pokémon and Classic as a JSON string, one entry only', () => {
    writeCardSet('pokemon');
    expect(localStorage.getItem(CARD_SET_KEY)).toBe('"pokemon"');
    expect(readCardSet()).toBe('pokemon');
    writeCardSet('classic');
    expect(localStorage.getItem(CARD_SET_KEY)).toBe('"classic"');
    expect(readCardSet()).toBe('classic');
    expect(localStorage.length).toBe(1);
  });

  it('an unknown or damaged value reads as Classic', () => {
    for (const raw of ['"gold"', 'pokemon', '"Pokemon"', '{"set":"pokemon"}', '1', 'null', '']) {
      localStorage.setItem(CARD_SET_KEY, raw);
      expect(readCardSet(), raw).toBe('classic');
    }
  });

  it('blocked storage: reads Classic, writing does not throw', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(readCardSet()).toBe('classic');
    expect(() => writeCardSet('pokemon')).not.toThrow();
    expect(readCardSet()).toBe('classic');
  });

  it('storage that cannot even be reached (getter throws) reads Classic', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage')!;
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get: () => {
        throw new Error('SecurityError');
      },
    });
    try {
      expect(readCardSet()).toBe('classic');
      expect(() => writeCardSet('pokemon')).not.toThrow();
    } finally {
      Object.defineProperty(window, 'localStorage', original);
    }
  });

  it('full storage: the write is ignored, the old choice stays', () => {
    writeCardSet('pokemon');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(() => writeCardSet('classic')).not.toThrow();
    expect(readCardSet()).toBe('pokemon');
  });
});
