// SCRUM-281: the profile's small windows. Every change happens in one of them. X, Cancel, Escape
// or a tap on the dark background outside (Peter's review) close them without saving.
import { useEffect, useRef, type FormEvent, type ReactNode, type RefObject } from 'react';
import HintDialog from '../../HintDialog';
import Icon from '../../Icon';
import { SCREEN_SETTLE_MS } from '../../tapGuard';
import * as api from '../api';
import type { Account } from '../api';
import { Message, useAction, type T } from '../fields';

/** What every window gets: closing it, and where focus goes back to. */
export type WindowProps = {
  t: T;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
};

/** Edit windows also save: `onDone(note)` closes the window and announces the note. */
export type EditProps = WindowProps & {
  account: Account;
  onAccount: (account: Account) => void;
  onDone: (note: string) => void;
};

/**
 * iPhone and iPad keep the page and cover it with the on-screen keyboard (only the visual
 * viewport shrinks): the window then stays inside the visible part and scrolls inside, so its
 * buttons can be reached. Android shrinks the page itself, which `100dvh` already follows.
 */
function useVisibleWindow(inside: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const backdrop = inside.current?.closest<HTMLElement>('.modal-backdrop');
    const view = window.visualViewport;
    if (!backdrop || !view) return;
    const fit = () => {
      const covered = window.innerHeight - view.height > 1 || view.offsetTop > 0;
      if (covered && view.scale <= 1.01) {
        backdrop.style.top = `${view.offsetTop}px`;
        backdrop.style.bottom = 'auto';
        backdrop.style.height = `${view.height}px`;
        backdrop.style.setProperty('--window-height', `${view.height}px`);
      } else {
        backdrop.style.removeProperty('top');
        backdrop.style.removeProperty('bottom');
        backdrop.style.removeProperty('height');
        backdrop.style.removeProperty('--window-height');
      }
    };
    fit();
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
    };
  }, [inside]);
}

/** The window frame: title, X, a form with the content, the error line and the buttons. */
export function ProfileWindow({
  t,
  name,
  title,
  triggerRef,
  onClose,
  onSubmit,
  busy,
  error,
  errorKey,
  children,
  actions,
}: WindowProps & {
  name: string;
  title: string;
  onSubmit: () => void;
  busy: boolean;
  error: string;
  /** Changes when the same message is shown again, so it is announced again. */
  errorKey?: number;
  children: ReactNode;
  actions: ReactNode;
}) {
  const form = useRef<HTMLFormElement>(null);
  useVisibleWindow(form);
  return (
    <HintDialog
      titleId={`profile-${name}-title`}
      title={title}
      closeLabel={t.closeWindow}
      onClose={onClose}
      triggerRef={triggerRef}
      closeOnShade
      settleMs={SCREEN_SETTLE_MS}
    >
      <form
        ref={form}
        className={`profile-window profile-window-${name}`}
        noValidate
        aria-busy={busy}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        {children}
        <Message key={errorKey} error={error} />
        <div className="account-actions profile-window-actions">{actions}</div>
      </form>
    </HintDialog>
  );
}

/** Save (tick) and Cancel (cross). Save is never `disabled` while saving (focus would drop). */
export function SaveCancel({ t, busy, onCancel }: { t: T; busy: boolean; onCancel: () => void }) {
  return (
    <>
      <button type="submit" className="primary" aria-disabled={busy || undefined}>
        <Icon name="tick" />
        {busy ? t.working : t.save}
      </button>
      <button type="button" className="secondary" onClick={onCancel}>
        <Icon name="cross" />
        {t.look.cancel}
      </button>
    </>
  );
}

/**
 * The edit windows' save: one request at a time, the new account to `onAccount`, then
 * `onDone(note)` (closes the window and announces the note); a failure shows in the window.
 */
export function useProfileSave(
  t: T,
  { onAccount, onDone }: Pick<EditProps, 'onAccount' | 'onDone'>,
) {
  const action = useAction(t);
  const saveProfile = (change: Parameters<typeof api.updateProfile>[0], note: string = t.saved) =>
    action.run(async () => {
      onAccount(await api.updateProfile(change));
      onDone(note);
    });
  return { ...action, saveProfile };
}
