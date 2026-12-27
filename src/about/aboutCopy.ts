import type { Language } from '../i18n';

/**
 * Screenshot names by About page section, in page order: public/about/<language>/<name>.webp (made
 * by scripts/about-screenshots.mjs). SCRUM-423: the page shows these groups, SHOTS joins them.
 */
export const SHOT_GROUPS = {
  // SCRUM-403: Home and a subject's screen (Logic and its three topics).
  home: ['course', 'subject'],
  courses: [
    'small-maths',
    'take-away',
    'logic',
    'patterns',
    // SCRUM-324: a Pexeso board; SCRUM-403: the Matching pairs level menu (Memory) with Cards.
    'matching-pairs-menu',
    'pexeso',
    'english',
    'wordsearch',
    // SCRUM-418: a Number trail board with half a line.
    'number-trail',
  ],
  // SCRUM-309: the next-game screen of "Bear picks a game" (in "How a lesson works").
  lesson: ['bear-picks', 'summary'],
  // SCRUM-468: the streak window (honey) between the top bar and the leaderboard.
  signIn: ['app-bar', 'streak-window', 'leaderboard'],
  // SCRUM-426: the Pexeso-with-a-friend hub with the public games list (inline), the compact
  // Public games button of a small phone and its window; SCRUM-434: the waiting room with 4
  // bears, a 4-player game and the end screen with a tie at the top; SCRUM-444: the game choice
  // first, then Trail race: the waiting room with the level choice, a race with one bear
  // finished, my frozen board and the recap with a tie at the top. SCRUM-453: the hub without
  // Pictures/Cards (small phones show the list on the page now, so the compact button and window
  // shots are gone), the creator's waiting room with Pictures and Cards and a joiner's read-only
  // line.
  friend: [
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
  ],
} as const;

/** Every screenshot name, in page order (pure: dropped from the bundle, where only tests use it). */
export const SHOTS = /* @__PURE__ */ Object.values(SHOT_GROUPS).flat();
export type Shot = (typeof SHOTS)[number];

/** Size of every screenshot (390 x 844 phone, portrait) except SMALL_SHOTS. */
export const SHOT_SIZE = { width: 390, height: 844 } as const;
/**
 * SCRUM-426: shots taken on a small phone are 320 x 568 (the same list in
 * scripts/about-screenshots.mjs). None since SCRUM-453: the compact hub shots are gone.
 */
export const SMALL_SHOT_SIZE = { width: 320, height: 568 } as const;
export const SMALL_SHOTS: readonly Shot[] = [];
export const shotSize = (shot: Shot) => (SMALL_SHOTS.includes(shot) ? SMALL_SHOT_SIZE : SHOT_SIZE);

type ShotCopy = { caption: string; alt: string };

/**
 * About page text (SCRUM-218, approved by Peter). Course, level and "What we store" texts are not
 * repeated here: the page takes them from the app's copy (src/i18n.ts), so they stay one source.
 * Level details are the short explanations in brackets after each level name.
 */
export const aboutCopy = {
  en: {
    title: 'About Bearmatics',
    pageTitle: 'About Bearmatics',
    intro:
      'Bearmatics is a free learning app for children aged 5–9, in Slovak and English. A friendly bear guides your child through short lessons in maths, logic, memory and English. It runs in a web browser on phones, tablets, foldable phones and computers – nothing to install, no ads.',
    // SCRUM-377: web addresses (about the whole app, so next to the intro; a lesson's address
    // opens its level menu).
    addresses:
      'Every menu and page of the app has its own web address, so it can be bookmarked or shared. A lesson’s address opens its level menu; the lesson starts with a tap.',
    languages: 'Language / Jazyk',
    play: "Let's play",
    opensFull: '(full size, opens in a new tab)',
    // SCRUM-403: the menu tree; level names come from the app (src/i18n/menuTree.ts and the
    // course copy), details are the short explanations in brackets after each level name.
    coursesTitle: 'Subjects and topics',
    treeIntro:
      'The home screen shows four subjects. Each subject has its topics, and each topic its levels:',
    topicLeads: {
      'small-maths': 'with pictures for the youngest',
      words: '21 school words spoken in a British voice',
      'pokemon-names': 'the names of 60 Pokémon in three groups',
    },
    topicDetails: {
      'small-maths': {
        1: 'add up to 6',
        2: 'take pictures out of a basket, up to 6',
        3: 'add two dice, results 7–12',
      },
      'add-subtract': {
        1: 'up to 10',
        2: 'add and subtract up to 10',
        3: 'up to 20',
        4: 'up to 20',
        5: 'up to 100',
      },
      'multiply-divide': { 1: 'multiply with 1–5', 2: 'multiply and divide with 1–10' },
      'honey-hunt': {
        1: 'plan the way with arrows, up to 4 steps',
        2: 'stones stand in the way: find the free way, up to 6 steps',
      },
      'what-comes-next': {
        1: 'two pictures take turns: pick the picture that comes next',
        2: 'a row of 2 or 3 pictures with a gap at the end or inside: pick the missing picture',
        3: 'groups that grow or shrink by one, or an arrow that turns a quarter turn: pick what comes next',
      },
      'word-search': {
        1: 'the words are listed below the grid; they go left to right or top to bottom',
        2: 'listen to the words, then find them',
        3: 'words also go backwards and diagonally',
      },
      'matching-pairs': {
        1: '12 cards: turn two cards at a time and find the pairs',
        2: '20 cards',
        3: '30 cards',
      },
      // SCRUM-413: the board sizes are the level names; ages as in the level menu.
      'number-trail': {
        1: '16 squares, ages 5–6',
        2: 'walls block the way, ages 5–7',
        3: '36 squares, ages 5–8',
        4: 'walls block the way, ages 6–9',
      },
      'pokemon-names': {},
      words: {},
    },
    lessonTitle: 'How a lesson works',
    lesson: [
      // SCRUM-403: the menu tree (Home → subject → topic → levels).
      'On the home screen choose a subject, then a topic, then a level and 5, 10 or 20 exercises (Matching pairs and Number trail have no count: one board is one game).',
      // SCRUM-308: the age badge in the level menus.
      'Every level in the level menu shows a suggested age, for example 5–7. It is only a guide: every level can always be chosen.',
      // SCRUM-309
      'Or let the bear choose: “Bear picks a game” asks your child’s age once (5, 6, 7, 8 or 9+) and then offers one random game for that age after another, never the same game twice in a row. “Choose another” shows a different game; there your child also picks 5, 10 or 20 exercises. Signed in, these lessons give 1.5 times the points, on top of the daily rule below.',
      'Answer with the on-screen number pad or the keyboard. A wrong answer can simply be tried again.',
      'In Maths, hints show the problem in smaller steps.',
      'In Honey hunt, your child plans the bear’s way to the honey with arrows and then presses Go. A short picture demo shows how at the first Honey hunt lesson on a device; Show me plays it again any time.',
      'In “What comes next?”, your child looks at a row of pictures and taps the picture that belongs in the “?” place. A wrong picture gets a red mark and another one can be tried. A short picture demo shows how at the first such lesson on a device; Show me plays it again any time.',
      // SCRUM-324
      'In Matching pairs, your child turns over two cards at a time and finds every pair of pictures (pictures only, no reading). Two cards that are not a pair turn back after a moment. A short help (the “i” button) explains the rule; the board is shuffled anew for every game.',
      // SCRUM-390
      'Matching pairs has two card sets: your child picks one under “Cards” in the level menu, and this device remembers the choice. The Pokémon set has 60 characters; every board deals 6, 10 or 15 of them at random.',
      // SCRUM-395
      'In Pokémon names, your child sees a Pokémon picture and taps its name: 2 names to choose from on level 1, 4 on level 2. A name is spoken when it is tapped; nothing plays by itself.',
      // SCRUM-472
      'Under “Characters” in the Pokémon names menu your child picks one of three groups: Favourites, Secrets of the Jungle or Mewtwo Strikes Back. All the pictures and names of the lesson come from that group, and this device remembers the choice.',
      // SCRUM-481; the price credit goes with the prices (README).
      'After the right answer in Pokémon names, the “i” button beside the picture opens a small window about the character: its type, its strengths, and how big and heavy it is compared with a child.',
      'Card prices: Cardmarket, via TCGdex (CC BY-SA 4.0), December 2026.',
      'In Word search, your child taps the first and then the last letter of a word. Each grid hides 5 words; a lesson of 5, 10 or 20 words has 1, 2 or 4 new grids. A word counts on the first try when no wrong pair was tapped before it.',
      // SCRUM-413
      'In Number trail, your child draws one line with a finger or the mouse through every square of the board, passing the numbers in order: 1, 2, 3 … On levels 2 and 4 walls block the way. Every board is new.',
      'Dragging back along the line shortens it, a tap on the line cuts it back to that square, and a tap on a square next to its end adds that square; Start again clears the line. On a keyboard the arrow keys draw and Backspace takes back the last step.',
      'Next step removes the wrong part of the line and lights up the next square; a board finished with its help gives fewer points. A short picture demo shows how at the first Number trail lesson on a device; Show me plays it again any time.',
      'Exercises that needed more tries come back in a short review round.',
      'The summary shows how many were right on the first try without hints.',
      'It also shows how long the lesson took and about how long one exercise took. The time is not saved anywhere.',
      'Mute switches the sounds off; English words and Pokémon names are always spoken.',
    ],
    signInTitle: 'Signing in (optional)',
    signIn: [
      'Everything works without an account.',
      'Sign in with Google or a username and password to collect points: 1 point for each exercise right on the first try in a finished lesson.',
      'An easy level played again on one day gives fewer points: from the 3rd play half, from the 5th play a quarter (rounded up). The first play of the day of a harder level gives 1.5 times the points: levels 4–5 of Add & subtract, both levels of Multiply & divide, level 3 of Small maths and of Words, and level 2 of Pokémon names. Matching pairs and Number trail count as easy levels here; Honey hunt, What comes next? and Word search always give whole points. A small sign in the level menu shows this for the next play: ★, 1/2 or 1/4.',
      // SCRUM-324
      'In Matching pairs a game gives as many points as it has pairs. Memory counts, not luck: a miss costs a point only when the matching card of the first card turned had already been seen; the first 1, 2 or 3 such misses (the hearts) are free, and a game always gives at least 1 point.',
      // SCRUM-413
      'In Number trail a finished board gives 5 points on levels 1–2 and 10 points on levels 3–4; with Next step it gives 3 or 5 points.',
      // SCRUM-468: the honey streak (SCRUM-461), automatic warm-up (SCRUM-467).
      'Points grow your bear badge. Play every day to build a streak, shown as honey: every day with a finished lesson adds honey to the jar; from 30 days there are three jars, and at 120 days a whole beehive. Until today’s lesson the honey looks faded.',
      'Tap the honey to open the streak window: it shows how many days are left to the next jar. On the summary of a new day, honey drops fall into the jar; on days 6, 14, 30, 40, 60, 80 and 120 the jars fill up on a full screen (“30 days in a row!”).',
      'Missed days (up to 7) freeze the honey. The next finished lesson warms it up by itself for a few points (at most 10 for each missed day), shown as “−N points”, and the streak keeps its number. After more than 7 missed days the streak starts again at 1.',
      'A leaderboard shows nickname, bear, bear badge, streak and points of players; you can hide yourself in the profile.',
      'The profile is only a nickname and a bear your child dresses from parts (fur, background, something for the head, neck and eyes); the bear look is stored as five numbers, no photo or real name. The account can be deleted any time.',
      'Sign out and Delete account first ask a question for a grown-up, so a child cannot press them by mistake.',
    ],
    // SCRUM-373: Matching pairs with a friend (SCRUM-368); SCRUM-434: 2-4 players, "Games with
    // friends", the waiting room with bears and Start, seat colours, the ranking; SCRUM-444: two
    // games (the game choice), Trail race.
    friendTitle: 'Games with friends: Matching pairs and Trail race',
    friend: [
      // SCRUM-426: Private or Public start, the public games list, Join private game.
      'In “Games with friends” (the last card on the home screen) 2 to 4 children play together, each on their own device. First they choose a game: Matching pairs or Trail race. One child taps Private or Public and gets a 4-digit code (every digit has its own animal picture). For a private game, the others tap Join private game and type the code. A public game also shows up in the list of public games on other players’ screens, with the number of players, and one tap on it joins the game, so children who do not know each other may play together. On a phone held sideways (and with very large text) the list opens in a window from the Public games button.',
      'First everyone meets in a waiting room: each player is a bear in a frame of their own colour and shape, by the order of joining – red ●, blue ▲, yellow ■, green ★ – the same on every device. A signed-in child shows the bear dressed in the profile, without signing in it is a plain bear; your own frame also says “You”. As soon as at least one friend is there, the child who started the game taps Start; after that nobody else can join.',
      // SCRUM-453: the game's settings are chosen in the waiting room (both games).
      'While friends join, the child who started the game picks the settings in the waiting room: in Matching pairs the number of pictures (6, 10 or 15) and the cards, in Trail race the level. The others see the choice in one line (with the card back) and a screen reader announces each change. The choice can be changed again before every round, also after Play again or Next game, and this device remembers it for the next game started on it.',
      'In Matching pairs, a row of the bears above the cards shows the pairs of each player, and the bear on turn glows on every device. The players take turns in that order; a pair found means another go. Other players are called only by their colour (“Blue player is playing”): there are no names and no chat. A player whose device drops out is shown grey and skipped until back. At the end the bears are ranked by their pairs (a tie shares the place), and Play again takes everyone back to the waiting room.',
      // SCRUM-444: Trail race with friends.
      'In Trail race, everyone solves the same Number trail at the same moment, as fast as they can. In the waiting room the child who started the game picks the level (1–4, as in Number trail; the others see the choice). After Start a 3-2-1 countdown runs on every device, and only then the new puzzle appears for everyone. A clock shows the time and the time limit: 3 minutes on the 4×4 levels, 6 minutes on the 6×6 levels. There is no help in the race (no Next step and no Show me); Start again clears the line.',
      'The row of bears shows how the others are doing: “solving…”, or a tick with their time as soon as they finish. A finished board freezes with its trail and time and says “Waiting for the others…”. The race ends when everyone still playing has finished or the time is up (“didn’t finish”); a player who leaves with Back is not waited for. The rooms server measures the times, not the devices.',
      'At the end the bears are ranked by their time in whole seconds: equal seconds share a place, then come the players who did not finish, and players who left come last. Next game takes everyone back to the waiting room, and every round has a new puzzle.',
      'What is sent: only the game itself (the card set, which cards are turned, the pairs of each player) and the code, to a separate Bearmatics rooms server (also on Cloudflare; in Trail race the level, the puzzle, each finished trail and the times, which the other players in the room see), and for a signed-in child the look of the bear (five numbers), which the other players in that game see. No names, nicknames or accounts. A public game is shown to other players in the list of public games with only its code pictures, number of pictures, card set and number of players, while it waits for more players; a private game is never in the list. A public Trail race shows its level instead of pictures and cards. The chosen settings of a game (number of pictures and cards, or the level) go to the rooms server when the game is made and with each change in the waiting room; the other players see them, and for a public game the list too. Only this device remembers the last choice.',
      'How long: a game is deleted 10 minutes after all players left, at the latest 2 hours after it started; a waiting room nobody starts goes after 10 minutes. Cloudflare, which runs the rooms server, keeps a standard log of each connection for 7 days: the game code, the random tab number and the numbers of the bear’s look in its web address, the IP address with Cloudflare’s estimate of its location (country, city, postal code, approximate coordinates, internet provider) and the browser’s name; never game moves, drawn trails, times or names. Nothing goes to third parties. To stop code guessing, wrong codes and new games are counted for one minute (games still waiting for a friend until they start, at most 10 minutes), in memory only, by a shortened scrambled form of the connection address (never stored).',
      'Signed in, a finished game gives 2 points for the most pairs (a tie at the top too) and 1 point otherwise, once per game on each device; it counts for the streak. A game left before the end gives nothing. In Trail race the fastest player (a tie at the top too) gets 2 points and every other player still in the race 1 point, also without finishing in time; once per round.',
    ],
    dataTitle: 'Your data',
    data: [
      'Without an account nothing about your child is stored on our server.',
      'With an account we store only what is needed for points, badge and streak.',
    ],
    dataLast: 'No ads, no selling or sharing of data. Full details:',
    shots: {
      course: {
        caption: 'Choosing a subject',
        alt: 'Bearmatics on a phone: the bear, the Bear picks a game button, the four subjects Maths, Logic, Memory and English, and Games with friends.',
      },
      subject: {
        caption: 'A subject and its topics',
        alt: 'The Logic screen with its four topics Honey hunt, What comes next?, Word search and Number trail, each with a short line and its suggested ages.',
      },
      'bear-picks': {
        caption: 'Bear picks a game',
        alt: 'The game the bear picked for a 7-year-old: Level 3 of Small maths, Up to 12, ages 5–7, the star for one and a half times the points and × 1.5, the choice of 5, 10 or 20 exercises and the buttons Play, Choose another, Stop and Change age (7).',
      },
      'small-maths': {
        caption: 'Small maths: count the pictures',
        alt: 'A Small maths exercise: two groups of pictures to add, with the number pad below.',
      },
      'take-away': {
        caption: 'Small maths: take away',
        alt: 'A take-away exercise: pictures in a basket, some of them taken out, and the number pad.',
      },
      logic: {
        caption: 'Honey hunt: guide the bear around the stones to the honey',
        alt: 'A Honey hunt level 2 exercise: a 4 by 4 grid with the bear, a honey pot and two stones, six planned arrows, the arrow buttons and Go.',
      },
      patterns: {
        caption: 'Logic: what comes next?',
        alt: 'A “What comes next?” level 1 exercise: a row of two pictures taking turns, a dashed question mark place at the end and three pictures to choose from.',
      },
      'matching-pairs-menu': {
        caption: 'Memory: the Matching pairs levels',
        alt: 'The Matching pairs levels in Memory, each with its suggested age: Level 1 · 6 pictures, Level 2 · 10 pictures and Level 3 · 15 pictures; Level 2 is chosen, and instead of an exercise count there is the Cards choice with Classic chosen.',
      },
      pexeso: {
        caption: 'Memory: Matching pairs',
        alt: 'A Matching pairs game with 6 pictures: 12 cards in 3 columns, the pairs found so far in green, two cards just turned over and the rest face down with a paw on the back; above them the number of pairs found, the points for this game and a heart.',
      },
      english: {
        caption: 'English: listen and choose',
        alt: 'An English listen-and-choose exercise: a speaker button and four word buttons.',
      },
      wordsearch: {
        caption: 'Word search: find the words',
        alt: 'A Word search exercise: a 6 by 6 grid of capital letters with two found words coloured, and the five words below it, two of them struck through.',
      },
      'number-trail': {
        caption: 'Number trail: draw one line through the numbers',
        alt: 'A Number trail level 2 game: a 4 by 4 board with the numbers 1 to 4 and walls, a line drawn from 1 past 2 through 8 of the 16 squares, and the buttons Next step, Start again and Show me.',
      },
      summary: {
        caption: 'Lesson summary',
        alt: 'The end of a lesson: exercises right on the first try without hints, the lesson time, new points and the streak: a honey jar with 5 days.',
      },
      'app-bar': {
        caption: 'Bear badge, points and streak',
        alt: 'The Add & subtract levels in Maths, each with its suggested age; at the top the bear badge with the points and the honey jar of the streak of a test player.',
      },
      'streak-window': {
        caption: 'Streak window',
        alt: 'The streak window opened from the honey in the top bar: a jar with a little honey, “5 days in a row. 1 more day to the next jar!”',
      },
      leaderboard: {
        caption: 'Leaderboard',
        alt: 'The leaderboard with made-up players, their bear badges and honey streaks (a beehive, three jars, a frozen jar): places 1 to 10, two players sharing place 3, then places 12 to 14 with the test player Demo Bear at place 13.',
      },
      'friends-games': {
        caption: 'Games with friends: choose a game',
        alt: 'The Games with friends screen on a phone: Choose a game, with two buttons: Matching pairs (6, 10 or 15 pictures: take turns finding the pairs) and Trail race (Everyone draws the same trail against the clock).',
      },
      'duo-hub': {
        caption: 'Matching pairs with friends: public games',
        alt: 'The Play with friends screen on a phone: Start a game with the buttons Private and Public, the list of public games with two waiting games, each with its 4-digit code (an animal picture for every digit) and a small bear with its players: a Matching pairs game with 10 pictures, 2/4 and the card back, and a Trail race at L3 with 1/4 and the race picture; 2 games waiting, Join private game and the points rule.',
      },
      'duo-waiting': {
        caption: 'The waiting room: the creator picks pictures and cards',
        alt: 'The waiting room of the child who started the game, on a phone: Your game code with the 4-digit code and its animal pictures, then the bears in frames of their colours: the red frame with the circle holds your own bear and the word You, then the blue triangle, the yellow square and a free place; below them Pictures with 6 (chosen), 10 and 15 pictures, Cards with Classic (chosen) and Pokémon, each with its card back, and the Start button.',
      },
      'duo-waiting-joiner': {
        caption: 'A friend in the waiting room sees the choice',
        alt: 'The same waiting room on a friend’s phone: the code, the three bears with You in the blue frame, then one line with the Classic card back: 6 pictures · Classic cards, and Waiting for the creator to start….',
      },
      'duo-game': {
        caption: 'A game of 4 players',
        alt: 'A Matching pairs game of 4 players on a phone: the row of bears above the cards with each one’s pairs (You 2, blue 1, yellow 1, green 0); the blue bear glows, the line says Blue player is playing, and the green bear is grey with an hourglass (away). Found cards carry the colour and shape of the player who found them; one card is turned over.',
      },
      'duo-end': {
        caption: 'The end: a tie at the top',
        alt: 'The end screen: Same number at the top: you win together! The bears ranked by pairs: you (red) and the blue player in place 1 with 2 pairs each, the yellow and green players in place 3 with 1 pair each; the game time, +2 points with the bar to the next bear badge, Play again and Choose a game.',
      },
      'race-waiting': {
        caption: 'Trail race: the waiting room with the level choice',
        alt: 'The Trail race waiting room on a phone: Your game code with the 4-digit code and its animal pictures, three bears in their frames (your own red one with You, the blue and the yellow one) and a free place, then Level with Level 1 4×4, Level 2 4×4 with walls, Level 3 6×6 (chosen) and Level 4 6×6 with walls, and the Start button.',
      },
      'race-game': {
        caption: 'The race: the same trail for everyone',
        alt: 'A Trail race of 4 players on a phone, level 3: the clock 1:23 / 6:00 and Start again beside the bear, a 6 by 6 board with the numbers 1 to 8 and a line drawn from 1 past 2; below it the bears: you solving…, the blue player ✓ 1:01, the yellow and the green player solving….',
      },
      'race-frozen': {
        caption: 'Finished: the board freezes',
        alt: 'The same race after your finish: the whole trail from 1 to 8 on the frozen board, the clock stopped at 1:34, the bears you ✓ 1:34, blue ✓ 1:01, yellow and green solving…, then Your time 1:34 and Waiting for the others….',
      },
      'race-end': {
        caption: 'The recap: a tie at the top',
        alt: 'The end of the race: The race is over and the bears ranked by time: you (red) and the blue player in place 1 with 1:01 each, the yellow player in place 3 with 1:23 and the green player last with didn’t finish; +2 points with the bar to the next bear badge, Next game and Choose a game.',
      },
    } satisfies Record<Shot, ShotCopy>,
  },
  sk: {
    title: 'O aplikácii Bearmatics',
    pageTitle: 'O aplikácii Bearmatics',
    intro:
      'Bearmatics je bezplatná aplikácia na učenie pre deti od 5 do 9 rokov, v slovenčine a angličtine. Priateľský medveď sprevádza dieťa krátkymi lekciami matematiky, logiky, pamäti a angličtiny. Funguje vo webovom prehliadači na mobile, tablete, skladacom telefóne aj počítači – bez inštalácie a bez reklám.',
    addresses:
      'Každá ponuka a stránka aplikácie má vlastnú webovú adresu, takže sa dá uložiť medzi záložky alebo poslať ďalej. Adresa lekcie otvorí ponuku jej úrovne; lekcia sa začne až ťuknutím.',
    languages: 'Language / Jazyk',
    play: 'Poď hrať',
    opensFull: '(plná veľkosť, otvorí sa na novej karte)',
    coursesTitle: 'Predmety a témy',
    treeIntro:
      'Na úvodnej obrazovke sú štyri predmety. Každý predmet má svoje témy a každá téma svoje úrovne:',
    topicLeads: {
      'small-maths': 's obrázkami pre najmenších',
      words: '21 slov zo školy v britskej výslovnosti',
      'pokemon-names': 'mená 60 Pokémonov v troch skupinách',
    },
    topicDetails: {
      'small-maths': {
        1: 'sčítanie s obrázkami do 6',
        2: 'vyber obrázky z košíka, do 6',
        3: 'dve kocky, výsledok 7 až 12',
      },
      'add-subtract': {
        1: 'do 10',
        2: 'sčítanie a odčítanie do 10',
        3: 'do 20',
        4: 'do 20',
        5: 'do 100',
      },
      'multiply-divide': { 1: 'násobenie číslami 1–5', 2: 'násobenie a delenie číslami 1–10' },
      'honey-hunt': {
        1: 'naplánuj cestu šípkami, najviac 4 kroky',
        2: 'v ceste stoja kamene: nájdi voľnú cestu, najviac 6 krokov',
      },
      'what-comes-next': {
        1: 'dva obrázky sa striedajú: vyber obrázok, ktorý príde ďalej',
        2: 'rad 2 alebo 3 obrázkov s medzerou na konci alebo vnútri: vyber obrázok, ktorý chýba',
        3: 'skupiny, ktoré rastú alebo sa zmenšujú o jeden, alebo šípka, ktorá sa otočí o štvrť otáčky: vyber, čo príde ďalej',
      },
      'word-search': {
        1: 'slová sú pod mriežkou; idú zľava doprava alebo zhora nadol',
        2: 'vypočuj si slová a potom ich nájdi',
        3: 'slová idú aj odzadu a šikmo',
      },
      'matching-pairs': {
        1: '12 kariet: otáčaj vždy dve karty a nájdi dvojice',
        2: '20 kariet',
        3: '30 kariet',
      },
      'number-trail': {
        1: '16 políčok, vek 5–6',
        2: 'cez stenu sa nedá prejsť, vek 5–7',
        3: '36 políčok, vek 5–8',
        4: 'cez stenu sa nedá prejsť, vek 6–9',
      },
      'pokemon-names': {},
      words: {},
    },
    lessonTitle: 'Ako prebieha lekcia',
    lesson: [
      'Na úvodnej obrazovke vyber predmet, potom tému, potom úroveň a 5, 10 alebo 20 príkladov (Pexeso a Číselná cestička nemajú počet: jedna hracia plocha je jedna hra).',
      'Každá úroveň v ponuke úrovní ukazuje odporúčaný vek, napríklad 5–7. Je to len pomôcka: vybrať sa dá vždy každá úroveň.',
      'Alebo nech vyberie medveď: „Medveď vyberie hru“ sa raz opýta na vek dieťaťa (5, 6, 7, 8 alebo 9+) a potom ponúka jednu náhodnú hru pre tento vek za druhou, nikdy nie tú istú dvakrát po sebe. „Vyber inú“ ukáže inú hru; tam si dieťa vyberie aj 5, 10 alebo 20 príkladov. S prihlásením dávajú tieto lekcie 1,5-násobok bodov, navyše k dennému pravidlu nižšie.',
      'Odpoveď napíš číselníkom na obrazovke alebo klávesnicou. Nesprávnu odpoveď môžeš skúsiť znova.',
      'V Matematike pomôcky ukážu príklad v menších krokoch.',
      'V Ceste k medu dieťa naplánuje šípkami cestu medveďa k medu a potom stlačí Choď. Krátka obrázková ukážka ukáže ako pri prvej lekcii Cesty k medu na zariadení; tlačidlo Ukáž mi ju kedykoľvek zopakuje.',
      'V téme „Čo príde ďalej?“ si dieťa pozrie rad obrázkov a ťukne na obrázok, ktorý patrí na miesto „?“. Nesprávny obrázok dostane červenú značku a dá sa skúsiť iný. Krátka obrázková ukážka ukáže ako pri prvej takej lekcii na zariadení; tlačidlo Ukáž mi ju kedykoľvek zopakuje.',
      'V Pexese dieťa otáča vždy dve karty a hľadá všetky dvojice obrázkov (len obrázky, bez čítania). Dve karty, ktoré nie sú dvojica, sa po chvíli otočia späť. Krátka pomoc (tlačidlo „i“) vysvetlí pravidlo; karty sa pri každej hre zamiešajú nanovo.',
      'Pexeso má dve sady kariet: dieťa si jednu vyberie v ponuke úrovní pod „Karty“ a toto zariadenie si výber zapamätá. Sada Pokémon má 60 postavičiek; na každú hru sa z nich náhodne vyberie 6, 10 alebo 15.',
      'V Menách Pokémonov dieťa vidí obrázok Pokémona a ťukne na jeho meno: na úrovni 1 vyberá z 2 mien, na úrovni 2 zo 4. Meno zaznie, keď naň ťukne; samo od seba nič nezaznie.',
      'V ponuke Mien Pokémonov si dieťa pod „Postavičky“ vyberie jednu z troch skupín: Obľúbené, Tajomstvá džungle alebo Mewtwo vracia úder. Všetky obrázky a mená v lekcii sú z tejto skupiny a toto zariadenie si výber zapamätá.',
      'Po správnej odpovedi v Menách Pokémonov otvorí tlačidlo „i“ vedľa obrázka malé okno o postavičke: aký má typ, aké má sily a aká je veľká a ťažká v porovnaní s dieťaťom.',
      'Ceny kariet: Cardmarket, cez TCGdex (CC BY-SA 4.0), december 2026.',
      'V Osemsmerovke dieťa ťukne na prvé a potom na posledné písmeno slova. V každej mriežke je 5 slov; lekcia s 5, 10 alebo 20 slovami má 1, 2 alebo 4 nové mriežky. Slovo sa počíta na prvý pokus, keď pred ním nebola ťuknutá nesprávna dvojica.',
      'V Číselnej cestičke dieťa prstom alebo myšou nakreslí jednu čiaru cez všetky políčka tabule a prejde pritom čísla po poradí: 1, 2, 3 … Na úrovniach 2 a 4 stoja v ceste steny. Každá tabuľa je nová.',
      'Keď dieťa ťahá späť po čiare, čiara sa skracuje; ťuknutie na čiaru ju skráti po toto políčko a ťuknutie na políčko vedľa jej konca ho pridá; Začať znova čiaru zmaže. Na klávesnici kreslia šípky a Backspace vráti posledný krok.',
      'Ďalší krok odstráni nesprávnu časť čiary a rozsvieti ďalšie políčko; tabuľa dokončená s jeho pomocou dá menej bodov. Krátka obrázková ukážka ukáže ako pri prvej lekcii Číselnej cestičky na zariadení; tlačidlo Ukáž mi ju kedykoľvek zopakuje.',
      'Príklady, ktoré potrebovali viac pokusov, sa vrátia v krátkom opakovaní.',
      'Na konci vidíš, koľko príkladov bolo správne na prvý pokus bez pomôcky.',
      'Uvidíš aj, ako dlho lekcia trvala a koľko asi trval jeden príklad. Čas sa nikam neukladá.',
      'Tlačidlo zvuku vypne zvuky; anglické slová a mená Pokémonov zaznejú vždy.',
    ],
    signInTitle: 'Prihlásenie (nepovinné)',
    signIn: [
      'Všetko funguje aj bez účtu.',
      'Prihlásenie cez Google alebo menom a heslom zbiera body: 1 bod za každý príklad správne na prvý pokus v dokončenej lekcii.',
      'Ľahká úroveň zahraná v jeden deň znova dáva menej bodov: od 3. hry polovicu, od 5. hry štvrtinu (zaokrúhlené nahor). Prvá hra dňa na ťažšej úrovni dáva 1,5-násobok bodov: v Sčítaní a odčítaní úrovne 4–5, v Násobení a delení obe úrovne, v Malej matematike a v Slovíčkach úroveň 3 a v Menách Pokémonov úroveň 2. Pexeso a Číselná cestička sa tu počítajú ako ľahké úrovne; Cesta k medu, Čo príde ďalej? a Osemsmerovka dávajú vždy celé body. Malá značka v ponuke úrovní to ukazuje pre ďalšiu hru: ★, 1/2 alebo 1/4.',
      'V Pexese dáva hra toľko bodov, koľko má dvojíc. Počíta sa pamäť, nie šťastie: chyba stojí bod, len keď dieťa druhú kartu k prvej otočenej karte už predtým videlo; prvé 1, 2 alebo 3 také chyby (srdiečka) sú zadarmo a hra dá vždy aspoň 1 bod.',
      'V Číselnej cestičke dá dokončená tabuľa 5 bodov na úrovniach 1–2 a 10 bodov na úrovniach 3–4; s pomocou Ďalšieho kroku 3 alebo 5 bodov.',
      // SCRUM-468: medová séria (SCRUM-461), automatické zohriatie (SCRUM-467).
      'Body zväčšujú medvedí odznak. Hraj každý deň a buduj sériu, ktorú ukazuje med: každý deň s dokončenou lekciou pridá med do pohára; od 30 dní sú poháre tri a po 120 dňoch celý úľ. Kým dnes nedokončíš lekciu, med je bledší.',
      'Po ťuknutí na med sa otvorí okno série: ukáže, koľko dní chýba do ďalšieho pohára. Na konci lekcie v nový deň kvapnú do pohára kvapky medu; v dňoch 6, 14, 30, 40, 60, 80 a 120 sa poháre naplnia na celej obrazovke („30 dní za sebou!“).',
      'Vynechané dni (najviac 7) med zmrazia. Ďalšia dokončená lekcia ho automaticky zohreje za pár bodov (najviac 10 za každý vynechaný deň), ukáže to „−N bodov“ a séria si nechá svoje číslo. Po viac ako 7 vynechaných dňoch sa séria začne znova od 1.',
      'Rebríček ukazuje prezývku, medveďa, medvedí odznak, sériu a body hráčov; v profile sa môžeš skryť.',
      'Profil je len prezývka a medvedík, ktorého si dieťa oblečie z dielikov (srsť, pozadie, niečo na hlavu, krk a oči); vzhľad medvedíka sa ukladá ako päť čísel, žiadna fotka ani skutočné meno. Účet sa dá kedykoľvek zmazať.',
      'Pri odhlásení a zmazaní účtu sa najprv objaví otázka pre dospelého, aby to dieťa neurobilo omylom.',
    ],
    friendTitle: 'Hry s kamarátmi: Pexeso a Preteky na cestičke',
    friend: [
      'V časti „Hry s kamarátmi“ (posledná karta na úvodnej obrazovke) hrajú spolu 2 až 4 deti, každé na svojom zariadení. Najprv si vyberú hru: Pexeso alebo Preteky na cestičke. Jedno ťukne na Súkromná alebo Verejná a dostane 4-miestny kód (každá číslica má svoj obrázok zvieratka). Pri súkromnej hre ostatní ťuknú na Pripojiť sa k súkromnej hre a kód napíšu. Verejná hra sa navyše ukáže ostatným hráčom v zozname verejných hier aj s počtom hráčov a jedno ťuknutie na ňu stačí na pripojenie, takže spolu môžu hrať aj deti, ktoré sa nepoznajú. Na mobile otočenom na šírku (a pri veľmi veľkom písme) sa zoznam otvorí v okne tlačidlom Verejné hry.',
      'Najprv sa všetci stretnú v čakárni: každý hráč je medvedík v rámčeku svojej farby a tvaru podľa poradia pripojenia – červený ●, modrý ▲, žltý ■, zelený ★ – na každom zariadení rovnako. Prihlásené dieťa má medvedíka oblečeného v profile, bez prihlásenia je to obyčajný medvedík; vo vlastnom rámčeku je aj slovo „Ty“. Keď je tam aspoň jeden kamarát, dieťa, ktoré hru založilo, ťukne na Začať; potom sa už nikto ďalší nepripojí.',
      'Kým sa kamaráti pripájajú, dieťa, ktoré hru založilo, vyberie v čakárni nastavenia: v Pexese počet obrázkov (6, 10 alebo 15) a karty, v Pretekoch na cestičke úroveň. Ostatní vidia výber v jednom riadku (s rubom kariet) a čítačka obrazovky každú zmenu oznámi. Výber sa dá zmeniť pred každým kolom, aj po Hrať znova alebo Ďalšia hra, a toto zariadenie si ho zapamätá pre ďalšiu hru, ktorú na ňom niekto založí.',
      'V Pexese ukazuje rad medvedíkov nad kartami dvojice každého hráča a medvedík na ťahu svieti na každom zariadení. Hráči sa striedajú v tomto poradí; kto nájde dvojicu, hrá znova. Ostatných hráčov hra volá len podľa farby („Hrá modrý hráč“): žiadne mená ani chat. Hráč, ktorému vypadne spojenie, je sivý a jeho ťahy sa preskakujú, kým sa nevráti. Na konci sa medvedíky zoradia podľa dvojíc (pri zhode sa o miesto delia) a Hrať znova vráti všetkých do čakárne.',
      'V Pretekoch na cestičke riešia všetci tú istú Číselnú cestičku v tej istej chvíli, čo najrýchlejšie. V čakárni vyberie úroveň dieťa, ktoré hru založilo (1–4 ako v Číselnej cestičke; ostatní výber vidia). Po Začať beží na každom zariadení odpočítavanie 3-2-1 a až potom sa všetkým ukáže nová tabuľa. Hodiny ukazujú čas a časový limit: 3 minúty na úrovniach 4×4, 6 minút na úrovniach 6×6. V pretekoch nie je pomoc (žiadny Ďalší krok ani Ukáž mi); Začať znova čiaru zmaže.',
      'Rad medvedíkov ukazuje, ako sú na tom ostatní: „rieši…“ alebo fajka s časom, hneď ako sú v cieli. Dokončená tabuľa zamrzne s cestičkou a časom a ukáže „Čakáme na ostatných…“. Preteky skončia, keď sú v cieli všetci, čo ešte hrajú, alebo keď vyprší čas („nestihnuté“); na hráča, ktorý odíde tlačidlom Späť, sa nečaká. Časy meria server hier, nie zariadenia.',
      'Na konci sa medvedíky zoradia podľa času v celých sekundách: pri rovnakých sekundách sa o miesto delia, potom idú hráči, ktorí to nestihli, a nakoniec tí, čo odišli. Ďalšia hra vráti všetkých do čakárne a každé kolo má novú tabuľu.',
      'Čo sa posiela: iba samotná hra (sada kariet, ktoré karty sú otočené, dvojice každého hráča) a kód, na samostatný server hier Bearmatics (tiež na Cloudflare; pri Pretekoch na cestičke aj úroveň, tabuľa, každá dokončená cestička a časy, ktoré vidia ostatní hráči v hre), a pri prihlásenom dieťati vzhľad medvedíka (päť čísel), ktorý vidia ostatní hráči v tej hre. Žiadne mená, prezývky ani účty. Verejnú hru vidia ostatní hráči v zozname verejných hier len s obrázkami kódu, počtom obrázkov, sadou kariet a počtom hráčov, kým čaká na ďalších hráčov; súkromná hra v zozname nikdy nie je. Verejné preteky na cestičke ukazujú namiesto obrázkov a kariet svoju úroveň. Vybrané nastavenia hry (počet obrázkov a karty alebo úroveň) idú na server hier pri založení hry a pri každej zmene v čakárni; vidia ich ostatní hráči a pri verejnej hre aj zoznam. Posledný výber si pamätá len toto zariadenie.',
      'Ako dlho: hra sa zmaže 10 minút po tom, čo v nej nikto nezostane, najneskôr 2 hodiny od začiatku; čakáreň, ktorú nikto nespustí, zmizne po 10 minútach. Cloudflare, na ktorom server hier beží, uchováva 7 dní bežný záznam o každom pripojení: v jeho webovej adrese kód hry, náhodné číslo karty prehliadača a čísla vzhľadu medvedíka, ďalej IP adresu s približnou polohou podľa Cloudflare (krajina, mesto, PSČ, približné súradnice, poskytovateľ internetu) a názov prehliadača; nikdy nie ťahy v hre, nakreslené cestičky, časy ani mená. Nič nejde tretím stranám. Proti hádaniu kódov sa nesprávne kódy a nové hry počítajú jednu minútu (hry čakajúce na kamaráta, kým nezačnú, najviac 10 minút) iba v pamäti, podľa skráteného zakódovaného tvaru adresy pripojenia (nikde sa neukladá).',
      'Po prihlásení dá dohraná hra 2 body za najviac dvojíc (aj pri zhode na prvom mieste) a 1 bod inak, raz za hru na každom zariadení; počíta sa do série. Hra opustená pred koncom nedá nič. V Pretekoch na cestičke dostane najrýchlejší hráč (aj pri zhode na prvom mieste) 2 body a každý ďalší hráč, ktorý v pretekoch zostal, 1 bod, aj keď cestičku nestihne dokončiť; raz za kolo.',
    ],
    dataTitle: 'Vaše údaje',
    data: [
      'Bez účtu o dieťati na serveri nič neukladáme.',
      'S účtom ukladáme len to, čo treba pre body, odznak a sériu.',
    ],
    dataLast: 'Žiadne reklamy, údaje nepredávame ani nezdieľame. Podrobnosti:',
    shots: {
      course: {
        caption: 'Výber predmetu',
        alt: 'Bearmatics na mobile: medveď, tlačidlo Medveď vyberie hru, štyri predmety Matematika, Logika, Pamäť a Angličtina a Hry s kamarátmi.',
      },
      subject: {
        caption: 'Predmet a jeho témy',
        alt: 'Obrazovka Logiky s jej štyrmi témami Cesta k medu, Čo príde ďalej?, Osemsmerovka a Číselná cestička, každá s krátkym popisom a odporúčaným vekom.',
      },
      'bear-picks': {
        caption: 'Medveď vyberie hru',
        alt: 'Hra, ktorú medveď vybral pre 7-ročné dieťa: úroveň 3 Malej matematiky, Sčítame do 12, vek 5–7, hviezdička za jeden a pol násobok bodov a × 1,5, výber 5, 10 alebo 20 príkladov a tlačidlá Hrať, Vyber inú, Skončiť a Zmeniť vek (7).',
      },
      'small-maths': {
        caption: 'Malá matematika: počítame obrázky',
        alt: 'Príklad z Malej matematiky: dve skupiny obrázkov na sčítanie a pod nimi číselník.',
      },
      'take-away': {
        caption: 'Malá matematika: odoberáme',
        alt: 'Príklad na odoberanie: obrázky v košíku, niektoré vybrané, a číselník.',
      },
      logic: {
        caption: 'Cesta k medu: priveď medveďa okolo kameňov k medu',
        alt: 'Príklad z Cesty k medu, úroveň 2: mriežka 4 krát 4 s medveďom, hrncom medu a dvoma kameňmi, šesť naplánovaných šípok, tlačidlá so šípkami a Choď.',
      },
      patterns: {
        caption: 'Logika: čo príde ďalej?',
        alt: 'Príklad z témy „Čo príde ďalej?“, úroveň 1: rad dvoch striedajúcich sa obrázkov, na konci prerušovaný rámček s otáznikom a tri obrázky na výber.',
      },
      'matching-pairs-menu': {
        caption: 'Pamäť: úrovne Pexesa',
        alt: 'Úrovne Pexesa v Pamäti, každá s odporúčaným vekom: Úroveň 1 · 6 obrázkov, Úroveň 2 · 10 obrázkov a Úroveň 3 · 15 obrázkov; vybraná je úroveň 2 a namiesto počtu príkladov sa vyberajú Karty, vybrané sú Klasické.',
      },
      pexeso: {
        caption: 'Pamäť: Pexeso',
        alt: 'Pexeso so 6 obrázkami: 12 kariet v 3 stĺpcoch, doteraz nájdené dvojice nazeleno, dve práve otočené karty a ostatné otočené rubom s labkou; nad nimi počet nájdených dvojíc, body za túto hru a srdiečko.',
      },
      english: {
        caption: 'Angličtina: počúvaj a vyber',
        alt: 'Úloha z angličtiny Počúvaj a vyber: tlačidlo reproduktora a štyri tlačidlá so slovami.',
      },
      wordsearch: {
        caption: 'Osemsmerovka: nájdi slová',
        alt: 'Úloha z Osemsmerovky: mriežka 6 krát 6 s veľkými písmenami, dve nájdené slová vyfarbené a pod ňou päť slov, dve z nich prečiarknuté.',
      },
      'number-trail': {
        caption: 'Číselná cestička: nakresli jednu čiaru cez čísla',
        alt: 'Hra z Číselnej cestičky, úroveň 2: tabuľa 4 krát 4 s číslami 1 až 4 a so stenami, čiara od 1 cez 2 nakreslená na 8 zo 16 políčok a tlačidlá Ďalší krok, Začať znova a Ukáž mi.',
      },
      summary: {
        caption: 'Koniec lekcie',
        alt: 'Koniec lekcie: príklady správne na prvý pokus bez pomôcky, čas lekcie, nové body a séria: pohár medu s 5 dňami.',
      },
      'app-bar': {
        caption: 'Medvedí odznak, body a séria',
        alt: 'Úrovne Sčítania a odčítania v Matematike, každá s odporúčaným vekom; hore medvedí odznak s bodmi a pohár medu so sériou testovacieho hráča.',
      },
      'streak-window': {
        caption: 'Okno série',
        alt: 'Okno série otvorené ťuknutím na med hore: pohár s trochou medu, „5 dní za sebou. Ešte 1 deň do ďalšieho pohára!“',
      },
      leaderboard: {
        caption: 'Rebríček',
        alt: 'Rebríček s vymyslenými hráčmi, ich medvedími odznakmi a medovými sériami (úľ, tri poháre, zamrznutý pohár): miesta 1 až 10, dvaja hráči na spoločnom 3. mieste, potom miesta 12 až 14 s testovacím hráčom Demo Bear na 13. mieste.',
      },
      'friends-games': {
        caption: 'Hry s kamarátmi: vyber si hru',
        alt: 'Obrazovka Hry s kamarátmi na mobile: Vyber si hru s dvoma tlačidlami: Pexeso (6, 10 alebo 15 obrázkov: striedajte sa v hľadaní dvojíc) a Preteky na cestičke (Všetci kreslia tú istú cestičku na čas).',
      },
      'duo-hub': {
        caption: 'Pexeso s kamarátmi: verejné hry',
        alt: 'Obrazovka Hraj s kamarátmi na mobile: Začať hru s tlačidlami Súkromná a Verejná, zoznam verejných hier s dvoma čakajúcimi hrami, každá so svojím 4-miestnym kódom (obrázok zvieratka pri každej číslici) a malým medvedíkom s počtom hráčov: Pexeso s 10 obrázkami, 2/4 a rubom kariet a Preteky na cestičke na úrovni L3 s 1/4 a obrázkom pretekov; Čakajú 2 hry, Pripojiť sa k súkromnej hre a pravidlo bodov.',
      },
      'duo-waiting': {
        caption: 'Čakáreň: výber obrázkov a kariet',
        alt: 'Čakáreň dieťaťa, ktoré hru založilo, na mobile: Kód tvojej hry so 4-miestnym kódom a obrázkami zvieratiek, potom medvedíky v rámčekoch svojich farieb: v červenom rámčeku s krúžkom je tvoj medvedík a slovo Ty, potom modrý trojuholník, žltý štvorec a voľné miesto; pod nimi Obrázky so 6 (vybrané), 10 a 15 obrázkami, Karty s Klasickými (vybrané) a Pokémon, každé s rubom karty, a tlačidlo Začať.',
      },
      'duo-waiting-joiner': {
        caption: 'Kamarát v čakárni vidí výber',
        alt: 'Tá istá čakáreň na mobile kamaráta: kód, tri medvedíky so slovom Ty v modrom rámčeku, potom jeden riadok s rubom klasickej karty: 6 obrázkov · klasické karty a Čakáme, kým hru spustí zakladateľ….',
      },
      'duo-game': {
        caption: 'Hra 4 hráčov',
        alt: 'Hra Pexeso 4 hráčov na mobile: rad medvedíkov nad kartami s dvojicami každého (Ty 2, modrý 1, žltý 1, zelený 0); modrý medvedík svieti, riadok hovorí Hrá modrý hráč a zelený medvedík je sivý s presýpacími hodinami (preč). Každá nájdená dvojica má farbu a tvar svojho hráča; jedna karta je otočená.',
      },
      'duo-end': {
        caption: 'Koniec: zhoda na prvom mieste',
        alt: 'Záverečná obrazovka: Rovnako veľa na prvom mieste: vyhrali ste spolu! Medvedíky zoradené podľa dvojíc: ty (červený) a modrý hráč na 1. mieste s 2 dvojicami, žltý a zelený hráč na 3. mieste s 1 dvojicou; čas hry, +2 body s pásikom k ďalšiemu medvediemu odznaku, Hrať znova a Vyber si hru.',
      },
      'race-waiting': {
        caption: 'Preteky na cestičke: čakáreň s výberom úrovne',
        alt: 'Čakáreň Pretekov na cestičke na mobile: Kód tvojej hry so 4-miestnym kódom a obrázkami zvieratiek, tri medvedíky v rámčekoch (tvoj červený so slovom Ty, modrý a žltý) a voľné miesto, potom Úroveň s možnosťami Úroveň 1 4×4, Úroveň 2 4×4 so stenami, Úroveň 3 6×6 (vybraná) a Úroveň 4 6×6 so stenami a tlačidlo Začať.',
      },
      'race-game': {
        caption: 'Preteky: tá istá cestička pre všetkých',
        alt: 'Preteky na cestičke 4 hráčov na mobile, úroveň 3: hodiny 1:23 / 6:00 a Začať znova vedľa medveďa, tabuľa 6 krát 6 s číslami 1 až 8 a čiara nakreslená od 1 cez 2; pod ňou medvedíky: ty rieši…, modrý hráč ✓ 1:01, žltý a zelený hráč rieši….',
      },
      'race-frozen': {
        caption: 'V cieli: tabuľa zamrzne',
        alt: 'Tie isté preteky po tvojom dobehnutí do cieľa: celá cestička od 1 po 8 na zamrznutej tabuli, hodiny zastavené na 1:34, medvedíky ty ✓ 1:34, modrý ✓ 1:01, žltý a zelený rieši…, potom Tvoj čas 1:34 a Čakáme na ostatných….',
      },
      'race-end': {
        caption: 'Výsledky: zhoda na prvom mieste',
        alt: 'Koniec pretekov: Preteky skončili a medvedíky zoradené podľa času: ty (červený) a modrý hráč na 1. mieste, každý s 1:01, žltý hráč na 3. mieste s 1:23 a zelený hráč na konci s nestihnuté; +2 body s pásikom k ďalšiemu medvediemu odznaku, Ďalšia hra a Vyber si hru.',
      },
    } satisfies Record<Shot, ShotCopy>,
  },
} satisfies Record<Language, unknown>;
