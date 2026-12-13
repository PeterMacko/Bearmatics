import type { MouseEvent, ReactElement } from 'react';

/**
 * One card of a menu card list (Home and the subject screens, SCRUM-403): picture, name, one
 * line and an arrow. The accessible name is the visible name; the line (and the tag's said
 * text) describes it. `id` gives the element ids (`<id>-title`, `<id>-detail`) and a class.
 */
export default function MenuCard({
  id,
  title,
  detail,
  Icon,
  tag,
  onClick,
}: {
  id: string;
  title: string;
  detail: string;
  Icon: () => ReactElement;
  /** A small tag after the name (a topic's ages "5–7"), hidden; `said` describes the card. */
  tag?: { shown: string; said: string };
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <li>
      <button
        type="button"
        className={`level-option course-option ${id}`}
        aria-labelledby={`${id}-title`}
        aria-describedby={tag ? `${id}-detail ${id}-tag` : `${id}-detail`}
        onClick={onClick}
      >
        <span className="course-icon">
          <Icon />
        </span>
        <span>
          <span id={`${id}-title`} className="level-title course-title">
            {title}
            {tag && (
              // In the title line, after the name (a hidden child is not part of the name).
              <span className="course-tag" aria-hidden="true">
                {tag.shown}
              </span>
            )}
          </span>
          <span id={`${id}-detail`} className="level-detail">
            {detail}
          </span>
          {tag && (
            <span id={`${id}-tag`} className="sr-only">
              {tag.said}
            </span>
          )}
        </span>
        <span className="course-arrow" aria-hidden="true">
          →
        </span>
      </button>
    </li>
  );
}
