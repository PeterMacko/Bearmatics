// SCRUM-373: the game with friends as a lesson for the shell (board, end screen, points run).
import { useEffect, useMemo, useRef } from 'react';
import type { TrailSnapshot } from '../../shared/roomsProtocol';
import { fill, type Copy } from '../i18n';
import type { LessonKind } from '../lesson/types';
import type { LessonRun } from '../lesson/useLessonRun';
import DuoEndLines, { againGone, endNote } from './DuoEnd';
import DuoGameView, { seatWho } from './DuoGameView';
import RaceEndLines from './RaceEnd';
import RaceView, { finishNews, type RaceSaid } from './RaceView';
import { clockText } from './raceTime';
import type { DuoNews } from './useDuoState';
import type { DuoState } from './useDuoState';

/** The end screen's line under the ranking (why Play again is gone; the others wait). */
const AGAIN_NOTE = 'duo-again-note';

export function useDuoLesson(
  state: DuoState,
  {
    t,
    lessonRun,
    play,
    keysActive = true,
  }: {
    t: Copy;
    lessonRun: LessonRun;
    /** SCRUM-448: the race board's arrow keys (false while a window is open). */
    keysActive?: boolean;
    /** A game cue (useFeedbackAudio's; follows Mute). */
    play: (cue: 'flip' | 'correct') => void;
  },
) {
  const { room, news, boardRun, running, gone, endRoom, againBusy } = state;
  const { presentation, freshRun, beginDuo, beginRace } = lessonRun;
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Every new board on this device (first deal, Play again, a reload mid-game) is a new run:
  // fresh sounds, the clock and (signed in) the points record of a game with friends.
  const pairs = room?.game === 'pexeso' ? room.settings.size : null;
  useEffect(() => {
    if (!boardRun) return;
    // SCRUM-448/449: a race round: fresh sounds; its times are the race's own (no lesson clock);
    // its points record as a game with friends (saved once, when the round ends).
    if (room?.game === 'trail') {
      freshRun();
      beginRace();
      return;
    }
    if (!pairs) return;
    freshRun();
    beginDuo(pairs);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once per new board
  }, [boardRun]);
  // A new board is a new screen: it starts at the top with focus on its heading.
  useEffect(() => {
    if (!boardRun) return;
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [presentation, boardRun]);
  // A card turned face up (anyone's): the soft flip (follows Mute). A found pair also rings the
  // correct chime, as in single-player Pexeso, on every device (SCRUM-368 review); the last
  // pair ('end') gets the completion fanfare instead, as single-player's.
  useEffect(() => {
    const k = news?.ev.k;
    if (k === 'flip' || k === 'pair' || k === 'miss' || k === 'end') play('flip');
    if (k === 'pair') play('correct');
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once per move
  }, [news?.seq]);

  const d = t.duo;
  const raceNews = useMemo(
    () => (room?.game === 'trail' ? raceSaid(t, room, news) : null),
    // Per event only: a language change must not say anything again.
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- per event
    [news?.seq],
  );
  if (room?.game === 'trail') {
    const race = room;
    const shownRace = endRoom?.game === 'trail' ? endRoom : null;
    const raceEnded = race.phase !== 'playing' && race.phase !== 'countdown';
    // SCRUM-449 QA F2: on the recap every other seat left (the server keeps the room `ended`):
    // as when the room closed, "Everyone else left" and Next game unavailable. A friend who is
    // only away keeps Next game. Pexeso's end screen keeps its old behaviour.
    const raceGone = gone ?? (raceAlone(race) ? 'left' : null);
    // SCRUM-449 (as Pexeso, SCRUM-439): the creator left (or cancelled), or my seat was freed:
    // no Next game here, Back to menu instead (the note says why).
    const raceNoAgain = raceEnded && againGone(race, raceGone);
    const raceNote = raceEnded && endNote(t, race, raceGone, againBusy) !== '';
    const kind: LessonKind | null = running
      ? {
          ...running,
          // Leaving a running race: Back asks first (the others go on without me).
          hasWork: race.phase === 'playing' || race.phase === 'countdown',
          trail: d.race.eyebrow,
          summaryLines: (
            <RaceEndLines
              t={t}
              room={race}
              shown={shownRace ?? race}
              gone={raceGone}
              busy={againBusy}
              noteId={AGAIN_NOTE}
            />
          ),
          againPending: !!raceGone && !raceNoAgain,
          againHidden: raceNoAgain,
          againNote: raceNote ? AGAIN_NOTE : undefined,
          againLabel: d.race.nextGame,
          onAgain: state.playAgain,
          backLabel: raceNoAgain ? d.backToMenu : d.gamesChoose,
          practice: () => (
            <RaceScreen
              state={state}
              t={t}
              keysActive={keysActive}
              news={raceNews}
              headingRef={headingRef}
            />
          ),
        }
      : null;
    return { kind };
  }
  const pexeso = room?.game === 'pexeso' ? room : null;
  const shownEnd = endRoom?.game === 'pexeso' ? endRoom : null;
  const ended = !!pexeso && pexeso.phase !== 'playing';
  // SCRUM-439: the creator left (or cancelled the room): no new game here, Back to menu instead.
  // rv-app 1: the same when this seat was freed and the others started a new game.
  const noAgain = ended && againGone(pexeso, gone);
  const note = ended && endNote(t, pexeso, gone, againBusy) !== '';
  const kind: LessonKind | null =
    pexeso && running
      ? {
          ...running,
          // Leaving a running game ends it for the others too: Back always asks first.
          hasWork: pexeso.phase === 'playing',
          trail: d.eyebrow,
          bear: pexeso.closing ? { mood: 'thinking', reacting: true } : undefined,
          // SCRUM-439: the headline, the ranking with the bears and the line under it.
          // rv-app 3: the ranking from the game as first seen (frozen), the note from the room now.
          summaryLines: (
            <DuoEndLines
              t={t}
              room={pexeso}
              shown={shownEnd ?? pexeso}
              gone={gone}
              busy={againBusy}
              noteId={AGAIN_NOTE}
            />
          ),
          timeCopy: { ...t.lessonTime, line: t.pexeso.timeLine, spoken: t.pexeso.timeSpoken },
          // The room went away (everyone else left; or cancelled under the creator himself, which
          // the server never does): Play again is unavailable (the note says why).
          againPending: !!gone && !noAgain,
          againHidden: noAgain,
          againNote: note ? AGAIN_NOTE : undefined,
          onAgain: state.playAgain,
          // Back (app bar, end screen) goes to the game list (useDuoState.end → games).
          backLabel: noAgain ? d.backToMenu : d.gamesChoose,
          practice: () => (
            <DuoGameView
              // SCRUM-490: one board per game. Not `presentation`: the new run's effect raises it
              // right after the board appeared, which drew the board again (its 600 ms tap guard
              // started again too).
              key={boardRun}
              t={t}
              room={pexeso}
              news={news}
              conn={state.conn}
              headingRef={headingRef}
              onFlip={state.flip}
            />
          ),
        }
      : null;
  return { kind };
}

/**
 * SCRUM-449 QA F2: the race recap (phase `ended`) where every other seat has left (none here or
 * away): nobody is left to play a next game with.
 */
export function raceAlone(room: TrailSnapshot): boolean {
  return (
    room.phase === 'ended' &&
    room.seats.filter((v) => v.seat !== room.you).every((v) => v.presence === 'left')
  );
}

/** SCRUM-448: what the race screen says for a room event: go, a finish, time up. */
export function raceSaid(t: Copy, room: TrailSnapshot, news: DuoNews | null): RaceSaid | null {
  const r = t.duo.race;
  const ev = news?.ev;
  if (!news || !ev) return null;
  if (ev.k === 'go') return { seq: news.seq, text: r.goNews };
  if (ev.k === 'timeup') return { seq: news.seq, text: r.timeUp };
  if (ev.k === 'finished')
    return {
      seq: news.seq,
      text:
        ev.seat === room.you
          ? fill(r.youFinished, { time: clockText(ev.ms) })
          : finishNews(t, seatWho(t, ev.seat).Who, ev.ms),
    };
  return null;
}

/** SCRUM-448: the race screen from the room (the countdown before go, then the board). */
function RaceScreen({
  state,
  t,
  keysActive,
  news,
  headingRef,
}: {
  state: DuoState;
  t: Copy;
  keysActive: boolean;
  news: RaceSaid | null;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const room = state.room;
  if (room?.game !== 'trail' || room.goAt === null) return null;
  const me = room.seats.find((v) => v.seat === room.you)?.race;
  return (
    <RaceView
      t={t}
      puzzle={room.phase === 'playing' ? state.racePuzzle : null}
      line={state.raceLine}
      latestLine={state.latestRaceLine}
      onLine={state.drawLine}
      myMs={me?.state === 'finished' ? (me.ms ?? 0) : null}
      checking={state.checking}
      timeUp={me?.state === 'dnf'}
      seats={room.seats}
      you={room.you}
      goAt={room.goAt}
      offset={state.offset}
      limitMs={room.limitMs}
      conn={state.conn}
      keysActive={keysActive}
      headingRef={headingRef}
      news={news}
    />
  );
}
