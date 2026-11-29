import { useRef, useState, type MouseEvent, type RefObject } from 'react';
import type { Copy } from '../i18n';
import Icon from '../Icon';
import { ignoreRepeatClick } from '../tapGuard';
import FeedbackLine from '../lesson/FeedbackLine';
import NextButton from '../lesson/NextButton';
import PracticeHeader from '../lesson/PracticeHeader';
import ShowMeButton from '../lesson/ShowMeButton';
import { useLessonFocus } from '../lesson/useLessonFocus';
import { useLessonKeys } from '../lesson/useLessonKeys';
import { prefersReducedMotion } from '../motion';
import type { LessonStatus } from '../lesson/lessonText';
import type { Arrow, BearPuzzle } from './bearPath';
import ArrowPad from './ArrowPad';
import ArrowPlan from './ArrowPlan';
import LogicBoard from './LogicBoard';
import LogicDemo from './LogicDemo';
import { boardLabel, slotsLabel, walkMessage } from './logicText';
import { useBearWalk } from './useBearWalk';
import useBoardFit from './useBoardFit';
import { useIdleBalloon } from './useIdleBalloon';

/**
 * Logic lesson (SCRUM-262; Level 2 with stones SCRUM-289): plan up to `maxArrows` arrows, then
 * Go; the bear walks one cell per arrow and stops at the edge or in front of a stone. A wrong
 * walk leaves paw dots, the bear goes back to the start and the arrows stay.
 * The parent owns the arrows (they count as unsent work for the leave question) and the session;
 * this view owns the walk and the demo on screen. Mount it with a new `key` per presentation.
 */
export default function LogicPracticeView({
  t,
  puzzle,
  level,
  maxArrows,
  first = false,
  status: { position, reviewing, solved, feedback, nextLabel },
  arrows,
  keysActive,
  demoRun,
  nextRef,
  onArrowsChange,
  onGo,
  onWalked,
  onNext,
  onShowMe,
  onDemoDone,
  onStep,
}: {
  t: Copy;
  puzzle: BearPuzzle;
  level: number;
  /** How many arrow slots (Level 1: 4, Level 2: 6). */
  maxArrows: number;
  /** The first puzzle of the lesson: the "?" balloon pops in when the bear first appears. */
  first?: boolean;
  status: LessonStatus;
  arrows: readonly Arrow[];
  /** False while a dialog is open: no lesson key handling then. */
  keysActive: boolean;
  /** Non-zero while the demo shows (a new number restarts it). */
  demoRun: number;
  nextRef: RefObject<HTMLButtonElement | null>;
  onArrowsChange: (arrows: Arrow[]) => void;
  /** Go was pressed with arrows (synchronously, in the gesture: sound may start). */
  onGo: () => void;
  /** The walk ended: the planned arrows as the session answer. */
  onWalked: (answer: string) => void;
  onNext: () => void;
  onShowMe: () => void;
  onDemoDone: () => void;
  /** Soft step sound (follows Mute). */
  onStep: () => void;
}) {
  const walk = useBearWalk(puzzle);
  const [reduced] = useState(prefersReducedMotion);
  const boardRef = useRef<HTMLDivElement>(null);
  const sectionRef = useBoardFit(demoRun, solved);
  const demo = demoRun > 0;
  const locked = walk.walking || demo;
  // SCRUM-289: the "?" balloon, hidden during the demo, the walk and once solved.
  const balloon = useIdleBalloon({ active: !demo && !walk.walking && !solved, first });

  // A new puzzle (mount) and the end of the demo put focus on the board, which reads the
  // bear's and the honey's cells; a solved puzzle focuses Next.
  useLessonFocus(solved, demo, nextRef, boardRef);

  const change = (next: Arrow[]) => {
    walk.clear();
    onArrowsChange(next);
  };
  const add = (arrow: Arrow) => {
    if (locked || solved || arrows.length >= maxArrows) return;
    change([...arrows, arrow]);
  };
  const removeLast = () => {
    if (locked || solved || arrows.length === 0) return;
    change(arrows.slice(0, -1));
  };
  const go = () => {
    if (locked || solved || arrows.length === 0) return;
    walk.go(arrows, { onGo, onWalked, onStep });
  };

  // Keyboard (scope 3), only while this lesson is on screen and no dialog is open.
  useLessonKeys(keysActive, {
    onArrow: add,
    onBackspace: removeLast,
    onEnter: () => {
      if (locked) return;
      if (solved) onNext();
      else go();
    },
  });

  const mood = solved ? 'happy' : walk.outcome ? 'sad' : 'neutral';

  return (
    <section
      ref={sectionRef}
      className="practice logic-practice"
      data-walking={walk.walking || undefined}
      data-solved={solved || undefined}
      data-arrows={maxArrows}
    >
      <PracticeHeader t={t} level={level} position={position} />
      <h2>{reviewing ? t.logicReviewTitle : t.logicQuestion}</h2>
      <div className="logic-play">
        <div className="logic-stage">
          {demo ? (
            <LogicDemo key={demoRun} t={t} reduced={reduced} onDone={onDemoDone} />
          ) : (
            <LogicBoard
              boardRef={boardRef}
              label={boardLabel(t, puzzle)}
              puzzle={puzzle}
              paws={walk.paws}
              bearAt={walk.bearAt}
              bumped={walk.bumped}
              snap={walk.snap}
              mood={mood}
              balloon={balloon}
              reduced={reduced}
            />
          )}
        </div>
        <ArrowPlan
          t={t}
          label={slotsLabel(t, arrows)}
          arrows={arrows}
          maxArrows={maxArrows}
          activeSlot={walk.activeSlot}
          removeDisabled={locked || solved || arrows.length === 0}
          onRemove={removeLast}
        />
        <ArrowPad t={t} disabled={locked || solved || arrows.length >= maxArrows} onArrow={add} />
        <FeedbackLine kind={feedback}>{walkMessage(t, feedback, walk.outcome)}</FeedbackLine>
        <div className="answer-actions logic-actions">
          {solved ? (
            <NextButton label={nextLabel} nextRef={nextRef} onNext={onNext} guard />
          ) : (
            <button
              type="button"
              className="primary answer-button logic-go"
              data-state={feedback === 'incorrect' ? 'incorrect' : 'neutral'}
              aria-disabled={locked || arrows.length === 0}
              onClick={(event: MouseEvent) => {
                if (!ignoreRepeatClick(event)) go();
              }}
            >
              <Icon name="play" />
              {t.go}
            </button>
          )}
          <ShowMeButton
            t={t}
            ariaDisabled={locked}
            onShowMe={() => {
              walk.backToStart(true);
              onShowMe();
            }}
          />
        </div>
      </div>
      <p id="logic-keys" className="sr-only">
        {t.logicKeys}
      </p>
    </section>
  );
}
