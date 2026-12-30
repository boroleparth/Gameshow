import { describe, expect, it } from "vitest";
import { HostSync, SILENT_MS } from "../shared/sync";
import { GlintEngine } from "../shared/glint/engine";
import { GlintRoom } from "../shared/glint/game";

function setup() {
  let t = 1000;
  const engine = new GlintEngine(new GlintRoom("TEST"), () => {});
  const sync = new HostSync(engine, () => t);
  const phone = (id: string, name: string) => {
    const got: any[] = [];
    const p = { got, closed: false, deaf: false, rev: 0, states: () => got.filter((m) => m.t === "state").length };
    sync.open({ id, close: () => { p.closed = true; }, send: (m: any) => { if (p.deaf) return; got.push(m); if (m.rev) p.rev = m.rev; } });
    sync.message(id, { t: "req", id: 1, req: { type: "join", name } });
    return p;
  };
  return { engine, sync, phone, later: (ms: number) => { t += ms; } };
}

describe("keeping phones in step", () => {
  it("answers a check-in without resending a state the phone already has", () => {
    const { sync, phone } = setup();
    const a = phone("a", "Ana");
    const n = a.states();
    for (let i = 0; i < 3; i++) sync.message("a", { t: "sync", rev: a.rev });
    expect(a.got.filter((m) => m.t === "sync")).toHaveLength(3);
    expect(a.states()).toBe(n);
  });

  it("sends the current state again to a phone that missed an update", () => {
    const { engine, sync, phone } = setup();
    const a = phone("a", "Ana"); phone("b", "Bo");
    sync.message("a", { t: "sync", rev: a.rev });
    a.deaf = true; engine.room.start(); engine.broadcast(); a.deaf = false;
    const seen = a.rev;
    sync.message("a", { t: "sync", rev: seen }); // could still be on its way
    sync.message("a", { t: "sync", rev: seen }); // no: it's lost
    expect(a.got.filter((m) => m.t === "state").at(-1).state.glint.phase).toBe("play");
    expect(a.rev).toBeGreaterThan(seen);
  });

  it("frees the link of a phone that goes quiet, but never one that doesn't check in at all", () => {
    const { engine, sync, phone, later } = setup();
    const a = phone("a", "Ana"), old = phone("b", "Bo");
    sync.message("a", { t: "sync", rev: a.rev });
    later(SILENT_MS + 1); sync.sweep();
    expect(a.closed).toBe(true);
    expect(old.closed).toBe(false);
    expect(engine.room.players.map((p) => p.connected)).toEqual([false, true]);
  });
});
