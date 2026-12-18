import { useState } from 'react';
import './honey.css';
import { Bee, FrostSparkles, Hive, SlotJar, type HoneyLook } from './art';
import { prefersReducedMotion } from '../../motion';
import { honeyTier, type HoneyTier } from './tier';

/**
 * Still pictures only: asked by the caller (`reduced`, e.g. a test rendering both looks) or by the
 * player's system setting, which always wins (AC9).
 */
export function useReducedMotion(reduced?: boolean) {
  const [system] = useState(prefersReducedMotion);
  return Boolean(reduced) || system;
}

/** Scene box: 60 x 48 user units; the 30 x 32 art box stands at (15, 9). */
export const SCENE_BOX = { width: 60, height: 48, artX: 15, artY: 9 } as const;

/** Where the bees are in the final (still) picture of the hive, scene units. */
export const BEE_SPOTS: [number, number, number][] = [
  [9, 22, 1],
  [47, 10, -1],
  [51, 30, -1],
];

/** The jars of a tier in the scene, each with an idle movement class when animated. */
function SceneJars({
  tier,
  look,
  anim,
}: {
  tier: Extract<HoneyTier, { kind: 'jars' }>;
  look: HoneyLook;
  anim: boolean;
}) {
  const frozen = look === 'frozen';
  // Frozen honey does not move; normal jars wobble a little and the honey shines.
  const idle = anim && !frozen;
  return (
    <g className="honey-jars">
      {tier.backLeft && (
        <SlotJar
          slot="backLeft"
          fill={tier.backLeft}
          look={look}
          innerClassName={idle ? 'honey-bob left' : undefined}
        />
      )}
      {tier.backRight && (
        <SlotJar
          slot="backRight"
          fill={tier.backRight}
          look={look}
          innerClassName={idle ? 'honey-bob right' : undefined}
        />
      )}
      <SlotJar
        slot="front"
        fill={tier.front}
        look={look}
        className="front"
        innerClassName={
          idle ? (tier.front === 'dotted' ? 'honey-bob front' : 'honey-wobble') : undefined
        }
      >
        {idle && tier.front !== 'dotted' && tier.front !== 'empty' && (
          <ellipse className="honey-glint" cx="5" cy="21" rx="1.6" ry="2.6" fill="#fff4c8" />
        )}
      </SlotJar>
      {frozen && tier.front !== 'dotted' && (
        <FrostSparkles narrow={!tier.backLeft} className={anim ? 'twinkle' : undefined} />
      )}
    </g>
  );
}

/**
 * The animated streak picture for the streak window (SCRUM-461): the tier picture with a calm
 * idle movement (jars wobble and shine, bees fly around the hive; frozen: sparkles twinkle, the
 * sleeping hive snores zzz). Reduced motion (or `reduced`): the same picture standing still.
 * Decorative (the window gives the text). `size` = height in px.
 */
export default function HoneyScene({
  days,
  look = 'normal',
  size = 140,
  reduced,
}: {
  days: number;
  look?: HoneyLook;
  size?: number;
  reduced?: boolean;
}) {
  const still = useReducedMotion(reduced);
  const anim = !still;
  const tier = honeyTier(days);
  const art = look === 'frozen' ? 'frozen' : 'normal';
  const { width, height, artX, artY } = SCENE_BOX;
  return (
    <svg
      className={`honey-scene ${look}${anim ? ' anim' : ''}`}
      viewBox={`0 0 ${width} ${height}`}
      width={Math.round((size * width) / height)}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <ellipse cx="30" cy="41.4" rx="17" ry="2.2" fill="#7a4a1a" opacity="0.12" />
      <g transform={`translate(${artX} ${artY})`}>
        {tier.kind === 'jars' ? (
          <SceneJars tier={tier} look={art} anim={anim} />
        ) : (
          <g className={anim ? (art === 'frozen' ? 'honey-sleep' : 'honey-breathe') : undefined}>
            <Hive look={art} className={anim ? 'snore' : undefined} />
          </g>
        )}
      </g>
      {tier.kind === 'hive' && art === 'normal' && <SceneBees anim={anim} />}
    </svg>
  );
}

/** Three bees around the hive: flying (animated) or resting in their spots (still). */
export function SceneBees({ anim, className }: { anim: boolean; className?: string }) {
  return (
    <g className={className}>
      {BEE_SPOTS.map(([x, y, dir], i) =>
        anim ? (
          <g key={i} className={`honey-bee-fly b${i + 1}`}>
            <Bee className="honey-bee flap" />
          </g>
        ) : (
          <g key={i} transform={`translate(${x} ${y}) scale(${dir} 1)`}>
            <Bee className="honey-bee" />
          </g>
        ),
      )}
    </g>
  );
}
