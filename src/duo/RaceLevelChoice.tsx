// SCRUM-448: the race waiting room's level block. The creator chooses L1-L4 (a radio group: the
// one-player level names, which are the board sizes; arrow keys move the choice as radios do);
// everyone else sees the chosen level as one read-only line (not a disabled radio group) and
// hears "Level 3 chosen" when it changes.
import { useEffect, useRef, useState } from 'react';
import { fill, type Copy } from '../i18n';
import { TRAIL_LEVELS, type TrailLevel } from '../logic/numberTrail';

/** The level as the child counts it (engine 9-12 = L1-L4). */
export const shownLevel = (level: TrailLevel) => level - 8;

/** "Level 3 · 6×6" (the read-only line and the creator's option names). */
export const levelLine = (t: Copy, level: TrailLevel) =>
  fill(t.duo.race.levelRead, { n: shownLevel(level), name: t.logicLevels[level] });

export default function RaceLevelChoice({
  t,
  level,
  creator,
  onLevel,
}: {
  t: Copy;
  level: TrailLevel;
  /** Seat 1: the radio group; everyone else: the read-only line. */
  creator: boolean;
  onLevel: (level: TrailLevel) => void;
}) {
  const r = t.duo.race;
  // The others hear the creator's change (never the first look, never a language change).
  const seen = useRef(level);
  const [news, setNews] = useState({ n: 0, text: '' });
  useEffect(() => {
    if (seen.current === level) return;
    seen.current = level;
    if (!creator)
      setNews((o) => ({ n: o.n + 1, text: fill(r.levelChosen, { n: shownLevel(level) }) }));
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
  return (
    <fieldset className="session-options race-level race-levels" data-level={level}>
      <legend>{r.level}</legend>
      {TRAIL_LEVELS.map((l) => (
        <label key={l} className="race-level-option">
          <input
            type="radio"
            name="race-level"
            value={l}
            checked={level === l}
            aria-label={levelLine(t, l)}
            onChange={() => onLevel(l)}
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
