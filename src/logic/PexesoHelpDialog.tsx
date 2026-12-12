// SCRUM-324: the Pexeso help window (how to play; signed out: points need an account).
// SCRUM-390: its pair and card back are those of the set being played.
import type { RefObject } from 'react';
import HintDialog from '../HintDialog';
import type { Copy } from '../i18n';
import { SCREEN_SETTLE_MS } from '../tapGuard';
import { PexesoBack, PexesoFace } from './PexesoArt';
import { SET_PICTURES, type PexesoPicture, type PexesoSet } from './pexeso';

/** The pair the help window shows: Classic keeps its apples, another set its first picture. */
export const helpPicture = (set: PexesoSet): PexesoPicture =>
  set === 'classic' ? 'apple' : SET_PICTURES[set][0];

export default function PexesoHelpDialog({
  t,
  cardSet = 'classic',
  signedIn,
  signedOut,
  helpRef,
  onClose,
}: {
  t: Copy;
  /** The set being played. */
  cardSet?: PexesoSet;
  signedIn: boolean;
  /** Known to be signed out (not while the account loads). */
  signedOut: boolean;
  /** The help button, which gets focus back. */
  helpRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const picture = helpPicture(cardSet);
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
      <div
        className="pexeso-help-picture"
        role="img"
        aria-label={cardSet === 'classic' ? t.pexeso.helpPicture : t.pexeso.helpPictureSet}
      >
        <span className="pexeso-help-card" data-set={cardSet} data-picture={picture}>
          <PexesoFace picture={picture} />
        </span>
        <span className="pexeso-help-card" data-set={cardSet} data-picture={picture}>
          <PexesoFace picture={picture} />
        </span>
        <span className="pexeso-help-card pexeso-help-back" data-set={cardSet}>
          <PexesoBack set={cardSet} />
        </span>
      </div>
      <p>{signedIn ? t.pexeso.helpText : t.pexeso.helpTextSignedOut}</p>
      {signedOut && <p className="pexeso-help-note">{t.points.signIn}</p>}
    </HintDialog>
  );
}
