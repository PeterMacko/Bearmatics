// SCRUM-484: how the numbers of the character info window are shown to a child. Pure functions;
// the price rules are in CharacterPrice.tsx (the prices can be left out of a release).

/** The child every character is compared with. */
export const CHILD_CM = 120;
export const CHILD_KG = 25;

/** A strength as paws: under 40 = 1, 40-59 = 2, 60-79 = 3, 80-99 = 4, 100 and more = 5. */
export function pawsOf(value: number): 1 | 2 | 3 | 4 | 5 {
  if (value < 40) return 1;
  if (value < 60) return 2;
  if (value < 80) return 3;
  if (value < 100) return 4;
  return 5;
}

/**
 * The weight in children: 'lighter' than one, about the 'same' as one, or about how many.
 * The five of about one child would otherwise read "as heavy as about 1 children".
 */
export function weightInChildren(kg: number): 'lighter' | 'same' | number {
  if (kg < CHILD_KG) return 'lighter';
  const children = Math.round(kg / CHILD_KG);
  return children === 1 ? 'same' : children;
}

/** The taller figure of the "How big?" drawing (both as tall still fit side by side at 320 px), and the least height of the smaller one (px). */
export const DRAWING_PX = 104;
export const SMALLEST_FIGURE_PX = 24;

/** Drawn heights (px): the taller of the two fills the drawing, the other is to scale. */
export function drawnHeights(heightCm: number): { character: number; child: number } {
  const px = (cm: number) =>
    Math.max(SMALLEST_FIGURE_PX, Math.round((cm / Math.max(heightCm, CHILD_CM)) * DRAWING_PX));
  return { character: px(heightCm), child: px(CHILD_CM) };
}
