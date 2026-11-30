// Timings of the lesson summary's points and streak (SCRUM-117/118/202); the bar fill's own
// pace is in animation.ts.

/** The points start filling the bar this long after the summary shows the saved lesson. */
export const SUMMARY_FILL_DELAY_MS = 700;
/** The completion fanfare plays about this long after the summary appears: a badge chime waits. */
export const FANFARE_MS = 2200;
/** The streak unlock offer opens this long after the points have filled the bar. */
export const OFFER_PAUSE_MS = 900;
/** How long the streak flame warms up after a streak unlock. */
export const WARM_UP_MS = 1600;
/** The summary's streak number switches to the new one after this long. */
export const STREAK_SWITCH_MS = 1000;
