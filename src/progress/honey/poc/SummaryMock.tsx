import { useCallback, useEffect, useRef, useState } from 'react';
import { pointsFrames } from '../../animation';
import { FANFARE_MS, SUMMARY_FILL_DELAY_MS } from '../../timing';

/** The old unlock offer's pause after the fill (removed from timing.ts by SCRUM-467). */
const OFFER_PAUSE_MS = 900;
import HoneyDrops from '../HoneyDrops';
import HoneyIcon from '../HoneyIcon';
import HoneyPour from '../HoneyPour';
import HoneyWarmUp from '../HoneyWarmUp';
import { POUR_MS, WARM_UP_MS } from '../times';
import { pocCopy } from './pocCopy';

type Case = 'normal' | 'milestone' | 'warm';
/** The lesson's points and streak for each mock case (before -> after). */
const CASES = {
  normal: { label: 'normal day', days: [21, 22], points: [132, 147], cost: 0 },
  milestone: { label: 'milestone 30', days: [29, 30], points: [132, 147], cost: 0 },
  warm: { label: 'warm-up', days: [45, 45], points: [132, 147], cost: 13 },
} as const;
/** The bar shrinks by the warm-up cost this fast (ms). */
const SHRINK_MS = 600;
/** The bar shows bear badge 4 (130 to 166 points), so no badge change interrupts the fill. */
const BAR = [130, 166] as const;

/** How long the real summary's points fill takes for these points (the app's frames). */
const fillMs = (before: number, after: number) =>
  pointsFrames(before, after).reduce((sum, frame) => sum + frame.hold, 0);

type Phase = 'start' | 'fill' | 'drops' | 'full' | 'shrink' | 'end';

/**
 * Section (e): the summary running the real order. Points fill the bar 0.7 s after the summary
 * (the app's frames), the fanfare at 2.2 s (a label here, no sound); then a normal day: drops
 * into the jar; a warm-up: full screen, then the bar shrinks by the cost; a milestone: full
 * screen. Full screens open OFFER_PAUSE_MS after the fill ended, like the old unlock offer.
 */
export default function SummaryMock() {
  const [run, setRun] = useState<{ id: number; kind: Case } | null>(null);
  const [phase, setPhase] = useState<Phase>('start');
  const [fanfare, setFanfare] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const started = useRef(0);
  const shrinkTimer = useRef(0);
  const kind = run?.kind ?? 'normal';
  const c = CASES[kind];
  const fill = fillMs(c.points[0], c.points[1]);
  const note = useCallback(
    (text: string) =>
      setLog((lines) => [
        ...lines,
        `${Math.round(performance.now() - started.current)} ms: ${text}`,
      ]),
    [],
  );
  useEffect(() => {
    if (!run) return;
    const { points: p } = CASES[run.kind];
    const fill = fillMs(p[0], p[1]);
    const fullAt = SUMMARY_FILL_DELAY_MS + fill + OFFER_PAUSE_MS;
    const timers: number[] = [];
    const at = (ms: number, act: () => void) => timers.push(window.setTimeout(act, ms));
    at(SUMMARY_FILL_DELAY_MS, () => {
      setPhase('fill');
      note(`points fill the bar (${fill} ms)`);
    });
    at(FANFARE_MS, () => {
      setFanfare(true);
      note('fanfare (sound in the app)');
    });
    if (run.kind === 'normal')
      at(SUMMARY_FILL_DELAY_MS + fill, () => {
        setPhase('drops');
        note('drops fall into the jar');
      });
    else
      at(fullAt, () => {
        setPhase('full');
        note(run.kind === 'warm' ? 'warm-up full screen' : 'milestone full screen');
      });
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [run, note]);
  const afterFull = () => {
    if (kind === 'warm') {
      setPhase('shrink');
      note(`full screen closed; the bar shrinks by ${c.cost}`);
      shrinkTimer.current = window.setTimeout(() => {
        setPhase('end');
        note('end');
      }, SHRINK_MS);
    } else {
      setPhase('end');
      note('full screen closed; end');
    }
  };
  const points =
    phase === 'start'
      ? c.points[0]
      : phase === 'shrink' || (phase === 'end' && kind === 'warm')
        ? c.points[1] - c.cost
        : c.points[1];
  const days = phase === 'end' || phase === 'drops' || phase === 'shrink' ? c.days[1] : c.days[0];
  const barStyle = {
    width: `${((points - BAR[0]) / (BAR[1] - BAR[0])) * 100}%`,
    transitionDuration: `${phase === 'fill' ? fill : phase === 'shrink' ? SHRINK_MS : 0}ms`,
  };
  const t = pocCopy.en;
  return (
    <section className="poc-section" aria-labelledby="poc-summary">
      <h2 id="poc-summary">(e) Summary mock – the real order</h2>
      <p className="poc-note">
        Points fill the bar at {SUMMARY_FILL_DELAY_MS} ms, fanfare at {FANFARE_MS} ms (label only);
        normal day: drops right after the fill; milestone / warm-up: full screen {OFFER_PAUSE_MS} ms
        after the fill (pour {POUR_MS} ms, warm-up {WARM_UP_MS} ms), then the bar shrinks by the
        cost.
      </p>
      <div className="poc-actions">
        {(Object.keys(CASES) as Case[]).map((k) => (
          <button
            key={k}
            type="button"
            className="poc-button"
            data-testid={`summary-${k}`}
            onClick={() => {
              started.current = performance.now();
              window.clearTimeout(shrinkTimer.current);
              setLog(['0 ms: summary shows']);
              setPhase('start');
              setFanfare(false);
              setRun((r) => ({ id: (r?.id ?? 0) + 1, kind: k }));
            }}
          >
            {CASES[k].label}
          </button>
        ))}
      </div>
      <div className="poc-summary-mock" data-phase={phase} data-testid="summary-mock">
        <h3>Great job!</h3>
        <div
          className={`poc-summary ${kind === 'warm' && phase !== 'end' && phase !== 'shrink' ? 'frozen' : 'normal'}`}
        >
          <span className="poc-check" aria-hidden="true">
            ✓
          </span>
          {phase === 'drops' ? (
            <HoneyDrops key={run?.id} days={days} size={44} />
          ) : (
            <HoneyIcon
              days={days}
              size={44}
              look={kind === 'warm' && phase !== 'end' && phase !== 'shrink' ? 'frozen' : 'normal'}
            />
          )}
          <span>{days}</span>
        </div>
        <div className="poc-bar" aria-hidden="true">
          <div className="poc-bar-fill" style={barStyle} />
        </div>
        <p className="poc-bar-text">
          {points} points
          {phase === 'shrink' || (phase === 'end' && kind === 'warm') ? ` (−${c.cost})` : ''}
          {fanfare && <span className="poc-fanfare"> ♪ fanfare</span>}
        </p>
        <ol className="poc-log" data-testid="summary-log">
          {log.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      </div>
      {phase === 'full' && kind === 'milestone' && (
        <HoneyPour
          from={c.days[0]}
          to={c.days[1]}
          line={t.milestone(c.days[1])}
          onDone={afterFull}
        />
      )}
      {phase === 'full' && kind === 'warm' && (
        <HoneyWarmUp days={c.days[1]} line={t.warmed(c.cost)} onDone={afterFull} />
      )}
    </section>
  );
}
