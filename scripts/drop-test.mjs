// Breaks connections in the middle of Glint games, in real browser windows
// through the relay, and checks that every screen catches up by itself.
// A "dead" connection here is the nasty kind: it goes silent and neither side
// is told, as when a phone changes networks.
//
//   npm run test:drops
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = await import("playwright").catch(() => require("playwright"));
const APP = "http://127.0.0.1:4173/Gameshow/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const procs = [];
const start = (cmd, args, ready, cwd) => new Promise((res, rej) => {
  const p = spawn(cmd, args, { cwd, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, BASE: "/Gameshow/" } });
  procs.push(p);
  const t = setTimeout(() => rej(new Error(`${cmd} ${args.join(" ")} did not start`)), 30000);
  const on = (d) => { if (String(d).includes(ready)) { clearTimeout(t); res(p); } };
  p.stdout.on("data", on);
  p.stderr.on("data", on);
});

const relay = () => start("npx", ["wrangler", "dev", "--ip", "127.0.0.1", "--port", "8787"], "Ready on", new URL("../relay/", import.meta.url).pathname);
const stop = (p) => { try { process.kill(-p.pid, "SIGKILL"); } catch { p.kill(); } };

let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); if (!ok) failures++; };

/** A player's browser whose network the test controls. */
async function device(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: "block" });
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  const d = { name, page, socks: [], lag: 0 };
  await page.routeWebSocket(/8787/, (ws) => {
    const server = ws.connectToServer();
    const k = { dead: false, ws };
    d.socks.push(k);
    ws.onMessage((m) => { if (!k.dead) setTimeout(() => { try { server.send(m); } catch { /* closed */ } }, d.lag); });
    server.onMessage((m) => { if (!k.dead) try { ws.send(m); } catch { /* closed */ } });
    ws.onClose(() => { if (!k.dead) try { server.close(); } catch { /* closed */ } });
    server.onClose((code, reason) => { if (!k.dead) try { ws.close({ code: code || 1000, reason }); } catch { /* closed */ } });
  });
  d.goSilent = () => d.socks.forEach((k) => { k.dead = true; });
  d.cut = () => d.socks.at(-1).ws.close({ code: 4001 });
  d.turn = () => page.locator(".gl-turn").textContent({ timeout: 1000 }).catch(() => null);
  d.mine = async () => (await page.locator(".gl-turn.mine").count()) > 0;
  d.status = () => page.evaluate(() => document.querySelector(".og-status")?.textContent ?? null);
  return d;
}

async function table(browser) {
  const host = await device(browser, "Hana");
  await host.page.goto(APP);
  await host.page.getByRole("button", { name: /Glint/ }).click();
  await host.page.getByRole("button", { name: "Make a room" }).click();
  await host.page.fill('input[autocomplete="nickname"]', "Hana");
  await host.page.getByRole("button", { name: "Open the room" }).click();
  await host.page.waitForSelector(".code-big");
  await host.page.waitForFunction(() => !document.querySelector(".og-status"));
  const code = (await host.page.textContent(".code-big")).trim();
  const all = [host];
  for (const name of ["Bo", "Cy"]) {
    const d = await device(browser, name);
    await d.page.goto(`${APP}?room=${code}&game=glint`);
    await d.page.waitForFunction(() => !/Finding/.test(document.querySelector("#code-help")?.textContent ?? ""));
    await d.page.fill('input[autocomplete="nickname"]', name);
    await d.page.getByRole("button", { name: "Join", exact: true }).click();
    await d.page.waitForSelector("text=You're in");
    all.push(d);
  }
  await host.page.getByRole("button", { name: /Start game/ }).click();
  for (const d of all) await d.page.waitForSelector(".gl-market");
  await sleep(1500); // everyone has checked in once
  return all;
}

const take = async (d) => {
  const clear = d.page.getByRole("button", { name: "Clear" });
  if (await clear.count() && await clear.isEnabled()) await clear.click();
  for (let i = 0; i < 3; i++) await d.page.locator(".gl-bank-gem:enabled").nth(i).click();
  await d.page.getByRole("button", { name: "Take gems" }).click();
};
/** Plays turns until it is the turn of someone `want` accepts. */
async function until(all, want) {
  for (let i = 0; i < 60; i++) {
    for (const d of all) if (await d.mine()) { if (want(d)) return d; await take(d); await sleep(300); }
    await sleep(100);
  }
  throw new Error("the turn never came");
}
/** Seconds until fn is true, or null after `max` seconds. */
async function within(max, fn) {
  const t = Date.now();
  while (Date.now() - t < max * 1000) { if (await fn()) return ((Date.now() - t) / 1000).toFixed(1); await sleep(150); }
  return null;
}
const agree = async (all) => { const n = all.length; const t = await Promise.all(all.map((d) => d.turn())); const mine = t.filter((x) => /^Your/.test(x ?? "")).length; return mine === 1 && new Set(t.filter((x) => !/^Your/.test(x ?? ""))).size === 1 && t.length === n; };

const SCENES = {
  async "a player's connection goes silent as someone else plays"(b, say) {
    const all = await table(b), bo = all[1];
    const mover = await until(all, (d) => d.name === "Cy");
    bo.goSilent();
    await take(mover);
    await sleep(500);
    say(/^Cy/.test(await bo.turn() ?? ""), "the test bites: Bo is left on Cy's old turn");
    const s = await within(14, () => agree(all));
    say(s, `Bo's screen catches up by itself (${s}s)`);
  },
  async "back from another app with a dead connection"(b, say) {
    const all = await table(b), bo = all[1];
    const mover = await until(all, (d) => d.name === "Cy");
    bo.goSilent();
    await take(mover);
    await bo.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const s = await within(6, () => agree(all));
    say(s, `Bo catches up soon after returning (${s}s)`);
  },
  async "a connection that drops again while rejoining"(b, say) {
    const all = await table(b), bo = all[1];
    bo.lag = 1500;
    const n = bo.socks.length;
    bo.cut();
    while (bo.socks.length === n) await sleep(20);
    await sleep(700);
    bo.cut();
    bo.lag = 0;
    const s = await within(10, async () => (await bo.status()) === null && await agree(all));
    say(s, `Bo keeps the seat and is back in the game (${s}s)`);
  },
  async "a line too slow to rejoin at first"(b, say) {
    const all = await table(b), bo = all[1];
    bo.lag = 9000;
    bo.cut();
    await sleep(11000);
    say(await bo.page.evaluate(() => !!localStorage.getItem("offscript.seat")), "Bo still has the seat");
    say(await bo.status(), "Bo is told the connection is down");
    bo.lag = 0;
    const s = await within(15, async () => (await bo.status()) === null && await agree(all));
    say(s, `Bo is back once the line recovers (${s}s)`);
  },
  async "the host's connection goes silent"(b, say) {
    const all = await table(b), host = all[0];
    const mover = await until(all, (d) => d !== host);
    host.goSilent();
    const s = await within(25, async () => { if (await mover.mine() && !(await mover.status())) await take(mover).catch(() => {}); return !(await mover.mine()) && await agree(all) && !(await Promise.all(all.map((d) => d.status()))).some(Boolean); });
    say(s, `the host reconnects and play carries on (${s}s)`);
  },
  async "the host's device stops, then comes back"(b, say) {
    const all = await table(b), [host, bo, cy] = all;
    await until(all, (d) => d === bo); // the turn order is shuffled: Bo or Cy has the next turns
    const cdp = await host.page.context().newCDPSession(host.page);
    await cdp.send("Debugger.enable");
    await cdp.send("Debugger.pause");
    const was = await cy.turn();
    await take(bo);
    say(await within(5, async () => (await cy.turn()) !== was && !(await bo.mine())), "play carries on with the host's device frozen");
    await sleep(8000);
    say(!(await bo.status()) && !(await cy.status()), "nobody else is told anything is wrong");
    await cdp.send("Debugger.disable");
    const r = await within(15, async () => await agree(all) && !(await Promise.all(all.map((d) => d.status()))).some(Boolean));
    say(r, `the host is back in step (${r}s)`);
  },
  async "the host closes their browser for good"(b, say) {
    const all = await table(b), [host, bo, cy] = all;
    await until(all, (d) => d === host);
    await host.page.context().close();
    const s = await within(65, async () => {
      if (await bo.mine() || await cy.mine()) return true;
      for (const d of [bo, cy]) {
        const menu = d.page.getByRole("button", { name: "Host", exact: true });
        if (await menu.count()) { await menu.click(); await d.page.getByRole("menuitem", { name: /^Skip/ }).click(); await sleep(500); }
      }
      return false;
    });
    say(s, `another player gets the host's menu and skips the missing player (${s}s)`);
  },
};

try {
  const [server] = await Promise.all([
    relay(),
    start("npx", ["vite", "preview", "--outDir", "dist-test", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], "4173"),
  ]);
  const browser = await chromium.launch();
  await Promise.all(Object.entries(SCENES).map(async ([name, scene]) => {
    try { await scene(browser, (ok, msg) => check(!!ok, `${name}: ${msg}`)); }
    catch (e) { check(false, `${name}: ${e.message.split("\n")[0]}`); }
  }));

  // The relay itself restarts in the middle of a game, as when a new version goes out.
  const all = await table(browser);
  await take(await until(all, () => true));
  await sleep(500);
  const before = await all[0].turn();
  stop(server);
  await sleep(1000);
  await relay();
  const s = await within(20, async () => await agree(all) && !(await Promise.all(all.map((d) => d.status()))).some(Boolean));
  check(s && await all[0].turn() === before, `the relay restarts: everyone is back on the same turn (${s}s)`);
  const mover = await until(all, () => true);
  await take(mover);
  check(await within(5, async () => !(await mover.mine()) && await agree(all)), "the relay restarts: the game goes on");
  await browser.close();
} catch (e) {
  console.error(e);
  failures++;
} finally {
  procs.forEach(stop);
}
console.log(failures ? `\n${failures} problem(s)` : "\nEvery dropped connection recovered");
process.exit(failures ? 1 : 0);
