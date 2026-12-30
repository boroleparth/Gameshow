import { describe, expect, it } from "vitest";
import { HOST_AWAY_MS, OnlineRoom, type OnlineGameId, type SavedOnline } from "../shared/online";

function open(game: OnlineGameId, saved?: SavedOnline) {
  let t = 1000;
  const disk = { saved: null as SavedOnline | null };
  const room = new OnlineRoom("TEST", game, (s) => { disk.saved = JSON.parse(JSON.stringify(s)); }, saved, () => t);
  let n = 0;
  const device = (id: string, seat: string | null = null) => {
    const got: any[] = [];
    room.open({ id, send: (m: any) => got.push(JSON.parse(JSON.stringify(m))), close: () => {} }, seat);
    const d = {
      id, got,
      ask: (req: any) => { const k = ++n; room.message(id, { t: "req", id: k, req }); return got.find((m) => m.t === "res" && m.id === k)?.res; },
      state: () => got.filter((m) => m.t === "state").at(-1)?.state,
      sync: () => room.message(id, { t: "sync", rev: 0 }),
    };
    return d;
  };
  const join = (id: string, name: string) => { const d = device(id); expect(d.ask({ type: "join", name }).ok).toBe(true); return d; };
  return { room, disk, device, join, later: (ms: number) => { t += ms; } };
}

describe("a room the relay runs", () => {
  it.each(["offscript", "glint", "taste"] as const)("%s: whoever opens it is the host", (game) => {
    const { room, join } = open(game);
    const a = join("a", "Ana"), b = join("b", "Bo");
    const host = (d: typeof a) => { const s = d.state(); return (s.glint ?? s.taste ?? s.table).hostId; };
    expect(host(b)).toBe(room.seatOf("a"));
    expect(host(a)).toBe(room.seatOf("a"));
  });

  it("carries on without the host, hands over the buttons after a while, and gives them back", () => {
    const { room, join, device, later } = open("glint");
    const a = join("a", "Ana"), b = join("b", "Bo"), c = join("c", "Cy");
    const ana = room.seatOf("a");
    const token = a.got.find((m) => m.res?.token).res.token;
    expect(a.ask({ type: "glintHost", action: { type: "start" } }).ok).toBe(true);
    room.closedLink("a");
    const v = b.state().glint;
    const mover = [b, c].find((d) => room.seatOf(d.id) === v.turn);
    if (mover) expect(mover.ask({ type: "glint", move: { type: "take", gems: ["ruby", "jade", "amber"] } }).ok).toBe(true);
    expect(b.ask({ type: "glintHost", action: { type: "skipTurn" } }).ok).toBe(false);
    later(HOST_AWAY_MS); b.sync();
    // Glint shuffles the seats, so the stand-in is Bo or Cy.
    const standIn = [b, c].find((d) => room.seatOf(d.id) === c.state().glint.hostId)!;
    expect(standIn).toBeDefined();
    expect(standIn.ask({ type: "glintHost", action: { type: "skipTurn" } }).ok).toBe(true);
    const back = device("a2");
    expect(back.ask({ type: "resume", playerId: ana, token }).ok).toBe(true);
    expect(c.state().glint.hostId).toBe(ana);
  });

  it.each(["glint", "taste", "offscript"] as const)("%s: a game survives a restart with everyone still seated", (game) => {
    const one = open(game);
    const ids = ["a", "b", "c", "d"], names = ["Ana", "Bo", "Cy", "Di"];
    const ds = ids.map((id, i) => one.join(id, names[i]));
    const start = game === "glint" ? { type: "glintHost", action: { type: "start" } } : game === "taste" ? { type: "tasteHost", action: { type: "start" } } : { type: "host", action: { type: "start" } };
    expect(ds[0].ask(start).ok).toBe(true);
    const two = open(game, one.disk.saved!);
    const again = ids.map((id) => two.device(id, one.room.seatOf(id)));
    two.room.resync();
    ids.forEach((_, i) => {
      const was = ds[i].state(), now = again[i].state();
      for (const s of [was, now]) if (s.taste) delete s.taste.msLeft;
      expect(now).toEqual(was);
    });
  });

  it("Off Script: only the host gets the host's view, and it never names the imposter early", () => {
    const { join } = open("offscript");
    const ds = ["Ana", "Bo", "Cy", "Di"].map((n, i) => join(`l${i}`, n));
    expect(ds[1].ask({ type: "host", action: { type: "start" } }).ok).toBe(false);
    expect(ds[0].ask({ type: "host", action: { type: "start" } }).ok).toBe(true);
    expect(ds[0].state().host.phase).toBe("question");
    for (const k of ["imposterNames", "decoy", "main"]) expect(ds[0].state().host[k]).toBeUndefined();
    for (const d of ds.slice(1)) expect(d.state().host).toBeUndefined();
  });

  it("closes for everyone, but only when the host says so", () => {
    const { room, join } = open("taste");
    const a = join("a", "Ana"), b = join("b", "Bo");
    b.ask({ type: "close" });
    expect(room.closed).toBe(false);
    a.ask({ type: "close" });
    expect(room.closed).toBe(true);
    expect(b.got.at(-1).t).toBe("ended");
  });
});
