import type { Copy } from '../i18n';
import type { Arrow } from './bearPath';
import { ArrowIcon, RemoveIcon } from './LogicArt';

/**
 * The planned arrows: `maxArrows` slots (the one the walking bear is on is marked), read out as
 * one list, and the Remove button for the last arrow.
 */
export default function ArrowPlan({
  t,
  label,
  arrows,
  maxArrows,
  activeSlot,
  removeDisabled,
  onRemove,
}: {
  t: Copy;
  label: string;
  arrows: readonly Arrow[];
  maxArrows: number;
  activeSlot: number | null;
  removeDisabled: boolean;
  onRemove: () => void;
}) {
  return (
    <div className="arrow-plan">
      <ol className="arrow-slots" aria-label={label}>
        {Array.from({ length: maxArrows }, (_, i) => (
          <li
            key={i}
            className="arrow-slot"
            data-filled={arrows[i] ? true : undefined}
            data-current={activeSlot === i || undefined}
            aria-hidden="true"
          >
            {arrows[i] && <ArrowIcon arrow={arrows[i]} />}
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="logic-remove"
        aria-label={t.removeArrow}
        aria-disabled={removeDisabled}
        onClick={onRemove}
      >
        <RemoveIcon />
      </button>
    </div>
  );
}
