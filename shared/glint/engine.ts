// The host device's side of a Glint room: turns messages from players into
// moves and sends each player their own view. Same transport as Off Script.
import type { Ack, ToHost } from "../types";
import type { Link } from "../engine";
import { GameError } from "../room";
import { GlintRoom, type GlintSnapshot } from "./game";

interface Bound { link: Link; playerId: string | null }

export class GlintEngine {
  private links = new Map<string, Bound>();

  constructor(public room: GlintRoom, private onChange: (snapshot: GlintSnapshot) => void, private appVersion?: string) {}

  open(link: Link, playerId: string | null = null) {
    this.links.set(link.id, { link, playerId });
    if (playerId) this.refreshConnected();
  }

  seatOf(linkId: string) { return this.links.get(linkId)?.playerId ?? null; }

  closed(linkId: string) {
    const b = this.links.get(linkId);
    this.links.delete(linkId);
    if (b?.playerId) { this.refreshConnected(); this.broadcast(); }
  }

  message(linkId: string, raw: unknown) {
    const b = this.links.get(linkId);
    const msg = raw as ToHost;
    if (!b || !msg || msg.t !== "req" || typeof msg.id !== "number" || !msg.req) return;
    const reply = (res: Ack<Record<string, unknown>>) => b.link.send({ t: "res", id: msg.id, res });
    const room = this.room;
    try {
      const r = msg.req;
      switch (r.type) {
        case "peek":
          // Once the game is on, the names of seats with no device, so players can tap theirs to rejoin.
          return reply({ ok: true, openNames: room.phase === "lobby" ? [] : room.players.filter((p) => !p.connected).map((p) => p.name) });
        case "join": {
          const p = room.join(String(r.name ?? ""));
          this.bind(b, p.id);
          reply({ ok: true, playerId: p.id, token: p.token! });
          break;
        }
        case "resume": {
          const p = room.player(String(r.playerId));
          if (!p || !p.token || p.token !== r.token) throw new GameError("Your seat is gone. Join again with the room code.");
          this.bind(b, p.id);
          reply({ ok: true });
          break;
        }
        case "glint":
          if (!b.playerId) throw new GameError("Join the room first.");
          room.move(b.playerId, r.move);
          reply({ ok: true });
          break;
        case "glintHost":
          if (!b.playerId || b.playerId !== room.hostId) throw new GameError("Only the host can do that.");
          this.hostAction(r.action);
          reply({ ok: true });
          break;
        case "leave":
          if (b.playerId && room.phase === "lobby" && b.playerId !== room.hostId) { try { room.remove(b.playerId); } catch { /* gone */ } }
          b.playerId = null;
          this.refreshConnected();
          reply({ ok: true });
          break;
        default:
          throw new GameError("That isn't part of this game. Reload the page.");
      }
      this.broadcast();
    } catch (e) {
      reply({ ok: false, error: e instanceof GameError ? e.message : "Something went wrong. Try again." });
      if (!(e instanceof GameError)) console.error(e);
    }
  }

  private hostAction(a: { type: string; playerId?: string }) {
    const room = this.room;
    switch (a.type) {
      case "start": room.start(); break;
      case "newGame": room.newGame(); break;
      case "end": room.end(); break;
      case "skipTurn": room.skipTurn(); break;
      case "remove":
        room.remove(String(a.playerId));
        for (const b of this.links.values()) if (b.playerId === a.playerId) { b.playerId = null; b.link.send({ t: "kicked", reason: "The host removed you from the table." }); }
        break;
      case "release": {
        // A phone died or froze: free the seat so its player can rejoin by name on another device.
        const p = room.player(String(a.playerId));
        if (!p || p.id === room.hostId) throw new GameError("Pick another player's seat.");
        for (const b of this.links.values()) if (b.playerId === p.id) { b.playerId = null; b.link.send({ t: "kicked", reason: "The host freed your seat. Join again with the room code and your name." }); }
        p.token = null;
        this.refreshConnected();
        break;
      }
      default: throw new GameError("Unknown action.");
    }
  }

  /** One device per seat: a newer link takes the seat from an older one. */
  private bind(b: Bound, playerId: string) {
    for (const other of this.links.values()) {
      if (other !== b && other.playerId === playerId) {
        other.playerId = null;
        other.link.send({ t: "kicked", reason: "Your seat was opened on another device." });
      }
    }
    b.playerId = playerId;
    this.refreshConnected();
  }

  private refreshConnected() {
    const live = new Set([...this.links.values()].map((b) => b.playerId).filter(Boolean));
    for (const p of this.room.players) p.connected = live.has(p.id);
  }

  shutdown(reason: string) {
    for (const b of this.links.values()) { b.link.send({ t: "ended", reason }); b.link.close(); }
    this.links.clear();
  }

  broadcast() {
    for (const b of this.links.values()) {
      if (!b.playerId) continue;
      const p = this.room.player(b.playerId);
      if (!p) continue;
      b.link.send({ t: "state", state: { code: this.room.code, playerId: p.id, sound: false, me: { kind: "lobby", name: p.name }, v: this.appVersion, glint: this.room.view(p.id) } });
    }
    this.onChange(this.room.snapshot());
  }
}
