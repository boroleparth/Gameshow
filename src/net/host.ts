// Runs the room on the host laptop. Phones connect to it directly.
import { create } from "zustand";
import type { DataConnection } from "peerjs";
import type { Ack, HostAction, HostView, PlayMode, QuestionBank, Settings } from "../../shared/types";
import { peerIdFor } from "../../shared/types";
import { Room, makeCode, newId, type RoomSnapshot } from "../../shared/room";
import { HostEngine } from "../../shared/engine";
import { HostSync } from "../../shared/sync";
import bankJson from "../../shared/questions.json";
import { newPeer, type Peer } from "./peer";
import { RelayHost, relayEnabled } from "./relay";
import { attachLocal, closeServerRoom, hostRequest, joinLocal, leave as leaveSeat } from "./phone";
import { GlintRoom, type GlintSnapshot } from "../../shared/glint/game";
import { GlintEngine } from "../../shared/glint/engine";
import { TasteRoom, type TasteSnapshot } from "../../shared/taste/game";
import { TasteEngine } from "../../shared/taste/engine";

const bank = (bankJson as QuestionBank).pairs;
const ROOM_KEY = "offscript.hostRoom";
const SETTINGS_KEY = "offscript.settings";
const HOST_NAME_KEY = "offscript.hostName";

export type HostStatus = "starting" | "ready" | "reconnecting" | "offline";

/** Which game this device is hosting. */
export type HostedGame = "offscript" | "glint" | "taste";

interface HostStore {
  game: HostedGame;
  view: HostView | null; // Off Script only: the other games' host controls live in their own views
  status: HostStatus;
  error: string | null;
}
export const useHost = create<HostStore>(() => ({ game: "offscript", view: null, status: "starting", error: null }));

type AnyEngine = HostEngine | GlintEngine | TasteEngine;
type AnySnapshot = (RoomSnapshot & { game?: undefined }) | GlintSnapshot | TasteSnapshot;
let engine: AnyEngine | null = null;
/** Off Script's host view. The other games have none. */
const viewOf = (e: AnyEngine) => (e instanceof HostEngine ? e.view() : null);
const gameOf = (s: { game?: string } | null): HostedGame => (s?.game === "glint" || s?.game === "taste" ? s.game : "offscript");
let peer: Peer | null = null;
let relay: RelayHost | null = null;
let linkSeq = 0;
let sync: HostSync | null = null;
/** One per engine: re-registering keeps the links it already knows. */
const syncFor = (e: AnyEngine) => (sync = sync?.engine === e ? sync : new HostSync(e));
setInterval(() => sync?.sweep(), 10_000);

const ROOM_AT_KEY = "offscript.hostRoomAt";
const RESUME_FOR = 3 * 60 * 60 * 1000;

export const hasSavedRoom = () => !!localStorage.getItem(ROOM_KEY);

/** The room this laptop last hosted, if it never closed it. */
export function savedRoomInfo(): { code: string; game: HostedGame; mode: PlayMode; phase: string; at: number } | null {
  try {
    const s = JSON.parse(localStorage.getItem(ROOM_KEY) ?? "null");
    if (!s?.code) return null;
    return { code: s.code, game: gameOf(s), mode: s.mode ?? "tv", phase: s.phase ?? "lobby", at: Number(localStorage.getItem(ROOM_AT_KEY) ?? 0) };
  } catch { return null; }
}

/** A reload mid-game takes the room straight back; anything else starts at the game picker. */
export function shouldAutoResume() {
  const s = savedRoomInfo();
  return !!s && s.phase !== "lobby" && Date.now() - s.at < RESUME_FOR;
}

/** Drop a saved room this laptop isn't running any more. */
export function forgetSavedRoom() {
  localStorage.removeItem(ROOM_KEY);
  localStorage.removeItem(ROOM_AT_KEY);
  leaveSeat();
}
export const savedSettings = (): Partial<Settings> | undefined => {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null") ?? undefined; } catch { return undefined; }
};

/** Remember the host's choices for their next room. */
function saveSettings(s: Partial<Settings>) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...savedSettings(), ...s })); } catch { /* storage blocked */ }
}

function save(snap: RoomSnapshot | GlintSnapshot | TasteSnapshot) {
  try {
    localStorage.setItem(ROOM_KEY, JSON.stringify(snap));
    localStorage.setItem(ROOM_AT_KEY, String(Date.now()));
    if ("settings" in snap && !("game" in snap)) localStorage.setItem(SETTINGS_KEY, JSON.stringify(snap.settings));
  } catch { /* storage blocked */ }
}

/**
 * Open a new room, or bring back the saved one after a reload. An online room
 * also seats the host as a player on this device, under hostName.
 */
export function startHost(resume: boolean, opts: { mode?: PlayMode; hostName?: string; game?: HostedGame } = {}) {
  if (engine) return;
  const saved = resume ? localStorage.getItem(ROOM_KEY) : null;
  let snap: AnySnapshot | null = null;
  try { snap = saved ? JSON.parse(saved) : null; } catch { snap = null; }
  const game: HostedGame = snap ? gameOf(snap) : opts.game ?? "offscript";
  if (opts.hostName) localStorage.setItem(HOST_NAME_KEY, opts.hostName);
  if (game === "glint") {
    let room: GlintRoom;
    try { room = snap?.game === "glint" ? GlintRoom.restore(snap) : new GlintRoom(makeCode()); } catch { room = new GlintRoom(makeCode()); }
    engine = newGlintEngine(room);
  } else if (game === "taste") {
    let room: TasteRoom;
    try { room = snap?.game === "taste" ? TasteRoom.restore(snap) : new TasteRoom(makeCode()); } catch { room = new TasteRoom(makeCode()); }
    engine = newTasteEngine(room);
  } else {
    const fresh = () => new Room(makeCode(), bank, savedSettings(), opts.mode ?? "tv");
    let room: Room;
    try { room = snap && !snap.game ? Room.restore(snap as RoomSnapshot, bank) : fresh(); } catch { room = fresh(); }
    engine = newEngine(room);
  }
  const e = engine;
  useHost.setState({ game, view: viewOf(e), status: "starting", error: null });
  save(e.room.snapshot());
  if (relayEnabled) registerRelay(!!saved);
  else register(!!saved, 0);
  if (e.room.mode === "online") seatHost();
}

/** Online rooms: the host plays on this device, through an in-tab link to the room. */
function seatHost() {
  const e = engine!;
  let toPhone: (d: unknown) => void = () => {};
  // Copy each message, as the network would, and deliver it after the current step.
  e.open({ id: "local", send: (m) => { const c = JSON.parse(JSON.stringify(m)); queueMicrotask(() => toPhone(c)); }, close: () => {} });
  attachLocal(e.room.code, {
    open: true,
    send: (m) => { const c = JSON.parse(JSON.stringify(m)); queueMicrotask(() => engine === e && e.message("local", c)); },
    close: () => {},
    onData: (cb) => { toPhone = cb; },
    onClose: () => {},
  });
  const name = localStorage.getItem(HOST_NAME_KEY) ?? "Host";
  joinLocal(e.room.code, name).then((r) => {
    if (engine !== e) return;
    if (!r.ok) return useHost.setState({ error: r.error });
    const me = e.room.players.find((p) => p.token && p.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (me && e.room.hostId !== me.id) { e.room.hostId = me.id; e.broadcast(); }
  });
}

/** A secret that proves to the relay this is the same laptop after a reload. */
function hostKey(): string {
  let k = localStorage.getItem("offscript.hostKey");
  if (!k) { k = newId(32); localStorage.setItem("offscript.hostKey", k); }
  return k;
}

const newEngine = (room: Room) =>
  new HostEngine(room, bank, (view, snap) => { useHost.setState({ view }); save(snap); }, __APP_VERSION__);
const newGlintEngine = (room: GlintRoom) => new GlintEngine(room, (snap) => save(snap), __APP_VERSION__);
const newTasteEngine = (room: TasteRoom) => new TasteEngine(room, (snap) => save(snap), __APP_VERSION__);

/** The same game, under a fresh code: used when another device already has this one. */
function freshEngine(e: AnyEngine): AnyEngine {
  if (e instanceof GlintEngine) return newGlintEngine(new GlintRoom(makeCode()));
  if (e instanceof TasteEngine) return newTasteEngine(new TasteRoom(makeCode()));
  return newEngine(new Room(makeCode(), bank, e.room.settings, e.room.mode));
}

/** Attach the room to the relay (Cloudflare). */
function registerRelay(restoring: boolean) {
  const e = engine!;
  const s = syncFor(e);
  relay?.stop();
  relay = new RelayHost(e.room.code, hostKey(), {
    open: (link) => engine === e && s.open(link),
    message: (id, data) => engine === e && s.message(id, data),
    closed: (id) => engine === e && s.closed(id),
    status: (s) => useHost.setState({ status: s, error: s === "offline" ? "Can't reach the game relay. Check the laptop's internet." : null }),
    taken: () => {
      if (engine !== e) return;
      if (!restoring && e.room.phase === "lobby" && e.room.players.length === 0) {
        // Code in use by another laptop: pick a fresh one.
        const next = freshEngine(e);
        engine = next;
        if (next.room.mode === "online") seatHost();
        useHost.setState({ view: viewOf(next) });
        save(engine.room.snapshot());
        return registerRelay(false);
      }
      useHost.setState({ status: "offline", error: "This room was taken over by another laptop." });
    },
    replaced: () => useHost.setState({ status: "offline", error: "This room is open in another tab or window. Close this one." }),
  });
}

function register(restoring: boolean, attempt: number) {
  const e = engine!;
  const s = syncFor(e);
  peer?.destroy();
  const p = newPeer(peerIdFor(e.room.code));
  peer = p;

  p.on("open", () => useHost.setState({ status: "ready", error: null }));
  p.on("connection", (conn) => (engine === e ? wire(conn, s) : conn.close()));
  p.on("disconnected", () => {
    if (p.destroyed || peer !== p) return;
    useHost.setState({ status: "reconnecting" });
    setTimeout(() => { if (!p.destroyed && peer === p) p.reconnect(); }, 1000);
  });
  p.on("error", (err: Error & { type?: string }) => {
    if (peer !== p) return;
    if (err.type === "unavailable-id") {
      if (!restoring && e.room.phase === "lobby" && e.room.players.length === 0) {
        // Code taken by another room somewhere: pick a fresh one.
        const next = freshEngine(e);
        engine = next;
        if (next.room.mode === "online") seatHost();
        useHost.setState({ view: viewOf(next) });
        return register(false, 0);
      }
      // After a reload the old registration lingers for a bit: keep trying.
      useHost.setState({ status: "reconnecting" });
      return void setTimeout(() => peer === p && register(true, attempt + 1), Math.min(2000 + attempt * 1000, 8000));
    }
    if (["network", "server-error", "socket-error", "socket-closed"].includes(err.type ?? "")) {
      useHost.setState({ status: "offline", error: "Can't reach the connection service. Check the laptop's internet." });
      return void setTimeout(() => peer === p && register(restoring, attempt + 1), 4000);
    }
    if (err.type === "browser-incompatible") useHost.setState({ status: "offline", error: "This browser can't host. Use Chrome, Edge, Firefox or Safari." });
  });
}

function wire(conn: DataConnection, s: HostSync) {
  const id = `l${++linkSeq}`;
  const link = { id, send: (m: unknown) => { if (conn.open) conn.send(m); }, close: () => conn.close() };
  let opened = false;
  const onOpen = () => { if (!opened) { opened = true; s.open(link); } };
  conn.on("open", onOpen);
  if (conn.open) onOpen();
  conn.on("data", (d) => sync === s && s.message(id, d));
  const gone = () => sync === s && s.closed(id);
  conn.on("close", gone);
  conn.on("error", gone);
}

/** The host's buttons in an online Off Script room, wherever the room runs. */
export async function roomAction(a: HostAction): Promise<Ack> {
  if (engine) return hostAction(a);
  const r = await hostRequest(a);
  if (r.ok && a.type === "settings") saveSettings(a.settings);
  return r;
}

export function hostAction(a: HostAction): Ack {
  if (!(engine instanceof HostEngine)) return { ok: false as const, error: "No room open." };
  return engine.action(a);
}

/** Close the room for everyone and forget it on this laptop. */
export function closeRoom() {
  if (!engine) return closeServerRoom();
  engine?.shutdown("The host closed the room.");
  engine = null;
  sync = null;
  setTimeout(() => { peer?.destroy(); peer = null; relay?.stop(); relay = null; }, 300);
  localStorage.removeItem(ROOM_KEY);
  leaveSeat();
  useHost.setState({ game: "offscript", view: null, status: "starting", error: null });
}

