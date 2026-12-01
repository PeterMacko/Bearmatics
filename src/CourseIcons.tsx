function SmallMathIcon() {
  // A die face: count the dots.
  const dots = [
    [20, 20],
    [44, 20],
    [32, 32],
    [20, 44],
    [44, 44],
  ];
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect x="4" y="4" width="56" height="56" rx="14" fill="#f7a8a0" />
      {dots.map(([cx, cy]) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="6" fill="#7a2e33" />
      ))}
    </svg>
  );
}

function MathIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect x="4" y="4" width="56" height="56" rx="14" fill="#ffdc79" />
      <text x="17" y="30" fontSize="20" fontWeight="700" fill="#b63e45" textAnchor="middle">
        1
      </text>
      <text x="47" y="30" fontSize="20" fontWeight="700" fill="#356da6" textAnchor="middle">
        2
      </text>
      <text x="32" y="30" fontSize="18" fontWeight="700" fill="#382a22" textAnchor="middle">
        +
      </text>
      <text x="32" y="53" fontSize="20" fontWeight="700" fill="#382a22" textAnchor="middle">
        = 3
      </text>
    </svg>
  );
}

function LogicIcon() {
  // SCRUM-262: an arrow pointing to a honey pot.
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect x="4" y="4" width="56" height="56" rx="14" fill="#c9e3b8" />
      <path
        d="M10 34h17M21 27l7 7-7 7"
        fill="none"
        stroke="#356da6"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="36" y="22" width="18" height="6" rx="3" fill="#a5642a" />
      <path d="M37 28h16c3 4 4 9 3 14-1 6-6 9-11 9s-10-3-11-9c-1-5 0-10 3-14z" fill="#f2a93b" />
      <path d="M38 33h14" stroke="#c47a17" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

function EnglishIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <path
        d="M10 8h44a8 8 0 0 1 8 8v24a8 8 0 0 1-8 8H28l-12 10v-10h-6a8 8 0 0 1-8-8V16a8 8 0 0 1 8-8z"
        fill="#8cc5ef"
      />
      <text x="32" y="35" fontSize="17" fontWeight="700" fill="#21466d" textAnchor="middle">
        ABC
      </text>
    </svg>
  );
}

function WordSearchIcon() {
  // SCRUM-241: a small letter grid with one word marked (C-A-T).
  const letters = ['C', 'A', 'T', 'O', 'B', 'E', 'D', 'U', 'S'];
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect x="4" y="4" width="56" height="56" rx="14" fill="#ffd3b0" />
      <rect x="9" y="11" width="46" height="15" rx="7.5" fill="#8cc5ef" />
      {letters.map((letter, i) => (
        <text
          key={letter}
          x={17 + (i % 3) * 15}
          y={23 + Math.floor(i / 3) * 15}
          fontSize="12"
          fontWeight="700"
          fill={i < 3 ? '#21466d' : '#7a4a2a'}
          textAnchor="middle"
        >
          {letter}
        </text>
      ))}
    </svg>
  );
}

/**
 * SCRUM-368: "Games for two" on the home screen (not a course): two bear heads in the 2-player
 * colours (You coral, Friend sky-blue).
 */
export function GamesForTwoIcon() {
  const head = (cx: number, fill: string) => (
    <g fill={fill}>
      <circle cx={cx - 8} cy="23" r="5" />
      <circle cx={cx + 8} cy="23" r="5" />
      <circle cx={cx} cy="34" r="12" />
      <circle cx={cx - 4.5} cy="32" r="1.8" fill="#382a22" />
      <circle cx={cx + 4.5} cy="32" r="1.8" fill="#382a22" />
      <ellipse cx={cx} cy="39" rx="4" ry="3" fill="#fffdf8" />
      <circle cx={cx} cy="38.2" r="1.4" fill="#382a22" />
    </g>
  );
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect x="4" y="4" width="56" height="56" rx="14" fill="#d6ebfb" />
      {head(19, '#e4572e')}
      {head(45, '#2f86d6')}
    </svg>
  );
}

/** The course pictures (also on the "Bear picks a game" screen, SCRUM-309). */
export const COURSE_ICONS = {
  small: SmallMathIcon,
  logic: LogicIcon,
  math: MathIcon,
  english: EnglishIcon,
  wordsearch: WordSearchIcon,
};
