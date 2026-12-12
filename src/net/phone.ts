// A player's phone: connects straight to the host laptop for the room code.
import { create } from "zustand";
import type { DataConnection } from "peerjs";
import type { Ack, PlayerState, Request, ToPhone } from "../../shared/types";
import { peerIdFor } from "../../shared/types";
import { newPeer, type Peer } from "./peer";

export interface Seat { code: string; playerId: string; token: string }
const SEAT_KEY = "offscript.seat";

export const loadSeat = (): Seat | null => { try { return JSON.parse(localStorage.getItem(SEAT_KEY) ?? "null"); } catch { return null; } };
const saveSeat = (s: Seat) => localStorage.setItem(SEAT_KEY, JSON.stringify(s));
const clearSeat = () => localStorage.removeItem(SEAT_KEY);

interface PhoneStore {
  state: PlayerState | null;
  connected: boolean;
  resuming: boolean;
  message: string | null;
}
export const usePhone = create<PhoneStore>(() => ({ state: null, connected: false, resuming: !!loadSeat(), message: null }));

let peer: Peer | null = null;
let conn: DataConnection | null = null;
let code: string | null = null;
let seq = 0;
const pending = new Map<number, (r: Ack<Record<string, unknown>>) => void>();
let retryTimer: ReturnType<typeof setTimeout> | null = null;

function getPeer(): Promise<Peer> {
  if (peer && !peer.destroyed && peer.open) return Promise.resolve(peer);
  if (peer && !peer.destroyed && !peer.disconnected) {
    const p = peer;
    return new Promise((res, rej) => { p.once("open", () => res(p)); p.once("error", rej); });
  }
  peer?.destroy();
  const p = newPeer();
  peer = p;
  p.on("disconnected", () => { if (!p.destroyed) setTimeout(() => !p.destroyed && p.reconnect(), 1000); });
  return new Promise((res, rej) => {
    p.once("open", () => res(p));
    p.once("error", (e) => rej(e));
  });
}

/** Open a data connection to the room's laptop. */
async function connectTo(roomCode: string): Promise<void> {
  if (conn?.open && code === roomCode) return;
  conn?.close();
  code = roomCode;
  const p = await getPeer();
  await new Promise<void>((resolve, reject) => {
    const c = p.connect(peerIdFor(roomCode), { reliable: true, serialization: "json" });
    const timer = setTimeout(() => { cleanup(); c.close(); reject(new Error("timeout")); }, 12000);
    const onErr = (e: Error & { type?: string }) => {
      if (e.type === "peer-unavailable") { cleanup(); reject(new Error("no-room")); }
    };
    const cleanup = () => { clearTimeout(timer); p.off("error", onErr); };
    p.on("error", onErr);
    c.on("open", () => {
      cleanup();
      conn = c;
      usePhone.setState({ connected: true });
      c.on("data", (d) => handle(d as ToPhone));
      c.on("close", () => lost(c));
      c.on("error", () => lost(c));
      resolve();
    });
  });
}

function handle(m: ToPhone) {
  if (!m || typeof m !== "object") return;
  if (m.t === "res") { pending.get(m.id)?.(m.res); pending.delete(m.id); }
  else if (m.t === "state") usePhone.setState({ state: m.state, resuming: false });
  else if (m.t === "ended" || m.t === "kicked") leave(m.reason);
}

function lost(c: DataConnection) {
  if (conn !== c) return;
  conn = null;
  usePhone.setState({ connected: false });
  for (const [id, cb] of pending) { cb({ ok: false, error: "Lost the connection." }); pending.delete(id); }
  if (loadSeat()) scheduleResume(1500);
}

function request(req: Request): Promise<Ack<Record<string, unknown>>> {
  return new Promise((resolve) => {
    if (!conn?.open) return resolve({ ok: false, error: "Not connected to the host." });
    const id = ++seq;
    const t = setTimeout(() => { pending.delete(id); resolve({ ok: false, error: "The host didn't answer. Try again." }); }, 8000);
    pending.set(id, (r) => { clearTimeout(t); resolve(r); });
    conn.send({ t: "req", id, req });
  });
}

const friendly = (e: unknown) =>
  (e as Error)?.message === "no-room" ? "No room with that code. Check the code on the TV."
    : "Couldn't reach the host. Check that you're online and the code is right.";

// ---------------------------------------------------------------- public API
export async function peek(roomCode: string): Promise<Ack<{ openNames: string[] }>> {
  try { await connectTo(roomCode); } catch (e) { return { ok: false, error: friendly(e) }; }
  return request({ type: "peek" }) as Promise<Ack<{ openNames: string[] }>>;
}

export async function join(roomCode: string, name: string): Promise<Ack> {
  try { await connectTo(roomCode); } catch (e) { return { ok: false, error: friendly(e) }; }
  const r = await request({ type: "join", name });
  if (r.ok) saveSeat({ code: roomCode, playerId: String(r.playerId), token: String(r.token) });
  return r;
}

export function lock(roundId: string) { return request({ type: "lock", roundId }); }

export function leave(message?: string) {
  clearSeat();
  if (retryTimer) clearTimeout(retryTimer);
  conn?.close();
  conn = null;
  usePhone.setState({ state: null, resuming: false, connected: false, message: message ?? null });
}

export const setMessage = (message: string | null) => usePhone.setState({ message });

let resuming = false;
async function resume() {
  const seat = loadSeat();
  if (!seat || resuming) return;
  resuming = true;
  try {
    await connectTo(seat.code);
    const r = await request({ type: "resume", playerId: seat.playerId, token: seat.token });
    if (!r.ok) leave(r.error);
  } catch (e) {
    // Host laptop not reachable yet (reloading, asleep): keep trying quietly.
    if ((e as Error)?.message === "no-room" && !usePhone.getState().state) usePhone.setState({ resuming: true });
    scheduleResume(3000);
  } finally {
    resuming = false;
  }
}

function scheduleResume(ms: number) {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(resume, ms);
}

/** Called once on load: return to a saved seat. */
export function initPhone() {
  if (loadSeat()) resume();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && loadSeat() && !conn?.open) scheduleResume(100);
  });
  window.addEventListener("online", () => { if (loadSeat() && !conn?.open) scheduleResume(100); });
}
