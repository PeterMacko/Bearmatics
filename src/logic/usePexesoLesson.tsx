// SCRUM-324: Logic Levels 6-8 Pexeso, as App runs it (SCRUM-335 RF-01). Two hooks, because the
// shell needs the game's progress early (sounds, summary focus) while starting and tapping need
// the sound and run pieces that come later: usePexesoState sits where the state sat in App,
// usePexesoLesson where the board focus effect sat, so App's effect order is unchanged.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import HintDialog from '../HintDialog';
import type { Copy } from '../i18n';
import type { LessonKind, RunningLesson } from '../lesson/types';
import type { LessonRun } from '../lesson/useLessonRun';
import { fill } from '../i18n';
import { SCREEN_SETTLE_MS } from '../tapGuard';
import { PexesoBack, PexesoFace } from './PexesoArt';
import PexesoView from './PexesoView';
import {
  asSession,
  closeMiss,
  newGame,
  PEXESO_CLOSE_MS,
  PEXESO_PAIRS,
  tapCard,
  type PexesoGame,
  type PexesoLevel,
} from './pexeso';

/**
 * The game (engine state; `latest()` for tap handlers), the level shown, the 1.5 s close timer
 * of a miss and the help window; `running` is the game's progress for the shell (null: no game).
 */
export function usePexesoState() {
  const [game, setGameState] = useState<PexesoGame | null>(null);
  const gameRef = useRef<PexesoGame | null>(null);
  const [level, setLevel] = useState<PexesoLevel>(6);
  const timer = useRef(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const helpRef = useRef<HTMLButtonElement>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // The summary heading takes focus without scrolling.
  const running = useMemo<RunningLesson | null>(
    () => game && { progress: asSession(game), summaryFocus: { preventScroll: true } },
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
    settingsOpen,
    leaveOpen,
    lessonRun,
    playFlip,
  }: {
    t: Copy;
    signedIn: boolean;
    /** Known to be signed out (not while the account loads). */
    signedOut: boolean;
    settingsOpen: boolean;
    leaveOpen: boolean;
    lessonRun: LessonRun;
    playFlip: () => void;
  },
) {
  const { game, latest, setGame, clearTimer, closeLater, level, setLevel } = state;
  const { helpOpen, setHelpOpen, helpRef } = state;
  const { activateSound, presentation, freshRun, beginRun, hideDemo } = lessonRun;
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** A new shuffled board; its lesson size is the pair count. */
  const start = (shown: PexesoLevel, bearPicks: boolean) => {
    const pairs = PEXESO_PAIRS[shown];
    clearTimer();
    freshRun();
    beginRun(pairs, { course: 'logic', level: shown }, bearPicks);
    hideDemo();
    setHelpOpen(false);
    setLevel(shown);
    setGame(newGame(pairs, Math.random));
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
    if (faceUp(after, false) > faceUp(before, before.closing)) playFlip();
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
          onAgain: () => start(level, false),
          practice: () => (
            <PexesoView
              key={presentation}
              t={t}
              level={level}
              game={game}
              signedIn={signedIn}
              headingRef={headingRef}
              helpRef={helpRef}
              helpOpen={helpOpen}
              onTap={tap}
              onHelp={() => {
                if (!settingsOpen && !leaveOpen) setHelpOpen(true);
              }}
            />
          ),
        }
      : null;

  const helpDialog = helpOpen && game && (
    <HintDialog
      title={t.pexeso.helpTitle}
      closeLabel={t.closeHint}
      titleId="pexeso-help-title"
      closeOnShade
      settleMs={SCREEN_SETTLE_MS}
      onClose={() => setHelpOpen(false)}
      triggerRef={helpRef}
    >
      <div className="pexeso-help-picture" role="img" aria-label={t.pexeso.helpPicture}>
        <span className="pexeso-help-card">
          <PexesoFace picture="apple" />
        </span>
        <span className="pexeso-help-card">
          <PexesoFace picture="apple" />
        </span>
        <span className="pexeso-help-card pexeso-help-back">
          <PexesoBack />
        </span>
      </div>
      <p>{signedIn ? t.pexeso.helpText : t.pexeso.helpTextSignedOut}</p>
      {signedOut && <p className="pexeso-help-note">{t.points.signIn}</p>}
    </HintDialog>
  );

  return { kind, start, helpDialog };
}
