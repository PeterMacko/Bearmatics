// The ways out of a lesson that ask first (moved from App, SCRUM-381): the bar's Back, the
// profile button, the About link and the browser's Back/Forward all ask the same leave question
// when the lesson has work, and leave the same way without it.
import { useEffect, useRef, type MouseEvent, type RefObject } from 'react';
import type { Copy } from '../i18n';
import LeaveDialog from '../LeaveDialog';
import type { LessonKind } from '../lesson/types';
import { clearLessonStart } from '../lessonTime';
import { hasProgress } from '../session';
import type { PopAnswer } from './useScreenHistory';
import { leavePage } from './useScreenHistory';

export function useLeaveQuestion({
  t,
  open,
  setOpen,
  blocked,
  lessonKind,
  active,
  endPractice,
  picks,
  endDuo,
  closeSettings,
  summaryRef,
  headingRef,
}: {
  t: Copy;
  /** The leave question is up (App's state: the other windows wait for it). */
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Another window is up: the question waits. */
  blocked: boolean;
  lessonKind: LessonKind | null;
  /** The lesson or its summary on screen (`done`: the summary). */
  active: { done: boolean } | null;
  /** App's way out of a lesson. */
  endPractice: () => void;
  picks: { game: unknown; settle: () => void; end: () => void };
  /** Leaves a 2-player room (a reload must not come back to it). */
  endDuo: () => void;
  closeSettings: () => void;
  summaryRef: RefObject<HTMLElement | null>;
  headingRef: RefObject<HTMLElement | null>;
}) {
  // A lesson in progress (not its summary): the bar shows no profile, so a child cannot leave
  // the lesson by mistake (SCRUM-133). Back still asks before leaving.
  const inLesson = !!active && !active.done;
  // What to open after leaving a lesson (the profile button asks like Back, then opens it).
  const afterLeave = useRef<(() => void) | null>(null);
  // A finished lesson whose summary still waits is saved: leaving loses nothing (review M1).
  const hasWork =
    !!lessonKind && !lessonKind.finished && hasProgress(lessonKind.progress, lessonKind.hasWork);
  const requestLeave = (then: (() => void) | null = null) => {
    if (blocked) return;
    afterLeave.current = then;
    if (hasWork) setOpen(true);
    else {
      endPractice();
      then?.();
    }
  };
  // SCRUM-368 review: a 2-player game can end under the leave question (the friend left, or found
  // the last pair). The question is about a lesson that is gone: close it (and forget its
  // follow-up), then give focus to the screen that replaced the lesson.
  const gone = open && !inLesson;
  const refocus = useRef(false);
  useEffect(() => {
    if (!gone) return;
    afterLeave.current = null;
    refocus.current = true;
    setOpen(false);
  }, [gone, setOpen]);
  // After the dialog's own focus return (its cleanup runs first, in the same commit).
  useEffect(() => {
    if (open || !refocus.current) return;
    refocus.current = false;
    window.scrollTo(0, 0);
    (summaryRef.current ?? headingRef.current)?.focus({ preventScroll: true });
  }, [open, summaryRef, headingRef]);

  return {
    requestLeave,
    /**
     * Browser Back/Forward in a lesson (SCRUM-381): with work the leave question ('stay': the
     * lesson keeps its address); without work, or on the summary, leave like the bar's Back.
     */
    leaveLesson: (): PopAnswer => {
      if (inLesson && hasWork) {
        requestLeave();
        return 'stay';
      }
      endPractice();
      return 'handled';
    },
    /** The profile button: in a lesson it asks like Back, then opens the profile. */
    openProfile: (openIt: () => void) => {
      if (inLesson) requestLeave(openIt);
      else {
        if (active) endPractice(); // the summary: nothing left to lose
        picks.end(); // the profile ends "Bear picks a game" like Stop (no lesson left)
        endDuo(); // and leaves a waiting 2-player room
        openIt();
      }
    },
    /** SCRUM-218: the About page replaces the app; work in a lesson is asked about first. */
    onAbout: (event: MouseEvent<HTMLAnchorElement>) => {
      if (!inLesson || !hasWork) {
        // A new tab or window (Ctrl, Cmd, Shift) or a download (Alt) keeps this page as it is. A
        // middle click is no `click` event at all, so it never gets here.
        const newTab = event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
        if (!newTab) leavePage(); // SCRUM-377: a history write now would cancel the link
        clearLessonStart(); // leaving for the About page leaves the lesson too
        endDuo(); // and a 2-player room (a reload must not come back to it)
        return;
      }
      event.preventDefault();
      const href = event.currentTarget.href;
      closeSettings();
      afterLeave.current = () => {
        leavePage();
        window.location.assign(href);
      };
      setOpen(true);
    },
    dialog: open && (
      <LeaveDialog
        t={t}
        onStay={() => {
          afterLeave.current = null;
          setOpen(false);
        }}
        onLeave={() => {
          setOpen(false);
          // QA321-06: leaving a Bear picks lesson shows the course choice; the rest of a double
          // tap on "Choose a new trail" must not open the card under it.
          if (picks.game) picks.settle();
          endPractice();
          afterLeave.current?.();
          afterLeave.current = null;
        }}
      />
    ),
  };
}
