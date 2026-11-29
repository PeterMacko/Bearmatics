import { useEffect, useRef, useState } from 'react';
import type { Account } from '../account/api';
import { loadProgress, type Progress, type Streak } from './api';
import { dayShift, playDay } from './playCounts';

/**
 * Points and streak of the signed-in player (SCRUM-117/118), loaded when the account changes;
 * null while unknown or signed out. `showProgress` shows a newer answer of the server;
 * `playDayNow` is today's Slovak day by the server's clock (SCRUM-202).
 */
export function useProgress(account: Account | null) {
  // Points (SCRUM-117): signed-in players only; null while unknown or signed out.
  const [points, setPoints] = useState<number | null>(null);
  // Streak (SCRUM-118): shown next to the badge; null while unknown or signed out.
  const [streak, setStreak] = useState<Streak | null>(null);
  // SCRUM-202: the server's Slovak day as a shift from the device's own Slovak date.
  const dayShiftRef = useRef(0);
  const showProgress = (progress: Progress) => {
    if (progress.day) dayShiftRef.current = dayShift(Date.now(), progress.day);
    setPoints(progress.points);
    setStreak({ streak: progress.streak, frozen: progress.frozen, today: progress.today });
  };
  const playDayNow = () => playDay(Date.now(), dayShiftRef.current);
  const accountId = account ? `${account.kind}:${account.username ?? account.nickname}` : null;
  useEffect(() => {
    if (!accountId) {
      // Moved as it was from useLessonPoints (the linter checks this rule in small hooks only).
      // oxlint-disable-next-line react/set-state-in-effect -- same timing as before the split
      setPoints(null);
      setStreak(null);
      return;
    }
    let live = true;
    loadProgress().then(
      (found) => live && showProgress(found),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [accountId]);
  return { points, streak, showProgress, playDayNow };
}
