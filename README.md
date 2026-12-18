<p align="center">
  <a href="https://ethan21dev.github.io/Updraft/"><img src="docs/images/banner.png" alt="Updraft: go niche, float higher" width="100%"></a>
</p>

<p align="center">
  <b>A quick word game for your phone: name the most niche answer you can, and watch your balloon climb.</b>
</p>

<p align="center">
  <a href="https://ethan21dev.github.io/Updraft/"><b>▲ Play now ▲</b></a>
  &nbsp;·&nbsp; free &nbsp;·&nbsp; no sign-up &nbsp;·&nbsp; works in any phone browser
</p>

<p align="center">
  <img src="docs/images/start-screen.png" alt="Start screen with the balloon over green hills" width="30%">
  &nbsp;
  <img src="docs/images/mid-round.png" alt="A prompt mid-round: Name a Formula 1 driver, with the timer, the balloon and answers ranked 1 and 3" width="30%">
  &nbsp;
  <img src="docs/images/end-screen.png" alt="End screen: You reached 3,000 ft, with each prompt's best answer and its climb" width="30%">
</p>

## How to play

1. Tap **Lift off**. A round is 7 prompts, like *Name a pro wrestler* or *Name a city outside the US*.
2. You get 30 seconds per prompt. Type (or say) as many answers as you like.
3. Every answer has a rank from 1 (the obvious pick) to 7 (the deep cut). Your most niche answer counts, and each rank is 100 ft of climb.
4. Climb through the sky, from the fields past the clouds and sunset up to space. A perfect round reaches 4,900 ft.

An answer that isn't on the list gives you 5 more seconds (up to 10 per prompt). You get one hint per round, Skip if you're stuck, and Fast-fwd to score as soon as you're happy.

## Features

- **60 prompts, over 370,000 accepted answers**, from sports stars and bands to volcanoes, cheeses and chemical elements.
- **Forgiving answers:** typos, missing accents, nicknames and short forms count ("Lebron", "Malmo", "The Rock").
- **Ranked by real fame:** Wikipedia page views and language counts decide how niche each answer is.
- **Pixel-art sky** that changes as you climb, with its own balloon, clouds, sun, moon and stars.
- **Speak your answer** with the mic button (where the browser supports it).
- **Share your round** as a tiny emoji chart, and suggest a niche answer that didn't count from the end screen.
- Made for phones first. No accounts and no ads, and the game keeps nothing about you.

## Tech

- [Vite](https://vite.dev) + TypeScript, no framework, CSS animation
- [Vitest](https://vitest.dev) for tests
- Python 3.12 script (`scripts/build_categories.py`) that builds the answer lists from Wikipedia and Wikidata
- Static site, deployed to GitHub Pages by GitHub Actions

## Run it locally

```sh
npm install
npm run dev
```

Open the address it prints. To try it on a phone on the same Wi-Fi, run `npm run dev -- --host` and open the "Network" address.

```sh
npm test            # unit tests
npm run typecheck   # TypeScript check
npm run build       # build the static site to dist/
```

To rebuild the answer lists (slow, and it uses the public Wikipedia and Wikidata APIs):

```sh
python3 scripts/build_categories.py            # all prompts
python3 scripts/build_categories.py wrestlers  # one prompt
```

See [PLAN.md](PLAN.md) for the full plan, the rules and the change log.

## Credits

Answer lists come from [Wikipedia](https://www.wikipedia.org) (text under CC BY-SA) and [Wikidata](https://www.wikidata.org) (CC0), with page view counts from the Wikimedia APIs. Fonts: [Pixelify Sans](https://fonts.google.com/specimen/Pixelify+Sans) and [Silkscreen](https://fonts.google.com/specimen/Silkscreen) (SIL Open Font License). The balloon, sky and all other art are original to Updraft.
