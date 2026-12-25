# Gameshow handoff

Last updated 2026-12-21. Read this first in a fresh session. It covers what is built, how it ships, the rules the owner (ninja) has set, and what is left.

**Live site:** https://boroleparth.github.io/Gameshow/

## What this is

Gameshow is a hub of party games for friends who play together **online from different places** (on a call, each on their own device). Some games can also be played around **one TV** (a laptop on the TV hosts, everyone joins on their phone). The first screen shows only the game picker. Picking a game opens that game's page with its own options, then **Make a room** or **Join** (4-letter code). Rooms are per game; there is no cross-game scoreboard.

| Game | Status | Modes |
| --- | --- | --- |
| Off Script | Live. Imposter question game, 4 to 20 players. | Online and One TV |
| Glint | Live. Gem-trading engine builder, 2 to 4 players. Name is a placeholder. | Online, plus One screen (pass-and-play) |
| Game three | Placeholder tile ("Coming soon"), teal `#4ecdc4`. Not designed yet. | |

"Gameshow" as the hub name is also a placeholder until ninja names it.

## Architecture

- **Front end:** React 19 + Vite + TypeScript, Zustand, installable PWA. Served by GitHub Pages under `/Gameshow/`.
- **Game registry:** `src/games/registry.ts` lists the games on the picker (name, pitch, steps, players, colour, modes, `ready`, `oneScreen`, art). Each game has its own folder in `src/games/<id>/`; game rules live in `shared/` and run on the **host's device** (there is no game server).
  - Off Script: rules `shared/room.ts`, host engine `shared/engine.ts`, questions `shared/questions.json` (57 pairs), online screens `src/games/offscript/Online.tsx`, TV and phone screens `src/screens/`.
  - Glint: rules `shared/glint/` (`game.ts`, `engine.ts`, `cards.ts`, `types.ts`), screens `src/games/glint/` (`Glint.tsx` online, `Local.tsx` one screen, `art.tsx`, `sound.ts`, `glint.css`).
- **Networking (`src/net/`):** every device connects through the **Cloudflare relay** when the site is built with `VITE_RELAY_URL` (it is, in production). Without it the code falls back to PeerJS (WebRTC via PeerJS's free public broker), which is how the local tests run.
- **Relay (`relay/`):** a Cloudflare Worker with a SQLite-backed Durable Object (`RoomRelay`, free plan) that passes messages between the host and players. Live at `wss://offscript-relay.boroleparth04.workers.dev`. `relay/wrangler.toml` sets `ALLOWED_ORIGINS` (the Pages site and localhost ports). Note: `relay/README.md` still says "not deployed and not used"; that text is out of date.
- **Secrets (repo Settings, Actions secrets):** `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set, so the Pages workflow deploys the relay and passes its address into the build. Optional `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL` exist for the PeerJS path; they end up in the public app.
- **Updates:** devices poll the live version every 2 minutes and reload themselves at a safe moment (between rounds, never while typing).
- **Off Script online:** the screen is split; the left side is shared (who answered, the real question and everyone's answers at Reveal, imposter, votes), the right side is private. The host is a player with host buttons in the top bar.

## Deploy path

1. Work on a feature branch and open a PR into the **default branch `claude/sharp-ritchie-bl9go6`**.
2. Merge it. The GitHub merges API is blocked by this environment's proxy, so merge with git: fetch, merge into the default branch locally, `git push origin claude/sharp-ritchie-bl9go6`.
3. Then **push `main` on its own**: `git push origin claude/sharp-ritchie-bl9go6:main` (fast-forward). The `github-pages` environment only accepts deploys from `main`; ninja approved fast-forwarding main to publish.
4. **Gotcha:** `.github/workflows/pages.yml` runs on both branches with one shared concurrency group (`pages`, cancel-in-progress). Pushing both together can cancel main's run. Push main alone after the default branch run has started or finished, or re-run main's cancelled run.
5. The workflow deploys the relay, runs `npm test`, builds with `npm run build:pages`, and publishes. Check the live site afterwards.

## Tests

- `npm test`: unit tests (Vitest) for Off Script and Glint rules.
- `npm run test:online` / `test:online:relay`: full Off Script online game in real browsers (host plus 4 phones, with reloads).
- `npm run test:devices`, `test:relay`, `test:update`: TV mode, relay path, self-update.
- `npm run test:glint` / `test:glint:relay`: full online Glint game in browsers. `npm run test:glint:local`: one-screen mode.
- `relay:dev` / `relay:deploy` run wrangler for the relay.

## Standing rules from ninja

- **Design first.** Show designs (an artifact canvas) and get ninja's approval before building screens. Order for a new game: design, approval, build + PR, then a separate test and deploy thread.
- **Bold, visible changes.** Subtle polish read as "nothing much changed"; redesigns should be clearly visible.
- **UI skills** live in `.claude/skills/`: `ui-ux-pro-max` (added in PR 2) and the Taste Skill (`design-taste-frontend` + `taste-copywriting`, from github.com/leonxlnx/taste-skill; the project's standing rule is to use it for all UI work; its 66 MB stock photo folder was left out). Taste targets marketing sites: **where it clashes with an approved look, the approved look wins.**
- **No third-party IP.** No Pokémon, Palworld or Splendor names, characters or art. Glint plays like Splendor (mechanics only) with its own name, art and cards. ninja asked for a "Splendor" name and a Pokémon version; both were declined.
- ninja names the games; prefers typed chat over voice calls.

## Approved looks

- **Hub:** midnight navy `#14182b`, panel `#222846`, text `#f4f1ea`, muted `#b9bdd0`, coral accent `#ff7a59` (dark ink on it), green `#6fe0b0`. Block style with neubrutalist touches: 3px ink outlines (`#05060c`), hard offset shadows, chunky press-down buttons, plain navy background (no dotted pattern), Fredoka + Nunito, a colour block per game (Off Script coral, Glint mustard `#ffdb58`, Game three teal `#4ecdc4`), coloured initial avatars.
- **Glint:** a realistic night bazaar, not cartoony. Real cut, faceted gems (ruby, jade, sapphire, amber, amethyst, plus moonstone wild), painted night-scene stall cards, Cinzel serif, gold accents. Stalls come in tiers Carts / Shops / Palaces; nobles are Patrons (3 fame); points are fame; reserve is "Hold". No bots.

## Glint: what's built

- Online play for 2 to 4 (PR 5, fixes PR 6), and the host menu can "Free <name>'s seat" for a frozen phone. Fits small phones sideways (iPhone SE).
- Gem icons, card popup showing "Missing" gems, buy / fly / flip animations, per-colour tallies (gems + stalls + total), "Your turn" prompt, patrons fly to the player, gold patron badges.
- Sound effects with a mute button (design approved).
- **One screen** pass-and-play mode (tile on Glint's page). No "pass to" screen; held cards may be seen, by ninja's choice.
- A "Game settings" section in the online lobby and the local setup, with an **expansions placeholder** (no expansions exist yet).
- A full 3-player game passed on the live site through the real relay.

## What's left

1. **Name Glint** (and the hub, and Game three). Placeholders until ninja picks names.
2. **A real game of Glint with friends**, then fix what comes up.
3. **Glint expansions** in the Game settings tab: design first, then build.
4. **Game three:** ninja picks the idea and name, then design, approval, build, test thread.
5. Small tidy-ups: update `relay/README.md` (it says the relay is off) and the top of `README.md`, which still reads partly as Off Script only.

## History

| PR | What |
| --- | --- |
| 1 | Deploy the Cloudflare relay so friends can play from anywhere |
| 2 | Turn the site into a game hub with online Off Script; adds ui-ux-pro-max |
| 3 | Restyle Off Script's One TV screens in the hub's block style |
| 4 | Always start at the game picker, even with a saved room |
| 5 | Add Glint, an online gem-trading game |
| 6 | Glint test-pass fixes (free a frozen seat, small phones) |

After PR 6, Glint polish, sounds, one-screen mode and the Taste Skill were pushed straight to the default branch and `main` (latest: `813ea47` Taste Skill on the default branch; `main` at `fdab411`, so the skill commits are not on `main` yet, which doesn't affect the site).

## Design canvases (claude.ai artifacts)

- Hub plan: https://claude.ai/artifact/4QiJEN79SCmXXmxThyNTWQ
- Hub screens: https://claude.ai/artifact/9ghzWnVtQivkbiPMdiwMsp
- Glint design (7 artboards): https://claude.ai/artifact/UaQ26LA3jVDk5YNdQ2djAB
- Glint sounds: https://claude.ai/artifact/5R55jEhe5zNYF18mxFG2zG
- Glint one screen: https://claude.ai/artifact/6nkW2vDQmX7uyDSLqm4Jkd

Older design images for Off Script are in `design/`.
