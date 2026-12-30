// A player's phone: connects to the host laptop for the room code, through
// the relay when one is configured, otherwise directly (WebRTC via PeerJS).
import { create } from "zustand";
import type { Ack, HostAction, PlayerState, Request, ToPhone } from "../../shared/types";
import { makeCode } from "../../shared/room";
import { peerIdFor } from "../../shared/types";
import type { Move } from "../../shared/glint/game";
import type { GlintHostAction } from "../../shared/glint/types";
import type { TasteHostAction, TasteMove } from "../../shared/taste/types";
import { newPeer, type Peer } from "./peer";
import { dialRelay, relayEnabled, type PhoneLink } from "./relay";

export interface Seat { code: string; playerId: string; token: string; server?: boolean }
const SEAT_KEY = "offscript.seat";

export const loadSeat = (): Seat | null => { try { return JSON.parse(localStorage.getItem(SEAT_KEY) ?? "null"); } catch { return null; } };
const saveSeat = (s: Seat) => localStorage.setItem(SEAT_KEY, JSON.stringify(s));
const clearSeat = () => localStorage.removeItem(SEAT_KEY);

interface PhoneStore {
  state: PlayerState | null;
  connected: boolean;
  resuming: boolean;
  message: string | null;
  hostGone: boolean; // the relay answers but the host's device doesn't
}
export const usePhone = create<PhoneStore>(() => ({ state: null, connected: false, resuming: !!loadSeat(), message: null, hostGone: false }));

let peer: Peer | null = null;
let conn: PhoneLink | null = null;
let code: string | null = null;
let seq = 0;
/** lost: the answer never came, which says nothing about what the host decided. */
type Reply = Ack<Record<string, unknown>> & { lost?: true };
const pending = new Map<number, (r: Reply) => void>();
let retryTimer: ReturnType<typeof setTimeout> | null = null;

function getPeer(): Promise<Peer> {
  if (peer && !peer.destroyed && peer.open) return Promise.resolve(peer);
  peer?.destroy();
  const p = newPeer();
  peer = p;
  p.on("disconnected", () => { if (!p.destroyed && peer === p) setTimeout(() => !p.destroyed && p.reconnect(), 1000); });
  return new Promise((res, rej) => {
    const t = setTimeout(() => { p.destroy(); rej(new Error("broker")); }, 10000);
    p.once("open", () => { clearTimeout(t); res(p); });
    p.once("error", () => { clearTimeout(t); p.destroy(); rej(new Error("broker")); });
  });
}

/**
 * Open a data connection to the room's laptop. Fails with:
 * "broker" (can't reach the connection service), "no-room" (no laptop has that
 * code) or "direct" (found the laptop but the network blocked the direct link).
 */
async function connectTo(roomCode: string, attempts = 2): Promise<void> {
  if (conn?.open && code === roomCode) return;
  conn?.close();
  if (code !== roomCode) hostSyncs = false;
  code = roomCode;
  for (let i = 1; ; i++) {
    try { return await connectOnce(roomCode); }
    catch (e) {
      const kind = (e as Error).message;
      if (kind === "no-room" || kind === "full" || i >= attempts) throw e;
      if (kind === "broker") { peer?.destroy(); peer = null; }
    }
  }
}

async function connectOnce(roomCode: string): Promise<void> {
  adopt(relayEnabled ? await dialRelay(roomCode) : await dialDirect(roomCode));
}

/** Use this link from now on. */
function adopt(link: PhoneLink) {
  conn = link;
  local = false;
  rev = 0;
  dueBy = nextSync = 0;
  silent = false;
  link.onData((d) => { if (conn === link) handle(d as ToPhone); });
  link.onClose(() => lost(link));
  watch();
}

// ---- noticing a dead or stale connection (the host's half is shared/sync.ts)
let rev = 0;            // the last update seen on this link
let dueBy = 0;          // when the host's answer is due; 0 = not waiting for one
let nextSync = 0;
let hostSyncs = false;  // this host has answered before (one still on an older version never does)
let lastTick = 0;
let watching = false;
let silent = false;     // the last link was dropped for not answering

function sync(within: number) {
  dueBy = Date.now() + within;
  conn?.send({ t: "sync", rev });
}

function tick() {
  const now = Date.now();
  if (now - lastTick > 5000) dueBy = nextSync = 0; // this page was asleep: ask afresh before judging
  lastTick = now;
  if (local || !conn?.open) return;
  if (dueBy) { if (now > dueBy && hostSyncs) drop(conn); }
  else if (now >= nextSync) sync(6000);
}

/** Back from another app, or on a new network: find out at once if the link still works. */
function wake() {
  if (local || document.visibilityState !== "visible") return;
  if (conn?.open) sync(3000);
  else if (loadSeat()) { tries = 0; scheduleResume(50); }
}

function watch() {
  if (watching) return;
  watching = true;
  lastTick = Date.now();
  setInterval(tick, 1000);
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", wake);
}

/** Give up on a link without waiting for the browser to notice it's dead. */
function drop(link: PhoneLink) {
  silent = true;
  link.close();
  lost(link);
}

/** Direct WebRTC link to the laptop, used when no relay is configured. */
async function dialDirect(roomCode: string): Promise<PhoneLink> {
  const p = await getPeer();
  return new Promise<PhoneLink>((resolve, reject) => {
    const c = p.connect(peerIdFor(roomCode), { reliable: true, serialization: "json" });
    let settled = false;
    const fail = (why: string) => { if (settled) return; settled = true; cleanup(); c.close(); reject(new Error(why)); };
    // Slow mobile networks can take a while to find a route.
    const timer = setTimeout(() => fail("direct"), 15000);
    const onErr = (e: Error & { type?: string }) => {
      if (e.type === "peer-unavailable") fail("no-room");
      else if (["network", "server-error", "socket-error", "socket-closed"].includes(e.type ?? "")) fail("broker");
    };
    const cleanup = () => { clearTimeout(timer); p.off("error", onErr); };
    p.on("error", onErr);
    // Fail fast when the browser gives up on every route to the laptop.
    c.on("iceStateChanged", (state) => { if (state === "failed") fail("direct"); });
    c.on("open", () => {
      if (settled) return;
      settled = true;
      cleanup();
      let closeCb = () => {};
      let closed = false;
      const gone = () => { if (!closed) { closed = true; closeCb(); } };
      c.on("close", gone);
      c.on("error", gone);
      resolve({
        get open() { return c.open; },
        send: (m) => { if (c.open) c.send(m); },
        close: () => c.close(),
        onData: (cb) => c.on("data", cb),
        onClose: (cb) => { closeCb = cb; },
      });
    });
  });
}

function handle(m: ToPhone) {
  if (!m || typeof m !== "object") return;
  if (m.t === "res") { pending.get(m.id)?.(m.res); pending.delete(m.id); }
  else if (m.t === "sync") { hostSyncs = true; dueBy = 0; nextSync = Date.now() + 4000; }
  else if (m.t === "state") {
    if (m.rev) rev = m.rev;
    usePhone.setState({ state: m.state, resuming: false, connected: true, hostGone: false });
  }
  else if (m.t === "ended" || m.t === "kicked") leave(m.reason);
}

let local = false;

/**
 * Online rooms: the device that hosts also plays. Its seat talks to the room
 * in the same browser tab, through this link instead of the network.
 */
export function attachLocal(roomCode: string, link: PhoneLink) {
  conn?.close();
  local = true;
  conn = link;
  code = roomCode;
  usePhone.setState({ connected: true });
  link.onData((d) => handle(d as ToPhone));
}

/** Join (or rejoin after a reload) the hosting device's own seat. */
export async function joinLocal(roomCode: string, name: string): Promise<Ack> {
  const seat = loadSeat();
  if (seat && seat.code === roomCode) {
    const r = await request({ type: "resume", playerId: seat.playerId, token: seat.token });
    if (r.ok) return r;
  }
  return join(roomCode, name);
}

function lost(c: PhoneLink) {
  if (conn !== c || local) return;
  conn = null;
  usePhone.setState({ connected: false });
  for (const [id, cb] of pending) { cb({ ok: false, lost: true, error: "Lost the connection." }); pending.delete(id); }
  if (loadSeat()) scheduleResume();
}

function request(req: Request): Promise<Reply> {
  return new Promise((resolve) => {
    if (!conn?.open) return resolve({ ok: false, lost: true, error: "Not connected to the host." });
    const id = ++seq;
    const t = setTimeout(() => { pending.delete(id); resolve({ ok: false, lost: true, error: "The host didn't answer. Try again." }); }, 8000);
    pending.set(id, (r) => { clearTimeout(t); resolve(r); });
    conn.send({ t: "req", id, req });
    if (!local && (!dueBy || dueBy > Date.now() + 4000)) sync(4000); // someone is waiting: notice a dead link sooner
  });
}

function friendly(e: unknown): string {
  switch ((e as Error)?.message) {
    case "no-room": return "No room with that code. Check the code on the TV.";
    case "full": return "Room is full (20 players).";
    case "broker": return "This phone can't reach the game's connection service. Check it's online (try Wi-Fi), then try again.";
    case "direct": return "Found the room, but couldn't link to the laptop on this network. Try switching between Wi-Fi and mobile data, then try again.";
    default: return "Couldn't reach the host. Check that you're online and the code is right.";
  }
}

// ---------------------------------------------------------------- public API
export async function peek(roomCode: string): Promise<Ack<{ openNames: string[] }>> {
  try { await connectTo(roomCode); } catch (e) { return { ok: false, error: friendly(e) }; }
  return request({ type: "peek" }) as Promise<Ack<{ openNames: string[] }>>;
}

export async function join(roomCode: string, name: string): Promise<Ack> {
  try { await connectTo(roomCode); } catch (e) { return { ok: false, error: friendly(e) }; }
  const r = await request({ type: "join", name });
  if (r.ok) saveSeat({ code: roomCode, playerId: String(r.playerId), token: String(r.token), server: conn?.server });
  return r;
}

/** Opens an online room on the relay and takes its first seat, which makes this player the host. */
export async function createRoom(game: string, name: string): Promise<Ack> {
  for (let i = 0; i < 6; i++) {
    const c = makeCode();
    let link: PhoneLink;
    try { link = await dialRelay(c, game); }
    catch (e) {
      if ((e as Error).message === "taken") continue; // someone is using that code: try another
      return { ok: false, error: "Can't reach the game server. Check that you're online, then try again." };
    }
    conn?.close();
    code = c;
    hostSyncs = false;
    adopt(link);
    const r = await join(c, name);
    if (!r.ok) leave();
    return r;
  }
  return { ok: false, error: "Couldn't find a free room code. Try again." };
}
/** Off Script online: the host's buttons, in a room the relay runs. */
export function hostRequest(action: HostAction): Promise<Ack> { return request({ type: "host", action }); }
/** Close a room the relay runs, for everyone. */
export function closeServerRoom() { conn?.send({ t: "req", id: ++seq, req: { type: "close" } }); leave(); }

export function lock(roundId: string, answer?: string) { return request({ type: "lock", roundId, ...(answer !== undefined ? { answer } : {}) }); }
export function vote(roundId: string, target: string) { return request({ type: "vote", roundId, target }); }
/** Glint: a move on your turn. */
export function glintMove(move: Move) { return request({ type: "glint", move }); }
/** Glint: the host's buttons (start, play again, end, skip a turn, remove a seat). */
export function glintHost(action: GlintHostAction) { return request({ type: "glintHost", action }); }

/** Poor Taste: play an answer, or judge. */
export function tasteMove(move: TasteMove) { return request({ type: "taste", move }); }
/** Poor Taste: the host's buttons (settings, start, skip a round, free a seat). */
export function tasteHost(action: TasteHostAction) { return request({ type: "tasteHost", action }); }

export function leave(message?: string) {
  clearSeat();
  local = false;
  if (retryTimer) clearTimeout(retryTimer);
  conn?.close();
  conn = null;
  usePhone.setState({ state: null, resuming: false, connected: false, hostGone: false, message: message ?? null });
}

export const setMessage = (message: string | null) => usePhone.setState({ message });

let resuming = false;
async function resume() {
  const seat = loadSeat();
  if (!seat || resuming) return;
  resuming = true;
  try {
    await connectTo(seat.code);
    const link = conn;
    const r = await request({ type: "resume", playerId: seat.playerId, token: seat.token });
    if (loadSeat()?.token !== seat.token) return; // left, or joined elsewhere, meanwhile
    if (r.ok) tries = 0;
    else if (!r.lost) leave(r.error); // the host said no: the seat is gone
    else {
      // No answer: keep the seat and dial again.
      if (link && conn === link) drop(link);
      else scheduleResume();
      if (silent && !seat.server) usePhone.setState({ hostGone: true }); // the relay just picked up, so it's the host that isn't there
    }
  } catch (e) {
    // The relay runs this room and says it isn't there: it was closed, or nobody used it for hours.
    if (seat.server && (e as Error)?.message === "no-room") return leave("That room has closed.");
    // Host laptop not reachable yet (reloading, asleep): keep trying quietly.
    if ((e as Error)?.message === "no-room" && !usePhone.getState().state) usePhone.setState({ resuming: true });
    usePhone.setState({ hostGone: (e as Error)?.message === "no-room" });
    scheduleResume();
  } finally {
    resuming = false;
  }
}

let tries = 0;
/** Try again soon, then less often: 0.3s, 1s, 2s, then every 3s. */
function scheduleResume(ms = [300, 1000, 2000][tries++] ?? 3000) {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(resume, ms);
}

/** Called once on load: return to a saved seat. */
export function initPhone() {
  watch();
  if (loadSeat()) resume();
}
