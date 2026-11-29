import { useEffect, useMemo, useState } from 'react';
import { randomIndex, shuffled } from '../../shared/random';
import { gridLetters } from './grid';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * The letter buttons of the "letters in order" mode: the word's letters and two others, in random
 * order. Uses 2 `rng()` values for the two other letters, then one per position (`shuffled`).
 */
export function letterChoices(word: string, rng: () => number = Math.random): string[] {
  const letters = [...new Set(gridLetters(word))];
  const others = [...ALPHABET].filter((letter) => !letters.includes(letter));
  for (let i = 0; i < 2; i++) letters.push(others.splice(randomIndex(others.length, rng), 1)[0]);
  return shuffled(letters, rng);
}

/**
 * The screen-reader alternative "choose the letters in order" (SCRUM-241): the word to spell is
 * word `target` (-1 when all are found). The choices are drawn once per word (also while the
 * mode is off); a word spelled to the end counts as found, a wrong letter as a wrong try.
 */
export function useLettersMode({
  target,
  targetWord,
  solved,
  onWrongLetter,
  onFoundByLetters,
}: {
  target: number;
  targetWord: string;
  solved: boolean;
  onWrongLetter: () => void;
  onFoundByLetters: (index: number) => void;
}) {
  const [chosen, setChosen] = useState('');
  const choices = useMemo(() => (targetWord ? letterChoices(targetWord) : []), [targetWord]);
  // A new word clears the letters after the commit, as when this sat in WordSearchView (a reset
  // during render would drop that one commit; the linter checks this rule in hooks only).
  // oxlint-disable-next-line react/set-state-in-effect -- same timing as before the split
  useEffect(() => setChosen(''), [targetWord]);

  const chooseLetter = (letter: string) => {
    if (target === -1 || solved) return;
    const letters = gridLetters(targetWord);
    if (letters[chosen.length] !== letter) {
      onWrongLetter();
      return;
    }
    const next = chosen + letter;
    if (next.length === letters.length) {
      setChosen('');
      onFoundByLetters(target);
    } else setChosen(next);
  };

  return { chosen, choices, chooseLetter };
}
