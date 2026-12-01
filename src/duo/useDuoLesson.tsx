// SCRUM-373: the 2-player game as a lesson for the shell (board, end screen, points run).
import { useEffect, useRef } from 'react';
import { fill, type Copy } from '../i18n';
import type { LessonKind } from '../lesson/types';
import type { LessonRun } from '../lesson/useLessonRun';
import DuoGameView from './DuoGameView';
import type { DuoState } from './useDuoState';

/** The end screen's line under the counts (waiting for the friend's Play again / friend left). */
const AGAIN_NOTE = 'duo-again-note';

export function useDuoLesson(
  state: DuoState,
  {
    t,
    lessonRun,
    play,
  }: {
    t: Copy;
    lessonRun: LessonRun;
    /** A game cue (useFeedbackAudio's; follows Mute). */
    play: (cue: 'flip' | 'correct') => void;
  },
) {
  const { room, news, boardRun, running, friendGone } = state;
  const { presentation, freshRun, beginDuo } = lessonRun;
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Every new board on this device (first deal, Play again, a reload mid-game) is a new run:
  // fresh sounds, the clock and (signed in) the points record of a 2-player game.
  const pairs = room?.size;
  useEffect(() => {
    if (!boardRun || !pairs) return;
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
  // A card turned face up (this player's or the friend's): the soft flip (follows Mute). A found
  // pair also rings the correct chime, as in single-player Pexeso, on both devices (SCRUM-368
  // review); the last pair ('end') gets the completion fanfare instead, as single-player's.
  useEffect(() => {
    const k = news?.ev.k;
    if (k === 'flip' || k === 'pair' || k === 'miss' || k === 'end') play('flip');
    if (k === 'pair') play('correct');
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once per move
  }, [news?.seq]);

  const d = t.duo;
  const kind: LessonKind | null =
    room && running
      ? {
          ...running,
          // Leaving a running game ends it for the friend too: Back always asks first.
          hasWork: room.phase === 'playing',
          trail: d.eyebrow,
          eyebrow: d.eyebrow,
          bear:
            room.closing || room.friend === 'away'
              ? { mood: 'thinking', reacting: room.closing }
              : undefined,
          summaryLines: (
            <>
              <p className="completed-total duo-end-scores">
                {fill(d.endScores, {
                  you: room.scores[room.you - 1],
                  friend: room.scores[2 - room.you],
                })}
              </p>
              <p className="first-try duo-end-praise">
                {room.result?.winner === null ? d.endDraw : d.endPraise}
              </p>
              {/* The friend left the end screen: Play again is unavailable, this line says why. */}
              <p id={AGAIN_NOTE} className="duo-again-wait" role="status" aria-live="polite">
                {friendGone
                  ? d.leftTitle
                  : room.again[room.you - 1] && !room.again[2 - room.you]
                    ? d.againWaiting
                    : ''}
              </p>
            </>
          ),
          timeCopy: { ...t.lessonTime, line: t.pexeso.timeLine, spoken: t.pexeso.timeSpoken },
          againPending: room.again[room.you - 1] || friendGone,
          againNote: friendGone ? AGAIN_NOTE : undefined,
          onAgain: state.playAgain,
          // Back (app bar, end screen) goes to the game list (useDuoState.end → games).
          backLabel: d.gamesChoose,
          practice: () => (
            <DuoGameView
              key={presentation}
              t={t}
              room={room}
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
