// The bar's Back on every screen (moved from App, SCRUM-381). Browser Back does the same thing
// on the same screen (useScreenRoutes / useScreenHistory).
import type { AccountScreen } from '../account/AccountScreens';
import type { BarBack } from '../AppBar';
import type { Copy } from '../i18n';

export function barBack({
  t,
  lesson,
  account,
  duoBack,
  picksStop,
  toCourses,
}: {
  t: Copy;
  /** A lesson or its summary on screen (`done`: the summary). */
  lesson: {
    done: boolean;
    /** A "Bear picks a game" lesson. */
    picksGame: boolean;
    /** The lesson's own Back label, if it has one. */
    label: string | undefined;
    end: () => void;
    ask: () => void;
  } | null;
  /** The open account screen; `closeSubView` cancels the dress screen over a form. */
  account: {
    screen: AccountScreen | null;
    closeSubView: (() => void) | null;
    privacyFrom: AccountScreen | null;
    open: (next: AccountScreen | null) => void;
  };
  /** The Games for two screens' own Back (null when none is shown). */
  duoBack: (() => void) | null;
  /** "Bear picks a game" is on screen: its Stop. */
  picksStop: (() => void) | null;
  /** A course menu is on screen: back to the course choice. */
  toCourses: (() => void) | null;
}): BarBack | null {
  if (lesson)
    return {
      // SCRUM-309: a "Bear picks a game" lesson goes back to the course choice.
      // SCRUM-368: the 2-player game goes back to the game list ("Choose a game").
      label: lesson.picksGame ? t.backToCourses : (lesson.label ?? t.back),
      onClick: lesson.done ? lesson.end : lesson.ask,
    };
  const { screen, closeSubView, privacyFrom, open } = account;
  if (screen)
    return {
      label: t.account.back,
      // SCRUM-249: on the dress screen Back cancels it (back to the form it came from).
      onClick: () =>
        closeSubView
          ? closeSubView()
          : open(screen === 'privacy' ? privacyFrom : screen === 'signup' ? 'signin' : null),
    };
  if (duoBack) return { label: t.account.back, onClick: duoBack };
  if (picksStop) return { label: t.backToCourses, onClick: picksStop };
  if (toCourses) return { label: t.backToCourses, onClick: toCourses };
  return null;
}
