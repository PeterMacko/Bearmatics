import { Bee, FrostSparkles, Hive, Honey, Lid, SlotJar, TierArt, type Slot } from './art';
import HoneyFullScreen, { anim } from './HoneyFullScreen';
import { SceneBees, useReducedMotion } from './HoneyScene';
import { honeyTier, type Fill } from './tier';
import { POP_MS, WARM_UP_MS } from './times';

/** Jars stand on the stove here (art box 30 x 32, picture units). */
const JARS_AT = { x: 15, y: 19 } as const;
/** The hive stands here (no stove; bees wake it). */
const HIVE_AT = { x: 15, y: 24 } as const;

/** Heating times (ms from the start): flames on, honey melts from the bottom, frost goes. */
const T = {
  flamesOn: POP_MS,
  melt: 800,
  meltFor: 1500,
  frostOff: 1500,
  frostFor: 700,
  flamesOff: 2550,
} as const;

/** A small gas flame centred at x, standing on y. */
function Flame({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="honey-flicker">
        <path d="M0 -4.6Q2.4 -1.6 1.9 0.4H-1.9Q-2.4 -1.6 0 -4.6Z" fill="#ff8a3d" />
        <path d="M0 -2.6Q1.1 -0.9 0.9 0.4H-0.9Q-1.1 -0.9 0 -2.6Z" fill="#ffe08a" />
      </g>
    </g>
  );
}

/** The stove the jars stand on: a grate, flames under it and the stove body with knobs. */
function Stove() {
  return (
    <g className="honey-stove">
      <rect
        x="10"
        y="56"
        width="40"
        height="7.4"
        rx="2"
        fill="#ef7d6b"
        stroke="#b8443a"
        strokeWidth="1"
      />
      <circle cx="16" cy="59.8" r="1.5" fill="#fff4e8" stroke="#b8443a" strokeWidth="0.6" />
      <circle cx="44" cy="59.8" r="1.5" fill="#fff4e8" stroke="#b8443a" strokeWidth="0.6" />
      <g className="honey-flames-off" style={anim('honey-flames-off', T.flamesOff, 350)}>
        <g className="honey-flames-on" style={anim('honey-flames-on', T.flamesOn, 450)}>
          {[19, 24.5, 30, 35.5, 41].map((x) => (
            <Flame key={x} x={x} y={55.6} />
          ))}
        </g>
      </g>
      <rect x="11.5" y="50.4" width="37" height="1.4" rx="0.7" fill="#5b6b7c" />
      <path d="M14 51.8V56M46 51.8V56" stroke="#5b6b7c" strokeWidth="1.2" />
    </g>
  );
}

/** A frozen jar that warms up: warm honey rises over the crystals, the frost and icicles go. */
function WarmingJar({ slot, fill }: { slot: Slot; fill: Fill }) {
  return (
    <SlotJar
      slot={slot}
      fill={fill}
      look="frozen"
      // The frosty lid fades out while the warm one fades in: the neck under them shows faintly.
      open
      lidClass="honey-frost-off"
      lidStyle={anim('honey-frost-off', T.frostOff, T.frostFor)}
      after={
        // The normal lid comes as the frost goes.
        <Lid
          look="normal"
          className="honey-lid-on"
          style={anim('honey-fade-in', T.frostOff, T.frostFor)}
        />
      }
    >
      {fill !== 'empty' && fill !== 'dotted' && (
        <Honey
          fill={fill}
          className="honey-melt"
          style={anim('honey-rise-0', T.melt, T.meltFor, { animationTimingFunction: 'ease-in' })}
        />
      )}
    </SlotJar>
  );
}

/** Bees fly in, poke the sleeping hive until it wakes, then fly around it. */
function WakingHive() {
  return (
    <>
      <g transform={`translate(${HIVE_AT.x} ${HIVE_AT.y})`}>
        <g className="honey-shake" style={anim('honey-shake', 1250, 750)}>
          <g className="honey-sleep-off" style={anim('honey-fade-out', 1950, 450)}>
            <Hive look="frozen" />
          </g>
          <g className="honey-wake" style={anim('honey-wake', 1950, 550)}>
            <Hive look="normal" />
          </g>
        </g>
      </g>
      <g transform={`translate(0 ${HIVE_AT.y - 9})`}>
        {[1, 2, 3].map((n) => (
          <g
            key={n}
            className={`honey-poke p${n}`}
            style={{
              ...anim(`honey-poke-${n}`, POP_MS + 50, 1950),
              animationName: `honey-poke-${n}, honey-bee-${n}`,
              animationDelay: `${POP_MS + 50}ms, ${POP_MS + 2000}ms`,
              animationDuration: `1950ms, ${[4600, 5400, 3900][n - 1]}ms`,
              animationIterationCount: '1, infinite',
              animationFillMode: 'both, none',
            }}
          >
            <Bee className="honey-bee flap" />
          </g>
        ))}
      </g>
    </>
  );
}

/**
 * Warm-up full screen (SCRUM-461): a frozen streak resumed after a lesson. Jars (one or three
 * alike): a stove heats the honey from the bottom, crystals melt, frost and icicles go. Hive:
 * bees fly around and poke the sleeping hive until it wakes. `line` is the caller's text
 * ("Honey warmed up! −3 points"). Closes by itself after WARM_UP_MS (a tap skips); reduced
 * motion: the final (warm) picture only.
 */
export default function HoneyWarmUp({
  days,
  line,
  reduced,
  onDone,
}: {
  days: number;
  line: string;
  reduced?: boolean;
  onDone: () => void;
}) {
  const still = useReducedMotion(reduced);
  const tier = honeyTier(days);
  if (tier.kind === 'hive')
    return (
      <HoneyFullScreen
        kind="warm-hive"
        line={line}
        total={WARM_UP_MS}
        still={still}
        onDone={onDone}
      >
        <ellipse cx="30" cy={HIVE_AT.y + 31.6} rx="17" ry="2.2" fill="#7a4a1a" opacity="0.12" />
        {still ? (
          <>
            <g transform={`translate(${HIVE_AT.x} ${HIVE_AT.y})`}>
              <Hive look="normal" />
            </g>
            <g transform={`translate(0 ${HIVE_AT.y - 9})`}>
              <SceneBees anim={false} />
            </g>
          </>
        ) : (
          <WakingHive />
        )}
      </HoneyFullScreen>
    );
  const jars: [Slot, Fill][] = [
    ...(tier.backLeft ? [['backLeft', tier.backLeft] as [Slot, Fill]] : []),
    ...(tier.backRight ? [['backRight', tier.backRight] as [Slot, Fill]] : []),
    ['front', tier.front],
  ];
  return (
    <HoneyFullScreen kind="warm-jars" line={line} total={WARM_UP_MS} still={still} onDone={onDone}>
      <Stove />
      <g
        transform={`translate(${JARS_AT.x} ${JARS_AT.y})`}
        className={still ? undefined : 'honey-warming'}
      >
        {still ? (
          <TierArt tier={tier} look="normal" />
        ) : (
          <>
            {jars.map(([slot, fill]) => (
              <WarmingJar key={slot} slot={slot} fill={fill} />
            ))}
            <g
              className="honey-frost-off"
              style={anim('honey-frost-off', T.frostOff - 300, T.frostFor)}
            >
              <FrostSparkles narrow={!tier.backLeft} />
            </g>
          </>
        )}
      </g>
    </HoneyFullScreen>
  );
}
