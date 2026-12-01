// Lesson sizes, for the app's menus and the server's check of a started lesson.

/** Exercise counts a child can choose for a lesson. */
export const SESSION_SIZES = [5, 10, 20] as const;

/** One of SESSION_SIZES. */
export type SessionSize = (typeof SESSION_SIZES)[number];

/** Whether `size` is one of the exercise counts a child can choose. */
export const isSessionSize = (size: unknown): size is SessionSize =>
  (SESSION_SIZES as readonly unknown[]).includes(size);

/** SCRUM-324: Pexeso pictures (pairs) per game; a Pexeso lesson saves its pair count as the size. */
export const PEXESO_PAIR_COUNTS = [6, 10, 15] as const;

/**
 * SCRUM-373: what a saved lesson is. 'duo' = a finished 2-player Pexeso game (its size is the
 * board's pair count); it gives only DUO_POINTS (win or draw 2, loss 1), no multipliers.
 */
export const LESSON_KINDS = ['lesson', 'duo'] as const;
export type LessonKindName = (typeof LESSON_KINDS)[number];
export const DUO_POINTS = { win: 2, draw: 2, loss: 1 } as const;
