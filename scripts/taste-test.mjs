// Plays Poor Taste online in real browser windows, through a local PeerServer
// (or the relay with RELAY=1): the host on a laptop, friends on a laptop, an
// upright phone, a sideways phone and a small laptop. Every move is a click on
// the real screens. Checks the screens fit, answers stay secret, a reload
// mid-round, a late joiner, a freed seat and the results. PLAYERS=20 fills the
// table. Screenshots go to test-results/taste/.
//
//   npm run test:taste
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, rmSync } from "node:fs";

const require = createRequire(import.meta.url);
const { chromium, devices } = await import("playwright").catch(() => require("playwright"));

const N = Math.max(5, Number(process.env.PLAYERS ?? 6));
const ROUNDS = Number(process.env.ROUNDS ?? 0); // 0 = play to the end
const RELAY = process.env.RELAY === "1";
const OUT = new URL(`../test-results/taste${N > 6 ? `-${N}` : ""}/`, import.meta.url).pathname;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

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
const NAMES = ["Parth", "Mia", "Dev", "Sam", "Maximiliana-Rose", "Jonathan", "Ana", "Kit", "Omar", "Bea", "Leo", "Tess", "Yuki", "Finn", "Nia", "Raj", "Ivy", "Hugo", "Zoe", "Max"];
const SCREENS = [
  ["laptop", { viewport: { width: 1280, height: 800 } }],
  ["phone", { ...devices["iPhone 13"], defaultBrowserType: undefined }],
  ["sideways", { ...devices["Pixel 7 landscape"], defaultBrowserType: undefined }],
  ["small-phone", { ...devices["iPhone SE"], defaultBrowserType: undefined }],
  ["small-laptop", { viewport: { width: 1024, height: 700 } }],
];

try {
  // SERVERS=off uses servers that are already running, so several runs can share them.
  if (process.env.SERVERS === "off") { /* already up */ }
  else if (RELAY) await start("npx", ["wrangler", "dev", "--ip", "127.0.0.1", "--port", "8787"], "Ready on", new URL("../relay/", import.meta.url).pathname);
  else await start("npx", ["peerjs", "--port", "9000", "--host", "127.0.0.1"], "Started PeerServer");
  if (process.env.SERVERS !== "off") await start("npx", ["vite", "preview", "--outDir", "dist-test", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], "4173");
  const APP = "http://127.0.0.1:4173/Gameshow/";
  const browser = await chromium.launch({ args: RELAY ? ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"] : ["--disable-features=WebRtcHideLocalIpsWithMdns"] });
  const watch = (page, who) => {
    page.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
    page.on("console", (m) => m.type() === "error" && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${who}: ${m.text()}`));
    page.on("dialog", (d) => d.accept());
  };
  const shots = new Set();
  const shoot = async (p, name) => {
    const file = `${name}-${p.who}`;
    if (shots.has(file)) return;
    shots.add(file);
    await p.page.waitForTimeout(750); // let the cards settle
    await p.page.screenshot({ path: `${OUT}${file}.png` });
    await fits(p, name);
  };
  /** Nothing cut off: buttons and panels on screen, text inside its card, controls not covering each other. */
  const fits = async (p, what) => {
    const bad = await p.page.evaluate(() => {
      const out = [];
      const inView = (sel) => { for (const e of document.querySelectorAll(sel)) { const b = e.getBoundingClientRect(); if (b.width && (b.left < -1 || b.top < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1)) out.push(`${sel} off screen`); } };
      inView(".pt-top .pt-btn, .pt-panel .pt-btn, .pt-act > *, .pt-foot > *, .pt-top, .pt-stand, .pt-question.flat, .pt-you, .pt-panel h1");
      for (const c of document.querySelectorAll(".pt-card.open, .pt-question")) if (c.scrollHeight > c.clientHeight + 2) out.push(`text cut off: "${c.textContent.slice(0, 60)}"`);
      const box = (sel) => document.querySelector(sel)?.getBoundingClientRect();
      const hit = (a, b) => a && b && a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2;
      if (hit(box(".pt-act > *"), box(".pt-stand"))) out.push("the action covers the question");
      if (hit(box(".pt-panel h1"), box(".pt-stand"))) out.push("the panel covers the question");
      for (const c of document.querySelectorAll(".pt-panel.lobby > *")) for (const s of document.querySelectorAll(".pt-stand.lobby > *")) if (hit(c.getBoundingClientRect(), s.getBoundingClientRect())) out.push("the settings cover the room code or its link");
      for (const c of document.querySelectorAll(".pt-top > *")) if (hit(c.getBoundingClientRect(), box(".pt-stand.lobby"))) out.push("the top bar covers the room code");
      if (hit(box(".pt-you"), box(".pt-stand"))) out.push("your score covers the question");
      for (const t of document.querySelectorAll(".pt-tags .pt-name")) for (const q of document.querySelectorAll(".pt-stand, .pt-question.flat, .pt-grid .pt-card")) if (hit(t.getBoundingClientRect(), q.getBoundingClientRect())) out.push(`${t.textContent}'s tag is covered`);
      const tags = [...document.querySelectorAll(".pt-tags .pt-name")].map((e) => ({ e, r: e.getBoundingClientRect(), s: e.querySelector("b")?.getBoundingClientRect() }));
      tags.forEach(({ e, r, s }, i) => {
        if (s && (s.left < r.left || s.right > r.right - 2)) out.push(`${e.textContent}: score outside its tag`);
        const name = e.firstElementChild;
        if (name.textContent.length < 6 && name.scrollWidth > name.clientWidth + 1) out.push(`${e.textContent}: short name cut`);
        if (r.left < 0 || r.right > innerWidth) out.push(`${e.textContent}: tag off screen`);
        // (a cheering winner and a full table's sides may overlap a neighbour)
        const next = tags[i + 1];
        if (next && tags.length < 8 && !document.querySelector(".pt-person.won") && hit(r, next.r)) out.push(`${e.textContent} runs into ${next.e.textContent}`);
      });
      if (hit(box(".pt-swipe"), box(".pt-stand")) || hit(box(".pt-swipe"), box(".pt-card.hand.on"))) out.push("the swipe hint overlaps something");
      // words stay whole: each stretch without a space or hyphen sits on one line
      for (const c of document.querySelectorAll(".pt-card.hand, .pt-card.open, .pt-question mark")) {
        const walk = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
        for (let n; (n = walk.nextNode());) for (const m of n.data.matchAll(/[^\s-]+/g)) {
          const r = document.createRange();
          r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
          if (r.getClientRects().length > 1) out.push(`"${m[0]}" is split`);
        }
      }
      return [...new Set(out)];
    });
    check(!bad.length, `${p.who} ${what} fits${bad.length ? `: ${bad.join("; ")}` : ""}`);
  };

  /** The same moment on other screen sizes: a tablet, a big monitor, a low window, a large phone sideways, a tiny phone. */
  const resized = async (p, what) => {
    if (shots.has(`sizes-${what}`)) return;
    shots.add(`sizes-${what}`);
    const size = p.page.viewportSize();
    for (const [width, height] of [[768, 1024], [1920, 1080], [1024, 600], [932, 430], [360, 640], ...(what === "lobby" ? [[320, 568], [320, 658], [359, 740], [360, 740], [375, 553], [568, 320], [387, 320], [360, 374]] : [])]) {
      await p.page.setViewportSize({ width, height });
      await p.page.waitForTimeout(700);
      await p.page.screenshot({ path: `${OUT}size-${what}-${width}x${height}.png` });
      await fits({ ...p, who: `${width}x${height}` }, what);
    }
    await p.page.setViewportSize(size);
  };

  // ---- the host opens a room
  const open = async (i) => {
    const [who, opts] = i === 0 ? ["host", { viewport: { width: 1440, height: 900 } }] : i <= SCREENS.length ? SCREENS[i - 1] : [`p${i + 1}`, { viewport: { width: 800, height: 600 } }];
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    watch(page, who);
    return { who, name: NAMES[i], page, ctx };
  };
  const host = await open(0);
  await host.page.goto(APP);
  await host.page.waitForSelector(".game-card");
  await host.page.screenshot({ path: `${OUT}0-hub.png` });
  await host.page.getByRole("button", { name: /Poor Taste/ }).click();
  await host.page.waitForSelector(".mode-pick");
  await host.page.screenshot({ path: `${OUT}0-game-page.png` });
  await host.page.getByRole("button", { name: "Make a room" }).click();
  await host.page.fill('input[autocomplete="nickname"]', NAMES[0]);
  await host.page.getByRole("button", { name: "Open the room" }).click();
  await host.page.waitForSelector(".code-big", { timeout: 15000 });
  await host.page.waitForFunction(() => !document.querySelector(".pt-notices p"), null, { timeout: 20000 });
  const code = (await host.page.textContent(".code-big")).trim();
  check(/^[A-Z]{4}$/.test(code), `room code ${code}`);
  await shoot(host, "1-lobby-alone");

  // ---- an upright phone can use the picker; Off Script still asks for sideways
  {
    const ctx = await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined });
    const page = await ctx.newPage();
    watch(page, "upright picker");
    await page.goto(APP);
    await page.waitForSelector(".game-card");
    await page.screenshot({ path: `${OUT}0-hub-phone.png` });
    check(!(await page.locator(".rotate-overlay").isVisible()), "an upright phone sees the game picker");
    await page.getByRole("button", { name: /Off Script/ }).click();
    check(await page.locator(".rotate-overlay").isVisible(), "Off Script still asks for a sideways phone");
    await page.reload();
    await page.getByRole("button", { name: /Poor Taste/ }).click();
    await page.getByRole("button", { name: "Join a friend's room" }).click();
    check(!(await page.locator(".rotate-overlay").isVisible()), "and gets to Poor Taste's join page without turning");
    await ctx.close();
  }

  const joinAs = async (p) => {
    await p.page.goto(`${APP}?room=${code}&game=taste`);
    await p.page.waitForFunction(() => !/Finding/.test(document.querySelector("#code-help")?.textContent ?? ""), null, { timeout: 15000 });
    await p.page.fill('input[autocomplete="nickname"]', p.name);
    if (p.who === "phone") await p.page.screenshot({ path: `${OUT}0-join-phone.png` });
    await p.page.getByRole("button", { name: "Join", exact: true }).click();
    await p.page.waitForSelector(".pt", { timeout: 15000 });
  };
  const players = [host];
  for (let i = 1; i < N - 1; i++) { const p = await open(i); await joinAs(p); players.push(p); }
  await host.page.getByRole("button", { name: `Start with ${N - 1} players` }).waitFor({ timeout: 10000 });
  check(true, `${N - 2} friends joined from the invite link`);
  await host.page.getByRole("button", { name: "5", exact: true }).click();
  await players[1].page.getByText("First to 5 points wins").waitFor({ timeout: 5000 });
  check(true, "friends see the host's settings");
  await host.page.getByRole("button", { name: "No limit" }).click(); // the clock is checked in tests/taste.test.ts; here screenshots take their time
  const big = players.slice(0, 1 + SCREENS.length);
  for (const p of big) await shoot(p, "1-lobby");
  await resized(host, "lobby");
  {
    // the smallest phones keep the settings behind a button
    const size = host.page.viewportSize();
    await host.page.setViewportSize({ width: 387, height: 320 });
    await host.page.getByRole("button", { name: "Settings: 5 points, no limit" }).click();
    await host.page.getByRole("dialog").getByRole("button", { name: "7", exact: true }).click();
    await players[1].page.getByText("First to 7 points wins").waitFor({ timeout: 5000 });
    await host.page.getByRole("dialog").getByRole("button", { name: "5", exact: true }).click();
    await host.page.screenshot({ path: `${OUT}1-lobby-settings-small.png` });
    await host.page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await players[1].page.getByText("First to 5 points wins").waitFor({ timeout: 5000 });
    await host.page.getByRole("button", { name: "Menu" }).click();
    check(await host.page.getByRole("button", { name: "Close room" }).isVisible() && await host.page.getByRole("button", { name: "Players", exact: true }).isVisible(), "a small phone's host can change settings and reach the room buttons");
    await host.page.keyboard.press("Escape");
    await host.page.setViewportSize(size);
  }
  await host.page.getByRole("button", { name: `Start with ${N - 1} players` }).click();
  for (const p of players) await p.page.waitForSelector(".phase-choose", { timeout: 10000 });
  check(true, "the game starts on every screen");

  // ---- the last player joins after the start
  const late = await open(N - 1);
  await joinAs(late);
  await late.page.getByText("You're in from the next round").waitFor({ timeout: 5000 });
  check(true, "a late joiner waits for the next round");
  players.push(late);

  const phase = (p) => p.page.evaluate(() => /phase-(\w+)/.exec(document.querySelector(".pt")?.className ?? "")?.[1]);
  const everyone = (sel) => Promise.all(players.map((p) => p.page.waitForSelector(sel, { timeout: 15000 })));
  let rounds = 0, reloaded = false, freed = false;
  for (;;) {
    rounds++;
    await everyone(".phase-choose");
    // ---- everyone but the judge drops an answer
    let judge = null;
    const answerers = [];
    for (const p of players) {
      if (await p.page.getByText("You're the judge").count()) judge = p;
      else if (await p.page.locator(".pt-hand").count()) answerers.push(p);
    }
    check(!!judge, `round ${rounds}: ${judge?.name} judges, ${answerers.length} answer`);
    if (big.includes(judge)) await shoot(judge, "3-judge-waits");
    for (const p of answerers) {
      if (p.who === "phone" && !shots.has("keys")) {
        shots.add("keys");
        check(await p.page.locator(".pt-swipe").isVisible(), "upright phone shows the swipe hint");
        const read = () => p.page.evaluate(() => { const h = document.querySelector(".pt-hand"); return { top: h.scrollTop, y: document.querySelector(".pt-hand-in").getBoundingClientRect().top, page: document.querySelector(".pt-top").getBoundingClientRect().top }; });
        const before = await read();
        let moved = false;
        await p.page.locator(".pt-card.hand").first().focus();
        for (let k = 0; k < 9; k++) { await p.page.keyboard.press("Tab"); const at = await read(); if (at.top || at.y !== before.y || at.page !== before.page) moved = true; }
        await p.page.locator(".pt-card.hand").last().evaluate((e) => e.scrollIntoView());
        await p.page.waitForTimeout(100);
        const end = await read();
        check(!moved && end.y === before.y && end.page === before.page, "moving through the cards by keyboard keeps the hand in place");
        check(!(await p.page.locator(".pt-swipe").count()), "the hint goes once they've swiped");
        await p.page.locator(".pt-hand").evaluate((e) => { e.scrollLeft = 0; });
      }
      const cards = p.page.locator(".pt-card.hand");
      if (await cards.count() !== 10) check(false, `${p.name} has ${await cards.count()} cards`);
      for (let k = 0; k < 3 && !(await p.page.locator(".pt-act .pt-btn.go").count()); k++) {
        // click near the left edge, where a card shows in the fan
        const card = cards.nth((rounds + k * 3) % 10);
        await card.scrollIntoViewIfNeeded();
        await card.click({ position: { x: 62, y: 40 } });
        if (k === 0 && big.includes(p) && await p.page.getByText(/Pick \d more/).count()) await shoot(p, "2-pick-two");
      }
      if (big.includes(p)) await shoot(p, "2-pick");
      if (p === host) await resized(host, "pick");
      if (p.who === "sideways" && !shots.has("notch")) {
        shots.add("notch");
        const notch = await p.page.addStyleTag({ content: ":root { --safe-l: 59px !important; --safe-r: 59px !important; }" });
        await p.page.evaluate(() => dispatchEvent(new Event("resize")));
        await p.page.waitForTimeout(700);
        await p.page.screenshot({ path: `${OUT}2-pick-notch.png` });
        const beside = await p.page.evaluate(() => [...document.querySelectorAll(".pt-card.hand > span")].map((e) => e.getBoundingClientRect()).filter((r) => r.left < 59 || r.right > innerWidth - 59).length);
        check(!beside, "a sideways phone's cards keep their text clear of a notch");
        await fits({ ...p, who: "notched phone" }, "pick");
        await notch.evaluate((e) => e.remove());
        await p.page.evaluate(() => dispatchEvent(new Event("resize")));
      }
      if (rounds === 2 && !reloaded && p !== host) {
        reloaded = true;
        const before = await cards.allTextContents();
        await p.page.reload();
        await p.page.waitForSelector(".phase-choose .pt-hand", { timeout: 20000 });
        const after = await cards.allTextContents();
        check(before.every((t, i) => t.replace(/\d$/, "") === after[i].replace(/\d$/, "")), `${p.name} reloads and gets the same hand back`);
        const q = await p.page.locator(".pt-blank").count() || 1;
        for (let k = 0; k < q; k++) { await cards.nth(k * 2).scrollIntoViewIfNeeded(); await cards.nth(k * 2).click({ position: { x: 62, y: 40 } }); }
        if (!(await p.page.locator(".pt-act .pt-btn.go").count())) for (const i of [5, 7]) if (!(await p.page.locator(".pt-act .pt-btn.go").count())) await cards.nth(i).click({ position: { x: 62, y: 40 } });
      }
      await p.page.locator(".pt-act .pt-btn.go").click();
      if (p !== answerers.at(-1)) { await p.page.getByText(/Waiting for|All answers/).first().waitFor({ timeout: 8000 }); if (big.includes(p)) await shoot(p, "2-played"); }
    }
    // ---- the judge opens them one by one
    await everyone(".phase-judge");
    const slots = judge.page.locator(".pt-centre button.pt-card, .pt-grid .pt-card");
    const n = await slots.count();
    if (n !== answerers.length) check(false, `${n} answers on the table, expected ${answerers.length}`);
    for (let i = 0; i < n; i++) {
      if (i % 2 === 0) await judge.page.getByRole("button", { name: "Turn over the next one" }).click();
      else await judge.page.getByRole("button", { name: /^Turn over answer/ }).first().click();
      await judge.page.waitForFunction((k) => document.querySelectorAll("button.pt-card.open").length === k, i + 1, { timeout: 8000 });
      if (i === Math.floor(n / 2)) for (const p of big) if (rounds <= 2 || p === judge) await shoot(p, p === judge ? "4-judge-opens" : "4-watch-opens");
    }
    check(!(await judge.page.getByRole("button", { name: "Confirm this answer" }).count()), "no confirm button before a card is picked");
    await slots.nth(0).click();
    await judge.page.getByRole("button", { name: "Confirm this answer" }).waitFor({ timeout: 8000 });
    await slots.nth((rounds * 7) % n).click();
    await judge.page.waitForFunction((k) => [...document.querySelectorAll("button.pt-card.open")][k]?.classList.contains("on"), (rounds * 7) % n, { timeout: 8000 });
    for (const p of big) if (rounds <= 2 || p === judge) await shoot(p, p === judge ? "5-judge-confirm" : "5-watch-pick");
    await resized(judge, "judge");
    await judge.page.getByRole("button", { name: "Confirm this answer" }).click();
    await everyone(".phase-result, .phase-over");
    if (await phase(host) === "over") break;
    if (await host.page.locator(".pt-disc .pt-card:not(.down)").count()) check(false, "an answer stayed face up after the round");
    for (const p of big) await shoot(p, (await p.page.getByRole("button", { name: "Next round" }).count()) ? "6-winner-next" : "6-winner");
    await resized(host, "winner");
    if (ROUNDS && rounds >= ROUNDS) break;
    // ---- once: the host frees a seat, and its player comes back by tapping their name
    if (!freed) {
      freed = true;
      const p = players[2];
      await host.page.getByRole("button", { name: "Menu" }).click();
      await host.page.getByRole("button", { name: "Players and scores" }).click();
      await host.page.waitForTimeout(300);
      await host.page.screenshot({ path: `${OUT}7-players.png` });
      await host.page.getByRole("button", { name: `Free ${p.name}'s seat` }).click();
      await p.page.getByText(/The host freed your seat/).waitFor({ timeout: 8000 });
      await host.page.getByRole("button", { name: "Close", exact: true }).click();
      await p.page.goto(`${APP}?room=${code}&game=taste`);
      await p.page.getByRole("button", { name: p.name, exact: true }).click({ timeout: 15000 });
      await p.page.waitForSelector(".phase-result", { timeout: 15000 });
      check(true, `${p.name}'s seat is freed, and they take it back by tapping their name`);
    }
    const next = [];
    for (const p of players) if (p !== host && await p.page.getByRole("button", { name: "Next round" }).count()) next.push(p);
    check(next.length <= 1, `only the host and the next judge can start the next round (${next[0]?.name ?? "host"})`);
    await (next[0] ?? host).page.getByRole("button", { name: "Next round" }).click();
  }

  if (await phase(host) === "over") {
    for (const p of big) await shoot(p, "8-over");
    check(true, `the game ends after ${rounds} rounds`);
    await host.page.getByRole("button", { name: "Menu" }).click();
    await host.page.getByRole("button", { name: "About the cards" }).click();
    check(await host.page.getByRole("link", { name: "CC BY-NC-SA 4.0" }).count() === 1, "the card credit and licence link are in the menu");
    await host.page.screenshot({ path: `${OUT}9-about.png` });
    await host.page.keyboard.press("Escape");
    await host.page.getByRole("button", { name: "Play again" }).click();
    await everyone(".phase-choose");
    check(true, "Play again deals a new game to everyone");
  }
  check(errors.length === 0, `no errors in any window${errors.length ? `:\n  ${[...new Set(errors)].join("\n  ")}` : ""}`);
  await browser.close();
} catch (e) {
  console.error(e);
  failures++;
} finally {
  for (const p of procs) { try { process.kill(-p.pid); } catch { /* gone */ } }
}
console.log(failures ? `\n${failures} FAILED` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
