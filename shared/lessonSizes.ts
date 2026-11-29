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
