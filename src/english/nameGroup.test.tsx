// SCRUM-472: the character group is remembered on this device (default Favourites, never throws).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAME_GROUP_KEY, readNameGroup, writeNameGroup } from './nameGroup';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('character group device memory (SCRUM-472)', () => {
  it('the key and a fresh device: Favourites', () => {
    expect(NAME_GROUP_KEY).toBe('bearmatics-names-group');
    expect(readNameGroup()).toBe('favourites');
  });

  it('remembers a group as a JSON string, one entry only', () => {
    writeNameGroup('jungle');
    expect(localStorage.getItem(NAME_GROUP_KEY)).toBe('"jungle"');
    expect(readNameGroup()).toBe('jungle');
    writeNameGroup('favourites');
    expect(localStorage.getItem(NAME_GROUP_KEY)).toBe('"favourites"');
    expect(readNameGroup()).toBe('favourites');
    expect(localStorage.length).toBe(1);
  });

  it('an unknown or damaged value reads as Favourites', () => {
    for (const raw of [
      '"legendary"',
      'jungle',
      '"Jungle"',
      '{"group":"jungle"}',
      '1',
      'null',
      '',
    ]) {
      localStorage.setItem(NAME_GROUP_KEY, raw);
      expect(readNameGroup(), raw).toBe('favourites');
    }
  });

  it('blocked storage: reads Favourites, writing does not throw', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(readNameGroup()).toBe('favourites');
    expect(() => writeNameGroup('jungle')).not.toThrow();
    expect(readNameGroup()).toBe('favourites');
  });

  it('storage that cannot even be reached (getter throws) reads Favourites', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'localStorage')!;
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get: () => {
        throw new Error('SecurityError');
      },
    });
    try {
      expect(readNameGroup()).toBe('favourites');
      expect(() => writeNameGroup('jungle')).not.toThrow();
    } finally {
      Object.defineProperty(window, 'localStorage', original);
    }
  });

  it('full storage: the write is ignored, the old choice stays', () => {
    writeNameGroup('jungle');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(() => writeNameGroup('favourites')).not.toThrow();
    expect(readNameGroup()).toBe('jungle');
  });
});
