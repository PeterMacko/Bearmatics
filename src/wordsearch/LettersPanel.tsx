import { fill, type Copy } from '../i18n';
import SpeakerIcon from '../english/SpeakerIcon';
import { gridLetters } from './grid';

/**
 * Letters mode on screen: which word (its letters except on level 2, where it is only heard),
 * its speaker, the letters chosen so far and the letter buttons.
 */
export default function LettersPanel({
  t,
  level,
  target,
  total,
  targetWord,
  chosen,
  choices,
  playing,
  onPlay,
  onLetter,
}: {
  t: Copy;
  level: number;
  /** Index of the word to spell. */
  target: number;
  /** Words in the grid. */
  total: number;
  targetWord: string;
  chosen: string;
  choices: readonly string[];
  /** Its speaker is playing. */
  playing: boolean;
  onPlay: () => void;
  onLetter: (letter: string) => void;
}) {
  return (
    <div className="ws-letters">
      <p className="ws-letters-word">
        {fill(t.searchLettersWord, { n: target + 1, total })}
        {level !== 2 && <>: {gridLetters(targetWord)}</>}
      </p>
      <button
        type="button"
        className="ws-speaker"
        data-playing={playing || undefined}
        aria-label={t.playWord}
        onClick={onPlay}
      >
        <SpeakerIcon />
      </button>
      <p className="ws-letters-chosen" aria-live="polite">
        {t.searchLettersPrompt}{' '}
        {fill(t.searchLettersChosen, {
          letters: chosen ? [...chosen].join(', ') : t.searchLettersNone,
        })}
      </p>
      <div className="ws-letter-buttons" role="group" aria-label={t.searchLetterButtons}>
        {choices.map((letter) => (
          <button key={letter} type="button" className="ws-letter" onClick={() => onLetter(letter)}>
            {letter}
          </button>
        ))}
      </div>
    </div>
  );
}
