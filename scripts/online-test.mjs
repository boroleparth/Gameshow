// Plays a full online game of Off Script in real browser windows: the host on
// a laptop (who plays too) and phones of different sizes, each in its own
// place, connected through a local PeerServer (or the relay with RELAY=1).
// Checks every screen fits, then writes screenshots to test-results/online/.
//
//   npm run test:online
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, rmSync } from "node:fs";

const require = createRequire(import.meta.url);
const { chromium, devices } = await import("playwright").catch(() => require("playwright"));

const OUT = new URL("../test-results/online/", import.meta.url).pathname;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const RELAY = process.env.RELAY === "1";

const PHONES = [["iPhone SE landscape", "Riya"], ["Pixel 7 landscape", "Arjun"], ["Galaxy S24 landscape", "Meera"], ["iPad Mini landscape", "Kabir"]];
const ANSWERS = ["a mint", "shower", "call my mum", "hug my dog", "sleep for twelve hours straight"];

const procs = [];
const start = (cmd, args, ready, cwd) => new Promise((res, rej) => {
  const p = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, BASE: "/Gameshow/" } });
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
  // Hub pages may scroll on small phones; they must never scroll sideways.
  const noSideways = async (page, who, what) => {
    const r = await page.evaluate(() => ({ x: document.documentElement.scrollWidth > innerWidth + 1, w: innerWidth, h: innerHeight }));
    check(!r.x, `${who} (${r.w}x${r.h}) ${what} doesn't scroll sideways`);
  };
  const fits = async (page, who, what) => {
    const r = await page.evaluate(() => ({
      x: document.documentElement.scrollWidth > innerWidth + 1,
      y: document.documentElement.scrollHeight > innerHeight + 1,
      w: innerWidth, h: innerHeight,
    }));
    check(!r.x && !r.y, `${who} (${r.w}x${r.h}) ${what} fits${r.x ? " — scrolls sideways" : ""}${r.y ? " — page scrolls" : ""}`);
  };
  const slug = (d) => d.replace(/ landscape/, "").replace(/[^A-Za-z0-9]+/g, "-");

  // ---- the hub, on the host's laptop
  const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  const host = await hostCtx.newPage();
  watch(host, "host");
  await host.goto(APP);
  await host.waitForSelector(".game-card");
  await host.screenshot({ path: `${OUT}1-picker.png` });
  await host.locator("button.game-card").first().click();
  await host.waitForSelector(".mode-pick");
  check(await host.getByRole("radio", { name: /Online/ }).getAttribute("aria-checked") === "true", "Online is picked by default");
  await host.screenshot({ path: `${OUT}2-game-page.png` });
  await host.getByRole("button", { name: "Make a room" }).click();
  await host.fill('input[autocomplete="nickname"]', "Parth");
  await host.screenshot({ path: `${OUT}3-host-name.png` });
  await host.getByRole("button", { name: "Open the room" }).click();
  await host.waitForSelector(".code-big", { timeout: 15000 });
  await host.waitForFunction(() => !document.querySelector(".og-status"), null, { timeout: 20000 });
  const code = (await host.textContent(".code-big")).trim();
  check(/^[A-Z]{4}$/.test(code), `host opened online room ${code}`);
  await host.waitForSelector(".og-players .pl.me", { timeout: 10000 });
  check(true, "host is seated as a player");

  // ---- phones join from the invite link
  const phones = [];
  for (const [device, name] of PHONES) {
    const ctx = await browser.newContext({ ...devices[device] });
    const page = await ctx.newPage();
    watch(page, device);
    await page.goto(`${APP}?room=${code}&game=offscript`);
    await page.waitForFunction(() => !/Finding/.test(document.querySelector("#code-help")?.textContent ?? ""), null, { timeout: 15000 });
    if (!phones.length) await page.screenshot({ path: `${OUT}4-join-${slug(device)}.png` });
    await page.fill('input[autocomplete="nickname"]', name);
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await page.waitForSelector("text=You're in", { timeout: 15000 });
    phones.push({ device, name, page });
  }
  await phones[0].page.screenshot({ path: `${OUT}5-lobby-friend-${slug(phones[0].device)}.png` });
  await host.waitForFunction(() => document.querySelectorAll(".og-players .pl").length === 5, null, { timeout: 10000 });
  await host.screenshot({ path: `${OUT}5-lobby-host.png` });
  check(true, "4 friends joined; the host sees 5 players");
  await fits(phones[0].page, phones[0].device, "lobby");

  // ---- round 1
  const everyone = [{ device: "host laptop", name: "Parth", page: host }, ...phones];
  await host.getByRole("button", { name: "Start round" }).click();
  for (const p of everyone) await p.page.waitForSelector(".q-card", { timeout: 10000 });
  const questions = await Promise.all(everyone.map((p) => p.page.textContent(".q-card")));
  check(new Set(questions).size === 2, "players got 2 different questions (one imposter)");
  for (const p of everyone) await fits(p.page, p.device, "question screen");
  await phones[1].page.screenshot({ path: `${OUT}6-question-${slug(phones[1].device)}.png` });

  for (let i = 0; i < everyone.length; i++) {
    const p = everyone[i];
    await p.page.fill("#answer", ANSWERS[i]);
    await p.page.getByRole("button", { name: "Lock in" }).click();
    await p.page.waitForSelector(".locked-answer", { timeout: 10000 });
    if (i === 1) {
      await host.waitForFunction(() => /2 of 5 answered/.test(document.body.textContent), null, { timeout: 10000 });
      await host.screenshot({ path: `${OUT}6-question-host.png` });
      const leaked = await phones[2].page.evaluate((a) => document.body.textContent.includes(a), ANSWERS[0]);
      check(!leaked, "an answer isn't shown to others before Reveal");
    }
  }
  // A phone reloads mid-round and comes back to the same seat.
  await phones[0].page.reload();
  await phones[0].page.waitForSelector(".locked-answer", { timeout: 20000 });
  check(true, "a reloaded phone returns to its locked-in answer");

  await host.getByRole("button", { name: "Reveal", exact: true }).click();
  for (const p of everyone) await p.page.waitForSelector(".answer-card", { timeout: 10000 });
  for (const p of everyone) {
    const n = await p.page.locator(".answer-card").count();
    check(n === 5, `${p.device} sees all 5 answers at Reveal`);
    await fits(p.page, p.device, "reveal screen");
  }
  for (let i = 0; i < everyone.length; i++) {
    const p = everyone[i];
    await p.page.locator(".pl.vote").nth(i % 4).click();
    await p.page.waitForSelector(".pl.vote.sel", { timeout: 10000 });
  }
  await host.screenshot({ path: `${OUT}7-reveal-host.png` });
  await phones[0].page.screenshot({ path: `${OUT}7-reveal-${slug(phones[0].device)}.png` });
  await phones[2].page.screenshot({ path: `${OUT}7-reveal-${slug(phones[2].device)}.png` });

  // The host's laptop reloads: the room and the host's seat come back.
  await host.reload();
  await host.waitForSelector(".answer-card", { timeout: 20000 });
  await host.waitForFunction(() => !document.querySelector(".og-status"), null, { timeout: 40000 });
  check(true, "host reloaded and took the room and their seat back");

  await host.getByRole("button", { name: "Show imposter" }).click();
  let reached = 0;
  for (const p of everyone) { try { await p.page.waitForSelector(".imposter-badge", { timeout: 40000 }); reached++; } catch { /* counted */ } }
  check(reached === everyone.length, `Show imposter reached ${reached} of ${everyone.length} players`);
  let red = 0;
  for (const p of everyone) {
    if (await p.page.$(".og-private.caught")) { red++; await p.page.screenshot({ path: `${OUT}8-imposter-me.png` }); }
    await fits(p.page, p.device, "imposter screen");
  }
  check(red === 1, "exactly one player's private side turns coral");
  await host.screenshot({ path: `${OUT}8-imposter-host.png` });
  await phones[3].page.screenshot({ path: `${OUT}8-imposter-${slug(phones[3].device)}.png` });

  await host.getByRole("button", { name: "End game" }).click();
  await host.waitForSelector(".scores", { timeout: 10000 });
  await phones[0].page.waitForSelector(".scores", { timeout: 10000 });
  await host.screenshot({ path: `${OUT}9-gameover-host.png` });
  await phones[0].page.screenshot({ path: `${OUT}9-gameover-${slug(phones[0].device)}.png` });
  check(true, "game over shows final scores everywhere");

  // TV mode still opens from the hub.
  const tvc = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await tvc.newPage();
  watch(tv, "TV");
  await tv.goto(APP);
  await tv.locator("button.game-card").first().click();
  await tv.getByRole("radio", { name: /One TV/ }).click();
  await tv.getByRole("button", { name: "Host on this screen" }).click();
  await tv.waitForSelector(".tv-code", { timeout: 15000 });
  await tv.screenshot({ path: `${OUT}10-tv-lobby.png` });
  check(true, "One TV mode opens the TV lobby");

  // Hub on a phone.
  const pc = await browser.newContext({ ...devices["iPhone SE landscape"] });
  const pp = await pc.newPage();
  await pp.goto(APP);
  await pp.waitForSelector(".game-card");
  await noSideways(pp, "iPhone SE", "game picker");
  await pp.screenshot({ path: `${OUT}1-picker-iphone-se.png` });
  await pp.locator("button.game-card").first().click();
  await noSideways(pp, "iPhone SE", "game page");
  await pp.screenshot({ path: `${OUT}2-game-page-iphone-se.png` });

  await browser.close();
} catch (e) {
  console.error(e);
  failures++;
} finally {
  procs.forEach((p) => p.kill());
}
if (errors.length) { console.log("\nConsole errors:\n- " + errors.join("\n- ")); failures++; }
console.log(failures ? `\n${failures} problem(s)` : "\nAll online checks passed");
process.exit(failures ? 1 : 0);
