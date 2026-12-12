// SCRUM-390: in the Logic menu the Cards choice takes the place of the invisible 5/10/20 fieldset
// (SCRUM-324 keeps that fieldset's room on the Pexeso levels). The choice is laid exactly over
// the fieldset's box instead of replacing it, so the controls row keeps the count's size and
// nothing in the menu moves when a Pexeso level is chosen or left.
import { useLayoutEffect, useRef } from 'react';
import { watchResize } from '../watchResize';

/**
 * The menu controls' ref. While `on`, its `.card-sets` child gets the box of its
 * `.session-options` child (left, top, width, height), again whenever either changes size.
 * SCRUM-386 review: the watchers are built once when the choice appears (`on`; the choice
 * mounts with it) and removed when it goes or the menu closes, not rebuilt on every render.
 */
export function useCardSetSlot(on: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const controls = ref.current;
    const count = controls?.querySelector<HTMLElement>(':scope > .session-options');
    const cards = controls?.querySelector<HTMLElement>(':scope > .card-sets');
    if (!on || !controls || !count || !cards) return;
    const place = () => {
      const box = controls.getBoundingClientRect();
      const slot = count.getBoundingClientRect();
      cards.style.left = `${slot.left - box.left - controls.clientLeft}px`;
      cards.style.top = `${slot.top - box.top - controls.clientTop}px`;
      cards.style.width = `${slot.width}px`;
      cards.style.height = `${slot.height}px`;
    };
    place();
    // The count changes size with the text size, the language, the window and the menu's
    // compact/tight steps; the controls row with the window (Start beside or under it).
    return watchResize(place, [controls, count]);
  }, [on]);
  return ref;
}
