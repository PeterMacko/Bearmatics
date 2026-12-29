// SCRUM-484: the price part of the character info window: its rules, its lines and its icon. It is
// apart from the rest on purpose: the prices can be left out of a release (README).
import { fill, pointsText, type Copy } from '../i18n';
import type { PokemonPicture } from '../logic/pexeso';
import { CHARACTER_PRICES, PRICE_MONTH, type CharacterPrices } from './characterPrices';

/** The usual price in whole euros; 'low' = under 1 €. */
export const usualPrice = (eur: number): number | 'low' => (eur < 1 ? 'low' : Math.round(eur));

/**
 * The rarest card's price, rounder the higher it is (the raw price chooses the step): under 10 €
 * whole euros, under 100 € to 5 €, under 1,000 € to 50 €; 'low' = under 1 €, 'high' = 1,000 € and
 * more.
 */
export function rarestPrice(eur: number): number | 'low' | 'high' {
  if (eur < 1) return 'low';
  if (eur >= 1000) return 'high';
  const step = eur < 10 ? 1 : eur < 100 ? 5 : 50;
  return Math.round(eur / step) * step;
}

/** "December 2026" / "december 2026". */
export const priceMonth = (locale: string, month: string = PRICE_MONTH) =>
  new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${month}-01T00:00:00Z`),
  );

/**
 * The four lines: the usual card and the rarest card (price and HP), the strongest card (HP), how
 * many cards and from when. HP is the number printed on a card, written the same in EN and SK.
 */
export function priceLines(
  t: Copy,
  { usualEur, rarestEur, cards, usualHp, rarestHp, strongestHp }: CharacterPrices,
  month: string = PRICE_MONTH,
) {
  const p = t.characterPrice;
  const { locale } = t.character;
  const euros = (n: number) => `${new Intl.NumberFormat(locale).format(n)}\u00a0€`;
  const hp = (n: number) => `${n}\u00a0HP`;
  const usual = usualPrice(usualEur);
  const rarest = rarestPrice(rarestEur);
  return {
    usual:
      usual === 'low'
        ? fill(p.usualLow, { price: p.low, hp: hp(usualHp) })
        : fill(p.usual, { price: euros(usual), hp: hp(usualHp) }),
    rarest:
      typeof rarest === 'string'
        ? fill(p.rarestOpen, { price: p[rarest], hp: hp(rarestHp) })
        : fill(p.rarest, { price: euros(rarest), hp: hp(rarestHp) }),
    strongest: fill(p.strongest, { hp: hp(strongestHp) }),
    source: fill(p.source, { cards: pointsText(p.cards, cards), month: priceMonth(locale, month) }),
  };
}

export default function CharacterPrice({ t, character }: { t: Copy; character: PokemonPicture }) {
  const lines = priceLines(t, CHARACTER_PRICES[character]);
  return (
    <section className="character-fact character-price">
      {/* Two plain cards with a euro sign. */}
      <svg className="character-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M7 5.5 4.6 6.3a1.6 1.6 0 0 0-1 2l3.6 10.6" />
        <rect x="8" y="3" width="12.5" height="17.5" rx="2" />
        <path d="M17 8.7a3.6 3.6 0 1 0 0 6.1M10.8 10.8h4M10.8 12.8h4" />
      </svg>
      <div>
        <p>{lines.usual}</p>
        <p>{lines.rarest}</p>
        <p>{lines.strongest}</p>
        <p className="character-source">{lines.source}</p>
      </div>
    </section>
  );
}
