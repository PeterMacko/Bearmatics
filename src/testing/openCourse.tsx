import { fireEvent, render, screen } from '@testing-library/react';
import App from '../App';
import type { Topic } from '../menuTree';
import { openTopic } from './openMathematics';

/**
 * Renders the app and opens a Logic (or Memory) topic's level menu, in Slovak after switching
 * the language. SCRUM-403: today's Logic levels 1-2 are Honey hunt, 3-5 What comes next?, 6-8
 * Matching pairs (under Memory).
 */
export function openLogic(lang: 'en' | 'sk' = 'en', topic: Topic = 'honey-hunt') {
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  render(<App />);
  if (lang === 'sk') {
    click('Settings');
    click('Slovenčina');
    click('Zavrieť nastavenia');
  }
  openTopic(topic, lang);
}

/** SCRUM-368: renders the app and opens "Games for two" (the game list) from the home screen. */
export function openGamesForTwo(lang: 'en' | 'sk' = 'en') {
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  render(<App />);
  if (lang === 'sk') {
    click('Settings');
    click('Slovenčina');
    click('Zavrieť nastavenia');
    click('Hry s kamarátmi');
  } else click('Games with friends');
}
