// SCRUM-372: one fixed picture per code digit 0-9 (art in CodeArt.tsx, names in i18n/duo.ts).
// None of them is a Pexeso card picture, so a code never looks like a card.

export const CODE_PICTURES = [
  'cat',
  'dog',
  'mouse',
  'frog',
  'duck',
  'pig',
  'rabbit',
  'owl',
  'snail',
  'ladybird',
] as const;
export type CodePicture = (typeof CODE_PICTURES)[number];

/** A digit's spoken name: "3, frog" / "3, žaba". */
export const digitName = (names: Readonly<Record<CodePicture, string>>, digit: number) =>
  `${digit}, ${names[CODE_PICTURES[digit]]}`;
