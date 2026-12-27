// SCRUM-485: how a character type looks in the info window: our own small icon and two colours,
// always shown with the type's word. The icons are everyday things (a plug, a campfire, a kite)
// and deliberately not the symbols of any card game.
import type { ReactNode } from 'react';
import type { CharacterType } from './characterInfo';

/**
 * `ink`: chips (white text on it), full paws and measuring lines; `soft`: the header behind dark
 * text. Contrast at least 4.5:1 (characterTypes.test).
 */
export const TYPE_COLOURS: Readonly<Record<CharacterType, { ink: string; soft: string }>> = {
  bug: { ink: '#5a6b12', soft: '#eef3cf' },
  dark: { ink: '#4a4458', soft: '#e4e0ea' },
  dragon: { ink: '#5a48b8', soft: '#e6e1fb' },
  electric: { ink: '#8a6100', soft: '#fff1b8' },
  fairy: { ink: '#a83a72', soft: '#fde3ef' },
  fighting: { ink: '#a13a24', soft: '#fbe0d8' },
  fire: { ink: '#b5420c', soft: '#ffe3cf' },
  flying: { ink: '#3f66a6', soft: '#e0ebfb' },
  ghost: { ink: '#64478f', soft: '#ebe0f7' },
  grass: { ink: '#2d7338', soft: '#dff3dd' },
  ground: { ink: '#80561f', soft: '#f4e6cf' },
  ice: { ink: '#1f6f86', soft: '#d9f3f8' },
  normal: { ink: '#6a6458', soft: '#efebe2' },
  poison: { ink: '#8a3a94', soft: '#f4def6' },
  psychic: { ink: '#b0305e', soft: '#ffe0e9' },
  rock: { ink: '#6d5f33', soft: '#ece5cd' },
  water: { ink: '#2263a8', soft: '#dcebff' },
};

/** Line drawings on 24 x 24 in the text colour. */
const SHAPES: Readonly<Record<CharacterType, ReactNode>> = {
  // A ladybird.
  bug: (
    <>
      <path d="M5 14a7 7 0 0 1 14 0 7 7 0 0 1-14 0zM12 7v14M9 7.5a3 3 0 0 1 6 0" />
      <path d="M9.5 4.8 8 2.8M14.5 4.8 16 2.8M8.7 12.5v.1M15.3 12.5v.1M9.3 16.8v.1M14.7 16.8v.1" />
    </>
  ),
  // A bat.
  dark: (
    <path d="M12 9.5 10.5 7v3C7.5 6.5 4 7 2 8.5c1.5 1 2 3 2 5 1.5-1 3-.8 4 .5 1.5-.6 3 .5 4 3 1-2.5 2.5-3.6 4-3 1-1.3 2.5-1.5 4-.5 0-2 .5-4 2-5-2-1.5-5.5-2-8.5 1.5V7z" />
  ),
  // An egg with a zigzag shell.
  dragon: (
    <path d="M12 2.5c4 0 7 6 7 10.5a7 7 0 0 1-14 0c0-4.5 3-10.5 7-10.5zM5.2 13l3.3-2.5 3.5 3 3.5-3 3.3 2.5" />
  ),
  // A plug with its cable.
  electric: <path d="M9 2.5V7M15 2.5V7M6.5 7h11v3.5a5.5 5.5 0 0 1-11 0zM12 16v2.5c0 2 3 1 3 3" />,
  // A wand with a sparkle.
  fairy: <path d="M4 20.5 13.5 11M17 3v8M13 7h8M6 4v4M4 6h4M18.5 16v4M16.5 18h4" />,
  // A dumbbell.
  fighting: <path d="M8.5 12h7M8.5 6.5v11h-3v-11zM18.5 6.5v11h-3v-11zM2.5 9.5v5M21.5 9.5v5" />,
  // A campfire: two logs under a flame.
  fire: (
    <path d="M4 21l16-4M4 17l16 4M12 15c-3 0-4.5-2-4.5-4.2C7.5 8 10.5 7 11 3c3 2 5.5 4.8 5.5 7.8C16.5 13 15 15 12 15z" />
  ),
  // A kite.
  flying: (
    <path d="M20.5 3.5 19 12.5 8.5 15.5 11.5 5zM20.5 3.5l-12 12M11.5 5 19 12.5M8.5 15.5c-.5 2.5-2.5 1.5-3 3-.3 1-1 1.8-2.5 2" />
  ),
  // A child under a sheet.
  ghost: (
    <path d="M5 20.5V11a7 7 0 0 1 14 0v9.5l-2.3-2-2.4 2-2.3-2-2.3 2-2.4-2zM9.5 11v.8M14.5 11v.8" />
  ),
  // Blades of grass.
  grass: (
    <path d="M3 20.5h18M12 20.5c0-6-.5-11-3-16 4 3 5.5 9 5 16M8 20.5c0-4-1.5-7-4.5-9 4.5.5 7 4 7 9M16 20.5c0-4 1.5-7 4.5-8.5-1.5 2.5-2 5-2 8.5" />
  ),
  // A spade in the soil.
  ground: (
    <path d="M12 3v9M9.5 3h5M8.5 12h7v3.5c0 2-1.5 3.5-3.5 5-2-1.5-3.5-3-3.5-5zM2.5 18.5h4M17.5 18.5h4" />
  ),
  // An ice lolly.
  ice: <path d="M7 15.5V8a5 5 0 0 1 10 0v7.5zM12 15.5v6M10.3 8.5v3.5M13.7 8.5v3.5" />,
  // A smile.
  normal: <path d="M3 12a9 9 0 0 1 18 0 9 9 0 0 1-18 0zM8 14c1.8 3 6.2 3 8 0M9 9v.8M15 9v.8" />,
  // A flask with bubbles.
  poison: (
    <path d="M9.5 3h5M10.5 3v6L5 18.5c-.6 1.2.1 2.5 1.5 2.5h11c1.4 0 2.1-1.3 1.5-2.5L13.5 9V3M7.5 15h9M11 18v.1M14 17.8v.1" />
  ),
  // A spiral.
  psychic: (
    <path d="M12 12.5c0-1.2 2-1.2 2 .5 0 2-4.5 2.5-4.5-.8 0-4 7.5-4.2 7.5.8 0 6-10.5 6.2-10.5-.8C6.5 4 20.5 3.5 20.5 13c0 4-2.5 6.5-5 7.5" />
  ),
  // Two stones.
  rock: (
    <path d="M2.5 19.5 5 11l5-3.5 4.5 3 2 9zM15.5 14l3-1.5 3 3v4h-5M5 11l4.5 2.5 5-3M9.5 13.5l-1 6" />
  ),
  // Waves.
  water: (
    <path d="M2.5 7.5c2-2 4.2-2 6.3 0s4.3 2 6.4 0 4.3-2 6.3 0M2.5 12.5c2-2 4.2-2 6.3 0s4.3 2 6.4 0 4.3-2 6.3 0M2.5 17.5c2-2 4.2-2 6.3 0s4.3 2 6.4 0 4.3-2 6.3 0" />
  ),
};

export function TypeIcon({ type }: { type: CharacterType }) {
  return (
    <svg className="character-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {SHAPES[type]}
    </svg>
  );
}
