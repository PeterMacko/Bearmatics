// SCRUM-386: the Pokémon card set's art. All of it lives here and in `pokemon-cards/`, so the set
// can be removed quickly. The pictures and the card back are ONLY the official licensed image
// files that Peter supplied (committed in `pokemon-cards/`, see its README); nothing here draws,
// traces or approximates a Pokémon or the Poké Ball. If a file were missing, its card would show a
// neutral placeholder: a number 1-60 on a colour (the number tells the cards apart; the 15
// colours repeat), and a purple card back with dots and a star.
import {
  isPokemonPicture,
  POKEMON_PICTURES,
  type PexesoPicture,
  type PexesoSet,
  type PokemonPicture,
} from './pexeso';

/** The bundled art files: path relative to this file -> the bundled asset's URL. */
export type CardArtFiles = Readonly<Record<string, string>>;

/** A picture of the set, or `back` for its card back. */
export type PokemonArtId = PokemonPicture | 'back';

/** File types, in order of preference when an id has more than one file. */
export const CARD_ART_EXTENSIONS = ['svg', 'png', 'webp'] as const;

// Vite bundles every file in the folder with the app (never loaded from another site).
const CARD_FILES: CardArtFiles = import.meta.glob<string>('./pokemon-cards/*.{svg,png,webp}', {
  eager: true,
  query: '?url',
  import: 'default',
});

/** The URL of the art file for `id`, or null when no file was supplied (pure, for tests). */
export function cardArtUrl(files: CardArtFiles, id: PokemonArtId): string | null {
  for (const extension of CARD_ART_EXTENSIONS) {
    const url = files[`./pokemon-cards/${id}.${extension}`];
    if (url) return url;
  }
  return null;
}

// The images being preloaded for the board on screen (held so they are not dropped mid-load).
let preloading: HTMLImageElement[] = [];
const loadImage = (url: string, low = false) => {
  const image = new Image();
  if (low) image.fetchPriority = 'low';
  image.src = url;
  preloading.push(image);
};
/** The addresses of the images held now: only the latest preload's (for tests). */
export const heldArt = () => preloading.map((image) => image.src);

/**
 * SCRUM-390: a new board starts loading its art files at once (each dealt picture once, then the
 * set's back), so a card's picture does not appear late when it turns on a slow connection. Sets
 * without files (Classic, placeholders) load nothing. Returns the URLs it loads. SCRUM-399: the
 * English names lesson passes `{ back: false }` (its pictures are never turned over).
 */
export function preloadSetArt(
  set: PexesoSet,
  pictures: readonly PexesoPicture[],
  files: CardArtFiles = CARD_FILES,
  load: (url: string) => void = loadImage,
  { back = true }: { back?: boolean } = {},
): string[] {
  if (set !== 'pokemon') return [];
  const faces: PokemonArtId[] = [...new Set(pictures.filter(isPokemonPicture))];
  const ids: PokemonArtId[] = back ? [...faces, 'back'] : faces;
  const urls = ids.map((id) => cardArtUrl(files, id)).filter((url): url is string => url !== null);
  preloading = [];
  for (const url of urls) load(url);
  return urls;
}

/**
 * SCRUM-472: Pexeso with friends. The server hides which cards were dealt, so the room's set is
 * loaded whole in the background: the card back first (every card shows it), then all faces at
 * low priority, so they never hold up the game. Returns the URLs it loads.
 */
export function preloadRoomArt(
  set: PexesoSet,
  files: CardArtFiles = CARD_FILES,
  load: (url: string, low?: boolean) => void = loadImage,
): string[] {
  if (set !== 'pokemon') return [];
  const back = cardArtUrl(files, 'back');
  const faces = POKEMON_PICTURES.map((id) => cardArtUrl(files, id)).filter((url) => url !== null);
  preloading = [];
  if (back) load(back);
  for (const url of faces) load(url, true);
  return back ? [back, ...faces] : faces;
}

const svgProps = {
  viewBox: '0 0 64 64',
  'aria-hidden': true,
  focusable: false,
  fill: 'none',
  stroke: '#34334f',
  strokeWidth: 2.5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const INK = '#34334f';

/**
 * The placeholder colours, light enough for the dark number. Pictures 16-60 use them again in the
 * same order (SCRUM-472): the number is the identity, not the colour.
 */
export const PLACEHOLDER_COLOURS = [
  '#ffd23f',
  '#ffab5e',
  '#ff8a80',
  '#f7a8c8',
  '#d39be0',
  '#b3a4f0',
  '#8fb3f5',
  '#8cd3f2',
  '#7fdcd0',
  '#8fd9a0',
  '#c3e07a',
  '#e9d27a',
  '#d9b38c',
  '#c9c9d6',
  '#f2c6a8',
] as const;

/** A missing picture: a white card with its number (1-60) on the number's colour. */
function PlaceholderFace({ number }: { number: number }) {
  return (
    <svg {...svgProps} data-placeholder={number}>
      <rect x="2" y="2" width="60" height="60" rx="9" fill="#ffffff" stroke="none" />
      <circle
        cx="32"
        cy="32"
        r="26"
        fill={PLACEHOLDER_COLOURS[(number - 1) % PLACEHOLDER_COLOURS.length]}
      />
      <text
        x="32"
        y="33"
        fill={INK}
        stroke="none"
        fontSize={number < 10 ? 38 : 31}
        fontWeight="800"
        textAnchor="middle"
        dominantBaseline="central"
      >
        {number}
      </text>
    </svg>
  );
}

// Dots on a grid, leaving the middle free for the star.
const DOTS = [8, 20, 32, 44, 56].flatMap((x) =>
  [8, 20, 32, 44, 56].filter((y) => Math.hypot(x - 32, y - 32) > 18).map((y) => [x, y] as const),
);
// A five-pointed star in the middle (outer radius 15, inner 6.5).
const STAR = Array.from({ length: 10 }, (_, i) => {
  const r = i % 2 ? 6.5 : 15;
  const a = (Math.PI / 5) * i - Math.PI / 2;
  return `${(32 + r * Math.cos(a)).toFixed(1)} ${(32 + r * Math.sin(a)).toFixed(1)}`;
}).join(' L');

/** A missing card back: purple with dots and a white star, unlike the Classic blue paw back. */
function PlaceholderBack() {
  return (
    <svg {...svgProps} className="pexeso-set-back" data-placeholder="back">
      <rect width="64" height="64" fill="#7a5fc0" stroke="none" />
      {DOTS.map(([x, y]) => (
        <circle key={`${x} ${y}`} cx={x} cy={y} r="2.6" fill="#b4a1e6" stroke="none" />
      ))}
      <path d={`M${STAR}z`} fill="#fffdf8" strokeWidth="2" />
    </svg>
  );
}

/** A supplied image file, filling the picture box (decorative: the card button has the name). */
function ArtFile({ url, back }: { url: string; back?: boolean }) {
  return (
    <img
      className={back ? 'pexeso-art-file pexeso-set-back' : 'pexeso-art-file'}
      src={url}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
}

/** A Pokémon card face: the supplied file, or the numbered placeholder. */
export function PokemonFace({
  picture,
  files = CARD_FILES,
}: {
  picture: PokemonPicture;
  /** Only tests pass their own files; the app uses the bundled ones. */
  files?: CardArtFiles;
}) {
  const url = cardArtUrl(files, picture);
  if (url) return <ArtFile url={url} />;
  return <PlaceholderFace number={POKEMON_PICTURES.indexOf(picture) + 1} />;
}

/** The Pokémon card back: the supplied `back` file, or the placeholder back. */
export function PokemonBack({ files = CARD_FILES }: { files?: CardArtFiles }) {
  const url = cardArtUrl(files, 'back');
  if (url) return <ArtFile url={url} back />;
  return <PlaceholderBack />;
}
