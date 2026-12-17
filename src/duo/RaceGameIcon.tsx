// SCRUM-448: Trail race's picture (game choice card, public list row): the Number trail icon
// of the Logic menu with a small stopwatch on its corner (original drawing).
import { TOPIC_ICONS } from '../CourseIcons';

/** A small stopwatch (the race's mark). */
export function StopwatchMark({ className }: { className?: string }) {
  return (
    <svg
      className={`race-stopwatch ${className ?? ''}`}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="9.5" y="0.8" width="5" height="3" rx="1" fill="#34334f" />
      <circle cx="12" cy="14" r="9" fill="#fffdf8" stroke="#34334f" strokeWidth="2.2" />
      <path
        d="M12 14V8.6M12 14l3.4 2.2"
        fill="none"
        stroke="#ff7f6e"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function RaceGameIcon() {
  const Trail = TOPIC_ICONS['number-trail'];
  return (
    <span className="race-icon" aria-hidden="true">
      <Trail />
      <StopwatchMark />
    </span>
  );
}
