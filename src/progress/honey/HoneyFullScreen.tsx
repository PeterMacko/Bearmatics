import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import './honey.css';
import { POP_MS, REDUCED_HOLD_MS } from './times';

/** Inline animation of one part: keyframes `name` from CSS, times from times.ts (ms). */
export function anim(
  name: string,
  delay: number,
  duration: number,
  extra: CSSProperties = {},
): CSSProperties {
  return {
    animationName: name,
    animationDelay: `${delay}ms`,
    animationDuration: `${duration}ms`,
    animationFillMode: 'both',
    animationTimingFunction: 'ease-in-out',
    ...extra,
  };
}

/** Taps this soon after opening do not skip (a double tap's second tap). */
const SKIP_GUARD_MS = 600;

/** The full screens' picture box (user units): wide enough for bees, tall enough for the pipe. */
export const FULL_BOX = { x: 7, y: 0, width: 46, height: 64 } as const;

/**
 * A full-screen honey moment (milestone pour, warm-up): pops in over everything, shows the
 * picture and one short line, closes by itself after `total` ms; a tap or Escape skips it.
 * Reduced motion: the final picture without the pop, closing after REDUCED_HOLD_MS.
 * The page behind does not scroll while it is open.
 */
export default function HoneyFullScreen({
  line,
  total,
  still,
  onDone,
  kind,
  children,
}: {
  line: string;
  total: number;
  still: boolean;
  onDone: () => void;
  kind: string;
  children: ReactNode;
}) {
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  const layer = useRef<HTMLDivElement>(null);
  const opened = useRef(Number.POSITIVE_INFINITY);
  useEffect(() => {
    opened.current = performance.now();
    const finish = () => done.current();
    const timer = window.setTimeout(finish, still ? REDUCED_HOLD_MS : total);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') finish();
    };
    window.addEventListener('keydown', onKey);
    // Firefox scrolls the page behind a fixed layer with the wheel or keys.
    const html = document.documentElement;
    const overflow = html.style.overflow;
    html.style.overflow = 'hidden';
    layer.current?.focus({ preventScroll: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
      html.style.overflow = overflow;
    };
  }, [still, total]);
  const { x, y, width, height } = FULL_BOX;
  return (
    <div
      ref={layer}
      className="honey-full"
      data-kind={kind}
      data-still={still ? 'true' : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={line}
      tabIndex={-1}
      onClick={(event) => {
        // The second tap of a double tap on the opener does not skip it at once.
        if (event.detail > 1 || performance.now() - opened.current < SKIP_GUARD_MS) return;
        done.current();
      }}
    >
      <div
        className={`honey-full-card${still ? '' : ' pop'}`}
        style={still ? undefined : { animationDuration: `${POP_MS}ms` }}
      >
        <svg
          className={`honey-full-art${still ? '' : ' honey-anim'}`}
          viewBox={`${x} ${y} ${width} ${height}`}
          preserveAspectRatio="xMidYMid meet"
          aria-hidden="true"
          focusable="false"
        >
          {children}
        </svg>
        <p
          className={`honey-full-line${still ? '' : ' in'}`}
          style={still ? undefined : anim('honey-line-in', POP_MS + 150, 400)}
        >
          {line}
        </p>
      </div>
    </div>
  );
}
