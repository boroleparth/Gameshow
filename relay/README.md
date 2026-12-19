# Relay

The live game connects phones straight to the host laptop. If that ever becomes unreliable (for example phones on the same Wi-Fi as the laptop, or on mobile data, can't join), this relay is the fix: a small Cloudflare Worker that every phone and the laptop connect to, which passes messages between them. The game itself stays on the laptop.

It is **not deployed and not used**. The app only uses it when it is built with `VITE_RELAY_URL` set; without that, nothing changes.

## Status

- A full test game through the relay passes (`npm run test:relay`, with direct links blocked so everything must go through it).
- Deploys automatically: the Pages workflow deploys the relay and builds the site with it whenever the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets are set. Without them the site builds as before, with direct links.

## To switch it on

1. Create a free Cloudflare account, open **Workers & Pages** once (this sets up your `workers.dev` address), and create an API token from the **Edit Cloudflare Workers** template.
2. Add two repository secrets under **Settings → Secrets and variables → Actions**: `CLOUDFLARE_API_TOKEN` (the token) and `CLOUDFLARE_ACCOUNT_ID` (shown on the Cloudflare dashboard).
3. Push to `main` or run the **Deploy to GitHub Pages** workflow.

To switch back, delete the two secrets and run the workflow again.
