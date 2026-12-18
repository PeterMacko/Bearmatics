// Timings of the lesson summary's points and streak (SCRUM-117/118/202); the bar fill's own
// pace is in animation.ts.

/** The points start filling the bar this long after the summary shows the saved lesson. */
export const SUMMARY_FILL_DELAY_MS = 700;
/** The completion fanfare plays about this long after the summary appears: a badge chime waits. */
export const FANFARE_MS = 2200;
/** SCRUM-467/468: a honey full screen opens this long after the points filled the bar. */
export const HONEY_PAUSE_MS = 900;
/** SCRUM-467: after the warm-up's full screen the bar drops by its cost in about this long. */
export const WARM_UP_SHRINK_MS = 600;
