import { useState } from 'react';
import { Field } from '../fields';
import { nicknameProblem } from '../problems';
import { ProfileWindow, SaveCancel, useProfileSave, type EditProps } from './ProfileWindow';

export function NicknameWindow({ t, account, onAccount, onDone, triggerRef, onClose }: EditProps) {
  const [nickname, setNickname] = useState(account.nickname);
  const save = useProfileSave(t, { onAccount, onDone });
  const submit = () => {
    if (save.busy) return;
    const problem = nicknameProblem(t, nickname);
    if (problem) return save.setError(problem);
    void save.saveProfile({ nickname: nickname.trim() });
  };
  return (
    <ProfileWindow
      t={t}
      name="nickname"
      title={t.changeNickname}
      triggerRef={triggerRef}
      onClose={onClose}
      onSubmit={submit}
      busy={save.busy}
      error={save.error}
      actions={<SaveCancel t={t} busy={save.busy} onCancel={onClose} />}
    >
      <Field
        label={t.nickname}
        hint={t.nicknameHint}
        value={nickname}
        onChange={setNickname}
        autoComplete="off"
        maxLength={20}
        first
      />
    </ProfileWindow>
  );
}
