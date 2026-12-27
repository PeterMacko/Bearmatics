// SCRUM-484: the facts of the character info window and how they are shown.
import { describe, expect, test } from 'vitest';
import { copy } from '../i18n';
import { POKEMON_PICTURES } from '../logic/pexeso';
import { CHARACTER_INFO, CHARACTER_TYPES } from './characterInfo';
import {
  CHILD_CM,
  CHILD_KG,
  DRAWING_PX,
  drawnHeights,
  pawsOf,
  SMALLEST_FIGURE_PX,
  weightInChildren,
} from './characterRules';
import { TYPE_COLOURS } from './characterTypes';

describe('the data file', () => {
  test('exactly the 60 characters of the app, in its order', () => {
    expect(Object.keys(CHARACTER_INFO)).toEqual([...POKEMON_PICTURES]);
    expect(POKEMON_PICTURES).toHaveLength(60);
  });

  test.each(POKEMON_PICTURES)('%s has every field', (id) => {
    const { types, heightCm, weightKg, ...stats } = CHARACTER_INFO[id];
    expect([1, 2]).toContain(types.length);
    expect(new Set(types).size).toBe(types.length);
    for (const type of types) expect(CHARACTER_TYPES).toContain(type);
    expect(heightCm).toBeGreaterThanOrEqual(20);
    expect(heightCm).toBeLessThanOrEqual(650);
    expect(weightKg).toBeGreaterThanOrEqual(0.8);
    expect(weightKg).toBeLessThanOrEqual(460);
    expect(Object.keys(stats)).toEqual(['health', 'power', 'defence', 'speed']);
    for (const value of Object.values(stats)) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(10);
      expect(value).toBeLessThanOrEqual(190);
    }
  });

  test('known characters', () => {
    expect(CHARACTER_INFO.pikachu).toEqual({
      types: ['electric'],
      heightCm: 40,
      weightKg: 6,
      health: 35,
      power: 55,
      defence: 40,
      speed: 90,
    });
    // The game tables call the app's Morpeko "morpeko-full-belly".
    expect(CHARACTER_INFO.morpeko).toEqual({
      types: ['electric', 'dark'],
      heightCm: 30,
      weightKg: 3,
      health: 58,
      power: 95,
      defence: 58,
      speed: 97,
    });
    expect(CHARACTER_INFO.gyarados).toMatchObject({ heightCm: 650, types: ['water', 'flying'] });
    expect(CHARACTER_INFO.snorlax).toMatchObject({ heightCm: 210, weightKg: 460 });
    expect(CHARACTER_INFO.diglett).toMatchObject({ heightCm: 20, weightKg: 0.8, health: 10 });
  });
});

test.each([
  [10, 1],
  [39, 1],
  [40, 2],
  [59, 2],
  [60, 3],
  [79, 3],
  [80, 4],
  [99, 4],
  [100, 5],
  [190, 5],
])('a strength of %i = %i paws', (value, paws) => expect(pawsOf(value)).toBe(paws));

describe('weight next to a child of 25 kg', () => {
  test.each([
    [0.8, 'lighter'],
    [24.9, 'lighter'],
    [25, 'same'],
    [37.4, 'same'],
    [37.5, 2],
    [62.4, 2],
    [62.5, 3],
    [460, 18],
  ])('%d kg: %s', (kg, expected) => expect(weightInChildren(kg)).toBe(expected));

  test('exactly five characters weigh about as much as one child', () => {
    const same = POKEMON_PICTURES.filter(
      (id) => weightInChildren(CHARACTER_INFO[id].weightKg) === 'same',
    );
    expect([...same].sort()).toEqual(['ariados', 'sandslash', 'seadra', 'vaporeon', 'wobbuffet']);
  });

  test('the child of the texts is the child of the rules', () => {
    for (const { character } of [copy.en, copy.sk])
      for (const text of [character.lighter, character.same])
        expect(text).toContain(`${CHILD_KG} kg`);
  });
});

describe('How big?: drawn heights', () => {
  test.each([
    // Diglett, Dedenne: 17 px to scale, drawn 24.
    [20, { character: SMALLEST_FIGURE_PX, child: DRAWING_PX }],
    [40, { character: 35, child: DRAWING_PX }],
    [CHILD_CM, { character: DRAWING_PX, child: DRAWING_PX }],
    [210, { character: DRAWING_PX, child: 59 }],
    [300, { character: DRAWING_PX, child: 42 }],
    // Gyarados: the child would be 19 px, drawn 24.
    [650, { character: DRAWING_PX, child: SMALLEST_FIGURE_PX }],
  ])('%i cm', (cm, expected) => expect(drawnHeights(cm)).toEqual(expected));

  test('no figure of the 60 is under the minimum, and the taller one always fills the drawing', () => {
    for (const id of POKEMON_PICTURES) {
      const { character, child } = drawnHeights(CHARACTER_INFO[id].heightCm);
      expect(Math.min(character, child), id).toBeGreaterThanOrEqual(SMALLEST_FIGURE_PX);
      expect(Math.max(character, child), id).toBe(DRAWING_PX);
    }
  });
});

/** WCAG contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string) {
  const light = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((at) => {
      const v = parseInt(hex.slice(at, at + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe('type colours', () => {
  test('the contrast formula', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });
  test.each(CHARACTER_TYPES)('%s: at least 4.5:1', (type) => {
    const { ink, soft } = TYPE_COLOURS[type];
    // The chip's white text, the title on the header, the paws and lines on the window's paper.
    expect(contrast('#ffffff', ink)).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#34334f', soft)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(ink, '#fffdf8')).toBeGreaterThanOrEqual(4.5);
  });
});
