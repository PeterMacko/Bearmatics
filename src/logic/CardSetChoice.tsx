// SCRUM-386: the Pexeso card-set choice ("Cards": Classic or Pokémon). Each tile shows the set's
// card back on the card look with the set's name under it. Native radios (one `name`): arrow keys
// move and choose like the 5/10/20 radios. Choosing is harmless in the Logic menu, so it has no
// tap guards there. Screens place it themselves: the Logic level menu (levels 6-8) and (SCRUM-457)
// the creator's settings in a Pexeso waiting room, which passes `guard` (the room's tap guards).
// Bear picks has no choice (its Pexeso plays the remembered set).
import type { MouseEvent } from 'react';
import type { Copy } from '../i18n';
import { PexesoBack } from './PexesoArt';
import { PEXESO_SETS, type PexesoSet } from './pexeso';

export default function CardSetChoice({
  t,
  name,
  value,
  className,
  compact,
  onChange,
  guard,
}: {
  t: Copy;
  /** `name` of the radios (unique on the page). */
  name: string;
  /** The chosen set. */
  value: PexesoSet;
  /** Added after `card-sets`. */
  className?: string;
  /**
   * SCRUM-390: low tiles (a 40 px back beside the name, tile 48 px high), as tall as the 5/10/20
   * row whose place the choice takes in the Logic menu.
   */
  compact?: boolean;
  onChange: (set: PexesoSet) => void;
  /**
   * SCRUM-457: tap guards of the caller: `capture` sees each tile's click first (before its radio
   * changes); a change whose click `ignored` returns true for is not passed on.
   */
  guard?: { capture: (event: MouseEvent) => void; ignored: (event: Event) => boolean };
}) {
  return (
    <fieldset
      className={`card-sets${compact ? ' card-sets-compact' : ''}${className ? ` ${className}` : ''}`}
    >
      <legend>{t.pexeso.cardSets}</legend>
      {PEXESO_SETS.map((set) => (
        <label key={set} className="card-set" data-set={set} onClickCapture={guard?.capture}>
          <input
            type="radio"
            name={name}
            value={set}
            checked={value === set}
            onChange={(e) => {
              if (!guard?.ignored(e.nativeEvent)) onChange(set);
            }}
          />
          <span className="pexeso-card card-set-back" data-state="down" aria-hidden="true">
            <span className="pexeso-face">
              <PexesoBack set={set} />
            </span>
          </span>
          <span className="card-set-name">{t.pexeso.setNames[set]}</span>
        </label>
      ))}
    </fieldset>
  );
}
