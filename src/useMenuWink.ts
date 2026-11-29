import { useEffect, useState } from 'react';
import { REDUCED_MOTION_QUERY } from './motion';

/** The menu bear winks after this long without a wink... */
export const WINK_EVERY_MS = 30000;
/** ...and keeps its eye shut this long. */
export const WINK_MS = 240;

/** Opt-in idle gesture: never used by practice or expression feedback. */
export function useMenuWink(enabled: boolean) {
  const [winking, setWinking] = useState(false);
  const [motionAllowed, setMotionAllowed] = useState(false);
  useEffect(() => {
    if (!enabled || typeof matchMedia === 'undefined') return;
    const motion = matchMedia(REDUCED_MOTION_QUERY);
    let timer: ReturnType<typeof setTimeout>;
    const allowed = () => !document.hidden && !motion.matches;
    const schedule = () => {
      timer = setTimeout(() => {
        if (!allowed()) return;
        setWinking(true);
        timer = setTimeout(() => {
          setWinking(false);
          schedule();
        }, WINK_MS);
      }, WINK_EVERY_MS);
    };
    const restart = () => {
      clearTimeout(timer);
      setWinking(false);
      setMotionAllowed(allowed());
      if (allowed()) schedule();
    };
    restart();
    document.addEventListener('visibilitychange', restart);
    motion.addEventListener('change', restart);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', restart);
      motion.removeEventListener('change', restart);
    };
  }, [enabled]);
  return {
    winking: enabled && winking,
    idleMotion: enabled ? (motionAllowed ? 'running' : 'paused') : undefined,
  };
}
