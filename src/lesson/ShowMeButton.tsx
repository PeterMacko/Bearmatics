import type { MouseEvent } from 'react';
import type { Copy } from '../i18n';
import { ignoreRepeatClick } from '../tapGuard';

/** Show me: an eye. */
function EyeIcon() {
  return (
    <svg className="button-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="3.2" fill="currentColor" />
    </svg>
  );
}

/**
 * "Show me" (plays the picture demo again) for the Logic and pattern lessons. A double tap is one
 * press; while `disabled`, presses do nothing (`aria-disabled="true"`, no attribute otherwise).
 */
export default function ShowMeButton({
  t,
  className = '',
  disabled,
  onShowMe,
}: {
  t: Copy;
  /** Extra class after `secondary logic-show-me` (the shared rule's class, see logic.css). */
  className?: string;
  disabled: boolean;
  onShowMe: () => void;
}) {
  return (
    <button
      type="button"
      className={`secondary logic-show-me${className ? ` ${className}` : ''}`}
      aria-disabled={disabled || undefined}
      onClick={(event: MouseEvent) => {
        if (ignoreRepeatClick(event) || disabled) return;
        onShowMe();
      }}
    >
      <EyeIcon />
      {t.showMe}
    </button>
  );
}
