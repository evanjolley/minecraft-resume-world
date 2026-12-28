# Goal: finish the Minecraft resume world

Minecraft-faithful, hub-and-spoke, with a best-in-class AI Evan, deployed for testing at world.evanjolley.com.

Read CLAUDE.md and docs/STATUS.md for orientation only. This file overrides every older roadmap, rule and decision doc, and anything existing may be changed or rebuilt, including ch1. Still binding: personal facts live only in gitignored corpus/, never invent facts about Evan, never reveal which floor the Patronus office is on, single player only. Leave the local textures and sounds in public/ exactly as they are; if a deploy build swaps them, restore them afterward.

## 1. AI Evan (best in class, research current practice first)
- Backend on the Cloudflare Worker + Durable Objects, extremely efficient: streaming, prompt caching, model routing (fast cheap model by default, escalate to a stronger one only when the turn needs it). First token under 2s (currently ~8s).
- Recall: retrieval over the full corpus plus per-visitor memory. Build an eval set of 50+ questions from the corpus, including traps where the true answer is unknown. Iterate until he answers correctly, says he doesn't know instead of inventing, and sounds like Evan.
- A mind of his own in the world, built like Voyager/Mindcraft: an LLM chooses goals every few seconds (guide the visitor, lead them somewhere, wander, inspect a build, react to what they do, give them space), and deterministic code carries them out (pathfinding, jumping, parkour, teleporting with them). Never a plain follow bot.
- Every reply AI Evan sends (chat, API, in-world lines) must pass Evan's declauding skill (~/.claude/skills/declauding, linter scripts/declaude_lint.py): rules in the prompt, a runtime check that repairs flagged replies, and zero linter findings in the eval.
- Models sit behind one provider-agnostic interface (Anthropic direct, OpenRouter, Workers AI). Chat defaults to Claude; cheap high-volume calls like movement goals use the cheapest model that passes evals. Routing is chosen from an eval quality-vs-cost table.
- Early on he tells visitors that their own agents can skip the UI and talk to him through evanjolley.com. Build and document a clean HTTP API for that, with its own auth and quotas. Evan builds the MCP/CLI wrapper himself.

## 2. Security, rate limiting, spend caps (best in class, real engineering)
- Layered, provably enforced limits: per session, per visitor, per IP range, per API key and a global spend budget in dollars, with a kill switch and graceful degradation when caps hit. Bot protection on session creation. Hard caps on input and output size.
- Prompt injection and jailbreak resistance: corpus treated as data, no tool can leak private corpus or secrets, output checks for never-say items, and a red-team eval set that must pass. He refuses to be made to say things Evan wouldn't.
- Signed sessions, no secrets in the client, abuse logging Evan can read. Rotate the Anthropic key (the current one was pasted into a chat).

## 3. Minecraft fidelity (no whack-a-mole)
- Systematic audit against Java 1.21: movement physics (walk, sprint, sneak, jump, swim, fly, ladders, falling), player animations (arm swing, walk cycle, flying pose, crouch, held items), every block family and its models, texture mapping, sound mapping, menus (pause, options, inventory, chat, death), HUD. Use decompiled-behavior references and wiki values as ground truth.
- Keep a checklist file of every audited system; close every item with a test or a recorded comparison.

## 4. World: hub and spoke
- Replace the spread-out overworld with a polished spawn hub. Clickable signs teleport to each area of Evan's life; each POI lives in its own space with surroundings that look like real Minecraft terrain and biomes.
- /hub, /tp <poi> with tab autocomplete, and /help listing them. AI Evan can use these to travel with the visitor.

## 5. POIs
- Research sweep for every POI (photos, floor plans, Street View, articles, prior sessions' notes and corpus), then rebuild each faithfully at Minecraft scale with research notes saved.
- When information truly can't be found, take a reasonable crack and add the question to docs/QUESTIONS-FOR-EVAN.md grouped by POI. Don't stop to ask Evan mid-run.

## 6. Accounts
- Review guest vs sign-in end to end and make it sharp: instant guest by default, optional passkey sign-in, saved worlds, Forget me, clear minimal UI. Set the passkey RP ID to evanjolley.com so passkeys survive the later move from world.evanjolley.com to the apex.

## 7. Deploy for testing
- Deploy to world.evanjolley.com (zone is on Cloudflare) with noindex. Never touch the apex, www or email DNS records. Make the later move to evanjolley.com a config change, not a rewrite.
- Budgets: boot under 4s, 60fps on a real GPU at the hub and every POI.

## Done when
The full test suite is green, the AI Evan recall, red-team and declauding evals pass, every fidelity checklist item is closed, every POI is built with research notes, docs/QUESTIONS-FOR-EVAN.md exists, docs/STATUS.md is current, and world.evanjolley.com serves the build.

Work in parallel subagents in worktrees, time-boxed with visible progress. Keep STATUS.md updated as you go. Worktrees do not see uncommitted files, so commit this file first or pass its contents to subagents.
