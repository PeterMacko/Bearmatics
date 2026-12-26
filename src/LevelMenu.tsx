import { useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';
import NameGroupChoice from './english/NameGroupChoice';
import { fill, type Copy } from './i18n';
import LevelAgePopup from './LevelAgePopup';
import CardSetChoice from './logic/CardSetChoice';
import { useCardSetSlot } from './logic/useCardSetSlot';
import MenuHeading from './MenuHeading';
import { levelTags } from './levelTags';
import type { Topic, TopicGame } from './menuTree';
import type { CourseMenu, MenuState } from './courseMenus';
import type { Multiplier } from './progress/multipliers';
import SizeChoice from './SizeChoice';
import { tooSoonAfter } from './tapGuard';

/**
 * Level menu of a topic (SCRUM-403; its levels come from its course's menu, src/topicMenus.ts):
 * level choice, exercise count and the start button. Radio names and the start button's `type`
 * differ per course (kept for tests and the DOM).
 */
export default function LevelMenu<L extends number>({
  t,
  topic,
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
  withCards,
  cardSets,
  withGroups,
  nameGroups,
  settleSince = null,
  settleStart = true,
}: CourseMenu<L> &
  MenuState<L> & {
    t: Copy;
    /** SCRUM-403: the topic whose levels these are (ages, signs). */
    topic: Topic;
    /** SCRUM-403: eyebrow = subject, title = topic, intro = the topic's line (topicMenu). */
    heading: { eyebrow: string; title: string; intro: string };
    headingRef: RefObject<HTMLHeadingElement | null>;
    /**
     * SCRUM-202: the multiplier the next play of a game gets, signed in only. A small sign shows
     * it (star x1.5, 1/2, 1/4; nothing at x1) with a screen-reader text.
     */
    nextMultiplier?: (game: TopicGame) => Multiplier | null;
    /**
     * SCRUM-408 (code review L2): when a tap on a topic card opened this menu, or (SCRUM-472) a
     * lesson was left to it. Taps within the settle time are that tap's rest (a double tap must
     * not choose the level row or character group, or press Start, now under the finger).
     * Keyboard activation (detail 0) always works.
     */
    settleSince?: number | null;
    /** Start waits for the settle time too (after a lesson it does not). */
    settleStart?: boolean;
  }) {
  // SCRUM-308 round 2: the open age popup (one at a time): its badge, text and opening time.
  const [popup, setPopup] = useState<{ anchor: HTMLElement; text: string; at: number } | null>(
    null,
  );
  const tooSoon = (event: { detail: number }) =>
    event.detail > 0 && settleSince != null && tooSoonAfter(settleSince);
  // The click a level row or a Characters tile ignored (its radio's change and the row's age
  // badge come from that click).
  const ignoredClick = useRef<Event | null>(null);
  // Before the radio's change and the badge (both come from this click; Chromium sends the second
  // click of a double click to the radio itself).
  const guardClick = (e: MouseEvent) => {
    ignoredClick.current = tooSoon(e) ? e.nativeEvent : null;
    if (ignoredClick.current) e.preventDefault();
  };
  const withoutCount = !!withoutSize?.(level);
  // SCRUM-390: Pexeso levels show the Cards choice where the count would be (same box);
  // SCRUM-413: Number trail levels have neither.
  const cardChoice = withoutCount && !!withCards?.(level) && cardSets;
  const controlsRef = useCardSetSlot(!!cardChoice);
  // The menu shows the set remembered on this device each time it opens: the course reads it
  // while the menu renders; closing the menu (or another course's menu taking its place) makes
  // the course forget the in-menu choice. `onClose` is stable.
  const closeCardSets = cardSets?.onClose;
  useEffect(() => closeCardSets, [closeCardSets]);
  // SCRUM-472: the same for the character group; its choice stands above the count.
  const groupChoice = !!withGroups?.(level) && nameGroups;
  const closeNameGroups = nameGroups?.onClose;
  useEffect(() => closeNameGroups, [closeNameGroups]);
  return (
    <section className={className}>
      <MenuHeading {...heading} headingRef={headingRef} />
      <fieldset className="level-options">
        <legend className="sr-only">{t.level}</legend>
        {levels.map(({ value, shown, title, detail }) => {
          // SCRUM-403: one topic's menu; ages and signs go by the tree's game.
          const game: TopicGame = { topic, shown };
          const next = nextMultiplier?.(game);
          const { ages, sign } = levelTags(game, next);
          return (
            <label
              className={`level-option level-${shown}`}
              key={value}
              onClickCapture={guardClick}
            >
              <input
                type="radio"
                name={levelName}
                value={value}
                checked={level === value}
                onChange={(e) => {
                  if (e.nativeEvent !== ignoredClick.current) onLevelChange(value);
                }}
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
                    if (e.nativeEvent === ignoredClick.current) return;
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
      <div className="menu-controls" ref={controlsRef}>
        {groupChoice && (
          <NameGroupChoice
            t={t}
            name="name-group"
            value={groupChoice.value}
            onChange={groupChoice.onChange}
            guard={{ capture: guardClick, ignored: (e) => e === ignoredClick.current }}
          />
        )}
        {/* SCRUM-324: levels without a count (Pexeso) keep the fieldset's room, invisible and
            out of reach, so the menu does not reflow and Start does not move when a level is
            chosen. SCRUM-390: the Cards choice is laid over that room. */}
        <SizeChoice
          t={t}
          name={sizeName}
          size={size}
          off={withoutSize?.(level)}
          onChange={onSizeChange}
        />
        {cardChoice && (
          <CardSetChoice
            t={t}
            name="pexeso-cards"
            value={cardChoice.value}
            compact
            onChange={cardChoice.onChange}
          />
        )}
        <button
          type={startType}
          className="primary start-button"
          onClick={(e) => {
            if (settleStart && tooSoon(e)) {
              e.preventDefault();
              return;
            }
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
