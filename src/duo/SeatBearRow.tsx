// SCRUM-453 (owner review): the one bear row both games with friends show while playing
// (Pexeso: the pairs under each bear; Trail race: "solving…" / "✓ 1:23" / "didn't finish").
// Each taken seat in seat order: the player's bear in its seat frame (SeatBear, mine with
// "You") and one short line under it. A game says only what the line shows and what the frame's
// spoken name adds; the row, its places and their look are the same code.
import type { ReactNode } from 'react';
import type { BearLook } from '../../shared/bearLook';
import type { Copy } from '../i18n';
import SeatBear, { type SeatPresence } from './SeatBear';
import type { SeatNumber } from './seats';

export type SeatBearRowSeat = {
  seat: SeatNumber;
  look?: BearLook | null;
  presence?: SeatPresence;
  /** On turn: the frame's glow (Pexeso). */
  onTurn?: boolean;
  /** More of the frame's spoken name (pairs, "solving"). */
  extra?: string;
  /** The line under the bear (decorative: the frame's name says it). Empty: no line. */
  line?: ReactNode;
  /** More data attributes on the seat's place (`data-race`, `data-ms`). */
  data?: Record<`data-${string}`, string | number | undefined>;
};

export type SeatBearRowProps = {
  t: Copy;
  /** This device's seat (its frame holds "You"). */
  you: number;
  seats: readonly SeatBearRowSeat[];
  /** The bear's size in px. */
  size?: number;
  /** More classes: the row (`race-bears`), each place (`race-bear`), each line (`race-bear-state`). */
  className?: string;
  itemClassName?: string;
  lineClassName?: string;
  /**
   * Every line this row can show, at its widest (e.g. "solving…", "didn't finish", "✓ 12:34"):
   * each place is as wide as the widest of them (or its frame), so a changing line never moves
   * a bear (CSS draws them, hidden and stacked, under each frame).
   */
  widest?: readonly string[];
};

const cls = (...names: (string | undefined)[]) => names.filter(Boolean).join(' ');

export default function SeatBearRow({
  t,
  you,
  seats,
  size = 40,
  className,
  itemClassName,
  lineClassName,
  widest,
}: SeatBearRowProps) {
  return (
    <ul className={cls('duo-bears', className)} aria-label={t.duo.places}>
      {seats.map((s) => (
        <li
          key={s.seat}
          className={cls('duo-bear', itemClassName)}
          data-seat={s.seat}
          data-widest={widest?.join('\n')}
          {...s.data}
        >
          <SeatBear
            t={t}
            seat={s.seat}
            look={s.look ?? null}
            mine={s.seat === you}
            size={size}
            presence={s.presence}
            onTurn={s.onTurn}
            extra={s.extra}
          />
          {s.line !== undefined && s.line !== null && s.line !== '' && (
            <span className={cls('duo-bear-line', lineClassName)} aria-hidden="true">
              {s.line}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

export type SeatRankItemProps = {
  t: Copy;
  seat: SeatNumber;
  look?: BearLook | null;
  mine?: boolean;
  /** The player left: the faded frame with "left". */
  left?: boolean;
  /** The ranking place ("1."); none: no place (a leaver, a race's "didn't finish"). */
  place?: number | null;
  /** Before the place (the race's fastest cup). */
  before?: ReactNode;
  /** After the frame (the pairs, the race time). */
  after?: ReactNode;
  /** The whole line in words (the visible row is decorative). */
  sentence: ReactNode;
  className?: string;
  /** More data attributes on the item (`data-place`, `data-mine`, `data-state`). */
  data?: Record<`data-${string}`, string | number | boolean | undefined>;
};

/**
 * SCRUM-453 (owner review): one place of an end screen's ranking, shared by Pexeso (DuoEnd) and
 * Trail race (RaceEnd): [cup] place. [frame] pairs/time, read as one sentence.
 */
export function SeatRankItem({
  t,
  seat,
  look = null,
  mine = false,
  left = false,
  place = null,
  before,
  after,
  sentence,
  className,
  data,
}: SeatRankItemProps) {
  return (
    <li className={cls('duo-rank', className)} data-seat={seat} {...data}>
      <span className="duo-rank-row" aria-hidden="true">
        {before}
        {place !== null && <span className="duo-rank-place">{place}.</span>}
        <SeatBear
          t={t}
          seat={seat}
          look={look}
          mine={mine}
          size={40}
          presence={left ? 'left' : 'here'}
        />
        {after}
      </span>
      <span className="sr-only">{sentence}</span>
    </li>
  );
}
