# Updraft — Plan (v1.0, Ready to build)

Source of truth: the "Updraft — Plan" doc (Dec 4, 2026). This file is a copy for the repo.

## 1. Overview
A phone-friendly web game. A round is seven quick prompts like "Name a TV star". The player answers, and the game ranks the answer 1 to 7 by how niche it is: the more obscure a valid answer, the higher the rank and the higher a hot air balloon climbs. Original name, look and prompts.

## 2. Goals and non-goals
- Goals: a fun, quick round (a few minutes) that works well on a phone; final altitude is the score, easy to share.
- Non-goals for v1: accounts, leaderboards, multiplayer, plane/drone vehicles, monetization.

## 3. Scope
- v1: rounds of 7 prompts from 12 categories, 30 s timer, niche ranking from popularity lists, wrong-answer bonus time, skip, one hint per round, balloon climb, end screen with altitude and share.
- Later: daily shared round, share card, more vehicles, streaks.

## 4. Features and acceptance criteria
- **Round of 7 prompts:** done when a round serves 7 of the 12 v1 categories in a row and ends on a results screen.
- **30-second timer per prompt:** done when each prompt counts down from 30 s and moves on at 0. Unlimited answers; the best rank counts.
- **Niche ranking 1–7:** done when an answer on the category's list gets its rank (7 = most niche) within about a second on a mid-range phone.
- **Wrong answer:** done when an answer not on the list shows "not recognized, try again" and adds 5 s, at most +10 s per prompt.
- **Skip:** done when the player can skip a prompt, moving on with no climb for it.
- **Hint:** done when every prompt has its own tailored text clue pointing to one of its most niche answers, and the player can use Hint only once per round; after that the button is gone. Clues AI-drafted and reviewed by Ethan; no rank cap for a hinted answer.
- **Balloon climb:** done when the balloon rises 100 ft per rank of the prompt's best answer (up to 700 ft a prompt, 4,900 ft a round), a skip or a timeout with no valid answer adds nothing, and the final altitude shows at the end.
- **End screen and share:** done when the round ends on "You reached 4,200 ft" style altitude in feet, and a Share button copies a short spoiler-free emoji result.

## 5. User flows and screens
Vehicle: hot air balloon; plane or drone later. Three screens:
1. **Start:** title, how to play in one line, Play button.
2. **Play:** prompt, 30 s timer, answer box, rank shown after each answer, the balloon climbing, Hint (once per round) and Skip buttons.
3. **End:** final altitude in feet, each prompt's best answer and rank, Share and Play again buttons.

## 6. Architecture
Two parts: (1) a build script that pulls public popularity data and writes one JSON file per category; (2) a static web game that loads those files and does all matching and ranking in the browser. No backend.

## 7. Tech stack
- Game: Vite + TypeScript, no framework, CSS animation for the balloon, a small fuzzy-match library for misspellings.
- Build script: Python 3.12 using the free Wikipedia and Wikimedia page-view APIs.
- All cross-platform.

## 8. Data model
Prompt bank: one JSON file per category, shipped with the game. It holds the prompt, its one hint clue, and the answers; each answer has a name, aliases (nicknames, common misspellings) and a rank 1–7 from its popularity. No player data stored in v1.

v1 categories:
1. Name a TV star
2. Name a band
3. Name an NBA player
4. Name a TV show
5. Name a city outside the US
6. Name a dog breed
7. Name a movie from the 1990s
8. Name a video game
9. Name a singer
10. Name a dinosaur
11. Name a country in Africa
12. Name a famous scientist

## 9. Integrations
Ranking uses popularity lists. Each category ships with a list of valid answers scored by public popularity data such as Wikipedia page views, split into 7 bands (7 = most niche). Built once by a script at build time; the game ranks in the browser with no server or per-guess cost.

## 10. Security
No accounts, no secrets, no player data. The build script uses public APIs with no keys and a descriptive User-Agent.

## 11. Hosting/deploy
Free static site on GitHub Pages; nothing runs on a server.

## 12. Testing plan
Unit tests (Vitest) for matching, aliases, ranking, timer and hint rules; a check that every category file has a hint and at least a few hundred answers; Ethan playtests on his iPhone.

## 13. Milestones
1. **M1 core loop:** one hand-made category, 30 s timer, answer matching and ranking, balloon climbs.
2. **M2 popularity lists:** build script produces all 12 category files with aliases and 7 bands.
3. **M3 rules:** wrong-answer bonus time, skip, hints (AI-drafted, Ethan reviews).
4. **M4 end screen and deploy:** altitude, share button, live on GitHub Pages.
5. **M5 playtest:** tune bands and aliases from Ethan's phone playtests.

## 14. Risks and open questions
Lists need good aliases (nicknames, misspellings) or valid answers get rejected. Rank bands may feel lumpy in smaller categories; the M5 playtest tunes them.

## 15. Definition of done for v1
Every v1 feature meets its "done when", tests pass, the game is live on GitHub Pages, and a full round plays smoothly on Ethan's iPhone.

## 16. Steps that can't run in the cloud
None need the laptop; everything builds in the cloud. Only the iPhone playtest is Ethan's to do.

## 17. Change log
Dec 4: plan marked v1.0. Defaults accepted: 100 ft per rank, timeout counts as no climb, three screens, Fruit and Car brand swapped for TV show and Singer.
Dec 7: M1 uses a small built-in typo matcher (edit distance with a typo budget that ignores shared endings like "saurus") instead of a fuzzy-match library, to keep the game dependency-free.
Dec 11: M2 builds the lists from English Wikipedia only (Wikidata's query service was down): candidates are the links on chosen Wikipedia list pages, kept when their short description fits the prompt, ranked by a mix of English page views over the last 60 days (60%) and how many other-language Wikipedias have the article (40%), so a short news spike can't beat lasting fame; each article's redirects become aliases, plus a few hand-picked nicknames. "Country in Africa" is a closed set of 54, so it has fewer answers than the other categories.
Dec 11: M3 keeps the 12 hint clues in src/data/hints.ts instead of in each category file, so the build script can regenerate the lists without touching Ethan-reviewed clues.
Dec 11: M5 checks (before the iPhone playtest): a typo only counts when its first letter is right, so unrelated names can't pass as typos ("Boston" was matching "Rostov"); redirects that name part of an article (a tour, a list, a relative) are no longer aliases, and for TV shows, films and games a redirect must look like another way to write the name.
Dec 11: after the playtest, Ethan asked for a chunky retro pixel-art look. The screens now use two bundled pixel fonts (Silkscreen and Pixelify Sans, both OFL, from npm), navy panels, a pink Play button and pixel art drawn for Updraft (balloon, sun, clouds, hills) as character grids in src/balloon.ts. No mode toggles or mute button, since v1 has one mode and no sound.
Dec 11: Ethan asked for the look to follow his reference more closely and for the sky to change with altitude. The screens gain a top stats panel, a square sound button with small chiptune sounds made in code (no sound files), a stack of full-width menu buttons, a pink and cyan offset title, and six altitude skies (fields, low clouds, high sky, sunset, stratosphere, space with stars) that fade in as the balloon climbs; space is reached at 85% of the maximum climb. Names, wording and art stay Updraft's own.
Dec 11: Ethan asked for more accepted answers. Every list now goes deeper (from about 9,000 answers in all to about 21,500), with more source pages for cities, games and dog breeds; ranks still come from the same fame score, so old answers may move down a rank. Topic pages (like "Loot box" or "Genome editing") are kept out of the game and scientist lists, an alias now gets one typo fewer than a main name, and hint clues must point at rank 4 or higher, since the new deep tail is too obscure for a clue. Dog breeds barely grew: Wikipedia lists few more.
Dec 11: Ethan asked for light blue instead of dark navy. The page, panels, buttons and inputs are now light blue with mid-blue outlines and dark blue text; the big pink button stays. The altitude skies still darken toward space up high, since that is the climb itself.
Dec 12: Ethan typed a Brazilian city for "Name a city outside the US" and it was refused: the list held about 15 Brazilian cities. World cities now also take every place outside the US with 50,000 or more people (or a famous smaller town) from Wikidata, ranked by the same fame score and kept to the best known 6,000 (from 1,600). The matcher also reads "St"/"Mt", Roman numerals, plurals and "Natal, Brazil" style answers, and a category can list names that never count, so US cities and country names can't pass as a namesake or a typo of a foreign city. Singers add Latin, K-pop and Afrobeats sources (1,800 to 2,221), dog breeds add 15 designer crossbreeds, and NBA players get nicknames like Jordan, Zion and AI.
Dec 12: Ethan asked for a lot more questions. The game goes from 12 prompts to 60, adding 48 across sports, music, film and TV, games, books and art, history, nature, places, food and things. The new lists come straight from Wikidata (each prompt is a query for its kind of thing, with at least a few Wikipedia languages covering it) and are ranked by English article length (60%) and how many other-language Wikipedias have the article (40%), since page views can't be fetched fast enough for about 80,000 names. Wikidata's English alternative names become aliases, with crude nicknames filtered out, and each list can add hand-picked famous titles that its query misses (Wikidata files some famous things, like Bohemian Rhapsody or Chicago, under unusual classes). The two small closed sets (chemical elements, countries) have fewer answers than the rest. The matcher now reads + and # so C++ and C# stay apart from C. Rounds now deal prompts like a shuffled deck, so no prompt comes back until all 60 have been played.
Dec 17: Ethan said 60 prompts is enough, but friends' niche answers were refused (83 of about 600 niche test answers missed, mostly anime, indie bands, singers and TV actors). Every open-ended prompt now adds a deep tail of niche answers from Wikidata after its ranked list: broader classes (manga as anime, multisport clubs as soccer clubs, sports disciplines as sports) and lower Wikipedia language floors. Tail answers all score rank 7 and keep only Wikidata's English alternative names as aliases (up to 6), so the ranks of the main list, and the hints, stay as they were. The matcher gives tail answers one typo fewer, so a misspelled famous name can't land on an obscure namesake. The three closed sets (Africa's countries, all countries, chemical elements) have no tail.
Dec 18: Ethan asked for two new buttons on the play screen. Fast-fwd ends the current prompt now and scores the best answer so far (unlike Skip, it keeps the climb). A mic button fills the answer box by voice through the browser's own speech recognition (webkitSpeechRecognition on iPhone Safari); it never submits by itself, stops when the prompt ends, and is hidden where the browser has no support. Nothing is recorded or sent by the game.
Dec 18: Polish from Ethan, keeping the pixel style. The time bar is taller and split into 15 blocks (2 s each) that go out one at a time and turn pink in the last 5 seconds. Text fixes found in 375 and 390 px screenshots: Pixelify Sans kerning made letters touch (Ty, uT), so body text has kerning off and a little letter spacing; its 1, 5 and 7 read oddly, so body digits use Silkscreen's; Silkscreen Bold's 4 read like a letter, so pixel headings use the regular 4; the start-screen sun sat on the title; the final altitude no longer splits from "ft"; long one-word answers wrap instead of widening the page.
Dec 18: Ethan asked for Skip and Fast-fwd to share one spot. Each question starts with Skip (no climb); once an answer is accepted, Fast-fwd (score now) takes its place for the rest of that question.
Dec 18: One more pass on accepted answers (Ethan: "squeeze a little bit more" in). 318,277 to 370,392 answers across the 60 prompts. Deep tails take more Wikidata items on most prompts, and big lookups run one class or job at a time because Wikidata timed out on them whole. Fixed lookups that missed real answers: NFL and NHL tails use Pro Football Reference and NHL.com ids (rookies with no team on Wikidata), wrestlers add anyone with a Cagematch id, rivers add Wikidata's other river types (the Zambezi is a "main stem"), authors add children's and science fiction writers. A few items Wikidata files oddly are added by title (Nyck de Vries, Dude Perfect, Sidemen, Hatchet), plus hand aliases players type (Spikeball, Steel drum, Static Shock, Red Hood, Chivas, Yellowstone, The Great Wave, Percy Jackson). Birds and mammals accept a shared last word ("Mockingbird", "Warbler") for the best-known one. A fresh test of 895 niche answers: 27 refused before, 3 now. "Frozen" (a 1997 film) and "Minecraft" (a book) stay out so the famous ones can't score there.
Dec 18: Ethan asked for a discreet way to report niche answers that didn't count. The end screen has a small link at the foot, "Niche answer didn't count? Suggest it", that opens a panel listing the answers refused that round (with their prompts) to tick, plus a box for another answer. Send posts each one to a Google Form as a form response (no account, nothing about the player); the destination is one setting, REPORT_URL in src/report.ts, a pre-filled form link with PROMPT and ANSWER typed in its fields. It ships empty, so Send stays hidden until Ethan picks where reports go. Reports get checked by hand about once a month and good ones added to the lists.
Dec 18: Ethan made the Google Form for suggestions (two short answers, Answer and Prompt), so REPORT_URL now holds its pre-filled link and Send is on. Each suggestion is posted to the form's formResponse address in the background (no-cors, so the page can't read the reply); responses land in Ethan's Sheet. The link is a public form address, not an email or account.
Dec 18: Famous names stuck in a prompt's niche tail scored rank 7 (Rey Mysterio, playing the public site). The tail is Wikidata's wider pool, sorted only by sitelinks, so a name the ranked list's sources missed landed there however famous. The build now checks each tail's best-linked items (up to 300 per prompt, with at least the ranked list's median language count and a Wikipedia description of the same kind, so Mike Tyson stays a niche wrestler answer) and scores them exactly like the ranked list; any that would rank 1 to 6 take that rank. 2,961 answers moved off rank 7 across the 60 prompts (Rey Mysterio and Seth Rollins rank 1, Teletubbies 1, Aarhus 2). The ranked list's own ranks don't change.
Dec 18: Ethan asked for the GitHub repo to look nice. The README has a pixel banner made from the game's own balloon, sky and title art, three phone screenshots (start, mid-round, end) taken from the built site at 390 px, a Play now link, how to play, features, tech, how to run it and data credits. Images live in docs/images/.
