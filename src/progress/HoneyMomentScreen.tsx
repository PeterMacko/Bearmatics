import { useEffect, useRef } from 'react';
import { fill, pointsText, type Copy } from '../i18n';
import HoneyPour from './honey/HoneyPour';
import HoneyWarmUp from './honey/HoneyWarmUp';
import type { HoneyMoment } from './useHoneySummary';

/**
 * The summary's honey full screen (SCRUM-467 warm-up, SCRUM-468 milestone pour), open while
 * `open`. It closes by itself (a tap or Escape skips it); then focus goes back to the summary's
 * main button (the summary under it was inert). Its line is said once, as the name of the full
 * screen that takes focus.
 */
export default function HoneyMomentScreen({
  t,
  moment,
  open,
  onDone,
}: {
  t: Copy['points'];
  moment: HoneyMoment | null;
  open: boolean;
  onDone: () => void;
}) {
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    document.querySelector<HTMLElement>('.summary button.primary')?.focus({ preventScroll: true });
  }, [open]);
  if (!open || !moment || moment.kind === 'drops') return null;
  return moment.kind === 'warm' ? (
    <HoneyWarmUp
      days={moment.to}
      line={fill(t.warmedUp, { points: pointsText(t.units, moment.cost) })}
      onDone={onDone}
    />
  ) : (
    <HoneyPour
      from={moment.from}
      to={moment.to}
      line={fill(t.milestone, { days: pointsText(t.dayUnits, moment.to) })}
      onDone={onDone}
    />
  );
}
