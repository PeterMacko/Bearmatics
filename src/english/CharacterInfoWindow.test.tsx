// SCRUM-485: the i button and the character info window, through the whole app and as components.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import App from '../App';
import HintDialog from '../HintDialog';
import { copy, type Language } from '../i18n';
import type { PokemonPicture } from '../logic/pexeso';
import { openTopic } from '../testing/openMathematics';
import { button } from '../testing/ui';
import { releaseStrayTaps } from '../useShadeClose';
import CharacterInfoButton from './CharacterInfoButton';
import CharacterInfoWindow from './CharacterInfoWindow';
import { pokemonName } from './pokemonNames';

let now = 0;
/** Lets the double-tap guards' settle time pass. */
const settle = () => (now += 700);

beforeEach(() => {
  now = 10_000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => {
  releaseStrayTaps();
  vi.restoreAllMocks();
});

const nameButtons = () => [...document.querySelectorAll<HTMLButtonElement>('.name-options button')];
const picture = () => document.querySelector<HTMLElement>('.names-picture')!;
const target = () => picture().dataset.picture as PokemonPicture;
const info = () => document.querySelector<HTMLButtonElement>('.names-info');
const dialog = () => screen.queryByRole('dialog');
const next = () => button(/Next name|Review tricky ones|See how you did/);
const tap = (el: Element, detail = 1) => act(async () => void fireEvent.click(el, { detail }));

async function startNames() {
  render(<App />);
  openTopic('pokemon-names', 'en');
  fireEvent.click(screen.getByRole('radio', { name: '5 exercises' }));
  await act(async () => fireEvent.click(button(/Let’s listen/)));
}
async function answer(id: string) {
  await act(async () => fireEvent.click(nameButtons().find((b) => b.dataset.name === id)!));
  await act(async () => fireEvent.click(button('Check answer')));
}
const wrongName = () => nameButtons().find((b) => b.dataset.name !== target())!.dataset.name!;

describe('the i button in a lesson', () => {
  test('only after the right answer, in the first pass and in the review', async () => {
    await startNames();
    const missed = target();
    expect(info()).toBeNull();
    await act(async () => fireEvent.click(nameButtons()[0]));
    expect(info()).toBeNull();
    await answer(wrongName());
    expect(info()).toBeNull();
    for (let i = 1; i <= 5; i++) {
      await answer(target());
      expect(info()).toHaveAccessibleName(`About ${pokemonName(target())}`);
      await act(async () => fireEvent.click(next()));
      expect(info()).toBeNull();
    }
    // The review.
    expect(target()).toBe(missed);
    await answer(wrongName());
    expect(info()).toBeNull();
    await answer(missed);
    expect(info()).toHaveAccessibleName(`About ${pokemonName(missed)}`);
  });

  test('a sibling of the picture (a role="img" hides its children); Next keeps the focus', async () => {
    await startNames();
    await answer(target());
    expect(info()!.previousElementSibling).toBe(picture());
    expect(picture().contains(info())).toBe(false);
    expect(info()).toHaveAttribute('type', 'button');
    expect(next()).toHaveFocus();
  });

  test('a tap opens the window; it neither answers nor moves on; × closes it, focus returns, Next goes on', async () => {
    await startNames();
    const shown = target();
    await answer(shown);
    settle();
    await tap(info()!);
    expect(dialog()).toHaveAccessibleName(pokemonName(shown));
    expect(screen.getByText('Name 1 of 5')).toBeInTheDocument();
    expect(target()).toBe(shown);
    expect(button('Close')).toHaveFocus();
    settle();
    await tap(button('Close'));
    expect(dialog()).toBeNull();
    expect(info()).toHaveFocus();
    expect(screen.getByText('Name 1 of 5')).toBeInTheDocument();
    await act(async () => fireEvent.click(next()));
    expect(screen.getByText('Name 2 of 5')).toBeInTheDocument();
    expect(dialog()).toBeNull();
  });

  test('the rest of the tap on Check does not open it: 600 ms, and never on a second click', async () => {
    await startNames();
    await answer(target());
    now += 599;
    await tap(info()!);
    expect(dialog()).toBeNull();
    now += 1;
    await tap(info()!, 2);
    expect(dialog()).toBeNull();
    await tap(info()!);
    expect(dialog()).not.toBeNull();
  });

  test('a keyboard press (click detail 0) opens it at once', async () => {
    await startNames();
    await answer(target());
    await tap(info()!, 0);
    expect(dialog()).not.toBeNull();
  });

  /** A solved question with its window open. */
  async function openInLesson() {
    await startNames();
    const shown = target();
    await answer(shown);
    settle();
    await tap(info()!);
    expect(dialog()).toHaveAccessibleName(pokemonName(shown));
    return shown;
  }

  test('Next while it is open: no window and no i button on the next question; it opens again there', async () => {
    const shown = await openInLesson();
    await act(async () => void fireEvent.submit(picture().closest('form')!));
    expect(screen.getByText('Name 2 of 5')).toBeInTheDocument();
    expect(target()).not.toBe(shown);
    expect(dialog()).toBeNull();
    expect(info()).toBeNull();
    // The next right answer starts with its window closed.
    await answer(target());
    expect(info()).not.toBeNull();
    expect(dialog()).toBeNull();
    settle();
    await tap(info()!);
    expect(dialog()).toHaveAccessibleName(pokemonName(target()));
  });

  test('leaving the lesson while it is open: no window stays on the menu', async () => {
    await openInLesson();
    await act(async () => void fireEvent.click(button('Choose level')));
    const leave = document.querySelector<HTMLElement>('.leave-dialog')!;
    await act(
      async () =>
        void fireEvent.click(within(leave).getByRole('button', { name: 'Choose a new trail' })),
    );
    expect(picture()).toBeNull();
    expect(button(/Let’s listen/)).toBeInTheDocument();
    expect(dialog()).toBeNull();
    expect(info()).toBeNull();
  });
});

describe('closing', () => {
  async function open() {
    const onClick = vi.fn();
    render(
      <form onSubmit={onClick}>
        <CharacterInfoButton t={copy.en} character="pikachu" />
      </form>,
    );
    settle();
    await tap(button('About Pikachu'));
    expect(dialog()).not.toBeNull();
    // Outside the form, so the lesson's form and heading rules do not reach it.
    expect(document.querySelector('form')!.contains(dialog())).toBe(false);
    return onClick;
  }
  const shadeTap = async () => {
    const shade = document.querySelector('.modal-backdrop')!;
    await act(async () => {
      fireEvent.pointerDown(shade);
      fireEvent.pointerUp(shade);
      fireEvent.click(shade, { detail: 1 });
    });
  };

  test('Esc', async () => {
    const submitted = await open();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(dialog()).toBeNull();
    expect(button('About Pikachu')).toHaveFocus();
    expect(submitted).not.toHaveBeenCalled();
  });

  test('a tap outside, but not the second tap of the opening double tap', async () => {
    await open();
    await shadeTap();
    expect(dialog()).not.toBeNull();
    await tap(button('Close'));
    expect(dialog()).not.toBeNull();
    settle();
    await shadeTap();
    expect(dialog()).toBeNull();
    expect(button('About Pikachu')).toHaveFocus();
  });

  test('a language change turns the open window to the new language', async () => {
    const { rerender } = render(<CharacterInfoButton t={copy.en} character="snorlax" />);
    settle();
    await tap(button('About Snorlax'));
    expect(dialog()).toHaveTextContent('Strengths');
    rerender(<CharacterInfoButton t={copy.sk} character="snorlax" />);
    expect(dialog()).toHaveTextContent('Sily');
    expect(dialog()).not.toHaveTextContent('Strengths');
    expect(button('Zavrieť')).toBeInTheDocument();
    settle();
    await tap(button('Zavrieť'));
    expect(button('Info: Snorlax')).toHaveFocus();
  });
});

describe('what the window says', () => {
  function show(character: PokemonPicture, language: Language = 'en') {
    const { unmount } = render(
      <CharacterInfoWindow
        t={copy[language]}
        character={character}
        triggerRef={{ current: null }}
        onClose={() => {}}
      />,
    );
    const el = screen.getByRole('dialog');
    /** What a screen reader gets: everything but the aria-hidden drawings. */
    const heard = el.cloneNode(true) as HTMLElement;
    for (const hidden of heard.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
    const items = [...heard.querySelectorAll('.character-stats li')].map((li) => li.textContent);
    const types = within(el)
      .getAllByRole('listitem')
      .filter((li) => li.closest('.character-types'))
      .map((li) => li.textContent);
    return { el, items, types, text: heard.textContent!.replace(/\s+/g, ' '), unmount };
  }

  test('English, for screen readers: type, each strength, heights, weight', () => {
    const { el, items, types, text } = show('pikachu');
    expect(types).toEqual(['Electric']);
    expect(items).toEqual([
      'Health 1 of 5, 35',
      'Power 2 of 5, 55',
      'Defence 2 of 5, 40',
      'Speed 4 of 5, 90',
    ]);
    expect(text).toContain('Pikachu: 40 cm. A child: 120 cm.');
    expect(text).toContain('6 kg · lighter than you (a child ≈ 25 kg)');
    // The picture is decorative: its name is the title.
    expect(within(el).queryAllByRole('img')).toEqual([]);
  });

  test('Slovak', () => {
    const { items, types, text } = show('gyarados', 'sk');
    expect(types).toEqual(['Vodný', 'Lietajúci']);
    expect(items).toEqual([
      'Zdravie 4 z 5, 95',
      'Sila 5 z 5, 125',
      'Obrana 3 z 5, 79',
      'Rýchlosť 4 z 5, 81',
    ]);
    expect(text).toContain('Gyarados: 650 cm. Dieťa: 120 cm.');
    expect(text).toContain('235 kg · váži asi ako 9 detí');
  });

  test('weight: a decimal comma in Slovak, about the same, 2-4 children', () => {
    for (const [character, en, sk] of [
      ['diglett', '0.8 kg · lighter than you', '0,8 kg · váži menej ako ty (dieťa ≈ 25 kg)'],
      ['seadra', '25 kg · about as heavy as you', '25 kg · váži asi toľko ako ty (dieťa ≈ 25 kg)'],
      ['falinks', '62 kg · as heavy as about 2 children', '62 kg · váži asi ako 2 deti'],
      ['snorlax', '460 kg · as heavy as about 18 children', '460 kg · váži asi ako 18 detí'],
    ] as const) {
      const english = show(character);
      expect(english.text).toContain(en);
      english.unmount();
      const slovak = show(character, 'sk');
      expect(slovak.text).toContain(sk);
      slovak.unmount();
    }
  });

  test('paws: as many full ones as the text says, five in all; heights on the drawing', () => {
    const { el } = show('diglett');
    const full = (stat: string) =>
      [...el.querySelectorAll(`[data-stat="${stat}"] .character-paw`)].map((p) =>
        p.getAttribute('data-full'),
      );
    expect(full('health')).toEqual(['true', 'false', 'false', 'false', 'false']);
    expect(full('speed')).toEqual(['true', 'true', 'true', 'true', 'false']);
    const labels = [...el.querySelectorAll('.size-label')].map((l) => l.textContent);
    expect(labels).toEqual(['20\u00a0cm', '120\u00a0cm']);
  });

  test('no links and nothing from another site', () => {
    const { el } = show('mewtwo');
    expect(el.querySelectorAll('a')).toHaveLength(0);
    expect(el.innerHTML).not.toMatch(/https?:/);
  });
});

test('every other HintDialog keeps its markup (no banner)', () => {
  render(
    <HintDialog title="Hint" closeLabel="Close" onClose={() => {}} triggerRef={{ current: null }}>
      text
    </HintDialog>,
  );
  const el = screen.getByRole('dialog');
  expect(el.className).toBe('hint-dialog');
  expect(el).not.toHaveAttribute('style');
  expect(el.querySelector('.hint-dialog-header')!.innerHTML).toMatch(
    /^<h2 id="hint-title">Hint<\/h2><button /,
  );
});
