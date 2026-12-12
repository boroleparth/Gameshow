import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Room, GameError } from "../server/room";
import { validateBank } from "../scripts/validate-questions";
import type { QuestionBank } from "../shared/types";

const bank: QuestionBank = JSON.parse(readFileSync(new URL("../shared/questions.json", import.meta.url), "utf8"));

function roomWith(n: number, hostPlaying = true) {
  const room = new Room("TEST", "Host", bank.pairs, { hostPlaying });
  const players = Array.from({ length: n }, (_, i) => room.join(`P${i + 1}`));
  return { room, players };
}

describe("question bank", () => {
  it("has 93 valid pairs", () => {
    expect(bank.pairs).toHaveLength(93);
    expect(validateBank(bank)).toEqual([]);
  });
  it("catches broken pairs", () => {
    const bad = { version: 1, pairs: [
      { id: "a", category: "food", answerType: "food", main: "Same?", decoy: "same?", spice: 1 },
      { id: "a", category: "food", answerType: "food", main: "x".repeat(91), decoy: "y", spice: 1 },
      { id: "b", category: "food", answerType: "food", main: "Q", spice: 1 },
    ] } as unknown as QuestionBank;
    const errs = validateBank(bad).join("\n");
    expect(errs).toMatch(/identical/);
    expect(errs).toMatch(/id repeats/);
    expect(errs).toMatch(/over 90/);
    expect(errs).toMatch(/missing "decoy"/);
  });
});

describe("lobby", () => {
  it("needs 4 players to start", () => {
    const { room } = roomWith(2); // host + 2
    expect(() => room.start()).toThrow(/at least 4/);
    room.join("P3");
    expect(() => room.start()).not.toThrow();
  });

  it("names are unique, case-insensitive, max 16 characters with emoji", () => {
    const { room } = roomWith(1);
    expect(() => room.join("p1")).toThrow(/already/);
    expect(() => room.join("host")).toThrow(/already/);
    expect(() => room.join("x".repeat(17))).toThrow(/16/);
    expect(room.join("🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊🦊").name).toHaveLength(32); // 16 emoji = 16 characters
  });

  it("joining claims a name the host added", () => {
    const { room } = roomWith(0);
    const added = room.addName("Riya");
    expect(room.openNames()).toEqual(["Riya"]);
    expect(room.dealable()).toHaveLength(1); // only the host has a phone
    const p = room.join("riya");
    expect(p.id).toBe(added.id);
    expect(room.openNames()).toEqual([]);
    expect(() => room.join("Riya")).toThrow(/another phone/);
    room.kick(p.id);
    expect(room.join("Riya").id).toBe(added.id);
  });

  it("refuses the 21st player", () => {
    const { room } = roomWith(19); // host + 19 = 20
    expect(() => room.join("Late")).toThrow(/Room is full \(20 players\)/);
    room.updateSettings({ hostPlaying: false });
    expect(() => room.join("Late")).not.toThrow();
  });
});

describe("dealing", () => {
  it("gives the imposter the decoy and everyone else the main question", () => {
    const { room } = roomWith(8);
    room.start();
    const views = room.players.map((p) => room.playerView(p.id)!);
    const qs = views.map((v) => (v.kind === "question" ? v.question : ""));
    const counts = new Map<string, number>();
    qs.forEach((q) => counts.set(q, (counts.get(q) ?? 0) + 1));
    expect(counts.size).toBe(2);
    expect([...counts.values()].sort()).toEqual([1, 8]);
    // Nothing in a question view hints at the role.
    for (const v of views) expect(Object.keys(v).sort()).toEqual(["answerLength", "kind", "locked", "name", "question", "roundId"]);
  });

  it("host view never shows the imposter or questions before the right phase", () => {
    const { room, players } = roomWith(5);
    room.start();
    const json = JSON.stringify(room.hostView(93));
    expect(json).not.toContain(room.round!.main);
    expect(json).not.toContain(room.round!.decoy);
    for (const p of [room.hostPlayer, ...players]) room.lock(p.id, room.round!.id);
    room.reveal(false);
    const rv = room.hostView(93);
    expect(rv.main).toBe(room.round!.main);
    expect(JSON.stringify(rv)).not.toContain(room.round!.decoy);
    room.showImposter();
    expect(room.hostView(93).imposterNames).toHaveLength(1);
  });

  it("uses 2 imposters only from 10 players", () => {
    const small = roomWith(8).room; // 9 players
    small.updateSettings({ imposters: 2 });
    small.start();
    expect(small.round!.imposters.size).toBe(1);
    const big = roomWith(9).room; // 10 players
    big.updateSettings({ imposters: 2 });
    big.start();
    expect(big.round!.imposters.size).toBe(2);
    const decoys = big.players.map((p) => big.playerView(p.id)).filter((v) => v?.kind === "question" && v.question === big.round!.decoy);
    expect(decoys).toHaveLength(2);
  });

  it("reveal waits for everyone unless forced", () => {
    const { room, players } = roomWith(4);
    room.start();
    room.lock(players[0].id, room.round!.id);
    expect(() => room.reveal(false)).toThrow(/Not everyone/);
    room.reveal(true);
    expect(room.phase).toBe("reveal");
    const v = room.playerView(players[1].id)!;
    expect(v.kind === "reveal" && v.main).toBe(room.round!.main);
  });

  it("never repeats a pair until the bank runs out, then reshuffles and tells the host", () => {
    const { room } = roomWith(4);
    room.updateSettings({ categories: ["colours"] }); // 2 pairs
    const seen = new Set<string>();
    for (let i = 0; i < 2; i++) {
      i === 0 ? room.start() : room.next();
      const key = [room.round!.main, room.round!.decoy].sort().join("|");
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      room.reveal(true); room.showImposter();
      expect(room.notice).toBeUndefined();
    }
    room.next();
    expect(room.notice).toMatch(/reshuffled/);
  });

  it("late joiners wait for the next round", () => {
    const { room } = roomWith(4);
    room.start();
    const late = room.join("Late");
    expect(room.playerView(late.id)!.kind).toBe("waiting");
    room.reveal(true); room.showImposter(); room.next();
    expect(room.playerView(late.id)!.kind).toBe("question");
  });

  it("flags when the imposter leaves, and skip deals a new pair", () => {
    const { room } = roomWith(5);
    room.start();
    const imp = [...room.round!.imposters][0];
    const host = room.hostPlayer.id;
    if (imp === host) return; // host can't be removed; covered by other runs
    room.remove(imp);
    expect(room.notice).toMatch(/Skip round/);
    const before = room.round!.id;
    room.skip();
    expect(room.round!.id).not.toBe(before);
    expect(room.round!.imposters.size).toBe(1);
    expect(room.roundNumber).toBe(1);
  });

  it("stops after the round limit", () => {
    const { room } = roomWith(4);
    room.updateSettings({ rounds: 3 });
    for (let i = 0; i < 3; i++) { i ? room.next() : room.start(); room.reveal(true); room.showImposter(); }
    expect(room.lastRoundDone()).toBe(true);
    room.next();
    expect(room.phase).toBe("gameover");
    expect(room.history).toHaveLength(3);
    room.newGame();
    expect(room.phase).toBe("lobby");
  });

  it("host who is not playing gets no question", () => {
    const { room } = roomWith(4, false);
    room.start();
    expect(room.playerView(room.hostPlayer.id)).toBeNull();
    expect(room.round!.participants.has(room.hostPlayer.id)).toBe(false);
  });

  it("rejects bad actions", () => {
    const { room } = roomWith(4);
    expect(() => room.reveal(true)).toThrow(GameError);
    expect(() => room.showImposter()).toThrow(GameError);
    expect(() => room.lock(room.hostPlayer.id, "nope")).toThrow(/over/);
    expect(() => room.updateSettings({ categories: [] })).toThrow(/at least one/);
  });
});
