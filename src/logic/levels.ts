import { LOGIC_LEVELS, type LogicLevel } from './bearPath';
import { PATTERN_LEVELS, type PatternLevel } from './patterns';
import { PEXESO_LEVELS, type PexesoLevel } from './pexeso';

/** A Logic engine level: bear path 1-2 (Honey hunt), patterns 3-5 (What comes next?), Pexeso 6-8 (Matching pairs; isPexesoLevel). */
export type LogicMenuLevel = LogicLevel | PatternLevel | PexesoLevel;

/** The Logic menu's levels, in menu order. */
export const LOGIC_MENU_LEVELS: readonly LogicMenuLevel[] = [
  ...LOGIC_LEVELS,
  ...PATTERN_LEVELS,
  ...PEXESO_LEVELS,
];

/** Levels 3-5: what comes next in the row. */
export const isPatternLevel = (level: number): level is PatternLevel =>
  (PATTERN_LEVELS as readonly number[]).includes(level);
