import { ageRange } from './levelAges';
import { multiplierName, type Multiplier, type PointsCourse } from './progress/multipliers';

/**
 * The two small tags of a level in the menus and on Bear picks' next game: its suggested ages
 * (SCRUM-308, none when the table has no row) and the next play's table multiplier sign
 * (SCRUM-202: star x1.5, 1/2, 1/4; none at x1 or when unknown).
 */
export function levelTags(
  course: PointsCourse,
  shown: number,
  next: Multiplier | null | undefined,
) {
  return {
    ages: ageRange(course, shown),
    sign: next && next !== 1 ? multiplierName(next) : null,
  };
}
