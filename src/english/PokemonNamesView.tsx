import type { RefObject } from 'react';
import type { Copy } from '../i18n';
import AnswerActions from '../lesson/AnswerActions';
import FeedbackLine from '../lesson/FeedbackLine';
import PracticeHeader from '../lesson/PracticeHeader';
import type { LessonStatus } from '../lesson/lessonText';
import { PokemonFace } from '../logic/PokemonArt';
import CharacterInfoButton from './CharacterInfoButton';
import type { PlaySource } from './playSource';
import { pokemonName, type NameQuestion } from './pokemonNames';
import useNamesPicture from './useNamesPicture';
import useWordGrid from './useWordGrid';

/**
 * SCRUM-399 Pokémon names (Memory topic; English engine levels 4-5): one large Pokémon picture, 2 or 4 name buttons
 * (one selectable at a time, each says its name) and Check. The picture's accessible name never
 * gives the answer away; feedback, Next, review and scoring follow the listen-and-choose rules.
 */
export default function PokemonNamesView({
  t,
  question,
  status: { position, reviewing, solved, feedback, nextLabel },
  choice,
  playing,
  playFailed,
  namesRef,
  nextRef,
  onRetryPlay,
  onChoose,
  onCheck,
  onNext,
}: {
  t: Copy;
  question: NameQuestion;
  status: LessonStatus;
  /** The chosen picture id ('' = none). */
  choice: string;
  /** The name button that started the sound; null when silent. */
  playing: PlaySource | null;
  playFailed: boolean;
  namesRef: RefObject<HTMLDivElement | null>;
  nextRef: RefObject<HTMLButtonElement | null>;
  onRetryPlay: () => void;
  onChoose: (id: string) => void;
  onCheck: () => void;
  onNext: () => void;
}) {
  const gridRef = useWordGrid(question, playFailed);
  const pictureRef = useNamesPicture(question, playFailed);
  return (
    <section className="practice english-practice names-practice">
      <PracticeHeader t={t} level={question.level} position={position} />
      <h2>{reviewing ? t.namesReviewTitle : t.namesTitle}</h2>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (solved) onNext();
          else onCheck();
        }}
      >
        <div
          ref={pictureRef}
          className="names-picture"
          role="img"
          aria-label={t.namesPicture}
          data-picture={question.target}
          onContextMenu={(event) => event.preventDefault()}
        >
          {/* A new image per Pokémon: a reused <img> keeps showing the previous Pokémon until the
              new file has loaded (SCRUM-399 review M1). */}
          <PokemonFace key={question.target} picture={question.target} />
        </div>
        {/* Beside the picture, not in it: a role="img" hides its children from screen readers. */}
        {solved && <CharacterInfoButton key={question.target} t={t} character={question.target} />}
        <div
          ref={(el) => {
            gridRef.current = el;
            namesRef.current = el;
          }}
          className="word-options name-options"
          data-count={question.options.length}
          role="group"
          aria-label={t.namesGroup}
        >
          {question.options.map((id) => {
            const selected = choice === id;
            const state = solved && id === question.target ? 'correct' : selected ? feedback : '';
            return (
              <button
                key={id}
                type="button"
                className="word-option"
                aria-pressed={selected}
                data-name={id}
                data-state={state || undefined}
                data-playing={playing?.kind === 'word' && playing.word === id}
                disabled={solved}
                onClick={() => onChoose(id)}
              >
                {pokemonName(id)}
              </button>
            );
          })}
        </div>
        <FeedbackLine
          kind={feedback}
          playError={playFailed ? { t, onRetry: onRetryPlay, message: t.nameFailed } : null}
        >
          {feedback === 'ready' ? '' : feedback === 'invalid' ? t.chooseName : t[feedback]}
        </FeedbackLine>
        <AnswerActions
          t={t}
          solved={solved}
          feedback={feedback}
          nextLabel={nextLabel}
          nextRef={nextRef}
          onNext={onNext}
        />
      </form>
    </section>
  );
}
