import type { RefObject } from 'react';
import { COURSE_MENU } from './courseMenus';
import type { EnglishLevel } from './english/levels';
import type { Copy } from './i18n';
import LevelMenu from './LevelMenu';
import type { Multiplier } from './progress/multipliers';

export { ENGLISH_LEVELS, type EnglishLevel } from './english/levels';

/**
 * English course home: levels and exercise count in the same menu layout as Mathematics.
 * Levels 1-2: listen and choose; level 3: listen and write.
 */
export default function EnglishHome({
  t,
  level,
  size,
  headingRef,
  nextMultiplier,
  onLevelChange,
  onSizeChange,
  onStart,
}: {
  t: Copy;
  level: EnglishLevel;
  size: number;
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** SCRUM-202: the next play's multiplier per level (signed in only). */
  nextMultiplier?: (shown: number) => Multiplier | null;
  onLevelChange: (level: EnglishLevel) => void;
  onSizeChange: (size: number) => void;
  onStart: () => void;
}) {
  return (
    <LevelMenu
      t={t}
      course="english"
      {...COURSE_MENU.english(t)}
      level={level}
      size={size}
      onLevelChange={onLevelChange}
      onSizeChange={onSizeChange}
      onStart={onStart}
      headingRef={headingRef}
      nextMultiplier={nextMultiplier}
    />
  );
}
