// The lesson on screen as the app shell (App) sees it, whichever game runs it. The shell reads
// only these fields; each game says here what differs from maths instead of the shell asking
// "is this Pexeso / Word search?" (SCRUM-335 RF-16).
import type { ReactNode } from 'react';
import type { BearMood } from '../Bear';
import type { TimeCopy } from '../lessonTime';
import type { LessonProgress } from '../session';

/**
 * The part the shell needs before the lesson's screen is built (the feedback sounds and the
 * summary focus run early in App): the progress and two rules.
 */
export type RunningLesson = {
  progress: LessonProgress;
  /**
   * 'answers' (default): the right/wrong melodies on feedback plus the completion fanfare.
   * 'fanfare-only': the fanfare only (Word search plays its own pop and word, scope 3).
   */
  sounds?: 'answers' | 'fanfare-only';
  /** Focus options of the summary heading when the lesson ends (Pexeso: no scrolling). */
  summaryFocus?: FocusOptions;
  /**
   * SCRUM-417 review M1: the lesson is finished and saved, but its summary waits (Number trail's
   * solved moment). Back leaves without asking; nothing is lost or saved twice.
   */
  finished?: boolean;
};

/** The lesson on screen: one summary, one position text and one Next label for every game. */
export type LessonKind = RunningLesson & {
  /** Unsent work (a typed or chosen answer, a first card or letter): Back asks first. */
  hasWork: boolean;
  /**
   * Name of the top progress bar and the summary's eyebrow when the game is not a topic's
   * (SCRUM-408: the 2-player game). Every topic's game uses its topic's name (App).
   */
  trail?: string;
  finishedLabel?: string;
  /** The bear while the game wants another face than the progress gives (a Pexeso miss). */
  bear?: { mood: BearMood; reacting: boolean };
  /** The game's own score lines on the summary instead of first-try (Pexeso: pairs, turns). */
  summaryLines?: ReactNode;
  /** The summary's time line wording (default: per exercise; Pexeso: per pair). */
  timeCopy?: TimeCopy;
  onAgain: () => void;
  /** SCRUM-448: the Play again button's words when not "Play again" (a race: Next game). */
  againLabel?: string;
  /** SCRUM-373: Play again was pressed and waits for the friend (the button is aria-disabled). */
  againPending?: boolean;
  /**
   * SCRUM-439: no Play again at all (the creator of a game with friends left): Back is the
   * primary button.
   */
  againHidden?: boolean;
  /** The id of a line saying why Play again is unavailable (its accessible description). */
  againNote?: string;
  /**
   * The Back label (app bar and summary) when it is not "Choose level": the 2-player game goes
   * back to the game list, "Choose a game" (Peter's SCRUM-368 review).
   */
  backLabel?: string;
  practice: () => ReactNode;
};

/** SCRUM-309: a lesson started by "Bear picks a game" (its level and exercise count). */
export type PickStart<L> = { level: L; size: number };
