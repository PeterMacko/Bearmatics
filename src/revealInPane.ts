/** Room kept around the item (8 px keeps a focus ring of 3 px + 2 px offset inside). */
export const REVEAL_MARGIN = 8;

/**
 * Scrolls `pane` just enough that `item` lies inside it with REVEAL_MARGIN px to spare. The
 * menus' level list and the dress-screen choices use it when only that pane scrolls.
 */
export function revealInPane(pane: HTMLElement, item: HTMLElement) {
  const margin = REVEAL_MARGIN;
  const bounds = pane.getBoundingClientRect();
  const box = item.getBoundingClientRect();
  if (box.top < bounds.top + margin) pane.scrollTop -= bounds.top + margin - box.top;
  else if (box.bottom > bounds.bottom - margin)
    pane.scrollTop += box.bottom - bounds.bottom + margin;
}
