// SCRUM-484: the card prices of the character info window (goes with CharacterPrice.tsx when the
// prices are left out, README).
import { describe, expect, test } from 'vitest';
import { aboutCopy } from '../about/aboutCopy';
import { copy } from '../i18n';
import { POKEMON_PICTURES } from '../logic/pexeso';
import { CHARACTER_PRICES, PRICE_MONTH } from './characterPrices';
import { priceLines, priceMonth, rarestPrice, usualPrice } from './CharacterPrice';

/** Non-breaking spaces as plain ones, to read the expected texts easily. */
const plain = (lines: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(lines).map(([key, text]) => [key, text.replace(/\u00a0/g, ' ')]),
  );

test('exactly the 60 characters of the app, in its order, with every price', () => {
  expect(Object.keys(CHARACTER_PRICES)).toEqual([...POKEMON_PICTURES]);
  for (const id of POKEMON_PICTURES) {
    const { usualEur, rarestEur, cards } = CHARACTER_PRICES[id];
    expect(usualEur, id).toBeGreaterThan(0);
    expect(rarestEur, id).toBeGreaterThanOrEqual(usualEur);
    expect(Number.isInteger(cards) && cards >= 8, id).toBe(true);
  }
  expect(CHARACTER_PRICES.pikachu).toEqual({ usualEur: 7.99, rarestEur: 1161.87, cards: 219 });
  expect(CHARACTER_PRICES.morpeko).toEqual({ usualEur: 1.44, rarestEur: 45.51, cards: 37 });
});

test.each([
  [0.04, 'low'],
  [0.99, 'low'],
  [1, 1],
  [1.49, 1],
  [1.5, 2],
  [7.99, 8],
  [64.49, 64],
])('usual %d € -> %s', (eur, shown) => expect(usualPrice(eur)).toBe(shown));

test.each([
  [0.99, 'low'],
  [1, 1],
  [2.11, 2],
  [9.26, 9],
  [9.99, 10],
  [10, 10],
  [17.25, 15],
  [17.5, 20],
  [99.99, 100],
  [100, 100],
  [124.99, 100],
  [125, 150],
  [731, 750],
  [999.99, 1000],
  [1000, 'high'],
  [4675, 'high'],
])('rarest %d € -> %s', (eur, shown) => expect(rarestPrice(eur)).toBe(shown));

describe('the lines', () => {
  test('English', () => {
    expect(plain(priceLines(copy.en, CHARACTER_PRICES.pikachu))).toEqual({
      usual: 'A usual card costs about 8 €',
      rarest: 'The rarest card: over 1,000 €',
      source: '219 different cards · Cardmarket, December 2026',
    });
    expect(plain(priceLines(copy.en, { usualEur: 0.04, rarestEur: 731, cards: 1 }))).toEqual({
      usual: 'A usual card costs less than 1 €',
      rarest: 'The rarest card: about 750 €',
      source: '1 different card · Cardmarket, December 2026',
    });
    expect(plain(priceLines(copy.en, { usualEur: 1, rarestEur: 999, cards: 2 })).rarest).toBe(
      'The rarest card: about 1,000 €',
    );
  });

  test('Slovak: non-breaking thousands, the three plural forms', () => {
    expect(plain(priceLines(copy.sk, CHARACTER_PRICES.pikachu))).toEqual({
      usual: 'Bežná karta stojí asi 8 €',
      rarest: 'Najvzácnejšia karta: viac ako 1 000 €',
      source: '219 rôznych kariet · Cardmarket, december 2026',
    });
    const low = priceLines(copy.sk, { usualEur: 0.04, rarestEur: 17.25, cards: 1 });
    expect(plain(low)).toEqual({
      usual: 'Bežná karta stojí menej ako 1 €',
      rarest: 'Najvzácnejšia karta: asi 15 €',
      source: '1 rôzna karta · Cardmarket, december 2026',
    });
    const three = priceLines(copy.sk, { usualEur: 1, rarestEur: 999, cards: 3 });
    expect(three.source).toContain('3 rôzne karty ·');
    // No line break inside an amount.
    expect(three.rarest).toBe('Najvzácnejšia karta: asi 1\u00a0000\u00a0€');
    expect(priceLines(copy.sk, CHARACTER_PRICES.mew).rarest).toContain('1\u00a0000\u00a0€');
  });

  test('the month shown is the data file’s', () => {
    expect(PRICE_MONTH).toMatch(/^20\d\d-(0[1-9]|1[0-2])$/);
    expect(priceMonth('en-GB', '2027-01')).toBe('January 2027');
    expect(priceMonth('sk-SK', '2027-01')).toBe('január 2027');
    expect(priceLines(copy.en, CHARACTER_PRICES.mew).source).toContain(priceMonth('en-GB'));
  });
});

test('the About page credits the source with the month of the data file', () => {
  expect(aboutCopy.en.lesson).toContain(
    `Card prices: Cardmarket, via TCGdex (CC BY-SA 4.0), ${priceMonth('en-GB')}.`,
  );
  expect(aboutCopy.sk.lesson).toContain(
    `Ceny kariet: Cardmarket, cez TCGdex (CC BY-SA 4.0), ${priceMonth('sk-SK')}.`,
  );
});
