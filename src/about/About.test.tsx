import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, test, vi } from 'vitest';
import App from '../App';
import { copy, fill } from '../i18n';
import { ALL_GAMES, MENU_TREE, SUBJECTS, TOPICS } from '../menuTree';
import { multiplierFor } from '../progress/multipliers';
import { openMathematics } from '../testing/openMathematics';
import { topicLevelName } from '../topicMenus';
import AboutPage from './AboutPage';
import { aboutCopy, SHOTS, shotSize, SMALL_SHOTS } from './aboutCopy';
import { aboutHref, aboutRoute, browserLanguage } from './aboutRoute';

describe('About page addresses (SCRUM-218)', () => {
  it.each([
    ['/about/sk', ['en-US'], { language: 'sk', explicit: true }],
    ['/about/sk/', ['en-US'], { language: 'sk', explicit: true }],
    ['/about/en', ['sk-SK'], { language: 'en', explicit: true }],
    ['/about/en/', ['sk'], { language: 'en', explicit: true }],
    ['/about', ['sk-SK', 'en'], { language: 'sk', explicit: false }],
    ['/about/', ['sk'], { language: 'sk', explicit: false }],
    ['/about', ['en-GB', 'sk'], { language: 'en', explicit: false }],
    ['/about', ['de-DE'], { language: 'en', explicit: false }],
    ['/about', [], { language: 'en', explicit: false }],
    ['/about/xx', ['sk-SK'], { language: 'sk', explicit: false }],
    ['/about/xx', ['cs-CZ'], { language: 'en', explicit: false }],
    ['/about/SK', ['en'], { language: 'en', explicit: false }],
  ])('%s with browser languages %j', (path, languages, route) => {
    expect(aboutRoute(path, languages)).toEqual(route);
  });

  it.each([
    '/',
    '/index.html',
    '/aboutx',
    '/abouts/sk',
    '/about/sk/more',
    '/api/about',
    '/x/about',
  ])('%s is the app, not the About page', (path) => {
    expect(aboutRoute(path, ['sk'])).toBeNull();
  });

  it('follows only the preferred (first) browser language', () => {
    expect(browserLanguage(['SK'])).toBe('sk');
    expect(browserLanguage(['sk-SK', 'en'])).toBe('sk');
    expect(browserLanguage(['en-US', 'sk-SK'])).toBe('en');
    expect(aboutHref('sk')).toBe('/about/sk');
    expect(aboutHref('en')).toBe('/about/en');
  });
});

describe.each(['en', 'sk'] as const)('About page in %s', (language) => {
  const a = aboutCopy[language];
  const t = copy[language];

  it('sets the page language and title and has headings in order', () => {
    render(<AboutPage language={language} />);
    expect(document.documentElement.lang).toBe(language);
    expect(document.title).toBe(a.pageTitle);
    const headings = screen
      .getAllByRole('heading')
      .map((heading) => `${heading.tagName} ${heading.textContent}`);
    expect(headings).toEqual([
      `H1 ${a.title}`,
      `H2 ${a.coursesTitle}`,
      `H2 ${a.lessonTitle}`,
      `H2 ${a.signInTitle}`,
      `H2 ${a.friendTitle}`,
      `H2 ${a.dataTitle}`,
      `H3 ${t.account.privacyTitle}`,
    ]);
    expect(screen.getByRole('main')).toHaveTextContent(a.intro);
  });

  it('shows the twenty-six screenshots of its language (SCRUM-468: the streak window; SCRUM-241: Word search; SCRUM-299: Logic patterns; SCRUM-309: Bear picks a game; SCRUM-324: Pexeso; SCRUM-403: a subject screen, the Matching pairs menu; SCRUM-418: Number trail; SCRUM-426: the Pexeso-with-a-friend hub; SCRUM-434: the waiting room, a 4-player game and the end with a tie; SCRUM-444: the game choice and Trail race: waiting room, race, frozen board, recap; SCRUM-453: a joiner’s waiting room, the compact hub shots gone), lazily, sized and with alt text', () => {
    render(<AboutPage language={language} />);
    const images = screen.getAllByRole('img');
    expect(images.map((image) => image.getAttribute('src'))).toEqual(
      [
        'course',
        'subject',
        'small-maths',
        'take-away',
        'logic',
        'patterns',
        'matching-pairs-menu',
        'pexeso',
        'english',
        'wordsearch',
        'number-trail',
        'bear-picks',
        'summary',
        'app-bar',
        'streak-window',
        'leaderboard',
        'friends-games',
        'duo-hub',
        'duo-waiting',
        'duo-waiting-joiner',
        'duo-game',
        'duo-end',
        'race-waiting',
        'race-game',
        'race-frozen',
        'race-end',
      ].map((shot) => `/about/${language}/${shot}.webp`),
    );
    expect(SHOTS).toHaveLength(26);
    for (const [index, image] of images.entries()) {
      expect(image).toHaveAttribute('loading', 'lazy');
      // SCRUM-453: every shot is a 390 x 844 phone (the 320 x 568 compact hub shots are gone).
      expect(SMALL_SHOTS).toEqual([]);
      expect(image).toHaveAttribute('width', '390');
      expect(image).toHaveAttribute('height', '844');
      expect(image).toHaveAccessibleName(a.shots[SHOTS[index]].alt);
      expect(a.shots[SHOTS[index]].alt.length).toBeGreaterThan(30);
    }
    expect(new Set(images.map((image) => image.getAttribute('alt'))).size).toBe(26);
  });

  it('every picture file has the size the page gives it (SCRUM-426: 320 x 568 shots; none since SCRUM-453)', () => {
    for (const shot of SHOTS) {
      const file = readFileSync(
        resolve(process.cwd(), 'public', 'about', language, `${shot}.webp`),
      );
      expect([file.toString('latin1', 0, 4), file.toString('latin1', 8, 12)]).toEqual([
        'RIFF',
        'WEBP',
      ]);
      expect({ shot, ...webpSize(file) }).toEqual({ shot, ...shotSize(shot) });
    }
  });

  it('SCRUM-426: the Pexeso-with-a-friend text names the hub buttons as the app shows them, and the public list privacy', () => {
    const d = copy[language].duo;
    const friend = a.friend.join(' ');
    // SCRUM-434: "Games with friends" and Start (the waiting room) as the app shows them; the
    // other player is no longer "Friend" (players are named by colour).
    for (const label of [
      d.gamesTitle,
      d.startPrivate,
      d.startPublic,
      d.joinGame,
      d.publicTitle,
      d.start,
      t.again,
    ])
      expect(friend).toContain(label);
    expect(friend).not.toMatch(language === 'en' ? /“Friend”|for two/ : /„Kamarát“|pre dvoch/);
    expect(friend).toContain(language === 'en' ? '2 to 4 children' : '2 až 4 deti');
    // The old single Start / Join buttons are gone from the text.
    expect(friend).not.toContain(language === 'en' ? 'Start a game' : 'Začať hru');
    expect(friend).not.toMatch(language === 'en' ? /Join a game/ : /Pripojiť sa a/);
    const sent = a.friend.find((line) =>
      line.startsWith(language === 'en' ? 'What is sent: ' : 'Čo sa posiela: '),
    )!;
    expect(sent).toContain(
      language === 'en'
        ? 'A public game is shown to other players in the list of public games with only its code pictures, number of pictures, card set and number of players, while it waits for more players; a private game is never in the list.'
        : 'Verejnú hru vidia ostatní hráči v zozname verejných hier len s obrázkami kódu, počtom obrázkov, sadou kariet a počtom hráčov, kým čaká na ďalších hráčov; súkromná hra v zozname nikdy nie je.',
    );
    // SCRUM-434: the bear look of a signed-in child is sent and seen by the other players.
    expect(sent).toContain(
      language === 'en'
        ? 'and for a signed-in child the look of the bear (five numbers), which the other players in that game see. No names, nicknames or accounts.'
        : 'a pri prihlásenom dieťati vzhľad medvedíka (päť čísel), ktorý vidia ostatní hráči v tej hre. Žiadne mená, prezývky ani účty.',
    );
    // What we store (also on this page): one line about the public list, right after the rooms line.
    const privacy = t.account.privacy;
    const start =
      language === 'en' ? 'Public games (games with friends): ' : 'Verejné hry (hry s kamarátmi): ';
    const at = privacy.findIndex((line) => line.startsWith(start));
    expect(privacy.filter((line) => line.startsWith(start))).toHaveLength(1);
    expect(privacy[at - 1]).toMatch(
      language === 'en' ? /^Matching pairs with friends: / : /^Pexeso s kamarátmi: /,
    );
    // SCRUM-434: the other players see a signed-in child's bear look (never the nickname), kept
    // only while the game exists; guests show a plain bear. No line says bears are never sent.
    expect(privacy[at - 1]).toContain(
      language === 'en'
        ? 'When a signed-in child plays with friends, the other players in that game see the child’s bear (only how the bear looks, never the nickname), and the rooms server keeps it only while the game exists; without signing in, a plain bear is shown.'
        : 'Keď prihlásené dieťa hrá s kamarátmi, ostatní hráči v tej hre vidia jeho medvedíka (len to, ako medvedík vyzerá, nikdy nie prezývku) a server hier ho uchováva len dovtedy, kým hra existuje; bez prihlásenia sa ukáže obyčajný medvedík.',
    );
    expect(privacy.join(' ')).not.toMatch(/or bears|ani medvede/);
    expect(privacy[at]).toMatch(
      language === 'en' ? /and how many players are in it/ : /a s počtom hráčov v nej/,
    );
    expect(privacy[at]).toMatch(
      language === 'en'
        ? /code pictures, its number of pictures and its card set/
        : /obrázkami jej kódu, počtom obrázkov a sadou kariet/,
    );
    expect(privacy[at]).toMatch(
      language === 'en' ? /Private is never in the list/ : /Súkromná v zozname nikdy nie je/,
    );
    expect(privacy[at]).toMatch(
      language === 'en' ? /no names, nicknames or accounts/ : /žiadne mená, prezývky ani účty/,
    );
  });

  it('SCRUM-453: the settings are picked in the waiting room (both games), seen by the others, and sent only as the game’s settings', () => {
    const friend = a.friend.join(' ');
    expect(friend).toContain(
      language === 'en'
        ? 'While friends join, the child who started the game picks the settings in the waiting room: in Matching pairs the number of pictures (6, 10 or 15) and the cards, in Trail race the level.'
        : 'Kým sa kamaráti pripájajú, dieťa, ktoré hru založilo, vyberie v čakárni nastavenia: v Pexese počet obrázkov (6, 10 alebo 15) a karty, v Pretekoch na cestičke úroveň.',
    );
    expect(friend).toContain(
      language === 'en'
        ? 'The choice can be changed again before every round, also after Play again or Next game'
        : 'Výber sa dá zmeniť pred každým kolom, aj po Hrať znova alebo Ďalšia hra',
    );
    const sent = a.friend.find((line) =>
      line.startsWith(language === 'en' ? 'What is sent: ' : 'Čo sa posiela: '),
    )!;
    expect(sent).toContain(
      language === 'en'
        ? 'The chosen settings of a game (number of pictures and cards, or the level) go to the rooms server when the game is made and with each change in the waiting room; the other players see them, and for a public game the list too. Only this device remembers the last choice.'
        : 'Vybrané nastavenia hry (počet obrázkov a karty alebo úroveň) idú na server hier pri založení hry a pri každej zmene v čakárni; vidia ich ostatní hráči a pri verejnej hre aj zoznam. Posledný výber si pamätá len toto zariadenie.',
    );
    // The hub has no Pictures/Cards any more: no text says the list needs a small screen.
    expect(friend).not.toMatch(language === 'en' ? /On small screens/ : /Na malých obrazovkách/);
    expect(aboutCopy.en.friend.length).toBe(aboutCopy.sk.friend.length);
  });

  it('has exactly one picture file per screenshot, and no left-over files (SCRUM-403)', () => {
    const files = readdirSync(resolve(process.cwd(), 'public', 'about', language)).sort();
    expect(files).toEqual(SHOTS.map((shot) => `${shot}.webp`).sort());
  });

  it('links every screenshot to its full-size file in a new tab (O1)', () => {
    render(<AboutPage language={language} />);
    for (const [index, image] of screen.getAllByRole('img').entries()) {
      const link = image.closest('a')!;
      expect(link).toHaveAttribute('href', image.getAttribute('src'));
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener');
      expect(link).toHaveAccessibleName(`${a.shots[SHOTS[index]].alt} ${a.opensFull}`);
    }
  });

  it('"Full details" moves focus to the What we store heading (O3)', async () => {
    render(<AboutPage language={language} />);
    const heading = screen.getByRole('heading', {
      level: 3,
      name: copy[language].account.privacyTitle,
    });
    expect(heading).toHaveAttribute('tabindex', '-1');
    const link = screen.getByRole('link', { name: copy[language].account.privacyTitle });
    expect(link).toHaveAttribute('href', '#about-store');
    fireEvent.click(link);
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it('names every level exactly as its level menu does, in the menu tree (SCRUM-403)', () => {
    render(<AboutPage language={language} />);
    const items = screen.getAllByRole('listitem').map((item) => item.textContent);
    // All 30 games, numbered and named as their topic's level menu shows them (the app's own
    // source, src/topicMenus.ts, review L6).
    for (const game of ALL_GAMES) {
      const detail = (a.topicDetails[game.topic] as Partial<Record<number, string>>)[game.shown];
      const name = topicLevelName(t, game.topic, game.shown);
      expect(name).not.toBe('');
      expect(items).toContain(`${t.level} ${game.shown}: ${name}${detail ? ` (${detail})` : ''}`);
    }
    // The 4 approved renames, not the old names.
    expect(items).toContain(
      `${t.level} 1: ${t.tree.levels['what-comes-next'][1]} (${a.topicDetails['what-comes-next'][1]})`,
    );
    expect(items).toContain(
      `${t.level} 3: ${t.tree.levels['matching-pairs'][3]} (${a.topicDetails['matching-pairs'][3]})`,
    );
    expect(items).toContain(`${t.level} 2: ${t.tree.levels['pokemon-names'][2]}`);
    // Small maths and the maths topics: the app's level names (engine levels 0, 8, 9, 1-7).
    expect(items).toContain(`${t.level} 2: ${t.levels[8]} (${a.topicDetails['small-maths'][2]})`);
    expect(items).toContain(
      `${t.level} 2: ${t.levels[7]} (${a.topicDetails['multiply-divide'][2]})`,
    );
    // Subjects, then their topics, in Home / tree order.
    const strong = [...document.querySelectorAll('.about-courses strong')].map(
      (s) => s.textContent,
    );
    expect(strong).toEqual(
      MENU_TREE.flatMap((s) => [
        t.tree.subjects[s.id].name,
        ...s.topics.map((topic) => t.tree.topics[topic.id].name),
      ]),
    );
  });

  it('SCRUM-289 / SCRUM-299: the privacy list says the device remembers the Logic demos were seen', () => {
    render(<AboutPage language={language} />);
    const list = document.querySelector<HTMLElement>('.privacy-list')!;
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toContain(
      language === 'en'
        ? 'On this device the app remembers that the Logic demos (the bear’s way, the picture rows and the number trail) were seen; nothing is sent.'
        : 'Na tomto zariadení si aplikácia pamätá, že ukážky v Logike (cesta medveďa, rady obrázkov a číselná cestička) už boli pozreté; nič sa neodosiela.',
    );
  });

  it('names the age 5–9 (SCRUM-262)', () => {
    render(<AboutPage language={language} />);
    expect(screen.getByRole('main')).toHaveTextContent(
      language === 'en' ? 'children aged 5–9' : 'pre deti od 5 do 9 rokov',
    );
  });

  it('shows the full "What we store" list of the profile', () => {
    render(<AboutPage language={language} />);
    const page = document.body.textContent!;
    for (const line of t.account.privacy) expect(page).toContain(line);
    const list = document.querySelector('.privacy-list')!;
    expect(within(list as HTMLElement).getAllByRole('listitem')).toHaveLength(
      t.account.privacy.length - 1,
    );
    expect(screen.getByRole('link', { name: t.account.privacyTitle })).toHaveAttribute(
      'href',
      '#about-store',
    );
    expect(screen.getByRole('link', { name: 'mr.petermacko@gmail.com' }).getAttribute('href')).toBe(
      'mailto:mr.petermacko@gmail.com',
    );
  });

  it('keeps the bear surprise a surprise', () => {
    render(<AboutPage language={language} />);
    const page = document.body.textContent!.toLowerCase();
    for (const word of ['brum', 'grrr', copy.en.bearTap.toLowerCase(), 'tap the bear', 'ťukni'])
      expect(page).not.toContain(word);
  });

  it('has a top bar with the logo + Bearmatics (app in this language) and the language switch', () => {
    render(<AboutPage language={language} />);
    const bar = screen.getByRole('banner');
    // The bar comes before the page title; the old "Open Bearmatics" links are gone.
    expect(bar.compareDocumentPosition(screen.getByRole('heading', { level: 1 }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /open bearmatics|otvoriť/i }),
    ).not.toBeInTheDocument();
    const home = within(bar).getByRole('link', { name: 'Bearmatics' });
    expect(home).toHaveAttribute('href', `/?lang=${language}`);
    const logo = home.querySelector('img')!;
    expect(logo).toHaveAttribute('src', '/favicon.svg');
    expect(logo).toHaveAttribute('alt', '');
    expect(screen.getAllByRole('link', { name: 'Bearmatics' })).toHaveLength(1);
    const switcher = within(bar).getByRole('navigation', { name: 'Language / Jazyk' });
    const links = within(switcher).getAllByRole('link');
    // Full accessible names (EN/SK is only the short visible text on small screens).
    expect(
      links.map((link) => [
        link.getAttribute('lang'),
        link.querySelector('.about-lang-name')!.textContent,
        link.querySelector('[aria-hidden="true"]')!.textContent,
        link.getAttribute('href'),
      ]),
    ).toEqual([
      ['sk', 'Slovenčina', 'SK', '/about/sk'],
      ['en', 'English', 'EN', '/about/en'],
    ]);
    expect(within(switcher).getByRole('link', { name: 'Slovenčina' })).toBe(links[0]);
    expect(within(switcher).getByRole('link', { name: 'English' })).toBe(links[1]);
    expect(links.find((link) => link.getAttribute('aria-current') === 'page')).toHaveAttribute(
      'href',
      `/about/${language}`,
    );
  });
});

test('Settings links to the About page in the current app language', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  const dialog = screen.getByRole('dialog', { name: 'Settings' });
  expect(within(dialog).getByRole('link', { name: 'About Bearmatics' })).toHaveAttribute(
    'href',
    '/about/en',
  );
  fireEvent.click(within(dialog).getByRole('button', { name: 'Slovenčina' }));
  expect(within(dialog).getByRole('link', { name: 'O aplikácii' })).toHaveAttribute(
    'href',
    '/about/sk',
  );
});

test('the About link asks first when a lesson has unsaved work, and Stay keeps it', () => {
  render(<App />);
  openMathematics();
  fireEvent.click(screen.getByRole('button', { name: 'Let’s count' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '7' } });
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  const link = screen.getByRole('link', { name: 'About Bearmatics' });
  // Not followed: the leave question comes first.
  expect(fireEvent.click(link)).toBe(false);
  expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: 'Leave this trail?' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Keep practising' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('textbox')).toHaveValue('7');
});

test('the About link opens straight away when nothing would be lost', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  // Followed like any link (jsdom does not navigate): no leave question.
  expect(fireEvent.click(screen.getByRole('link', { name: 'About Bearmatics' }))).toBe(true);
  expect(screen.queryByRole('dialog', { name: 'Leave this trail?' })).not.toBeInTheDocument();
});

test.each([
  ['en', "Let's play", '/?lang=en'],
  ['sk', 'Poď hrať', '/?lang=sk'],
] as const)(
  'the bar has a blue "%s" play button into the game in the page language',
  (language, name, href) => {
    render(<AboutPage language={language} />);
    const bar = screen.getByRole('banner');
    const play = within(bar).getByRole('link', { name });
    expect(play).toHaveAttribute('href', href);
    expect(play).toHaveClass('about-play');
    // After the language switch, so it reads last in the bar.
    const links = within(bar).getAllByRole('link');
    expect(links.at(-1)).toBe(play);
    // The short arrow is decoration; the words stay the name.
    expect(within(play).getByText('»')).toHaveAttribute('aria-hidden', 'true');
  },
);

test.each([
  [
    'en',
    'It also shows how long the lesson took and about how long one exercise took. The time is not saved anywhere.',
  ],
  [
    'sk',
    'Uvidíš aj, ako dlho lekcia trvala a koľko asi trval jeden príklad. Čas sa nikam neukladá.',
  ],
] as const)('SCRUM-211: the %s About page explains the lesson time', (language, sentence) => {
  render(<AboutPage language={language} />);
  expect(screen.getByText(sentence)).toBeInTheDocument();
});

// SCRUM-468 (AC11): the streak is honey and warms up by itself; no unlock offer wording left.
test.each(['en', 'sk'] as const)(
  'SCRUM-468: the %s About page explains the honey streak, the window, drops, milestones and the automatic warm-up',
  (language) => {
    const a = aboutCopy[language];
    const t = copy[language].points;
    const streak = a.signIn.join(' ');
    const words =
      language === 'en'
        ? [
            'honey',
            'three jars',
            'beehive',
            'faded',
            'streak window',
            'drops',
            'freeze',
            'warms it up',
            '−N points',
            'keeps its number',
          ]
        : [
            'med',
            'poháre tri',
            'úľ',
            'bledší',
            'okno série',
            'kvapky',
            'zmrazia',
            'zohreje',
            '−N bodov',
            'nechá svoje číslo',
          ];
    for (const word of words) expect(streak).toContain(word);
    // The milestone days and the full screen's own line.
    expect(streak).toContain('6, 14, 30, 40, 60, 80');
    expect(streak).toContain(fill(t.milestone, { days: language === 'en' ? '30 days' : '30 dní' }));
    // No unlock offer anywhere on the page's own text.
    const all = JSON.stringify(a);
    expect(all).not.toMatch(language === 'en' ? /unlock/i : /odomkn/i);
    // The new streak window shot sits between the top bar and the leaderboard.
    expect(SHOTS.slice(SHOTS.indexOf('app-bar'), SHOTS.indexOf('app-bar') + 3)).toEqual([
      'app-bar',
      'streak-window',
      'leaderboard',
    ]);
    render(<AboutPage language={language} />);
    for (const line of a.signIn.filter((l) => /honey|\bmed\b/.test(l)))
      expect(screen.getByText(line)).toBeInTheDocument();
  },
);

test('SCRUM-258: the leaderboard sentence mentions the bear badge (EN and SK)', () => {
  expect(aboutCopy.en.signIn).toContain(
    'A leaderboard shows nickname, bear, bear badge, streak and points of players; you can hide yourself in the profile.',
  );
  expect(aboutCopy.sk.signIn).toContain(
    'Rebríček ukazuje prezývku, medveďa, medvedí odznak, sériu a body hráčov; v profile sa môžeš skryť.',
  );
});

test('SCRUM-281: the About page says Sign out and Delete account ask a grown-up question (EN and SK)', () => {
  expect(aboutCopy.en.signIn).toContain(
    'Sign out and Delete account first ask a question for a grown-up, so a child cannot press them by mistake.',
  );
  expect(aboutCopy.sk.signIn).toContain(
    'Pri odhlásení a zmazaní účtu sa najprv objaví otázka pre dospelého, aby to dieťa neurobilo omylom.',
  );
  for (const language of ['en', 'sk'] as const) {
    const { unmount } = render(<AboutPage language={language} />);
    expect(screen.getByText(aboutCopy[language].signIn.at(-1)!)).toBeInTheDocument();
    unmount();
  }
});

test.each([
  [
    'en',
    'Every level in the level menu shows a suggested age, for example 5–7. It is only a guide: every level can always be chosen.',
  ],
  [
    'sk',
    'Každá úroveň v ponuke úrovní ukazuje odporúčaný vek, napríklad 5–7. Je to len pomôcka: vybrať sa dá vždy každá úroveň.',
  ],
] as const)(
  'SCRUM-308: the %s About page says every level shows a suggested age',
  (language, sentence) => {
    render(<AboutPage language={language} />);
    expect(screen.getByText(sentence)).toBeInTheDocument();
    // Right after "Choose a level ...", in "How a lesson works".
    expect(aboutCopy[language].lesson.indexOf(sentence)).toBe(1);
  },
);

describe('SCRUM-403: the About text follows the menu tree (AC8)', () => {
  // Every text of the page, including every screenshot's caption and alt text.
  const texts = (language: 'en' | 'sk') => {
    const out: string[] = [];
    const walk = (value: unknown) => {
      if (typeof value === 'string') out.push(value);
      else if (value && typeof value === 'object') Object.values(value).forEach(walk);
    };
    walk(aboutCopy[language]);
    return out;
  };
  // The old course + level-number phrasings (grepped from the copy before SCRUM-403), and the
  // old screenshot alts' course wording ("five courses", "The Logic levels", "Levels 6, 7 and 8").
  const OLD = {
    en: [
      /\b(Logic|English|Maths)\W{0,3}levels?\s+\d/i,
      /\b(Logic|English|Maths) levels\b/,
      /\blevels?\s+6–8/i,
      /\blevels?\s+6, 7 and 8/i,
      /\blevels?\s+3 and 5/i,
      /\bon level [4-8]\b/i,
      /\(Pokémon names\)|\(Matching pairs\)/,
      /Logic: Matching pairs/,
      /\bcourses?\b/i,
    ],
    sk: [
      /(Logik|Angličtin|Matematik)\w*\W{0,3}(na\s+)?úrov/i,
      /Úrovne (Logiky|Matematiky|Angličtiny)\b/,
      /úrov\w*\s+6–8/i,
      /úrov\w*\s+6, 7 a 8/i,
      /úrovne 3 a 5/i,
      /na úrovni [4-8]\b/i,
      /z Logiky, úroveň/i,
      /\((Mená Pokémonov|Pexeso)\)/,
      /Logika: Pexeso/,
      /\bkurz/i,
    ],
  } as const;

  it.each(['en', 'sk'] as const)('%s: no old course + level-number wording', (language) => {
    const hits = texts(language).filter((text) => OLD[language].some((re) => re.test(text)));
    expect(hits).toEqual([]);
  });

  it.each(['en', 'sk'] as const)(
    '%s: the page names every subject and topic of the tree',
    (language) => {
      render(<AboutPage language={language} />);
      const page = document.body.textContent!;
      const { subjects, topics } = copy[language].tree;
      for (const subject of SUBJECTS) expect(page).toContain(subjects[subject].name);
      for (const topic of TOPICS) expect(page).toContain(topics[topic].name);
    },
  );

  it.each([
    [
      'en',
      'On the home screen choose a subject, then a topic, then a level and 5, 10 or 20 exercises (Matching pairs and Number trail have no count: one board is one game).',
    ],
    [
      'sk',
      'Na úvodnej obrazovke vyber predmet, potom tému, potom úroveň a 5, 10 alebo 20 príkladov (Pexeso a Číselná cestička nemajú počet: jedna hracia plocha je jedna hra).',
    ],
  ] as const)('%s: the path through the tree opens "How a lesson works"', (language, line) => {
    expect(aboutCopy[language].lesson[0]).toBe(line);
    render(<AboutPage language={language} />);
    // The tree's own intro, right above the subject list.
    expect(screen.getByText(aboutCopy[language].treeIntro).nextElementSibling).toHaveClass(
      'about-courses',
    );
  });

  it('the points line names the harder levels by topic (same rule as the multiplier table)', () => {
    expect(aboutCopy.en.signIn[2]).toContain(
      'The first play of the day of a harder level gives 1.5 times the points: levels 4–5 of Add & subtract, both levels of Multiply & divide, level 3 of Small maths and of Words, and level 2 of Pokémon names. Matching pairs and Number trail count as easy levels here; Honey hunt, What comes next? and Word search always give whole points.',
    );
    expect(aboutCopy.sk.signIn[2]).toContain(
      'Prvá hra dňa na ťažšej úrovni dáva 1,5-násobok bodov: v Sčítaní a odčítaní úrovne 4–5, v Násobení a delení obe úrovne, v Malej matematike a v Slovíčkach úroveň 3 a v Menách Pokémonov úroveň 2. Pexeso a Číselná cestička sa tu počítajú ako ľahké úrovne; Cesta k medu, Čo príde ďalej? a Osemsmerovka dávajú vždy celé body.',
    );
    // The easy levels it names drop like every repeated level (plays 3-4 half, 5+ a quarter).
    for (const shown of [1, 2, 3, 4])
      expect([1, 2, 3, 4, 5].map((play) => multiplierFor('number-trail', shown, play))).toEqual([
        1, 1, 0.5, 0.5, 0.25,
      ]);
    // The levels it calls harder are exactly the ★ rows of the table (first play × 1.5).
    const harder = ALL_GAMES.filter((g) => multiplierFor(g.topic, g.shown, 1) === 1.5).map(
      (g) => `${g.topic} ${g.shown}`,
    );
    expect(harder).toEqual([
      'small-maths 3',
      'add-subtract 4',
      'add-subtract 5',
      'multiply-divide 1',
      'multiply-divide 2',
      'pokemon-names 2',
      'words 3',
    ]);
  });
});

describe('SCRUM-418: Number trail on the About page', () => {
  const COPY = {
    en: {
      details: [
        'Level 1: 4×4 (16 squares, ages 5–6)',
        'Level 2: 4×4 with walls (walls block the way, ages 5–7)',
        'Level 3: 6×6 (36 squares, ages 5–8)',
        'Level 4: 6×6 with walls (walls block the way, ages 6–9)',
      ],
      lesson: [
        'In Number trail, your child draws one line with a finger or the mouse through every square of the board, passing the numbers in order: 1, 2, 3 … On levels 2 and 4 walls block the way. Every board is new.',
        'Dragging back along the line shortens it, a tap on the line cuts it back to that square, and a tap on a square next to its end adds that square; Start again clears the line. On a keyboard the arrow keys draw and Backspace takes back the last step.',
        'Next step removes the wrong part of the line and lights up the next square; a board finished with its help gives fewer points. A short picture demo shows how at the first Number trail lesson on a device; Show me plays it again any time.',
      ],
      points:
        'In Number trail a finished board gives 5 points on levels 1–2 and 10 points on levels 3–4; with Next step it gives 3 or 5 points.',
    },
    sk: {
      details: [
        'Úroveň 1: 4×4 (16 políčok, vek 5–6)',
        'Úroveň 2: 4×4 so stenami (cez stenu sa nedá prejsť, vek 5–7)',
        'Úroveň 3: 6×6 (36 políčok, vek 5–8)',
        'Úroveň 4: 6×6 so stenami (cez stenu sa nedá prejsť, vek 6–9)',
      ],
      lesson: [
        'V Číselnej cestičke dieťa prstom alebo myšou nakreslí jednu čiaru cez všetky políčka tabule a prejde pritom čísla po poradí: 1, 2, 3 … Na úrovniach 2 a 4 stoja v ceste steny. Každá tabuľa je nová.',
        'Keď dieťa ťahá späť po čiare, čiara sa skracuje; ťuknutie na čiaru ju skráti po toto políčko a ťuknutie na políčko vedľa jej konca ho pridá; Začať znova čiaru zmaže. Na klávesnici kreslia šípky a Backspace vráti posledný krok.',
        'Ďalší krok odstráni nesprávnu časť čiary a rozsvieti ďalšie políčko; tabuľa dokončená s jeho pomocou dá menej bodov. Krátka obrázková ukážka ukáže ako pri prvej lekcii Číselnej cestičky na zariadení; tlačidlo Ukáž mi ju kedykoľvek zopakuje.',
      ],
      points:
        'V Číselnej cestičke dá dokončená tabuľa 5 bodov na úrovniach 1–2 a 10 bodov na úrovniach 3–4; s pomocou Ďalšieho kroku 3 alebo 5 bodov.',
    },
  } as const;

  it.each(['en', 'sk'] as const)(
    '%s: the four levels with details, how to draw, Next step and points',
    (language) => {
      const c = COPY[language];
      render(<AboutPage language={language} />);
      const items = screen.getAllByRole('listitem').map((item) => item.textContent);
      for (const line of c.details) expect(items).toContain(line);
      // After Word search, as in the menu tree; points after the Matching pairs points line.
      const lesson = aboutCopy[language].lesson;
      const at = lesson.indexOf(c.lesson[0]);
      expect(lesson.slice(at, at + 3)).toEqual(c.lesson);
      expect(lesson[at - 1]).toMatch(language === 'en' ? /^In Word search/ : /^V Osemsmerovke/);
      for (const line of c.lesson) expect(items).toContain(line);
      const signIn = aboutCopy[language].signIn;
      expect(signIn[signIn.indexOf(c.points) - 1]).toMatch(
        language === 'en' ? /^In Matching pairs a game/ : /^V Pexese dáva hra/,
      );
      expect(items).toContain(c.points);
      // The names it uses are the app's own button names.
      const trail = copy[language].trail;
      expect(c.lesson[1]).toContain(trail.startAgain);
      expect(c.lesson[2]).toContain(trail.nextStep);
      expect(c.points).toContain(language === 'en' ? trail.nextStep : 'Ďalšieho kroku');
    },
  );
});

test.each([
  [
    'en',
    'Every menu and page of the app has its own web address, so it can be bookmarked or shared. A lesson’s address opens its level menu; the lesson starts with a tap.',
  ],
  [
    'sk',
    'Každá ponuka a stránka aplikácie má vlastnú webovú adresu, takže sa dá uložiť medzi záložky alebo poslať ďalej. Adresa lekcie otvorí ponuku jej úrovne; lekcia sa začne až ťuknutím.',
  ],
] as const)(
  'SCRUM-377: the %s About page says menus and pages have their own address, next to the intro',
  (language, line) => {
    render(<AboutPage language={language} />);
    const said = screen.getByText(line);
    // Right after the intro (about the whole app), not in "How a lesson works".
    expect(said.previousElementSibling).toHaveClass('about-intro');
    expect(aboutCopy[language].lesson.some((item) => item.includes('web'))).toBe(false);
  },
);

// SCRUM-444 (Peter's decision): Cloudflare observability is on for the rooms server, so What
// we store and the About page say plainly what its logs keep; the old "codes are not logged"
// claim is gone everywhere; race times are seen by the room and kept only while it exists.
describe.each([
  [
    'en',
    {
      race: 'Trail race with friends: the other players in the room see each player’s race times; the server keeps them only while the room exists, together with the race’s level and puzzle and each player’s finished trail, and deletes them with the room. A trail that is still being drawn stays only in this browser tab, so a reload can bring it back.',
      logs: 'Rooms server logs: Cloudflare, which runs the rooms server, keeps a standard log entry for each connection for 7 days. It holds the connection’s web address (with the game code, the random number of the browser tab and the numbers of your bear’s look), the connection’s IP address with Cloudflare’s estimate of its location (country, city, postal code, approximate coordinates and internet provider), and the browser’s name. The logs never hold game moves, drawn trails, times or names.',
      about:
        'Cloudflare, which runs the rooms server, keeps a standard log of each connection for 7 days: the game code, the random tab number and the numbers of the bear’s look in its web address, the IP address with Cloudflare’s estimate of its location (country, city, postal code, approximate coordinates, internet provider) and the browser’s name; never game moves, drawn trails, times or names.',
      old: /not logged|are not stored in logs/i,
    },
  ],
  [
    'sk',
    {
      race: 'Preteky na cestičke s kamarátmi: ostatní hráči v hre vidia časy pretekov každého hráča; server ich uchováva len dovtedy, kým hra existuje, spolu s úrovňou pretekov, ich tabuľou a dokončenou cestičkou každého hráča, a zmaže ich spolu s hrou. Cestička, ktorá sa ešte kreslí, zostáva len v tejto karte prehliadača, aby sa po obnovení stránky dala vrátiť.',
      logs: 'Záznamy servera hier: Cloudflare, na ktorom server hier beží, uchováva 7 dní bežný záznam o každom pripojení. Je v ňom webová adresa pripojenia (s kódom hry, náhodným číslom karty prehliadača a číslami vzhľadu tvojho medvedíka), IP adresa pripojenia s jej približnou polohou podľa Cloudflare (krajina, mesto, PSČ, približné súradnice a poskytovateľ internetu) a názov prehliadača. Ťahy v hre, nakreslené cestičky, časy ani mená v záznamoch nikdy nie sú.',
      about:
        'Cloudflare, na ktorom server hier beží, uchováva 7 dní bežný záznam o každom pripojení: v jeho webovej adrese kód hry, náhodné číslo karty prehliadača a čísla vzhľadu medvedíka, ďalej IP adresu s približnou polohou podľa Cloudflare (krajina, mesto, PSČ, približné súradnice, poskytovateľ internetu) a názov prehliadača; nikdy nie ťahy v hre, nakreslené cestičky, časy ani mená.',
      old: /nezapisujú|nezaznamenáva/i,
    },
  ],
] as const)('SCRUM-444: rooms logs and race times in %s', (language, c) => {
  const privacy = copy[language].account.privacy;
  it('What we store: the race line and the logs line come right after the public games line', () => {
    const at = privacy.findIndex((line) =>
      line.startsWith(language === 'en' ? 'Public games (' : 'Verejné hry ('),
    );
    expect(privacy.slice(at + 1, at + 3)).toEqual([c.race, c.logs]);
  });
  it('the About page says the same about the logs, and the old claim is gone everywhere', () => {
    expect(aboutCopy[language].friend.join(' ')).toContain(c.about);
    for (const text of [privacy.join(' '), JSON.stringify(aboutCopy[language])])
      expect(text).not.toMatch(c.old);
    render(<AboutPage language={language} />);
    expect(screen.getByText(c.logs)).toBeInTheDocument();
  });
  it('the friends section names both games and Trail race with the words the app shows', () => {
    const a = aboutCopy[language];
    const r = copy[language].duo.race;
    expect(a.friendTitle).toContain(copy[language].duo.pexesoTitle);
    expect(a.friendTitle).toContain(r.title);
    const friend = a.friend.join(' ');
    for (const word of [r.nextGame, r.waitingOthers, r.dnf, r.solving, '3-2-1'])
      expect(friend).toContain(word);
    expect(friend).toContain(
      language === 'en'
        ? '3 minutes on the 4×4 levels, 6 minutes on the 6×6 levels'
        : '3 minúty na úrovniach 4×4, 6 minút na úrovniach 6×6',
    );
    expect(friend).toContain(
      language === 'en'
        ? 'equal seconds share a place'
        : 'pri rovnakých sekundách sa o miesto delia',
    );
    expect(friend).toContain(language === 'en' ? 'Start again' : 'Začať znova');
    expect(friend).toMatch(
      language === 'en' ? /no Next step and no Show me/ : /Ďalší krok ani Ukáž mi/,
    );
    expect(friend).toContain(
      language === 'en'
        ? 'In Trail race the fastest player (a tie at the top too) gets 2 points and every other player still in the race 1 point'
        : 'V Pretekoch na cestičke dostane najrýchlejší hráč (aj pri zhode na prvom mieste) 2 body a každý ďalší hráč, ktorý v pretekoch zostal, 1 bod',
    );
  });
});

/** Width and height of a WebP file from its first chunk (lossy VP8, lossless VP8L or VP8X). */
function webpSize(file: Buffer): { width: number; height: number } {
  const chunk = file.toString('latin1', 12, 16);
  if (chunk === 'VP8 ')
    return { width: file.readUInt16LE(26) & 0x3fff, height: file.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L') {
    const bits = file.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X')
    return { width: file.readUIntLE(24, 3) + 1, height: file.readUIntLE(27, 3) + 1 };
  throw new Error(`unknown WebP chunk ${chunk}`);
}
