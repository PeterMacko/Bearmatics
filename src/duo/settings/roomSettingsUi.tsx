// SCRUM-456/457: the app side of the room settings, one definition per game: its fields in order
// (each field's control, legend and option names), the read-only line the others see, the polite
// news on a change and the public list row's words and picture. RoomSettingsBlock, the public
// list and the remembered settings read only these definitions: no other app code branches on
// the game for its settings. All words come from the i18n files (SK + EN).
import type { ReactNode } from 'react';
import { fill, pointsText, type Copy } from '../../i18n';
import { PexesoBack } from '../../logic/PexesoArt';
import type { PexesoSet } from '../../logic/pexeso';
import type { TrailLevel } from '../../logic/numberTrail';
import RaceGameIcon from '../RaceGameIcon';
import {
  ROOM_SETTINGS,
  type PexesoSettings,
  type RoomGame,
  type SettingsOf,
  type TrailSettings,
} from './types';

/** A settings value as the generic code handles it (each game's own type inside). */
export type SettingValue = string | number;
export type AnySettings = Readonly<Record<string, SettingValue>>;

/**
 * One field of a game's settings. `radio`: a radio group with a legend; `cardSet`: the Pexeso
 * card-set tiles (CardSetChoice, with the set's card back; its own legend "Cards").
 */
export type FieldUi<S> = {
  key: keyof S & string;
  control: 'radio' | 'cardSet';
  /** The radios' `name` (unique on the page). */
  name: string;
  /** Classes added to the field's fieldset (layout per game). */
  className: string;
  /** Classes of each radio's label (`radio` only). */
  optionClassName?: string;
  legend: (t: Copy) => string;
  /** The option's accessible name ("Level 3 · 6×6", "10 pictures"). */
  optionName: (t: Copy, value: SettingValue) => string;
  /** The option's visible content (aria-hidden; `radio` only). */
  optionContent?: (t: Copy, value: SettingValue) => ReactNode;
};

export type GameSettingsUi<S> = {
  fields: readonly FieldUi<S>[];
  /** Allowed values per field, in display order (the shared definition's). */
  options: { readonly [K in keyof S]: readonly S[K][] };
  /** Classes of the block (both views; layout hooks per game). */
  className: string;
  /** Classes of the others' read-only view, its line and its news. */
  readClassName: string;
  lineClassName: string;
  newsClassName: string;
  /** The others' read-only line ("Level 3 · 6×6", "10 pictures · Pokémon cards"). */
  line: (t: Copy, s: S) => string;
  /** A small decorative picture beside the line (the Pexeso card back), or none. */
  lineArt?: (s: S) => ReactNode;
  /** The polite news on the others' devices when the creator changes something. */
  chosen: (t: Copy, s: S) => string;
  /** The public list row: its spoken name (`code` already spoken), short visible text, picture. */
  rowName: (t: Copy, code: string, s: S) => string;
  rowShort: (t: Copy, s: S) => string;
  rowArt: (s: S) => ReactNode;
};

/** The level as the child counts it (engine 9-12 = L1-L4). */
export const shownLevel = (level: TrailLevel) => level - 8;

/** "Level 3 · 6×6" (the race's read-only line and the creator's option names). */
export const levelLine = (t: Copy, level: TrailLevel) =>
  fill(t.duo.race.levelRead, { n: shownLevel(level), name: t.logicLevels[level] });

const sizeText = (t: Copy, size: number) => pointsText(t.duo.sizeUnits, size);

/** The small card back of a set (decorative), as in the public list row. */
function SetBack({ set, className }: { set: PexesoSet; className: string }) {
  return (
    <span
      className={`pexeso-card ${className}`}
      data-state="down"
      data-set={set}
      aria-hidden="true"
    >
      <span className="pexeso-face">
        <PexesoBack set={set} />
      </span>
    </span>
  );
}

const pexesoUi: GameSettingsUi<PexesoSettings> = {
  fields: [
    {
      key: 'size',
      control: 'radio',
      name: 'duo-size',
      className: 'duo-sizes',
      legend: (t) => t.duo.pictures,
      optionName: (t, n) => sizeText(t, Number(n)),
      optionContent: (t, n) => (
        <>
          {n} <span>{t.duo.picturesWord}</span>
        </>
      ),
    },
    {
      key: 'set',
      control: 'cardSet',
      name: 'duo-cards',
      className: 'duo-card-sets',
      legend: (t) => t.pexeso.cardSets,
      optionName: (t, set) => t.pexeso.setNames[set as PexesoSet],
    },
  ],
  options: ROOM_SETTINGS.pexeso.options,
  className: 'pexeso-settings',
  readClassName: 'pexeso-settings-read',
  lineClassName: 'pexeso-settings-line',
  newsClassName: 'pexeso-settings-news',
  line: (t, s) =>
    fill(t.duo.settingsLine, { size: sizeText(t, s.size), cards: t.duo.listCards[s.set] }),
  lineArt: (s) => <SetBack set={s.set} className="room-settings-back" />,
  chosen: (t, s) =>
    fill(t.duo.settingsChosen, { size: sizeText(t, s.size), cards: t.duo.listCards[s.set] }),
  rowName: (t, code, s) =>
    fill(t.duo.publicRow, { code, size: sizeText(t, s.size), cards: t.duo.listCards[s.set] }),
  rowShort: (t, s) => sizeText(t, s.size),
  rowArt: (s) => <SetBack set={s.set} className="duo-public-back" />,
};

const trailUi: GameSettingsUi<TrailSettings> = {
  fields: [
    {
      key: 'level',
      control: 'radio',
      name: 'race-level',
      className: 'race-levels',
      optionClassName: 'race-level-option',
      legend: (t) => t.duo.race.level,
      optionName: (t, l) => levelLine(t, l as TrailLevel),
      optionContent: (t, l) => (
        <>
          <span className="race-level-n">
            {fill(t.duo.race.levelOption, { n: shownLevel(l as TrailLevel) })}
          </span>
          <span className="race-level-name">{t.logicLevels[l as TrailLevel]}</span>
        </>
      ),
    },
  ],
  options: ROOM_SETTINGS.trail.options,
  className: 'race-level',
  readClassName: 'race-level-read',
  lineClassName: 'race-level-line',
  newsClassName: 'race-level-news',
  line: (t, s) => levelLine(t, s.level),
  chosen: (t, s) => fill(t.duo.race.levelChosen, { n: shownLevel(s.level) }),
  rowName: (t, code, s) => fill(t.duo.race.publicRow, { code, n: shownLevel(s.level) }),
  rowShort: (t, s) => fill(t.duo.race.publicLevel, { n: shownLevel(s.level) }),
  rowArt: () => (
    // SCRUM-448: a race shows its picture where a Pexeso row shows its card back.
    <span className="duo-public-back duo-public-race" aria-hidden="true">
      <RaceGameIcon />
    </span>
  ),
};

const UI: { [G in RoomGame]: GameSettingsUi<SettingsOf<G>> } = { pexeso: pexesoUi, trail: trailUi };

/** The game's settings UI for the generic code (values handled as plain field values). */
export const settingsUi = (game: RoomGame) => UI[game] as unknown as GameSettingsUi<AnySettings>;
