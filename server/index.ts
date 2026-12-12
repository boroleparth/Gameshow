import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import express from "express";
import { Server, type Socket } from "socket.io";
import type { ClientToServer, ServerToClient, QuestionBank, HostAction, Ack } from "../shared/types.js";
import { GameError, Room, makeCode } from "./room.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bank: QuestionBank = JSON.parse(readFileSync(path.join(ROOT, "shared/questions.json"), "utf8"));

const PORT = Number(process.env.PORT) || 3001;
const ROOM_IDLE_MS = 2 * 60 * 60 * 1000;   // rooms expire after 2 hours idle
const HOST_GRACE_MS = 10 * 60 * 1000;      // host may be gone this long
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);

const app = express();
app.get("/healthz", (_req, res) => { res.json({ ok: true, rooms: rooms.size }); });

const dist = path.join(ROOT, "dist");
if (existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: "1h" }));
  app.get(/.*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const http = createServer(app);
const io = new Server<ClientToServer, ServerToClient>(http, {
  cors: ALLOWED_ORIGINS.length ? { origin: ALLOWED_ORIGINS } : undefined,
  connectionStateRecovery: undefined,
});

const rooms = new Map<string, Room>();

/** Which room and seat each socket holds. */
interface Seat { code: string; host: boolean; playerId: string | null }
const seats = new Map<string, Seat>();

type S = Socket<ClientToServer, ServerToClient>;

function fail(cb: (r: { ok: false; error: string }) => void, e: unknown) {
  if (e instanceof GameError) cb({ ok: false, error: e.message });
  else { console.error(e); cb({ ok: false, error: "Something went wrong. Try again." }); }
}

/**
 * Send every device in the room its own view. Each phone gets one message
 * with only its own question, sent in the same tick, so they arrive together.
 */
function broadcast(room: Room) {
  const hostView = room.hostView(bank.pairs.length);
  const sound = room.settings.sound;
  const host = room.hostPlayer;
  if (room.hostSocketId) {
    io.to(room.hostSocketId).emit("state", {
      code: room.code, playerId: host.id, sound,
      host: hostView,
      me: room.playerView(host.id),
    });
  }
  for (const p of room.players) {
    if (p.isHost || !p.socketId) continue;
    io.to(p.socketId).emit("state", { code: room.code, playerId: p.id, sound, host: null, me: room.playerView(p.id) });
  }
}

function seatOf(socket: S) {
  const seat = seats.get(socket.id);
  const room = seat && rooms.get(seat.code);
  if (!seat || !room) throw new GameError("You're not in a room. Rejoin with the code.");
  return { seat, room };
}

function release(socket: S) {
  const seat = seats.get(socket.id);
  if (!seat) return;
  seats.delete(socket.id);
  const room = rooms.get(seat.code);
  if (!room) return;
  if (seat.host && room.hostSocketId === socket.id) {
    room.hostSocketId = null;
    room.hostDisconnectedAt = Date.now();
  } else if (seat.playerId) {
    const p = room.player(seat.playerId);
    if (p && p.socketId === socket.id) p.socketId = null;
  }
  broadcast(room);
}

function closeRoom(room: Room, reason: string) {
  rooms.delete(room.code);
  const ids = [room.hostSocketId, ...room.players.map((p) => p.socketId)].filter(Boolean) as string[];
  for (const id of new Set(ids)) {
    io.to(id).emit("ended", { reason });
    seats.delete(id);
  }
}

function runHostAction(room: Room, a: HostAction) {
  switch (a.type) {
    case "addName": room.addName(a.name); break;
    case "rename": room.rename(a.playerId, a.name); break;
    case "remove": {
      const p = room.remove(a.playerId);
      if (p.socketId) { io.to(p.socketId).emit("kicked", { reason: "The host removed you from the room." }); seats.delete(p.socketId); }
      break;
    }
    case "kick": {
      const old = room.player(a.playerId)?.socketId;
      room.kick(a.playerId);
      if (old) { io.to(old).emit("kicked", { reason: "The host signed this phone out of your seat." }); seats.delete(old); }
      break;
    }
    case "settings": room.updateSettings(a.settings); break;
    case "start": room.start(); break;
    case "skip": room.skip(); break;
    case "forceReveal": room.reveal(true); break;
    case "reveal": room.reveal(false); break;
    case "showImposter": room.showImposter(); break;
    case "next": room.next(); break;
    case "end": room.end(); break;
    case "newGame": room.newGame(); break;
    case "closeRoom": closeRoom(room, "The host closed the room."); return false;
    default: throw new GameError("Unknown action.");
  }
  return true;
}

io.on("connection", (socket: S) => {
  socket.on("room:create", (p, cb) => {
    try {
      release(socket);
      const code = makeCode((c) => rooms.has(c));
      const room = new Room(code, String(p?.hostName ?? ""), bank.pairs, p?.settings);
      room.hostSocketId = socket.id;
      rooms.set(code, room);
      seats.set(socket.id, { code, host: true, playerId: room.hostPlayer.id });
      cb({ ok: true, code, hostToken: room.hostToken });
      broadcast(room);
    } catch (e) { fail(cb, e); }
  });

  socket.on("host:resume", (p, cb) => {
    try {
      const room = rooms.get(String(p?.code ?? "").toUpperCase());
      if (!room || room.hostToken !== p.hostToken) throw new GameError("That room has ended.");
      release(socket);
      if (room.hostSocketId && room.hostSocketId !== socket.id) {
        io.to(room.hostSocketId).emit("kicked", { reason: "This room was opened as host on another tab or device." });
        seats.delete(room.hostSocketId);
      }
      room.hostSocketId = socket.id;
      room.hostDisconnectedAt = null;
      room.touch();
      seats.set(socket.id, { code: room.code, host: true, playerId: room.hostPlayer.id });
      cb({ ok: true });
      broadcast(room);
    } catch (e) { fail(cb, e); }
  });

  socket.on("room:peek", (p, cb) => {
    const room = rooms.get(String(p?.code ?? "").toUpperCase());
    if (!room) return cb({ ok: false, error: "No room with that code. Check the code on the host's phone." });
    cb({ ok: true, openNames: room.openNames() });
  });

  socket.on("player:join", (p, cb) => {
    try {
      const room = rooms.get(String(p?.code ?? "").toUpperCase());
      if (!room) throw new GameError("No room with that code. Check the code on the host's phone.");
      const player = room.join(p.name);
      release(socket);
      player.socketId = socket.id;
      room.touch();
      seats.set(socket.id, { code: room.code, host: false, playerId: player.id });
      cb({ ok: true, playerId: player.id, token: player.token! });
      broadcast(room);
    } catch (e) { fail(cb, e); }
  });

  socket.on("player:resume", (p, cb) => {
    try {
      const room = rooms.get(String(p?.code ?? "").toUpperCase());
      const player = room?.player(String(p?.playerId));
      if (!room || !player || player.isHost || !player.token || player.token !== p.token)
        throw new GameError("Your seat is gone. Join again with the room code.");
      release(socket);
      if (player.socketId && player.socketId !== socket.id) seats.delete(player.socketId);
      player.socketId = socket.id;
      room.touch();
      seats.set(socket.id, { code: room.code, host: false, playerId: player.id });
      cb({ ok: true });
      broadcast(room);
    } catch (e) { fail(cb, e); }
  });

  socket.on("player:lock", (p, cb) => {
    try {
      const { seat, room } = seatOf(socket);
      if (!seat.playerId) throw new GameError("You're not playing.");
      room.lock(seat.playerId, String(p?.roundId));
      room.touch();
      cb({ ok: true });
      broadcast(room);
    } catch (e) { fail(cb, e); }
  });

  socket.on("player:leave", () => {
    const seat = seats.get(socket.id);
    const room = seat && rooms.get(seat.code);
    if (seat && room && !seat.host && seat.playerId) {
      try { room.kick(seat.playerId); } catch { /* already gone */ }
      seats.delete(socket.id);
      broadcast(room);
    }
  });

  socket.on("host:action", (a, cb) => {
    try {
      const { seat, room } = seatOf(socket);
      if (!seat.host || room.hostSocketId !== socket.id) throw new GameError("Only the host can do that.");
      room.touch();
      const keep = runHostAction(room, a);
      cb({ ok: true });
      if (keep) broadcast(room);
    } catch (e) { fail(cb, e); }
  });

  socket.on("disconnect", () => release(socket));
});

// Expire idle rooms and rooms whose host never came back.
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (now - room.lastActive > ROOM_IDLE_MS) closeRoom(room, "The room expired after 2 hours without play.");
    else if (room.hostDisconnectedAt && now - room.hostDisconnectedAt > HOST_GRACE_MS) closeRoom(room, "The host left, so the room has ended.");
  }
}, 30_000).unref();

http.listen(PORT, () => {
  console.log(`Off Script server on http://localhost:${PORT} (${bank.pairs.length} question pairs)`);
});
