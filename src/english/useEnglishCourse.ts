// The English course as App runs it (SCRUM-335, Fable W3b f-up 1): its menu's level and count and
// its games, listen and choose (levels 1-2), listen and write (level 3) and Pokémon names (levels
// 4-5, SCRUM-399). The lesson hooks are called here in App's old order (listen focus and
// preload, then write focus), then the names lesson.
import { useState } from 'react';
import { FIRST_SIZE, menuState } from '../courseMenus';
import type { PickStart } from '../lesson/types';
import type { EnglishLevel } from './levels';
import { useListenLesson, type ListenState } from './useListenLesson';
import { useNamesLesson, type NamesState } from './useNamesLesson';
import { useWriteLesson, type WriteState } from './useWriteLesson';

export function useEnglishCourse(
  states: { listen: ListenState; write: WriteState; names: NamesState },
  shared: Omit<Parameters<typeof useListenLesson>[1], 'onAgain'>,
) {
  const [level, setLevel] = useState<EnglishLevel>(1);
  const [size, setSize] = useState<number>(FIRST_SIZE);
  /** The Start tap is the gesture that lets the first word play; `pick`: Bear picks (SCRUM-309). */
  const start = (pick?: PickStart<EnglishLevel>) => {
    const lessonLevel = pick ? pick.level : level;
    const lessonSize = pick ? pick.size : size;
    if (lessonLevel === 3) write.start(lessonSize, !!pick);
    else if (lessonLevel === 4 || lessonLevel === 5) names.start(lessonLevel, lessonSize, !!pick);
    else listen.start(lessonLevel, lessonSize, !!pick);
  };
  const listen = useListenLesson(states.listen, { ...shared, onAgain: start });
  const write = useWriteLesson(states.write, { ...shared, onAgain: start });
  const names = useNamesLesson(states.names, { ...shared, onAgain: start });
  const menu = menuState({ level, setLevel, size, setSize, start });
  return { listen, write, names, menu, start };
}
