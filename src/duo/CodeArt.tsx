// SCRUM-372: the 10 pictures of the 2-player game code. Each digit 0-9 has its own fixed
// picture (an animal none of the Pexeso cards uses), so a child can read and type the code by
// number or by picture. Shapes AND colours differ (fair to colour-blind children); drawn on a
// 64x64 grid like the Pexeso cards. Original local vectors, no assets or network requests.
import { CODE_PICTURES, type CodePicture } from './codePictures';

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
const eye = (cx: number, cy: number, r = 2.6) => (
  <circle cx={cx} cy={cy} r={r} fill={INK} stroke="none" />
);

/** The picture of one code digit (decorative: the key or tile carries the name). */
export function CodeArt({ digit }: { digit: number }) {
  return <CodePictureArt picture={CODE_PICTURES[digit]} />;
}

export function CodePictureArt({ picture }: { picture: CodePicture }) {
  return (
    <svg {...svgProps} className={`code-art code-art-${picture}`}>
      {picture === 'cat' && (
        <>
          <path d="M12 30L11 7l15 11h12l15-11-1 23" fill="#f59a3e" />
          <ellipse cx="32" cy="37" rx="21" ry="19" fill="#f59a3e" />
          <path d="M15 12l7 8M49 12l-7 8" stroke="#fde2c4" />
          {eye(24, 34)}
          {eye(40, 34)}
          <path d="M29.5 41h5L32 44z" fill="#e0453a" />
          <path d="M32 44v3M8 40l12 1M8 47l12-3M56 40l-12 1M56 47l-12-3" />
        </>
      )}
      {picture === 'dog' && (
        <>
          <ellipse cx="32" cy="34" rx="18" ry="20" fill="#c08552" />
          <path d="M15 19c-9 2-11 17-6 25 4 1 8-6 9-12z" fill="#6b4226" />
          <path d="M49 19c9 2 11 17 6 25-4 1-8-6-9-12z" fill="#6b4226" />
          <ellipse cx="32" cy="45" rx="10" ry="8" fill="#f3d9bd" />
          {eye(25, 32)}
          {eye(39, 32)}
          <ellipse cx="32" cy="41" rx="4" ry="3" fill={INK} />
          <path d="M28 48q4 3 8 0" />
        </>
      )}
      {picture === 'mouse' && (
        <>
          <circle cx="15" cy="20" r="11" fill="#a8a9b8" />
          <circle cx="49" cy="20" r="11" fill="#a8a9b8" />
          <circle cx="15" cy="20" r="6" fill="#f6b8c8" stroke="none" />
          <circle cx="49" cy="20" r="6" fill="#f6b8c8" stroke="none" />
          <path
            d="M32 58c-12 0-19-9-19-20 0-10 8-17 19-17s19 7 19 17c0 11-7 20-19 20z"
            fill="#a8a9b8"
          />
          {eye(25, 37)}
          {eye(39, 37)}
          <circle cx="32" cy="47" r="3" fill="#f07ca0" />
          <path d="M8 44l16 2M8 51l16-2M56 44l-16 2M56 51l-16-2" />
        </>
      )}
      {picture === 'frog' && (
        <>
          <circle cx="20" cy="17" r="9" fill="#6cc070" />
          <circle cx="44" cy="17" r="9" fill="#6cc070" />
          <path d="M5 40c0-14 12-22 27-22s27 8 27 22c0 11-12 17-27 17S5 51 5 40z" fill="#6cc070" />
          <circle cx="20" cy="17" r="4.5" fill="#fffdf8" />
          <circle cx="44" cy="17" r="4.5" fill="#fffdf8" />
          {eye(20, 17, 2.2)}
          {eye(44, 17, 2.2)}
          <path d="M16 40q16 11 32 0" />
          <circle cx="14" cy="34" r="3" fill="#f6b8c8" stroke="none" />
          <circle cx="50" cy="34" r="3" fill="#f6b8c8" stroke="none" />
        </>
      )}
      {picture === 'duck' && (
        <>
          <path d="M6 38c4 15 16 20 30 20 13 0 22-7 22-18-8 2-14 1-20-3z" fill="#ffd23f" />
          <circle cx="24" cy="22" r="13" fill="#ffd23f" />
          <path d="M8 22c-3 1-6 3-6 5 3 2 9 2 12-1z" fill="#f59a3e" />
          {eye(22, 18)}
          <path d="M28 44q9 6 18-2" />
        </>
      )}
      {picture === 'pig' && (
        <>
          <path d="M12 22L9 6l15 9M52 22l3-16-15 9" fill="#f6a6bd" />
          <circle cx="32" cy="35" r="23" fill="#f6a6bd" />
          <ellipse cx="32" cy="42" rx="11" ry="8" fill="#f07ca0" />
          <ellipse cx="28" cy="42" rx="2" ry="3" fill={INK} stroke="none" />
          <ellipse cx="36" cy="42" rx="2" ry="3" fill={INK} stroke="none" />
          {eye(22, 29)}
          {eye(42, 29)}
        </>
      )}
      {picture === 'rabbit' && (
        <>
          <path
            d="M18 30C12 18 13 3 20 3s8 15 6 27M46 30c6-12 5-27-2-27s-8 15-6 27"
            fill="#fffdf8"
          />
          <path d="M20 26c-2-8-1-17 1-17M44 26c2-8 1-17-1-17" stroke="#f6b8c8" strokeWidth="4" />
          <ellipse cx="32" cy="42" rx="19" ry="17" fill="#fffdf8" />
          {eye(25, 39)}
          {eye(39, 39)}
          <path d="M29.5 46h5L32 49z" fill="#f07ca0" />
          <path d="M32 49v3q-3 3-6 1M32 52q3 3 6 1" />
        </>
      )}
      {picture === 'owl' && (
        <>
          <path d="M12 12l9 7h22l9-7v32c0 9-9 15-20 15S12 53 12 44z" fill="#8e6fd1" />
          <circle cx="23" cy="29" r="9" fill="#fffdf8" />
          <circle cx="41" cy="29" r="9" fill="#fffdf8" />
          {eye(23, 29, 4)}
          {eye(41, 29, 4)}
          <path d="M28.5 37h7L32 44z" fill="#f59a3e" />
          <path d="M22 49l4 3 3-3 3 3 3-3 3 3 4-3" stroke="#d9cdf3" />
        </>
      )}
      {picture === 'snail' && (
        <>
          <path d="M4 54h46c5 0 9-3 10-8l-4-1c-1 3-3 4-6 4H8z" fill="#ffd23f" />
          <path d="M54 46c0-8 2-14 2-20M50 44c-2-7-3-13-5-18" />
          {eye(56, 25, 2.4)}
          {eye(45, 25, 2.4)}
          <circle cx="29" cy="33" r="18" fill="#5aa9e6" />
          <path d="M29 33c3 0 4 3 2 5s-7 1-8-3 3-9 8-9 10 4 10 10-5 12-12 12" />
        </>
      )}
      {picture === 'ladybird' && (
        <>
          <circle cx="32" cy="14" r="8" fill={INK} />
          <path d="M28 7l-4-5M36 7l4-5" />
          <circle cx="32" cy="36" r="22" fill="#e0453a" />
          <path d="M32 14v44" />
          <circle cx="22" cy="28" r="4" fill={INK} stroke="none" />
          <circle cx="42" cy="28" r="4" fill={INK} stroke="none" />
          <circle cx="20" cy="43" r="4" fill={INK} stroke="none" />
          <circle cx="44" cy="43" r="4" fill={INK} stroke="none" />
        </>
      )}
    </svg>
  );
}
