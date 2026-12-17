import type { Copy } from '../i18n';
import type { Streak } from './api';
import HoneyDrops from './honey/HoneyDrops';
import HoneyIcon from './honey/HoneyIcon';
import { streakLook } from './streakLook';

/**
 * Streak beside the summary check mark (SCRUM-118; SCRUM-466 honey): the honey picture and the
 * number of `shown` days. On a new streak day the summary first shows the old number; when the
 * points have filled the bar the honey drops fall into the jar (`drops`) and the number
 * switches to the new day with a pop. A warm-up shows the frozen picture until its full screen
 * closed (`frozen`). The accessible name always says the current streak.
 */
export default function SummaryStreak({
  t,
  streak,
  shown = streak.streak,
  frozen = false,
  drops = false,
  switched = false,
  onDropsDone,
}: {
  t: Copy['points'];
  streak: Streak;
  /** The number on show (the old one until the drops or the full screen). */
  shown?: number;
  /** Still the frozen picture (a warm-up before its full screen closed). */
  frozen?: boolean;
  /** The drops fall in now. */
  drops?: boolean;
  /** The number has just switched to the new day (it pops). */
  switched?: boolean;
  onDropsDone?: () => void;
}) {
  const { look, label } = streakLook(t, streak);
  const shownLook = frozen ? 'frozen' : look;
  return (
    <span className={`summary-streak ${shownLook}`} role="img" aria-label={label}>
      {drops ? (
        <HoneyDrops days={shown} size={44} onDone={onDropsDone} />
      ) : (
        <HoneyIcon days={shown} look={shownLook} size={44} />
      )}
      <span
        className={`summary-streak-days${switched ? ' switched' : ''}`}
        key={shown}
        aria-hidden="true"
      >
        {shown}
      </span>
    </span>
  );
}
