// Plays a full game in real browser windows: a TV (laptop) host plus emulated
// phones of different sizes, connected over real WebRTC through a local
// PeerServer. Checks every phone screen fits its viewport, then writes
// screenshots to test-results/devices/.
//
//   npm run test:devices   direct phone-to-laptop links (WebRTC via a local PeerServer)
//   npm run test:relay     through the relay Worker, run locally with wrangler, with
//                          WebRTC blocked in the browser so nothing can link directly
//
// Uses Chromium's device emulation (screen size, pixel density, touch, user
// agent). It is not real Safari or real hardware.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, rmSync } from "node:fs";

const require = createRequire(import.meta.url);
const { chromium, devices } = await import("playwright").catch(() => require("playwright"));

const OUT = new URL("../test-results/devices/", import.meta.url).pathname;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const RELAY = process.env.RELAY === "1";

const PHONES = [
  ["iPhone SE landscape", "Riya"],
  ["iPhone 15 Pro Max landscape", "Arjun"],
  ["Pixel 7 landscape", "Meera"],
  ["Galaxy S24 landscape", "Kabir"],
  ["Galaxy A55 landscape", "Zoya"],
  ["Pixel 9 Pro XL landscape", "Dev 🦊"],
  ["iPad Mini landscape", "Ananya"],
];
const ANSWERS = ["a mint", "flowers", "my grandmother's secret recipe book", "🍕", "a very very long answer that fills the box", "42", "nothing"];

const procs = [];
const start = (cmd, args, ready, cwd) => new Promise((res, rej) => {
  const p = spawn(cmd, args, { cwd, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, BASE: "/Gameshow/" } });
  procs.push(p);
  const t = setTimeout(() => rej(new Error(`${cmd} ${args.join(" ")} did not start`)), 20000);
  const on = (d) => { if (String(d).includes(ready)) { clearTimeout(t); res(p); } };
  p.stdout.on("data", on);
  p.stderr.on("data", on);
});

// From the hub: pick Off Script, choose One TV, host on this screen.
const hostOnTv = async (page) => {
  await page.locator("button.game-card").first().click();
  await page.getByRole("radio", { name: /One TV/ }).click();
  await page.getByRole("button", { name: "Host on this screen" }).click();
};

let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); if (!ok) failures++; };
const errors = [];

try {
  if (RELAY) await start("npx", ["wrangler", "dev", "--ip", "127.0.0.1", "--port", "8787"], "Ready on", new URL("../relay/", import.meta.url).pathname);
  else await start("npx", ["peerjs", "--port", "9000", "--host", "127.0.0.1"], "Started PeerServer");
  await start("npx", ["vite", "preview", "--outDir", "dist-test", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], "4173");
  const APP = "http://127.0.0.1:4173/Gameshow/";

  // Let WebRTC use plain local addresses between the test browsers.
  const browser = await chromium.launch({
    args: RELAY
      ? ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"] // no direct links possible: everything must go through the relay
      : ["--disable-features=WebRtcHideLocalIpsWithMdns"],
  });
  console.log(RELAY ? "Mode: relay (direct links blocked)" : "Mode: direct links");
  const watch = (page, who) => {
    page.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
    page.on("console", (m) => m.type() === "error" && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${who}: ${m.text()}`));
    page.on("dialog", (d) => d.accept());
  };

  // ---- TV
  const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const tv = await tvCtx.newPage();
  watch(tv, "TV");
  await tv.goto(APP);
  await hostOnTv(tv);
  await tv.waitForSelector(".tv-code");
  await tv.waitForFunction(() => !document.querySelector(".tv-status"), null, { timeout: 15000 });
  const code = (await tv.textContent(".tv-code")).trim();
  check(/^[A-Z]{4}$/.test(code), `TV opened room ${code}`);
  await tv.keyboard.press("n");
  await tv.fill('input[aria-label="Add a player\'s name"]', "Ananya");
  await tv.keyboard.press("Enter");
  await tv.keyboard.press("Escape");

  // ---- phones
  const phones = [];
  for (const [device, name] of PHONES) {
    const ctx = await browser.newContext({ ...devices[device] });
    const page = await ctx.newPage();
    watch(page, device);
    await page.goto(`${APP}?room=${code}`);
    if (name === "Ananya") {
      await page.getByRole("button", { name: "Ananya" }).click({ timeout: 15000 });
    } else {
      await page.waitForFunction(() => !/Finding/.test(document.querySelector("#code-help")?.textContent ?? ""), null, { timeout: 15000 });
      await page.fill('input[autocomplete="nickname"]', name);
      await page.getByRole("button", { name: "Join", exact: true }).click();
    }
    await page.waitForSelector("text=You're in!", { timeout: 15000 });
    phones.push({ device, name, page, ctx });
  }
  check(true, `${phones.length} phones joined`);
  const slug = (d) => d.replace(/ landscape/, "").replace(/[^A-Za-z0-9]+/g, "-");
  await phones[0].page.screenshot({ path: `${OUT}phone-lobby-${slug(phones[0].device)}.png` });
  await tv.waitForTimeout(300);
  await tv.screenshot({ path: `${OUT}tv-1-lobby.png` });

  // Every screen must fit: nothing wider than the viewport, key controls on screen.
  const fits = async (p, what, selectors = []) => {
    const r = await p.page.evaluate((sels) => {
      const vw = innerWidth, vh = innerHeight;
      const overflowX = document.documentElement.scrollWidth > vw + 1;
      const off = sels.filter((s) => {
        const el = document.querySelector(s);
        if (!el) return true;
        const b = el.getBoundingClientRect();
        return b.left < -1 || b.top < -1 || b.right > vw + 1 || b.bottom > vh + 1;
      });
      // A full-screen answer must fit inside its own box, without words broken mid-word.
      const box = document.querySelector(".fit-box"), txt = document.querySelector(".fit-text");
      let clipped = false;
      if (box && txt) {
        const bb = box.getBoundingClientRect(), tb = txt.getBoundingClientRect();
        clipped = tb.top < bb.top - 1 || tb.bottom > bb.bottom + 1 || tb.left < bb.left - 1 || tb.right > bb.right + 1 || getComputedStyle(txt).overflowWrap === "anywhere";
      }
      return { overflowX, off, vw, vh, clipped };
    }, selectors);
    check(!r.overflowX && r.off.length === 0 && !r.clipped, `${p.device} (${r.vw}x${r.vh}) ${what} fits${r.off.length ? ` — off screen: ${r.off}` : ""}${r.overflowX ? " — scrolls sideways" : ""}${r.clipped ? " — answer clipped or broken mid-word" : ""}`);
  };

  // ---- round
  await tv.keyboard.press("Space");
  for (const p of phones) await p.page.waitForSelector("textarea", { timeout: 10000 });
  await tv.screenshot({ path: `${OUT}tv-2-round.png` });
  for (const p of phones) {
    await fits(p, "question screen", ["h1", "textarea", "button.btn.primary"]);
    await p.page.screenshot({ path: `${OUT}phone-question-${slug(p.device)}.png` });
  }
  let jesterNotes = 0;
  for (const p of phones) if (await p.page.$(".jester-badge")) jesterNotes++;
  check(jesterNotes === 0, "no phone sees a jester note (jesters are off)");
  const questions = await Promise.all(phones.map((p) => p.page.textContent(".question-text h1")));
  check(new Set(questions).size === 2, "phones got 2 different questions (one imposter)");

  for (let i = 0; i < phones.length; i++) {
    const p = phones[i];
    await p.page.fill("textarea", ANSWERS[i]);
    await p.page.getByRole("button", { name: "Lock in" }).tap();
    await p.page.waitForSelector(".answer-fit", { timeout: 10000 });
  }
  for (const p of phones) {
    await p.page.waitForTimeout(150);
    await fits(p, "full-screen answer", [".fit-text"]);
    await p.page.screenshot({ path: `${OUT}phone-answer-${slug(p.device)}.png` });
  }

  // Phone reload mid-round: same seat, same answer.
  await phones[1].page.reload();
  await phones[1].page.waitForSelector(".answer-fit", { timeout: 20000 });
  check((await phones[1].page.textContent(".fit-text")) === ANSWERS[1], "reloaded phone returns to its answer");

  // Voting: half the phones vote before Reveal (tap the dots), checking the vote page fits.
  const voteFor = async (p, idx) => {
    await p.page.locator(".pager-dots button").nth(1).click();
    await p.page.waitForSelector(".vote-grid", { timeout: 10000 });
    await p.page.waitForTimeout(400);
    await p.page.locator(".vote-btn").nth(idx).click();
    await p.page.waitForSelector(".vote-btn.sel", { timeout: 10000 });
  };
  for (let i = 0; i < 4; i++) {
    const p = phones[i];
    await voteFor(p, (i + 1) % phones.length);
    await fits(p, "vote page", [".vote-title", ".vote-btn.sel"]);
    await p.page.screenshot({ path: `${OUT}phone-vote-${slug(p.device)}.png` });
    await p.page.locator(".pager-dots button").nth(0).click(); // swipe back to the answer
    await p.page.waitForTimeout(400);
  }
  await tv.waitForFunction(() => /4 voted/.test(document.body.textContent), null, { timeout: 10000 });
  check(true, "TV counts votes before Reveal (4 voted)");

  await tv.waitForSelector("text=Reveal", { timeout: 10000 });
  await tv.keyboard.press("Space");
  for (const p of phones) await p.page.waitForSelector(".reveal-band", { timeout: 10000 });
  await tv.waitForTimeout(700);
  await tv.screenshot({ path: `${OUT}tv-3-reveal.png` });
  for (const p of phones) {
    await p.page.waitForTimeout(100);
    await fits(p, "reveal screen", [".reveal-band", ".fit-text"]);
    await p.page.screenshot({ path: `${OUT}phone-reveal-${slug(p.device)}.png` });
  }

  // The rest vote during Reveal, all for the same player.
  for (let i = 4; i < phones.length; i++) await voteFor(phones[i], 0);
  await tv.waitForFunction(() => /7 of 7 voted/.test(document.body.textContent), null, { timeout: 10000 });
  check(true, "TV shows 7 of 7 voted at Reveal, without who voted for whom");
  await phones[5].page.screenshot({ path: `${OUT}phone-vote-reveal-${slug(phones[5].device)}.png` });
  await tv.screenshot({ path: `${OUT}tv-3b-reveal-votes.png` });

  // Laptop reload: the room comes back and phones reconnect.
  await tv.reload();
  await tv.waitForSelector(".tv-band", { timeout: 20000 });
  await tv.waitForFunction(() => !document.querySelector(".tv-status"), null, { timeout: 40000 });
  check(true, "TV reloaded and took the room back");
  await tv.keyboard.press("Space");
  let reached = 0;
  for (const p of phones) {
    try { await p.page.waitForSelector(".imposter-you, .imposter-crew", { timeout: 40000 }); reached++; } catch { /* counted below */ }
  }
  check(reached === phones.length, `after the TV reload, Show imposter reached ${reached} of ${phones.length} phones`);
  await tv.waitForTimeout(500);
  await tv.screenshot({ path: `${OUT}tv-4-imposter.png` });
  let imposters = 0;
  for (const p of phones) {
    const red = await p.page.$(".imposter-you");
    if (red) imposters++;
    await fits(p, red ? "imposter screen" : "crew screen", [red ? ".imposter-title" : ".crew-title"]);
    await p.page.screenshot({ path: `${OUT}phone-${red ? "imposter" : "crew"}-${slug(p.device)}.png` });
  }
  check(imposters === 1, "exactly one phone turned red");
  let withPoints = 0;
  for (const p of phones) if (await p.page.$(".points-line")) withPoints++;
  check(withPoints === phones.length, `every phone shows its points (${withPoints} of ${phones.length})`);
  check((await tv.locator(".tv-votes li").count()) === phones.length, "TV reveals every vote at Show imposter");
  check((await tv.locator(".tv-role.jest").count()) === 0, "TV shows no jesters");
  await tv.keyboard.press("p");
  await tv.waitForSelector(".tv-overlay .tv-board", { timeout: 5000 });
  await tv.screenshot({ path: `${OUT}tv-4b-scores.png` });
  await tv.keyboard.press("Space");
  await tv.waitForFunction(() => !document.querySelector(".tv-overlay"), null, { timeout: 5000 });

  await tv.keyboard.press("e");
  await tv.waitForSelector(".tv-summary", { timeout: 5000 });
  await tv.screenshot({ path: `${OUT}tv-5-gameover.png` });

  // Laptop screen sizes for the lobby.
  for (const [w, h] of [[1366, 768], [1280, 720], [1440, 900], [3840, 2160]]) {
    const c = await browser.newContext({ viewport: { width: w, height: h } });
    const pg = await c.newPage();
    await pg.goto(APP);
    await hostOnTv(pg);
    await pg.waitForSelector(".tv-code");
    const over = await pg.evaluate(() => document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth + 1);
    check(!over, `TV lobby fits ${w}x${h}`);
    await pg.screenshot({ path: `${OUT}tv-lobby-${w}x${h}.png` });
    await c.close();
  }

  // Portrait phone: the picker works upright, but Off Script asks to turn sideways.
  const pc = await browser.newContext({ ...devices["Pixel 7"] });
  const pp = await pc.newPage();
  await pp.goto(APP);
  await pp.waitForSelector("button.game-card");
  check(!(await pp.isVisible(".rotate-overlay")), "portrait phone can use the game picker");
  await pp.locator("button.game-card").first().click();
  check(await pp.isVisible(".rotate-overlay"), "portrait phone in Off Script shows 'Turn your phone sideways'");
  await pp.screenshot({ path: `${OUT}phone-portrait.png` });

  await browser.close();
} catch (e) {
  console.error(e);
  failures++;
} finally {
  procs.forEach((p) => { try { process.kill(-p.pid); } catch { /* gone */ } }); // the whole group, or npx leaves its server running
}
if (errors.length) { console.log("\nConsole errors:\n- " + errors.join("\n- ")); failures++; }
console.log(failures ? `\n${failures} problem(s)` : "\nAll device checks passed");
process.exit(failures ? 1 : 0);
