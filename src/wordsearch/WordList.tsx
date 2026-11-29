import { fill, type Copy } from '../i18n';
import SpeakerIcon from '../english/SpeakerIcon';
import type { PlaySource } from '../english/playSource';
import { gridLetters, type Puzzle } from './grid';

/**
 * The grid's words below it: each word as a button that says it (levels 1 and 3), or one speaker
 * per word whose letters appear struck through once found (level 2, `speakers`).
 */
export default function WordList({
  t,
  words,
  found,
  speakers,
  playing,
  onPlay,
}: {
  t: Copy;
  words: Puzzle['words'];
  found: readonly number[];
  speakers: boolean;
  playing: PlaySource | null;
  onPlay: (index: number, source: PlaySource) => void;
}) {
  return (
    <ul className={speakers ? 'ws-words ws-speakers' : 'ws-words'} aria-label={t.searchWordList}>
      {words.map(({ word }, i) => {
        const isFound = found.includes(i);
        const letters = gridLetters(word);
        return (
          <li key={word} data-found={isFound || undefined} data-word={i}>
            <button
              type="button"
              className={speakers ? 'ws-speaker' : 'ws-word'}
              data-playing={(playing?.kind === 'ws-word' && playing.index === i) || undefined}
              aria-label={
                speakers
                  ? isFound
                    ? fill(t.searchSpeakerFound, { n: i + 1, word: letters })
                    : fill(t.searchSpeaker, { n: i + 1 })
                  : isFound
                    ? fill(t.searchWordFound, { word: letters })
                    : undefined
              }
              onClick={() => onPlay(i, { kind: 'ws-word', index: i })}
            >
              {speakers ? <SpeakerIcon /> : isFound ? <s>{letters}</s> : letters}
            </button>
            {speakers && isFound && (
              <s className="ws-revealed" aria-hidden="true">
                {letters}
              </s>
            )}
          </li>
        );
      })}
    </ul>
  );
}
