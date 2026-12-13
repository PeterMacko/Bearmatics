// The pieces every lesson run shares (SCRUM-335 RF-01): the presentation counter, the picture
// demo, and the start/Next prologue. No effects: App calls it right after the sound and points
// hooks it builds on, where these pieces used to sit.
import { useRef, useState } from 'react';
import { markDemoSeen, type DemoName } from '../demoSeen';
import { startLessonClock } from '../lessonTime';
import type { LessonKindName } from '../../shared/lessonSizes';
import type { Course } from '../courses';
import { topicGame } from '../menuTree';
import type { LessonPlace } from '../progress/lessonRecord';

export function useLessonRun({
  resetForNewSession,
  activateSound,
  beginLesson,
}: {
  /** Fresh feedback sounds for a new run (useFeedbackAudio). */
  resetForNewSession: () => void;
  /** Wakes the sound from the tap that called (useFeedbackAudio). */
  activateSound: () => Promise<unknown>;
  /** The points lesson (useLessonPoints). */
  beginLesson: (lessonSize: number, place: LessonPlace | null, kind?: LessonKindName) => void;
}) {
  // Counts presentations (new example, review repeat, new lesson): lesson views are keyed by it
  // and the take-away basket starts full for each (SCRUM-156).
  const [presentation, setPresentation] = useState(0);
  // Non-zero while the picture demo shows (SCRUM-262); each showing gets a new number.
  const [demoRun, setDemoRun] = useState(0);
  const demoCount = useRef(0);
  // SCRUM-408 (code review L1): the course and course menu level the running lesson was started
  // with (its engine game), shown as the lesson's `data-engine-level` for tests.
  const [started, setStarted] = useState<{ course: Course; level: number } | null>(null);

  /** A new presentation without the rest of Next (Word search's next grid). */
  const nextPresentation = () => setPresentation((n) => n + 1);
  /**
   * The start of every lesson run: a new presentation, fresh feedback sounds, and the sound woken
   * by this tap.
   */
  const freshRun = () => {
    setPresentation((n) => n + 1);
    resetForNewSession();
    void activateSound();
  };
  /**
   * SCRUM-211: the lesson clock starts with the first exercise; the points lesson with it.
   * SCRUM-403: the lessons still name their course and menu level; the points lesson's place is
   * the game in the menu tree (every course level has one, menuTree.test.tsx).
   */
  const beginRun = (
    lessonSize: number,
    at: { course: Course; level: number },
    bearPicks: boolean,
  ) => {
    startLessonClock(lessonSize);
    setStarted(at);
    const game = topicGame(at.course, at.level);
    const place: LessonPlace | null = game
      ? { ...game, ...(bearPicks && { bearPicks: true }) }
      : null;
    beginLesson(lessonSize, place);
  };
  /**
   * SCRUM-373: a 2-player Pexeso board: the clock per pair, and its points record as a game
   * (no level: no multipliers, not a play of Matching pairs).
   */
  const beginDuo = (pairs: number) => {
    startLessonClock(pairs);
    setStarted(null);
    beginLesson(pairs, null, 'duo');
  };
  /** Next in a lesson: the tap wakes the sound and shows a new presentation. */
  const showNext = () => {
    void activateSound();
    setPresentation((n) => n + 1);
  };
  const showDemo = () => setDemoRun(++demoCount.current);
  const hideDemo = () => setDemoRun(0);
  /** A demo played to its end (leaving earlier unmounts it without this call). */
  const demoDone = (name: DemoName) => () => {
    markDemoSeen(name);
    setDemoRun(0);
  };

  return {
    /** The sound woken by the calling tap (useFeedbackAudio's, handed on to the games). */
    activateSound,
    presentation,
    nextPresentation,
    freshRun,
    beginRun,
    beginDuo,
    started,
    showNext,
    demoRun,
    showDemo,
    hideDemo,
    demoDone,
  };
}

export type LessonRun = ReturnType<typeof useLessonRun>;
