// An online room run by the relay instead of anyone's browser, so the game
// carries on whoever's phone locks, reloads or drops out. The rules are the
// same engines the browser uses; this adds saving, and who the host is.
import type { Pair, QuestionBank, ToHost } from "./types";
import { HostEngine, type Link } from "./engine";
import { Room, type RoomSnapshot } from "./room";
import { HostSync } from "./sync";
import { GlintEngine } from "./glint/engine";
import { GlintRoom, type GlintSnapshot } from "./glint/game";
import { TasteEngine } from "./taste/engine";
import { TasteRoom, type TasteSnapshot } from "./taste/game";
import bankJson from "./questions.json";

export const ONLINE_GAMES = ["offscript", "glint", "taste"] as const;
export type OnlineGameId = (typeof ONLINE_GAMES)[number];

/** How long the host can be away before someone else gets the host's buttons. */
export const HOST_AWAY_MS = 45_000;

/** Everything needed to bring a room back after the relay restarts. */
export interface SavedOnline { game: OnlineGameId; owner: string | null; room: RoomSnapshot | GlintSnapshot | TasteSnapshot }

const bank = (bankJson as QuestionBank).pairs as Pair[];

export class OnlineRoom {
  private engine: HostEngine | GlintEngine | TasteEngine;
  private sync: HostSync;
  private owner: string | null;               // who made the room: the host whenever they're here
  private ownerGoneAt: number | null = null;
  closed = false;

  constructor(code: string, private game: OnlineGameId, private save: (s: SavedOnline) => void, saved?: SavedOnline, private now: () => number = Date.now) {
    const room = saved?.room;
    const changed = () => this.store();
    if (game === "glint") this.engine = new GlintEngine(room ? GlintRoom.restore(room as GlintSnapshot) : new GlintRoom(code), changed);
    else if (game === "taste") this.engine = new TasteEngine(room ? TasteRoom.restore(room as TasteSnapshot) : new TasteRoom(code), changed);
    else this.engine = new HostEngine(room ? Room.restore(room as RoomSnapshot, bank) : new Room(code, bank, undefined, "online"), bank, changed);
    this.owner = saved?.owner ?? null;
    this.sync = new HostSync(this.engine, now);
    this.store();
  }

  private store() { this.save({ game: this.game, owner: this.owner, room: this.engine.room.snapshot() }); }

  /** A device connects. After a restart, seat says which player this link already belonged to. */
  open(link: Link, seat: string | null = null) { this.sync.open(link, seat); }

  /** Which player a link belongs to. */
  seatOf(linkId: string) { return this.engine.seatOf(linkId); }

  /** After a restart, once every link is open again: make sure they all have the current state. */
  resync() { this.engine.broadcast(); }

  message(linkId: string, raw: unknown) {
    const m = raw as Partial<Extract<ToHost, { t: "req" }>> | null;
    if (m?.t === "req" && m.req?.type === "close") {
      if (this.seatOf(linkId) && this.seatOf(linkId) === this.engine.room.hostId) {
        this.closed = true;
        this.engine.shutdown("The host closed the room.");
      }
      return;
    }
    this.sync.message(linkId, raw);
    this.sync.sweep();
    if (!this.owner && this.seatOf(linkId)) {
      this.owner = this.engine.room.hostId = this.seatOf(linkId);
      this.engine.broadcast();
    }
    this.settleHost();
  }

  closedLink(linkId: string) { this.sync.closed(linkId); this.settleHost(); }

  /** The game shouldn't wait on a host who's gone: after a while the next player here gets the buttons, until the host is back. */
  private settleHost() {
    const room = this.engine.room;
    const here = (id: string | null) => !!id && room.players.some((p) => p.id === id && p.connected);
    if (!this.owner) return;
    let host = room.hostId;
    if (here(this.owner)) { this.ownerGoneAt = null; host = this.owner; }
    else {
      this.ownerGoneAt ??= this.now();
      if (!here(host) && this.now() - this.ownerGoneAt >= HOST_AWAY_MS) host = room.players.find((p) => p.connected)?.id ?? host;
    }
    if (host !== room.hostId) { room.hostId = host; this.engine.broadcast(); }
  }
}
