import { ONE_GAME_TOPICS, topicGame } from '../menuTree';
import { LOGIC_LEVELS, type LogicLevel } from './bearPath';
import { TRAIL_LEVELS, type TrailLevel } from './numberTrail';
import { PATTERN_LEVELS, type PatternLevel } from './patterns';
import { PEXESO_LEVELS, type PexesoLevel } from './pexeso';

/**
 * A Logic engine level: bear path 1-2 (Honey hunt), patterns 3-5 (What comes next?), Pexeso 6-8
 * (Matching pairs; isPexesoLevel), Number trail 9-12 (SCRUM-413; isTrailLevel).
 */
export type LogicMenuLevel = LogicLevel | PatternLevel | PexesoLevel | TrailLevel;

/** The Logic menu's levels, in menu order. */
export const LOGIC_MENU_LEVELS: readonly LogicMenuLevel[] = [
  ...LOGIC_LEVELS,
  ...PATTERN_LEVELS,
  ...PEXESO_LEVELS,
  ...TRAIL_LEVELS,
];

/** Levels 3-5: what comes next in the row. */
export const isPatternLevel = (level: number): level is PatternLevel =>
  (PATTERN_LEVELS as readonly number[]).includes(level);

/**
 * Levels with one game per lesson and no exercise count (Pexeso, Number trail): the Logic levels of
 * the menu tree's one-game topics (SCRUM-423: one rule, by topic).
 */
export const isOneGameLevel = (level: number) => {
  const game = topicGame('logic', level);
  return !!game && ONE_GAME_TOPICS.includes(game.topic);
};
