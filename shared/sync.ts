// Keeps every player's screen in step with the host. A connection can die
// without either side being told (a phone changing networks, a screen locking),
// which leaves the player looking at an old turn. So each phone checks in every
// few seconds with the number of the last update it saw; the host answers, and
// sends the current state again if the phone missed one.
import type { Link } from "./engine";
import type { ToPhone } from "./types";

/** A phone that used to check in and hasn't for this long is gone. Background tabs may only check in once a minute. */
export const SILENT_MS = 90_000;

interface Engine {
  open(link: Link, playerId?: string | null): void;
  message(linkId: string, raw: unknown): void;
  closed(linkId: string): void;
  broadcast(): void;
}
interface Tracked { link: Link; sent: number; settled: number; heardAt: number | null }

/** Sits between the network and a game's engine, whichever game it is. */
export class HostSync {
  private links = new Map<string, Tracked>();

  constructor(readonly engine: Engine, private now: () => number = Date.now) {}

  open(link: Link, playerId: string | null = null) {
    const t: Tracked = { link, sent: 0, settled: 0, heardAt: null };
    this.links.set(link.id, t);
    this.engine.open({ id: link.id, close: () => link.close(), send: (m) => link.send(m.t === "state" ? { ...m, rev: ++t.sent } : m) }, playerId);
  }

  message(id: string, raw: unknown) {
    const t = this.links.get(id);
    if (!t) return;
    const m = raw as { t?: string; rev?: number };
    if (m?.t !== "sync") return this.engine.message(id, raw);
    t.heardAt = this.now();
    // Messages arrive in order, so everything sent before the last answer should have been seen by now.
    if (Number(m.rev) < t.settled) this.engine.broadcast();
    t.settled = t.sent;
    t.link.send({ t: "sync" } satisfies ToPhone);
  }

  closed(id: string) {
    if (this.links.delete(id)) this.engine.closed(id);
  }

  /** Call now and then: lets go of phones that have gone quiet, so the table shows who is really there. */
  sweep() {
    for (const [id, t] of [...this.links]) {
      if (t.heardAt !== null && this.now() - t.heardAt > SILENT_MS) { t.link.close(); this.closed(id); }
    }
  }
}
