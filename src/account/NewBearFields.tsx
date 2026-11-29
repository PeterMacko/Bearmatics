// Sign-up and the Google completion choose a new bear the same way: a nickname, one of the
// offered looks or a dressed one (the dress screen replaces the form while it is open).
import { DressView, LookChoice, useDressing, useLookChoice } from './DressView';
import { Field, type Common, type T } from './fields';

/** The look choice and the dress sub-screen; `dressView` is that screen while it is open. */
export function useNewBear(t: T, onSubView: Common['onSubView']) {
  const choice = useLookChoice();
  const dress = useDressing(onSubView);
  const dressView = dress.dressing ? (
    <DressView
      t={t}
      initial={choice.look}
      onSave={(look) => {
        choice.replace(look);
        dress.close();
      }}
      onCancel={dress.close}
    />
  ) : null;
  return { choice, dress, dressView };
}

/** The nickname field and the look choice (with its Customize button). */
export function NewBearFields({
  t,
  nickname,
  onNickname,
  nicknameInvalid,
  bear: { choice, dress },
}: {
  t: T;
  nickname: string;
  onNickname: (nickname: string) => void;
  nicknameInvalid?: boolean;
  bear: Pick<ReturnType<typeof useNewBear>, 'choice' | 'dress'>;
}) {
  return (
    <>
      <Field
        label={t.nickname}
        hint={t.nicknameHint}
        value={nickname}
        onChange={onNickname}
        autoComplete="off"
        maxLength={20}
        invalid={nicknameInvalid}
      />
      <LookChoice
        t={t}
        looks={choice.looks}
        chosen={choice.chosen}
        onChoose={choice.setChosen}
        onCustomize={dress.open}
        customizeRef={dress.opener}
      />
    </>
  );
}
