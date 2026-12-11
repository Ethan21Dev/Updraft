# CLAUDE.md — Updraft

Read PLAN.md before any work. It is the source of truth for scope, rules and milestones.

## How to work here
- Build one milestone at a time (M1 to M5 in PLAN.md). Don't start the next milestone until the current one meets its "done when" criteria and tests pass.
- Keep v1 small. Anything listed under "Later" or "Non-goals" stays out.
- Keep the game original: its own name, look, art and prompts. It must not copy any existing game.
- Stack: Vite + TypeScript, no framework, CSS animation; Vitest for tests; Python 3.12 for the data build script.
- No backend, no accounts, no secrets, no player data. Public APIs only, with a descriptive User-Agent and no keys.
- Phone first: test layouts at iPhone width.

## Commands
- `npm install`: install dev tools
- `npm run dev`: local dev server (add `-- --host` to open it on a phone on the same Wi-Fi)
- `npm test`: Vitest unit tests (`tests/`)
- `npm run typecheck`: TypeScript check
- `npm run build`: type check and build the static site to `dist/`

## Code map
- `src/matching.ts`: normalizing, typo-tolerant answer matching (aliases + edit distance)
- `src/ranking.ts`: 1–7 rank per answer, best-of per prompt, 100 ft per rank, round altitude
- `src/timer.ts`: clock-based 30 s countdown
- `src/data/`: category files (M1: one hand-made category)
- `src/main.ts`, `src/style.css`, `src/balloon.ts`: screens, styling, balloon art

## Workflow
- Work on a branch, open a PR per milestone, and describe what was built and how it was tested.
- Update the change log in PLAN.md when a decision changes.
