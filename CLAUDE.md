# CLAUDE.md — Updraft

Read PLAN.md before any work. It is the source of truth for scope, rules and milestones.

## How to work here
- Build one milestone at a time (M1 to M5 in PLAN.md). Don't start the next milestone until the current one meets its "done when" criteria and tests pass.
- Keep v1 small. Anything listed under "Later" or "Non-goals" stays out.
- Keep the game original: its own name, look, art and prompts. It must not copy any existing game.
- Stack: Vite + TypeScript, no framework, CSS animation; Vitest for tests; Python 3.12 for the data build script.
- No backend, no accounts, no secrets, no player data. Public APIs only, with a descriptive User-Agent and no keys.
- Phone first: test layouts at iPhone width.

## Commands (fill in as they are added)
- `npm install`, `npm run dev`, `npm test`, `npm run build`

## Workflow
- Work on a branch, open a PR per milestone, and describe what was built and how it was tested.
- Update the change log in PLAN.md when a decision changes.
