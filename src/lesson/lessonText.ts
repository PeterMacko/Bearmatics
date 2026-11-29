import type { Copy } from '../i18n';
import { nextAction, type Feedback, type Session } from '../session';

/** The lesson header position: "Exercise 3 of 10" (unit = exercise or word), or the review count. */
export function positionText<E>(t: Copy, session: Session<E>, unit: string): string {
  return session.reviewing
    ? `${t.review} · ${session.reviewQueue.length} ${t.remaining}`
    : `${unit} ${session.index + 1} ${t.of} ${session.exercises.length}`;
}

/** Label of the button after a solved exercise; English lessons say "Next word". */
export function nextLabel<E>(t: Copy, session: Session<E>, english = false): string {
  const action = nextAction(session);
  return english && action === 'next' ? t.englishNext : t[action];
}

/** What every lesson view shows about the current exercise (one prop instead of five). */
export type LessonStatus = {
  /** The header position ("Exercise 3 of 10", or the review count). */
  position: string;
  reviewing: boolean;
  solved: boolean;
  feedback: Feedback;
  /** Label of the button after a solved exercise. */
  nextLabel: string;
};

/** The lesson status of a session (unit = exercise or word; English lessons say "Next word"). */
export function lessonStatus<E>(
  t: Copy,
  session: Session<E>,
  unit: string,
  english = false,
): LessonStatus {
  return {
    position: positionText(t, session, unit),
    reviewing: session.reviewing,
    solved: session.solved,
    feedback: session.feedback,
    nextLabel: nextLabel(t, session, english),
  };
}
