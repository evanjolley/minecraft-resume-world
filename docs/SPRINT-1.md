# Sprint 1 brief (2026-10-25), and the shared agent rules

Evan's direction from Sprint 1 that still holds, and the rules every agent
follows. `docs/GOAL.md` is the current spec and wins wherever the two differ.
Each agent works in its own git worktree and branch. The coordinator merges.

## What still holds from Sprint 1

1. **Single player only.** No seeing other visitors. Every visitor gets their
   own world and their own conversation with AI Evan, which no other visitor
   sees (Evan can read it: docs/SECURITY.md "Privacy"). Multiplayer
   presence and video screens with proximity audio are cancelled.
2. **Identity and persistence.** Guests, passkey sign in and nicknames, and a
   visitor's world stays changed when they come back.
3. **AI Evan.** An agent that moves around the world, gives tours with
   `/hub` and `/tp`, and tells visitors about Evan. It remembers what each
   visitor said across visits and knows a lot about Evan, loaded through an
   interview Evan can sit through.
4. **Scale.** Design for 1,000 people talking to AI Evan at once, each in
   their own world. Every backend choice is made with that in mind.
5. **Efficiency.** Wherever the code can be faster, leaner or more scalable,
   make it so.
6. **Minecraft fidelity is authorized.** Any missing block, physics behavior,
   mob, recipe, command or rule a build or feature needs may be built, and
   anything wrong versus vanilla may be corrected toward vanilla.

The world itself is now hub and spoke. Places are rows in `src/poi.js` and
builds follow `docs/builds/README.md`. The Sprint 1 road and plot layout is
archived as `/world claude-opus-5-1`.

## Shared rules

- **Facts about Evan** come only from the repo (`public/EvanJolley_Resume.pdf`,
  `docs/ai-evan/03-corpus.md`, `docs/pois/`) or from Evan.
  Never invent facts about Evan or any other real person. If a build wants a
  detail you do not have, make it generic, and list it as a question in your
  final report.
- **This repo is PUBLIC.** Personal corpus material (interview answers, memory
  dumps) goes in gitignored paths only (`corpus/`, as today).
- **Nothing outward-facing.** Do not deploy, do not run `wrangler deploy`, do not
  create Cloudflare resources, do not call paid APIs, do not push. Code against
  bindings and verify locally (vite dev, wrangler dev / miniflare, Playwright).
- **Commit on your own branch** with explicit pathspecs
  (`git commit -m "..." -- paths`), never `-a`. Do not merge into main.
- **Tests.** The full suite is roughly 900 tests and slow. Run the specs that
  touch your area plus `npm run smoke`. Add specs for what you build.
- **Screenshots** that show your result go in
  `~/.agent-library/minecraft-resume-world/2026-10-25-sprint-1/<your-area>/`.
- **American spelling** in new prose. Match the surrounding code style.
- **Final report**, under 300 words: what shipped (commits), what is unfinished,
  any decision Evan needs to make (with a recommendation), and any files you
  touched outside your area (so the coordinator can expect merge conflicts).
