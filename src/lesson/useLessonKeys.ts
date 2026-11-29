import { useEffect, useRef } from 'react';
import type { Arrow } from '../logic/bearPath';

const KEY_ARROWS: Record<string, Arrow> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

/** What the lesson does with a key; each runs after the key's default was prevented. */
export type LessonKeyHandlers = {
  onArrow: (arrow: Arrow) => void;
  /** Backspace outside a text field. */
  onBackspace: () => void;
  /** Enter outside any control or dialog (not a held-down repeat). */
  onEnter: () => void;
};

/**
 * Lesson keys on the whole page (Logic scope 3) while `active` (the lesson is on screen and no
 * dialog is open). Keys with Alt/Ctrl/Meta, during composition, or already handled are left
 * alone. The handlers of the latest render are used.
 */
export function useLessonKeys(active: boolean, handlers: LessonKeyHandlers) {
  const keys = useRef(handlers);
  useEffect(() => {
    keys.current = handlers;
  });
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
      if (event.defaultPrevented) return;
      const k = keys.current;
      const arrow = KEY_ARROWS[event.key];
      const target = event.target instanceof Element ? event.target : null;
      const control = target?.closest('button, a, input, select, textarea, [role="dialog"]');
      if (arrow) {
        event.preventDefault();
        k.onArrow(arrow);
      } else if (event.key === 'Backspace') {
        if (target?.closest('input, textarea')) return;
        event.preventDefault();
        k.onBackspace();
      } else if (event.key === 'Enter') {
        // Enter on a focused button keeps its own meaning (Tab + Enter works everywhere).
        if (control || event.repeat) return;
        event.preventDefault();
        k.onEnter();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active]);
}
