import { useState } from 'react';
import * as api from '../api';
import { Field, useAction } from '../fields';
import { passwordKey } from '../passwordKey';
import { validPassword } from '../rules';
import { ProfileWindow, SaveCancel, type EditProps } from './ProfileWindow';

export function PasswordWindow({
  t,
  account,
  onDone,
  triggerRef,
  onClose,
}: Omit<EditProps, 'onAccount'>) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const save = useAction(t);
  const submit = () => {
    if (save.busy) return;
    if (!validPassword(next)) return save.setError(t.errors.password);
    if (next !== again) return save.setError(t.errors.mismatch);
    const username = account.username ?? '';
    void save.run(async () => {
      await api.changePassword(
        await passwordKey(username, current),
        await passwordKey(username, next),
      );
      onDone(t.passwordChanged);
    });
  };
  return (
    <ProfileWindow
      t={t}
      name="password"
      title={t.passwordTitle}
      triggerRef={triggerRef}
      onClose={onClose}
      onSubmit={submit}
      busy={save.busy}
      error={save.error}
      actions={<SaveCancel t={t} busy={save.busy} onCancel={onClose} />}
    >
      <Field
        label={t.currentPassword}
        type="password"
        value={current}
        onChange={setCurrent}
        autoComplete="current-password"
        first
      />
      <Field
        label={t.newPassword}
        hint={t.passwordHint}
        type="password"
        value={next}
        onChange={setNext}
        autoComplete="new-password"
      />
      <Field
        label={t.newPasswordAgain}
        type="password"
        value={again}
        onChange={setAgain}
        autoComplete="new-password"
      />
    </ProfileWindow>
  );
}
