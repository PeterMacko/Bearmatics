// SCRUM-485: the i button beside the picture of the names game. The lesson renders it only once
// the question is solved, so it never gives the name away; Next, a new lesson or leaving takes it
// away together with its window.
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fill, type Copy } from '../i18n';
import type { PokemonPicture } from '../logic/pexeso';
import { ignoreSettlingTap, useAppearedAt } from '../tapGuard';
import CharacterInfoWindow from './CharacterInfoWindow';
import { pokemonName } from './pokemonNames';

export default function CharacterInfoButton({
  t,
  character,
}: {
  t: Copy;
  character: PokemonPicture;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const appearedAt = useAppearedAt();
  return (
    <>
      <button
        ref={button}
        type="button"
        className="names-info"
        aria-label={fill(t.character.open, { name: pokemonName(character) })}
        aria-haspopup="dialog"
        onClick={(event) => {
          // It appears near the finger that pressed Check: not the rest of that tap.
          if (!ignoreSettlingTap(event, appearedAt.current, 'pass')) setOpen(true);
        }}
      >
        <span aria-hidden="true">i</span>
      </button>
      {/* In <body>: the lesson's own rules (form, headings, grid) must not reach the window. */}
      {open &&
        createPortal(
          <CharacterInfoWindow
            t={t}
            character={character}
            triggerRef={button}
            onClose={() => setOpen(false)}
          />,
          document.body,
        )}
    </>
  );
}
