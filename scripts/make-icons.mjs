// Renders the PWA icons from public/favicon.svg using the preinstalled Chromium.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const svg = readFileSync(new URL("../public/favicon.svg", import.meta.url), "utf8");
// Maskable: full-bleed background, artwork inside the 80% safe zone.
const maskable = svg.replace('rx="112"', 'rx="0"').replace('translate(256 256)', 'translate(256 256) scale(0.78)');
const jobs = [
  ["icon-192.png", 192, svg],
  ["icon-512.png", 512, svg],
  ["icon-maskable-512.png", 512, maskable],
  ["apple-touch-icon.png", 180, maskable], // iOS rounds corners itself
];
// Uses a project install of playwright if present, else a global one.
const { chromium } = await import("playwright").catch(() => createRequire(import.meta.url)("playwright"));
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, src] of jobs) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${src}`);
  await page.screenshot({ path: new URL(`../public/${name}`, import.meta.url).pathname, omitBackground: true });
}
await browser.close();
console.log("Icons written to public/");
