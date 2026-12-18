// SCRUM-461 honey animation lengths (ms). The components set these as inline animation times,
// so the CSS keyframes only describe the movement and this file is the one source of the timing.

/** Honey drops falling into the jar on the summary (a new streak day). */
export const DROPS_MS = 1200;
/** Milestone pour full screen, from the pop to closing by itself. */
export const POUR_MS = 3400;
/** Warm-up full screen (frozen streak resumed), from the pop to closing by itself. */
export const WARM_UP_MS = 3200;
/** Reduced motion: the final picture of a full screen stays this long, then it closes. */
export const REDUCED_HOLD_MS = 2200;
/** The full screen's pop-in at the start. */
export const POP_MS = 350;
