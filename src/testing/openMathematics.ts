import { fireEvent, screen } from '@testing-library/react';
import { copy, type Language } from '../i18n';
import { subjectOf, type Subject, type Topic } from '../menuTree';

/** The app's language now (App writes it on <html>). */
const shownLanguage = (): Language => (document.documentElement.lang === 'sk' ? 'sk' : 'en');

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${escaped(name)}$`) }));

/** SCRUM-403: Home → a subject's screen (a plain synthetic click, detail 0). */
export function openSubject(subject: Subject, lang: Language = shownLanguage()) {
  press(copy[lang].tree.subjects[subject].name);
}

/** SCRUM-403: Home → the topic's subject → the topic's level menu. */
export function openTopic(topic: Topic, lang: Language = shownLanguage()) {
  openSubject(subjectOf(topic), lang);
  press(copy[lang].tree.topics[topic].name);
}

/** Maths tests start by opening Maths → Add & subtract (today's Maths levels 1-5). */
export function openMathematics() {
  openTopic('add-subtract');
}

/** Maths → Multiply & divide (today's Maths levels 6-7, shown as levels 1-2). */
export function openMultiplyDivide() {
  openTopic('multiply-divide');
}

/** Small maths (SCRUM-141): the picture counting level, shown as Level 1 (engine level 0). */
export function openSmallMaths() {
  openTopic('small-maths');
}

/**
 * Today's Maths level 1-7 in the tree (SCRUM-403): Add & subtract 1-5 or Multiply & divide 1-2.
 * Opens its topic from Home and chooses it.
 */
export function chooseMathsLevel(level: number, lang: Language = shownLanguage()) {
  openTopic(level <= 5 ? 'add-subtract' : 'multiply-divide', lang);
  const word = lang === 'sk' ? 'Úroveň' : 'Level';
  fireEvent.click(
    screen.getByRole('radio', { name: new RegExp(`^${word} ${level <= 5 ? level : level - 5} `) }),
  );
}

/** From a topic's level menu back to Home (Back, then Back to courses). */
export function backHome() {
  const t = copy[shownLanguage()];
  fireEvent.click(screen.getByRole('button', { name: t.account.back }));
  fireEvent.click(screen.getByRole('button', { name: t.backToCourses }));
}
