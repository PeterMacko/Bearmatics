import { useState, type RefObject } from 'react';
import { fill, type Copy } from './i18n';
import LevelAgePopup from './LevelAgePopup';
import MenuHeading from './MenuHeading';
import { levelTags } from './levelTags';
import type { CourseMenu } from './courseMenus';
import type { Multiplier } from './progress/multipliers';
import SizeChoice from './SizeChoice';

/**
 * What a level menu shows and does besides its course's registry entry (each course's hook gives
 * one). `onLevelChange` is a method for the reason `withoutSize` is one (courseMenus.ts): App
 * holds every course's state as a `MenuState<number>`.
 */
export type MenuState<L extends number> = {
  level: L;
  size: number;
  onLevelChange(level: L): void;
  onSizeChange: (size: number) => void;
  onStart: () => void;
};

/** A course's menu state from its level and count states and its start. */
export const menuState = <L extends number>(
  level: L,
  onLevelChange: (level: L) => void,
  size: number,
  onSizeChange: (size: number) => void,
  onStart: () => void,
): MenuState<L> => ({ level, size, onLevelChange, onSizeChange, onStart });

/**
 * Level menu of a course: level choice, exercise count and the start button.
 * Radio names and the start button's `type` differ per course (kept for tests and the DOM).
 */
export default function LevelMenu<L extends number>({
  t,
  course,
  className = 'selection',
  heading,
  levels,
  level,
  size,
  levelName = 'level',
  sizeName = 'size',
  startLabel,
  startType,
  onLevelChange,
  onSizeChange,
  onStart,
  headingRef,
  nextMultiplier,
  withoutSize,
}: CourseMenu<L> &
  MenuState<L> & {
    t: Copy;
    headingRef: RefObject<HTMLHeadingElement | null>;
    /**
     * SCRUM-202: the multiplier the next play of a level (as shown) gets, signed in only. A small
     * sign shows it (star x1.5, 1/2, 1/4; nothing at x1) with a screen-reader text.
     */
    nextMultiplier?: (shown: number) => Multiplier | null;
  }) {
  // SCRUM-308 round 2: the open age popup (one at a time): its badge, text and opening time.
  const [popup, setPopup] = useState<{ anchor: HTMLElement; text: string; at: number } | null>(
    null,
  );
  return (
    <section className={className}>
      <MenuHeading {...heading} headingRef={headingRef} />
      <fieldset className="level-options">
        <legend className="sr-only">{t.level}</legend>
        {levels.map(({ value, shown, title, detail }) => {
          const next = nextMultiplier?.(shown);
          const { ages, sign } = levelTags(course, shown, next);
          return (
            <label className={`level-option level-${shown}`} key={value}>
              <input
                type="radio"
                name={levelName}
                value={value}
                checked={level === value}
                onChange={() => onLevelChange(value)}
              />
              <span className="level-number" aria-hidden="true">
                {shown}
                {sign && (
                  <span className={`next-play next-play-${sign}`} data-next-play={next}>
                    {t.points.nextPlaySign[sign]}
                  </span>
                )}
              </span>
              <span>
                <span className="level-title">
                  {t.level} {shown} · {title}
                </span>
                {detail !== undefined && <span className="level-detail">{detail}</span>}
                {ages && <span className="sr-only">{fill(t.levelAges, ages)}</span>}
                {sign && <span className="sr-only">{t.points.nextPlay[sign]}</span>}
              </span>
              {ages && (
                // A tap on the badge also chooses its level (the badge sits in the row's label).
                <span
                  className="level-age"
                  aria-hidden="true"
                  onClick={(e) => {
                    const anchor = e.currentTarget;
                    // Choose the row as a tap on it would, but focus its radio without scrolling:
                    // the label's own focus scrolls (Firefox at 200% text even jumps the page),
                    // which would carry the badge away from its popup.
                    e.preventDefault();
                    const radio = anchor.closest('label')?.querySelector('input');
                    radio?.focus({ preventScroll: true });
                    radio?.click();
                    const text = fill(t.levelAgesPopup, ages);
                    // A new `at` on every tap restarts the popup's closing time.
                    setPopup((open) => ({ anchor, text, at: (open?.at ?? 0) + 1 }));
                  }}
                >
                  {ages.from}–{ages.to}
                </span>
              )}
              <span className="selection-dot" aria-hidden="true" />
            </label>
          );
        })}
      </fieldset>
      <div className="menu-controls">
        {/* SCRUM-324: levels without a count (Pexeso) keep the fieldset's room, invisible and
            out of reach, so the menu does not reflow and Start does not move when a level is
            chosen. */}
        <SizeChoice
          t={t}
          name={sizeName}
          size={size}
          off={withoutSize?.(level)}
          onChange={onSizeChange}
        />
        <button
          type={startType}
          className="primary start-button"
          onClick={() => {
            setPopup(null);
            onStart();
          }}
        >
          {startLabel}
          <span aria-hidden="true"> →</span>
        </button>
      </div>
      {popup && (
        <LevelAgePopup
          anchor={popup.anchor}
          text={popup.text}
          openedAt={popup.at}
          onClose={() => setPopup(null)}
        />
      )}
    </section>
  );
}
