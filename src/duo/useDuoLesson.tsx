// SCRUM-373: the game with friends as a lesson for the shell (board, end screen, points run).
import { useEffect, useRef } from 'react';
import type { Copy } from '../i18n';
import type { LessonKind } from '../lesson/types';
import type { LessonRun } from '../lesson/useLessonRun';
import DuoEndLines, { againGone, endNote } from './DuoEnd';
import DuoGameView from './DuoGameView';
import type { DuoState } from './useDuoState';

/** The end screen's line under the ranking (why Play again is gone; the others wait). */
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
  const { room, news, boardRun, running, gone, endRoom, againBusy } = state;
  const { presentation, freshRun, beginDuo } = lessonRun;
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Every new board on this device (first deal, Play again, a reload mid-game) is a new run:
  // fresh sounds, the clock and (signed in) the points record of a game with friends.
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
  const ended = !!room && room.phase !== 'playing';
  // SCRUM-439: the creator left (or cancelled the room): no new game here, Back to menu instead.
  // rv-app 1: the same when this seat was freed and the others started a new game.
  const noAgain = ended && againGone(room, gone);
  const note = ended && endNote(t, room, gone, againBusy) !== '';
  const kind: LessonKind | null =
    room && running
      ? {
          ...running,
          // Leaving a running game ends it for the others too: Back always asks first.
          hasWork: room.phase === 'playing',
          trail: d.eyebrow,
          bear: room.closing ? { mood: 'thinking', reacting: true } : undefined,
          // SCRUM-439: the headline, the ranking with the bears and the line under it.
          // rv-app 3: the ranking from the game as first seen (frozen), the note from the room now.
          summaryLines: (
            <DuoEndLines
              t={t}
              room={room}
              shown={endRoom ?? room}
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
