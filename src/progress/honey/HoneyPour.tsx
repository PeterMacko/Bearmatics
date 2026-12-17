import type { CSSProperties } from 'react';
import { Hive, JAR_BOTTOM, SlotJar, TierArt, type Slot, SLOTS } from './art';
import type { Fill } from './tier';
import { honeyTier } from './tier';
import HoneyFullScreen, { anim } from './HoneyFullScreen';
import { SceneBees, useReducedMotion } from './HoneyScene';
import { POP_MS, POUR_MS } from './times';

/** The art box (30 x 32) stands here in the full-screen picture, under the pipe. */
const ART = { x: 15, y: 30 } as const;
/** The pipe's mouth (bottom of the nozzle, picture units) and the jar mouth's centre (jar units). */
const NOZZLE_Y = 18;
const JAR_MOUTH_X = 9;
/** The pipe's top end: far above the picture, so it always reaches past the window's top edge. */
const PIPE_TOP = -1000;

type JarPlan = {
  key: string;
  slot: Slot;
  fill: Fill;
  /** Moves in from somewhere else (CSS keyframes name; ends in its slot). */
  move?: { name: string; delay: number; duration: number };
  /** The honey rises from 0 or from about half its final height. */
  rise?: { from: 0 | 55; delay: number; duration: number };
  /** The lid is off while the honey pours. */
  lid?: { delay: number; duration: number };
};
type Plan = { jars: JarPlan[]; pour: { delay: number; duration: number } | null; hive?: true };

/** Pour into the front jar: lid off, valve, stream, rise (the same steps for every milestone). */
function pourInto(
  slot: JarPlan,
  from: 0 | 55,
  start: number,
): { jar: JarPlan; pour: Plan['pour'] } {
  const flow = 1100;
  return {
    jar: {
      ...slot,
      rise: { from, delay: start + 150, duration: flow - 150 },
      lid: { delay: start - 300, duration: flow + 700 },
    },
    pour: { delay: start, duration: flow },
  };
}

/**
 * Which jars move and fill for a milestone (SCRUM-461 pour order): 5→6 and 13→14 the jar fills;
 * 14→30 the full jar moves back-left, an empty one comes back-right and a new front jar fills to
 * half; 30→40 the front fills, moves back-right and an empty jar comes to the front; 40→60 and
 * 60→80 the front fills; 80→120 the hive pops out of the three jars.
 */
export function pourPlan(to: number): Plan {
  const tier = honeyTier(to);
  if (tier.kind === 'hive') return { jars: [], pour: null, hive: true };
  if (to === 30) {
    const { jar, pour } = pourInto({ key: 'new-front', slot: 'front', fill: 'half' }, 0, 1450);
    return {
      jars: [
        {
          key: 'old-front',
          slot: 'backLeft',
          fill: 'full',
          move: { name: 'honey-mv-front-to-backleft', delay: 450, duration: 600 },
        },
        {
          key: 'new-back',
          slot: 'backRight',
          fill: 'empty',
          move: { name: 'honey-mv-in-backright', delay: 650, duration: 500 },
        },
        { ...jar, move: { name: 'honey-mv-pop-front', delay: 1000, duration: 350 } },
      ],
      pour,
    };
  }
  if (to === 40) {
    const { jar, pour } = pourInto({ key: 'filled', slot: 'backRight', fill: 'full' }, 55, 900);
    return {
      jars: [
        { key: 'left', slot: 'backLeft', fill: 'full' },
        {
          key: 'old-back',
          slot: 'backRight',
          fill: 'empty',
          move: { name: 'honey-mv-out-right', delay: 2150, duration: 450 },
        },
        // Fills in front, then moves back-right (its slot at the end).
        { ...jar, move: { name: 'honey-mv-front-to-backright', delay: 2150, duration: 550 } },
        {
          key: 'new-front',
          slot: 'front',
          fill: 'empty',
          move: { name: 'honey-mv-pop-front', delay: 2550, duration: 350 },
        },
      ],
      pour,
    };
  }
  // 6, 14, 60, 80: only the front jar fills (from little/half, or from empty at 60).
  const front = tier.front;
  const { jar, pour } = pourInto(
    { key: 'front', slot: 'front', fill: front },
    to === 60 ? 0 : 55,
    900,
  );
  return {
    jars: [
      ...(tier.backLeft ? [{ key: 'left', slot: 'backLeft' as const, fill: tier.backLeft }] : []),
      ...(tier.backRight
        ? [{ key: 'right', slot: 'backRight' as const, fill: tier.backRight }]
        : []),
      jar,
    ],
    pour,
  };
}

/** The pipe with its valve (wheel) at the top of the picture. */
function Pipe({ pour }: { pour: NonNullable<Plan['pour']> }) {
  const comeIn = anim('honey-pipe-in', POP_MS, 400);
  const goOut = pour.delay + pour.duration + 150;
  return (
    <g className="honey-pipe-out" style={anim('honey-pipe-out', goOut, 350)}>
      <g className="honey-pipe" style={comeIn}>
        {/* Peter 23:13: the pipe runs up past the card to the window's top edge (no floating end). */}
        <rect
          x="27"
          y={PIPE_TOP}
          width="6"
          height={14 - PIPE_TOP}
          fill="#a9bfd2"
          stroke="#5b7489"
          strokeWidth="0.9"
        />
        <rect x="28.2" y={PIPE_TOP} width="1.3" height={14 - PIPE_TOP} fill="#e6f0f8" />
        <rect
          x="28.2"
          y="13.4"
          width="3.6"
          height="4.6"
          rx="0.6"
          fill="#8fa8bd"
          stroke="#5b7489"
          strokeWidth="0.8"
        />
        {/* Valve wheel, turns open before the honey flows. */}
        <g transform="translate(30 6)">
          <g className="honey-valve" style={anim('honey-valve', pour.delay - 350, 350)}>
            <circle r="4.2" fill="none" stroke="#e4574a" strokeWidth="1.5" />
            <path d="M-4.2 0H4.2M0 -4.2V4.2" stroke="#e4574a" strokeWidth="1.1" />
            <circle r="1.1" fill="#b8443a" />
          </g>
        </g>
      </g>
    </g>
  );
}

/**
 * The honey stream from the nozzle down to the pouring jar's bottom (the rising, opaque honey hides
 * the part below its surface, so the stream always touches the honey), in that jar's own
 * units (it pours while the jar stands in the front slot). It is drawn inside the jar (Jar
 * `inside`): over the back jars, into the open neck, under the jar's honey and glass front.
 */
function Stream({ pour }: { pour: NonNullable<Plan['pour']> }) {
  const [, frontY] = SLOTS.front;
  const top = NOZZLE_Y - ART.y - frontY;
  // Peter 23:06: it ended at the FINAL honey top, above the still-rising honey.
  const bottom = JAR_BOTTOM - 0.5;
  return (
    <rect
      className="honey-stream"
      x={JAR_MOUTH_X - 0.9}
      y={top}
      width="1.8"
      rx="0.9"
      height={bottom - top}
      fill="#f7a928"
      style={anim('honey-stream', pour.delay, pour.duration, { animationTimingFunction: 'linear' })}
    />
  );
}

function PlannedJar({ jar, pour }: { jar: JarPlan; pour: Plan['pour'] }) {
  const style: CSSProperties | undefined = jar.move
    ? anim(jar.move.name, jar.move.delay, jar.move.duration)
    : undefined;
  return (
    <SlotJar
      slot={jar.slot}
      fill={jar.fill}
      look="normal"
      style={style}
      honeyClass={jar.rise ? 'honey-rising' : undefined}
      honeyStyle={
        jar.rise
          ? anim(`honey-rise-${jar.rise.from}`, jar.rise.delay, jar.rise.duration, {
              animationTimingFunction: 'linear',
            })
          : undefined
      }
      open={Boolean(jar.lid)}
      inside={jar.rise && pour ? <Stream pour={pour} /> : undefined}
      lidClass={jar.lid ? 'honey-lid-off' : undefined}
      lidStyle={jar.lid ? anim('honey-lid-off', jar.lid.delay, jar.lid.duration) : undefined}
    />
  );
}

/** 80 → 120: the three full jars shake, shrink away, and the hive pops out with bees. */
function HivePop() {
  return (
    <>
      <g style={anim('honey-jars-away', 1050, 450)} className="honey-jars-away">
        <g
          style={anim('honey-shake', 450, 600, { animationIterationCount: '1' })}
          className="honey-shake"
        >
          <TierArt tier={honeyTier(80)} look="normal" />
        </g>
      </g>
      <circle
        className="honey-burst"
        cx="15"
        cy="18"
        r="14"
        fill="none"
        stroke="#ffd86b"
        strokeWidth="2.5"
        style={anim('honey-burst', 1250, 600)}
      />
      <g className="honey-hive-pop" style={anim('honey-hive-pop', 1200, 650)}>
        <Hive look="normal" />
      </g>
    </>
  );
}

/**
 * Milestone full screen (SCRUM-461): the honey pops up and a pipe with a valve fills the jar(s)
 * to the new level (`to` = the milestone day 6, 14, 30, 40, 60, 80 or 120; `from` = the day
 * before, only shown as the start picture). `line` is the caller's text ("30 days in a row!").
 * Closes by itself after POUR_MS (a tap skips); reduced motion: the final picture only.
 */
export default function HoneyPour({
  from,
  to,
  line,
  reduced,
  onDone,
}: {
  from: number;
  to: number;
  line: string;
  reduced?: boolean;
  onDone: () => void;
}) {
  const still = useReducedMotion(reduced);
  const plan = pourPlan(to);
  return (
    <HoneyFullScreen kind="pour" line={line} total={POUR_MS} still={still} onDone={onDone}>
      <ellipse cx="30" cy={ART.y + 32.4} rx="17" ry="2.2" fill="#7a4a1a" opacity="0.12" />
      {still ? (
        <g transform={`translate(${ART.x} ${ART.y})`} data-from={from}>
          <TierArt tier={honeyTier(to)} look="normal" />
        </g>
      ) : (
        <>
          <g transform={`translate(${ART.x} ${ART.y})`} data-from={from}>
            {plan.hive ? (
              <HivePop />
            ) : (
              plan.jars.map((jar) => <PlannedJar key={jar.key} jar={jar} pour={plan.pour} />)
            )}
          </g>
          {plan.pour && <Pipe pour={plan.pour} />}
        </>
      )}
      {plan.hive && (
        <g
          transform={`translate(0 ${ART.y - 9})`}
          className="honey-bees-in"
          style={still ? undefined : anim('honey-fade-in', 1750, 300)}
        >
          <SceneBees anim={!still} />
        </g>
      )}
    </HoneyFullScreen>
  );
}
