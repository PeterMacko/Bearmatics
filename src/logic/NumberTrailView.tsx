import { useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { fill, type Copy } from '../i18n';
import FeedbackLine from '../lesson/FeedbackLine';
import PracticeHeader from '../lesson/PracticeHeader';
import ShowMeButton from '../lesson/ShowMeButton';
import { prefersReducedMotion } from '../motion';
import { ignoreRepeatClick } from '../tapGuard';
import NumberTrailBoard, { squareName } from './NumberTrailBoard';
import TrailDemo from './TrailDemo';
import { backStep, keyStep, startLine, type Line } from './trailBoard';
import { useIdleBalloon } from './useIdleBalloon';
import { useLessonKeys } from './useLessonKeys';
import type { TrailGame } from './useTrailLesson';
import { trailCount } from './useTrailLesson';
import useTrailFit from './useTrailFit';

/** Next step: an arrow going into a square (original drawing). */
function NextStepIcon() {
  return (
    <svg className="button-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect
        x="12"
        y="5"
        width="10"
        height="14"
        rx="2.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
      />
      <path
        d="M2.5 12h12M10.5 8l4 4-4 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Start again: a round arrow. */
function StartAgainIcon() {
  return (
    <svg className="button-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M5 12a7 7 0 1 0 2.1-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M4 3.5v5h5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * The Number trail lesson screen (SCRUM-417): the instruction, the board (or the picture demo),
 * the feedback line and the buttons Next step, Start again and Show me (the demo again). The
 * parent owns the game (line, hint, points); this view owns the drawing input, the keys, the
 * spoken progress and the demo on screen. Mount it with a new `key` per puzzle.
 */
export default function NumberTrailView({
  t,
  game,
  demoRun,
  keysActive,
  headingRef,
  latestLine,
  onLine,
  onNextStep,
  onShowMe,
  onDemoDone,
}: {
  t: Copy;
  game: TrailGame;
  /** Non-zero while the demo shows (a new number restarts it). */
  demoRun: number;
  keysActive: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
  latestLine: () => Line;
  onLine: (line: Line) => void;
  onNextStep: () => void;
  onShowMe: () => void;
  onDemoDone: () => void;
}) {
  const { puzzle, line, hint, solved } = game;
  const [reduced] = useState(prefersReducedMotion);
  const demo = demoRun > 0;
  const locked = demo || solved;
  const boardRef = useRef<HTMLDivElement>(null);
  const sectionRef = useTrailFit(puzzle.size, demoRun, solved);
  // The idle "?" balloon at the line's end, as in the other Logic games (not in the demo or solved).
  const balloon = useIdleBalloon({ active: !locked, first: true });
  // The square the keys moved to takes focus (the board's one Tab stop follows the line's end).
  const focusEnd = useRef(false);
  const end = line[line.length - 1];
  useEffect(() => {
    if (!focusEnd.current) return;
    focusEnd.current = false;
    boardRef.current
      ?.querySelector<HTMLElement>(`[data-square="${end}"]`)
      ?.focus({ preventScroll: true });
  }, [end]);
  // Next step's glowing square is said (polite), with its full name; it goes with the hint.
  const said =
    hint === null ? '' : fill(t.trail.nextSquare, { name: squareName(t, puzzle, line, hint) });

  const keyChange = (next: Line) => {
    if (next === latestLine()) return;
    // Focus follows the end from the board, from nowhere (body) and, review M3, from the heading
    // or any other non-button part of the lesson (right after Start); real buttons keep it.
    const active = document.activeElement;
    const inBoard = !!boardRef.current?.contains(active);
    const inLesson = !!active?.closest('.trail-practice') && !active.closest('button');
    focusEnd.current = inBoard || active === document.body || inLesson;
    onLine(next);
  };
  useLessonKeys(keysActive && !locked, {
    onArrow: (arrow) => keyChange(keyStep(puzzle, latestLine(), arrow)),
    onBackspace: () => keyChange(backStep(latestLine())),
    onEnter: () => {},
  });

  const squares = puzzle.size * puzzle.size;
  return (
    <section
      ref={sectionRef}
      className="practice trail-practice"
      data-level={puzzle.level}
      data-size={puzzle.size}
      data-solved={solved || undefined}
      data-helped={game.helped || undefined}
    >
      <PracticeHeader t={t} level={puzzle.level} position={trailCount(t, line.length, squares)} />
      <h2 ref={headingRef} className="trail-title" tabIndex={-1}>
        {t.trail.instruction}
      </h2>
      <div className="trail-play">
        <div className="trail-stage">
          {demo ? (
            <TrailDemo key={demoRun} t={t} reduced={reduced} onDone={onDemoDone} />
          ) : (
            <NumberTrailBoard
              t={t}
              puzzle={puzzle}
              line={line}
              hint={hint}
              solved={solved}
              locked={locked}
              balloon={balloon}
              boardRef={boardRef}
              latestLine={latestLine}
              onLine={onLine}
            />
          )}
        </div>
        <div className="trail-side">
          <FeedbackLine kind={solved ? 'correct' : 'ready'}>
            {solved ? t.trail.solved : ''}
          </FeedbackLine>
          <div className="answer-actions trail-actions">
            <button
              type="button"
              className="primary trail-next-step"
              aria-disabled={locked || undefined}
              onClick={(event: MouseEvent) => {
                if (ignoreRepeatClick(event) || locked) return;
                onNextStep();
              }}
            >
              <NextStepIcon />
              {t.trail.nextStep}
            </button>
            <button
              type="button"
              className="secondary trail-start-again"
              aria-disabled={locked || undefined}
              onClick={(event: MouseEvent) => {
                if (ignoreRepeatClick(event) || locked) return;
                onLine(startLine(puzzle));
              }}
            >
              <StartAgainIcon />
              {t.trail.startAgain}
            </button>
            <ShowMeButton t={t} className="trail-show-me" disabled={locked} onShowMe={onShowMe} />
          </div>
        </div>
      </div>
      <p id="trail-keys" className="sr-only">
        {t.trail.keys}
      </p>
      {/* A new text node per Next step press (keyed by the press count): a second press with the
          same square is said again (review I3). */}
      <p className="sr-only trail-said" aria-live="polite">
        {said && <span key={game.asked}>{said}</span>}
      </p>
    </section>
  );
}
