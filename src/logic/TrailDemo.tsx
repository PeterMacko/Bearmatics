import type { Copy } from '../i18n';
import PictureDemo, { type DemoStep } from '../lesson/PictureDemo';
import { Finger } from './LogicArt';

// SCRUM-417: the Number trail picture demo: a fixed small 4×4 board where a finger draws the line
// from 1 through 6 squares (past 2 to 3). Drawn in 10ths of a square (a square is 10 wide, the gap
// between squares 0.6), so the CSS can move the finger in the same units.
const N = 4;
const UNIT = 10.6;
const EXTENT = N * 10 + (N - 1) * 0.6;
/** The numbers of the demo board: square -> number. */
const NUMBERS: Readonly<Record<number, number>> = { 0: 1, 2: 2, 8: 3, 15: 4 };
/** The demo line: 1 → right → right (2) → down → left → left → down (3). */
const LINE = [0, 1, 2, 6, 5, 4, 8];
/** How many squares of the line each still step shows (reduced motion). */
const STILL: Readonly<Record<1 | 2 | 3, number>> = { 1: 2, 2: 4, 3: 7 };
const cx = (s: number) => (s % N) * UNIT + 5;
const cy = (s: number) => Math.floor(s / N) * UNIT + 5;

function DemoScene({ step }: { step: DemoStep }) {
  const shown = step === 'moving' ? LINE : LINE.slice(0, STILL[step]);
  const end = shown[shown.length - 1];
  return (
    <svg
      className="trail-demo-scene"
      viewBox={`-1 -1 ${EXTENT + 2} ${EXTENT + 2}`}
      data-step={step}
      aria-hidden="true"
      focusable="false"
    >
      {Array.from({ length: N * N }, (_, s) => (
        <rect
          key={s}
          className="trail-demo-square"
          data-on={step !== 'moving' && shown.includes(s) ? true : undefined}
          x={(s % N) * UNIT}
          y={Math.floor(s / N) * UNIT}
          width="10"
          height="10"
          rx="1.6"
        />
      ))}
      <polyline
        className="trail-demo-line"
        points={shown.map((s) => `${cx(s)},${cy(s)}`).join(' ')}
        pathLength={step === 'moving' ? 1 : undefined}
      />
      {Object.entries(NUMBERS).map(([square, n]) => (
        <g key={square} className="trail-demo-number">
          <circle cx={cx(Number(square))} cy={cy(Number(square))} r="3.4" />
          <text x={cx(Number(square))} y={cy(Number(square)) + 1.6} textAnchor="middle">
            {n}
          </text>
        </g>
      ))}
      <g
        className="trail-demo-finger"
        transform={step === 'moving' ? undefined : `translate(${cx(end)} ${cy(end)})`}
      >
        <svg x="-2.2" y="-0.8" width="9" height="11.25" viewBox="0 0 32 40" overflow="visible">
          <Finger />
        </svg>
      </g>
    </svg>
  );
}

/**
 * Number trail demo without voice (~3 s): a finger draws the line from 1 on a small board.
 * Reduced motion: 3 still steps (2, 4 and 7 squares of the line). Calls `onDone` once at the end.
 */
export default function TrailDemo({
  t,
  reduced,
  onDone,
}: {
  t: Copy;
  reduced: boolean;
  onDone: () => void;
}) {
  return (
    <PictureDemo
      className="trail-demo"
      frameClassName="trail-demo-frame"
      label={t.trail.demo}
      reduced={reduced}
      onDone={onDone}
      Scene={DemoScene}
    />
  );
}
