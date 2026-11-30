import type { Copy } from './i18n';
import { SESSION_SIZES, type SessionSize } from '../shared/lessonSizes';

/**
 * The exercise-count choice (5/10/20) of the level menus and of Bear picks. `off` (SCRUM-324:
 * Pexeso has no count): the fieldset keeps its room, invisible and out of reach, so the menu does
 * not reflow and the buttons beside it never move under the finger.
 */
export default function SizeChoice({
  t,
  name,
  size,
  off,
  className,
  onChange,
}: {
  t: Copy;
  /** `name` of the radios. */
  name: string;
  size: number;
  off?: boolean;
  /** Added after `session-options`. */
  className?: string;
  onChange: (size: SessionSize) => void;
}) {
  return (
    <fieldset
      className={`session-options${className ? ` ${className}` : ''}${off ? ' session-options-off' : ''}`}
      aria-hidden={off || undefined}
      inert={off || undefined}
    >
      <legend>{t.count}</legend>
      {SESSION_SIZES.map((n) => (
        <label key={n}>
          <input type="radio" name={name} checked={size === n} onChange={() => onChange(n)} />
          <span>
            {n} <span>{t.exercises}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
