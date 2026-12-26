# Pokémon card art (SCRUM-386, SCRUM-472)

This folder holds the art for the Pexeso **Pokémon** card set and for **Pokémon names**. It
contains **only official licensed art that Peter supplies**. Nobody here draws, traces or
approximates a Pokémon or the Poké Ball, and no other image belongs in this folder.

The 60 pictures `<id>.webp` (table below) and the card back `back.webp` are the owner's (Peter's)
licensed files; only he adds or replaces them. Do not edit, resize, convert or regenerate them. A
missing file shows a neutral numbered placeholder for that character (see `../PokemonArt.tsx`).

**Format of a picture:** 475x475 px WebP, quality 85, transparent background, one file per
character (all groups share it). `../pokemonCardFiles.test.tsx` checks that all 60 are there in
that size.

## Replacing a file

Only the owner supplies files here. To replace one, put the new licensed file in this folder
under the same id (`pikachu.webp`, `back.webp`, ...) and remove the old file if the new one has
another type (otherwise `svg` wins over `png`, and `png` over `webp`), then build. No code change
is needed.

## File names

One file per character, named after its id in `POKEMON_PICTURES` (`../pexeso.ts`): `<id>.webp`
(`svg` and `png` also work):

| No. | Id | No. | Id | No. | Id |
| --- | --- | --- | --- | --- | --- |
| 1 | `pikachu` | 21 | `flygon` | 41 | `venusaur` |
| 2 | `charmander` | 22 | `pangoro` | 42 | `blastoise` |
| 3 | `squirtle` | 23 | `drednaw` | 43 | `charizard` |
| 4 | `bulbasaur` | 24 | `falinks` | 44 | `golduck` |
| 5 | `jigglypuff` | 25 | `skwovet` | 45 | `vulpix` |
| 6 | `gengar` | 26 | `ariados` | 46 | `ninetales` |
| 7 | `snorlax` | 27 | `wobbuffet` | 47 | `gyarados` |
| 8 | `eevee` | 28 | `meowth` | 48 | `seadra` |
| 9 | `dragonite` | 29 | `rillaboom` | 49 | `nidoqueen` |
| 10 | `togepi` | 30 | `inteleon` | 50 | `tentacruel` |
| 11 | `magikarp` | 31 | `gossifleur` | 51 | `vaporeon` |
| 12 | `poliwag` | 32 | `eldegoss` | 52 | `pidgeot` |
| 13 | `oddish` | 33 | `arrokuda` | 53 | `scyther` |
| 14 | `caterpie` | 34 | `psyduck` | 54 | `hitmonlee` |
| 15 | `diglett` | 35 | `dedenne` | 55 | `sandslash` |
| 16 | `zarude` | 36 | `morpeko` | 56 | `rhyhorn` |
| 17 | `celebi` | 37 | `wooloo` | 57 | `dewgong` |
| 18 | `cramorant` | 38 | `growlithe` | 58 | `wigglytuff` |
| 19 | `flapple` | 39 | `mewtwo` | 59 | `vileplume` |
| 20 | `hoothoot` | 40 | `mew` | 60 | `rapidash` |

The card back is `back.<ext>`. The number is the one the placeholder shows.

## Adding a character

1. **Id:** at the END of `POKEMON_PICTURES` in `../pexeso.ts` (lower-case letters; the place in the
   list is the placeholder's number, so never reorder it).
2. **Name:** in `pokemonNames` in `../../i18n/logic.ts` (the same in Slovak and English).
3. **Family:** in `FAMILIES` in `../../english/nameGroups.ts`, only when it looks like another
   character (their names are then never offered together).
4. **Group:** its id in at least one list of `GROUP_CHARACTERS` in `../../english/nameGroups.ts`.
5. **Picture:** the owner puts `<id>.webp` into this folder (format above).
6. **Name audio:** `public/audio/pokemon/<id>.mp3`, made with `scripts/build_pokemon_names.py`; the
   owner listens to it before the release.
7. **Tests, README, About:** the counts and lists in `../../english/nameGroups.test.tsx`,
   `../pexeso.test.tsx` and `../../../rooms/room.test.ts`, the table above, and "60" in the main
   README and in `../../about/aboutCopy.ts`.
8. **Release:** also deploy the rooms Worker (`npm run rooms:deploy`) right after the app: it deals
   the cards of Pexeso with friends from the same list. An app from before the change cannot show
   the new character's card.

## Adding a group

1. **Id:** in `NAME_GROUPS` in `../../english/nameGroups.ts` (the order of the tiles; the first is
   the default). The id is stored on devices, so never rename one.
2. **Characters:** its list in `GROUP_CHARACTERS` (at least 20, so a 20-question lesson has no
   repeats), and any new characters as above.
3. **Tile picture:** one of its characters in `GROUP_PICTURE`.
4. **Name:** `nameGroupNames` in `../../i18n/english.ts`, Slovak and English.
5. **Layout:** the menu has room for three tiles in a row; a fourth needs a new layout
   (`.name-groups` in `../../styles/english.css`; checked per device in
   `tests/e2e/english-pokemon.spec.ts`).
6. **Tests, README, About:** the list in `../../english/nameGroups.test.tsx`, the main README and
   `../../about/aboutCopy.ts`.

A group alone needs no rooms deploy: only Pokémon names uses the groups.

## How a file is used

- `../PokemonArt.tsx` finds the files at build time (`import.meta.glob`), and Vite bundles them
  with the app. They are never loaded from another site.
- If two files share an id, `svg` wins over `png`, and `png` wins over `webp`.
- A face is shown inside the open card (the same box as the Classic pictures), scaled to fit
  without cropping (`object-fit: contain`), on the board and in the help window, as the
  picture of a Pokémon names question and on the group tiles. Square art with a light or
  transparent background works best.
- The back takes the whole face-down card's box, scaled the same way (`object-fit: contain`),
  with the card's rounded corners: a square back fills the card completely, another shape leaves
  bands of the card colour.
- The card button carries the screen-reader name, so the image itself is decorative (`alt=""`).
- Changing a file needs no code change: replace it (see above), then build.

## Removing the set

The set's art lives in this folder and in `../PokemonArt.tsx`.
