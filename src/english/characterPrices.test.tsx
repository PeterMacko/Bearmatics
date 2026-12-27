// SCRUM-484: the card prices of the character info window (goes with CharacterPrice.tsx when the
// prices are left out, README). No test here names a price or month of the data file: a refresh
// changes them all, and must not break anything but the About credit (last test, README).
import { render } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { aboutCopy } from '../about/aboutCopy';
import { copy } from '../i18n';
import { POKEMON_PICTURES } from '../logic/pexeso';
import { CHARACTER_PRICES, PRICE_MONTH } from './characterPrices';
import CharacterPrice, { priceLines, priceMonth, rarestPrice, usualPrice } from './CharacterPrice';

/** Non-breaking spaces as plain ones, to read the expected texts easily. */
const plain = (lines: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(lines).map(([key, text]) => [key, text.replace(/\u00a0/g, ' ')]),
  );

test('exactly the 60 characters of the app, in its order, with every price', () => {
  expect(Object.keys(CHARACTER_PRICES)).toEqual([...POKEMON_PICTURES]);
  expect(POKEMON_PICTURES).toHaveLength(60);
  for (const id of POKEMON_PICTURES) {
    const { usualEur, rarestEur, cards, ...rest } = CHARACTER_PRICES[id];
    for (const price of [usualEur, rarestEur])
      expect(Number.isFinite(price) && price > 0, `${id}: ${price}`).toBe(true);
    expect(Number.isInteger(cards) && cards > 0, `${id}: ${cards} cards`).toBe(true);
    expect(rest, id).toEqual({});
  }
  expect(PRICE_MONTH).toMatch(/^20\d\d-(0[1-9]|1[0-2])$/);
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

/** Fixed samples: not the prices of any character today. */
const MONTH = '2026-12';
const DEAR = { usualEur: 7.99, rarestEur: 4675, cards: 219 };

describe('the lines', () => {
  test('English', () => {
    expect(plain(priceLines(copy.en, DEAR, MONTH))).toEqual({
      usual: 'A usual card costs about 8 €',
      rarest: 'The rarest card: over 1,000 €',
      source: '219 different cards · Cardmarket, December 2026',
    });
    expect(plain(priceLines(copy.en, { usualEur: 0.04, rarestEur: 731, cards: 1 }, MONTH))).toEqual(
      {
        usual: 'A usual card costs less than 1 €',
        rarest: 'The rarest card: about 750 €',
        source: '1 different card · Cardmarket, December 2026',
      },
    );
    expect(plain(priceLines(copy.en, { usualEur: 1, rarestEur: 999, cards: 2 })).rarest).toBe(
      'The rarest card: about 1,000 €',
    );
  });

  test('Slovak: non-breaking thousands, the three plural forms', () => {
    expect(plain(priceLines(copy.sk, DEAR, MONTH))).toEqual({
      usual: 'Bežná karta stojí asi 8 €',
      rarest: 'Najvzácnejšia karta: viac ako 1 000 €',
      source: '219 rôznych kariet · Cardmarket, december 2026',
    });
    const low = priceLines(copy.sk, { usualEur: 0.04, rarestEur: 17.25, cards: 1 }, MONTH);
    expect(plain(low)).toEqual({
      usual: 'Bežná karta stojí menej ako 1 €',
      rarest: 'Najvzácnejšia karta: asi 15 €',
      source: '1 rôzna karta · Cardmarket, december 2026',
    });
    const three = priceLines(copy.sk, { usualEur: 1, rarestEur: 999, cards: 3 });
    expect(three.source).toContain('3 rôzne karty ·');
    // No line break inside an amount.
    expect(three.rarest).toBe('Najvzácnejšia karta: asi 1\u00a0000\u00a0€');
    expect(priceLines(copy.sk, DEAR).rarest).toContain('1\u00a0000\u00a0€');
  });

  test('the month in words', () => {
    expect(priceMonth('en-GB', '2027-01')).toBe('January 2027');
    expect(priceMonth('sk-SK', '2027-01')).toBe('január 2027');
  });

  test('the window shows the data file’s prices, number of cards and month', () => {
    for (const language of ['en', 'sk'] as const) {
      const t = copy[language];
      const { container, unmount } = render(<CharacterPrice t={t} character="pikachu" />);
      const shown = [...container.querySelectorAll('p')].map((p) => p.textContent);
      const { usual, rarest, source } = priceLines(t, CHARACTER_PRICES.pikachu, PRICE_MONTH);
      expect(shown).toEqual([usual, rarest, source]);
      const [year, month] = PRICE_MONTH.split('-').map(Number);
      const name = new Date(year, month - 1).toLocaleString(t.character.locale, { month: 'long' });
      expect(shown[2]).toMatch(new RegExp(`Cardmarket, ${name} ${year}$`));
      expect(shown[2]).toContain(String(CHARACTER_PRICES.pikachu.cards));
      unmount();
    }
  });
});

// Fails after a refresh in another month until aboutCopy.ts says it too (README, a refresh step).
test('the About page credits the source with the month of the data file', () => {
  expect(aboutCopy.en.lesson).toContain(
    `Card prices: Cardmarket, via TCGdex (CC BY-SA 4.0), ${priceMonth('en-GB')}.`,
  );
  expect(aboutCopy.sk.lesson).toContain(
    `Ceny kariet: Cardmarket, cez TCGdex (CC BY-SA 4.0), ${priceMonth('sk-SK')}.`,
  );
});
