import { useRef, type CSSProperties, type MouseEvent, type RefObject } from 'react';
import type { RoomSnapshot, Seat } from '../../shared/roomsProtocol';
import { fill, pointsText, type Copy } from '../i18n';
import PracticeHeader from '../lesson/PracticeHeader';
import { PexesoBack, PexesoFace } from '../logic/PexesoArt';
import type { PexesoPicture } from '../logic/pexeso';
import usePexesoFit from '../logic/usePexesoFit';
import type { ConnectionStatus } from '../rooms/roomClient';
import { ignoreRepeatClick, TAP_GAP_MS, tooSoonAfter, useAppearedAt } from '../tapGuard';
import type { DuoNews } from './useDuoState';

/** The player's mark: You = coral circle, Friend = sky-blue triangle (shape AND colour). */
export function DuoMark({ mine }: { mine: boolean }) {
  return (
    <svg
      className={`duo-mark ${mine ? 'duo-mark-you' : 'duo-mark-friend'}`}
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
    >
      {mine ? <circle cx="10" cy="10" r="7.5" /> : <path d="M10 2.5l8 14.5H2z" />}
    </svg>
  );
}

const pictureName = (t: Copy, p: string) => t.pexeso.names[p as PexesoPicture] ?? p;

/** A card's accessible name: "Card 4, face down" / "Card 4, apple" / "apple, found by you". */
function cardName(t: Copy, room: RoomSnapshot, index: number): string {
  const card = room.board[index];
  if (!card) return fill(t.pexeso.cardDown, { n: index + 1 });
  const name = pictureName(t, card.p);
  if (!card.found) return fill(t.pexeso.cardUp, { n: index + 1, name });
  return fill(card.by === room.you ? t.duo.cardYours : t.duo.cardFriends, { name });
}

/** The polite message after a move (pairs, misses, whose turn). */
export function newsText(t: Copy, room: RoomSnapshot, news: DuoNews | null): string {
  const d = t.duo;
  if (!news) return '';
  const ev = news.ev;
  const mine = (seat: Seat) => seat === room.you;
  if (ev.k === 'pair' && news.picture)
    return fill(mine(ev.seat) ? d.pairYou : d.pairFriend, { name: pictureName(t, news.picture) });
  if (ev.k === 'miss') return mine(ev.seat) ? d.missYou : d.missFriend;
  if (ev.k === 'turn') return mine(ev.seat) ? d.yourTurn : d.friendTurn;
  if (ev.k === 'joined' || ev.k === 'new-game')
    return room.turn === room.you ? d.yourTurn : d.friendTurn;
  return '';
}

/**
 * SCRUM-373: the 2-player Pexeso board. The rooms server owns the game; this view draws its
 * snapshot with the single-player board, cards and fit hook, the two scores with their marks
 * and whose turn it is. Cards take taps only on this player's turn (aria-disabled otherwise,
 * never `disabled`: focus must not drop); the server ignores any other tap anyway. Card taps
 * have the single-player guards (double tap, 300 ms between taps, 600 ms after the board shows).
 */
export default function DuoGameView({
  t,
  room,
  news,
  conn,
  headingRef,
  onFlip,
}: {
  t: Copy;
  room: RoomSnapshot;
  news: DuoNews | null;
  conn: ConnectionStatus;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onFlip: (index: number) => void;
}) {
  const d = t.duo;
  const shownAt = useAppearedAt({ layout: true });
  const lastTap = useRef(-Infinity);
  const waiting = room.friend === 'away' ? d.friendAway : conn !== 'open' ? d.reconnecting : null;
  const myTurn = room.phase === 'playing' && room.turn === room.you && !room.closing && !waiting;
  const sectionRef = usePexesoFit(room.size, t, myTurn, !!waiting);
  const friend: Seat = room.you === 1 ? 2 : 1;
  const tap = (event: MouseEvent<HTMLButtonElement>, index: number) => {
    const now = performance.now();
    const tooSoon =
      now - lastTap.current < TAP_GAP_MS.card ||
      (event.detail > 0 && tooSoonAfter(shownAt.current, { now }));
    if (ignoreRepeatClick(event, tooSoon) || !myTurn || room.board[index]) return;
    lastTap.current = now;
    onFlip(index);
  };
  const score = (seat: Seat) => {
    const mine = seat === room.you;
    const who = mine ? d.you : d.friend;
    const n = room.scores[seat - 1];
    return (
      <span
        className={`duo-score ${mine ? 'duo-score-you' : 'duo-score-friend'}`}
        data-turn={(room.phase === 'playing' && room.turn === seat) || undefined}
      >
        <DuoMark mine={mine} />
        <span aria-hidden="true">
          {who} {n}
        </span>
        <span className="sr-only">
          {fill(d.scoreLabel, { who, pairs: pointsText(d.pairUnits, n) })}
        </span>
      </span>
    );
  };
  return (
    <section
      ref={sectionRef}
      className="practice pexeso-practice duo-practice"
      data-pairs={room.size}
      data-my-turn={myTurn || undefined}
      style={{ '--cols': 3, '--rows': 4 } as CSSProperties}
    >
      {/* No level pill: the 2-player game is not a Logic level (SCRUM-368 review). */}
      <PracticeHeader t={t}>
        <div className="exercise-position pexeso-status duo-status">
          {score(room.you)}
          {score(friend)}
          <span className="duo-turn" data-mine={room.turn === room.you || undefined}>
            {room.turn === room.you ? d.yourTurn : d.friendTurn}
          </span>
        </div>
      </PracticeHeader>
      <h2 ref={headingRef} tabIndex={-1} className="pexeso-title">
        {t.pexeso.title}
      </h2>
      <div className="pexeso-stage">
        {/* Over the board, so the status line never grows (the polite message says it too). */}
        {waiting && (
          <p className="duo-wait-banner" aria-hidden="true">
            {waiting}
          </p>
        )}
        <div
          className="pexeso-board"
          role="group"
          aria-label={t.pexeso.board}
          data-waiting={!myTurn || undefined}
        >
          {room.board.map((card, index) => {
            const found = !!card?.found;
            const by = card?.found ? card.by : null;
            return (
              <button
                key={index}
                type="button"
                className="pexeso-card"
                data-state={found ? 'found' : card ? 'open' : 'down'}
                data-by={by === null ? undefined : by === room.you ? 'you' : 'friend'}
                aria-label={cardName(t, room, index)}
                aria-disabled={!myTurn || !!card || undefined}
                onClick={(event) => tap(event, index)}
                onKeyDown={(event) => {
                  if (event.repeat && (event.key === 'Enter' || event.key === ' '))
                    event.preventDefault();
                }}
              >
                {/* SCRUM-391: faces and backs of the room's set (the creator's choice). */}
                <span
                  className="pexeso-face"
                  key={card ? 'up' : 'down'}
                  data-set={room.set}
                  data-picture={card?.p}
                >
                  {card ? (
                    <PexesoFace picture={card.p as PexesoPicture} />
                  ) : (
                    <PexesoBack set={room.set} />
                  )}
                </span>
                {by !== null && <DuoMark mine={by === room.you} />}
              </button>
            );
          })}
        </div>
      </div>
      <p className="sr-only pexeso-message" role="status" aria-live="polite" aria-atomic="true">
        <span key={news?.seq ?? 0}>{waiting ?? newsText(t, room, news)}</span>
      </p>
    </section>
  );
}
