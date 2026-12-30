// The host laptop's side of the network: turns phone messages into game
// actions and sends each phone only its own view. Transport-agnostic, so it
// runs the same over PeerJS in the browser and over fake links in tests.
import type { Ack, HostAction, HostView, Pair, ToHost, ToPhone } from "./types";
import { GameError, Room, type RoomSnapshot } from "./room";

export interface Link {
  id: string;
  send(msg: ToPhone): void;
  close(): void;
}

interface Bound { link: Link; playerId: string | null }

export class HostEngine {
  private links = new Map<string, Bound>();
  room: Room;

  constructor(
    room: Room,
    private bank: Pair[],
    private onChange: (view: HostView, snapshot: RoomSnapshot) => void,
    private appVersion?: string,
  ) {
    this.room = room;
  }

  view(): HostView { return this.room.hostView(this.bank.length); }

  // ---------------------------------------------------------------- links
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
    try {
      const r = msg.req;
      switch (r.type) {
        case "peek":
          return reply({ ok: true, openNames: this.room.openNames() });
        case "join": {
          const p = this.room.join(String(r.name ?? ""));
          this.bind(b, p.id);
          reply({ ok: true, playerId: p.id, token: p.token! });
          break;
        }
        case "resume": {
          const p = this.room.player(String(r.playerId));
          if (!p || !p.token || p.token !== r.token) throw new GameError("Your seat is gone. Join again with the room code.");
          this.bind(b, p.id);
          reply({ ok: true });
          break;
        }
        case "lock":
          if (!b.playerId) throw new GameError("Join the room first.");
          this.room.lock(b.playerId, String(r.roundId), r.answer);
          reply({ ok: true });
          break;
        case "vote":
          if (!b.playerId) throw new GameError("Join the room first.");
          this.room.vote(b.playerId, String(r.roundId), String(r.target));
          reply({ ok: true });
          break;
        case "host": {
          if (!b.playerId || b.playerId !== this.room.hostId) throw new GameError("Only the host can do that.");
          const res = this.action(r.action); // sends everyone the new state itself
          return reply(res);
        }
        case "leave":
          if (b.playerId) { try { this.room.kick(b.playerId); } catch { /* gone */ } }
          b.playerId = null;
          reply({ ok: true });
          break;
        default:
          throw new GameError("Unknown request.");
      }
      this.broadcast();
    } catch (e) {
      reply({ ok: false, error: e instanceof GameError ? e.message : "Something went wrong. Try again." });
      if (!(e instanceof GameError)) console.error(e);
    }
  }

  /** One phone per seat: a newer link takes the seat from an older one. */
  private bind(b: Bound, playerId: string) {
    for (const other of this.links.values()) {
      if (other !== b && other.playerId === playerId) {
        other.playerId = null;
        other.link.send({ t: "kicked", reason: "Your seat was opened on another phone." });
      }
    }
    b.playerId = playerId;
    this.refreshConnected();
  }

  private refreshConnected() {
    const live = new Set([...this.links.values()].map((b) => b.playerId).filter(Boolean));
    for (const p of this.room.players) p.connected = live.has(p.id);
  }

  private unbindPlayer(playerId: string, reason: string) {
    for (const b of this.links.values()) {
      if (b.playerId === playerId) {
        b.playerId = null;
        b.link.send({ t: "kicked", reason });
      }
    }
  }

  // ---------------------------------------------------------------- host actions
  action(a: HostAction): Ack {
    try {
      const room = this.room;
      switch (a.type) {
        case "addName": room.addName(a.name); break;
        case "rename": room.rename(a.playerId, a.name); break;
        case "remove": room.remove(a.playerId); this.unbindPlayer(a.playerId, "The host removed you from the room."); break;
        case "kick": room.kick(a.playerId); this.unbindPlayer(a.playerId, "The host signed this phone out of your seat."); break;
        case "settings": room.updateSettings(a.settings); break;
        case "start": room.start(); break;
        case "skip": room.skip(); break;
        case "forceReveal": room.reveal(true); break;
        case "reveal": room.reveal(false); break;
        case "showImposter": room.showImposter(); break;
        case "next": room.next(); break;
        case "end": room.end(); break;
        case "newGame": room.newGame(); break;
        case "resetScores": room.resetScores(); break;
        default: throw new GameError("Unknown action.");
      }
      this.refreshConnected();
      this.broadcast();
      return { ok: true };
    } catch (e) {
      if (!(e instanceof GameError)) console.error(e);
      return { ok: false, error: e instanceof GameError ? e.message : "Something went wrong." };
    }
  }

  /** Close the room: tell every phone, drop every link. */
  shutdown(reason: string) {
    for (const b of this.links.values()) {
      b.link.send({ t: "ended", reason });
      b.link.close();
    }
    this.links.clear();
  }

  /**
   * Send every phone its own view, one message each in the same pass, so all
   * phones get their question together. Then refresh the TV and save.
   */
  broadcast() {
    const sound = this.room.settings.sound;
    const table = this.room.mode === "online" ? this.room.tableView() : undefined;
    for (const b of this.links.values()) {
      if (!b.playerId) continue;
      const me = this.room.playerView(b.playerId);
      if (me) b.link.send({ t: "state", state: { code: this.room.code, playerId: b.playerId, sound, me, v: this.appVersion, ...(table ? { table } : {}), ...(table && b.playerId === this.room.hostId ? { host: this.view() } : {}) } });
    }
    this.onChange(this.view(), this.room.snapshot());
  }
}
