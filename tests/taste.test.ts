import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import deck from "../shared/taste/deck.json";
import { ANSWERS, GRACE_MS, LAND_MS, QUESTIONS, TasteRoom } from "../shared/taste/game";
import { TasteEngine } from "../shared/taste/engine";
import { HAND_SIZE, MAX_SEATS } from "../shared/taste/types";

/** A small seeded generator so games replay the same way. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return (n: number) => { s = (s * 1664525 + 1013904223) >>> 0; return s % n; };
}

class Clock { t = 1_000_000; now = () => this.t; }

function table(n: number, seed = 1) {
  const clock = new Clock();
  const r = new TasteRoom("TEST", seeded(seed), clock.now);
  const ids = Array.from({ length: n }, (_, i) => r.join(`P${i + 1}`).id);
  const live = new Set(ids);
  r.setConnected(live);
  const drop = (id: string) => { live.delete(id); r.setConnected(live); };
  const back = (id: string) => { live.add(id); r.setConnected(live); };
  return { r, clock, ids, drop, back };
}
const others = (r: TasteRoom) => r.players.filter((p) => p.inRound && p.id !== r.judge);
const pickOf = (r: TasteRoom) => QUESTIONS[r.question!][1];
const playAll = (r: TasteRoom, who = others(r)) => { for (const p of who) r.move(p.id, { type: "play", cards: p.hand.slice(0, pickOf(r)) }); };
const land = (r: TasteRoom, clock: Clock) => { r.tick(); clock.t += LAND_MS; r.tick(); };
const openAll = (r: TasteRoom) => { for (const _ of r.plays) r.move(r.judge!, { type: "open" }); };
const cardsInGame = (r: TasteRoom) => {
  const s = r.snapshot();
  const inResult = s.phase === "result" || s.phase === "over" ? [] : s.plays.flatMap((p) => p.cards);
  return [...s.answers, ...s.spent, ...inResult, ...s.players.flatMap((p) => p.hand)];
};

describe("deck", () => {
  it("has every card once, with a credit, a licence and a pick that matches the blanks", () => {
    expect(ANSWERS.length).toBe(1486);
    expect(QUESTIONS.length).toBe(245);
    expect(new Set(ANSWERS).size).toBe(ANSWERS.length);
    expect(deck.license).toBe("CC-BY-NC-SA-4.0");
    expect(deck.credit).toContain("creativecommons.org/licenses/by-nc-sa/4.0");
    for (const [text, pick] of QUESTIONS) {
      expect(pick).toBeGreaterThanOrEqual(1);
      expect(pick).toBeLessThanOrEqual(3);
      const blanks = text.split("_").length - 1;
      if (blanks) expect(blanks).toBe(pick);
    }
  });
});

describe("a round", () => {
  it("needs 3 players, deals 10 each and picks a random judge", () => {
    expect(() => table(2).r.start()).toThrow(/at least 3/);
    const judges = new Set(Array.from({ length: 12 }, (_, i) => { const { r, ids } = table(4, i * 97 + 1); r.start(); return ids.indexOf(r.judge!); }));
    expect(judges.size).toBeGreaterThan(1);
    const { r } = table(5); r.start();
    for (const p of r.players) expect(p.hand.length).toBe(HAND_SIZE);
  });

  it("runs from answers to a winner who judges next, and everyone draws back to 10", () => {
    const { r, clock } = table(5); r.start();
    const judge = r.judge!;
    playAll(r);
    expect(r.phase).toBe("choose");
    land(r, clock);
    expect(r.phase).toBe("judge");
    expect(r.plays.length).toBe(4);
    expect(() => r.move(judge, { type: "pick", slot: 0 })).toThrow(/every answer/);
    openAll(r);
    r.move(judge, { type: "pick", slot: 1 });
    r.move(judge, { type: "pick", slot: 2 }); // changes their mind
    expect(r.phase).toBe("judge");
    const winner = r.plays[2].seat;
    r.move(judge, { type: "confirm" });
    expect(r.result).toMatchObject({ winner });
    expect(r.player(winner)!.score).toBe(1);
    r.move(winner, { type: "next" });
    expect(r.judge).toBe(winner);
    expect(r.round).toBe(2);
    for (const p of r.players) expect(p.hand.length).toBe(HAND_SIZE);
    const all = cardsInGame(r);
    expect(all.length).toBe(ANSWERS.length);
    expect(new Set(all).size).toBe(ANSWERS.length);
  });

  it("refuses bad moves", () => {
    const { r, clock } = table(4); r.start();
    const [a, b] = others(r);
    const n = pickOf(r);
    expect(() => r.move(r.judge!, { type: "play", cards: r.player(r.judge!)!.hand.slice(0, n) })).toThrow(/judge/);
    expect(() => r.move(a.id, { type: "play", cards: b.hand.slice(0, n) })).toThrow(/Pick/);
    expect(() => r.move(a.id, { type: "play", cards: a.hand.slice(0, n + 1) })).toThrow(/Pick/);
    expect(() => r.move(a.id, { type: "play", cards: null as never })).toThrow(/Pick/);
    playAll(r, [a]);
    expect(() => playAll(r, [a])).toThrow(/already/);
    expect(() => r.move(a.id, { type: "open" })).toThrow();
    playAll(r, others(r).filter((p) => p !== a));
    land(r, clock);
    expect(() => r.move(a.id, { type: "open" })).toThrow(/Only the judge/);
    expect(() => r.move(r.judge!, { type: "confirm" })).toThrow(/favourite/);
    expect(() => r.move(a.id, { type: "next" })).toThrow();
  });

  it("plays 2 and 3 card questions in the order tapped", () => {
    for (const pick of [2, 3]) {
      const { r, clock } = table(3); r.start();
      r.question = QUESTIONS.findIndex((q) => q[1] === pick);
      const [a] = others(r);
      const order = [a.hand[4], a.hand[1], a.hand[7]].slice(0, pick);
      r.move(a.id, { type: "play", cards: order });
      playAll(r, others(r).slice(1));
      land(r, clock);
      openAll(r);
      const slot = r.plays.findIndex((p) => p.seat === a.id);
      expect(r.view(r.judge!).slots[slot]).toEqual(order.map((c) => ANSWERS[c]));
      expect(a.hand.length).toBe(HAND_SIZE - pick);
    }
  });

  it("closes when time runs out, and those without an answer keep their hand", () => {
    const { r, clock } = table(5); r.start();
    const [a, b, late] = others(r);
    playAll(r, [a, b]);
    clock.t += 59_000; r.tick();
    expect(r.phase).toBe("choose");
    clock.t += 1_000; r.tick();
    expect(r.phase).toBe("judge");
    expect(r.plays.length).toBe(2);
    expect(late.hand.length).toBe(HAND_SIZE);
  });

  it("has no clock with no limit", () => {
    const { r, clock } = table(4);
    r.setSettings({ seconds: null });
    r.start();
    expect(r.view(r.judge!).msLeft).toBeNull();
    clock.t += 3_600_000;
    expect(r.tick()).toBeNull();
    expect(r.phase).toBe("choose");
  });

  it("skips a round with fewer than 2 answers and gives the answer back", () => {
    const { r, clock } = table(4); r.start();
    const [a] = others(r);
    const hand = [...a.hand].sort();
    playAll(r, [a]);
    clock.t += 60_000; r.tick();
    expect(r.result).toMatchObject({ winner: null });
    expect([...a.hand].sort()).toEqual(hand);
    expect(r.players.every((p) => p.score === 0)).toBe(true);
    const i = r.players.findIndex((p) => p.id === r.judge);
    expect(r.nextJudge()!.id).toBe(r.players[(i + 1) % 4].id);
  });

  it("ends at the target score", () => {
    const { r, clock } = table(3);
    r.setSettings({ points: 5 });
    r.start();
    for (let i = 0; i < 40 && r.phase !== "over"; i++) {
      playAll(r); land(r, clock); openAll(r);
      r.move(r.judge!, { type: "pick", slot: 0 });
      r.move(r.judge!, { type: "confirm" });
      if (r.phase === "result") r.move(r.nextJudge()!.id, { type: "next" });
    }
    expect(r.phase).toBe("over");
    expect(Math.max(...r.players.map((p) => p.score))).toBe(5);
    r.start();
    expect(r.players.every((p) => p.score === 0 && p.hand.length === HAND_SIZE)).toBe(true);
  });

  it("reshuffles played answers when the pile runs out, and never loses a card", () => {
    const { r, clock } = table(20);
    r.setSettings({ points: 20 });
    r.start();
    for (let i = 0; i < 90; i++) {
      playAll(r); land(r, clock); openAll(r);
      r.move(r.judge!, { type: "pick", slot: i % r.plays.length });
      r.move(r.judge!, { type: "confirm" });
      if (r.phase === "over") r.start(); else r.move(r.nextJudge()!.id, { type: "next" });
      expect(r.players.every((p) => p.hand.length === HAND_SIZE)).toBe(true);
      expect(new Set(cardsInGame(r)).size).toBe(ANSWERS.length);
    }
  });
});

describe("people coming and going", () => {
  it("drops the round when the judge is gone for good, not for a quick reload", () => {
    const { r, clock, drop, back } = table(4); r.start();
    const judge = r.judge!;
    playAll(r, others(r).slice(0, 2));
    drop(judge);
    clock.t += GRACE_MS - 1; r.tick();
    expect(r.phase).toBe("choose");
    back(judge); r.tick();
    drop(judge);
    clock.t += GRACE_MS; r.tick();
    expect(r.phase).toBe("result");
    expect(r.result!.winner).toBeNull();
    expect(r.players.every((p) => p.hand.length === HAND_SIZE)).toBe(true);
    const next = r.nextJudge()!;
    expect(next.id).not.toBe(judge);
    r.move(next.id, { type: "next" });
    expect(r.judge).toBe(next.id);
  });

  it("stops waiting for someone who dropped out, even with no limit", () => {
    const { r, clock, drop } = table(5);
    r.setSettings({ seconds: null }); r.start();
    const [a, ...rest] = others(r);
    playAll(r, rest);
    drop(a.id); r.tick();
    expect(r.phase).toBe("choose");
    clock.t += GRACE_MS; land(r, clock);
    expect(r.phase).toBe("judge");
  });

  it("keeps every card when someone who answered is removed and the round is skipped", () => {
    const { r, drop } = table(5); r.start();
    const a = others(r).find((p) => p.id !== r.hostId)!;
    playAll(r, [a]);
    drop(a.id);
    r.remove(a.id);
    r.skipRound();
    expect(new Set(cardsInGame(r)).size).toBe(ANSWERS.length);
    expect(cardsInGame(r).length).toBe(ANSWERS.length);
  });

  it("passes the judging on when the winner leaves before the next round", () => {
    const { r, clock, drop } = table(4); r.start();
    playAll(r); land(r, clock); openAll(r);
    r.move(r.judge!, { type: "pick", slot: 0 });
    r.move(r.judge!, { type: "confirm" });
    const w = r.result!.winner!;
    drop(w);
    expect(r.nextJudge()!.id).toBe(w);
    clock.t += GRACE_MS;
    const i = r.players.findIndex((p) => p.id === w);
    expect(r.nextJudge()!.id).toBe(r.players[(i + 1) % 4].id);
  });

  it("lets someone join mid-game from the next round, up to 20 seats", () => {
    const { r } = table(3); r.start();
    const late = r.join("Late");
    expect(late.hand.length).toBe(HAND_SIZE);
    expect(late.inRound).toBe(false);
    expect(() => r.move(late.id, { type: "play", cards: late.hand.slice(0, pickOf(r)) })).toThrow(/next round/);
    for (let i = r.players.length; i < MAX_SEATS; i++) r.join(`Q${i}`);
    expect(() => r.join("One more")).toThrow(/full/);
  });

  it("gives a seat back to someone on a new device, with the same hand and score", () => {
    const { r, ids, drop } = table(4); r.start();
    const p = r.player(ids[2])!;
    p.score = 3;
    const hand = [...p.hand];
    expect(() => r.join("p3")).toThrow(/in use/);
    drop(p.id);
    const again = r.join("p3");
    expect(again.id).toBe(p.id);
    expect(again.hand).toEqual(hand);
    expect(again.score).toBe(3);
  });

  it("needs 3 people at the table to start another round", () => {
    const { r, drop, back } = table(3); r.start();
    r.skipRound();
    const host = r.hostId!;
    const gone = r.players.find((p) => p.id !== host)!.id;
    drop(gone);
    expect(() => r.move(host, { type: "next" })).toThrow(/3 players/);
    back(gone);
    r.move(host, { type: "next" });
    expect(r.phase).toBe("choose");
  });

  it("comes back from a saved room, mid-round", () => {
    const { r, clock } = table(4); r.start();
    playAll(r, others(r).slice(0, 1));
    const b = TasteRoom.restore(JSON.parse(JSON.stringify(r.snapshot())), seeded(3), clock.now);
    expect(b.snapshot().plays).toEqual(r.snapshot().plays);
    expect(b.players.map((p) => p.hand)).toEqual(r.players.map((p) => p.hand));
    b.setConnected(new Set(b.players.map((p) => p.id)));
    playAll(b, others(b).slice(1)); land(b, clock);
    expect(b.phase).toBe("judge");
  });
});

describe("what devices are told", () => {
  it("never sends another hand, an unopened answer, or whose answer is whose", () => {
    const { r, clock } = table(5); r.start();
    playAll(r);
    const text = (id: string) => JSON.stringify(r.view(id));
    for (const p of r.players) {
      for (const o of r.players) if (o !== p) for (const c of o.hand) expect(text(p.id)).not.toContain(JSON.stringify(ANSWERS[c]));
      for (const play of r.plays) for (const c of play.cards) expect(text(p.id)).not.toContain(JSON.stringify(ANSWERS[c]));
    }
    land(r, clock);
    r.move(r.judge!, { type: "open" });
    for (const p of r.players) {
      const v = r.view(p.id);
      expect(v.slots.filter(Boolean).length).toBe(1);
      expect(JSON.stringify(v.slots)).not.toMatch(/seat/);
      expect(JSON.stringify(v)).not.toContain(JSON.stringify(ANSWERS[r.plays[1].cards[0]]));
    }
    openAll.call(null, { plays: r.plays.slice(1), move: r.move.bind(r), judge: r.judge } as never);
    r.move(r.judge!, { type: "pick", slot: 0 });
    r.move(r.judge!, { type: "confirm" });
    const v = r.view(r.players[0].id);
    expect(v.slots.every((s) => s === null)).toBe(true);
    expect(v.result!.winner).toBeTruthy();
  });

  it("shuffles the answers, so their place doesn't follow the order they came in", () => {
    let moved = 0;
    for (let s = 1; s < 12; s++) {
      const { r, clock } = table(8, s * 31); r.start();
      const order = others(r).map((p) => p.id);
      playAll(r); land(r, clock);
      if (r.plays.some((p, i) => p.seat !== order[i])) moved++;
    }
    expect(moved).toBeGreaterThan(8);
  });

  it("fits the relay's 16 KB message limit at a full table with the longest cards", () => {
    const { r, clock } = table(20); r.start();
    r.question = QUESTIONS.findIndex((q) => q[1] === 3);
    const long = ANSWERS.map((_, i) => i).sort((a, b) => ANSWERS[b].length - ANSWERS[a].length);
    r.players.forEach((p, i) => { p.name = "W".repeat(16); p.hand = long.slice(i * 10, i * 10 + 10); });
    playAll(r); land(r, clock); openAll(r);
    const state = JSON.stringify({ t: "state", state: { code: "TEST", playerId: "x", me: { kind: "lobby", name: "x" }, taste: r.view(r.players[0].id) } });
    expect(JSON.stringify({ k: "send", link: crypto.randomUUID(), data: state }).length).toBeLessThan(16 * 1024);
  });
});

describe("engine", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function room(n: number) {
    const e = new TasteEngine(new TasteRoom("TEST", seeded(5)), () => {});
    const dev = Array.from({ length: n }, (_, i) => {
      const got: any[] = [];
      let id = 0;
      e.open({ id: `l${i}`, send: (m) => { got.push(m); }, close: () => {} });
      const req = (r: object) => { e.message(`l${i}`, { t: "req", id: ++id, req: r }); return got.filter((m) => m.t === "res" && m.id === id)[0].res; };
      const view = () => got.filter((m) => m.t === "state").at(-1)!.state.taste;
      const me = req({ type: "join", name: `P${i + 1}` });
      return { req, view, got, me, link: `l${i}` };
    });
    return { e, dev };
  }

  it("runs the clock by itself and only takes host buttons from the host", () => {
    const { e, dev } = room(4);
    expect(dev[1].req({ type: "tasteHost", action: { type: "start" } }).ok).toBe(false);
    expect(dev[1].req({ type: "tasteHost", action: { type: "settings", settings: { points: 5 } } }).ok).toBe(false);
    expect(dev[0].req({ type: "tasteHost", action: { type: "settings", settings: { points: 5, seconds: 90 } } }).ok).toBe(true);
    expect(dev[0].req({ type: "tasteHost", action: { type: "start" } }).ok).toBe(true);
    const answering = dev.filter((d) => d.me.playerId !== e.room.judge).slice(0, 2);
    for (const d of answering) expect(d.req({ type: "taste", move: { type: "play", cards: d.view().hand.slice(0, d.view().question.pick).map((c: { id: number }) => c.id) } }).ok).toBe(true);
    vi.advanceTimersByTime(89_000);
    expect(dev[0].view().phase).toBe("choose");
    vi.advanceTimersByTime(1_500);
    expect(dev[0].view().phase).toBe("judge");
  });

  it("frees a frozen seat, tells that device, and carries on without waiting", () => {
    const { e, dev } = room(4);
    dev[0].req({ type: "tasteHost", action: { type: "settings", settings: { seconds: null } } });
    dev[0].req({ type: "tasteHost", action: { type: "start" } });
    const out = dev.find((d) => d.me.playerId !== e.room.judge && d !== dev[0])!;
    for (const d of dev) if (d !== out && d.me.playerId !== e.room.judge) d.req({ type: "taste", move: { type: "play", cards: d.view().hand.slice(0, d.view().question.pick).map((c: { id: number }) => c.id) } });
    vi.advanceTimersByTime(60_000);
    expect(e.room.phase).toBe("choose");
    dev[0].req({ type: "tasteHost", action: { type: "release", playerId: out.me.playerId } });
    expect(out.got.some((m) => m.t === "kicked")).toBe(true);
    vi.advanceTimersByTime(LAND_MS + 50);
    expect(e.room.phase).toBe("judge");
    expect(dev[0].req({ type: "peek" }).openNames).toEqual([e.room.player(out.me.playerId)!.name]);
    e.shutdown("bye");
  });
});
