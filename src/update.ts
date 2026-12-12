// Keeps every device on the latest version without anyone reloading by hand.
// Each build has a version id; the live site publishes it in version.json.
// When a device is behind, it clears its offline copy and reloads at a safe
// moment: the room, seat, answers and votes all come back after the reload.
import { create } from "zustand";

export const APP_VERSION = __APP_VERSION__;

export const useUpdate = create<{ pending: string | null; updating: boolean }>(() => ({ pending: null, updating: false }));

/** Set by the app: is now a good moment to reload? */
let safeNow: () => boolean = () => true;
export function setUpdateGate(fn: () => boolean) { safeNow = fn; }

const TRIED_KEY = "offscript.updateTried";

async function latestVersion(): Promise<string | null> {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j?.version === "string" ? j.version : null;
  } catch {
    return null;
  }
}

export async function checkForUpdate() {
  if (import.meta.env.DEV) return;
  const latest = await latestVersion();
  if (!latest || latest === APP_VERSION) return;
  // Don't loop if a reload just tried this version and the old one came back (CDN still caching).
  try {
    const tried = JSON.parse(sessionStorage.getItem(TRIED_KEY) ?? "null");
    if (tried?.v === latest && Date.now() - tried.at < 5 * 60 * 1000) return;
  } catch { /* storage blocked */ }
  useUpdate.setState({ pending: latest });
  tryUpdate();
}

/** Apply a pending update if this is a safe moment. Called again whenever the game moves on. */
export function tryUpdate() {
  const { pending, updating } = useUpdate.getState();
  if (!pending || updating || !safeNow()) return;
  void applyUpdate(pending);
}

async function applyUpdate(version: string) {
  useUpdate.setState({ updating: true });
  try { sessionStorage.setItem(TRIED_KEY, JSON.stringify({ v: version, at: Date.now() })); } catch { /* ignore */ }
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) ?? [];
    await Promise.all(regs.map((r) => r.unregister()));
    if ("caches" in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
  } catch { /* nothing cached */ }
  // A fresh URL so no cached copy of the page is used; keep any ?room= so a joining phone keeps its code.
  const url = new URL(location.href);
  url.searchParams.set("v", version);
  setTimeout(() => location.replace(url.toString()), 700);
}

/** A phone hears the laptop's version with every message. */
export function noteLaptopVersion(v?: string) {
  if (v && v !== APP_VERSION && !useUpdate.getState().pending) void checkForUpdate();
}

export function startUpdateChecks() {
  // Tidy the address bar after an update reload.
  const url = new URL(location.href);
  if (url.searchParams.has("v")) { url.searchParams.delete("v"); history.replaceState(null, "", url.toString()); }
  void checkForUpdate();
  setInterval(() => void checkForUpdate(), 2 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void checkForUpdate(); });
  window.addEventListener("online", () => void checkForUpdate());
}
