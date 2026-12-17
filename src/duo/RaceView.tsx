// SCRUM-448: the race screen. The one-player Number trail board (same cell size, the same drawing
// by pointer and keys, Start again) WITHOUT Next step, Show me and the idle "?" balloon; above
// it the race bear row and the clock. Before go only the 3-2-1 countdown shows (no puzzle exists
// yet). Finished: the board is frozen with my trail, my time big and "Waiting for the others…".
// Driven by props: useDuoState owns the room, the line and what is said.
import { useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { fill, type Copy } from '../i18n';
import FeedbackLine from '../lesson/FeedbackLine';
import PracticeHeader from '../lesson/PracticeHeader';
import NumberTrailBoard from '../logic/NumberTrailBoard';
import type { TrailPuzzle } from '../logic/numberTrail';
import { backStep, keyStep, startLine, type Line } from '../logic/trailBoard';
import { useLessonKeys } from '../logic/useLessonKeys';
import useTrailFit from '../logic/useTrailFit';
import { ignoreRepeatClick } from '../tapGuard';
import { useCompactPractice } from '../useCompactPractice';
import type { ConnectionStatus } from '../rooms/roomClient';
import { RaceBearRow, RaceClock, RaceCountdown } from './RaceParts';
import { clockText, RACE_WARN_LEFT_MS, serverNow, type RaceSeat } from './raceTime';

/** Start again: a round arrow (the one-player button's icon). */
function StartAgainIcon() {
  return (
    <svg className="button-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M5 12a7 7 0 1 0 2.1-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M4 3.5v5h5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Whether a media query matches (follows changes). */
function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(
    () => typeof matchMedia !== 'undefined' && matchMedia(query).matches,
  );
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const media = matchMedia(query);
    const update = () => setMatches(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** Something said politely on the race screen (a new `seq` says it again). */
export type RaceSaid = Readonly<{ seq: number; text: string }>;

export type RaceViewProps = {
  t: Copy;
  /** null before go (the countdown). */
  puzzle: TrailPuzzle | null;
  line: Line;
  latestLine: () => Line;
  onLine: (line: Line) => void;
  /** My accepted time (the board is frozen), or null while I solve. */
  myMs: number | null;
  /** My solved line was sent; the server has not answered yet. */
  checking: boolean;
  /** The round is over for me without a time (time up). */
  timeUp: boolean;
  seats: readonly RaceSeat[];
  you: number;
  goAt: number;
  offset: number;
  limitMs: number;
  conn: ConnectionStatus;
  /** The arrow keys draw (false while a window is open over the screen). */
  keysActive: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** Go, the others' finishes and time up (from the room's events). */
  news: RaceSaid | null;
};

/**
 * The polite line: the room's news (go, finishes, time up), the one “1 minute left” warning
 * and the clock on demand; whichever came last is said.
 */
function useRaceSaid(t: Copy, p: RaceViewProps, running: boolean) {
  const newsSeq = p.news?.seq ?? 0;
  // Mine: the warning or the clock, said after the room's news number `after`.
  const [own, setOwn] = useState<{ seq: number; text: string; after: number }>({
    seq: 0,
    text: '',
    after: -1,
  });
  const latestNews = useRef(newsSeq);
  useEffect(() => {
    latestNews.current = newsSeq;
  }, [newsSeq]);
  const say = (text: string) =>
    setOwn((o) => ({ seq: o.seq + 1, text, after: latestNews.current }));
  // “1 minute left” once, when the last minute starts (a reload later in it says nothing).
  // SCRUM-449 (rv-app #6): once per round (its go): a new clock sample or a language change in
  // the last minute must not say it again.
  const { goAt, limitMs, offset } = p;
  const warnedFor = useRef<number | null>(null);
  useEffect(() => {
    if (!running || warnedFor.current === goAt) return;
    const left = goAt + limitMs - serverNow(offset);
    if (left <= RACE_WARN_LEFT_MS - 5000) return;
    const timer = window.setTimeout(
      () => {
        warnedFor.current = goAt;
        setOwn((o) => ({ seq: o.seq + 1, text: t.duo.race.oneMinute, after: latestNews.current }));
      },
      Math.max(0, left - RACE_WARN_LEFT_MS),
    );
    return () => window.clearTimeout(timer);
  }, [running, goAt, limitMs, offset, t]);
  const mine = own.seq > 0 && own.after === newsSeq;
  return {
    said: { seq: newsSeq * 1000 + own.seq, text: mine ? own.text : (p.news?.text ?? '') },
    say,
  };
}

export default function RaceView(props: RaceViewProps) {
  const { t, puzzle, line, myMs, checking, timeUp, goAt, offset, limitMs } = props;
  const { latestLine, onLine, headingRef } = props;
  const r = t.duo.race;
  const finished = myMs !== null;
  // SCRUM-449 (rv-app #1): no drawing while the connection is down (a solved line could not
  // reach the server); "Connecting again…" shows over the board meanwhile.
  const locked = !puzzle || finished || checking || timeUp || props.conn !== 'open';
  const running = !!puzzle && !finished && !timeUp;
  const { said, say } = useRaceSaid(t, props, running);
  const boardRef = useRef<HTMLDivElement>(null);
  const sectionRef = useTrailFit(puzzle?.size ?? 4, !!puzzle, finished, props.seats.length);
  const waiting = props.conn !== 'open' ? t.duo.reconnecting : null;
  // The square the keys moved to takes focus (as one-player: the board's one Tab stop).
  const focusEnd = useRef(false);
  const end = line[line.length - 1];
  useEffect(() => {
    if (!focusEnd.current) return;
    focusEnd.current = false;
    boardRef.current
      ?.querySelector<HTMLElement>(`[data-square="${end}"]`)
      ?.focus({ preventScroll: true });
  }, [end]);
  // SCRUM-449 (Dev's review 5a): the frozen board shows my whole trail: a square that kept the
  // keys' focus would be raised over the line with its focus ring and break it. Finished: the
  // focus goes to the heading (as the board's own Tab stop is no use any more).
  useEffect(() => {
    if (!finished) return;
    if (boardRef.current?.contains(document.activeElement))
      headingRef.current?.focus({ preventScroll: true });
  }, [finished, headingRef]);
  const keyChange = (next: Line) => {
    if (next === latestLine()) return;
    const active = document.activeElement;
    const inBoard = !!boardRef.current?.contains(active);
    const inLesson = !!active?.closest('.race-practice') && !active.closest('button');
    focusEnd.current = inBoard || active === document.body || inLesson;
    onLine(next);
  };
  useLessonKeys(props.keysActive && !locked && !!puzzle, {
    onArrow: (arrow) => puzzle && keyChange(keyStep(puzzle, latestLine(), arrow)),
    onBackspace: () => keyChange(backStep(latestLine())),
    onEnter: () => {},
  });
  // The clock and Start again in the header row (where one-player shows the position line and
  // Show me), so the bears are all that is added under or beside the board (the one-player cell
  // size). Short landscape phones have no header row: there both go in the side column.
  const compact = useCompactPractice();
  const landscape = useMediaQuery('(orientation: landscape)');
  const top = !(compact && landscape);
  // Larger windows: my time and the status line join the header line too (the side holds only
  // the bears, as tall as one-player's buttons there).
  const wide = top && !compact;
  const startAgain = finished ? null : (
    <div className="answer-actions trail-actions race-actions">
      <button
        type="button"
        className="secondary trail-start-again"
        aria-disabled={locked || undefined}
        onClick={(event: MouseEvent) => {
          if (ignoreRepeatClick(event) || locked || !puzzle) return;
          onLine(startLine(puzzle));
        }}
      >
        <StartAgainIcon />
        {t.trail.startAgain}
      </button>
    </div>
  );
  const clockEl = (
    <RaceClock t={t} goAt={goAt} offset={offset} limitMs={limitMs} stoppedMs={myMs} onSay={say} />
  );
  const status = finished ? r.waitingOthers : checking ? r.checking : timeUp ? r.timeUp : '';
  const myTime = finished && (
    <p className="race-my-time">
      <span className="race-my-time-label">{r.yourTime}</span>
      <span className="race-my-time-value">{clockText(myMs)}</span>
    </p>
  );
  const feedback = <FeedbackLine kind={finished ? 'correct' : 'ready'}>{status}</FeedbackLine>;
  return (
    <section
      ref={sectionRef}
      className="practice trail-practice race-practice"
      data-size={puzzle?.size}
      data-level={puzzle?.level}
      data-phase={puzzle ? 'playing' : 'countdown'}
      data-finished={finished || undefined}
      data-checking={checking || undefined}
      data-clues={puzzle ? puzzle.clues.join(',') : undefined}
      data-walls={puzzle ? puzzle.walls.map(([a, b]) => `${a}-${b}`).join(',') : undefined}
      data-players={props.seats.length}
    >
      {/* The clock where one-player shows "n of N squares"; the bears beside or under the board. */}
      <PracticeHeader t={t}>
        {top ? (
          <div className="exercise-position race-status">
            {clockEl}
            {startAgain}
            {wide && myTime}
            {wide && feedback}
          </div>
        ) : (
          <span />
        )}
      </PracticeHeader>
      <h2 ref={headingRef} className="trail-title" tabIndex={-1}>
        {t.trail.instruction}
      </h2>
      <div className="trail-play">
        <div className="trail-stage">
          {waiting && (
            <p className="duo-wait-banner" aria-hidden="true">
              {waiting}
            </p>
          )}
          {puzzle ? (
            <NumberTrailBoard
              t={t}
              puzzle={puzzle}
              line={line}
              hint={null}
              solved={finished}
              locked={locked}
              balloon="hidden"
              boardRef={boardRef}
              latestLine={latestLine}
              onLine={onLine}
              settleGuard={false}
            />
          ) : (
            <div className="race-board-placeholder" data-size={4} />
          )}
          <RaceCountdown t={t} goAt={goAt} offset={offset} />
        </div>
        <div className="trail-side race-side">
          {!top && clockEl}
          <RaceBearRow t={t} seats={props.seats} you={props.you} />
          {!wide && myTime}
          {!wide && feedback}
          {!top && startAgain}
        </div>
      </div>
      <p id="trail-keys" className="sr-only">
        {t.trail.keys}
      </p>
      <p className="sr-only race-said" role="status" aria-live="polite">
        <span key={said.seq}>{waiting ?? said.text}</span>
      </p>
    </section>
  );
}

/** The polite text of another player's finish: "Blue player finished: 1:23". */
export const finishNews = (t: Copy, Who: string, ms: number) =>
  fill(t.duo.race.finishedNews, { Who, time: clockText(ms) });
