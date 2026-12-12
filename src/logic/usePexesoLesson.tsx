// SCRUM-324: Logic Levels 6-8 Pexeso, as App runs it (SCRUM-335 RF-01). Two hooks, because the
// shell needs the game's progress early (sounds, summary focus) while starting and tapping need
// the sound and run pieces that come later: usePexesoState sits where the state sat in App,
// usePexesoLesson where the board focus effect sat, so App's effect order is unchanged.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LessonKind, RunningLesson } from '../lesson/types';
import type { LessonRun } from '../lesson/useLessonRun';
import { fill, type Copy } from '../i18n';
import { readCardSet } from './cardSet';
import PexesoHelpDialog from './PexesoHelpDialog';
import PexesoView from './PexesoView';
import {
  asProgress,
  closeMiss,
  newGame,
  PEXESO_CLOSE_MS,
  PEXESO_PAIRS,
  tapCard,
  type PexesoGame,
  type PexesoLevel,
  type PexesoSet,
} from './pexeso';
import { preloadSetArt } from './PokemonArt';

/**
 * The game (engine state; `latest()` for tap handlers), the level shown, the 1.5 s close timer
 * of a miss and the help window; `running` is the game's progress for the shell (null: no game).
 */
export function usePexesoState() {
  const [game, setGameState] = useState<PexesoGame | null>(null);
  const gameRef = useRef<PexesoGame | null>(null);
  const [level, setLevel] = useState<PexesoLevel>(6);
  // SCRUM-390: the card set of the game on screen (fixed for the game and its Play again).
  const [cardSet, setCardSet] = useState<PexesoSet>('classic');
  const timer = useRef(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const helpRef = useRef<HTMLButtonElement>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // The summary heading takes focus without scrolling.
  const running = useMemo<RunningLesson | null>(
    () => game && { progress: asProgress(game), summaryFocus: { preventScroll: true } },
    [game],
  );
  const setGame = (next: PexesoGame | null) => {
    gameRef.current = next;
    setGameState(next);
  };
  /** The latest game: two taps in one batch (before a render) still see each other. */
  const latest = useCallback(() => gameRef.current, []);
  const clearTimer = () => {
    window.clearTimeout(timer.current);
    timer.current = 0;
  };
  /** A miss: its two cards close after 1.5 s (a tap closes them sooner). */
  const closeLater = () => {
    clearTimer();
    timer.current = window.setTimeout(() => {
      timer.current = 0;
      const current = gameRef.current;
      if (current) setGame(closeMiss(current));
    }, PEXESO_CLOSE_MS);
  };
  /** Leaving the lesson: no game, no timer, no help window. */
  const end = () => {
    clearTimer();
    setGame(null);
    setHelpOpen(false);
  };
  return {
    running,
    end,
    game,
    latest,
    setGame,
    clearTimer,
    closeLater,
    level,
    setLevel,
    cardSet,
    setCardSet,
    helpOpen,
    setHelpOpen,
    helpRef,
  };
}

export type PexesoState = ReturnType<typeof usePexesoState>;

export function usePexesoLesson(
  state: PexesoState,
  {
    t,
    signedIn,
    signedOut,
    blocking,
    lessonRun,
    play,
  }: {
    t: Copy;
    signedIn: boolean;
    /** Known to be signed out (not while the account loads). */
    signedOut: boolean;
    /** Settings or the leave question is open (no new window over it). */
    blocking: boolean;
    lessonRun: LessonRun;
    /** A game cue (useFeedbackAudio's; follows Mute). */
    play: (cue: 'flip') => void;
  },
) {
  const { game, latest, setGame, clearTimer, closeLater, level, setLevel } = state;
  const { cardSet, setCardSet } = state;
  const { helpOpen, setHelpOpen, helpRef } = state;
  const { activateSound, presentation, freshRun, beginRun, hideDemo } = lessonRun;
  const headingRef = useRef<HTMLHeadingElement>(null);
  /**
   * A new shuffled board of the card set `set` (SCRUM-390; without one: the set remembered on
   * this device); its lesson size is the pair count. The set never reaches the lesson's saving.
   */
  const start = (shown: PexesoLevel, bearPicks: boolean, set: PexesoSet = readCardSet()) => {
    const pairs = PEXESO_PAIRS[shown];
    clearTimer();
    freshRun();
    beginRun(pairs, { course: 'logic', level: shown }, bearPicks);
    hideDemo();
    setHelpOpen(false);
    setLevel(shown);
    setCardSet(set);
    const next = newGame(pairs, Math.random, set);
    // A set drawn from image files: its dealt pictures and back start loading now, so a card
    // does not show its picture late when it turns.
    preloadSetArt(set, next.cards);
    setGame(next);
  };
  const tap = (index: number) => {
    const before = latest();
    if (!before) return;
    void activateSound();
    const after = tapCard(before, index);
    if (after === before) return;
    if (before.closing) clearTimer();
    // A card turned face up (not only the close of a miss): the soft flip.
    const faceUp = (g: PexesoGame, closed: boolean) =>
      (closed ? 0 : g.open.length) + 2 * g.foundPairs;
    if (faceUp(after, false) > faceUp(before, before.closing)) play('flip');
    setGame(after);
    if (after.closing) closeLater();
  };
  // A new board (from the menu, Play again or Bear picks) is a new screen: it starts at the top
  // with focus on its heading.
  useEffect(() => {
    if (!latest()) return;
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [presentation, latest]);

  const kind: LessonKind | null =
    game && state.running
      ? {
          ...state.running,
          // A first card turned over is unsent work (the leave question).
          hasWork: game.open.length === 1,
          trail: t.logicTrail,
          eyebrow: t.logicTrail,
          // A miss waiting to close: the bear's kind "hmm" (lucky or forgotten alike).
          bear: game.closing ? { mood: 'thinking', reacting: true } : undefined,
          summaryLines: (
            <>
              <p className="completed-total">
                {fill(t.pexeso.summaryPairs, { pairs: game.foundPairs })}
              </p>
              <p className="first-try pexeso-turns">
                {fill(t.pexeso.summaryTurns, { turns: game.turns })}
              </p>
            </>
          ),
          timeCopy: { ...t.lessonTime, line: t.pexeso.timeLine, spoken: t.pexeso.timeSpoken },
          onAgain: () => start(level, false, cardSet),
          practice: () => (
            <PexesoView
              key={presentation}
              t={t}
              level={level}
              game={game}
              cardSet={cardSet}
              signedIn={signedIn}
              headingRef={headingRef}
              helpRef={helpRef}
              helpOpen={helpOpen}
              onTap={tap}
              onHelp={() => {
                if (!blocking) setHelpOpen(true);
              }}
            />
          ),
        }
      : null;

  /** The help window (App places it among its windows). */
  const help = helpOpen && game && (
    <PexesoHelpDialog
      t={t}
      cardSet={cardSet}
      signedIn={signedIn}
      signedOut={signedOut}
      helpRef={helpRef}
      onClose={() => setHelpOpen(false)}
    />
  );

  return { kind, start, help };
}
