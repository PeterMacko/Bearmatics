// SCRUM-309 "Bear picks a game" as App runs it (SCRUM-335 RF-01 part 2): random games that suit
// the child's age, one after another. One hook without an effect, called early (the shell needs
// the mode's screen for the menu layout and the screen-change focus effect); its three inputs run
// on taps only, so they may use App's later games.
import { useRef, useState } from 'react';
import { pickAnother, pickGame, type Game } from './picker';
import type { SessionSize } from '../../shared/lessonSizes';
import { readBearPicks, writeBearPicks } from './storage';

export function useBearPicks({
  onScreenChange,
  endPractice,
  startGame,
}: {
  /** A new screen: its heading takes focus (App's screen-change effect). */
  onScreenChange: () => void;
  /** Both ways out of a lesson (App). */
  endPractice: () => void;
  /** Starts the game's lesson from this tap (the English word plays from it, as from Start). */
  startGame: (game: Game, size: SessionSize) => void;
}) {
  // The mode's screen (age or next game) with the game shown and when the screen appeared
  // (double-tap guard).
  const [pick, setPick] = useState<{
    screen: 'age' | 'next';
    game: Game | null;
    shownAt: number;
  } | null>(null);
  // The child's age and exercise count (device storage).
  const [age, setAge] = useState<number | null>(null);
  const [size, setSize] = useState<SessionSize>(5);
  /** The game of the lesson running in the mode. */
  const [game, setGame] = useState<Game | null>(null);
  // When Stop led to the course choice (QA321-01: the rest of its double tap must not open the
  // course card that sits where Stop was).
  const [settleAt, setSettleAt] = useState<number | null>(null);
  /** Leaving a lesson or its summary ends the mode (Next game opens it again right after). */
  const end = () => {
    setPick(null);
    setGame(null);
  };
  /** The course choice shows now: the rest of a double tap must not open the card under it. */
  const settle = () => setSettleAt(performance.now());
  const last = useRef<Game | null>(null);
  const show = (screen: 'age' | 'next', game: Game | null) => {
    onScreenChange();
    setPick({ screen, game, shownAt: performance.now() });
  };
  const open = () => {
    // A fresh run: the age and count from the device (blocked storage: ask, start at 5).
    const stored = readBearPicks();
    setAge(stored.age);
    setSize(stored.size);
    last.current = null;
    if (stored.age === null) show('age', null);
    else show('next', pickGame(stored.age, [], Math.random));
  };
  const changeAge = () => show('age', null);
  const chooseAge = (chosen: number) => {
    setAge(chosen);
    writeBearPicks({ age: chosen, size });
    show('next', pickGame(chosen, [last.current], Math.random));
  };
  const chooseSize = (n: SessionSize) => {
    setSize(n);
    writeBearPicks({ age, size: n });
  };
  const another = () => {
    if (!pick?.game || age === null) return;
    // Same screen (no new heading focus), but a new game under the finger: the guard time
    // restarts, so a double tap picks once in every engine (QA321-04) and cannot start Play.
    setPick({
      ...pick,
      game: pickAnother(age, pick.game, last.current, Math.random),
      shownAt: performance.now(),
    });
  };
  const stop = () => {
    onScreenChange();
    setPick(null);
    settle();
  };
  /** Summary "Stop" in the mode: the course choice, guarded like Stop on the next-game screen. */
  const stopSummary = () => {
    endPractice();
    settle();
  };
  const play = () => {
    const chosen = pick?.game;
    if (!chosen) return;
    setPick(null);
    setGame(chosen);
    startGame(chosen, size);
  };
  /** Summary "Next game": the finished game is the last one and stays out of the next pick. */
  const nextGame = () => {
    const finished = game;
    endPractice();
    last.current = finished;
    if (age === null) show('age', null);
    else show('next', pickGame(age, [finished], Math.random));
  };
  // What the screens read, then the actions.
  return {
    pick,
    age,
    size,
    game,
    settleAt,
    end,
    settle,
    open,
    changeAge,
    chooseAge,
    chooseSize,
    another,
    stop,
    stopSummary,
    play,
    nextGame,
  };
}
