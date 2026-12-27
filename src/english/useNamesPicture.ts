import { useLayoutEffect, useRef } from 'react';
import { watchResize } from '../watchResize';

/** Upper limit of the picture: the bear's largest size on wide screens (`.bear-scene`). */
const MAX_PICTURE = 300;
/** Fallback for the shell's bottom padding on short landscape phones (compact-practice). */
const BOTTOM_ROOM = 8;

const px = (value: string) => parseFloat(value) || 0;

/**
 * SCRUM-399: sizes the Pokémon picture where CSS alone cannot (english.css sets `--names-fit`):
 * `side` = beside the name buttons on short landscape phones (as tall as the window leaves above
 * the feedback line and Check, as wide as its column); `column` = in the bear's column on wide
 * screens (as wide as the column, at most the bear's 300 px, never taller than the lesson beside
 * it, centred in the column: `--names-left`). Upright phones: CSS only (the bear's box). One pass from parts whose size does not depend
 * on the picture, so it never oscillates (set on the form: the i button beside the picture reads
 * them too, SCRUM-485); runs after useWordGrid (declared after it).
 */
export default function useNamesPicture(key: unknown, refit?: unknown) {
  const picture = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = picture.current;
    if (!el || typeof window === 'undefined') return;
    const fit = () => {
      const mode = getComputedStyle(el).getPropertyValue('--names-fit').trim();
      const form = el.closest('form');
      const workspace = el.closest('.workspace');
      if (!form || !workspace || (mode !== 'side' && mode !== 'column')) {
        form?.style.removeProperty('--names-picture');
        form?.style.removeProperty('--names-left');
        return;
      }
      let size: number;
      let overflow: (() => number) | null = null;
      if (mode === 'side') {
        // Column 1 of the lesson form: picture (row 1), feedback line (row 3), Check (row 4); the
        // name buttons span rows 1-4 of column 2. Measured from column 1's own parts, not from
        // where the grid puts them: a taller name column stretches the shared rows (and centres
        // the picture lower), and that overflow is not the picture's to fix (review M3).
        const column = px(getComputedStyle(form).gridTemplateColumns.split(' ')[0]);
        const formStyle = getComputedStyle(form);
        const formBox = form.getBoundingClientRect();
        const outer = (part: Element | null) => {
          if (!part) return 0;
          const s = getComputedStyle(part);
          return part.getBoundingClientRect().height + px(s.marginTop) + px(s.marginBottom);
        };
        // Everything under the picture's row down to the page's end: the row gaps, feedback
        // line, Check, the form's bottom padding and the workspace's and the shell's.
        const shell = workspace.parentElement;
        const shellRoom = shell ? px(getComputedStyle(shell).paddingBottom) : BOTTOM_ROOM;
        const below =
          px(formStyle.rowGap) * (formStyle.gridTemplateRows.split(' ').length - 1) +
          outer(form.querySelector(':scope > .feedback')) +
          outer(form.querySelector(':scope > .answer-actions')) +
          px(formStyle.paddingBottom) +
          px(formStyle.borderBottomWidth) +
          (workspace.getBoundingClientRect().bottom - formBox.bottom) +
          shellRoom;
        // The top of row 1 in page coordinates (a scrolled page must not give a larger picture).
        const top =
          formBox.top + window.scrollY + px(formStyle.borderTopWidth) + px(formStyle.paddingTop);
        const viewport = document.documentElement.clientHeight || window.innerHeight;
        size = Math.min(column, MAX_PICTURE, viewport - top - below - 0.5);
        // How far the page's end (in page coordinates, to the fraction) lies below the window.
        overflow = () =>
          workspace.getBoundingClientRect().bottom + window.scrollY + shellRoom - viewport;
      } else {
        // The bear's column of the workspace grid; beside it the lesson's header, heading, bear
        // and form at their content height (english.css aligns them to the start of their rows).
        const style = getComputedStyle(workspace);
        const column = px(style.gridTemplateColumns.split(' ')[0]);
        const parts = Array.from(
          workspace.querySelectorAll<HTMLElement>(
            ':scope > .companion, .names-practice .practice-header, .names-practice h2, .names-practice form',
          ),
        ).filter((part) => part.offsetHeight > 0);
        const lesson =
          parts.reduce((sum, part) => sum + part.offsetHeight, 0) +
          px(style.rowGap) * Math.max(0, parts.length - 1);
        size = Math.floor(Math.max(48, Math.min(column, MAX_PICTURE, lesson)));
        form.style.setProperty('--names-left', `${px(style.paddingLeft) + (column - size) / 2}px`);
      }
      const set = (value: number) =>
        form.style.setProperty('--names-picture', `${Math.max(48, Math.floor(value))}px`);
      set(size);
      if (overflow) {
        // Whatever still makes the page scroll (a taller name column stretching the shared rows,
        // fractions) comes off the picture, three corrections at most and only while they help:
        // when a smaller picture does not reduce the overflow (it comes from the name column or
        // elsewhere), the last one is undone (review M3).
        let over = overflow();
        for (let i = 0; i < 3 && over > 0; i++) {
          const previous = size;
          size -= Math.ceil(over);
          set(size);
          const now = overflow();
          if (!(now < over)) {
            size = previous;
            set(size);
            break;
          }
          over = now;
        }
      }
    };
    fit();
    return watchResize(fit, [el.closest('.workspace')], { frame: 'last' });
  }, [key, refit]);
  return picture;
}
