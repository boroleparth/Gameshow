# Off Script

A party game that runs as an installable web app (PWA). Every player uses their own phone. When the host starts a round, each phone shows a weird question, and one secret imposter gets a slightly different question without knowing it. Players type an answer and hold their phone up. The host reveals the real question, the room argues and votes out loud, and the host shows who the imposter was.

- 4 to 20 players, one phone each, built around groups of 8 or 9.
- Landscape only. Phones held upright see a "Turn your phone sideways" screen.
- No accounts, no voting or scores in the app. 93 question pairs ship with it.

Built from the "Off Script build spec" doc.

## Run it locally

```bash
npm install
npm run dev
```

The app runs on http://localhost:5173 and the game server on port 3001. To play with real phones on the same Wi-Fi, open `http://<your-computer's-IP>:5173` on each phone. Installing the app and keeping the screen awake need HTTPS, so test those on a deployed copy.

## Production

```bash
npm run build
npm start
```

`npm start` runs one Node server (port `PORT`, default 3001) that serves both the game and the built app. Deploy it anywhere that runs Node over HTTPS:

- **Render:** connect the repo; `render.yaml` sets everything up.
- **Fly.io or similar:** build with `npm ci --include=dev && npm run build`, start with `npm start`.

To host the app separately (for example on Netlify or Cloudflare Pages), build it with `VITE_SERVER_URL=https://your-server.example.com`, and start the server with `ALLOWED_ORIGINS=https://your-app.example.com`.

## How it works

| Part | Where |
| --- | --- |
| Game rules and round flow (lobby, question, reveal, imposter, game over) | `server/room.ts` |
| Realtime server (Socket.IO): rooms, joining, reconnecting, sending each phone its own view | `server/index.ts` |
| Question bank (93 pairs) | `shared/questions.json` |
| Host screen, player screen, join screen | `src/screens/` |
| Install prompt, fullscreen and landscape lock, wake lock | `src/device.ts` |

Keeping the imposter a secret:

- The server picks the imposter and builds a separate view for each phone. A phone only ever receives its own question, with no role field, until Show imposter.
- Answers never leave the player's phone. The server and host only learn *that* a player locked in.
- Every phone gets its question in the same server tick.
- The host device sees who has answered, never what anyone wrote, and does not learn who the imposter is until Show imposter.

Reconnecting: each phone stores its room code and seat token, so a reload or a locked phone returns to the same seat and screen. If the host drops, the room waits 10 minutes for the host device to come back. Rooms expire after 2 hours idle.

## Question bank

Edit `shared/questions.json`. Each pair:

```json
{ "id": "obj-001", "category": "objects", "answerType": "object",
  "main": "What would you bring to a funeral?", "decoy": "What would you bring on a first date?", "spice": 2 }
```

Either question can be dealt as the main one. `npm run build` runs `npm run validate:questions` first. The build fails if a pair is missing a field, a question is over 90 characters, an id repeats, or the two questions match. The spice levels (1 to 3) for the starter pairs were set by keyword and are worth a quick review.

## Tests

```bash
npm test
```

```bash
npm run simulate -- 20
```

`npm test` runs unit tests for the game rules. `npm run simulate` starts the real server, connects 20 simulated phones and plays 3 rounds. It checks that no phone receives the other question or a role before it should, that questions arrive together, that the 21st player is refused, and that a reconnected phone returns to the same question.

`npm run icons` regenerates the app icons from `public/favicon.svg`.
