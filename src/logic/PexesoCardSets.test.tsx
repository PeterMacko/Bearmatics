// SCRUM-390: the Pexeso card sets in the one-player game: the Cards choice in the Logic menu
// (levels 6-8 only), the remembered set, the board and Play again, the help window, Bear picks
// and the art preload. Set-agnostic: sets come from PEXESO_SETS, names from the copy, pictures
// from SET_PICTURES, so a renamed or replaced second set needs no change here; nothing assumes
// placeholders (the tests pass with the set's image files present too).
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode, useState } from 'react';
import App from '../App';
import * as picker from '../bearPicks/picker';
import { BEAR_PICKS_KEY } from '../bearPicks/storage';
import { aboutCopy } from '../about/aboutCopy';
import { copy } from '../i18n';
import { button } from '../testing/ui';
import { openLogic } from '../testing/openCourse';
import { openTopic } from '../testing/openMathematics';
import { CARD_SET_KEY } from './cardSet';
import { CLASSIC_ART_MAIN } from './classicArtMain.fixture';
import { PexesoBack } from './PexesoArt';
import * as pexeso from './pexeso';
import { gameFromCards, PEXESO_SETS, SET_PICTURES, type PexesoSet } from './pexeso';
import * as art from './PokemonArt';
import { preloadSetArt } from './PokemonArt';
import { useCardSetSlot } from './useCardSetSlot';

/** The set that is not Classic (whatever it is called). */
const OTHER = PEXESO_SETS.find((s) => s !== 'classic')!;
const en = copy.en.pexeso;
const sk = copy.sk.pexeso;

let now = 1000;
const wait = (ms: number) => {
  now += ms;
  act(() => vi.advanceTimersByTime(ms));
};
beforeEach(() => {
  now = 1000;
  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const level = (n: number, word = 'Level') =>
  fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${word} ${n} ·`) }));
const cardsGroup = (name: string = en.cardSets) => screen.queryByRole('group', { name });
const setRadio = (set: PexesoSet, p: typeof en | typeof sk = en) =>
  within(cardsGroup(p.cardSets)!).getByRole('radio', { name: p.setNames[set] });
const start = (label = 'Let’s plan') => {
  fireEvent.click(button(label), { detail: 1 });
  wait(700); // the board ignores taps for its first 600 ms
};
/** The board's cards, face down or up (the group named like the menu's choice is the board). */
const faces = () => [...document.querySelectorAll<HTMLElement>('.pexeso-board .pexeso-face')];
const setsOnBoard = () => new Set(faces().map((f) => f.dataset.set));
/** a b c ... then a b c ... again of the set (card i and i + pairs are a pair). */
const twoRows = (set: PexesoSet, pairs: number) => {
  const pictures = SET_PICTURES[set].slice(0, pairs);
  return [...pictures, ...pictures];
};
const flip = (n: number) => {
  wait(310);
  fireEvent.click(faces()[n - 1].closest('button')!, { detail: 1 });
};
const stored = () => localStorage.getItem(CARD_SET_KEY);
/** A set's back as the app renders it (art file or placeholder alike). */
const backMarkup = (set?: PexesoSet) => {
  const { container, unmount } = render(<PexesoBack set={set} />);
  const html = container.innerHTML;
  unmount();
  return html;
};
/** `html` as this document writes it (React's server and client markup then compare). */
const normalised = (html: string) => {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.innerHTML;
};
/** A board face wrapper's markup without the attributes SCRUM-386 added (data-set, data-picture). */
const withoutSetAttributes = (face: HTMLElement) => {
  const clone = face.cloneNode(true) as HTMLElement;
  clone.removeAttribute('data-set');
  clone.removeAttribute('data-picture');
  return normalised(clone.outerHTML);
};
const blockStorage = () =>
  vi.stubGlobal('localStorage', {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
    key: () => null,
    length: 0,
    clear: () => undefined,
  });

describe('Cards choice in the Logic menu', () => {
  it('only on the Matching pairs levels (today’s Logic 6-8), in the count’s place; other topics as before', () => {
    // SCRUM-403: the Logic topics (bear path, patterns) never show it.
    openLogic('en', 'honey-hunt');
    for (const n of [1, 2]) {
      level(n);
      expect(cardsGroup(), `honey hunt ${n}`).toBeNull();
    }
    fireEvent.click(button('Back'));
    fireEvent.click(button(/^What comes next/));
    for (const n of [1, 2, 3]) {
      level(n);
      expect(cardsGroup(), `what comes next ${n}`).toBeNull();
      expect(document.querySelector('.card-sets'), `what comes next ${n}`).toBeNull();
    }
    fireEvent.click(button('Back'));
    fireEvent.click(button('Back'));
    openTopic('matching-pairs');
    for (const n of [1, 2, 3]) {
      level(n);
      const group = cardsGroup()!;
      expect(group, `level ${n}`).not.toBeNull();
      expect(
        within(group)
          .getAllByRole('radio')
          .map((r) => r.getAttribute('value')),
      ).toEqual([...PEXESO_SETS]);
      // Laid over the hidden count (still there, invisible and inert), inside the controls row.
      const controls = document.querySelector('.selection .menu-controls')!;
      expect(group.parentElement).toBe(controls);
      expect(group.previousElementSibling).toHaveClass('session-options', 'session-options-off');
      expect(group.nextElementSibling).toHaveClass('start-button');
      expect(group).toHaveClass('card-sets-compact');
    }
    // Maths has no Pexeso level: never a Cards choice.
    fireEvent.click(button('Back'));
    fireEvent.click(button('Back'));
    openTopic('add-subtract');
    expect(cardsGroup()).toBeNull();
  });

  it('Slovak: group "Karty", radios named by the sets', () => {
    openLogic('sk', 'matching-pairs');
    level(2, 'Úroveň');
    for (const set of PEXESO_SETS)
      expect(setRadio(set, sk).closest('fieldset')).toBe(cardsGroup(sk.cardSets));
  });

  it('keyboard order: the Cards radios come where the count radios were, before Start', () => {
    const order = () =>
      [...document.querySelectorAll<HTMLElement>('.selection input, .selection button')]
        .filter((e) => !e.closest('[inert]'))
        .map((e) => e.getAttribute('name') ?? 'start');
    // SCRUM-403: a Logic topic with a count (Honey hunt: 2 levels), then Matching pairs (3).
    openLogic('en', 'honey-hunt');
    level(2);
    expect(order()).toEqual([
      ...Array(2).fill('logic-level'),
      ...Array(3).fill('logic-size'),
      'start',
    ]);
    fireEvent.click(button('Back'));
    fireEvent.click(button('Back'));
    openTopic('matching-pairs');
    level(1);
    expect(order()).toEqual([
      ...Array(3).fill('logic-level'),
      ...Array(PEXESO_SETS.length).fill('pexeso-cards'),
      'start',
    ]);
  });

  it('shows the remembered set; a choice is remembered; the menu reads it again when it opens', () => {
    localStorage.setItem(CARD_SET_KEY, JSON.stringify(OTHER));
    openLogic('en', 'matching-pairs');
    level(1);
    expect(setRadio(OTHER)).toBeChecked();
    fireEvent.click(setRadio('classic'));
    expect(setRadio('classic')).toBeChecked();
    expect(stored()).toBe('"classic"');
    fireEvent.click(setRadio(OTHER));
    expect(stored()).toBe(JSON.stringify(OTHER));
    // Changed elsewhere (e.g. Pexeso with a friend) while the menu is closed: the menu follows.
    fireEvent.click(button('Back'));
    localStorage.setItem(CARD_SET_KEY, '"classic"');
    fireEvent.click(button(/^Matching pairs/));
    expect(setRadio('classic')).toBeChecked();
  });

  it('a fresh device or a damaged entry shows Classic', () => {
    localStorage.setItem(CARD_SET_KEY, '"gold"');
    openLogic('en', 'matching-pairs');
    level(3);
    expect(setRadio('classic')).toBeChecked();
  });
});

describe('the board deals the chosen set', () => {
  it.each(PEXESO_SETS.map((set) => [set]))(
    '%s: Start deals 6 / 10 / 15 distinct pictures of the set, each twice, with its back',
    (set) => {
      const deal = vi.spyOn(pexeso, 'newGame');
      openLogic('en', 'matching-pairs');
      for (const [n, pairs] of [
        [1, 6],
        [2, 10],
        [3, 15],
      ] as const) {
        level(n);
        fireEvent.click(setRadio(set));
        start();
        expect(deal).toHaveBeenLastCalledWith(pairs, Math.random, set);
        const cards = deal.mock.results.at(-1)!.value.cards as string[];
        expect(cards).toHaveLength(pairs * 2);
        expect(new Set(cards).size).toBe(pairs);
        for (const picture of new Set(cards)) {
          expect(SET_PICTURES[set]).toContain(picture);
          expect(cards.filter((c) => c === picture)).toHaveLength(2);
        }
        // Every card face down shows the set's own back (same markup as PexesoBack of the set).
        expect(setsOnBoard()).toEqual(new Set([set]));
        const back = backMarkup(set);
        for (const face of faces()) expect(face.innerHTML).toBe(back);
        // The picture is not in the DOM before a card turns.
        expect(document.querySelectorAll('.pexeso-board [data-picture]')).toHaveLength(0);
        fireEvent.click(button('Choose level'));
      }
    },
  );

  it('Classic: the same deal call and the same back markup as before sets', () => {
    const deal = vi.spyOn(pexeso, 'newGame');
    openLogic('en', 'matching-pairs');
    level(1);
    start();
    expect(deal).toHaveBeenLastCalledWith(6, Math.random, 'classic');
    const paw = backMarkup();
    for (const face of faces()) expect(face.innerHTML).toBe(paw);
    // SCRUM-386 review: pinned to main 3ed28e4 (face down and up), ignoring only the agreed
    // data-set / data-picture of the face wrapper.
    const mainBack = normalised(`<span class="pexeso-face">${CLASSIC_ART_MAIN.back}</span>`);
    for (const face of faces()) expect(withoutSetAttributes(face)).toBe(mainBack);
    flip(1);
    const picture = faces()[0].dataset.picture as (typeof CLASSIC_ART_MAIN.pictures)[number];
    expect(CLASSIC_ART_MAIN.pictures).toContain(picture);
    expect(withoutSetAttributes(faces()[0])).toBe(
      normalised(`<span class="pexeso-face">${CLASSIC_ART_MAIN.faces[picture]}</span>`),
    );
  });

  it('a turned card names its picture of the set; Play again keeps the set of the game', () => {
    vi.spyOn(pexeso, 'newGame').mockImplementation((pairs, _rng, set = 'classic') =>
      gameFromCards(twoRows(set, pairs)),
    );
    localStorage.setItem(CARD_SET_KEY, JSON.stringify(OTHER));
    openLogic('en', 'matching-pairs');
    level(1);
    start();
    flip(1);
    const first = SET_PICTURES[OTHER][0];
    expect(faces()[0].dataset.picture).toBe(first);
    expect(faces()[0].closest('button')).toHaveAccessibleName(`Card 1, ${en.names[first]}`);
    flip(7);
    for (let i = 2; i <= 6; i++) {
      flip(i);
      flip(i + 6);
    }
    // The set changes on the device meanwhile: Play again still deals the game's set.
    localStorage.setItem(CARD_SET_KEY, '"classic"');
    fireEvent.click(button('Play again'), { detail: 1 });
    wait(700);
    expect(vi.mocked(pexeso.newGame)).toHaveBeenLastCalledWith(6, Math.random, OTHER);
    expect(setsOnBoard()).toEqual(new Set([OTHER]));
  });

  it('blocked storage: no error, the menu’s choice plays; Classic again when the menu reopens', () => {
    blockStorage();
    const deal = vi.spyOn(pexeso, 'newGame');
    openLogic('en', 'matching-pairs');
    level(2);
    expect(setRadio('classic')).toBeChecked();
    fireEvent.click(setRadio(OTHER));
    expect(setRadio(OTHER)).toBeChecked();
    start();
    expect(deal).toHaveBeenLastCalledWith(10, Math.random, OTHER);
    expect(setsOnBoard()).toEqual(new Set([OTHER]));
    fireEvent.click(button('Choose level'));
    // Nothing could be remembered: the reopened menu reads Classic (as after a reload).
    fireEvent.click(button('Back'));
    fireEvent.click(button(/^Matching pairs/));
    level(2);
    expect(setRadio('classic')).toBeChecked();
  });
});

describe('help window per set', () => {
  it.each(PEXESO_SETS.map((set) => [set]))('%s: the pair and the back of the set played', (set) => {
    localStorage.setItem(CARD_SET_KEY, JSON.stringify(set));
    openLogic('en', 'matching-pairs');
    level(1);
    start();
    fireEvent.click(button('How to play'), { detail: 1 });
    const dialog = screen.getByRole('dialog', { name: en.helpTitle });
    const pair = set === 'classic' ? 'apple' : SET_PICTURES[set][0];
    const cards = [...dialog.querySelectorAll<HTMLElement>('.pexeso-help-card')];
    expect(cards.map((c) => c.dataset.set)).toEqual([set, set, set]);
    expect(cards.map((c) => c.dataset.picture ?? 'back')).toEqual([pair, pair, 'back']);
    expect(cards[2].innerHTML).toBe(backMarkup(set));
    expect(
      within(dialog).getByRole('img', {
        name: set === 'classic' ? en.helpPicture : en.helpPictureSet,
      }),
    ).toBeInTheDocument();
  });

  it('copy: Classic keeps its apple sentence; other sets a set-agnostic one (EN, SK)', () => {
    expect(en.helpPicture).toBe('Two cards with the same apple make a pair');
    expect(sk.helpPicture).toBe('Dve karty s rovnakým jablkom sú dvojica');
    expect(en.helpPictureSet).toBe('Two cards with the same picture make a pair');
    expect(sk.helpPictureSet).toBe('Dve karty s rovnakým obrázkom sú dvojica');
  });
});

describe('Bear picks', () => {
  it('a Pexeso it picks plays the remembered set; no Cards choice on its screens', () => {
    vi.spyOn(picker, 'pickGame').mockReturnValue({ topic: 'matching-pairs', shown: 2 });
    localStorage.setItem(BEAR_PICKS_KEY, JSON.stringify({ age: 6, size: 10 }));
    const deal = vi.spyOn(pexeso, 'newGame');
    render(<App />);
    // Remembered after the app opened (e.g. in another tab): read when the game starts.
    localStorage.setItem(CARD_SET_KEY, JSON.stringify(OTHER));
    fireEvent.click(button('Bear picks a game'), { detail: 1 });
    wait(700);
    expect(cardsGroup()).toBeNull();
    expect(document.querySelector('.card-sets')).toBeNull();
    fireEvent.click(button('Play'), { detail: 1 });
    wait(700);
    expect(deal).toHaveBeenLastCalledWith(10, Math.random, OTHER);
    expect(setsOnBoard()).toEqual(new Set([OTHER]));
    // The set is not stored with the mode (only age and count).
    expect(JSON.parse(localStorage.getItem(BEAR_PICKS_KEY)!)).toEqual({ age: 6, size: 10 });
  });

  it('nothing remembered: Classic', () => {
    vi.spyOn(picker, 'pickGame').mockReturnValue({ topic: 'matching-pairs', shown: 1 });
    localStorage.setItem(BEAR_PICKS_KEY, JSON.stringify({ age: 6, size: 10 }));
    const deal = vi.spyOn(pexeso, 'newGame');
    render(<App />);
    fireEvent.click(button('Bear picks a game'), { detail: 1 });
    wait(700);
    fireEvent.click(button('Play'), { detail: 1 });
    wait(700);
    expect(deal).toHaveBeenLastCalledWith(6, Math.random, 'classic');
  });
});

describe('art preload (preloadSetArt)', () => {
  const files = Object.fromEntries(
    [...SET_PICTURES[OTHER].slice(0, 3), 'back'].map((id) => [
      `./pokemon-cards/${id}.png`,
      `/assets/${id}.png`,
    ]),
  );
  it('loads each dealt picture that has a file once, then the back; no file: nothing', () => {
    const load = vi.fn();
    const [a, b, c, d] = SET_PICTURES[OTHER];
    const urls = preloadSetArt(OTHER, [a, b, d, a, b, d, c, c], files, load);
    expect(urls).toEqual([
      `/assets/${a}.png`,
      `/assets/${b}.png`,
      `/assets/${c}.png`,
      '/assets/back.png',
    ]);
    expect(load.mock.calls.map(([u]) => u)).toEqual(urls);
  });
  it('Classic and a set without files load nothing', () => {
    const load = vi.fn();
    expect(preloadSetArt('classic', SET_PICTURES.classic, files, load)).toEqual([]);
    expect(preloadSetArt(OTHER, SET_PICTURES[OTHER], {}, load)).toEqual([]);
    expect(load).not.toHaveBeenCalled();
  });
  it('a started board preloads its own deal', () => {
    const preload = vi.spyOn(art, 'preloadSetArt');
    const deal = vi.spyOn(pexeso, 'newGame');
    localStorage.setItem(CARD_SET_KEY, JSON.stringify(OTHER));
    openLogic('en', 'matching-pairs');
    level(1);
    start();
    expect(preload).toHaveBeenLastCalledWith(OTHER, deal.mock.results.at(-1)!.value.cards);
  });
});

describe('useCardSetSlot', () => {
  const rect = (left: number, top: number, width: number, height: number) =>
    ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
    }) as DOMRect;
  function Slot() {
    const [on, setOn] = useState(false);
    const ref = useCardSetSlot(on);
    return (
      <>
        <button onClick={() => setOn(!on)}>toggle</button>
        <div ref={ref} className="menu-controls">
          <fieldset className="session-options" />
          {on && <fieldset className="card-sets" />}
        </div>
      </>
    );
  }
  it('gives the Cards choice the hidden count’s box inside the controls row', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.classList.contains('menu-controls')) return rect(20, 400, 280, 145);
      if (this.classList.contains('session-options')) return rect(28, 400.5, 264, 73);
      return rect(0, 0, 0, 0);
    });
    render(<Slot />);
    fireEvent.click(screen.getByText('toggle'));
    const cards = document.querySelector<HTMLElement>('.card-sets')!;
    expect([cards.style.left, cards.style.top, cards.style.width, cards.style.height]).toEqual([
      '8px',
      '0.5px',
      '264px',
      '73px',
    ]);
  });

  // SCRUM-386 review (app #7): the watchers are built once per Cards choice, not per render;
  // a size change places the choice again; nothing is left after unmount (StrictMode too).
  type FakeObserver = { targets: Element[]; on: boolean; fire: () => void };
  const watchers = () => {
    const observers: FakeObserver[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        o: FakeObserver;
        constructor(callback: () => void) {
          this.o = { targets: [], on: true, fire: () => callback() };
          observers.push(this.o);
        }
        observe(target: Element) {
          this.o.targets.push(target);
        }
        unobserve() {}
        disconnect() {
          this.o.on = false;
        }
      },
    );
    const resize = new Set<EventListenerOrEventListenerObject>();
    const add = window.addEventListener.bind(window);
    const remove = window.removeEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
      if (type === 'resize' && listener) resize.add(listener);
      add(type, listener, options);
    });
    vi.spyOn(window, 'removeEventListener').mockImplementation((type, listener, options) => {
      if (type === 'resize' && listener) resize.delete(listener);
      remove(type, listener, options);
    });
    return { observers, live: () => observers.filter((o) => o.on), resize };
  };
  /** The count's box (left, top, width, height) the fake layout reports; the row is fixed. */
  let count = [28, 400.5, 264, 73];
  const fakeLayout = () =>
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.classList.contains('menu-controls')) return rect(20, 400, 280, 145);
      if (this.classList.contains('session-options')) {
        const [left, top, width, height] = count;
        return rect(left, top, width, height);
      }
      return rect(0, 0, 0, 0);
    });
  function Busy() {
    const [n, setN] = useState(0);
    const ref = useCardSetSlot(true);
    return (
      <>
        <button onClick={() => setN(n + 1)}>render {n}</button>
        <div ref={ref} className="menu-controls">
          <fieldset className="session-options" />
          <fieldset className="card-sets" />
        </div>
      </>
    );
  }
  const box = () => {
    const s = document.querySelector<HTMLElement>('.card-sets')!.style;
    return [s.left, s.top, s.width, s.height];
  };

  it('other renders (age popup, language, level taps) keep the same watchers', () => {
    count = [28, 400.5, 264, 73];
    fakeLayout();
    const w = watchers();
    render(<Busy />);
    expect(w.live()).toHaveLength(1);
    expect(w.resize.size).toBe(1);
    const [observer] = w.live();
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: /^render/ }));
    expect(screen.getByRole('button', { name: 'render 3' })).toBeInTheDocument();
    expect(w.observers).toHaveLength(1);
    expect(w.live()).toEqual([observer]);
    expect(w.resize.size).toBe(1);
  });

  it('a size change of the count (observer) or the window places the choice again', () => {
    count = [28, 400.5, 264, 73];
    fakeLayout();
    const w = watchers();
    render(<Busy />);
    expect(box()).toEqual(['8px', '0.5px', '264px', '73px']);
    const [observer] = w.live();
    expect(observer.targets.map((t) => t.className)).toEqual(['menu-controls', 'session-options']);
    count = [24, 402, 272, 96]; // 200% text: a taller count
    act(() => observer.fire());
    expect(box()).toEqual(['4px', '2px', '272px', '96px']);
    count = [30, 400, 250, 80]; // another window size
    act(() => window.dispatchEvent(new Event('resize')));
    expect(box()).toEqual(['10px', '0px', '250px', '80px']);
  });

  it('unmount leaves no observer or window listener, also after a StrictMode double mount', () => {
    count = [28, 400.5, 264, 73];
    fakeLayout();
    const w = watchers();
    const { unmount } = render(
      <StrictMode>
        <Busy />
      </StrictMode>,
    );
    // StrictMode mounted, cleaned up and mounted again: one live set of watchers.
    expect(w.live()).toHaveLength(1);
    expect(w.resize.size).toBe(1);
    expect(box()).toEqual(['8px', '0.5px', '264px', '73px']);
    unmount();
    expect(w.live()).toHaveLength(0);
    expect(w.resize.size).toBe(0);
  });

  it('the choice leaving (a level with a count) removes the watchers too', () => {
    count = [28, 400.5, 264, 73];
    fakeLayout();
    const w = watchers();
    render(<Slot />);
    expect(w.observers).toHaveLength(0);
    fireEvent.click(screen.getByText('toggle'));
    expect(w.live()).toHaveLength(1);
    fireEvent.click(screen.getByText('toggle'));
    expect(w.live()).toHaveLength(0);
    expect(w.resize.size).toBe(0);
  });
});

describe('privacy and About copy', () => {
  it('the privacy list: the card set is remembered on this device; SCRUM-453: the settings of a game with friends are sent when it is made and on each waiting-room change, seen by the others and the public list (SK, EN, right after Bear picks)', () => {
    const en = copy.en.account.privacy;
    const sk = copy.sk.account.privacy;
    const enLine =
      'For Matching pairs the app remembers on this device which set of cards was chosen. In games with friends the child who starts the game picks the settings in the waiting room (Matching pairs: the number of pictures and the cards; Trail race: the level). The settings are sent to the rooms server when the game is made and again with each change in the waiting room, and nothing else is sent with them. The other players in the game see them, and for a public game the list of public games too. The server keeps them only with that game; the last choice is remembered only on this device.';
    const skLine =
      'Pre Pexeso si aplikácia pamätá na tomto zariadení, ktorá sada kariet bola vybraná. V hrách s kamarátmi vyberie nastavenia v čakárni dieťa, ktoré hru zakladá (Pexeso: počet obrázkov a karty; Preteky na cestičke: úroveň). Nastavenia sa pošlú na server hier pri založení hry a znova pri každej zmene v čakárni a nič iné sa s nimi neposiela. Vidia ich ostatní hráči v hre a pri verejnej hre aj zoznam verejných hier. Server ich uchováva len pri tejto hre; posledný výber si pamätá len toto zariadenie.';
    expect(en.filter((l) => l === enLine)).toHaveLength(1);
    expect(sk.filter((l) => l === skLine)).toHaveLength(1);
    expect(en.indexOf(enLine)).toBe(en.findIndex((l) => l.includes('Bear picks a game')) + 1);
    expect(sk.indexOf(skLine)).toBe(sk.findIndex((l) => l.includes('Medveď vyberie hru')) + 1);
    expect(en.length).toBe(sk.length);
    // No line says the set is never sent.
    for (const line of [enLine, skLine])
      expect(line).not.toMatch(/nothing is sent|nič sa neodosiela/);
  });

  it('the rooms privacy line and the About “what is sent” line name the card set (EN, SK)', () => {
    const rooms = (lines: readonly string[], start: string) =>
      lines.filter((l) => l.startsWith(start));
    expect(rooms(copy.en.account.privacy, 'Matching pairs with friends: ')).toEqual([
      expect.stringMatching(
        /^Matching pairs with friends: the game \(card set, cards, turns, pairs of each player\), /,
      ),
    ]);
    expect(rooms(copy.sk.account.privacy, 'Pexeso s kamarátmi: ')).toEqual([
      expect.stringMatching(
        /^Pexeso s kamarátmi: hra \(sada kariet, karty, ťahy, dvojice každého hráča\), /,
      ),
    ]);
    expect(rooms(aboutCopy.en.friend, 'What is sent: ')).toEqual([
      expect.stringMatching(
        /^What is sent: only the game itself \(the card set, which cards are turned, the pairs of each player\) and the code, /,
      ),
    ]);
    expect(rooms(aboutCopy.sk.friend, 'Čo sa posiela: ')).toEqual([
      expect.stringMatching(
        /^Čo sa posiela: iba samotná hra \(sada kariet, ktoré karty sú otočené, dvojice každého hráča\) a kód, /,
      ),
    ]);
  });

  it('About: one sentence that Matching pairs has two card sets chosen in the menu (EN, SK)', () => {
    expect(
      aboutCopy.en.lesson.filter((l) => l.startsWith('Matching pairs has two card sets')),
    ).toEqual([
      'Matching pairs has two card sets: your child picks one under “Cards” in the level menu, and this device remembers the choice. The Pokémon set has 60 characters; every board deals 6, 10 or 15 of them at random.',
    ]);
    expect(aboutCopy.sk.lesson.filter((l) => l.startsWith('Pexeso má dve sady kariet'))).toEqual([
      'Pexeso má dve sady kariet: dieťa si jednu vyberie v ponuke úrovní pod „Karty“ a toto zariadenie si výber zapamätá. Sada Pokémon má 60 postavičiek; na každú hru sa z nich náhodne vyberie 6, 10 alebo 15.',
    ]);
    expect(aboutCopy.en.lesson.length).toBe(aboutCopy.sk.lesson.length);
  });
});
