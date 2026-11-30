// SCRUM-324: the Pexeso help window (how to play; signed out: points need an account).
import type { RefObject } from 'react';
import HintDialog from '../HintDialog';
import type { Copy } from '../i18n';
import { SCREEN_SETTLE_MS } from '../tapGuard';
import { PexesoBack, PexesoFace } from './PexesoArt';

export default function PexesoHelpDialog({
  t,
  signedIn,
  signedOut,
  helpRef,
  onClose,
}: {
  t: Copy;
  signedIn: boolean;
  /** Known to be signed out (not while the account loads). */
  signedOut: boolean;
  /** The help button, which gets focus back. */
  helpRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  return (
    <HintDialog
      title={t.pexeso.helpTitle}
      closeLabel={t.closeHint}
      titleId="pexeso-help-title"
      closeOnShade
      settleMs={SCREEN_SETTLE_MS}
      onClose={onClose}
      triggerRef={helpRef}
    >
      <div className="pexeso-help-picture" role="img" aria-label={t.pexeso.helpPicture}>
        <span className="pexeso-help-card">
          <PexesoFace picture="apple" />
        </span>
        <span className="pexeso-help-card">
          <PexesoFace picture="apple" />
        </span>
        <span className="pexeso-help-card pexeso-help-back">
          <PexesoBack />
        </span>
      </div>
      <p>{signedIn ? t.pexeso.helpText : t.pexeso.helpTextSignedOut}</p>
      {signedOut && <p className="pexeso-help-note">{t.points.signIn}</p>}
    </HintDialog>
  );
}
