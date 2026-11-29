import { useState, type FormEvent } from 'react';
import * as api from './api';
import { AccountError, type Account } from './api';
import { NewBearFields, useNewBear } from './NewBearFields';
import {
  GoogleButton,
  Message,
  ParentCheck,
  Screen,
  SubmitButton,
  useAction,
  type Common,
} from './fields';
import { errorText, firstProblem, nicknameProblem } from './problems';

export function GoogleNewView({
  t,
  headingRef,
  onPrivacy,
  onSubView,
  onSignedIn,
}: Common & { onSignedIn: (account: Account) => void }) {
  const [nickname, setNickname] = useState('');
  const bear = useNewBear(t, onSubView);
  const [parent, setParent] = useState(false);
  const { busy, error, setError, run } = useAction(t);
  const [expired, setExpired] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const problem = firstProblem([nicknameProblem(t, nickname), !parent && t.errors.parent]);
    if (problem) {
      setError(problem);
      return;
    }
    void run(
      async () =>
        onSignedIn(
          await api.completeGoogle({
            nickname: nickname.trim(),
            look: bear.choice.look,
            parentConfirmed: parent,
          }),
        ),
      (e) => {
        setExpired(e instanceof AccountError && e.code === 'google_expired');
        return errorText(t, e);
      },
    );
  };
  if (bear.dressView) return bear.dressView;
  return (
    <Screen t={t} title={t.googleNewTitle} intro={t.googleNewIntro} headingRef={headingRef}>
      <form className="account-form" onSubmit={submit} noValidate aria-busy={busy}>
        <NewBearFields t={t} nickname={nickname} onNickname={setNickname} bear={bear} />
        <ParentCheck t={t} checked={parent} onChange={setParent} onPrivacy={onPrivacy} />
        <Message error={error} />
        {expired ? (
          <GoogleButton t={t} />
        ) : (
          <SubmitButton busy={busy} label={t.continueLabel} working={t.working} />
        )}
      </form>
    </Screen>
  );
}
