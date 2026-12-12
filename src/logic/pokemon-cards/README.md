# Pokémon card art (SCRUM-386)

This folder holds the art for the Pexeso **Pokémon** card set. It contains **only official
licensed art that Peter supplies**. Nobody here draws, traces or approximates a Pokémon or the
Poké Ball, and no other image belongs in this folder.

**The files are committed:** the 15 pictures `<id>.webp` (table below) and the card back
`back.webp` are the owner's (Peter's) licensed files. Do not edit, resize, convert or regenerate
them. If a file were missing, the app would show a neutral numbered placeholder for that card
(see `../PokemonArt.tsx`).

## Replacing a file

Only the owner supplies files here. To replace one, put the new licensed file in this folder
under the same id (`pikachu.webp`, `back.webp`, ...) and remove the old file if the new one has
another type (otherwise `svg` wins over `png`, and `png` over `webp`), then build. No code change
is needed.

## File names

One file per picture, named after its id in `POKEMON_PICTURES` (`../pexeso.ts`), in `svg`, `png`
or `webp`:

| No. | File name           | No. | File name           | No. | File name         |
| --- | ------------------- | --- | ------------------- | --- | ----------------- |
| 1   | `pikachu.<ext>`     | 6   | `gengar.<ext>`      | 11  | `magikarp.<ext>`  |
| 2   | `charmander.<ext>`  | 7   | `snorlax.<ext>`     | 12  | `poliwag.<ext>`   |
| 3   | `squirtle.<ext>`    | 8   | `eevee.<ext>`       | 13  | `oddish.<ext>`    |
| 4   | `bulbasaur.<ext>`   | 9   | `dragonite.<ext>`   | 14  | `caterpie.<ext>`  |
| 5   | `jigglypuff.<ext>`  | 10  | `togepi.<ext>`      | 15  | `diglett.<ext>`   |

The card back is `back.<ext>`. The number is the one the placeholder shows.

## How a file is used

- `../PokemonArt.tsx` finds the files at build time (`import.meta.glob`), and Vite bundles them
  with the app. They are never loaded from another site.
- If two files share an id, `svg` wins over `png`, and `png` wins over `webp`.
- A face is shown inside the open card (the same box as the Classic pictures), scaled to fit
  without cropping (`object-fit: contain`), on the board and in the help window. Square art with
  a light or transparent background works best.
- The back takes the whole face-down card's box, scaled the same way (`object-fit: contain`),
  with the card's rounded corners: a square back fills the card completely, another shape leaves
  bands of the card colour.
- The card button carries the screen-reader name, so the image itself is decorative (`alt=""`).
- Changing a file needs no code change: replace it (see above), then build.

## Removing the set

The set's art lives in this folder and in `../PokemonArt.tsx`.
