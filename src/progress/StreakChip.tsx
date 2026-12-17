import { useRef, useState, type ReactNode } from 'react';
import HintDialog from '../HintDialog';
import type { Copy } from '../i18n';
import type { Streak } from './api';
import HoneyIcon from './honey/HoneyIcon';
import { streakLook } from './streakLook';
import StreakWindow from './StreakWindow';

/**
 * Streak next to the badge in the app bar (SCRUM-118, SCRUM-466): the still honey picture of
 * the streak's tier (nothing moves in the bar) and the day number; frozen: on wider screens
 * with "Finish one lesson to warm up your streak", on phones the frozen jar only. A button: a
 * tap opens the streak window (like the badge details), `children` go under its text.
 */
export default function StreakChip({
  t,
  streak,
  children,
}: {
  t: Copy['points'];
  streak: Streak;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const { look, label } = streakLook(t, streak);
  return (
    <span className="streak-slot">
      <button
        ref={ref}
        type="button"
        className={`streak-chip ${look}`}
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <HoneyIcon days={streak.streak} look={look} />
        {streak.streak >= 1 && (
          <span className="streak-days" aria-hidden="true">
            {streak.streak}
          </span>
        )}
        {streak.frozen && (
          <span className="streak-warm-up" aria-hidden="true">
            {t.warmUp}
          </span>
        )}
      </button>
      {open && (
        <HintDialog
          titleId="streak-title"
          title={t.streakWindow}
          closeLabel={t.closeStreak}
          onClose={() => setOpen(false)}
          triggerRef={ref}
          closeOnShade
        >
          <StreakWindow t={t} streak={streak}>
            {children}
          </StreakWindow>
        </HintDialog>
      )}
    </span>
  );
}
