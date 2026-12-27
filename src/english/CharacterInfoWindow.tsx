// SCRUM-485: the character info window of the names game: type, strengths, how big and heavy the
// character is next to a child, and card prices. Everything drawn here is our own (not a trading
// card's layout); the picture is the lesson's own file. Nothing is loaded from another site.
import type { CSSProperties, ReactNode, RefObject } from 'react';
import HintDialog from '../HintDialog';
import { fill, pointsText, type Copy } from '../i18n';
import type { PokemonPicture } from '../logic/pexeso';
import { PokemonFace } from '../logic/PokemonArt';
import { SCREEN_SETTLE_MS } from '../tapGuard';
import { CHARACTER_INFO } from './characterInfo';
import CharacterPrice from './CharacterPrice';
import { CHILD_CM, drawnHeights, pawsOf, weightInChildren } from './characterRules';
import { TYPE_COLOURS, TypeIcon } from './characterTypes';
import { pokemonName } from './pokemonNames';

const STATS = ['health', 'power', 'defence', 'speed'] as const;

/** Our own line icons, 24 x 24. */
const ICONS = {
  // A heart.
  health: (
    <path d="M12 20.5C5.5 16 3 12.5 3 9a4.5 4.5 0 0 1 9-1 4.5 4.5 0 0 1 9 1c0 3.5-2.5 7-9 11.5z" />
  ),
  // A bent arm.
  power: (
    <path d="M7 3.5h4l.5 4-2 1c0 2 .5 3 1.5 4 2-2.5 6-3 8.5-.5 3 3.5.5 8.5-5 8.5H9c-4 0-5-3-4.5-7z" />
  ),
  // A shield.
  defence: (
    <path d="M12 3c2.5 1.8 5 2.5 8 2.5 0 7-2 12-8 15.5-6-3.5-8-8.5-8-15.5 3 0 5.5-.7 8-2.5z" />
  ),
  // A stopwatch.
  speed: (
    <path d="M4.5 13.5a7.5 7.5 0 0 1 15 0 7.5 7.5 0 0 1-15 0zM12 13.5l3-3.5M9.5 2.5h5M12 2.5V6M18.5 6l1.5 1.5" />
  ),
  // Kitchen scales.
  weight: (
    <path d="M4 5h16l-2 5H6zM12 10v2M5 20.5l1.5-8.5h11l1.5 8.5zM9.5 17.5a2.5 2.5 0 0 1 5 0M12 17.5l1-1.5" />
  ),
} satisfies Record<string, ReactNode>;

function InfoIcon({ icon }: { icon: keyof typeof ICONS }) {
  return (
    <svg className="character-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {ICONS[icon]}
    </svg>
  );
}

/** One paw: full (solid) or empty (only its outline), so it does not depend on colour. */
function Paw({ full }: { full: boolean }) {
  return (
    <svg className="character-paw" data-full={full} viewBox="0 0 24 24" focusable="false">
      <path d="M12 11.5c3 0 6 3.2 6 6 0 2-1.5 3-3 3-1.2 0-2-.5-3-.5s-1.8.5-3 .5c-1.5 0-3-1-3-3 0-2.8 3-6 6-6z" />
      <ellipse cx="4.3" cy="11.5" rx="2" ry="2.6" />
      <ellipse cx="9" cy="6" rx="2.1" ry="2.9" />
      <ellipse cx="15" cy="6" rx="2.1" ry="2.9" />
      <ellipse cx="19.7" cy="11.5" rx="2" ry="2.6" />
    </svg>
  );
}

/** A height with its I-shaped measuring line; the label always shows the real number. */
function Measure({ px, cm }: { px: number; cm: number }) {
  return (
    <span className="size-measure">
      <span className="size-label">{cm}&nbsp;cm</span>
      <svg width="14" height={px} viewBox={`0 0 14 ${px}`} focusable="false">
        <path d={`M2 1.5h10M7 1.5V${px - 1.5}M2 ${px - 1.5}h10`} />
      </svg>
    </span>
  );
}

/** The character and a child on one floor line, to scale. Decorative: the text says the same. */
function SizeDrawing({ character, heightCm }: { character: PokemonPicture; heightCm: number }) {
  const px = drawnHeights(heightCm);
  return (
    <div className="size-drawing" aria-hidden="true">
      <Measure px={px.character} cm={heightCm} />
      <span
        className="size-figure"
        data-figure="character"
        style={{ width: px.character, height: px.character }}
      >
        <PokemonFace picture={character} />
      </span>
      <svg
        className="size-child"
        data-figure="child"
        width={Math.round(px.child * 0.4)}
        height={px.child}
        viewBox="0 0 48 120"
        focusable="false"
      >
        <circle cx="24" cy="13" r="12" />
        <path d="M24 27c7 0 11 2 13 8l8 24a3.5 3.5 0 0 1-6.6 2.4L34 50l1 24-1 42a4 4 0 0 1-4 4h-1a4 4 0 0 1-4-4l-1-34-1 34a4 4 0 0 1-4 4h-1a4 4 0 0 1-4-4l-1-42 1-24-4.4 11.4A3.5 3.5 0 0 1 3 59l8-24c2-6 6-8 13-8z" />
      </svg>
      <Measure px={px.child} cm={CHILD_CM} />
    </div>
  );
}

export default function CharacterInfoWindow({
  t,
  character,
  triggerRef,
  onClose,
}: {
  t: Copy;
  character: PokemonPicture;
  /** The i button, which gets focus back. */
  triggerRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const c = t.character;
  const info = CHARACTER_INFO[character];
  const name = pokemonName(character);
  const colours = TYPE_COLOURS[info.types[0]];
  const weight = weightInChildren(info.weightKg);
  return (
    <HintDialog
      title={name}
      closeLabel={c.close}
      titleId="character-info-title"
      closeOnShade
      settleMs={SCREEN_SETTLE_MS}
      onClose={onClose}
      triggerRef={triggerRef}
      banner={{
        className: 'character-dialog',
        style: { '--type': colours.ink, '--type-soft': colours.soft } as CSSProperties,
        picture: (
          <span className="character-picture" onContextMenu={(event) => event.preventDefault()}>
            <PokemonFace picture={character} />
          </span>
        ),
        details: (
          <ul className="character-types">
            {info.types.map((type) => (
              <li key={type} style={{ background: TYPE_COLOURS[type].ink }}>
                <TypeIcon type={type} />
                {c.types[type]}
              </li>
            ))}
          </ul>
        ),
      }}
    >
      <section>
        <h3>{c.strengths}</h3>
        <ul className="character-stats">
          {STATS.map((stat) => {
            const value = info[stat];
            const paws = pawsOf(value);
            return (
              <li key={stat} data-stat={stat}>
                <span className="sr-only">
                  {fill(c.statText, { stat: c.stats[stat], paws, value })}
                </span>
                <span className="character-stat" aria-hidden="true">
                  <InfoIcon icon={stat} />
                  <span className="character-stat-name">{c.stats[stat]}</span>
                  <span className="character-paws">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Paw key={n} full={n <= paws} />
                    ))}
                    <span className="character-value">{value}</span>
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      </section>
      <section>
        <h3>{c.size}</h3>
        <SizeDrawing character={character} heightCm={info.heightCm} />
        <p className="sr-only">
          {fill(c.sizeText, { name, height: info.heightCm, child: CHILD_CM })}
        </p>
      </section>
      <section className="character-fact character-weight">
        <InfoIcon icon="weight" />
        <p>
          <strong>{new Intl.NumberFormat(c.locale).format(info.weightKg)}&nbsp;kg</strong> ·{' '}
          {typeof weight === 'string'
            ? c[weight]
            : fill(c.heavier, { children: pointsText(c.children, weight) })}
        </p>
      </section>
      <CharacterPrice t={t} character={character} />
    </HintDialog>
  );
}
