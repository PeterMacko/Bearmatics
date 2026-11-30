// The English course as App runs it (SCRUM-335, Fable W3b f-up 1): its menu's level and count and
// its two games, listen and choose (levels 1-2) and listen and write (level 3). The two lesson
// hooks are called here in App's old order (listen focus and preload, then write focus).
import { useState } from 'react';
import { menuState } from '../courseMenus';
import type { PickStart } from '../lesson/types';
import type { EnglishLevel } from './levels';
import { useListenLesson, type ListenState } from './useListenLesson';
import { useWriteLesson, type WriteState } from './useWriteLesson';

export function useEnglishCourse(
  states: { listen: ListenState; write: WriteState },
  shared: Omit<Parameters<typeof useListenLesson>[1], 'onAgain'>,
) {
  const [level, setLevel] = useState<EnglishLevel>(1);
  const [size, setSize] = useState(10);
  /** The Start tap is the gesture that lets the first word play; `pick`: Bear picks (SCRUM-309). */
  const start = (pick?: PickStart<EnglishLevel>) => {
    const lessonLevel = pick ? pick.level : level;
    const lessonSize = pick ? pick.size : size;
    if (lessonLevel === 3) write.start(lessonSize, !!pick);
    else listen.start(lessonLevel, lessonSize, !!pick);
  };
  const listen = useListenLesson(states.listen, { ...shared, onAgain: start });
  const write = useWriteLesson(states.write, { ...shared, onAgain: start });
  const menu = menuState({ level, setLevel, size, setSize, start });
  return { listen, write, menu, start };
}
