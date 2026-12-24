// Checks that open devices move to a new version by themselves, at safe moments.
//   npm run test:update
// Builds version A, starts a game, builds version B while it runs, and checks
// that nothing reloads mid-question, phones update once they're locked in,
// and the TV updates at Show imposter with the same room and code.
import { spawn, execSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = await import("playwright").catch(() => require("playwright"));
const env = { ...process.env, BASE: "/Gameshow/", VITE_PEER_HOST: "127.0.0.1", VITE_PEER_PORT: "9000", VITE_PEER_SECURE: "false" };
const build = (sha) => execSync("npx vite build --outDir dist-test --emptyOutDir", { env: { ...env, GITHUB_SHA: sha }, stdio: "ignore" });
const procs = [];
// npx starts the server as a child of its own: stop the whole group, or the port stays taken.
const stop = (p) => { try { process.kill(-p.pid); } catch { /* gone */ } };
const start = (args, ready) => new Promise((res, rej) => {
  const p = spawn("npx", args, { env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  procs.push(p);
  const t = setTimeout(() => rej(new Error(args.join(" ") + " did not start")), 20000);
  const on = (d) => String(d).includes(ready) && (clearTimeout(t), res(p));
  p.stdout.on("data", on); p.stderr.on("data", on);
});
let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); if (!ok) failures++; };
const URL = "http://127.0.0.1:4173/Gameshow/";
const scriptOf = (page) => page.evaluate(() => document.querySelector("script[type=module]")?.src ?? "");
const poke = (page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

try {
  build("aaaaaaa");
  await start(["peerjs", "--port", "9000", "--host", "127.0.0.1"], "Started PeerServer");
  let preview = await start(["vite", "preview", "--outDir", "dist-test", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], "4173");
  const browser = await chromium.launch({ args: ["--disable-features=WebRtcHideLocalIpsWithMdns"] });
  const tv = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
  tv.on("dialog", (d) => d.accept());
  await tv.goto(URL);
  await tv.locator("button.game-card").first().click(); // Off Script
  await tv.getByRole("radio", { name: /One TV/ }).click();
  await tv.getByRole("button", { name: "Host on this screen" }).click();
  await tv.waitForSelector(".tv-code");
  await tv.waitForFunction(() => !document.querySelector(".tv-status"), null, { timeout: 20000 });
  const code = (await tv.textContent(".tv-code")).trim();
  const phones = [];
  for (let i = 0; i < 6; i++) {
    const p = await (await browser.newContext({ viewport: { width: 844, height: 390 } })).newPage();
    await p.goto(`${URL}?room=${code}`);
    await p.waitForFunction(() => !/Finding/.test(document.querySelector("#code-help")?.textContent ?? ""), null, { timeout: 20000 });
    await p.fill('input[autocomplete="nickname"]', `P${i + 1}`);
    await p.getByRole("button", { name: "Join", exact: true }).click();
    await p.waitForSelector(".waiting h1", { timeout: 20000 });
    phones.push(p);
  }
  const oldScript = await scriptOf(tv);
  await tv.keyboard.press("Space");
  for (const p of phones) await p.waitForSelector("textarea", { timeout: 15000 });

  // Publish version B while the round is open.
  build("bbbbbbb");
  stop(preview);
  await new Promise((r) => setTimeout(r, 500));
  preview = await start(["vite", "preview", "--outDir", "dist-test", "--host", "127.0.0.1", "--port", "4173", "--strictPort"], "4173");
  for (const p of [tv, ...phones]) await poke(p);
  await tv.waitForTimeout(4000);
  check((await scriptOf(tv)) === oldScript, "TV does not reload mid-question");
  check(await phones[0].isVisible("textarea"), "a phone that's still typing does not reload");

  // Lock everyone in: phones are now safe, so they update.
  for (const [i, p] of phones.entries()) {
    await p.fill("textarea", `answer ${i}`);
    await p.getByRole("button", { name: "Lock in" }).click();
  }
  await tv.waitForTimeout(500);
  for (const p of phones) await poke(p);
  let updated = 0;
  for (const p of phones) {
    try { await p.waitForFunction((old) => document.querySelector("script[type=module]")?.src !== old, oldScript, { timeout: 30000 }); updated++; } catch { /* counted */ }
  }
  check(updated === phones.length, `locked-in phones updated themselves (${updated} of ${phones.length})`);
  let back = 0;
  for (const p of phones) if (await p.waitForSelector(".answer-fit", { timeout: 30000 }).catch(() => null)) back++;
  check(back === phones.length, `updated phones are back on their answer screen (${back} of ${phones.length})`);

  await tv.waitForSelector("text=Reveal", { timeout: 20000 });
  await tv.keyboard.press("Space"); // reveal: still unsafe
  await poke(tv); await tv.waitForTimeout(3000);
  check((await scriptOf(tv)) === oldScript, "TV does not reload during Reveal");
  await tv.keyboard.press("Space"); // show imposter: safe
  await tv.waitForFunction((old) => document.querySelector("script[type=module]")?.src !== old, oldScript, { timeout: 30000 });
  await tv.waitForSelector(".tv-votes", { timeout: 30000 });
  check(true, "TV updated itself at Show imposter");
  check((await tv.textContent("body")).includes(code), `TV kept the same room (${code}) after updating`);
  await browser.close();
} catch (e) {
  console.error(e); failures++;
} finally {
  procs.forEach(stop);
}
console.log(failures ? `\n${failures} problem(s)` : "\nAll update checks passed");
process.exit(failures ? 1 : 0);
