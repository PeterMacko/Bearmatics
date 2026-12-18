import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type MouseEvent,
  type RefObject,
} from 'react';
import type { PexesoSnapshot, Seat, SeatView } from '../../shared/roomsProtocol';
import { fill, pointsText, type Copy } from '../i18n';
import PracticeHeader from '../lesson/PracticeHeader';
import { PexesoBack, PexesoFace } from '../logic/PexesoArt';
import type { PexesoPicture } from '../logic/pexeso';
import usePexesoFit from '../logic/usePexesoFit';
import type { ConnectionStatus } from '../rooms/roomClient';
import { ignoreRepeatClick, TAP_GAP_MS, tooSoonAfter, useAppearedAt } from '../tapGuard';
import { SeatShapeIcon } from './SeatBear';
import SeatBearRow, { TURN_SLIDE_MS } from './SeatBearRow';
import { seatName, SEATS_TABLE } from './seats';
import type { DuoNews } from './useDuoState';

/**
 * A player's mark: the seat's colour AND shape (SCRUM-434: the same on every device; red ●,
 * blue ▲, yellow ■, green ★), on the found pairs.
 */
export function DuoMark({ seat }: { seat: Seat }) {
  return <SeatShapeIcon seat={seat} className="duo-mark" />;
}

/** Two cards, one behind the other: the small "pairs" sign beside a bear's count. */
export function PairGlyph() {
  return (
    <svg className="duo-pair-glyph" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect x="2" y="5" width="10" height="13" rx="2" />
      <rect x="8" y="2" width="10" height="13" rx="2" />
    </svg>
  );
}

/** A seat's name for the messages: `Who` at the start of a sentence, `who` inside one. */
export const seatWho = (t: Copy, seat: Seat) => ({
  who: seatName(t.duo.seatNames, seat),
  Who: seatName(t.duo.seatNames, seat, true),
});

/** The spoken pairs (and "on turn") after a bear's name: "3 pairs, on turn". */
export const bearExtra = (t: Copy, pairs: number, onTurn = false) =>
  [pointsText(t.duo.pairUnits, pairs), ...(onTurn ? [t.duo.onTurn] : [])].join(', ');

const pictureName = (t: Copy, p: string) => t.pexeso.names[p as PexesoPicture] ?? p;

/** A card's accessible name: "Card 4, face down" / "Card 4, apple" / "apple, found by you". */
function cardName(t: Copy, room: PexesoSnapshot, index: number): string {
  const card = room.board[index];
  if (!card) return fill(t.pexeso.cardDown, { n: index + 1 });
  const name = pictureName(t, card.p);
  if (!card.found) return fill(t.pexeso.cardUp, { n: index + 1, name });
  if (card.by === null) return fill(t.pexeso.cardFound, { name });
  if (card.by === room.you) return fill(t.duo.cardYours, { name });
  return fill(t.duo.cardOther, { name, of: t.duo.seatOf[SEATS_TABLE[card.by].colour] });
}

/** The line under the bear row: "Your turn" or "Blue player is playing" (SCRUM-439). */
export function turnText(t: Copy, room: PexesoSnapshot): string {
  return room.turn === room.you ? t.duo.yourTurn : fill(t.duo.otherTurn, seatWho(t, room.turn));
}

/**
 * The polite message after a move or a seat change (SCRUM-439): this device's own moves say
 * "You…", everyone else's use the seat's colour name ("Blue player found a pair: apple.").
 */
export function newsText(t: Copy, room: PexesoSnapshot, news: DuoNews | null): string {
  const d = t.duo;
  if (!news) return '';
  const ev = news.ev;
  if (ev.k === 'start')
    return room.turn === room.you ? d.startYou : fill(d.startOther, seatWho(t, room.turn));
  if (ev.k === 'turn') return turnText(t, room);
  if (!('seat' in ev)) return '';
  const mine = ev.seat === room.you;
  const who = seatWho(t, ev.seat);
  if (ev.k === 'pair') {
    if (!news.picture) return '';
    const name = pictureName(t, news.picture);
    return mine ? fill(d.pairYou, { name }) : fill(d.pairOther, { ...who, name });
  }
  if (ev.k === 'miss') return mine ? d.missYou : fill(d.missOther, who);
  if (mine) return '';
  // Away or left can pass the turn in the same message (no own turn event): say so when it is
  // this device's turn now.
  const mineNow = room.phase === 'playing' && room.turn === room.you ? ` ${d.yourTurn}.` : '';
  if (ev.k === 'away') return fill(d.awayNews, who) + mineNow;
  if (ev.k === 'left') return `${fill(d.leftNews, { who: who.Who })}.${mineNow}`;
  if (ev.k === 'back') return fill(d.backNews, who);
  return '';
}

/**
 * SCRUM-439: the bear row above the board, in seat order (taken seats only): each player's bear
 * in its seat frame (mine with the word "You"), the pairs found under it. The player on turn
 * glows (thicker frame; animated only without reduced motion), on every device. Away: greyed
 * with ⏳; left: faded with "left". Every frame says it all in one spoken name. SCRUM-453 (owner
 * review): the shared SeatBearRow (the same row as Trail race's); Pexeso gives only its line
 * (the pairs) and spoken words.
 */
export function DuoBearRow({
  t,
  room,
  turnLive,
  onTurnPass,
}: {
  t: Copy;
  room: PexesoSnapshot;
  turnLive?: number;
  onTurnPass?: () => void;
}) {
  const playing = room.phase === 'playing';
  return (
    <SeatBearRow
      t={t}
      you={room.you}
      lineClassName="duo-bear-pairs"
      // SCRUM-453 (owner review 2): each place as wide as the most pairs one player can have.
      widest={[String(room.settings.size)]}
      turnLive={turnLive}
      onTurnPass={onTurnPass}
      seats={room.seats.map((v: SeatView) => {
        const onTurn = playing && room.turn === v.seat;
        return {
          seat: v.seat,
          look: v.look,
          presence: v.presence,
          onTurn,
          extra: bearExtra(t, v.pairs, onTurn),
          line: (
            <>
              {v.pairs}
              <PairGlyph />
            </>
          ),
        };
      })}
    />
  );
}

/** The live events that can pass the turn (a reconnect's snapshot brings none). */
const PASSES_TURN = new Set(['turn', 'left', 'away']);

/**
 * SCRUM-453 (owner review 2): the turn line fades from the old words to the new ones when the
 * turn passes live (the bear row's marker slides at the same time). The old words are drawn by
 * CSS from `data-was` (no text of the line) for the slide's time.
 */
function useTurnLineFade(text: string, mine: boolean) {
  const lineRef = useRef<HTMLSpanElement>(null);
  const shown = useRef({ text, mine });
  const timer = useRef<number | undefined>(undefined);
  // After the row's effect (children first): `shown` still holds the old words there.
  useLayoutEffect(() => {
    shown.current = { text, mine };
  }, [text, mine]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const onTurnPass = useCallback(() => {
    const el = lineRef.current;
    if (!el) return;
    window.clearTimeout(timer.current);
    el.removeAttribute('data-was');
    void el.offsetWidth; // restart the fade when the turn passes again meanwhile
    el.setAttribute('data-was', shown.current.text);
    el.toggleAttribute('data-was-mine', shown.current.mine);
    timer.current = window.setTimeout(() => {
      el.removeAttribute('data-was');
      el.removeAttribute('data-was-mine');
    }, TURN_SLIDE_MS + 50);
  }, []);
  return { lineRef, onTurnPass };
}

/**
 * SCRUM-373: the Pexeso board with friends (SCRUM-439: 2-4 players). The rooms server owns the
 * game; this view draws its snapshot with the single-player board, cards and fit hook, the bear
 * row and whose turn it is. Cards take taps only on this player's turn (aria-disabled
 * otherwise, never `disabled`: focus must not drop); the server ignores any other tap anyway.
 * Card taps have the single-player guards (double tap, 300 ms between taps, 600 ms after the
 * board shows). Away players are skipped by the server, so only this device's own connection
 * holds the board ("Connecting again…").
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
  room: PexesoSnapshot;
  news: DuoNews | null;
  conn: ConnectionStatus;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onFlip: (index: number) => void;
}) {
  const d = t.duo;
  const shownAt = useAppearedAt({ layout: true });
  const lastTap = useRef(-Infinity);
  const waiting = conn !== 'open' ? d.reconnecting : null;
  const myTurn = room.phase === 'playing' && room.turn === room.you && !room.closing && !waiting;
  const sectionRef = usePexesoFit(room.settings.size, t, myTurn, !!waiting, room.seats.length);
  const turnLine = turnText(t, room);
  const { lineRef, onTurnPass } = useTurnLineFade(turnLine, room.turn === room.you);
  // A reconnect's snapshot keeps the old news (same seq): no slide for a turn missed meanwhile.
  const turnLive = news && PASSES_TURN.has(news.ev.k) ? news.seq : undefined;
  const tap = (event: MouseEvent<HTMLButtonElement>, index: number) => {
    const now = performance.now();
    const tooSoon =
      now - lastTap.current < TAP_GAP_MS.card ||
      (event.detail > 0 && tooSoonAfter(shownAt.current, { now }));
    if (ignoreRepeatClick(event, tooSoon) || !myTurn || room.board[index]) return;
    lastTap.current = now;
    onFlip(index);
  };
  return (
    <section
      ref={sectionRef}
      className="practice pexeso-practice duo-practice"
      data-pairs={room.settings.size}
      data-players={room.seats.length}
      data-my-turn={myTurn || undefined}
      style={{ '--cols': 3, '--rows': 4 } as CSSProperties}
    >
      {/* No level pill: the game with friends is not a Logic level (SCRUM-368 review). */}
      <PracticeHeader t={t}>
        <div className="exercise-position pexeso-status duo-status">
          <DuoBearRow t={t} room={room} turnLive={turnLive} onTurnPass={onTurnPass} />
          {/* SCRUM-453 (owner review 2): always on its own line under the row, both centred. */}
          <span ref={lineRef} className="duo-turn" data-mine={room.turn === room.you || undefined}>
            {turnLine}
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
                data-by={by ?? undefined}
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
                  data-set={room.settings.set}
                  data-picture={card?.p}
                >
                  {card ? (
                    <PexesoFace picture={card.p as PexesoPicture} />
                  ) : (
                    <PexesoBack set={room.settings.set} />
                  )}
                </span>
                {by !== null && <DuoMark seat={by} />}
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
