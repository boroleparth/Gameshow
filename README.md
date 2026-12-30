# Gameshow

A hub of party games that runs in the browser. Pick a game, make a room, and friends join with the 4-letter code. Every game can be played **online** (friends in different places on a call, each on their own screen) or, where the game supports it, around **one TV** (a laptop on the TV hosts and everyone joins on their phone).

**Play:** https://boroleparth.github.io/Gameshow/

Games live in `src/games/`: the picker lists them from `src/games/registry.ts`, and each game has its own folder (info, art, screens). Off Script, Glint and Poor Taste (a working title) are playable.

## Online play

The person who makes the room plays too, with the host buttons (Start, Reveal, Show imposter, Next round) in the top bar of their screen. Every screen is split in two: the left side is the same for everyone (who has answered, the real question and everyone's answers at Reveal, the imposter and every vote), and the right side is private (your question, your answer, your vote, your points). Answers are sent when you lock in, and are shown to everyone only at Reveal. Online rooms run on the relay (`relay/`), not on the host's device, so the game carries on if the host drops out. `npm run test:drops` breaks connections mid-game and checks everyone recovers.

Tests: `npm run test:online` plays a full online game in real browsers (host plus 4 phones, with reloads), and `npm run test:online:relay` does the same through a local copy of the relay.

## Poor Taste

A fill-in-the-blank card game for 3 to 20 adults, online only. A question goes on the table, everyone drops an answer face down, and the judge opens them and picks a favourite. Its owner scores and judges the next round. It also plays on a phone held upright.

- Rules, clock and what each device may see: `shared/taste/` (tests in `tests/taste.test.ts`). Screens: `src/games/taste/`.
- The name is a working title, set once as `TASTE_NAME` in `shared/taste/types.ts`.
- The cards in `shared/taste/deck.json` are under **CC BY-NC-SA 4.0**, not the terms of the rest of the code. Read `shared/taste/DECK-LICENSE.md` before changing or reusing them: the credit has to stay in the game, and the game can't make money.
- `npm run test:taste` plays a full game in real browsers (`PLAYERS=20 ROUNDS=1` for a full table), and `npm run test:taste:relay` does the same through a local relay.

## Off Script in TV mode

A party game that runs in the browser. A laptop connected to the TV hosts the room, and every player joins on their own phone. When the host starts a round, each phone shows a weird question, and one secret imposter gets a slightly different question without knowing it. Players type an answer and hold their phone up. The TV reveals the real question, the room argues and votes out loud, then the TV shows who the imposter was.

**Play:** https://boroleparth.github.io/Gameshow/

- 4 to 20 players, one phone each, built around groups of 8 or 9.
- The host laptop shows the room code, QR code and every reveal on the TV. Space moves the game on.
- Phones play in landscape and can install the app (Android: Install button; iPhone: Share, then Add to Home Screen).
- No accounts and no server. Voting and points are built in. 57 question pairs ship with it.

## How to play

1. On the laptop, open the link and choose **Host on this screen**. Put it on the TV.
2. Everyone scans the QR code or types the 4-letter code on their phone.
3. Press **Space** to start. Everyone answers on their phone and holds it up.
4. Press **Space** to reveal the real question on the TV and every phone. Argue, then point at your suspect on three.
5. Press **Space** to show the imposter, then again for the next round.

Keys on the TV: Space (next step), N (add a name), S (settings), P (scores), F (force reveal), K (skip round), E (end game), Q (close room).

## How it works

There is no game server. The host laptop runs the game in the browser, and each phone connects straight to it over WebRTC. PeerJS's free public service only introduces the phones to the laptop; game messages go directly between them.

| Part | Where |
| --- | --- |
| Game rules and round flow | `shared/room.ts` |
| Host engine: phone requests, sending each phone its own view | `shared/engine.ts` |
| Laptop and phone networking (PeerJS) | `src/net/` |
| TV screen, phone screens, join screen | `src/screens/` |
| Question bank (57 pairs) | `shared/questions.json` |

Voting and points: once a player locks in, they can swipe between their answer and a vote page, and change their vote until Show imposter. A vote for the imposter earns 1 point. Nobody can vote for themselves (your own name isn't on the list, so the list can't hint at your role). An imposter nobody else voted for earns 1 point. The TV shows how many have voted, then every vote at Show imposter. Points stack across games in the room (press P for the scoreboard) until the host resets them or closes the room.

Choosing the imposter: a shuffle bag. Everyone is the imposter once, in random order, before anyone repeats, and nobody is picked two rounds in a row. A player who joins mid-game is added to the current cycle, and Skip round gives the skipped imposter their turn back.

Keeping the imposter a secret:

- Each phone only ever receives its own question, with no role information, until Show imposter.
- Answers never leave the phone. The laptop only learns that a player locked in.
- The TV shows who has answered, never what anyone wrote, and shows the real question only at Reveal.
- The laptop's browser memory holds both questions and the imposter, so the host shouldn't open the developer tools mid-game.

Updates: every device checks the live site's version every 2 minutes and whenever it wakes, and phones also compare against the laptop's version. A device that's behind clears its offline copy and reloads itself at a safe moment: the laptop only between rounds (lobby, Show imposter, game over), a phone only when its player isn't typing an answer. `npm run test:update` checks this end to end.

Reloading: the laptop saves the room in the browser, so a reload brings the same room and code back, and phones reconnect by themselves. Each phone remembers its seat, so a reload or a locked phone returns to the same screen.

Networks: phones connect straight to the laptop. Some networks block that link, especially a phone on the *same* home Wi-Fi as the laptop when the router blocks local device discovery, and some mobile data networks. A relay (TURN) server fixes this: add three repository secrets under **Settings → Secrets and variables → Actions**, then redeploy:

| Secret | Example |
| --- | --- |
| `TURN_URLS` | `turn:global.relay.metered.ca:80,turn:global.relay.metered.ca:443,turns:global.relay.metered.ca:443?transport=tcp` |
| `TURN_USERNAME` | from your relay provider |
| `TURN_CREDENTIAL` | from your relay provider |

These values end up in the public app, so use relay credentials meant for browsers.

## Develop

```bash
npm install
```

```bash
npm run dev
```

Open the printed address on the laptop, and `http://<laptop-IP>:5173` on phones on the same Wi-Fi.

Pushing to `claude/sharp-ritchie-bl9go6` or `main` deploys to GitHub Pages through `.github/workflows/pages.yml`. In the repository settings, **Pages → Build and deployment → Source** must be set to **GitHub Actions**.

## Tests

```bash
npm test
```

```bash
npm run test:devices
```

`npm test` runs the game-rule tests and a 20-phone engine test that checks no phone receives the other question or a role early. `npm run test:devices` plays a full game in Chromium with a TV window and 7 emulated devices (iPhone SE, iPhone 15 Pro Max, Pixel 7, Galaxy S24, Galaxy A55, Pixel 9 Pro XL, iPad Mini) over real WebRTC through a local PeerServer. It checks every screen fits, reloads a phone and the laptop mid-game, and saves screenshots to `test-results/devices/`. This is emulation, not real Safari or real phones.

## Question bank

Edit `shared/questions.json`. Each pair:

```json
{ "id": "obj-001", "category": "objects", "answerType": "object",
  "main": "What would you bring to a funeral?", "decoy": "What would you bring on a first date?", "spice": 2 }
```

Either question can be dealt as the main one. `npm run build` fails if a pair is missing a field, a question is over 90 characters, an id repeats, or the two questions match. The starter spice levels (1 to 3) were set by keyword and are worth a review.
