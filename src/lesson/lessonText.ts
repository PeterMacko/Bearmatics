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

/**
 * The lesson status of a session. `kind`: what one step is, an exercise ("Exercise 3 of 10"), an
 * English word ("Word 3 of 10", and "Next word") or a Pokémon name ("Name 3 of 10", "Next name").
 */
export function lessonStatus<E>(
  t: Copy,
  session: Session<E>,
  kind: 'exercise' | 'word' | 'name' = 'exercise',
): LessonStatus {
  const unit = kind === 'name' ? t.namesUnit : kind === 'word' ? t.englishWord : t.exercise;
  const next =
    kind === 'name' && nextAction(session) === 'next'
      ? t.namesNext
      : nextLabel(t, session, kind === 'word');
  return {
    position: positionText(t, session, unit),
    reviewing: session.reviewing,
    solved: session.solved,
    feedback: session.feedback,
    nextLabel: next,
  };
}
