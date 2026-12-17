// SCRUM-456 (AC 14): the shared room-settings rules, run for EVERY game from one table. A
// future game adds one row here (its definition) and gets every check below.
import { describe, expect, it } from 'vitest';
import {
  foreignSettingKeys,
  ROOM_GAMES,
  ROOM_SETTINGS,
  settingsCopy,
  settingsEqual,
  settingsFromQuery,
  settingsToQuery,
  settingsValid,
  type RoomGame,
  type RoomSettings,
} from '../../shared/roomSettings';
import { PEXESO_SETS } from '../logic/pexeso';
import { TRAIL_LEVELS } from '../logic/numberTrail';

type Row = Readonly<{
  game: RoomGame;
  keys: readonly string[];
  defaults: RoomSettings;
  options: Readonly<Record<string, readonly (string | number)[]>>;
  /** Per key: values that look close to an allowed one but are not. */
  disallowed: Readonly<Record<string, readonly unknown[]>>;
  /** The query text of each default value. */
  query: string;
}>;

const TABLE: readonly Row[] = [
  {
    game: 'pexeso',
    keys: ['size', 'set'],
    defaults: { size: 6, set: 'classic' },
    options: { size: [6, 10, 15], set: PEXESO_SETS },
    disallowed: {
      size: [0, 5, 7, 8, 12, 16, -6, 6.5, '6', null, true, [6], { n: 6 }, NaN, Infinity],
      set: ['Classic', 'CLASSIC', 'pokémon', '', ' classic', 'dinos', 0, null, ['classic']],
    },
    query: 'size=6&set=classic',
  },
  {
    game: 'trail',
    keys: ['level'],
    defaults: { level: 9 },
    options: { level: TRAIL_LEVELS },
    disallowed: { level: [0, 1, 4, 8, 13, -9, 9.5, '9', 'L1', null, false, [9], NaN] },
    query: 'level=9',
  },
];

/** Every combination of the allowed values (the full product). */
function allSettings(row: Row): Record<string, string | number>[] {
  let out: Record<string, string | number>[] = [{}];
  for (const k of row.keys) out = out.flatMap((s) => row.options[k].map((v) => ({ ...s, [k]: v })));
  return out;
}

describe('room settings definitions', () => {
  it('the table covers every game, exactly once', () => {
    expect(TABLE.map((r) => r.game)).toEqual([...ROOM_GAMES]);
    expect(Object.keys(ROOM_SETTINGS)).toEqual([...ROOM_GAMES]);
  });

  it('pins Pexeso and Trail definitions (keys in wire order, defaults, options in display order)', () => {
    expect(ROOM_SETTINGS.pexeso.keys).toEqual(['size', 'set']);
    expect(ROOM_SETTINGS.pexeso.defaults).toEqual({ size: 6, set: 'classic' });
    expect(ROOM_SETTINGS.pexeso.options).toEqual({
      size: [6, 10, 15],
      set: ['classic', 'pokemon'],
    });
    expect(ROOM_SETTINGS.trail.keys).toEqual(['level']);
    expect(ROOM_SETTINGS.trail.defaults).toEqual({ level: 9 });
    expect(ROOM_SETTINGS.trail.options).toEqual({ level: [9, 10, 11, 12] });
  });
});

describe.each(TABLE)('settings rules: $game', (row) => {
  const def = ROOM_SETTINGS[row.game] as unknown as {
    keys: readonly string[];
    defaults: Record<string, unknown>;
    options: Record<string, readonly unknown[]>;
    isValid: (x: unknown) => boolean;
    equal: (a: unknown, b: unknown) => boolean;
    toQuery: (s: unknown) => [string, string][];
    fromQuery: (q: URLSearchParams) => unknown;
  };
  const other = ROOM_GAMES.find((g) => g !== row.game)!;
  const otherDefaults = ROOM_SETTINGS[other].defaults;

  it('keys, defaults and options match the table', () => {
    expect(def.keys).toEqual(row.keys);
    expect(def.defaults).toEqual(row.defaults);
    expect(def.options).toEqual(row.options);
    expect(def.isValid(def.defaults)).toBe(true);
  });

  it('isValid: every allowed value (every combination) is valid', () => {
    const all = allSettings(row);
    expect(all.length).toBe(row.keys.reduce((n, k) => n * row.options[k].length, 1));
    for (const s of all) {
      expect(def.isValid(s), JSON.stringify(s)).toBe(true);
      expect(settingsValid(row.game, s)).toBe(true);
    }
  });

  it('isValid: each disallowed value is invalid', () => {
    for (const k of row.keys) {
      for (const bad of row.disallowed[k]) {
        const s = { ...row.defaults, [k]: bad };
        expect(def.isValid(s), `${k}=${String(bad)}`).toBe(false);
        expect(settingsValid(row.game, s)).toBe(false);
      }
    }
  });

  it('isValid: extra key, missing key, other game, wrong type, non-plain objects', () => {
    expect(def.isValid({ ...row.defaults, extra: 1 })).toBe(false);
    for (const k of row.keys) {
      const missing: Record<string, unknown> = { ...row.defaults };
      delete missing[k];
      expect(def.isValid(missing), `missing ${k}`).toBe(false);
      // the key present but undefined is not the value
      expect(def.isValid({ ...row.defaults, [k]: undefined })).toBe(false);
    }
    expect(def.isValid({})).toBe(false);
    expect(def.isValid(otherDefaults)).toBe(false);
    expect(def.isValid({ ...row.defaults, ...otherDefaults })).toBe(false);
    for (const junk of [null, undefined, 0, 6, 'classic', true, [], Object.values(row.defaults)])
      expect(def.isValid(junk), String(junk)).toBe(false);
    // a class instance or a Map with the same fields is not a plain settings object
    class Fake {
      constructor() {
        Object.assign(this, row.defaults);
      }
    }
    expect(def.isValid(new Fake())).toBe(false);
    expect(def.isValid(new Map(Object.entries(row.defaults)))).toBe(false);
    // inherited keys do not count
    expect(def.isValid(Object.create(row.defaults as object))).toBe(false);
    // a null-prototype object with exactly the keys is fine (e.g. built by fromEntries)
    expect(def.isValid(Object.assign(Object.create(null), row.defaults))).toBe(true);
  });

  it('equal: same values = equal (any key order); any different value = not equal', () => {
    const all = allSettings(row);
    for (const a of all) {
      for (const b of all) {
        const same = row.keys.every((k) => a[k] === b[k]);
        expect(def.equal(a, b)).toBe(same);
        expect(settingsEqual(row.game, a as RoomSettings, b as RoomSettings)).toBe(same);
      }
      const reversed = Object.fromEntries(Object.entries(a).reverse());
      expect(def.equal(a, reversed)).toBe(true);
    }
  });

  it('toQuery/fromQuery: round trip of every combination, keys in wire order', () => {
    expect(new URLSearchParams(def.toQuery(def.defaults)).toString()).toBe(row.query);
    for (const s of allSettings(row)) {
      const pairs = def.toQuery(s);
      expect(pairs.map(([k]) => k)).toEqual(row.keys);
      expect(settingsToQuery(row.game, s as RoomSettings)).toEqual(pairs);
      const q = new URLSearchParams(pairs);
      expect(def.fromQuery(q)).toEqual(s);
      expect(settingsFromQuery(row.game, q)).toEqual(s);
      // other address keys (v, op, game, public, ...) do not disturb it
      const full = new URLSearchParams([['v', '7'], ['op', 'create'], ...pairs, ['public', '0']]);
      expect(def.fromQuery(full)).toEqual(s);
    }
  });

  it('fromQuery: missing, empty, duplicate, leading zero, sign, case, spaces = null', () => {
    const good = def.toQuery(def.defaults);
    const bad = (pairs: [string, string][]) =>
      expect(def.fromQuery(new URLSearchParams(pairs)), JSON.stringify(pairs)).toBeNull();
    for (const [k, v] of good) {
      const rest = good.filter(([x]) => x !== k);
      bad(rest); // missing
      bad([...rest, [k, '']]);
      bad([...good, [k, v]]); // duplicate, same value
      bad([...rest, [k, ` ${v}`]]);
      bad([...rest, [k, `${v} `]]);
      bad([...rest, [k, v.toUpperCase() === v ? v.toLowerCase() + 'x' : v.toUpperCase()]]);
      if (typeof def.defaults[k] === 'number') {
        bad([...rest, [k, `0${v}`]]); // leading zero
        bad([...rest, [k, `+${v}`]]);
        bad([...rest, [k, `-${v}`]]);
        bad([...rest, [k, `${v}.0`]]);
        bad([...rest, [k, `${Number(v) / 10}e1`]]);
        bad([...rest, [k, `0x${Number(v).toString(16)}`]]);
      }
      for (const x of row.disallowed[k]) {
        // (a string '9' is not a valid VALUE, but "9" is the query text of 9)
        const text = String(x);
        if (row.options[k].some((o) => String(o) === text)) continue;
        if (typeof x === 'string' || typeof x === 'number') bad([...rest, [k, text]]);
      }
    }
  });

  it('settingsCopy keeps exactly the game keys in wire order', () => {
    const messy = {
      ...otherDefaults,
      extra: 'x',
      ...Object.fromEntries(Object.entries(row.defaults).reverse()),
    };
    const copy = settingsCopy(row.game, messy as RoomSettings);
    expect(Object.keys(copy)).toEqual(row.keys);
    expect(copy).toEqual(row.defaults);
    expect(def.isValid(copy)).toBe(true);
  });

  it('foreignSettingKeys = the other games keys only', () => {
    const own = new Set(row.keys);
    const foreign = TABLE.filter((r) => r.game !== row.game).flatMap((r) => r.keys);
    expect(foreignSettingKeys(row.game)).toEqual(foreign.filter((k) => !own.has(k)));
  });
});
