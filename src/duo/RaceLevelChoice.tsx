// SCRUM-448: the race waiting room's level block. The creator chooses L1-L4 (a radio group: the
// one-player level names, which are the board sizes; arrow keys move the choice as radios do);
// everyone else sees the chosen level as one read-only line (not a disabled radio group) and
// hears "Level 3 chosen" when it changes.
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { fill, type Copy } from '../i18n';
import { TRAIL_LEVELS, type TrailLevel } from '../logic/numberTrail';
import { ignoreRepeatClick, tooSoonAfter, useAppearedAt } from '../tapGuard';

/** The level as the child counts it (engine 9-12 = L1-L4). */
export const shownLevel = (level: TrailLevel) => level - 8;

/**
 * SCRUM-449 (rv-app #7): a new choice this soon after the last one sent is ignored here (the
 * server ignores it too: TRAIL_LEVEL_GAP_MS in rooms/room.ts), so focus stays on the level that
 * will be checked.
 */
export const RACE_LEVEL_GAP_MS = 500;

/** "Level 3 · 6×6" (the read-only line and the creator's option names). */
export const levelLine = (t: Copy, level: TrailLevel) =>
  fill(t.duo.race.levelRead, { n: shownLevel(level), name: t.logicLevels[level] });

export default function RaceLevelChoice({
  t,
  level,
  creator,
  onLevel,
  shownAt,
}: {
  t: Copy;
  level: TrailLevel;
  /** Seat 1: the radio group; everyone else: the read-only line. */
  creator: boolean;
  onLevel: (level: TrailLevel) => void;
  /** Changes with every screen change (the repeat-tap guard's settle time restarts). */
  shownAt?: number;
}) {
  const r = t.duo.race;
  // The others hear the creator's change (never the first look, never a language change).
  const seen = useRef(level);
  const [news, setNews] = useState({ n: 0, text: '' });
  // SCRUM-449 (rv-app #3): the waiting room appears under the finger (Next game on the recap,
  // Start/Join): the rest of that tap must not choose a level. Keyboard (detail 0) passes.
  const appearedAt = useAppearedAt({ resetKey: shownAt });
  const ignoredClick = useRef<Event | null>(null);
  // SCRUM-449 (rv-app #7): the last choice sent (and when), until the server's level follows.
  const pending = useRef<{ level: TrailLevel; at: number } | null>(null);
  const groupRef = useRef<HTMLFieldSetElement>(null);
  const focusLevel = (l: TrailLevel) => {
    const group = groupRef.current;
    if (!group?.contains(document.activeElement)) return;
    group.querySelector<HTMLInputElement>(`input[value="${l}"]`)?.focus();
  };
  useEffect(() => {
    if (seen.current === level) return;
    seen.current = level;
    if (!creator)
      setNews((o) => ({ n: o.n + 1, text: fill(r.levelChosen, { n: shownLevel(level) }) }));
    // rv-app #7: the server's level came: focus goes with the checked radio.
    else focusLevel(level);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- per level change
  }, [level]);
  if (!creator)
    return (
      <div className="race-level race-level-read" data-level={level}>
        <p className="race-level-line">{levelLine(t, level)}</p>
        <p className="sr-only race-level-news" role="status" aria-live="polite">
          <span key={news.n}>{news.text}</span>
        </p>
      </div>
    );
  const choose = (l: TrailLevel) => {
    const now = performance.now();
    const last = pending.current;
    if (last && now - last.at < RACE_LEVEL_GAP_MS) {
      // Too soon after the last choice: ignored; focus back on the level that will be checked.
      focusLevel(last.level);
      return;
    }
    pending.current = { level: l, at: now };
    onLevel(l);
  };
  return (
    <fieldset ref={groupRef} className="session-options race-level race-levels" data-level={level}>
      <legend>{r.level}</legend>
      {TRAIL_LEVELS.map((l) => (
        <label
          key={l}
          className="race-level-option"
          onClickCapture={(e: MouseEvent) => {
            // Before the radio's change (it comes from this click; Chromium sends the second
            // click of a double click to the radio itself).
            const tooSoon = e.detail > 0 && tooSoonAfter(appearedAt.current);
            ignoredClick.current = ignoreRepeatClick(e, tooSoon) ? e.nativeEvent : null;
          }}
        >
          <input
            type="radio"
            name="race-level"
            value={l}
            checked={level === l}
            aria-label={levelLine(t, l)}
            onChange={(e) => {
              if (e.nativeEvent !== ignoredClick.current) choose(l);
            }}
          />
          <span aria-hidden="true">
            <span className="race-level-n">{fill(r.levelOption, { n: shownLevel(l) })}</span>
            <span className="race-level-name">{t.logicLevels[l]}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
