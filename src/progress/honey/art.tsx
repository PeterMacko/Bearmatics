// SCRUM-461 honey streak: the original vector drawings (AC12: drawn for the app, no downloaded
// images). Everything is drawn in user units: one jar is 18 x 26, the art box of the window
// and full screens is 30 x 32 (one jar, three jars or the hive). Animations only add CSS classes
// and inline animation styles to these parts; the still pictures use them as they are.
import type { CSSProperties, ReactNode } from 'react';
import type { Fill, HoneyTier } from './tier';

/** normal = a lesson done today; faded = not yet today; frozen = crystallized / sleeping. */
export type HoneyLook = 'normal' | 'faded' | 'frozen';

export const COLORS = {
  honey: '#f7a928',
  honeyDark: '#d9800f',
  honeySurface: '#ffd86b',
  frozenHoney: '#f7e6b5',
  crystal: '#ffffff',
  glass: '#eaf6fd',
  glassStroke: '#4a97cc',
  frostGlass: '#dceffa',
  lid: '#f26b5b',
  lidStroke: '#b8443a',
  lidBand: '#ffb3a6',
  frostLid: '#d5ecfa',
  frostStroke: '#5aa5d6',
  dotted: '#b3a79e',
  hive: '#f6b73c',
  hiveStroke: '#b06a16',
  hiveFrozen: '#efe1bd',
  hiveFrozenStroke: '#8aa3b8',
  entrance: '#6b3a12',
  zzz: '#3f78b0',
} as const;

/** Top of the honey for each fill (jar user units; the inside ends at 24.8). */
const LEVEL: Record<Fill, number | null> = {
  dotted: null,
  empty: null,
  little: 20.2,
  half: 16.6,
  full: 9.4,
};
export const JAR_BOTTOM = 24.8;
export const levelTop = (fill: Fill) => LEVEL[fill];

const BODY =
  'M3.5 6.5H14.5Q17 7.5 17 10.5V22Q17 25.5 13.5 25.5H4.5Q1 25.5 1 22V10.5Q1 7.5 3.5 6.5Z';
/** The honey inside a jar from `top` down to the bottom. */
export const honeyPath = (top: number) =>
  `M1.9 ${top}H16.1V22Q16.1 ${JAR_BOTTOM} 13.4 ${JAR_BOTTOM}H4.6Q1.9 ${JAR_BOTTOM} 1.9 22Z`;
/** Honey crystals of a frozen jar (only those under the honey top are drawn). */
const CRYSTALS: [number, number][] = [
  [4.8, 23],
  [9, 21.8],
  [13.2, 23.2],
  [6.8, 18.8],
  [11.6, 17.6],
  [14.3, 20.3],
  [5.2, 13.8],
  [9.8, 12.4],
  [13.8, 14.6],
  [8.2, 15.6],
];

/** A 4-point sparkle centred on (x, y). */
export function Sparkle({
  x,
  y,
  r,
  className,
  style,
}: {
  x: number;
  y: number;
  r: number;
  className?: string;
  style?: CSSProperties;
}) {
  const q = r * 0.22;
  return (
    <g transform={`translate(${x} ${y})`}>
      <path
        className={className}
        style={style}
        d={`M0 ${-r}Q${q} ${-q} ${r} 0Q${q} ${q} 0 ${r}Q${-q} ${q} ${-r} 0Q${-q} ${-q} 0 ${-r}Z`}
        fill="#ffffff"
        stroke="#6fb6e0"
        strokeWidth={Math.max(0.35, r * 0.18)}
        strokeLinejoin="round"
      />
    </g>
  );
}

/** The honey of one jar (a separate part so animations can raise its level). */
export function Honey({
  fill,
  frozen,
  className,
  style,
}: {
  fill: Fill;
  frozen?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const top = LEVEL[fill];
  if (top === null) return null;
  return (
    <g className={`honey-level${className ? ` ${className}` : ''}`} style={style}>
      <path d={honeyPath(top)} fill={frozen ? COLORS.frozenHoney : COLORS.honey} />
      {!frozen && (
        <>
          {/* Darker honey in the lower right gives it depth. */}
          <path
            d={`M11.5 ${Math.max(top + 2, 20)}Q15 ${Math.max(top + 2, 20)} 16.1 ${Math.max(top + 1, 18.5)}V22Q16.1 ${JAR_BOTTOM} 13.4 ${JAR_BOTTOM}H8Q12.5 23.5 11.5 ${Math.max(top + 2, 20)}Z`}
            fill={COLORS.honeyDark}
            opacity="0.45"
          />
          <rect x="1.9" y={top} width="14.2" height="1.3" fill={COLORS.honeySurface} />
        </>
      )}
      {frozen &&
        CRYSTALS.filter(([, y]) => y > top + 1).map(([x, y]) => (
          <rect
            key={`${x}-${y}`}
            className="honey-crystal"
            x={x - 0.7}
            y={y - 0.7}
            width="1.4"
            height="1.4"
            transform={`rotate(45 ${x} ${y})`}
            fill={COLORS.crystal}
            opacity="0.95"
          />
        ))}
    </g>
  );
}

/** The lid of a jar (frosty with a snow cap and icicles when frozen, dashed when dotted). */
export function Lid({
  look,
  dotted,
  className,
  style,
}: {
  look: HoneyLook;
  dotted?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const frozen = look === 'frozen';
  if (dotted)
    return (
      <rect
        className={className}
        style={style}
        x="1.8"
        y="1"
        width="14.4"
        height="4.8"
        rx="1.6"
        fill="none"
        stroke={COLORS.dotted}
        strokeWidth="1.5"
        strokeDasharray="2.2 1.6"
      />
    );
  return (
    <g className={`honey-lid${className ? ` ${className}` : ''}`} style={style}>
      <rect
        x="1.6"
        y="0.9"
        width="14.8"
        height="5"
        rx="1.6"
        fill={frozen ? COLORS.frostLid : COLORS.lid}
        stroke={frozen ? COLORS.frostStroke : COLORS.lidStroke}
        strokeWidth="1.3"
      />
      {!frozen && <rect x="3" y="3.1" width="12" height="1.1" rx="0.5" fill={COLORS.lidBand} />}
      {frozen && (
        <g className="honey-frost">
          {/* Snow cap on the lid. */}
          <path
            d="M1.4 2.8Q1.6 0 4.6 0.5Q7.6 -0.7 10.4 0.4Q13.8 -0.5 16.6 2.6Q16.6 3.6 15 3.2Q12.3 3.9 9.2 3Q6.1 3.9 3.2 3.2Q1.4 3.6 1.4 2.8Z"
            fill="#ffffff"
            stroke="#a9d6f0"
            strokeWidth="0.5"
          />
          {/* Icicles under the lid. */}
          <path
            d="M3.4 5.6L4.5 10L5.6 5.6ZM7.6 5.6L8.5 8.6L9.4 5.6ZM11.9 5.6L13.1 10.6L14.3 5.6Z"
            fill="#ffffff"
            stroke="#7fc0e6"
            strokeWidth="0.6"
            strokeLinejoin="round"
          />
        </g>
      )}
    </g>
  );
}

/**
 * The glass neck of a jar whose lid comes off (rim with the opening, thread ring). It lies
 * completely under the closed lid (lid: x 1.6..16.4, y 0.9..5.9; neck: x 3.4..14.6, y 1.5..6.5),
 * so a closed jar looks the same with or without it. `back` = the neck glass and the opening
 * (drawn before the honey and the pour stream), otherwise the front edges (drawn over them).
 */
function Neck({ frozen, back }: { frozen: boolean; back?: boolean }) {
  const stroke = frozen ? COLORS.frostStroke : COLORS.glassStroke;
  if (back)
    return (
      <g className="honey-neck">
        <path d="M3.4 2.6V6.6H14.6V2.6Z" fill={frozen ? COLORS.frostGlass : COLORS.glass} />
        {/* The opening: the inside of the jar seen from above. */}
        <ellipse
          cx="9"
          cy="2.6"
          rx="5.6"
          ry="1.1"
          fill="#c7dff0"
          stroke={stroke}
          strokeWidth="1.1"
        />
      </g>
    );
  return (
    <g className="honey-neck-front" fill="none" stroke={stroke} strokeLinecap="round">
      <path d="M3.4 2.6V6.2M14.6 2.6V6.2" strokeWidth="1.2" />
      {/* Front lip of the rim and the thread ring under it. */}
      <path d="M3.4 2.6A5.6 1.1 0 0 0 14.6 2.6" strokeWidth="1.1" />
      <path d="M3.5 4.7Q9 5.9 14.5 4.7" strokeWidth="0.8" />
      <path d="M5 3.3V5.4" stroke="#ffffff" strokeWidth="0.9" opacity="0.85" />
    </g>
  );
}

/** One glass jar of honey, 18 x 26 user units from its top-left corner. */
export function Jar({
  fill,
  look,
  honeyClass,
  honeyStyle,
  lidClass,
  lidStyle,
  open,
  inside,
  children,
  after,
}: {
  fill: Fill;
  look: HoneyLook;
  honeyClass?: string;
  honeyStyle?: CSSProperties;
  lidClass?: string;
  lidStyle?: CSSProperties;
  /** The lid comes off or lifts: draw the glass neck under it (hidden while the lid is on). */
  open?: boolean;
  /** Parts that go into the open jar, drawn after the back jars' paint but under this jar's
   * honey and glass front (the pour stream: it enters the opening and lands on the honey). */
  inside?: ReactNode;
  /** Extra parts drawn over the honey, under the glass shine (e.g. a warm honey layer). */
  children?: ReactNode;
  /** Extra parts drawn over everything, the lid too (e.g. a new lid fading in). */
  after?: ReactNode;
}) {
  if (fill === 'dotted')
    return (
      <g className="honey-jar dotted">
        <path
          d={BODY}
          fill="#fffaf4"
          fillOpacity="0.7"
          stroke={COLORS.dotted}
          strokeWidth="1.5"
          strokeDasharray="2.2 1.6"
        />
        <Lid look={look} dotted />
      </g>
    );
  const frozen = look === 'frozen';
  return (
    <g className="honey-jar">
      <path d={BODY} fill={frozen ? COLORS.frostGlass : COLORS.glass} />
      {open && <Neck frozen={frozen} back />}
      {inside}
      <Honey fill={fill} frozen={frozen} className={honeyClass} style={honeyStyle} />
      {children}
      {/* Glass shine. */}
      <path
        d="M4.3 10.8V20.2"
        stroke="#ffffff"
        strokeWidth="1.7"
        strokeLinecap="round"
        opacity="0.85"
      />
      <path
        d={BODY}
        fill="none"
        stroke={frozen ? COLORS.frostStroke : COLORS.glassStroke}
        strokeWidth="1.5"
      />
      {frozen && (
        // Frost on the glass bottom.
        <path
          className="honey-frost"
          d="M2 22.5Q4 21 5.5 22.6Q7.5 21.2 9.2 22.7Q11 21.1 12.8 22.6Q14.5 21.3 16 22.4"
          fill="none"
          stroke="#ffffff"
          strokeWidth="1"
          strokeLinecap="round"
        />
      )}
      {open && <Neck frozen={frozen} />}
      <Lid look={look} className={lidClass} style={lidStyle} />
      {after}
    </g>
  );
}

/** Where the jars stand in the 30 x 32 art box: [x, y, scale]. */
export const SLOTS = {
  front: [6, 5, 1],
  backLeft: [1.5, 2, 0.8],
  backRight: [14.1, 2, 0.8],
} as const;
export type Slot = keyof typeof SLOTS;
export const slotTransform = (slot: Slot) => {
  const [x, y, s] = SLOTS[slot];
  return `translate(${x}px, ${y}px) scale(${s})`;
};

/** A jar placed in a slot of the art box (CSS transform, so animations can move it). */
export function SlotJar({
  slot,
  className,
  style,
  innerClassName,
  innerStyle,
  ...jar
}: Parameters<typeof Jar>[0] & {
  slot: Slot;
  className?: string;
  style?: CSSProperties;
  /** An inner group for movements that must not replace the slot's own transform. */
  innerClassName?: string;
  innerStyle?: CSSProperties;
}) {
  return (
    <g
      className={`honey-slot ${slot}${className ? ` ${className}` : ''}`}
      style={{ transform: slotTransform(slot), ...style }}
    >
      <g className={innerClassName} style={innerStyle}>
        <Jar {...jar} />
      </g>
    </g>
  );
}

/** A Z of the sleeping hive, `s` tall, top-left at (x, y). */
const zPath = (x: number, y: number, s: number) => `M${x} ${y}H${x + s}L${x} ${y + s}H${x + s}`;

/** The zzz of the sleeping hive (three Zs, growing to the upper right). */
export function Zzz({ className }: { className?: string }) {
  return (
    <g
      className={className}
      fill="none"
      stroke={COLORS.zzz}
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path className="honey-z z1" d={zPath(21.2, 9.6, 2.6)} />
      <path className="honey-z z2" d={zPath(24, 5.4, 3.2)} />
      <path className="honey-z z3" d={zPath(26, 0.8, 3.6)} />
    </g>
  );
}

/** The skep beehive in the 30 x 32 art box (a sleeping, frosty one when frozen). */
export function Hive({ look, className }: { look: HoneyLook; className?: string }) {
  const frozen = look === 'frozen';
  const fill = frozen ? COLORS.hiveFrozen : COLORS.hive;
  const stroke = frozen ? COLORS.hiveFrozenStroke : COLORS.hiveStroke;
  // Bands from the top down; each lower band is drawn over the one above it.
  const bands: [number, number, number, number][] = [
    [11.5, 2.2, 7, 5],
    [8.6, 5.8, 12.8, 6.4],
    [6.2, 10.8, 17.6, 6.6],
    [4.2, 16, 21.6, 6.8],
    [2.8, 21.4, 24.4, 7],
  ];
  return (
    <g className={`honey-hive${frozen ? ' frozen' : ''}${className ? ` ${className}` : ''}`}>
      <rect
        x="1.2"
        y="27.6"
        width="27.6"
        height="3.4"
        rx="1.2"
        fill={frozen ? '#c7cfd6' : '#c9772b'}
        stroke={frozen ? '#8a98a6' : '#8c4f17'}
        strokeWidth="1"
      />
      {bands.map(([x, y, w, h]) => (
        <rect
          key={y}
          x={x}
          y={y}
          width={w}
          height={h}
          rx={h / 2}
          fill={fill}
          stroke={stroke}
          strokeWidth="1.2"
        />
      ))}
      {/* Entrance. */}
      <path
        d="M11.6 28.4V26Q11.6 22.8 15 22.8Q18.4 22.8 18.4 26V28.4Z"
        fill={frozen ? '#4a5d70' : COLORS.entrance}
      />
      {!frozen && (
        // Honey dripping down from a band.
        <path
          className="honey-drip"
          d="M19 16.6H23.4V18.6Q23.4 19.4 22.7 19.7V22.4A1.25 1.25 0 0 1 20.2 22.4V20Q19 19.6 19 18.6Z"
          fill={COLORS.honey}
          stroke={COLORS.honeyDark}
          strokeWidth="0.6"
        />
      )}
      {frozen && (
        <g className="honey-frost">
          {/* Snow on the top and icicles on the lowest band. */}
          <path
            d="M10.8 4.6Q11 1.4 15 1.6Q19 1.4 19.2 4.6Q17 5.6 15 4.9Q13 5.6 10.8 4.6Z"
            fill="#ffffff"
            stroke="#a9d6f0"
            strokeWidth="0.5"
          />
          <path
            d="M5 27.6L6 31L7 27.6ZM21.8 27.6L22.9 31.4L24 27.6Z"
            fill="#ffffff"
            stroke="#7fc0e6"
            strokeWidth="0.6"
            strokeLinejoin="round"
          />
        </g>
      )}
      {frozen && <Zzz className="honey-zzz" />}
    </g>
  );
}

/** A little bee (about 6.5 x 5 units) centred on 0,0, facing right. */
export function Bee({ className }: { className?: string }) {
  return (
    <g className={className} transform="scale(1.35)">
      <g className="honey-bee-wings">
        <ellipse
          cx="-0.6"
          cy="-1.8"
          rx="1.2"
          ry="1.7"
          fill="#ffffff"
          stroke="#6fa9d0"
          strokeWidth="0.35"
          opacity="0.95"
        />
        <ellipse
          cx="0.8"
          cy="-1.7"
          rx="1"
          ry="1.5"
          fill="#ffffff"
          stroke="#6fa9d0"
          strokeWidth="0.35"
          opacity="0.95"
        />
      </g>
      <ellipse cx="0" cy="0" rx="2.4" ry="1.6" fill="#ffd23f" stroke="#3b2a1a" strokeWidth="0.45" />
      <path d="M-0.9 -1.4V1.4M0.6 -1.5V1.5" stroke="#3b2a1a" strokeWidth="0.7" />
      <circle cx="1.6" cy="-0.3" r="0.35" fill="#3b2a1a" />
    </g>
  );
}

/** Sparkles around frozen jars in the 30 x 32 art box. */
export function FrostSparkles({ narrow, className }: { narrow?: boolean; className?: string }) {
  // One jar: inside the narrow 22-unit crop of the still icon (x 4..26).
  const at: [number, number, number][] = narrow
    ? [
        [5.8, 4.4, 2.3],
        [24.4, 11, 1.7],
        [5.4, 21, 1.4],
      ]
    : [
        [3, 4, 2.6],
        [27.6, 10, 2],
        [2.6, 22, 1.6],
      ];
  return (
    <g className={className}>
      {at.map(([x, y, r], i) => (
        <Sparkle key={i} x={x} y={y} r={r} className={`honey-sparkle s${i + 1}`} />
      ))}
    </g>
  );
}

/**
 * The tier picture in the 30 x 32 art box (window and full screens). Back jars first (behind),
 * then the front jar; one-jar tiers stand in the front slot.
 */
export function TierArt({ tier, look }: { tier: HoneyTier; look: HoneyLook }) {
  if (tier.kind === 'hive') return <Hive look={look} />;
  return (
    <g className="honey-jars">
      {tier.backLeft && <SlotJar slot="backLeft" fill={tier.backLeft} look={look} />}
      {tier.backRight && <SlotJar slot="backRight" fill={tier.backRight} look={look} />}
      <SlotJar slot="front" fill={tier.front} look={look} className="front" />
      {look === 'frozen' && tier.front !== 'dotted' && <FrostSparkles narrow={!tier.backLeft} />}
    </g>
  );
}
