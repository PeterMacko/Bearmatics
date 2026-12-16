import type { ReactNode, RefObject } from 'react';
import type { Copy } from './i18n';
import Icon from './Icon';
import { ignoreRepeatClick } from './tapGuard';

/** Completion screen with the first-try score. */
export default function SummaryView({
  t,
  eyebrow,
  finishedLabel,
  total,
  firstTry,
  headingRef,
  time,
  points,
  streak,
  footer,
  onAgain,
  onBack,
  againLabel,
  backLabel,
  backIcon = 'list',
  lines,
  againPending,
  againHidden,
  againNote,
}: {
  t: Copy;
  eyebrow: string;
  finishedLabel?: string;
  total: number;
  firstTry: number;
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** SCRUM-211: lesson time, as shown and in full words for screen readers; null: no line. */
  time?: { shown: string; spoken: string } | null;
  /** Points and badge for the lesson (SCRUM-117), shown above the buttons. */
  points?: ReactNode;
  /** The streak beside the check mark (SCRUM-118). */
  streak?: ReactNode;
  /** Signed out: the sign-in hint, below the buttons (keeps the Finish → Replay geometry). */
  footer?: ReactNode;
  onAgain: () => void;
  onBack: () => void;
  /** SCRUM-309, "Bear picks a game": "Next game" and "Stop" instead of Play again / Choose level. */
  againLabel?: string;
  backLabel?: string;
  /** The Back button's icon: the list (a level or game list) or the door (Bear picks' Stop). */
  backIcon?: 'list' | 'door';
  /** SCRUM-324: the game's own score lines (Pexeso: pairs and turns) instead of first-try. */
  lines?: ReactNode;
  /** SCRUM-373: Play again waits for the friend: aria-disabled (never `disabled`: focus stays). */
  againPending?: boolean;
  /** SCRUM-439: no Play again (the creator left the game with friends); Back is primary. */
  againHidden?: boolean;
  /** The id of the line saying why Play again is unavailable (SCRUM-368: the friend left). */
  againNote?: string;
}) {
  return (
    <section className="summary">
      <p className="eyebrow">{eyebrow}</p>
      <div className="completion-row">
        <span className="completion-mark" aria-hidden="true">
          ✓
        </span>
        {streak}
      </div>
      {/* Peter (SCRUM-117 review): no visible title or intro line; the heading stays for screen
          readers and as the focus target. */}
      <h2 ref={headingRef} tabIndex={-1} className="sr-only">
        {t.complete}
      </h2>
      {lines ?? (
        <>
          <p className="completed-total">
            {total} {finishedLabel ?? t.finished}
          </p>
          <p className="first-try">
            {t.first}{' '}
            <strong>
              {firstTry} / {total}
            </strong>
          </p>
        </>
      )}
      {time && (
        <p className="lesson-time">
          <span aria-hidden="true">{time.shown}</span>
          <span className="sr-only">{time.spoken}</span>
        </p>
      )}
      {points}
      {!againHidden && (
        <button
          className="primary"
          aria-disabled={againPending || undefined}
          aria-describedby={againNote}
          onClick={(event) => {
            // Ignore the continuation click of the Finish gesture, not a deliberate replay.
            if (!ignoreRepeatClick(event) && !againPending) onAgain();
          }}
        >
          <Icon name={againLabel ? 'play' : 'replay'} />
          {againLabel ?? t.again}
        </button>
      )}
      <button
        className={againHidden ? 'primary' : 'secondary'}
        aria-describedby={againHidden ? againNote : undefined}
        onClick={(event) => {
          // Same guard: the summary is shorter now, so a double tap on Finish can reach here.
          if (!ignoreRepeatClick(event)) onBack();
        }}
      >
        <Icon name={backIcon} />
        {backLabel ?? t.back}
      </button>
      {footer}
    </section>
  );
}
