import { useId, useState } from 'react';
import { CheckRow } from '../fields';
import { ProfileWindow, SaveCancel, useProfileSave, type EditProps } from './ProfileWindow';

/** Shown on the leaderboard or not: saved only on Save (SCRUM-281; before, at once). */
export function LeaderboardWindow({
  t,
  account,
  onAccount,
  onDone,
  triggerRef,
  onClose,
}: EditProps) {
  const id = useId();
  const [on, setOn] = useState(account.leaderboard);
  const save = useProfileSave(t, { onAccount, onDone });
  const submit = () => {
    if (save.busy) return;
    void save.saveProfile({ leaderboard: on });
  };
  return (
    <ProfileWindow
      t={t}
      name="leaderboard"
      title={t.leaderboardTitle}
      triggerRef={triggerRef}
      onClose={onClose}
      onSubmit={submit}
      busy={save.busy}
      error={save.error}
      actions={<SaveCancel t={t} busy={save.busy} onCancel={onClose} />}
    >
      <CheckRow
        id={id}
        label={t.leaderboardSwitch}
        checked={on}
        busy={save.busy}
        describedBy={`${id}-hint`}
        onChange={(value) => {
          if (!save.busy) setOn(value);
        }}
        first
      />
      <p className="account-hint" id={`${id}-hint`}>
        {t.leaderboardHint}
      </p>
    </ProfileWindow>
  );
}
