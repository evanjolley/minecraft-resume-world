# Minecraft resume world

Evan's personal site as a walkable Minecraft world (world.evanjolley.com). Browser
voxel engine on noa-engine, served as static files plus a Cloudflare Worker.

## Read first
- `docs/GOAL.md` is the current spec and overrides every older doc and rule below it
- `docs/STATUS.md` for where things stand and what is next
- `docs/SPRINT-1.md` for the shared agent rules
- `docs/FUTURE.md` for the long-form roadmap, `docs/REPORTED.md` for bugs from play
- `docs/builds/README.md` and `docs/pois/<id>.md` before touching any POI build or the hub

## Hard rules
- The repo is PUBLIC. Personal material about Evan lives only in gitignored `corpus/`.
- A push to main runs CI smoke only. Publishing needs Evan's go and the Cloudflare secret.
- Single player only. Each visitor has their own world and AI Evan chat, unseen by other
  visitors. Chats and /bug reports are saved for Evan (docs/SECURITY.md "Privacy").
- Facts about Evan come from the resume, the repo, or Evan. Never invent them.

## Commands
    npm install
    npm run dev       # http://localhost:5173
    npm run smoke     # fast check
    npm test          # full suite, slow
