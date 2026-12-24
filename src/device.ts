// Device helpers: install prompt, fullscreen + landscape lock, wake lock.
import { useEffect, useSyncExternalStore } from "react";

// ---- Android install prompt
interface BeforeInstallPromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e as BeforeInstallPromptEvent; notify(); });
window.addEventListener("appinstalled", () => { deferred = null; notify(); });

export function useInstallPrompt() {
  const available = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => !!deferred);
  return {
    available,
    install: async () => {
      if (!deferred) return;
      await deferred.prompt();
      await deferred.userChoice.catch(() => null);
      deferred = null;
      notify();
    },
  };
}

export const isStandalone = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;

export const isIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const isTouch = () => matchMedia("(pointer: coarse)").matches;

/** For games that also play upright: hides the "turn your phone" screen and lets the device turn freely. */
export function useAnyOrientation(on = true) {
  useEffect(() => {
    if (!on) return;
    document.body.classList.add("any-orientation");
    (async () => { try { await (screen.orientation as any)?.lock?.("any"); } catch { /* unsupported */ } })();
    return () => document.body.classList.remove("any-orientation");
  }, [on]);
}

/** On phones in a browser tab, go fullscreen and try to lock landscape. Failures are ignored. */
export async function goFullscreenLandscape() {
  if (!isTouch() || isStandalone()) {
    try { await (screen.orientation as any)?.lock?.("landscape"); } catch { /* unsupported */ }
    return;
  }
  try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: "hide" }); } catch { /* unsupported */ }
  try { await (screen.orientation as any)?.lock?.("landscape"); } catch { /* unsupported */ }
}

// ---- Screen Wake Lock: on while a question or answer is showing
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      try {
        const l = await navigator.wakeLock.request("screen");
        if (cancelled) l.release(); else lock = l;
      } catch { /* denied or unsupported */ }
    };
    const onVis = () => { if (document.visibilityState === "visible") acquire(); };
    acquire();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVis);
      lock?.release().catch(() => {});
    };
  }, [active]);
}
