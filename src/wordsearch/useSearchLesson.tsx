// SCRUM-241: Word search as App runs it (SCRUM-335 RF-01). Two hooks, because the shell needs
// the lesson's progress early (sounds, summary focus) while starting and tapping need the sound,
// word player and run pieces that come later: useSearchState sits where the state sat in App,
// useSearchLesson where the word preload effect sat, so App's effect order is unchanged.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { Cell } from '../cell';
import type { PlaySource } from '../english/playSource';
import type { useWordPlayer } from '../english/wordPlayer';
import type { Copy } from '../i18n';
import type { LessonKind, PickStart, RunningLesson } from '../lesson/types';
import type { LessonRun } from '../lesson/useLessonRun';
import { menuState } from '../LevelMenu';
import { generateSearchLesson, type SearchLevel } from './grid';
import {
  asProgress,
  createSearchLesson,
  currentPuzzle,
  findWord,
  nextPuzzle,
  tapCell,
  wrongTry,
  type SearchLesson,
} from './lesson';
import WordSearchView from './WordSearchView';

/**
 * The menu's level and word count, and the lesson (its own state, see lesson.ts); `running` is
 * its progress for the bar, bear, leave question, summary and points (null: no lesson).
 */
export function useSearchState() {
  const [level, setLevel] = useState<SearchLevel>(1);
  const [size, setSize] = useState(10);
  const [lesson, setLessonState] = useState<SearchLesson | null>(null);
  // The latest lesson for tap handlers: two taps in one batch (before a render) still see each
  // other, so a quick first + last tap always counts as a pair.
  const lessonRef = useRef<SearchLesson | null>(null);
  const setLesson = (next: SearchLesson | null) => {
    lessonRef.current = next;
    setLessonState(next);
  };
  const latest = useCallback(() => lessonRef.current, []);
  // A pop and the word for a found word, nothing for a wrong pair (scope 3): the feedback does
  // not start the answer melodies; the completion fanfare stays.
  const running = useMemo<RunningLesson | null>(
    () => lesson && { progress: asProgress(lesson), sounds: 'fanfare-only' },
    [lesson],
  );
  /** Leaving the lesson. */
  const end = () => setLesson(null);
  return { running, end, level, setLevel, size, setSize, lesson, setLesson, latest };
}

export type SearchState = ReturnType<typeof useSearchState>;

export function useSearchLesson(
  state: SearchState,
  {
    t,
    words,
    playSource,
    setPlaySource,
    nextRef,
    lessonRun,
    play,
  }: {
    t: Copy;
    words: ReturnType<typeof useWordPlayer>;
    /** What started the current sound (App's, shared with English). */
    playSource: PlaySource | null;
    setPlaySource: (source: PlaySource) => void;
    nextRef: RefObject<HTMLButtonElement | null>;
    lessonRun: LessonRun;
    /** A game cue (useFeedbackAudio's; follows Mute). */
    play: (cue: 'pop') => void;
  },
) {
  const { level, setLevel, size, setSize, lesson, setLesson, latest } = state;
  const { activateSound, presentation, nextPresentation, freshRun, beginRun } = lessonRun;
  /** A lesson of 5/10/20 words = 1/2/4 new grids; `pick`: started by Bear picks (SCRUM-309). */
  const start = (pick?: PickStart<SearchLevel>) => {
    const lessonLevel = pick ? pick.level : level;
    const lessonSize = pick ? pick.size : size;
    freshRun();
    words.stop();
    beginRun(lessonSize, { course: 'wordsearch', level: lessonLevel }, !!pick);
    setLesson(createSearchLesson(lessonLevel, generateSearchLesson(lessonLevel, lessonSize)));
  };
  /** A found word: a pop (follows Mute) and the word itself (always), from the tap's gesture. */
  const after = (before: SearchLesson, next: SearchLesson) => {
    if (next === before) return;
    setLesson(next);
    if (next.event === before.event || next.event?.kind !== 'found') return;
    play('pop');
    setPlaySource({ kind: 'found' });
    void words.play(currentPuzzle(next).words[next.event.word].word);
  };
  const tap = (cell: Cell) => {
    const current = latest();
    if (!current) return;
    void activateSound();
    after(current, tapCell(current, cell));
  };
  const next = () => {
    const current = latest();
    if (!current) return;
    void activateSound();
    words.stop();
    nextPresentation();
    setLesson(nextPuzzle(current));
  };
  const puzzle = lesson && !lesson.done ? currentPuzzle(lesson) : null;
  useEffect(() => {
    if (puzzle) words.preload(puzzle.words.map((w) => w.word));
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- preload once per grid
  }, [puzzle]);

  const kind: LessonKind | null =
    lesson && state.running
      ? {
          ...state.running,
          // A first letter tapped is unsent work (the leave question).
          hasWork: !!lesson.selected,
          trail: t.searchTrail,
          eyebrow: t.searchTrail,
          finishedLabel: t.searchFinished,
          onAgain: start,
          practice: () =>
            puzzle && (
              <WordSearchView
                key={presentation}
                t={t}
                lesson={lesson}
                // "1 of 2" stays on one line where the position wraps beside the bear.
                position={`${t.searchPuzzle} ${lesson.index + 1}\u00a0${t.of}\u00a0${lesson.puzzles.length}`}
                playing={words.playing ? playSource : null}
                playFailed={words.failed}
                nextLabel={lesson.index === lesson.puzzles.length - 1 ? t.finish : t.searchNext}
                nextRef={nextRef}
                onTap={tap}
                onPlay={(index, source) => {
                  setPlaySource(source);
                  void words.play(puzzle.words[index].word);
                }}
                onFoundByLetters={(index) => {
                  const current = latest();
                  if (!current) return;
                  void activateSound();
                  after(current, findWord(current, index));
                }}
                onWrongLetter={() => {
                  const current = latest();
                  if (current) setLesson(wrongTry(current));
                }}
                onRetryPlay={() => void words.retry()}
                onNext={next}
              />
            ),
        }
      : null;

  return { kind, start, menu: menuState(level, setLevel, size, setSize, start) };
}
