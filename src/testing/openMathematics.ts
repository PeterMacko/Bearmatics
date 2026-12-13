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
