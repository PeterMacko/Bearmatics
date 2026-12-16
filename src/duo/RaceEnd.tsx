// SCRUM-449: the race recap (replaces SCRUM-448's short end screen). The heading, then one
// ranked list (like Pexeso's end ranking, SCRUM-439): finishers by whole seconds (equal seconds
// share a place, the fastest get a small cup), then "didn't finish", then "left" (no place, no
// time). Each row is read as one sentence ("1st place, Blue player, 1:23"). Under it the line
// of Pexeso's end screen (the creator left, everyone else left, the others wait, busy), and a
// polite line with my own result when the recap appears. Next game and Back are the summary's.
import { useEffect, useState } from 'react';
import type { TrailSnapshot } from '../../shared/roomsProtocol';
import { fill, type Copy } from '../i18n';
import { endNote } from './DuoEnd';
import { rankRace, type RaceRankRow } from './raceRank';
import { clockText } from './raceTime';
import SeatBear from './SeatBear';
import { seatName } from './seats';
import type { DuoGone } from './useDuoState';

/** The fastest time's mark: a small cup (an original drawing; decorative). */
export function RaceCup() {
  return (
    <svg className="race-cup" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path
        d="M6 3h8v4.5a4 4 0 0 1-8 0zM6 4.5H3.5a2.5 2.5 0 0 0 2.8 3.4M14 4.5h2.5a2.5 2.5 0 0 1-2.8 3.4M10 11.5v3M6.5 17h7l-.8-2.5H7.3z"
        fill="#ffd23f"
        stroke="#34334f"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** A recap row as read out (EN/SK): place, who, time; or who, didn't finish / left. */
export function raceRowSentence(t: Copy, row: RaceRankRow, you: number, leftSince: boolean) {
  const d = t.duo;
  const r = d.race;
  // As Pexeso's end ranking: "1st place, you, red player, 1:23"; a row without a place starts
  // with the name ("Blue player, didn't finish").
  const start = row.place === null;
  const name = seatName(d.seatNames, row.seat, start && row.seat !== you);
  const who =
    row.seat === you
      ? `${start ? d.you : d.you.toLocaleLowerCase()}, ${seatName(d.seatNames, row.seat)}`
      : name;
  const base =
    row.place !== null
      ? fill(r.rankRow, {
          place: d.placeNames[row.place - 1] ?? '',
          who,
          time: clockText(row.ms ?? 0),
        })
      : fill(r.rowNoPlace, { who, state: row.state === 'dnf' ? r.dnf : d.seatLeftWord });
  // A player who finished (or ran out of time) and left the room after the round.
  return leftSince && row.state !== 'left' ? `${base}, ${d.seatLeft}` : base;
}

/** The polite line about my result: "You are 2nd: 1:23" / "You didn't finish this time". */
export function racePlaceSaid(t: Copy, rows: readonly RaceRankRow[], you: number): string {
  const r = t.duo.race;
  const mine = rows.find((row) => row.seat === you);
  if (!mine || mine.state === 'left') return '';
  if (mine.place === null) return r.youDnf;
  return fill(r.youPlace, {
    place: r.placeShort[mine.place - 1] ?? '',
    time: clockText(mine.ms ?? 0),
  });
}

/** How long after the recap appears my place is said (a live region filled after mount). */
export const RACE_PLACE_SAID_MS = 150;

export default function RaceEndLines({
  t,
  room,
  shown = room,
  gone = null,
  busy = false,
  noteId,
}: {
  t: Copy;
  /** The room now (the line under the ranking follows it). */
  room: TrailSnapshot;
  /** The finished round as first seen (its times and bears; a later Next game cannot rewrite it). */
  shown?: TrailSnapshot;
  gone?: DuoGone;
  busy?: boolean;
  noteId?: string;
}) {
  const d = t.duo;
  const r = d.race;
  const rows = rankRace(shown.result?.times ?? []);
  const view = (seat: number) => shown.seats.find((v) => v.seat === seat);
  // My place, said once politely after the recap appeared.
  const [said, setSaid] = useState('');
  const placeText = racePlaceSaid(t, rows, shown.you);
  useEffect(() => {
    const timer = window.setTimeout(() => setSaid(placeText), RACE_PLACE_SAID_MS);
    return () => window.clearTimeout(timer);
    // Once per recap: a later language change or snapshot does not say it again.
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once per recap
  }, []);
  return (
    <div className="race-end">
      <h3 className="completed-total duo-end-head race-end-title">{r.endTitle}</h3>
      <div className="duo-ranking-box race-ranking-box">
        <ol className="duo-ranking race-ranking" aria-label={d.ranking}>
          {rows.map((row) => {
            const v = view(row.seat);
            const mine = row.seat === shown.you;
            const leftNow = v?.presence === 'left' || row.state === 'left';
            return (
              <li
                key={row.seat}
                className="duo-rank race-end-row"
                data-seat={row.seat}
                data-state={row.state}
                data-place={row.place ?? undefined}
                data-fastest={row.fastest || undefined}
                data-mine={mine || undefined}
              >
                <span className="duo-rank-row" aria-hidden="true">
                  {row.fastest && <RaceCup />}
                  {row.place !== null && <span className="duo-rank-place">{row.place}.</span>}
                  <SeatBear
                    t={t}
                    seat={row.seat}
                    look={v?.look ?? null}
                    mine={mine}
                    size={40}
                    presence={leftNow ? 'left' : 'here'}
                  />
                  {/* A left player's frame says "left" itself (as in Pexeso): no second word. */}
                  {row.state !== 'left' && (
                    <span className="race-end-time">
                      {row.place !== null ? clockText(row.ms ?? 0) : r.dnf}
                    </span>
                  )}
                </span>
                <span className="sr-only">
                  {raceRowSentence(t, row, shown.you, v?.presence === 'left')}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
      <p id={noteId} className="duo-again-wait" role="status" aria-live="polite">
        {endNote(t, room, gone, busy)}
      </p>
      <p className="sr-only race-place-said" role="status" aria-live="polite">
        {said}
      </p>
    </div>
  );
}
