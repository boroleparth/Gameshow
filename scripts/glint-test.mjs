// Plays a whole game of Glint online in real browser windows: the host on a
// laptop, a friend on another laptop and one on a phone, each in its own place,
// through a local PeerServer (or the relay with RELAY=1). Every move is made by
// clicking the real screens. Checks the screens fit, a reload mid-game, and the
// results, then writes screenshots to test-results/glint/.
//
//   npm run test:glint
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, rmSync } from "node:fs";

const require = createRequire(import.meta.url);
const { chromium, devices } = await import("playwright").catch(() => require("playwright"));

const OUT = new URL("../test-results/glint/", import.meta.url).pathname;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const RELAY = process.env.RELAY === "1";

const procs = [];
const start = (cmd, args, ready, cwd) => new Promise((res, rej) => {
  const p = spawn(cmd, args, { cwd, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, BASE: "/Gameshow/" } });
  procs.push(p);
  const t = setTimeout(() => rej(new Error(`${cmd} ${args.join(" ")} did not start`)), 30000);
  const on = (d) => { if (String(d).includes(ready)) { clearTimeout(t); res(p); } };
  p.stdout.on("data", on);
  p.stderr.on("data", on);
});

let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); if (!ok) failures++; };
const errors = [];

try {
  if (RELAY) await start("npx", ["wrangler", "dev", "--ip", "127.0.0.1", "--port", "8787"], "Ready on", new URL("../relay/", import.meta.url).pathname);
  else await start("npx", ["peerjs", "--port", "9000", "--host", "127.0.0.1"], "Started PeerServer");
  await start("npx", ["vite", "preview", "--outDir", "dist-test", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], "4173");
  const APP = "http://127.0.0.1:4173/Gameshow/";
  const browser = await chromium.launch({
    args: RELAY ? ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"] : ["--disable-features=WebRtcHideLocalIpsWithMdns"],
  });
  const watch = (page, who) => {
    page.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
    page.on("console", (m) => m.type() === "error" && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${who}: ${m.text()}`));
    page.on("dialog", (d) => d.accept());
  };
  const fits = async (page, who, what) => {
    const r = await page.evaluate(() => ({
      x: document.documentElement.scrollWidth > innerWidth + 1,
      y: document.documentElement.scrollHeight > innerHeight + 1,
      w: innerWidth, h: innerHeight,
      // the market must show all 3 rows of cards without scrolling
      cut: [...document.querySelectorAll(".gl-market .gl-card")].some((c) => { const b = c.getBoundingClientRect(); return b.bottom > innerHeight + 1 || b.right > innerWidth + 1; }),
    }));
    check(!r.x && !r.y && !r.cut, `${who} (${r.w}x${r.h}) ${what} fits${r.x ? " — scrolls sideways" : ""}${r.y ? " — page scrolls" : ""}${r.cut ? " — cards cut off" : ""}`);
  };

  // ---- the host opens a Glint room
  const hostCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const host = await hostCtx.newPage();
  watch(host, "host");
  await host.goto(APP);
  await host.waitForSelector(".game-card");
  await host.getByRole("button", { name: /Glint/ }).click();
  await host.waitForSelector(".mode-pick");
  check(await host.getByRole("radio", { name: /One screen/ }).count() === 1, "Glint offers One screen");
  await host.getByRole("radio", { name: /Online/ }).click();
  await host.screenshot({ path: `${OUT}1-game-page.png` });
  await host.getByRole("button", { name: "Make a room" }).click();
  await host.fill('input[autocomplete="nickname"]', "Parth");
  await host.getByRole("button", { name: "Open the room" }).click();
  await host.waitForSelector(".code-big", { timeout: 15000 });
  await host.waitForFunction(() => !document.querySelector(".og-status"), null, { timeout: 20000 });
  const code = (await host.textContent(".code-big")).trim();
  check(/^[A-Z]{4}$/.test(code), `room code ${code}`);

  // ---- friends join from the invite link: one on a laptop, one on a phone
  const friends = [];
  for (const [who, opts, name] of [["laptop", { viewport: { width: 1280, height: 720 } }, "Riya"], ["Pixel 7 landscape", devices["Pixel 7 landscape"], "Arjun"]]) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    watch(page, who);
    await page.goto(`${APP}?room=${code}&game=glint`);
    await page.waitForFunction(() => !/Finding/.test(document.querySelector("#code-help")?.textContent ?? ""), null, { timeout: 15000 });
    await page.fill('input[autocomplete="nickname"]', name);
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await page.waitForSelector("text=You're in", { timeout: 15000 });
    friends.push({ who, name, page, ctx });
  }
  await host.waitForFunction(() => document.querySelectorAll(".gl-seats li:not(.open)").length === 3, null, { timeout: 10000 });
  check(true, "2 friends joined; the host sees 3 seats");
  await host.screenshot({ path: `${OUT}2-lobby-host.png` });
  await friends[1].page.screenshot({ path: `${OUT}2-lobby-phone.png` });

  await host.getByRole("button", { name: /Start game/ }).click();
  const players = [{ who: "host", name: "Parth", page: host }, ...friends];
  for (const p of players) await p.page.waitForSelector(".gl-market", { timeout: 10000 });
  check(true, "the game starts on every screen");
  for (const p of players) await fits(p.page, p.who, "table");
  await host.screenshot({ path: `${OUT}3-table-host.png` });
  await friends[0].page.screenshot({ path: `${OUT}3-table-laptop.png` });
  await friends[1].page.screenshot({ path: `${OUT}3-table-phone.png` });

  // ---- play: whoever's turn it is clicks a move on their own screen
  const mover = async () => {
    for (let i = 0; i < 40; i++) {
      for (const p of players) if (await p.page.locator(".gl-turn.mine").count()) return p;
      if (await host.locator(".gl-results").count()) return null;
      await host.waitForTimeout(150);
    }
    throw new Error("nobody's turn");
  };
  const shots = new Set();
  const shot = async (p, name) => { if (!shots.has(name)) { shots.add(name); await p.page.screenshot({ path: `${OUT}${name}.png` }); } };

  let turns = 0, buys = 0, holds = 0, gives = 0, reloaded = false;
  while (turns < 400) {
    const p = await mover();
    if (!p) break;
    const pg = p.page;
    const before = await pg.locator(".gl-turn").textContent();
    // a dialog the turn left open: give back gems, or pick a patron
    if (await pg.locator(".gl-give").count()) {
      await shot(p, `5-give-back-${p.who === "host" ? "host" : p.who.split(" ")[0]}`);
      while (await pg.getByRole("button", { name: "Give back and end turn" }).isDisabled()) await pg.locator('.gl-give button[aria-label^="Give back"]:enabled').first().click();
      await pg.getByRole("button", { name: "Give back and end turn" }).click();
      await pg.locator(".gl-give").waitFor({ state: "detached", timeout: 8000 }); // over the internet the answer takes a moment
      gives++;
    } else if (await pg.locator(".gl-patron-pick").count()) {
      await shot(p, "6-patron-pick");
      await pg.locator(".gl-patron-pick button").first().click();
      await pg.locator(".gl-patron-pick").waitFor({ state: "detached", timeout: 8000 });
    } else {
      const can = pg.locator(".gl-market .gl-card.can, .gl-mine-held .gl-card.can");
      const bank = pg.locator('.gl-bank-gem:enabled');
      if (await can.count()) {
        await can.first().click();
        await shot(p, `4-buy-${p.who === "host" ? "host" : p.who.split(" ")[0]}`);
        await pg.getByRole("button", { name: "Open this stall" }).click();
        buys++;
      } else if (turns % 9 === 4 && await pg.locator(".gl-mine-held .slot").count()) {
        await pg.locator(".gl-market .gl-card:not(.deck):not(.empty)").first().click();
        await pg.getByRole("button", { name: /^Hold it/ }).click();
        holds++;
      } else if (await bank.count()) {
        const n = Math.min(3, await bank.count());
        for (let i = 0; i < n; i++) await bank.nth(i).click();
        if (await pg.getByRole("button", { name: "Take gems" }).isDisabled()) { await pg.getByRole("button", { name: "Clear" }).click(); await bank.first().click(); await bank.first().click(); }
        await pg.getByRole("button", { name: "Take gems" }).click();
      } else if (await pg.getByRole("button", { name: "Pass" }).count()) {
        await pg.getByRole("button", { name: "Pass" }).click();
      } else {
        await pg.locator(".gl-card.deck:enabled").first().click();
        await pg.getByRole("button", { name: "Hold one", exact: true }).click();
        holds++;
      }
    }
    // wait for the move to land (the turn passes, or a follow-up choice opens)
    await pg.waitForFunction((b) => document.querySelector(".gl-turn")?.textContent !== b || document.querySelector(".gl-give, .gl-patron-pick, .gl-results"), before, { timeout: 8000 }).catch(() => {});
    const err = await pg.locator(".gl [role=alert]").count();
    if (err) { check(false, `${p.who}: ${await pg.locator(".gl [role=alert]").first().textContent()}`); break; }
    turns++;

    if (turns === 12 && !reloaded) {
      // a friend's page reloads mid-game and comes back to the same seat
      reloaded = true;
      await friends[0].page.reload();
      await friends[0].page.waitForSelector(".gl-market", { timeout: 20000 });
      check(true, "a friend reloads mid-game and is back at the table");
      await host.reload();
      await host.waitForSelector(".gl-market", { timeout: 20000 });
      await host.waitForFunction(() => !document.querySelector(".og-status"), null, { timeout: 20000 });
      check(true, "the host reloads mid-game and the room carries on");
      await friends[1].page.waitForFunction(() => !document.querySelector(".og-status"), null, { timeout: 20000 });
    }
    if (turns === 20) { await host.screenshot({ path: `${OUT}7-midgame-host.png` }); await friends[1].page.screenshot({ path: `${OUT}7-midgame-phone.png` }); }
  }
  check(turns < 400, `a full game ends (${turns} moves: ${buys} stalls opened, ${holds} held, ${gives} give-backs)`);
  for (const p of players) await p.page.waitForSelector(".gl-results", { timeout: 10000 });
  check(true, "every screen shows the results");
  const winner = (await host.locator(".gl-winner h1").textContent()).trim();
  for (const p of friends) check((await p.page.locator(".gl-winner h1").textContent()).trim() === winner, `${p.who} agrees ${winner} won`);
  await host.screenshot({ path: `${OUT}8-results-host.png` });
  await friends[1].page.screenshot({ path: `${OUT}8-results-phone.png` });
  await fits(friends[1].page, friends[1].who, "results");

  // ---- play again in the same room
  await host.getByRole("button", { name: /Play again/ }).click();
  for (const p of players) await p.page.waitForSelector(".gl-seats", { timeout: 10000 });
  check(true, "Play again brings everyone back to the lobby with the same seats");

  await browser.close();
} catch (e) {
  console.error(e);
  failures++;
} finally {
  procs.forEach((p) => { try { process.kill(-p.pid, "SIGKILL"); } catch { p.kill(); } });
}
if (errors.length) { console.log("\nConsole errors:\n- " + errors.join("\n- ")); failures++; }
console.log(failures ? `\n${failures} problem(s)` : "\nAll Glint checks passed");
process.exit(failures ? 1 : 0);
