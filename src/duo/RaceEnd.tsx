// SCRUM-448: the short end of a race round (helper 3 / SCRUM-449 replaces it with the recap:
// ranking, shared places, points, the creator-left note): a heading and every seat's time in
// seat order with its bear. Next game (again) and Back are the summary's buttons.
import type { TrailSnapshot } from '../../shared/roomsProtocol';
import { fill, type Copy } from '../i18n';
import SeatBear from './SeatBear';
import { clockText } from './raceTime';
import { seatName } from './seats';

export default function RaceEndLines({ t, room }: { t: Copy; room: TrailSnapshot }) {
  const r = t.duo.race;
  const times = room.result?.times ?? [];
  const look = (seat: number) => room.seats.find((v) => v.seat === seat)?.look ?? null;
  return (
    <div className="race-end">
      <h3 className="race-end-title">{r.endTitle}</h3>
      <ul className="race-end-times" aria-label={r.times}>
        {times.map((x) => {
          const time =
            x.state === 'finished'
              ? clockText(x.ms ?? 0)
              : x.state === 'dnf'
                ? r.dnf
                : t.duo.seatLeftWord;
          const who = x.seat === room.you ? t.duo.you : seatName(t.duo.seatNames, x.seat, true);
          return (
            <li key={x.seat} className="race-end-row" data-seat={x.seat} data-state={x.state}>
              <span aria-hidden="true">
                <SeatBear
                  t={t}
                  seat={x.seat}
                  look={look(x.seat)}
                  mine={x.seat === room.you}
                  presence={x.state === 'left' ? 'left' : 'here'}
                />
              </span>
              <span className="race-end-time">{fill(r.timeLine, { who, time })}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
