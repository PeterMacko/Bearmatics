import type { ReactElement } from 'react';
import type { Subject, Topic } from './menuTree';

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

/** SCRUM-403: Logic (the subject): a puzzle piece. */
function PuzzleIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <path
        d="M10 18h12a7 7 0 1 1 14 0h12v12a7 7 0 1 1 0 14v12H36a7 7 0 1 0-14 0H10V44a7 7 0 1 0 0-14z"
        fill="#f2a93b"
        stroke="#a5642a"
        strokeWidth="3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** SCRUM-403: Memory (the subject): a thought cloud with a star. */
function MemoryIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <path
        d="M17 44a10 10 0 0 1-2-19.8A13 13 0 0 1 39 16a11 11 0 0 1 14 11 9 9 0 0 1-2 17z"
        fill="#d9cff6"
        stroke="#7a62c4"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="52" r="4" fill="#d9cff6" stroke="#7a62c4" strokeWidth="2.5" />
      <circle cx="8" cy="59" r="2.5" fill="#d9cff6" stroke="#7a62c4" strokeWidth="2" />
      <path
        d="M34 19l3 6.4 7 .9-5.1 4.8 1.3 6.9-6.2-3.4-6.2 3.4 1.3-6.9L24 26.3l7-.9z"
        fill="#ffc93c"
        stroke="#c47a17"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Two sign tiles (Add & subtract side by side, Multiply & divide one above the other). */
function SignTile({ x, y, fill, sign }: { x: number; y: number; fill: string; sign: string }) {
  return (
    <g>
      <rect x={x} y={y} width="26" height="26" rx="7" fill={fill} />
      <text
        x={x + 13}
        y={y + 20.5}
        fontSize="22"
        fontWeight="700"
        fill="#fffdf8"
        textAnchor="middle"
      >
        {sign}
      </text>
    </g>
  );
}

/** SCRUM-403: Add & subtract: "+" and "−" on two coral tiles side by side. */
function AddSubtractIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <SignTile x={3} y={19} fill="#e4572e" sign="+" />
      <SignTile x={35} y={19} fill="#e4572e" sign="−" />
    </svg>
  );
}

/** SCRUM-403: Multiply & divide: "×" and "÷" on two sky-blue tiles, one up left, one down right. */
function MultiplyDivideIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <SignTile x={5} y={5} fill="#2f86d6" sign="×" />
      <SignTile x={33} y={33} fill="#2f86d6" sign="÷" />
    </svg>
  );
}

/** SCRUM-403: What comes next?: circle, triangle, circle, then a dashed slot with "?". */
function WhatNextIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle cx="9" cy="32" r="6.5" fill="#3fa58a" />
      <path d="M19 38.5l7-13 7 13z" fill="#3fa58a" strokeLinejoin="round" />
      <circle cx="40" cy="32" r="6.5" fill="#3fa58a" />
      <rect
        x="49"
        y="23"
        width="13"
        height="18"
        rx="4"
        fill="none"
        stroke="#3fa58a"
        strokeWidth="2.5"
        strokeDasharray="4 3"
      />
      <text x="55.5" y="37" fontSize="13" fontWeight="700" fill="#2b7562" textAnchor="middle">
        ?
      </text>
    </svg>
  );
}

/**
 * SCRUM-413: Number trail: a 3×3 grid of slate tiles with a winding coral line through every
 * tile and the two number dots “1” and “2” at its ends.
 */
function NumberTrailIcon() {
  const at = (i: number) => 12 + i * 20;
  const tiles = [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => [col, row] as const));
  // A snake through all 9 tiles: top row left to right, middle back, bottom again.
  const line = [
    [0, 0],
    [1, 0],
    [2, 0],
    [2, 1],
    [1, 1],
    [0, 1],
    [0, 2],
    [1, 2],
    [2, 2],
  ]
    .map(([c, r]) => `${at(c)} ${at(r)}`)
    .join(' L');
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      {tiles.map(([c, r]) => (
        <rect
          key={`${c}-${r}`}
          x={at(c) - 9}
          y={at(r) - 9}
          width="18"
          height="18"
          rx="4"
          fill="#4f5d86"
        />
      ))}
      <path
        d={`M${line}`}
        fill="none"
        stroke="#ff7f6e"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {(
        [
          [0, 0, '1'],
          [2, 2, '2'],
        ] as const
      ).map(([c, r, n]) => (
        <g key={n}>
          <circle cx={at(c)} cy={at(r)} r="7" fill="#fffdf8" stroke="#ff7f6e" strokeWidth="2" />
          <text
            x={at(c)}
            y={at(r) + 3.6}
            fontSize="10"
            fontWeight="700"
            fill="#2e3550"
            textAnchor="middle"
          >
            {n}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** SCRUM-403: Matching pairs: two pink cards, each with the same heart. */
function MatchingPairsIcon() {
  const heart = 'M0 4.5c-3-4.6-9-2.4-9 2 0 4 5 7.4 9 10.5 4-3.1 9-6.5 9-10.5 0-4.4-6-6.6-9-2z';
  const card = (x: number, rotate: number) => (
    <g transform={`rotate(${rotate} ${x + 12} 32)`}>
      <rect
        x={x}
        y="15"
        width="24"
        height="34"
        rx="5"
        fill="#f9c6d3"
        stroke="#c2416b"
        strokeWidth="2.5"
      />
      <path d={heart} transform={`translate(${x + 12} 25)`} fill="#d6336c" />
    </g>
  );
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      {card(6, -10)}
      {card(34, 10)}
    </svg>
  );
}

/**
 * SCRUM-403: Pokémon names: a name tag (a label with a hole and two text lines) beside a small
 * speech bubble. No Pokémon character, logo or ball (third-party art rule).
 */
function NameTagIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <path
        d="M4 26l10-10h30a4 4 0 0 1 4 4v26a4 4 0 0 1-4 4H14L4 40z"
        fill="#d9b38c"
        stroke="#7a4a2a"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <circle cx="13" cy="33" r="3" fill="#fffdf8" stroke="#7a4a2a" strokeWidth="2" />
      <path d="M22 28h20M22 38h14" stroke="#7a4a2a" strokeWidth="3" strokeLinecap="round" />
      <path
        d="M48 4h10a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4h-5l-5 4v-4a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4z"
        fill="#8cc5ef"
        stroke="#21466d"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** SCRUM-403: the subjects' pictures on Home. */
export const SUBJECT_ICONS: Record<Subject, () => ReactElement> = {
  maths: MathIcon,
  logic: PuzzleIcon,
  memory: MemoryIcon,
  english: EnglishIcon,
};

/** SCRUM-403: the topics' pictures (subject screens and the "Bear picks a game" screen). */
export const TOPIC_ICONS: Record<Topic, () => ReactElement> = {
  'small-maths': SmallMathIcon,
  'add-subtract': AddSubtractIcon,
  'multiply-divide': MultiplyDivideIcon,
  'honey-hunt': LogicIcon,
  'what-comes-next': WhatNextIcon,
  'word-search': WordSearchIcon,
  'number-trail': NumberTrailIcon,
  'matching-pairs': MatchingPairsIcon,
  'pokemon-names': NameTagIcon,
  words: EnglishIcon,
};
