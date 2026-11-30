import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { Cell } from '../cell';
import type { Copy } from '../i18n';
import FeedbackLine from '../lesson/FeedbackLine';
import NextButton from '../lesson/NextButton';
import PracticeHeader from '../lesson/PracticeHeader';
import type { PlaySource } from '../english/playSource';
import { currentPuzzle, puzzleSolved, searchMessage, type SearchLesson } from './lesson';
import LettersPanel from './LettersPanel';
import SearchGrid from './SearchGrid';
import { useLetterSpelling } from './useLetterSpelling';
import useSearchFit from './useSearchFit';
import WordList from './WordList';

/** How long a wrong pair flashes before it clears (scope 3: a soft flash). Exported for
 *  styles/animationTimes.test.tsx only. */
export const FLASH_MS = 650;

/**
 * Word search lesson (SCRUM-241): the 6 x 6 letter grid and, below it, the words (levels 1 and
 * 3) or one speaker per word (level 2, the word appears struck through once found). Tap the
 * first letter, then the last letter of a word. The parent owns the lesson state and the sounds;
 * this view owns the keyboard focus in the grid, the wrong-pair flash and the screen-reader
 * alternative "choose the letters in order". Mount it with a new `key` per grid.
 */
export default function WordSearchView({
  t,
  lesson,
  position,
  playing,
  playFailed,
  nextLabel,
  nextRef,
  onTap,
  onPlay,
  onFoundByLetters,
  onWrongLetter,
  onRetryPlay,
  onNext,
}: {
  t: Copy;
  lesson: SearchLesson;
  position: string;
  /** The control whose sound is playing (a word of the list, the letters button), or null. */
  playing: PlaySource | null;
  playFailed: boolean;
  nextLabel: string;
  nextRef: RefObject<HTMLButtonElement | null>;
  onTap: (cell: Cell) => void;
  /** Play word `index` of the grid; `source` names the control (for its playing highlight). */
  onPlay: (index: number, source: PlaySource) => void;
  onFoundByLetters: (index: number) => void;
  onWrongLetter: () => void;
  onRetryPlay: () => void;
  onNext: () => void;
}) {
  const puzzle = currentPuzzle(lesson);
  const { level, found, selected, event } = lesson;
  const solved = puzzleSolved(lesson);
  const [flash, setFlash] = useState<readonly Cell[]>([]);
  const [lettersMode, setLettersMode] = useState(false);
  const cellRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // Next leaves its place (side column / top-right corner) when it does not fit there; the
  // choice holds for this label only, so a language change checks the new label in place.
  const [belowFor, setBelowFor] = useState<string | null>(null);
  const nextBelow = solved && belowFor === nextLabel;
  const sectionRef = useSearchFit(
    [lesson.index, found.length, lettersMode, solved, playFailed, nextLabel],
    solved
      ? { below: nextBelow, setBelow: (below) => setBelowFor(below ? nextLabel : null) }
      : undefined,
  );
  // Moving Next mounts a new button: it keeps the focus the old one had and is shown.
  useLayoutEffect(() => {
    if (solved && (document.activeElement === document.body || !document.activeElement))
      nextRef.current?.focus({ preventScroll: true });
    if (solved) nextRef.current?.scrollIntoView?.({ block: 'nearest' });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- when Next moves only
  }, [nextBelow]);

  // A wrong pair flashes softly, then clears (the selection is already cleared).
  const wrongSeq = event?.kind === 'wrong' ? event.seq : 0;
  useEffect(() => {
    if (!wrongSeq || event?.kind !== 'wrong') return;
    setFlash(event.cells);
    const timer = window.setTimeout(() => setFlash([]), FLASH_MS);
    return () => window.clearTimeout(timer);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once per wrong try
  }, [wrongSeq]);

  // The first grid of a lesson and each new grid: focus the grid (its roving cell); solved: Next,
  // and with very large text the page scrolls just enough to show it.
  useEffect(() => {
    if (solved) {
      nextRef.current?.focus({ preventScroll: true });
      nextRef.current?.scrollIntoView?.({ block: 'nearest' });
    } else if (!lettersMode) cellRefs.current[0]?.focus({ preventScroll: true });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- on mount and when solved only
  }, [solved]);

  // Letters mode: the next word to spell is the first one not found yet.
  const target = puzzle.words.findIndex((_, i) => !found.includes(i));
  const targetWord = target === -1 ? '' : puzzle.words[target].word;
  const letters = useLetterSpelling({
    target,
    targetWord,
    solved,
    onWrongLetter,
    onFoundByLetters,
  });

  const feedbackKind = solved || event?.kind === 'found' ? 'correct' : 'ready';

  const nextActions = (
    <div className={`answer-actions ws-actions${nextBelow ? ' ws-actions-below' : ''}`}>
      <NextButton label={nextLabel} nextRef={nextRef} onNext={onNext} guard />
    </div>
  );

  return (
    <section
      ref={sectionRef}
      className="practice wordsearch-practice"
      data-level={level}
      data-solved={solved || undefined}
      data-next-below={nextBelow || undefined}
    >
      <PracticeHeader t={t} level={level} position={position} />
      <h2>{t.searchTitles[level]}</h2>
      <div className="ws-play">
        <div className="ws-stage">
          <SearchGrid
            t={t}
            puzzle={puzzle}
            found={found}
            selected={selected}
            flash={flash}
            cellRefs={cellRefs}
            onTap={onTap}
          />
        </div>
        <div className="ws-side">
          <button
            type="button"
            className="ws-letters-toggle"
            aria-pressed={lettersMode}
            data-on={lettersMode || undefined}
            onClick={() => setLettersMode((on) => !on)}
          >
            {t.searchLettersMode}
          </button>
          {lettersMode && target !== -1 && (
            <LettersPanel
              t={t}
              showWord={level !== 2}
              target={target}
              total={puzzle.words.length}
              targetWord={targetWord}
              chosen={letters.chosen}
              choices={letters.choices}
              playing={playing?.kind === 'ws-letters'}
              onPlay={() => onPlay(target, { kind: 'ws-letters' })}
              onLetter={letters.chooseLetter}
            />
          )}
          <WordList
            t={t}
            words={puzzle.words}
            found={found}
            speakers={level === 2}
            playing={playing}
            onPlay={onPlay}
          />
          <FeedbackLine
            kind={feedbackKind}
            playError={playFailed ? { t, onRetry: onRetryPlay } : null}
          >
            {searchMessage(t, lesson)}
          </FeedbackLine>
          {solved && !nextBelow && nextActions}
        </div>
      </div>
      {nextBelow && nextActions}
      <p id="ws-keys" className="sr-only">
        {t.searchKeys}
      </p>
    </section>
  );
}
