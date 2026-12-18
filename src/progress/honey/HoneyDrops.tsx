import { useEffect, type CSSProperties } from 'react';
import './honey.css';
import { Hive, SlotJar, SLOTS, levelTop } from './art';
import { SCENE_BOX, useReducedMotion } from './HoneyScene';
import { honeyTier } from './tier';
import { DROPS_MS } from './times';

const DROP_PATH = 'M0 -2.4Q1.7 0 1.7 0.9A1.7 1.7 0 0 1 -1.7 0.9Q-1.7 0 0 -2.4Z';
/** Drop n starts falling this long after the start; each fall takes DROP_FALL_MS. */
const dropDelay = (n: number) => 180 + n * 170;
const DROP_FALL_MS = 520;

/**
 * Honey drops falling into the jar (summary, a new streak day; SCRUM-461): the front jar's lid
 * lifts, three drops fall in, the honey bobs, the lid closes; on the hive they fall on its top.
 * About DROPS_MS long; `onDone` after it. Reduced motion: the still picture, `onDone` at once.
 * Decorative (`days` = the new streak). `size` = height in px.
 */
export default function HoneyDrops({
  days,
  size = 44,
  reduced,
  onDone,
}: {
  days: number;
  size?: number;
  reduced?: boolean;
  onDone?: () => void;
}) {
  const still = useReducedMotion(reduced);
  useEffect(() => {
    if (!onDone) return;
    const timer = window.setTimeout(onDone, still ? 0 : DROPS_MS);
    return () => window.clearTimeout(timer);
  }, [onDone, still]);
  const tier = honeyTier(days);
  const { width, height, artX, artY } = SCENE_BOX;
  // Where the drops land (scene units): the honey top of the front jar, or the hive's top.
  const [, frontY] = SLOTS.front;
  const top = tier.kind === 'jars' ? (levelTop(tier.front) ?? 24.8) : null;
  const landY = top === null ? artY + 3 : artY + frontY + top;
  const fall = top === null ? 'short' : 'long';
  const time = (ms: number, delay = 0): CSSProperties =>
    still ? {} : { animationDuration: `${ms}ms`, animationDelay: `${delay}ms` };
  return (
    <svg
      className={`honey-drops${still ? '' : ' anim'}`}
      viewBox={`0 0 ${width} ${height}`}
      width={Math.round((size * width) / height)}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <g transform={`translate(${artX} ${artY})`}>
        {tier.kind === 'hive' ? (
          <Hive look="normal" />
        ) : (
          <g className="honey-jars">
            {tier.backLeft && <SlotJar slot="backLeft" fill={tier.backLeft} look="normal" />}
            {tier.backRight && <SlotJar slot="backRight" fill={tier.backRight} look="normal" />}
            <SlotJar
              slot="front"
              fill={tier.front}
              look="normal"
              className="front"
              honeyClass={still ? undefined : 'drops-bump'}
              honeyStyle={time(220, dropDelay(2) + DROP_FALL_MS - 60)}
              open={!still}
              lidClass={still ? undefined : 'drops-lid'}
              lidStyle={time(DROPS_MS)}
            />
          </g>
        )}
      </g>
      {!still &&
        [0, 1, 2].map((n) => (
          <g key={n} transform={`translate(${30 + (n - 1) * 0.8} ${landY})`}>
            <path
              className={`drops-drop ${fall}`}
              d={DROP_PATH}
              fill="#f7a928"
              stroke="#d9800f"
              strokeWidth="0.5"
              style={time(DROP_FALL_MS, dropDelay(n))}
            />
          </g>
        ))}
    </svg>
  );
}
