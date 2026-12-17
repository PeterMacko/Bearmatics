// SCRUM-439: the end screen of Pexeso with friends: the headline, the ranking of the bears that
// played to the end (shared places for ties), the players who left during the game, and the
// line under them (why Play again is gone, or that the others already wait in the waiting room).
import type { PexesoSnapshot, RoomSnapshot, Seat, SeatView } from '../../shared/roomsProtocol';
import { fill, pointsText, type Copy } from '../i18n';
import SeatBear from './SeatBear';
import { PairGlyph } from './DuoGameView';
import { seatName } from './seats';
import { mySeat, type DuoGone } from './useDuoState';

export type RankRow = Readonly<{ seat: Seat; pairs: number; place: number }>;

/**
 * The ranking of the last finished game: the seats in `result.pairs` by pairs (most first), then
 * by seat; equal pairs share the place and the next place skips ("1.", "1.", "3.").
 */
export function ranking(room: PexesoSnapshot): RankRow[] {
  const played = [...(room.result?.pairs ?? [])].sort(
    (a, b) => b.pairs - a.pairs || a.seat - b.seat,
  );
  return played.map((p) => ({
    seat: p.seat,
    pairs: p.pairs,
    place: 1 + played.filter((q) => q.pairs > p.pairs).length,
  }));
}

/** Players who left during the game (not in the result): listed under the ranking, no place. */
export function leavers(room: PexesoSnapshot): SeatView[] {
  const ranked = new Set((room.result?.pairs ?? []).map((p) => p.seat));
  return room.seats.filter((v) => v.presence === 'left' && !ranked.has(v.seat));
}

/** The end screen's headline: alone on top, a tie on top with me, or everyone else. */
export function endHeadline(t: Copy, room: PexesoSnapshot): string {
  const rows = ranking(room);
  const me = rows.find((r) => r.seat === room.you);
  if (!me || me.place !== 1) return t.duo.endPraise;
  return rows.filter((r) => r.place === 1).length > 1 ? t.duo.endDraw : t.duo.endWin;
}

/**
 * Play again cannot start anything any more: the creator left (seat 1 gone, during the game or
 * from the end screen) or cancelled the room. Not for the creator himself. SCRUM-449: both
 * games (the race recap uses the same rules and lines).
 */
export function creatorGone(room: RoomSnapshot, gone: DuoGone): boolean {
  if (room.you === 1) return false;
  if (gone === 'cancelled') return true;
  return room.seats.find((v) => v.seat === 1)?.presence === 'left';
}

/**
 * No Play again on this end screen: the creator is gone, or (rv-app 1) this seat was freed and
 * the others started a new game.
 */
export function againGone(room: RoomSnapshot, gone: DuoGone): boolean {
  return gone === 'restarted' || creatorGone(room, gone);
}

/**
 * The line under the ranking (the id is Play again's description). `busy` (f1): the creator's
 * Play again was refused for now: "Lots of games are starting right now…".
 */
export function endNote(t: Copy, room: RoomSnapshot, gone: DuoGone, busy = false): string {
  const d = t.duo;
  if (gone === 'restarted') return d.othersStarted;
  if (creatorGone(room, gone)) return d.creatorLeft;
  if (gone === 'cancelled') return d.cancelledTitle;
  if (gone === 'left') return d.leftTitle;
  if (busy) return d.busyText;
  if (room.phase === 'waiting' && mySeat(room)?.ready === false) return d.othersWaiting;
  return '';
}

export default function DuoEndLines({
  t,
  room,
  shown = room,
  gone,
  busy = false,
  noteId,
}: {
  t: Copy;
  /** The room now (the line under the ranking follows it). */
  room: PexesoSnapshot;
  /**
   * rv-app 3: the finished game as first seen (headline, ranking, leavers and their bears), so a
   * later Play again of the creator does not rewrite it. Default: `room`.
   */
  shown?: PexesoSnapshot;
  gone: DuoGone;
  /** f1: the creator's Play again was refused for now (the busy line). */
  busy?: boolean;
  noteId: string;
}) {
  const d = t.duo;
  const view = (seat: Seat) => shown.seats.find((v) => v.seat === seat);
  const rows = ranking(shown);
  const left = leavers(shown);
  return (
    <>
      <p className="completed-total duo-end-head">{endHeadline(t, shown)}</p>
      <div className="duo-ranking-box">
        <ol className="duo-ranking" aria-label={d.ranking}>
          {rows.map((r) => {
            const v = view(r.seat);
            const mine = r.seat === shown.you;
            const pairs = pointsText(d.pairUnits, r.pairs);
            const who = mine
              ? `${d.you.toLocaleLowerCase()}, ${seatName(d.seatNames, r.seat)}`
              : seatName(d.seatNames, r.seat);
            const sentence =
              fill(d.rankLine, { place: d.placeNames[r.place - 1] ?? '', who, pairs }) +
              (v?.presence === 'left' ? `, ${d.seatLeft}` : '');
            return (
              <li
                key={r.seat}
                className="duo-rank"
                data-seat={r.seat}
                data-place={r.place}
                data-mine={mine || undefined}
              >
                <span className="duo-rank-row" aria-hidden="true">
                  <span className="duo-rank-place">{r.place}.</span>
                  <SeatBear
                    t={t}
                    seat={r.seat}
                    look={v?.look ?? null}
                    mine={mine}
                    size={40}
                    presence={v?.presence === 'left' ? 'left' : 'here'}
                  />
                  <span className="duo-bear-pairs">
                    {r.pairs}
                    <PairGlyph />
                  </span>
                </span>
                <span className="sr-only">{sentence}</span>
              </li>
            );
          })}
        </ol>
        {left.length > 0 && (
          <ul className="duo-ranking duo-leavers">
            {left.map((v) => (
              <li key={v.seat} className="duo-rank" data-seat={v.seat} data-left="true">
                <span className="duo-rank-row" aria-hidden="true">
                  <SeatBear t={t} seat={v.seat} look={v.look} size={40} presence="left" />
                  <span className="duo-bear-pairs">
                    {v.pairs}
                    <PairGlyph />
                  </span>
                </span>
                <span className="sr-only">
                  {fill(d.leftLine, {
                    who: seatName(d.seatNames, v.seat, true),
                    pairs: pointsText(d.pairUnits, v.pairs),
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p id={noteId} className="duo-again-wait" role="status" aria-live="polite">
        {endNote(t, room, gone, busy)}
      </p>
    </>
  );
}
