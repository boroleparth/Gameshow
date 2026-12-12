// What this device remembers so a reload or a locked phone returns to the same seat.
export type Session =
  | { role: "host"; code: string; hostToken: string }
  | { role: "player"; code: string; playerId: string; token: string };

const KEY = "offscript.session";

export function loadSession(): Session | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { return null; }
}
export function saveSession(s: Session) { localStorage.setItem(KEY, JSON.stringify(s)); }
export function clearSession() { localStorage.removeItem(KEY); }

// Answers never leave the phone: they are kept here, per room and round.
const answerKey = (code: string, roundId: string) => `offscript.answer.${code}.${roundId}`;
export function loadAnswer(code: string, roundId: string): string {
  return localStorage.getItem(answerKey(code, roundId)) ?? "";
}
export function saveAnswer(code: string, roundId: string, text: string) {
  try {
    // Keep only this room's latest few answers.
    for (const k of Object.keys(localStorage)) if (k.startsWith("offscript.answer.") && !k.startsWith(`offscript.answer.${code}.`)) localStorage.removeItem(k);
    localStorage.setItem(answerKey(code, roundId), text);
  } catch { /* storage full or blocked: answer stays in memory */ }
}

const HOST_NAME = "offscript.hostName";
export const loadHostName = () => localStorage.getItem(HOST_NAME) ?? "";
export const saveHostName = (n: string) => localStorage.setItem(HOST_NAME, n);

const SETTINGS = "offscript.settings";
export function loadSettings() {
  try { return JSON.parse(localStorage.getItem(SETTINGS) ?? "null") ?? undefined; } catch { return undefined; }
}
export const saveSettings = (s: unknown) => localStorage.setItem(SETTINGS, JSON.stringify(s));
