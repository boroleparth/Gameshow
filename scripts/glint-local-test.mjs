// Plays a whole one-screen game of Glint: three players share one laptop and
// take turns by clicking the real screen. Checks the setup, the tray following
// whoever is playing, a reload mid-game, the results and Play again. No server
// beyond the built app is needed. Screenshots go to test-results/glint-local/.
//
//   npm run test:glint:local
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, rmSync } from "node:fs";

const require = createRequire(import.meta.url);
const { chromium, devices } = await import("playwright").catch(() => require("playwright"));

const OUT = new URL("../test-results/glint-local/", import.meta.url).pathname;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const procs = [];
let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); if (!ok) failures++; };
const errors = [];

try {
  await new Promise((res, rej) => {
    const p = spawn("npx", ["vite", "preview", "--outDir", "dist-test", "--host", "127.0.0.1", "--port", "4174", "--strictPort", "--bypass-lock"], { detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, BASE: "/Gameshow/" } });
    procs.push(p);
    const t = setTimeout(() => rej(new Error("vite preview did not start")), 30000);
    const on = (d) => { if (String(d).includes("4174")) { clearTimeout(t); res(); } };
    p.stdout.on("data", on); p.stderr.on("data", on);
  });
  const APP = "http://127.0.0.1:4174/Gameshow/";
  const browser = await chromium.launch();
  const fits = async (page, what) => {
    const r = await page.evaluate(() => ({
      x: document.documentElement.scrollWidth > innerWidth + 1, y: document.documentElement.scrollHeight > innerHeight + 1, w: innerWidth, h: innerHeight,
      cut: [...document.querySelectorAll(".gl-market .gl-card, .gl-act button")].some((c) => { const b = c.getBoundingClientRect(); return b.bottom > innerHeight + 1 || b.right > innerWidth + 1; }),
    }));
    check(!r.x && !r.y && !r.cut, `${what} (${r.w}x${r.h}) fits${r.x ? " — scrolls sideways" : ""}${r.y ? " — page scrolls" : ""}${r.cut ? " — cut off" : ""}`);
  };

  for (const [who, opts] of [["laptop", { viewport: { width: 1280, height: 720 } }], ["iPad Mini landscape", devices["iPad Mini landscape"]]]) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
    page.on("console", (m) => m.type() === "error" && !/favicon|Failed to load resource/.test(m.text()) && errors.push(`${who}: ${m.text()}`));
    page.on("dialog", (d) => d.accept());
    await page.goto(APP);
    await page.getByRole("button", { name: /Glint/ }).click();
    await page.getByRole("radio", { name: /One screen/ }).click();
    await page.getByRole("button", { name: "Set up the players" }).click();
    await page.waitForSelector(".gl-setup-form");
    const inputs = page.locator(".gl-setup-row input");
    await inputs.nth(0).fill("Parth");
    await inputs.nth(1).fill("parth");
    check(await page.getByRole("button", { name: /Start game/ }).isDisabled(), `${who}: two players with the same name can't start`);
    await inputs.nth(1).fill("Riya");
    await page.getByRole("button", { name: "+ Add a player" }).click();
    await page.locator(".gl-setup-row input").nth(2).fill("Arjun");
    await page.locator(".gl-settings summary").click();
    check(await page.locator(".gl-settings-body").isVisible(), `${who}: game settings open (expansions go here)`);
    await page.screenshot({ path: `${OUT}${who}-1-setup.png` });
    await page.getByRole("button", { name: "Start game · 3 players" }).click();
    await page.waitForSelector(".gl-market");
    check(true, `${who}: the game starts on one screen`);
    await fits(page, `${who} table`);

    // play: the tray always belongs to whoever's turn it is
    let turns = 0, buys = 0, reloaded = false, trayOk = true, undoChecked = false;
    while (turns < 400 && !(await page.locator(".gl-results").count())) {
      const turn = (await page.locator(".gl-turn").textContent()).trim();
      const name = turn.replace(/'s turn$/, "");
      const tray = (await page.locator(".gl-mine .tag").first().textContent()).trim();
      if (/'s turn$/.test(turn) && !tray.startsWith(`${name}'s gems`)) trayOk = false;
      if (await page.locator(".gl-give").count()) {
        if (!undoChecked) {
          await page.locator('.gl-give .gl-give-pick:enabled').first().click();
          const picked = await page.locator(".gl-give-gem.on").count();
          await page.locator('.gl-give button[aria-label^="Keep a"]:enabled').first().click();
          check(picked === 1 && !(await page.locator(".gl-give-gem.on").count()), `${who}: a gem picked to give back can be unpicked`);
          undoChecked = true;
        }
        while (!(await page.getByRole("button", { name: "Give back and end turn" }).count())) await page.locator('.gl-give button[aria-label^="Give back"]:enabled').first().click();
        await page.getByRole("button", { name: "Give back and end turn" }).click();
      } else if (await page.locator(".gl-patron-pick").count()) {
        await page.locator(".gl-patron-pick button").first().click();
      } else {
        const can = page.locator(".gl-market .gl-card.can, .gl-mine-held .gl-card.can");
        const bank = page.locator(".gl-bank-gem:enabled");
        if (await can.count()) {
          await can.first().click();
          await page.getByRole("button", { name: "Open this stall" }).click();
          buys++;
        } else if (await bank.count()) {
          const n = Math.min(3, await bank.count());
          for (let i = 0; i < n; i++) await bank.nth(i).click();
          if (await page.getByRole("button", { name: "Take gems" }).isDisabled()) { await page.getByRole("button", { name: "Clear" }).click(); await bank.first().click(); await bank.first().click(); }
          await page.getByRole("button", { name: "Take gems" }).click();
        } else if (await page.getByRole("button", { name: "Pass" }).count()) {
          await page.getByRole("button", { name: "Pass" }).click();
        } else {
          await page.locator(".gl-card.deck:enabled").first().click();
          await page.getByRole("button", { name: "Hold one", exact: true }).click();
        }
      }
      const err = await page.locator(".gl [role=alert]").count();
      if (err) { check(false, `${who}: ${await page.locator(".gl [role=alert]").first().textContent()}`); break; }
      turns++;
      if (turns === 15 && !reloaded) {
        reloaded = true;
        const before = await page.locator(".gl-bank").textContent();
        await page.reload();
        await page.waitForSelector(".gl-market", { timeout: 15000 });
        check((await page.locator(".gl-bank").textContent()) === before, `${who}: a reload mid-game carries on where it was`);
      }
      if (turns === 25) await page.screenshot({ path: `${OUT}${who}-2-midgame.png` });
    }
    check(trayOk, `${who}: the tray always showed the player whose turn it was`);
    check(await page.locator(".gl-results").count() === 1, `${who}: a full game ends (${turns} moves, ${buys} stalls opened)`);
    await page.screenshot({ path: `${OUT}${who}-3-results.png` });
    await page.getByRole("button", { name: "Play again" }).click();
    await page.waitForSelector(".gl-setup-form");
    const names = await page.locator(".gl-setup-row input").evaluateAll((els) => els.map((e) => e.value));
    check(names.sort().join() === "Arjun,Parth,Riya", `${who}: Play again goes back to setup with the same names`);
    await page.getByRole("button", { name: "Back to games" }).click();
    await page.waitForSelector(".game-card");
    check(true, `${who}: back to the game picker`);
    await ctx.close();
  }
  await browser.close();
} catch (e) {
  console.error(e);
  failures++;
} finally {
  procs.forEach((p) => { try { process.kill(-p.pid, "SIGKILL"); } catch { p.kill(); } });
}
if (errors.length) { console.log("\nConsole errors:\n- " + errors.join("\n- ")); failures++; }
console.log(failures ? `\n${failures} problem(s)` : "\nAll one-screen checks passed");
process.exit(failures ? 1 : 0);
