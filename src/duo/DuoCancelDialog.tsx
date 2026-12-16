// SCRUM-434 (Peter, rv-app 2): the creator's Back in the waiting room with at least one friend
// seated asks first, as the game's leave question does (the same dialog, focus and Back rules):
// leaving cancels the game for everyone.
import { useRef, type MouseEvent } from 'react';
import type { Copy } from '../i18n';
import Icon from '../Icon';
import { ignoreSettlingTap, useAppearedAt } from '../tapGuard';
import { useModalFocus } from '../useModalFocus';

export default function DuoCancelDialog({
  t,
  onStay,
  onCancel,
}: {
  t: Copy;
  onStay: () => void;
  onCancel: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  // Focus the first button (Stay) on open; return focus to the opener on close. Escape is Stay;
  // browser Back and Forward leave the question up (as the leave question).
  const onKeyDown = useModalFocus(dialogRef, {
    onEscape: onStay,
    restoreTo: 'opener',
    backStays: true,
  });
  // The rest of the Back tap (a double tap, a quick second tap) presses nothing here.
  const openedAt = useAppearedAt();
  const guarded = (run: () => void) => (event: MouseEvent) => {
    if (!ignoreSettlingTap(event, openedAt.current, 'pass')) run();
  };
  return (
    <div className="modal-backdrop">
      <div
        ref={dialogRef}
        className="leave-dialog duo-cancel-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="duo-cancel-title"
        onKeyDown={onKeyDown}
      >
        <h2 id="duo-cancel-title">{t.duo.cancelAsk}</h2>
        <button className="primary duo-cancel-stay" onClick={guarded(onStay)}>
          <Icon name="play" />
          {t.duo.cancelStay}
        </button>
        <button className="secondary duo-cancel-confirm" onClick={guarded(onCancel)}>
          <Icon name="door" />
          {t.duo.cancelGame}
        </button>
      </div>
    </div>
  );
}
