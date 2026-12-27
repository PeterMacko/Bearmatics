// SCRUM-472: the character-group choice of the Pokémon names menu ("Characters"): one tile per
// group, a character's picture with the group's name, so it can be chosen without reading. Same
// markup and look as the Pexeso Cards choice (logic/CardSetChoice.tsx): native radios (one `name`),
// arrow keys move and choose, the tile's accessible name is the group's name only.
import type { MouseEvent } from 'react';
import type { Copy } from '../i18n';
import { PokemonFace } from '../logic/PokemonArt';
import { GROUP_PICTURE, NAME_GROUPS, type NameGroup } from './nameGroups';

export default function NameGroupChoice({
  t,
  name,
  value,
  onChange,
  guard,
}: {
  t: Copy;
  /** `name` of the radios (unique on the page). */
  name: string;
  /** The chosen group. */
  value: NameGroup;
  onChange: (group: NameGroup) => void;
  /**
   * Tap guards of the menu: `capture` sees each tile's click first (before its radio changes); a
   * change whose click `ignored` returns true for is not passed on.
   */
  guard: { capture: (event: MouseEvent) => void; ignored: (event: Event) => boolean };
}) {
  return (
    <fieldset className="name-groups">
      <legend>{t.nameGroups}</legend>
      {NAME_GROUPS.map((group) => (
        <label
          key={group}
          className="card-set name-group"
          data-group={group}
          onClickCapture={guard.capture}
        >
          <input
            type="radio"
            name={name}
            value={group}
            checked={value === group}
            onChange={(e) => {
              if (!guard.ignored(e.nativeEvent)) onChange(group);
            }}
          />
          <span className="name-group-picture" aria-hidden="true">
            <PokemonFace picture={GROUP_PICTURE[group]} />
          </span>
          <span className="card-set-name name-group-name">{t.nameGroupNames[group]}</span>
        </label>
      ))}
    </fieldset>
  );
}
