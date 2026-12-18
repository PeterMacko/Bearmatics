// SCRUM-434/438: a player's bear in its seat frame (waiting room; SCRUM-439 puts it in the game's
// bear row and on the end screen). The frame is always drawn in the seat colour (>= 3 px) with
// the seat's shape badge on its corner, so two equal bears stay apart; my own frame also holds
// the word "You"/"Ty" right of the bear: [[bear] You]. The picture is decorative: the frame has
// one spoken name ("You, red player", "Blue player, away").
import type { ReactNode } from 'react';
import type { BearLook } from '../../shared/bearLook';
import BearIcon from '../account/BearIcon';
import type { Copy } from '../i18n';
import { SEATS_TABLE, seatName, type SeatNumber } from './seats';

export type { SeatPresence } from '../../shared/roomsProtocol';
import type { SeatPresence } from '../../shared/roomsProtocol';

/** The seat's shape (● ▲ ■ ★) in its colour, drawn (not an emoji: the same everywhere). */
export function SeatShapeIcon({ seat, className }: { seat: SeatNumber; className?: string }) {
  const { shape } = SEATS_TABLE[seat];
  return (
    <svg
      className={`seat-shape ${className ?? ''}`}
      data-seat={seat}
      data-shape={shape}
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
    >
      {shape === 'circle' ? (
        <circle cx="10" cy="10" r="7.5" />
      ) : shape === 'triangle' ? (
        <path d="M10 2.2l8.2 15H1.8z" />
      ) : shape === 'square' ? (
        <rect x="3" y="3" width="14" height="14" rx="1.5" />
      ) : (
        <path d="M10 1.6l2.5 5.4 5.9.6-4.4 4 1.3 5.8L10 14.4l-5.3 3 1.3-5.8-4.4-4 5.9-.6z" />
      )}
    </svg>
  );
}

/**
 * A frame's spoken name: "You, red player" / "Blue player", then `extra` (SCRUM-439: pairs, on
 * turn) and ", away" / ", left" / ", not back yet" after commas.
 */
export function seatBearName(
  t: Copy,
  {
    seat,
    mine,
    presence = 'here',
    notBack = false,
    extra,
  }: {
    seat: SeatNumber;
    mine: boolean;
    presence?: SeatPresence;
    notBack?: boolean;
    extra?: string;
  },
): string {
  const d = t.duo;
  const parts = [
    mine ? `${d.you}, ${seatName(d.seatNames, seat)}` : seatName(d.seatNames, seat, true),
  ];
  // SCRUM-439: the pairs before the presence ("Blue player, 1 pair, away").
  if (extra) parts.push(extra);
  if (presence === 'away') parts.push(d.seatAway);
  else if (presence === 'left') parts.push(d.seatLeft);
  else if (notBack) parts.push(d.notBack);
  return parts.join(', ');
}

export type SeatBearProps = {
  t: Copy;
  seat: SeatNumber;
  /** The player's bear (signed in) or null (a guest: the plain bear). */
  look?: BearLook | null;
  /** This device's own seat: the word "You"/"Ty" inside the frame. */
  mine?: boolean;
  /** The bear's size in px (at least 40). */
  size?: number;
  presence?: SeatPresence;
  /** After a game: this player has not pressed Play again yet (greyed, ⏳, "not back yet"). */
  notBack?: boolean;
  /** On turn: a thicker frame and a glow in the seat colour (no animation with reduced motion). */
  onTurn?: boolean;
  /** A free place: a dotted outline, no bear. */
  empty?: boolean;
  /** More of the spoken name after the seat (SCRUM-439: pairs, "on turn"). */
  extra?: string;
  /** SCRUM-453 (owner review 2): drawn on the place (positioned on the frame): the turn marker. */
  marker?: ReactNode;
};

export const SEAT_BEAR_MIN = 40;

export default function SeatBear({
  t,
  seat,
  look = null,
  mine = false,
  size = 44,
  presence = 'here',
  notBack = false,
  onTurn = false,
  empty = false,
  extra,
  marker,
}: SeatBearProps) {
  const bear = Math.max(SEAT_BEAR_MIN, size);
  if (empty)
    return (
      <span
        className="seat-place seat-place-empty"
        role="img"
        aria-label={t.duo.freePlace}
        data-seat={seat}
        data-empty="true"
      >
        <span className="seat-bear seat-bear-empty">
          <span className="seat-bear-hole" style={{ width: bear, height: bear }} />
        </span>
      </span>
    );
  const info = SEATS_TABLE[seat];
  const note =
    presence === 'left'
      ? t.duo.seatLeftWord
      : presence === 'away'
        ? null
        : notBack
          ? t.duo.notBack
          : null;
  const waiting = presence === 'away' || (presence === 'here' && notBack);
  return (
    <span
      className="seat-place"
      role="img"
      aria-label={seatBearName(t, { seat, mine, presence, notBack, extra })}
      data-seat={seat}
      data-colour={info.colour}
      data-shape={info.shape}
      data-mine={mine || undefined}
      data-presence={presence}
      data-not-back={(presence === 'here' && notBack) || undefined}
      data-turn={onTurn || undefined}
    >
      <span className="seat-bear">
        <span className="seat-bear-pic">
          <BearIcon look={look ?? undefined} size={bear} />
          {waiting && <span className="seat-bear-wait">⏳</span>}
        </span>
        {mine && <span className="seat-bear-you">{t.duo.you}</span>}
        <span className="seat-bear-badge">
          <SeatShapeIcon seat={seat} />
        </span>
      </span>
      {note && <span className="seat-bear-note">{note}</span>}
      {marker}
    </span>
  );
}
