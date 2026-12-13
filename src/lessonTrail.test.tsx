import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from './App';
import { copy } from './i18n';
import * as math from './math/engine';
import { TOPICS } from './menuTree';
import { openTopic } from './testing/openMathematics';

// SCRUM-408 (code review M2, Dev's choice 1): every game's trail (the progress bar's name in the
// lesson and the summary's eyebrow) is its topic's name, not the old course ("Your logic course"
// on Matching pairs, now under Memory).
beforeEach(() => {
  localStorage.setItem('bearmatics-logic-demo-seen', '1');
  localStorage.setItem('bearmatics-pattern-demo-seen', '1');
});
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

test.each(['en', 'sk'] as const)('every topic names its lesson progress bar (%s)', (lang) => {
  for (const topic of TOPICS) {
    render(<App startRoute={{ language: lang, screen: { name: 'home' } }} />);
    openTopic(topic, lang);
    fireEvent.click(document.querySelector('.selection .start-button')!);
    expect(document.querySelector('progress.viewport-progress'), topic).toHaveAttribute(
      'aria-label',
      copy[lang].tree.topics[topic].name,
    );
    cleanup();
  }
});

test('a finished lesson names its topic above the summary (Add & subtract, EN and SK)', () => {
  vi.spyOn(math, 'generateSession').mockReturnValue(
    Array(5).fill({ level: 1, operation: '+', values: [1, 2, 3], blank: 2 }),
  );
  render(<App />);
  openTopic('add-subtract', 'en');
  fireEvent.click(screen.getByRole('radio', { name: '5 exercises' }));
  fireEvent.click(screen.getByRole('button', { name: 'Let’s count' }));
  for (let i = 0; i < 5; i++) {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '3' } });
    fireEvent.click(document.querySelector('.answer-button')!);
    fireEvent.click(document.querySelector('.answer-button')!);
  }
  expect(document.querySelector('.summary .eyebrow')).toHaveTextContent('Add & subtract');
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Slovenčina' }));
  fireEvent.click(screen.getByRole('button', { name: 'Zavrieť nastavenia' }));
  expect(document.querySelector('.summary .eyebrow')).toHaveTextContent('Sčítanie a odčítanie');
});
