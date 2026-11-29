import { currentExercise, type Session } from '../session';
import type { useWordPlayer } from './wordPlayer';

/**
 * The control whose word sound is playing (for its playing highlight): the speaker, an English
 * listen word button, a Word search word (`index` in the grid's list), the Word search letters
 * button, or a word just found in the grid.
 */
export type PlaySource =
  | { kind: 'speaker' }
  | { kind: 'word'; word: string }
  | { kind: 'ws-word'; index: number }
  | { kind: 'ws-letters' }
  | { kind: 'found' };

/** After Next in an English lesson: the new word plays from this tap; the summary is quiet. */
export function playFollowing<E extends { target: string }>(
  following: Session<E>,
  words: ReturnType<typeof useWordPlayer>,
  setPlaySource: (source: PlaySource) => void,
) {
  const question = currentExercise(following);
  setPlaySource({ kind: 'speaker' });
  if (!following.done && question) void words.play(question.target);
  else words.stop();
}
