// The Logic course as App runs it (SCRUM-262; SCRUM-335, Fable W3b f-up 1): its menu's level and
// count, and the level picks the game: 1-2 the bear's path (SCRUM-289: 2 around the stones), 3-5
// picture patterns (SCRUM-299), 6-8 Pexeso. The three lesson hooks are called here in App's old
// order (Pexeso board focus, then the bear path, then patterns).
import { useState } from 'react';
import { menuState } from '../courseMenus';
import type { PickStart } from '../lesson/types';
import { isPatternLevel, type LogicMenuLevel } from './levels';
import { isPexesoLevel } from './pexeso';
import { useBearPathLesson, type BearPathState } from './useBearPathLesson';
import { usePatternLesson, type PatternState } from './usePatternLesson';
import { usePexesoLesson, type PexesoState } from './usePexesoLesson';

export function useLogicCourse(
  states: { pexeso: PexesoState; bearPath: BearPathState; patterns: PatternState },
  shared: Parameters<typeof usePexesoLesson>[1] &
    Omit<Parameters<typeof useBearPathLesson>[1], 'onAgain'>,
) {
  const [level, setLevel] = useState<LogicMenuLevel>(1);
  const [size, setSize] = useState(10);
  /** Each game starts its own lesson (the two picture games with their demo); `pick`: Bear picks. */
  const start = (pick?: PickStart<LogicMenuLevel>) => {
    const lessonLevel = pick ? pick.level : level;
    const lessonSize = pick ? pick.size : size;
    if (isPexesoLevel(lessonLevel)) pexeso.start(lessonLevel, !!pick);
    else if (isPatternLevel(lessonLevel)) patterns.start(lessonLevel, lessonSize, !!pick);
    else bearPath.start(lessonLevel, lessonSize, !!pick);
  };
  const pexeso = usePexesoLesson(states.pexeso, shared);
  const bearPath = useBearPathLesson(states.bearPath, { ...shared, onAgain: start });
  const patterns = usePatternLesson(states.patterns, { ...shared, onAgain: start });
  const menu = menuState({ level, setLevel, size, setSize, start });
  return { pexeso, bearPath, patterns, menu, start };
}
