import { fireEvent, render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { GrownUpWindow } from './account/windows/GrownUpWindow';
import { PickAgeScreen } from './bearPicks/BearPicksScreens';
import CourseChoice from './CourseChoice';
import { copy } from './i18n';
import PexesoView from './logic/PexesoView';
import { newGame } from './logic/pexeso';
import { seeded } from './testing/seeded';
import StreakOffer from './progress/StreakOffer';

// SCRUM-335 (owner review of W2a): each tap guard keeps its own keyboard rule. A keyboard click
// (detail 0) right after the screen or step appears either waits like a pointer tap ('wait':
// Streak offer, profile Sign out / Delete) or always goes through ('pass': Bear picks, course
// choice, Pexeso cards). One test per screen pins its rule; flipping a rule fails its test.

const t = copy.en;
let now = 1000;
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
const keyboard = (el: Element) => fireEvent.click(el, { detail: 0 });
const pointer = (el: Element) => fireEvent.click(el, { detail: 1 });
/** Past the 600 ms settle time. */
const settle = () => {
  now += 700;
};

describe("'wait': the keyboard waits for the settle time too", () => {
  test('Streak offer: Enter on Unlock right after the offer appears does nothing', () => {
    render(
      <StreakOffer
        t={t.points}
        offer={{ streak: 3, missed: 1, cost: 10 }}
        points={100}
        onAnswered={vi.fn()}
        onClose={vi.fn()}
        onWarm={vi.fn()}
      />,
    );
    const offer = () => document.querySelector('.streak-offer')!;
    const unlock = () => offer().querySelector<HTMLElement>('.streak-offer-actions .primary')!;
    keyboard(unlock());
    expect(offer()).toHaveClass('step-offer');
    settle();
    keyboard(unlock());
    expect(offer()).toHaveClass('step-confirm');
  });

  test('profile Sign out window: Enter on Sign out right after opening does nothing', () => {
    render(
      <GrownUpWindow
        t={t.account}
        kind="sign-out"
        random={() => 0}
        triggerRef={createRef()}
        onClose={vi.fn()}
        onSignedOut={vi.fn()}
      />,
    );
    const dialog = screen.getByRole('dialog');
    const go = within(dialog).getByRole('button', { name: 'Sign out' });
    keyboard(go);
    // Accepted, an empty answer would show "Type the answer first."
    expect(within(dialog).getByRole('alert')).toBeEmptyDOMElement();
    settle();
    keyboard(go);
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Type the answer first.');
  });
});

describe("'pass': the keyboard goes through at once, a pointer tap waits", () => {
  test('Bear picks age screen: Enter on an age right after the screen appears counts', () => {
    const onAge = vi.fn();
    render(<PickAgeScreen t={t} age={null} shownAt={now} headingRef={createRef()} onAge={onAge} />);
    const six = screen.getByRole('button', { name: t.bearPicks.ageSaid[6] });
    pointer(six);
    expect(onAge).not.toHaveBeenCalled();
    keyboard(six);
    expect(onAge).toHaveBeenCalledWith(6);
  });

  test('course choice: Enter on a course right after Stop counts', () => {
    const onChoose = vi.fn();
    render(
      <CourseChoice
        t={t}
        headingRef={createRef()}
        onChoose={onChoose}
        onBearPicks={vi.fn()}
        onGamesForTwo={vi.fn()}
        settleSince={now}
        signedOut={false}
        signedIn={false}
      />,
    );
    const maths = document.querySelector('.subject-maths')!;
    pointer(maths);
    expect(onChoose).not.toHaveBeenCalled();
    keyboard(maths);
    expect(onChoose).toHaveBeenCalledWith('maths');
  });

  test('Pexeso: Enter on a card right after the board appears counts', () => {
    const onTap = vi.fn();
    render(
      <PexesoView
        t={t}
        level={6}
        game={newGame(6, seeded(6))}
        signedIn={false}
        headingRef={createRef()}
        helpRef={createRef()}
        helpOpen={false}
        onTap={onTap}
        onHelp={vi.fn()}
      />,
    );
    const card = screen.getByRole('button', { name: /^Card 1\b/ });
    pointer(card);
    expect(onTap).not.toHaveBeenCalled();
    keyboard(card);
    expect(onTap).toHaveBeenCalledWith(0);
  });
});
