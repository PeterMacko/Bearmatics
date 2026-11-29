import type { Copy } from '../i18n';
import type { Arrow } from './bearPath';
import { ArrowIcon } from './LogicArt';

/** Arrow pad order: a cross reads naturally on one row too (up, left, down, right). */
const PAD: readonly Arrow[] = ['up', 'left', 'down', 'right'];

/** The four arrow buttons that add an arrow to the plan. */
export default function ArrowPad({
  t,
  disabled,
  onArrow,
}: {
  t: Copy;
  disabled: boolean;
  onArrow: (arrow: Arrow) => void;
}) {
  return (
    <div className="arrow-pad" role="group" aria-label={t.arrowPad}>
      {PAD.map((arrow) => (
        <button
          key={arrow}
          type="button"
          className={`arrow-button arrow-${arrow}`}
          aria-label={t.arrowNames[arrow]}
          aria-disabled={disabled}
          onClick={() => onArrow(arrow)}
        >
          <ArrowIcon arrow={arrow} />
        </button>
      ))}
    </div>
  );
}
