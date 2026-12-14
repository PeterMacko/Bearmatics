# Bearmatics 🐻

A child-friendly math practice web app for ages **5–9**, in **Slovak and English**, with selectable learning levels, missing-number exercises, progressive counting hints, and animated bear/sound feedback.

**Status:** MVP scope approved in [specification #6](https://github.com/PeterMacko/Bearmatics/issues/6). The foundation (#7), math engine (#8), and interactive practice interface (#9) are implemented and verified in the accepted Chromium/Firefox QA scope (#12). Choose a level and 5/10/20 exercises, practise with retries and explicit Next, switch Slovak/English without resetting progress, and view a completion summary. Progressive hints (#10), sound and expressive bear reactions (#11) are implemented and covered by accepted QA. The original bear has neutral/happy/gently sad states, short reactions, and reduced-motion alternatives. Peter accepted scoped independent QA in #12. Feature-branch publication is not a merge or production deployment.

## Menu tree

Since [SCRUM-403](https://project-22.atlassian.net/browse/SCRUM-403) the menus are a tree: **Home → subject → topic → level menu**. Home shows the **Bear picks a game** button, the four subjects **Maths, Logic, Memory and English**, and **Games for two** (unchanged). A subject screen (title "What shall we try?" / "Čo skúsime?") shows its topic cards (icon, name, one line and the topic's age range); a topic opens the level menu as before (age badges, ★ ½ ¼ signs, 5 / 10 / 20 exercises or the Cards choice, Start), with the levels numbered from 1. English has one topic for now (Words) but uses the same path. The tree is defined once in `src/menuTree.ts`: every game points to the engine level and launch path it had before, so engines, internal level IDs and rules are unchanged; its copy (subject/topic names, card lines and the 4 renamed levels) is in `src/i18n/menuTree.ts`.

<!-- generated:menu-tree -->
| Subject | Topic (address word) | Levels | Ages | Daily points (signed in) |
| --- | --- | --- | --- | --- |
| Maths | Small maths (`small-maths`) | 1 Count the pictures · 2 Take away · 3 Up to 12 | 5–7 | 1–2 repeat rule, 3 ★ |
| | Add & subtract (`add-subtract`) | 1 Hello, addition! · 2 First steps · 3 Find the result · 4 Find the missing number · 5 Big number adventure | 6–9 | 1–3 repeat rule, 4–5 ★ |
| | Multiply & divide (`multiply-divide`) | 1 Equal groups · 2 Multiply & share | 8–9 | 1–2 ★ |
| Logic | Honey hunt (`honey-hunt`) | 1 Bear goes to the honey · 2 Around the stones | 5–9 | ×1 |
| | What comes next? (`what-comes-next`) | 1 Taking turns · 2 What is missing? · 3 Growing and turning | 5–8 | ×1 |
| | Word search (`word-search`) | 1 Find the words · 2 Listen and find · 3 All directions | 5–9 | ×1 |
| | Number trail (`number-trail`) | 1 4×4 · 2 4×4 with walls · 3 6×6 · 4 6×6 with walls | 5–9 | 1–4 repeat rule |
| Memory | Matching pairs (`matching-pairs`) | 1 6 pictures · 2 10 pictures · 3 15 pictures | 5–9 | 1–3 repeat rule |
| | Pokémon names (`pokemon-names`) | 1 2 names · 2 4 names | 5–8 | 1 repeat rule, 2 ★ |
| English | Words (`words`) | 1 Listen and choose · 2 Listen and choose: similar-sounding words · 3 Listen and write | 5–9 | 1–2 repeat rule, 3 ★ |
<!-- /generated:menu-tree -->

Slovak names: Matematika (Malá matematika, Sčítanie a odčítanie, Násobenie a delenie), Logika (Cesta k medu, Čo príde ďalej?, Osemsmerovka, Číselná cestička), Pamäť (Pexeso, Mená Pokémonov), Angličtina (Slovíčka). Ages are the from–to range of the topic's levels; each level's own range and points rule are set with the level in `src/menuTree.ts` (`ages`, `points`; SCRUM-423), `src/levelAges.ts` and `src/progress/multipliers.ts` build their tables from it. Daily points ([SCRUM-202](https://project-22.atlassian.net/browse/SCRUM-202), `src/progress/multipliers.ts`): the repeat rule gives plays 3–4 of a level on one day ×½ and plays 5+ ×¼; ★ = the first play of the day gives ×1.5; ×1 = always whole points; Bear picks adds ×1.5 on top. The age table, the points table and the device play counts (`bearmatics-plays`, key `<topic>:<level>`) are keyed by topic + shown level; counts stored before SCRUM-403 are ignored.

**Bear picks a game** ([SCRUM-309](https://project-22.atlassian.net/browse/SCRUM-309), `src/bearPicks/picker.ts`): it first removes the last game and the one just turned down, then picks a subject, a topic and a level, each with an equal chance among those that still have a game for the child's age. Each subject gets **1/4 at every age 5–9**; levels inside a topic are equal. Topic shares:

<!-- generated:topic-shares -->
| Topic | 5 | 6 | 7 | 8 | 9+ |
| --- | --- | --- | --- | --- | --- |
| Small maths | 1/4 | 1/8 | 1/8 | 0 | 0 |
| Add & subtract | 0 | 1/8 | 1/8 | 1/8 | 1/8 |
| Multiply & divide | 0 | 0 | 0 | 1/8 | 1/8 |
| Honey hunt | 1/16 | 1/16 | 1/16 | 1/16 | 1/12 |
| What comes next? | 1/16 | 1/16 | 1/16 | 1/16 | 0 |
| Word search | 1/16 | 1/16 | 1/16 | 1/16 | 1/12 |
| Number trail | 1/16 | 1/16 | 1/16 | 1/16 | 1/12 |
| Matching pairs | 1/8 | 1/8 | 1/8 | 1/8 | 1/4 |
| Pokémon names | 1/8 | 1/8 | 1/8 | 1/8 | 0 |
| Words | 1/4 | 1/4 | 1/4 | 1/4 | 1/4 |
<!-- /generated:topic-shares -->

Games per age: <!-- generated:games-per-age -->19 / 22 / 22 / 20 / 15<!-- /generated:games-per-age --> (SCRUM-413 added Number trail), so "never the same game twice in a row" always has a choice.

## Learning levels and mistake review

The implemented [SCRUM-26 progression](docs/level-progression.md) extends Peter's revision in [#15](https://github.com/PeterMacko/Bearmatics/issues/15). This feature still requires exact-revision owner review and independent QA; the earlier MVP acceptance below does not accept these changes:

Since [SCRUM-403](https://project-22.atlassian.net/browse/SCRUM-403) the maths engine's levels sit in the three topics of the Maths subject (see **Menu tree** above): **Small maths** Level 1 is the picture level (engine level 0), Level 2 · Take away is engine level 8 ([SCRUM-156](https://project-22.atlassian.net/browse/SCRUM-156)) and Level 3 · Up to 12 is engine level 9 ([SCRUM-164](https://project-22.atlassian.net/browse/SCRUM-164)); **Add & subtract** Levels 1–5 are engine levels 1–5; **Multiply & divide** Levels 1–2 are engine levels 6–7. The engine levels, their rules and the "level 0" names below are unchanged; the table and the paragraphs below use engine level numbers.

| Engine level | In the menu | Practice |
| --- | --- | --- |
| 0 | Small maths 1 | Picture addition, all quantities 0–6, missing result only |
| 1 | Add & subtract 1 | Addition only, up to 10; any missing term |
| 2 | Add & subtract 2 | Addition and subtraction, up to 10; any missing term |
| 3 | Add & subtract 3 | Addition and subtraction, up to 20; missing result only |
| 4 | Add & subtract 4 | Addition and subtraction, up to 20; missing first or second operand |
| 5 | Add & subtract 5 | Addition and subtraction, up to 100; any missing term |
| 6 | Multiply & divide 1 | Multiplication with factors 1–5; any missing term |
| 7 | Multiply & divide 2 | Multiplication and exact division with factors 1–10; any missing term |
| 8 | Small maths 2 | "Take away": subtraction a − b with a 1–6, b 0..a (27 facts), missing result only, picture basket |
| 9 | Small maths 3 | "Up to 12": addition of two dice a + b with a, b 1–6 and results 7–12 (21 facts), missing result only |

Every original generated round has **at most one question involving zero**, counting all three stored values, including the hidden answer; several zeros in one fact still count as one question. Levels 6–7 remain strictly positive. Level 0 includes zero as an explicitly empty group, with all 28 ordered addition facts still mathematically legal (swapped operands remain distinct). Rounds of 5 or 10 remain unique on every level, as do 20-question rounds on levels 1–7. For level 0 only, Peter approved keeping 20 questions: all 15 distinct nonzero facts plus one zero-containing fact and exactly four additional nonzero presentations, each repeating a different fact, separated rather than immediately repeated. The zero fact never repeats within the original round. Numeric entry and the usual keypad remain available. Original local pirates, bears, lollipops, boats and aircraft cycle by original exercise index, staying unchanged through retries, review and settings. Supplied groups remain visible; the main result pictures appear only after a correct submission and hide again on Next or a fresh review presentation. The optional final worked numerical hint remains available without revealing main result pictures. Initial selection remains level 1.

A mathematical mistake does not end the exercise: the child can retry immediately. Once the original session is finished, each missed presentation returns in a review queue, with the exact same equation and missing-number position. Review is not a new generated question: a missed zero fact may return as often as the existing mastery rules require, and repeated level-0 original presentations retain separate identities and themes. A correct first valid attempt removes it from review; another mistake causes it to cycle to the back after the immediate retry. Invalid input does not count as an attempt. Completion appears only when the review queue is empty. Original first-try statistics are not inflated by review answers. Leaving/restarting remains possible and discards in-memory progress.

Level 8 (Small maths Level 2, "Take away") uses the same zero budget and the same 20-question rule as level 0 (15 non-zero facts, one zero fact, four separated repeats); the first number is never 0. Under the example a basket holds as many pictures (level 0 themes) as the first number; tapping a picture moves it to "Taken out" and back (pictures are 48 px buttons, keyboard Enter/Space, a screen-reader line with both counts after each move, a soft pop that follows Mute). The basket never checks anything and never affects scoring; it stays as the child left it after a wrong or a correct answer and starts full for every new example and review repeat. No counter and no hint button on this level.

Level 9 (Small maths Level 3, "Up to 12") shows each number as a die picture group like level 0; the result stays a count-neutral "?" until the answer is correct, then appears as two dice, a full 6 and the rest (9 = 6 + 3), read as "Result: 6 and 3, 9". Its 21 facts never repeat within a lesson of 5, 10 or 20 (no zero is possible). No hint button.

The revised visual direction uses coral, sunshine yellow and sky blue rather than green primary styling. Three teaching-hint stages are now available in Slovak and English: strategy → visual part/whole or equal-group model → worked solution. Known quantities use dots and tens blocks; earlier stages keep the missing value hidden. Worked solutions use the appropriate inverse operation for a missing operand, with smaller tens/ones or bridging-ten steps where useful. Hints never fill or submit an answer and reset on the next exercise; switching language preserves the hint stage and typed answer.

Hint-assisted answers are excluded from original first-try counts. A hinted review answer must return for a fresh unassisted attempt before clearing the mastery queue. Hint use alone does not add an otherwise-correct original exercise to the mistake queue. Expressive bear/sound reactions are implemented in #11 and covered by the accepted QA scope in #12.

Memory → **Matching pairs / Pexeso**, Levels 1–3 ([SCRUM-324](https://project-22.atlassian.net/browse/SCRUM-324); in Memory since SCRUM-403): a one-player memory game with 6 / 10 / 15 pictures (12 / 20 / 30 cards; portrait 3×4 / 4×5 / 5×6, landscape and wide windows 4×3 / 5×4 / 6×5), a new shuffle every game and no exercise-count choice. The child turns two cards per turn; a pair stays found, two other cards turn back after 1.5 s or at the next tap; taps on open or found cards and double taps change nothing. Points reward memory, not luck: a miss is *forgotten* only when the partner of the turn's first card had already been seen face up in an earlier turn; points = max(1, pairs − max(0, forgotten − free)) with 1 / 2 / 3 free misses (the hearts), then the daily repeat rule (plays 3–4 of a level ×½, 5+ ×¼) and Bear picks ×1.5. Signed in, a star chip and the hearts show the points during the game; signed out only the pairs counter. Engine `src/logic/pexeso.ts` (pure, seeded), board `src/logic/PexesoView.tsx` with its fit hook `usePexesoFit.ts` (cards ≥ 48 px), 15 card pictures in `PexesoArt.tsx`. A finished game is saved with the pair count as its lesson size.

Pexeso card sets ([SCRUM-386](https://project-22.atlassian.net/browse/SCRUM-386); one player: [SCRUM-390](https://project-22.atlassian.net/browse/SCRUM-390)): every Matching pairs level shows a **Cards** choice (Classic and a second set; the sets are `PEXESO_SETS` with their pictures in `SET_PICTURES`, `src/logic/pexeso.ts`) where the other levels show the exercise count. It is the compact `CardSetChoice` (tiles: the set's card back beside its name, 48 px high, native radios in a group named Cards / Karty), laid exactly over the invisible, inert 5/10/20 fieldset that Pexeso levels keep (`src/logic/useCardSetSlot.ts`), so choosing or leaving a Pexeso level moves nothing in the menu; other levels and menus are unchanged. Each time the menu opens it shows the set remembered on this device; a new choice is remembered at once (`src/logic/cardSet.ts`) and the game started from the menu uses it even when the browser refuses storage (then the menu shows Classic again whenever it opens again, no error). The board deals 6 / 10 / 15 pictures of the chosen set (`newGame(pairs, rng, set)`; a Classic deal is the same as before sets) and shows the set's back; the set stays for Play again. Bear picks has no choice: its Pexeso plays the remembered set. The help window shows a pair and the back of the set being played (Classic keeps its apples, another set its first picture). A one-player game never puts the set into the address, the saved lesson, points or any request; with a friend, Start sends the chosen set to the rooms server, which keeps it with that game only (see 2-player rooms below). Scoring is the same for both sets. The second set's pictures and card back are the owner's licensed image files in `src/logic/pokemon-cards/` (15 `<id>.webp` and `back.webp`, see its README; a missing file would show a numbered placeholder), and a new board preloads its dealt pictures' files and the back (`preloadSetArt`).

Logic → **Number trail / Číselná cestička**, Levels 1–4 ([SCRUM-413](https://project-22.atlassian.net/browse/SCRUM-413)): **1 · 4×4**, **2 · 4×4 with walls**, **3 · 6×6**, **4 · 6×6 with walls** (ages 5–6, 5–7, 5–8, 6–9; engine levels Logic 9–12). One puzzle per lesson, a new one every time, no exercise-count choice. The child draws one line with a finger or the mouse from 1 through every square, passing the numbers in order; only up/down/left/right, never through a wall or onto the line, a number only when it is next and the last number only on the last empty square. Any line that fills the board counts; a wrong step simply does not happen (no red state). Dragging back along the line removes it, a press on the line cuts it back to that square, a tap on an allowed square next to the end adds it, **Start again** clears to "1"; arrow keys draw from the end and Backspace removes the last step (every square is a named button, a polite live line counts the squares). **Next step** removes the part of the line that cannot be finished and lights the next square; **Show me** replays the picture demo (shown once per device). Points: saved as a size-5 lesson on Levels 1–2 and size-10 on Levels 3–4; 5 / 10 points solved without Next step, 3 / 5 with it, then the daily repeat rule (plays 3–4 ×½, 5+ ×¼) and Bear picks ×1.5; leaving mid-puzzle saves nothing. Code: engine `src/logic/numberTrail.ts` (pure: generator, line rules, solver), drawing rules `src/logic/trailBoard.ts`, board `NumberTrailBoard.tsx`, lesson hook `useTrailLesson.tsx`, screen `NumberTrailView.tsx`, picture demo `TrailDemo.tsx` (board fit `useTrailFit.ts`, squares ≥ 48 px). It sends nothing new: only the finished lesson as for every game.

**Kept on this device only** (localStorage, never sent; blocked or full storage just means nothing is remembered): `bearmatics-plays` (today's plays per game for the daily points rule, SCRUM-202; key `<topic>:<level>` since SCRUM-403), `bearmatics-bear-picks` (Bear picks: age and last exercise count), `bearmatics-logic-demo-seen`, `bearmatics-pattern-demo-seen` and `bearmatics-trail-demo-seen` (the picture demos of Honey hunt, What comes next? and Number trail were seen once; SCRUM-413 added the last), `bearmatics-pexeso-cards` (the Pexeso card set, the JSON string `"classic"` or the other set's id; missing or unknown = Classic; the one exception to "never sent": Start of a game with a friend sends the chosen set to the rooms server, which stores it with that room).

## Answer feedback and sound

Answer controls are neutral blue before checking, green on success, and red after a valid wrong answer. Editing the answer returns controls and the bear to neutral. Invalid input gets a short localized prompt, without an example, punishment, sound or sad reaction. Text feedback remains available alongside colour, sound and animation.

Sound preference starts **on by default**. Browser audio activates only from a genuine interaction such as Start; it does not autoplay on page load. Settings distinguishes requested, ready, unavailable and muted states. Muting before Start is respected, and mute stops active/scheduled tones immediately. Correct/retry cues use stronger bounded synthesized tones; a distinct two-second completion fanfare plays once after the original session and all required mastery review are finished, without replaying on settings/language changes or unmute. No background music or microphone access is used; the only recorded sound effect is the bear's roar when it is tapped (`public/audio/bear-growl.mp3`, ~0.9 s, chosen by the owner in SCRUM-172; it follows Mute). If the browser blocks audio, practice continues with visual feedback. The bear has short non-looping success/retry reactions; reduced-motion settings disable movement while keeping the expressions. Human listening and device volume remain separate review checks.

English → **Words** levels: **Level 1 · Listen and choose**, **Level 2 · Listen and choose: similar-sounding words**, **Level 3 · Listen and write**. Memory → **Pokémon names** ([SCRUM-395](https://project-22.atlassian.net/browse/SCRUM-395); in Memory since SCRUM-403): **Level 1 · 2 names** and **Level 2 · 4 names** (SK *Mená Pokémonov: 2 mená / 4 mená*; ages 5–7 and 5–8; level 1 has the repeat penalty, level 2 the first-play bonus). Both levels show one large picture of the 15 Pokémon of the Pexeso set (the same files, `src/logic/PokemonArt.tsx`) and 2 or 4 name buttons in random order (`src/english/pokemonNames.ts`: 5/10 questions never repeat a Pokémon, 20 = all 15 once and then 5 different ones, never the same twice in a row). The official names are the same in both languages; the picture's screen-reader name is only "Which Pokémon is this?". Tapping a name speaks and selects it (one shared audio element with the English words, `audio/pokemon/<id>.mp3`); nothing plays by itself, and the names ignore Mute like the English words. The Pokémon names are spoken by the same offline Kokoro voice as the English words (`scripts/build_pokemon_names.py`); there are no game or cartoon clips.

The bear SVG, expression variations and procedural sound patterns were created for Bearmatics. The only third-party images are the Pokémon card pictures in `src/logic/pokemon-cards/` (the second Pexeso card set and Pokémon names), supplied by the product owner; no third-party audio assets are included. A repository-wide license has not been selected by this task.

## Team

| Participant | Responsibility |
| --- | --- |
| Peter (product owner) | Approves scope, reviews each new version **in parallel with QA**, gives the final OK and merges/releases. |
| `dev` | Coordinates work, implements, runs developer checks and the full automatic suite, fixes defects, verifies evidence and releases. |
| `bearmatics-analyst` | Prepares backlog features in Jira: scope, acceptance criteria, subtasks and dependencies; moves approved features to Ready. |
| `bearmatics-tester` | Independently tests **only the changed part** of each delivered version and reports rated, reproducible defects. |

## Delivery workflow

Peter's rules (2026-11-14): QA and Peter's review run at the same time; the Tester tests only what changed; Dev never waits for Peter to fix Tester findings; only Medium/High fixes go back to the Tester; at most 2 retest rounds before asking Peter.

### Activity diagram

```mermaid
flowchart TD
    A[Peter gives the Analyst a feature idea] --> C[Analyst writes scope, acceptance criteria, Jira feature and subtasks]
    C --> D{Peter approves scope in the analysis review task?}
    D -->|Revise| C
    D -->|Yes| R[Feature Ready]
    R --> SEL{Peter: implement SCRUM-X}
    SEL --> RC{Dev readiness check fits current main?}
    RC -->|Drift| C
    RC -->|Yes| E[Feature In Progress; branch, draft PR and preview early]
    E --> F[Dev implements with unit tests, full automatic suite and code review]
    F --> N[Dev messages Peter: new version ready]
    N --> PR[Peter reviews the preview when he has time]
    N --> QA[Tester tests only the changed part]
    QA --> L{Defects?}
    PR --> PF{Peter finds something?}
    PF -->|Yes| FX
    PF -->|No| FIN
    L -->|Yes| MSG[Dev tells Peter briefly what is wrong]
    MSG --> FX[Dev fixes all known findings without waiting for Peter; full suite; test that fails on the old build]
    FX --> SEV{Any Medium or High?}
    SEV -->|Yes, round 1-2| QA
    SEV -->|Yes, after 2 rounds| ASK[Dev asks Peter how to continue]
    SEV -->|Low only| FIN
    L -->|No| FIN{QA passed and Peter has nothing open?}
    FIN -->|Yes| H[PR ready; feature In Review assigned Peter; message: finished, ready for final check]
    H --> M{Peter merges?}
    M -->|Changes| F
    M -->|Yes| V[Dev verifies production bytes against the merged build]
    V --> Z[Feature Done]
```

### Sequence diagram

```mermaid
sequenceDiagram
    actor Peter as Peter - product owner
    participant Dev as Dev
    participant Tester as Tester
    participant Jira as Jira and GitHub
    Peter->>Dev: implement SCRUM-X
    Dev->>Jira: Readiness check, feature In Progress, draft PR and preview
    Dev->>Dev: Implement, unit tests, full suite, code review
    par Parallel
        Dev->>Peter: New version ready, preview link
        Peter-->>Dev: Optional findings
    and
        Dev->>Tester: Short assignment - changed part, criteria, devices
        Tester-->>Dev: Results with High, Medium or Low defects
    end
    loop At most 2 retest rounds
        Dev->>Peter: Short note - what is wrong
        Dev->>Dev: Fix Tester and Peter findings together, full suite, failing-before test
        Dev->>Tester: Retest the feature only, Medium and High fixes
        Tester-->>Dev: Retest results
    end
    Dev->>Jira: PR ready, feature In Review assigned Peter
    Dev->>Peter: Finished, ready for your final check
    Peter->>Jira: Merge
    Dev->>Jira: Verify production bytes, feature Done
```

**Rules behind the diagrams**

1. **Scope:** proposals become requirements only when Peter marks the analysis review task Done.
2. **Early preview:** draft PR and branch preview from the first meaningful commit; they are not approval, QA or release.
3. **Parallel review and QA:** when a version is ready, Dev messages Peter and sends the Tester a short assignment at the same time. The Tester does not wait for Peter.
4. **QA scope:** the Tester tests only the changed part (feature acceptance criteria at the defined devices plus screens sharing the changed code). Dev's full automatic suite covers the rest and is not re-run by the Tester.
5. **Fixes:** Dev reports defects to Peter in one short message and fixes them without waiting for him; Peter's findings that arrive during QA are fixed together with the Tester's. Every fix gets Dev's full suite and a test that fails on the old build. Only Medium/High fixes return to the Tester, who retests the feature only. After 2 retest rounds Dev asks Peter.
6. **Peter's tweaks after QA passed** (sizes, colours, texts, audio): Dev tests plus Peter's eye/ear; the Tester only if behaviour changes. Changes that do not alter the app bundle skip QA.
7. **Final handoff:** when QA passed and Peter has nothing open, the PR is ready and the feature is **In Review, assigned Peter**. Agents never merge or release. After the merge Dev verifies the production files and closes the feature.

**Models and limits:** Dev and Analyst use Claude Opus 5.5, the Tester uses Claude Sonnet 5.5. If a usage limit is hit, work resumes from the same checkpoint after the reset.

## Work tracking: Jira and GitHub

- New planning, agent-owned tasks, decisions and verification evidence live in [Jira project SCRUM](https://project-22.atlassian.net/jira/software/projects/SCRUM/boards/1). Code, commits, pull requests and Cloudflare build checks stay in this GitHub repository. The original GitHub issue history remains intact; its Jira copy is historical, not automatic two-way synchronization.
- Use native feature/child relationships and explicit Developer, Analyst, Tester or Peter ownership. Agent-owner metadata is separate from the authenticated Jira author and does not automatically launch a Hermes worker. Do not use an unassignable service account as an assignee; preserve owner labels/descriptions until the shared Agent owner dropdown is available.
- Keep scope, acceptance criteria, dependencies and evidence concise. Comment only for decisions, blockers, handoffs, approvals and verified results; identify the acting participant. Dev reads back evidence before closing work.
- Current feature: [SCRUM-36](https://project-22.atlassian.net/browse/SCRUM-36), responsive menu scrolling, compact bear header and favicon. Analysis review [SCRUM-41](https://project-22.atlassian.net/browse/SCRUM-41) is approved; development review is separate in [SCRUM-44](https://project-22.atlassian.net/browse/SCRUM-44); [SCRUM-42](https://project-22.atlassian.net/browse/SCRUM-42) owns independent QA. The earlier eight-level contract remains in [development scope](docs/level-progression.md); its acceptance does not accept this new visual feature.
- Creating or assigning a Jira item does not itself approve unresolved product rules, start acceptance QA, or authorize code publication, merges, cloud provisioning or production deployment. The separate-release gate above remains unchanged; checked draft PR/feature preview publication follows the approved early-preview workflow.

## Accepted QA scope

Independent QA of the owner-approved snapshot passed in Chromium and Firefox with no confirmed product defects. It included independent arithmetic/hint checks and practice/review flows, in addition to rerunning developer tests. Peter accepted the documented coverage limits: WebKit/Safari could not launch due to missing host libraries; physical-device behaviour, human sound-quality review and a full accessibility audit remain unverified. This is not a claim of universal browser compatibility or release authorization. Evidence and decisions are recorded in [#12](https://github.com/PeterMacko/Bearmatics/issues/12) and [#14](https://github.com/PeterMacko/Bearmatics/issues/14).

No hosted GitHub Actions CI workflow is included in this initial app publication; test/build evidence comes from local developer and isolated independent-QA runs.

## Addresses

Since SCRUM-377 every screen has its own web address (English words in both languages, the language first), so a screen can be bookmarked, shared and reloaded. Since SCRUM-403 the addresses follow the menu tree: the subject words are `maths`, `logic`, `memory` and `english`, the topic words are the ids in `src/menuTree.ts` (table in **Menu tree** above). The model is `src/routing/route.ts` (pure: parse, format, title); `src/routing/useScreenHistory.ts` keeps the address and the browser history in step with the screen.

| Screen | Address (Slovak: the same with `/sk/`) |
| --- | --- |
| Home | `/en/` |
| Subject screen | `/en/<subject>`: `/en/maths` `/en/logic` `/en/memory` `/en/english` |
| Topic (its level menu) | `/en/<subject>/<topic>`, e.g. `/en/logic/word-search`, `/en/memory/matching-pairs` |
| Level menu with a level chosen | `/en/<subject>/<topic>/<level>`, e.g. `/en/logic/word-search/2` (the level numbers the menu shows) |
| Lesson and its summary | `/en/<subject>/<topic>/<level>/play`, e.g. `/en/memory/matching-pairs/3/play` |
| Bear picks a game, its lesson | `/en/bear-picks`, `/en/bear-picks/play` |
| Account | `/en/sign-in` `/en/sign-up` `/en/profile` `/en/privacy` |
| Games for two, Pexeso with a friend | `/en/games-for-two`, `/en/games-for-two/pexeso` (every Pexeso-with-a-friend screen) |

- **Opening an address** shows that screen with the level chosen. A lesson address (`…/play`) opens the level menu with that level chosen: no lesson starts by itself (lessons are random and sound needs a tap). `/en/bear-picks/play` opens Bear picks' first screen.
- **Wrong addresses** open the nearest valid screen and the address is fixed in place (`replaceState`, no new entry): an unknown level → its topic's level menu, an unknown topic or a topic under another subject (`/en/maths/honey-hunt`) → the subject screen, extra parts → the screen they start with, an unknown subject or page → Home, an unknown language → `/en/`, `/` → `/en/`, `/?lang=sk` → `/sk/`, a trailing slash is dropped, the query is dropped except the developer `?rooms=` override (`/?lang=xx` → `/en/`, `/?account=` → `/en/`), the profile while signed out → sign-in, sign-in/sign-up while signed in → the profile. Course addresses from before SCRUM-403 follow the same rule and are not redirected to the moved games: `/en/logic/6` and `/en/maths/6` → their subject screen (`/en/logic`, `/en/maths`), `/en/word-search` and `/en/small-maths` → Home. `/api/*` and `/about*` are not app addresses.
- **History**: a screen change by a tap adds an entry; choosing a level and switching language replace it. Browser Back and Forward show the screen of that entry, like the app's Back; the app's Back goes `history.back()` when the entry below is where it goes. The app's Back and browser Back go from a topic's level menu to its subject screen and from there to Home; lessons and summaries go back to their level menu. Browser Back in a lesson with work asks the app's leave question: the app steps forward again to the lesson's own entry (`history.go`, no new entry, Forward entries kept), Stay keeps the lesson and its address, Leave ends like the app's Leave, and Back or Forward while the question is up keeps it up (the move is undone the same way; only Stay, Leave or Escape answer it). Without work, and from the summary, browser Back goes where the app's Back goes: the level menu; from a Bear picks lesson, Home. Old lesson entries, Bear picks entries after Stop and account forms after signing in or out are stepped over, so walking Back never shows them again (a sign-in page opened from a link is replaced by the result). A reload in a lesson, or Forward into an ended lesson, shows its level menu on the menu's own entry (no second entry for the same menu). The page title names the screen in the current language: a subject screen "Logic – Bearmatics", a level menu "Word search – Bearmatics" or, with a level chosen, "Word search, level 2 – Bearmatics" (Slovak the same pattern).
- **Windows**: Settings, the hint, the leaderboard, badge details, the streak offer, Pexeso help, the profile windows, the level-age popup, Dress your bear and the leave question opened by the app's Back each add one entry of their own when a tap opens them (the same address). Browser Back closes only that window and keeps the screen, also on the first page of a visit; the next Back changes the screen (or leaves the app). The window's own close (X, Escape, a tap outside, Start, Stay) goes back over its entry, so Forward never opens a window again, and a screen change from inside a window leaves no window entry behind. A window opened without a tap (the leave question after a browser Back) has no entry: Back closes it and the app steps forward again.
- **Level in the address**: a topic's first level is not in the address (`/en/logic/word-search`), any other level is (`/en/logic/word-search/2`). A menu opened from an address with a level keeps that level in the address, also the first one (`/en/logic/word-search/1`), until the menu is left; the next visit writes `/en/logic/word-search` again.
- **Privacy**: an address holds only the screen, its level and the language — never a nickname, age, points, a join code or anything else about the child.

## Hosting and data

Hosting: **Cloudflare Workers with Static Assets**, connected to this GitHub repository by Peter. The MVP is live at https://bearmatics.pro22.workers.dev (release verification in #13); branch previews are at `https://<branch>-bearmatics.pro22.workers.dev`. The workers.dev account name changed from the old account name to `pro22` on 2026-11-20 (SCRUM-226); the old addresses no longer work.

Server and database (SCRUM-96, foundation only): a small Worker script (`worker/index.ts`) runs first for every request (`assets.run_worker_first: true`): plain http gets a redirect to https (301, or 308 for writes; localhost stays on http) and https answers carry `Strict-Transport-Security` (SCRUM-198); `/api` and `/api/*` are answered by the script and every other address is handed to static assets unchanged. `GET /api/health` reports whether the server and database are reachable and the schema version (no data); unknown `/api` addresses return a JSON 404. The database is Cloudflare D1 (SQLite): the live app uses `bearmatics`, all branch previews share `bearmatics-preview` (`previews.d1_databases`), and local development uses a local SQLite file under `.wrangler/`. Schema changes are numbered SQL files in `migrations/`, applied with Wrangler; applying is safe to repeat. Never put personal data in `/api` URLs or logs (invocation logs record URLs); the server logs no request bodies.

Optional accounts (SCRUM-97). Signing in is optional; every screen and exercise works without it. The data kept is exactly this (migration `0002_accounts.sql`): password accounts store the username, a random server salt and a verifier, and an email only if the player adds one; Google accounts store only the Google account ID (`openid` permission, no name/email/photo); every account stores a nickname, its bear look and the time the "A parent knows" box was ticked. Since SCRUM-249 (migration `0006_bear_parts.sql`, additive) the bear look is five small numbers — fur (8), background (8), head (none + 5), neck (none + 5), eyes (none + 3) — checked by the server; the first 8 bears were converted to the same look (star → crown, leaf → flower) and the old `bear` column is still written with the closest old bear for older app versions. Login sessions store only a SHA-256 of the random cookie token. Wrong-password limits store a SHA-256 of the lower-case username (5 tries, then 15 minutes). Deleting an account removes its account and session rows at once. Nothing else about children is stored.

Points and bear badges (SCRUM-117, migration `0003_progress.sql`): for signed-in players only, one row per account with **one point total** (no per-course points, no answers, no lesson lists) and, for 2 days, the started lessons (random ID, size, start and finish time, and a random claim token used by the count-once transaction), only so a lesson counts once. The app adds the lesson's first-try count after the whole lesson (including its review round); the server accepts lesson sizes 5/10/20 and, since SCRUM-324 (Pexeso saves its pair count; migration `0007_pexeso_sizes.sql` widens the size check of the short-lived `lessons` table), 6 and 15, at most ceil(9/4 × size) points per lesson (SCRUM-373: a finished 2-player Pexeso game is saved as its own kind `duo`, migration `0008_duo_games.sql` adds the `kind` column with default `lesson`; a game gives only 1 or 2 points and a game's ID never saves as a lesson or the other way round), only for a lesson started while signed in, and counts each lesson once (one transaction, also for parallel saves). The bear badge is computed from the points (badge n at ceil(600 × (1.05ⁿ − 1)): 30, 62, 95, …) and never stored. Deleting the account deletes both tables' rows.

Daily streak (SCRUM-118, migration `0004_streak.sql`): three more columns in the same `progress` row: `streak` (days in a row with a finished lesson), `last_day` (the last such day, `YYYY-MM-DD` in Slovak time) and `offer_day` (the day of an unlock offer not answered yet). The server decides the day (`Europe/Bratislava`, summer time included) when a counted lesson is saved: next day +1; 1-7 missed days and points > 0 freeze the streak and offer an unlock for min(10 × missed days, max(1, ⌊points / 10⌋)) points; more than 7 missed days or 0 points start again at 1. Yes pays and continues (+1), No thanks starts at 1; an offer not answered until midnight counts as No thanks. Rules in `worker/streak.ts`, fixed-date tests in `worker/streak.test.ts`.

Leaderboard (SCRUM-148, migration `0005_leaderboard.sql`; team rule changed by Peter: leaderboards are allowed): signed-in players see the top 10 and, if lower, themselves with one player before and after. Listed are players with at least 1 point and `accounts.leaderboard = 1` (on by default, switch in the profile). Sent to other players: only place, nickname, bear look (its five parts), current streak and points (no ids or usernames). Order: points, then streak, then nickname A-Z (Slovak order); equal points share the place. Nicknames go through a small Slovak/English rude-word filter (`worker/nicknameFilter.ts`, also inside longer words and with look-alike digits); older nicknames that fail it are hidden from the board until changed. No cheating check (Peter's decision).

2-player rooms (SCRUM-368, Pexeso with a friend): a separate Worker in `rooms/` (own `rooms/wrangler.jsonc`, Durable Objects only, no assets, no database; the `bearmatics` Worker and its config are unchanged). Two deployments of the same code: `bearmatics-rooms` (live, accepts WebSockets only from `https://bearmatics.pro22.workers.dev`) and `bearmatics-rooms-preview` (`env.preview`; accepts `https://*-bearmatics.pro22.workers.dev`, `http://localhost:*` and `http://127.0.0.1:*`); other origins get 403. The app picks the address by host (`src/rooms/roomsUrl.ts`: live host → live rooms, anything else → preview rooms; `?rooms=ws://127.0.0.1:8790` or `VITE_ROOMS_URL` override it for local dev/e2e, never on the live host). One SQLite-backed Durable Object per 4-digit code (`0000`-`9999`, checked by a strict regex before any room is touched) with WebSocket Hibernation. Messages are defined once in `shared/roomsProtocol.ts`; every message carries the protocol version `v` (3 since SCRUM-391), and a client of another version gets `version` and is closed (an app of protocol 2 shows "doesn't work right now"). Start sends the card set the creator chose on the hub (SCRUM-386): `/ws?v=3&op=create&size=6|10|15&set=<set>`, where `set` must be exactly one of `PEXESO_SETS` (`src/logic/pexeso.ts`); a missing, unknown or differently written set (`Classic`, two `set`s) is refused as `bad` before any room is touched. Joining sends no set. The room deals only its set's pictures (Play again too) and every state message carries the room's `set`, so both seats draw that set's faces and card backs; the app drops a state without a known set. The set is only remembered on the creator's device (the same `bearmatics-pexeso-cards` entry as one-player Pexeso); joining never changes the joiner's own choice. The server owns the game: turns, pair/miss, 1.5 s close, scores, end, Play again, leave/away; it ignores taps that are not allowed and never sends the picture of a face-down card. **Stored** (Durable Object storage, per room): the board, the card set, open/found cards, turn, scores, phase, a few times and the two random per-tab ids (from `sessionStorage`); no names, nicknames, account ids or addresses. A room stored before protocol 3 has no set and plays Classic. **Deleted**: a waiting code after 10 minutes without a friend (also when the creator's phone locks or the app goes to the background meanwhile: the code stays and the creator comes back to its seat; only a room whose creator never connected goes after 1 minute), a room 10 minutes after both players left or disconnected, every room at most 2 hours after it was created (a player away for 10 minutes counts as left). **Limits**: more than 20 wrong join codes or 30 new rooms a minute from one client, or an 11th waiting room (code shown, nobody joined yet) while 10 still wait, are refused (`slow-down`; the app says "Too many codes were tried" for Join and "Lots of games are starting right now" for Start). One client is one address, so a class or family behind one IPv4 shares these. Counted in memory only (a `Guard` Durable Object holding a SHA-256 of the client address — IPv4 in full, IPv6 by its /64 — for one minute, a waiting place until the room is joined, left or expired and at most 10 minutes, at most 10,000 clients, never written to storage); a join is counted before the room is asked and refunded unless the room answered no-game/expired (a right code, coming back to one's own seat, a full room or a server error never count), so parallel guesses cannot get past the limit. Per connection at most 20 messages a second are handled; three flooded seconds in a row close it (`bad`). Messages that change nothing (taps that are not allowed, a repeated Play again) write nothing to storage. Room codes and boards use `crypto.getRandomValues`. **Logs**: observability is off for both deployments, so no invocation logs or traces are kept (the room code is in the WebSocket URL); the code prints nothing. No third parties. Commands: `npm run rooms:dev` (local, port 8790, preview rules and the real limits), `npm run test:rooms` (types + tests; also part of `npm run test:server`), `npm run rooms:check` (dry runs of both deployments), `npm run rooms:deploy:preview`, `npm run rooms:deploy` (live; only before the merge that ships the feature), `npm run types:rooms`. The developer Playwright config starts its rooms server as `npm run rooms:dev -- --var ROOMS_LOCAL_NO_LIMITS:1`: its parallel test workers all connect from 127.0.0.1 (one client), so that server skips the wrong-join, create and waiting-room limits. The switch works only when all three hold: the preview env, that var set to `1`, and a loopback client address (`127.0.0.1`/`::1`); the var is not in `rooms/wrangler.jsonc`, so neither deployment has it (pinned in `rooms/config.test.ts`). Deploying needs a Cloudflare API token in `CLOUDFLARE_API_TOKEN` (never committed). `node rooms/probe.mjs <ws or wss base>` runs the 2-player probe (latency, illegal taps, network drops, reload, full room, two rooms, leave, origin, version, rate limit; card sets: room 1 with the second set and room 2 with Classic, both seats get the room's set and only its pictures, also after Play again, and a missing/unknown/differently written set is refused as `bad`). `node rooms/again-loop.mjs <base> <games> [size]` repeats a whole game, Play again by both at once and the next first flip, and logs both players' messages on a failure (the games take the card sets in turn, `ROOM_SET=<set>` plays one; a seat seeing another set fails the game). Both scripts send a player's messages at least 60 ms apart: a scripted player flipping as fast as the echo returns goes over the 20 messages a second, and the server ignores the extra flip or Play again (SCRUM-385; the app sends at most one card tap per 300 ms). `SEND_GAP_MS=0` on the loop shows it.

Passwords: the browser derives a key with PBKDF2-SHA256 (600,000 rounds, salt `bearmatics-v1:` + lower-case username) and sends only that key; the server stores SHA-256(random server salt ‖ key), which stays within the free plan's 10 ms CPU. The plain password is never sent, stored or logged. Session cookie `bm_session`: HttpOnly, Secure, SameSite=Lax, Path=/api, 30 days, restarted on every visit. Writes (`POST`/`PATCH`/`DELETE`) must carry our own `Origin` and a JSON body. Google sign-in needs `GOOGLE_CLIENT_ID` (wrangler `vars`) and the secret `GOOGLE_CLIENT_SECRET` (set by Peter in Cloudflare for Production, Previews Base and any existing branch preview). Password reset by email is not available yet (SCRUM-116); the sign-up screen says so. The in-app privacy page (Sign in → What we store) lists the same rules in SK/EN.

## Local development and developer checks

Use Node.js `^26.12.1` (supported Node 26.x starting at 26.12.1; validated here with Node 26.12.1 and npm 11.19.1). Install the exact dependency tree from the committed lockfile:

```sh
npm ci
npm run dev
```

The development server binds to localhost. To verify the foundation:

```sh
npm run format:check
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run deploy:check
npm run test:server
```

`npm run test:server` runs the server tests in Node: handler unit tests, a configuration guard (previews never point at the live database, TOML matches JSONC, only `/api` reaches the script) and an integration test that starts the real Worker runtime with an empty local D1, applies the migrations twice and checks `/api/health`, the JSON 404 and unchanged app files. It needs a built `dist/` (`npm run build` first). The developer browser suite also runs `tests/e2e-accounts` (projects `accounts-chromium`/`accounts-firefox`) against `scripts/accounts-server.sh`, which starts `wrangler dev` on port 4187 with a fresh, migrated local database. To run the server locally: `npm run build`, `npm run db:migrate:local`, then `npx wrangler dev` and open `http://localhost:8787/api/health`. After changing bindings in `wrangler.jsonc`, run `npm run types:worker` to regenerate `worker/worker-configuration.d.ts`.

Code is formatted with Prettier (pinned dev dependency; `.prettierrc.json`, 100-character lines). Run `npm run format` before committing; `format:check` must pass. Markdown docs, generated output and Cloudflare config are excluded in `.prettierignore`. The one-time reformat commit is listed in `.git-blame-ignore-revs`; use `git config blame.ignoreRevsFile .git-blame-ignore-revs` for useful blame.

The README's menu tree, Bear picks topic shares and games-per-age tables are checked against the code by `src/readmeTables.test.tsx` (part of `npm test`; the text between the `<!-- generated:<name> -->` markers); after changing the tree, ages, points or level names, run `UPDATE_README=1 npx vitest run src/readmeTables.test.tsx` to rewrite them.

Code is linted with oxlint (pinned dev dependency; `.oxlintrc.json`): correctness rules, TypeScript and React rules, React hook rules and unused variables/imports, all as errors. `npm run lint` must pass with zero findings. If a rule conflicts with intended behaviour, keep the code and add `// oxlint-disable-next-line <rule> -- <reason>`; never change hook dependencies without a test proving behaviour is unchanged.

**Refactor equivalence check** (for "no visible change" work): `node scripts/equivalence/run.mjs --base main --head WORKTREE` builds both revisions (git refs are built in a temporary worktree and cached by commit; `WORKTREE` = the current working tree; or pass `--base-dist`/`--head-dist`), serves them on loopback ports and renders every screen state (`--list-states`: Home, every subject screen (`subject-<subject>`: Maths, Logic, Memory, English) and every topic's level menu (`menu-<topic>`: Small maths, Add & subtract, Multiply & divide, Honey hunt, What comes next?, Word search, Number trail, Matching pairs, Pokémon names, Words; SCRUM-403 replaced the course menus by them), Small maths levels 1–3, Add & subtract, Words listen/write, hint, settings, leave, wrong/correct answers, summaries, sign-in, privacy, signed-in bar and Add & subtract menu, profile and leaderboard with mocked `/api`, and `*-200` variants of Home, the Add & subtract menu, the Maths subject screen, a lesson, the signed-in summary and the profile with 200% text; since SCRUM-335 also the picture demo's still frames, Honey hunt Levels 1–2 (ready, arrows planned, wrong walk, solved, summary), What comes next? Levels 1–3, Matching pairs with 6/10/15 pairs (one card open, a miss, a pair, summary), Word search Levels 1–3 (ready, a letter marked, a word found, letters mode, all found, summary), Bear picks (age, next game, an Add & subtract game's summary), signed-in Honey hunt/Matching pairs/Word search summaries, Dress your bear, every profile window including the grown-up question, the full-screen bear, a What comes next? summary, the Matching pairs help window, the streak unlock offer, and `*-200` variants of a Honey hunt lesson, Matching pairs with 15 pairs, Word search Level 3, Dress your bear and a profile window; since SCRUM-418 also Number trail (the picture demo, Levels 1–4 ready, half a line, Next step's glowing square, solved, summary, signed-in Level 3 summary, and Level 4 at 200%); every state is reached through Home → subject → topic like a child, and lesson state ids keep the engine's level numbers: `logic1`–`2` = Honey hunt 1–2, `pattern3`–`5` = What comes next? 1–3, `pexeso6`–`8` = Matching pairs 1–3, `maths1` = Add & subtract 1, `english1`/`3` = Words 1/3, `trail1`–`4` = Number trail 1–4) at every defined device in EN and SK, with seeded `Math.random`, a fixed clock (dates stay at that instant, so summary times read 0:00; timers move only with the page clock) and reduced motion. States that a timer would end (a Pexeso miss, the demo) pause the page clock before the capture. Per element it compares the bounding box, scroll size and a fixed list of computed properties (also `::before`/`::after`), plus `body.outerHTML` and the focused element; it prints counts and the first `--limit` differences and exits 1 on any difference. Full matrix (115 states × 15 devices × 2 languages = 3,450 snapshots per build and browser) takes about 100 min in Chromium on a 2-CPU machine (estimated from 80 min measured with 94 states; about 13 min with `--workers 6` on a 16-CPU one; Firefox about four times as long); use `--quick` (3 devices), `--only 390x844,...` (also any other `WxH`, e.g. breakpoint boundaries: touch by default, `WxH-mouse` without), `--states ...` or `--langs en` while iterating, then run the full matrix once. `--dom-replace 'FROM=>TO'` accepts one intended markup change (e.g. a removed class) by replacing it in the base HTML before the DOM comparison; the report counts the replacements. `--screenshots` adds full-page pixel comparison as secondary information only (Chromium shows a few noisy pixels between identical builds); a build that holds the owner's Pokémon card files would put them into those pictures (the Matching pairs menu shows the Pokémon card back), so use `--screenshots` only with builds made without them (`git archive <ref> -- . ':(exclude)src/logic/pokemon-cards/*.webp'`, built, then `--base-dist`/`--head-dist`). Firefox: `--browsers chromium,firefox` with `PLAYWRIGHT_BROWSERS_PATH` pointing at an installation that has Firefox (e.g. on the macs4 runner `PLAYWRIGHT_BROWSERS_PATH=~/hermes-runner/browsers`). Results go to `$TMPDIR/bearmatics-equivalence/run-*` (`--out` to choose).

The browser smoke test starts/stops a local production preview automatically. On Linux, Playwright may require OS browser dependencies; install them through your administrator if the browser reports missing libraries. `deploy:check` is a Wrangler dry run, not a cloud deployment. These are developer checks, not independent QA signoff. Developer browser tests complete real sessions on every level, cover 5/10/20 exercise counts, language switching, modal keyboard focus and a 320px Slovak layout. Unit/component tests cover the pure math engine, invalid input versus wrong answers, retries, exact session completion, first-try counts, language state and leave confirmation. This is developer verification, not independent QA or a complete accessibility audit. Developer checks also cover hint formulas for each operator/blank, zero/boundary values, decomposition, stage/language preservation, hint-assisted scoring, review requeueing and narrow layouts. Developer checks also cover neutral/error/success control colours, bear expressions, reduced motion, opt-in native Web Audio, mute, blocked audio and duplicate-submission suppression.

Dependencies are pinned. npm 11 install-script approvals are limited to the locked esbuild/workerd versions in package.json. Do not broadly approve unrelated dependency scripts. `npm audit` can be run to check the current dependency advisories.

## Cloudflare connection settings

`wrangler.jsonc` is the canonical configuration and includes the required `previews: {}` block for branch previews. `wrangler.toml` is an equivalent alternative; keep both in sync and use `--config wrangler.toml` to select TOML explicitly (Wrangler otherwise discovers JSONC first). Both enable persistent invocation logs with `observability.logs.enabled`, `invocation_logs` and `persist` set to `true`. Both also turn on Workers tracing for 20% of requests (`observability.traces.enabled: true`, `head_sampling_rate: 0.2`, SCRUM-234) to show timings, slow calls and errors through the Worker and D1. On the free plan, logs and traces share one daily allowance (see the Observability page in the Cloudflare dashboard for the current figure; Cloudflare's pricing changes on 2026-12-01); when it is reached Cloudflare stops saving them until 00:00 UTC, with no charge and no effect on the app. Heavy test runs against a preview use up the same daily allowance. Preview observability uses the top-level settings unless explicitly overridden. These are runtime/request logs, not browser audio logs or build logs; do not log children's answers or personal data. Cloudflare log retention/usage follows the account plan.

After the application PR is merged into `main` with Peter’s approval, and the first deployment is authorized, connect the repo as a Worker with these settings:

| Setting | Value |
| --- | --- |
| Worker name | `bearmatics` (must match wrangler.jsonc) |
| Root directory | Repository root |
| Production branch | `main` |
| Build command | `npm run build` |
| Deploy command | `npm run deploy` (applies live-database migrations, then `wrangler deploy`) |
| Preview command | `npm run deploy:preview` (applies preview-database migrations, then `wrangler preview`) |
| Preview builds | Enabled; preview URLs are public unless protected |
| Build variable | `NODE_VERSION=26.12.1` (or a compatible installed Node version) |
| Database bindings | D1 `DB`: live `bearmatics`, previews `bearmatics-preview` (IDs in `wrangler.jsonc`; `wrangler.preview-migrations.jsonc` must match the preview entry). Created by Peter in the Cloudflare dashboard. |

Wrangler serves static files from `dist` with SPA fallback; the server script only handles `/api`. The build token must be allowed to edit D1 so the deploy commands can apply migrations. Cloudflare installs dependencies before the build. The initial production release was verified in #13. Do not treat a successful dry run as a live release. Feature branches use preview builds (`npx wrangler preview`), never the production deploy command. Add the actual verified stable Preview URL to the draft PR; do not guess it from a branch name. A failed build leaves the last successful preview unchanged, so record the previewed revision and use a deployment-specific URL for exact owner/QA approval when available. Publishing to the production branch can trigger deployment once Git integration is connected; obtain release authorization first.

## Planning links

- [Team kickoff and conventions #1](https://github.com/PeterMacko/Bearmatics/issues/1)
- [MVP scope and task breakdown #5](https://github.com/PeterMacko/Bearmatics/issues/5)
