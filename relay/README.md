# Relay (backup plan, switched off)

The live game connects phones straight to the host laptop. If that ever becomes unreliable (for example phones on the same Wi-Fi as the laptop, or on mobile data, can't join), this relay is the fix: a small Cloudflare Worker that every phone and the laptop connect to, which passes messages between them. The game itself stays on the laptop.

It is **not deployed and not used**. The app only uses it when it is built with `VITE_RELAY_URL` set; without that, nothing changes.

## Status

- Relay code: written and type-checks; runs locally (`npm run relay:dev`).
- App support: done and switched off. The normal path is re-tested (`npm test`, `npm run test:devices`).
- Not yet done: a full test game through the relay (`npm run test:relay`), and deploying it.

## To switch it on

1. Run `npm run test:relay` and check every device check passes.
2. Create a free Cloudflare account, and an API token from the **Edit Cloudflare Workers** template.
3. Deploy: `CLOUDFLARE_API_TOKEN=... npm run relay:deploy`. Note the `https://offscript-relay.<name>.workers.dev` address it prints.
4. Build the site with the relay: in `.github/workflows/pages.yml`, add `VITE_RELAY_URL: wss://offscript-relay.<name>.workers.dev` to the build step's `env`, then push to `main`.

To switch back, remove `VITE_RELAY_URL` and push again.
