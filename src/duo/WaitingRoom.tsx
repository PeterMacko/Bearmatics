// SCRUM-434/438: the waiting room (replaces the code screen for private and public games, the
// creator's and the joiners'): the code, the 4 places in seat order and, for the creator, Start.
// Driven by props only (useDuoState gives it the room's seats).
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import type { SeatView } from '../../shared/roomsProtocol';
import { fill, type Copy } from '../i18n';
import Icon from '../Icon';
import MenuHeading from '../MenuHeading';
import { ignoreSettlingTap, tooSoonAfter, useAppearedAt } from '../tapGuard';
import SeatBear from './SeatBear';
import { SEAT_NUMBERS, seatName, type SeatNumber } from './seats';

/** A taken seat as the room shows it (the rooms protocol's SeatView). */
export type WaitingSeat = SeatView;

/** Start works with at least 2 seats that are ready and here (the server's rule, shown). */
export const canStart = (seats: readonly WaitingSeat[]) =>
  seats.filter((s) => s.ready && s.presence === 'here').length >= 2;

/** "Blue player joined" / "Blue player left" for the seats that came or went (never mine). */
export function seatNews(
  t: Copy,
  before: readonly WaitingSeat[],
  after: readonly WaitingSeat[],
  you: SeatNumber | null,
): string {
  const d = t.duo;
  const here = (list: readonly WaitingSeat[]) =>
    new Set(list.filter((s) => s.presence !== 'left').map((s) => s.seat));
  const was = here(before);
  const is = here(after);
  const lines: string[] = [];
  for (const seat of SEAT_NUMBERS) {
    if (seat === you) continue;
    const who = seatName(d.seatNames, seat, true);
    if (is.has(seat) && !was.has(seat)) lines.push(fill(d.joinedNews, { who }));
    else if (was.has(seat) && !is.has(seat)) lines.push(fill(d.leftNews, { who }));
  }
  return lines.join('. ');
}

/** The polite line: joins and leaves since the room was first shown (none for the first look). */
function useSeatNews(t: Copy, seats: readonly WaitingSeat[] | null, you: SeatNumber | null) {
  const before = useRef<readonly WaitingSeat[] | null>(null);
  const [news, setNews] = useState({ n: 0, text: '' });
  useEffect(() => {
    if (!seats) return;
    const prev = before.current;
    before.current = seats;
    if (!prev) return;
    const text = seatNews(t, prev, seats, you);
    if (text) setNews((o) => ({ n: o.n + 1, text }));
    // `t` is read for the words only: a language change must not announce anything.
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- per seat change
  }, [seats]);
  return news;
}

export type WaitingRoomProps = {
  t: Copy;
  /** The room's code (null until the creator's room answers). */
  code: string | null;
  /** The tiles of the code (DuoScreens' code tiles). */
  tiles: (code: string) => ReactNode;
  /** This room is in the public list (the 426 line). */
  publicGame: boolean;
  /** The taken seats in seat order (null until the room answers). */
  seats: readonly WaitingSeat[] | null;
  /** This device's seat (seat 1 = the creator, who has Start). */
  you: SeatNumber | null;
  /** Changes with every screen change (focus, tap guard). */
  shownAt: number;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onStart: () => void;
  /** SCRUM-448: the eyebrow (default: Pexeso with friends). */
  eyebrow?: string;
  /** SCRUM-456: the room's settings block (under the places; RoomSettingsBlock). */
  settingsBlock?: ReactNode;
};

/** The waiting room. Back (app bar) leaves it: the creator's Back cancels it for everyone. */
export default function WaitingRoom({
  t,
  code,
  tiles,
  publicGame,
  seats,
  you,
  shownAt: key,
  headingRef,
  onStart,
  eyebrow,
  settingsBlock,
}: WaitingRoomProps) {
  const d = t.duo;
  const shownAt = useAppearedAt({ resetKey: key });
  const news = useSeatNews(t, seats, you);
  const lastStart = useRef(-Infinity);
  const creator = you === 1;
  const ready = !!seats && canStart(seats);
  const start = (event: MouseEvent) => {
    // The rest of the tap that opened the room, and a double tap, start nothing; one start per
    // tap (a second quick tap after a start is ignored too).
    if (ignoreSettlingTap(event, shownAt.current, 'pass')) return;
    if (!ready) return;
    if (event.detail > 0 && tooSoonAfter(lastStart.current)) return void event.preventDefault();
    lastStart.current = performance.now();
    onStart();
  };
  const bySeat = new Map(seats?.map((s) => [s.seat, s]));
  return (
    <section className="selection pick-screen duo-screen duo-code duo-waiting">
      <MenuHeading
        eyebrow={eyebrow ?? d.eyebrow}
        title={d.codeTitle}
        intro={d.codeIntro}
        headingRef={headingRef}
      />
      <div className="pick-panel">
        {code && tiles(code)}
        {code && publicGame && <p className="duo-public-line">{d.codePublic}</p>}
        {seats && (
          // The box is the bears' size container (they grow up to 56 px when the row has room).
          <div className="seat-places-box">
            <ul className="seat-places" aria-label={d.places}>
              {SEAT_NUMBERS.map((seat) => {
                const s = bySeat.get(seat);
                return (
                  <li key={seat} className="seat-places-item">
                    {s ? (
                      <SeatBear
                        t={t}
                        seat={seat}
                        look={s.look}
                        mine={seat === you}
                        presence={s.presence}
                        notBack={!s.ready}
                      />
                    ) : (
                      <SeatBear t={t} seat={seat} empty />
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {seats && settingsBlock}
        {creator && seats ? (
          <div className="duo-start-area">
            <button
              type="button"
              className="primary duo-room-start"
              aria-disabled={!ready || undefined}
              aria-describedby={ready ? undefined : 'duo-start-hint'}
              onClick={start}
            >
              <Icon name="play" />
              {d.start}
            </button>
            <p id="duo-start-hint" className="duo-start-hint">
              {ready ? '' : d.startHint}
            </p>
          </div>
        ) : (
          <p className="duo-wait-line">{!code ? d.codeWaiting : seats ? d.waitingCreator : ''}</p>
        )}
        <p className="sr-only duo-seat-news" role="status" aria-live="polite">
          <span key={news.n}>{news.text}</span>
        </p>
      </div>
    </section>
  );
}
