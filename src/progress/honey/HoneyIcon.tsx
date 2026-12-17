import './honey.css';
import { TierArt, type HoneyLook } from './art';
import { honeyTier } from './tier';

/** The art box's crop for one jar (narrower: the icon is only as wide as the jar). */
const ONE_JAR_BOX = [4, 22] as const;

/**
 * The still honey picture of a streak (SCRUM-461): top bar, summary and leaderboard. One jar,
 * three overlapped jars or the beehive by `days`; faded before today's lesson, crystallized /
 * sleeping when frozen. Decorative: the caller gives the text (accessible name, day number).
 * `size` is the height in px; the width follows the picture (one jar is narrower).
 */
export default function HoneyIcon({
  days,
  look = 'normal',
  size = 28,
  className,
}: {
  days: number;
  look?: HoneyLook;
  size?: number;
  className?: string;
}) {
  const tier = honeyTier(days);
  const oneJar = tier.kind === 'jars' && !tier.backLeft;
  const [x, w] = oneJar ? ONE_JAR_BOX : [0, 30];
  return (
    <svg
      className={`honey-icon ${look}${className ? ` ${className}` : ''}`}
      viewBox={`${x} 0 ${w} 32`}
      width={Math.round((size * w) / 32)}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <TierArt tier={tier} look={look === 'frozen' ? 'frozen' : 'normal'} />
    </svg>
  );
}
