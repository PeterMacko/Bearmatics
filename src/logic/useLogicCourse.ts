// The Logic course as App runs it (SCRUM-262; SCRUM-335, Fable W3b f-up 1): its menu's level and
// count, and the level picks the game: 1-2 the bear's path (SCRUM-289: 2 around the stones), 3-5
// picture patterns (SCRUM-299), 6-8 Pexeso, 9-12 Number trail (SCRUM-413). The lesson hooks are
// called here in App's old order (Pexeso board focus, then the bear path, then patterns), Number
// trail last.
import { useCallback, useState } from 'react';
import { FIRST_SIZE, menuState } from '../courseMenus';
import type { PickStart } from '../lesson/types';
import { readCardSet, writeCardSet } from './cardSet';
import { isPatternLevel, type LogicMenuLevel } from './levels';
import { isTrailLevel } from './numberTrail';
import { isPexesoLevel, type PexesoSet } from './pexeso';
import { useBearPathLesson, type BearPathState } from './useBearPathLesson';
import { usePatternLesson, type PatternState } from './usePatternLesson';
import { usePexesoLesson, type PexesoState } from './usePexesoLesson';
import { useTrailLesson, type TrailState } from './useTrailLesson';

export function useLogicCourse(
  states: {
    pexeso: PexesoState;
    bearPath: BearPathState;
    patterns: PatternState;
    trail: TrailState;
  },
  shared: Parameters<typeof usePexesoLesson>[1] &
    Omit<Parameters<typeof useBearPathLesson>[1], 'onAgain'>,
) {
  const [level, setLevel] = useState<LogicMenuLevel>(1);
  const [size, setSize] = useState<number>(FIRST_SIZE);
  // SCRUM-390: the Pexeso card set shown in the menu. SCRUM-386 review: a menu that opens shows
  // the set remembered on this device, read while it renders (no first frame with an older set);
  // while it is open it shows the child's choice, which is remembered at once. The game started
  // from the menu uses the shown set, also when the device refuses to remember it (then the menu
  // shows Classic again whenever it opens again). Leaving the menu forgets the in-menu choice.
  const [chosen, setChosen] = useState<PexesoSet | null>(null);
  const cardSet = chosen ?? readCardSet();
  const chooseCardSet = useCallback((set: PexesoSet) => {
    setChosen(set);
    writeCardSet(set);
  }, []);
  const closeCardSets = useCallback(() => setChosen(null), []);
  /** Each game starts its own lesson (the picture games with their demo); `pick`: Bear picks. */
  const start = (pick?: PickStart<LogicMenuLevel>) => {
    const lessonLevel = pick ? pick.level : level;
    const lessonSize = pick ? pick.size : size;
    // Bear picks has no Cards choice: its Pexeso plays the remembered set.
    if (isPexesoLevel(lessonLevel))
      pexeso.start(lessonLevel, !!pick, pick ? readCardSet() : cardSet);
    else if (isTrailLevel(lessonLevel)) trail.start(lessonLevel, !!pick);
    else if (isPatternLevel(lessonLevel)) patterns.start(lessonLevel, lessonSize, !!pick);
    else bearPath.start(lessonLevel, lessonSize, !!pick);
  };
  const pexeso = usePexesoLesson(states.pexeso, shared);
  const bearPath = useBearPathLesson(states.bearPath, { ...shared, onAgain: start });
  const patterns = usePatternLesson(states.patterns, { ...shared, onAgain: start });
  const trail = useTrailLesson(states.trail, { ...shared, onAgain: start });
  const menu = {
    ...menuState({ level, setLevel, size, setSize, start }),
    cardSets: { value: cardSet, onChange: chooseCardSet, onClose: closeCardSets },
  };
  return { pexeso, bearPath, patterns, trail, menu, start };
}
