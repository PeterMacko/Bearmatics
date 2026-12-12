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
 * on the picture, so it never oscillates; runs after useWordGrid (declared after it).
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
        el.style.removeProperty('--names-picture');
        el.style.removeProperty('--names-left');
        return;
      }
      let size: number;
      if (mode === 'side') {
        // Column 1 of the lesson form: picture, (gap), feedback line, Check.
        const column = px(getComputedStyle(form).gridTemplateColumns.split(' ')[0]);
        // Everything under the picture down to the page's end: feedback line, Check and the
        // workspace's and the shell's bottom paddings (rows are content-sized: not the picture's).
        const shell = workspace.parentElement;
        const box = el.getBoundingClientRect();
        const end =
          workspace.getBoundingClientRect().bottom +
          (shell ? px(getComputedStyle(shell).paddingBottom) : BOTTOM_ROOM);
        const viewport = document.documentElement.clientHeight || window.innerHeight;
        size = Math.min(column, MAX_PICTURE, viewport - box.top - (end - box.bottom) - 0.5);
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
        el.style.setProperty('--names-left', `${px(style.paddingLeft) + (column - size) / 2}px`);
      }
      const set = (value: number) =>
        el.style.setProperty('--names-picture', `${Math.max(48, Math.floor(value))}px`);
      set(size);
      if (mode === 'side') {
        // Whatever still makes the page scroll (paddings below the lesson) comes off the picture,
        // which is the tallest part of its column here (fractional positions round up). Three
        // corrections at most.
        for (let i = 0; i < 3; i++) {
          const over =
            document.documentElement.scrollHeight - document.documentElement.clientHeight;
          if (!(over > 0.5)) break;
          size -= Math.ceil(over);
          set(size);
        }
      }
    };
    fit();
    return watchResize(fit, [el.closest('.workspace')], { frame: 'last' });
  }, [key, refit]);
  return picture;
}
