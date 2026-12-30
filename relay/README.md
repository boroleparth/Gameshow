# Relay

A small Cloudflare Worker that every device connects to. The live site uses it for every room.

- **Online rooms run here.** The Worker holds the game (`shared/online.ts`), saves it after every move and sends each player their own view, so the game carries on whoever's device locks or drops out. If the host is away for 45 seconds, another player gets the host's buttons until the host is back.
- **"One TV" rooms run on the laptop** showing the TV screen. The Worker only passes messages between it and the phones.

A build without `VITE_RELAY_URL` doesn't use the relay: the host's browser runs every room and phones connect straight to it.

## Status

- A full test game through the relay passes (`npm run test:relay`, with direct links blocked so everything must go through it).
- Deploys automatically: the Pages workflow deploys the relay and builds the site with it whenever the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets are set. Without them the site builds as before, with direct links.

## To switch it on

1. Create a free Cloudflare account, open **Workers & Pages** once (this sets up your `workers.dev` address), and create an API token from the **Edit Cloudflare Workers** template.
2. Add two repository secrets under **Settings → Secrets and variables → Actions**: `CLOUDFLARE_API_TOKEN` (the token) and `CLOUDFLARE_ACCOUNT_ID` (shown on the Cloudflare dashboard).
3. Push to `main` or run the **Deploy to GitHub Pages** workflow.

To switch back, delete the two secrets and run the workflow again.
