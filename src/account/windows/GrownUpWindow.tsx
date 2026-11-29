import { useId, useRef, useState } from 'react';
import Icon from '../../Icon';
import { fill } from '../../i18n';
import { ignoreSettlingTap, useAppearedAt } from '../../tapGuard';
import * as api from '../api';
import { useAction } from '../fields';
import { checkGrownUp, grownUpQuestion } from '../grownUp';
import { ProfileWindow, type WindowProps } from './ProfileWindow';

/**
 * Sign out or Delete account, only after a grown-up answers a³ + b (a new question each time the
 * window opens and after a wrong answer; nothing is stored).
 */
export function GrownUpWindow({
  t,
  kind,
  random,
  triggerRef,
  onClose,
  onSignedOut,
}: WindowProps & {
  kind: 'sign-out' | 'delete';
  random: () => number;
  onSignedOut: (reason: 'signed-out' | 'deleted') => void;
}) {
  const [question, setQuestion] = useState(() => grownUpQuestion(random));
  const [answer, setAnswer] = useState('');
  const [tries, setTries] = useState(0);
  const leave = useAction(t);
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  // A double tap on Sign out / Delete account must not press the window's button below it.
  const openedAt = useAppearedAt();
  const deleting = kind === 'delete';
  const act = () => {
    if (leave.busy) return;
    const result = checkGrownUp(question, answer);
    if (result !== 'right') {
      if (result === 'wrong') {
        setQuestion(grownUpQuestion(random));
        setAnswer('');
      }
      leave.setError(result === 'wrong' ? t.grownUpWrong : t.grownUpEmpty);
      setTries((n) => n + 1);
      field.current?.focus();
      return;
    }
    void leave.run(async () => {
      if (deleting) await api.deleteAccount();
      else await api.signOut();
      onSignedOut(deleting ? 'deleted' : 'signed-out');
    });
  };
  const actLabel = deleting ? t.deleteConfirm : t.signOut;
  const actButton = (
    <button
      type="submit"
      className={deleting ? 'danger-button' : 'primary'}
      aria-disabled={leave.busy || undefined}
      onClick={(event) => {
        // The keyboard waits too (Enter right after opening is the opener's Enter).
        if (ignoreSettlingTap(event, openedAt.current, 'wait')) return;
      }}
    >
      <Icon name={deleting ? 'bin' : 'door'} />
      {leave.busy ? t.working : actLabel}
    </button>
  );
  const cancelButton = (
    <button
      type="button"
      className={deleting ? 'primary' : 'secondary'}
      data-autofocus={deleting || undefined}
      onClick={onClose}
    >
      {!deleting && <Icon name="cross" />}
      {deleting ? t.keep : t.look.cancel}
    </button>
  );
  return (
    <ProfileWindow
      t={t}
      name={kind}
      title={deleting ? t.deleteAccount : t.signOut}
      triggerRef={triggerRef}
      onClose={onClose}
      onSubmit={act}
      busy={leave.busy}
      error={leave.error}
      errorKey={tries}
      actions={
        deleting ? (
          <>
            {cancelButton}
            {actButton}
          </>
        ) : (
          <>
            {actButton}
            {cancelButton}
          </>
        )
      }
    >
      {deleting && <p className="profile-warning">{t.deleteWarning}</p>}
      <p className="grown-up-ask">{t.grownUpAsk}</p>
      <div className="account-field grown-up-field">
        <label htmlFor={id}>
          <span className="grown-up-question" aria-hidden="true">
            {question.a}³ + {question.b} = ?
          </span>
          <span className="sr-only">{fill(t.grownUpSaid, question)}</span>
        </label>
        <input
          ref={field}
          id={id}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          enterKeyHint="go"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={4}
          value={answer}
          data-autofocus={deleting ? undefined : true}
          data-1p-ignore=""
          data-lpignore="true"
          onChange={(event) => setAnswer(event.target.value)}
        />
      </div>
    </ProfileWindow>
  );
}
