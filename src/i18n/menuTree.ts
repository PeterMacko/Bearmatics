// SCRUM-403: the menu tree's copy (subjects, topics, their card lines, the subject screen's title
// and the 4 approved level renames). Typed so both languages must name every subject and topic.
// Names and lines that exist today are taken from their keys (one string, one place).
import type { Subject, Topic } from '../menuTree';
import { englishCopy } from './english';
import { logicCopy } from './logic';
import { mathsCopy } from './maths';
import { wordsearchCopy } from './wordsearch';

type TreeCopy = {
  /** The subject screen's title. */
  subjectChoose: string;
  subjects: Record<Subject, { name: string; line: string }>;
  topics: Record<Topic, { name: string; line: string }>;
  /** Level names that change in the tree (a level must not repeat its topic's name). */
  levels: {
    'what-comes-next': { 1: string };
    'matching-pairs': { 1: string; 2: string; 3: string };
    'pokemon-names': { 1: string; 2: string };
  };
  /** Level details that change in the tree (all Matching pairs levels share one). */
  details: { 'matching-pairs': string };
};

const pairsEn = 'Turn two cards and find the pairs';
const pairsSk = 'Otoč dve karty a nájdi dvojice';

export const menuTreeCopy = {
  en: {
    tree: {
      subjectChoose: 'What shall we try?',
      subjects: {
        maths: { name: mathsCopy.en.mathCourse, line: 'Count, add, subtract, multiply and divide' },
        logic: {
          name: logicCopy.en.logicCourse,
          line: 'Plan the way, find what comes next, find hidden words, draw a number trail',
        },
        memory: { name: 'Memory', line: 'Find the pairs, remember the names' },
        english: { name: englishCopy.en.englishCourse, line: englishCopy.en.englishCourseDetail },
      },
      topics: {
        'small-maths': { name: mathsCopy.en.smallCourse, line: mathsCopy.en.smallCourseDetail },
        'add-subtract': { name: 'Add & subtract', line: 'Up to 10, 20 and 100' },
        'multiply-divide': { name: 'Multiply & divide', line: 'With numbers 1–10' },
        'honey-hunt': { name: 'Honey hunt', line: 'Guide the bear to the honey with arrows' },
        'what-comes-next': {
          name: 'What comes next?',
          line: 'Find the picture that comes next or is missing',
        },
        'word-search': {
          name: wordsearchCopy.en.searchCourse,
          line: wordsearchCopy.en.searchCourseDetail,
        },
        'number-trail': { name: 'Number trail', line: 'Draw one line through the numbers' },
        'matching-pairs': { name: 'Matching pairs', line: pairsEn },
        'pokemon-names': { name: 'Pokémon names', line: 'Which Pokémon is it? Tap its name' },
        words: { name: 'Words', line: 'Listen, choose and write English words' },
      },
      levels: {
        'what-comes-next': { 1: 'Taking turns' },
        'matching-pairs': { 1: '6 pictures', 2: '10 pictures', 3: '15 pictures' },
        'pokemon-names': { 1: '2 names', 2: '4 names' },
      },
      details: { 'matching-pairs': pairsEn },
    },
  },
  sk: {
    tree: {
      subjectChoose: 'Čo skúsime?',
      subjects: {
        maths: { name: mathsCopy.sk.mathCourse, line: 'Počítaj, sčítaj, odčítaj, násob a deľ' },
        logic: {
          name: logicCopy.sk.logicCourse,
          line: 'Naplánuj cestu, nájdi, čo príde ďalej, hľadaj skryté slová, kresli číselnú cestičku',
        },
        memory: { name: 'Pamäť', line: 'Nájdi dvojice, zapamätaj si mená' },
        english: { name: englishCopy.sk.englishCourse, line: englishCopy.sk.englishCourseDetail },
      },
      topics: {
        'small-maths': { name: mathsCopy.sk.smallCourse, line: mathsCopy.sk.smallCourseDetail },
        'add-subtract': { name: 'Sčítanie a odčítanie', line: 'Do 10, 20 a 100' },
        'multiply-divide': { name: 'Násobenie a delenie', line: 'S číslami 1–10' },
        'honey-hunt': { name: 'Cesta k medu', line: 'Priveď medveďa k medu šípkami' },
        'what-comes-next': {
          name: 'Čo príde ďalej?',
          line: 'Nájdi obrázok, ktorý príde ďalej alebo chýba',
        },
        'word-search': {
          name: wordsearchCopy.sk.searchCourse,
          line: wordsearchCopy.sk.searchCourseDetail,
        },
        'number-trail': { name: 'Číselná cestička', line: 'Nakresli jednu čiaru cez čísla' },
        'matching-pairs': { name: 'Pexeso', line: pairsSk },
        'pokemon-names': {
          name: 'Mená Pokémonov',
          line: 'Ktorý Pokémon to je? Ťukni na jeho meno',
        },
        words: { name: 'Slovíčka', line: 'Počúvaj, vyber a napíš anglické slová' },
      },
      levels: {
        'what-comes-next': { 1: 'Striedanie' },
        'matching-pairs': { 1: '6 obrázkov', 2: '10 obrázkov', 3: '15 obrázkov' },
        'pokemon-names': { 1: '2 mená', 2: '4 mená' },
      },
      details: { 'matching-pairs': pairsSk },
    },
  },
} as const satisfies Record<'en' | 'sk', { tree: TreeCopy }>;
