// Runs the room on the host laptop. Phones connect to it directly.
import { create } from "zustand";
import type { DataConnection } from "peerjs";
import type { HostAction, HostView, QuestionBank, Settings } from "../../shared/types";
import { peerIdFor } from "../../shared/types";
import { Room, makeCode, type RoomSnapshot } from "../../shared/room";
import { HostEngine } from "../../shared/engine";
import bankJson from "../../shared/questions.json";
import { newPeer, type Peer } from "./peer";

const bank = (bankJson as QuestionBank).pairs;
const ROOM_KEY = "offscript.hostRoom";
const SETTINGS_KEY = "offscript.settings";

export type HostStatus = "starting" | "ready" | "reconnecting" | "offline";

interface HostStore {
  view: HostView | null;
  status: HostStatus;
  error: string | null;
}
export const useHost = create<HostStore>(() => ({ view: null, status: "starting", error: null }));

let engine: HostEngine | null = null;
let peer: Peer | null = null;
let linkSeq = 0;

export const hasSavedRoom = () => !!localStorage.getItem(ROOM_KEY);
export const savedSettings = (): Partial<Settings> | undefined => {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null") ?? undefined; } catch { return undefined; }
};

function save(snap: RoomSnapshot) {
  try {
    localStorage.setItem(ROOM_KEY, JSON.stringify(snap));
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(snap.settings));
  } catch { /* storage blocked */ }
}

/** Open a new room, or bring back the saved one after a reload. */
export function startHost(resume: boolean) {
  if (engine) return;
  let room: Room;
  const saved = resume ? localStorage.getItem(ROOM_KEY) : null;
  if (saved) {
    try { room = Room.restore(JSON.parse(saved), bank); } catch { room = new Room(makeCode(), bank, savedSettings()); }
  } else {
    room = new Room(makeCode(), bank, savedSettings());
  }
  engine = new HostEngine(room, bank, (view, snap) => { useHost.setState({ view }); save(snap); });
  useHost.setState({ view: engine.view(), status: "starting", error: null });
  save(room.snapshot());
  register(!!saved, 0);
}

function register(restoring: boolean, attempt: number) {
  const e = engine!;
  peer?.destroy();
  const p = newPeer(peerIdFor(e.room.code));
  peer = p;

  p.on("open", () => useHost.setState({ status: "ready", error: null }));
  p.on("connection", (conn) => wire(conn));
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
        engine = new HostEngine(new Room(makeCode(), bank, e.room.settings), bank, (view, snap) => { useHost.setState({ view }); save(snap); });
        useHost.setState({ view: engine.view() });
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

function wire(conn: DataConnection) {
  const e = engine;
  if (!e) return conn.close();
  const id = `l${++linkSeq}`;
  const link = { id, send: (m: unknown) => { if (conn.open) conn.send(m); }, close: () => conn.close() };
  let opened = false;
  const onOpen = () => { if (!opened) { opened = true; e.open(link); } };
  conn.on("open", onOpen);
  if (conn.open) onOpen();
  conn.on("data", (d) => engine === e && e.message(id, d));
  const gone = () => engine === e && e.closed(id);
  conn.on("close", gone);
  conn.on("error", gone);
}

export function hostAction(a: HostAction) {
  if (!engine) return { ok: false as const, error: "No room open." };
  return engine.action(a);
}

/** Close the room for everyone and forget it on this laptop. */
export function closeRoom() {
  engine?.shutdown("The host closed the room.");
  engine = null;
  setTimeout(() => { peer?.destroy(); peer = null; }, 300);
  localStorage.removeItem(ROOM_KEY);
  useHost.setState({ view: null, status: "starting", error: null });
}

// Let phones know when the laptop tab goes away.
window.addEventListener("pagehide", () => { /* keep the room: a reload restores it */ });
