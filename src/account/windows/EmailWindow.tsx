import { useState } from 'react';
import { Field } from '../fields';
import { validEmail } from '../rules';
import { ProfileWindow, SaveCancel, useProfileSave, type EditProps } from './ProfileWindow';

export function EmailWindow({ t, account, onAccount, onDone, triggerRef, onClose }: EditProps) {
  const [email, setEmail] = useState(account.email ?? '');
  const save = useProfileSave(t, { onAccount, onDone });
  const saveEmail = (value: string | null) => {
    if (save.busy) return;
    if (value !== null && (value.trim() === '' || !validEmail(value))) {
      return save.setError(t.errors.email);
    }
    void save.saveProfile(
      { email: value === null ? null : value.trim() },
      value === null ? t.emailRemoved : t.saved,
    );
  };
  return (
    <ProfileWindow
      t={t}
      name="email"
      title={t.changeEmail}
      triggerRef={triggerRef}
      onClose={onClose}
      onSubmit={() => saveEmail(email)}
      busy={save.busy}
      error={save.error}
      actions={
        <>
          <SaveCancel t={t} busy={save.busy} onCancel={onClose} />
          {account.email && (
            <button
              type="button"
              className="secondary profile-remove-email"
              aria-disabled={save.busy || undefined}
              onClick={() => saveEmail(null)}
            >
              {t.removeEmail}
            </button>
          )}
        </>
      }
    >
      <Field
        label={t.email}
        hint={t.emailHint}
        type="email"
        value={email}
        onChange={setEmail}
        autoComplete="email"
        maxLength={254}
        first
      />
    </ProfileWindow>
  );
}
