import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Room, GameError } from "../shared/room";
import { validateBank } from "../scripts/validate-questions";
import type { QuestionBank } from "../shared/types";

const bank: QuestionBank = JSON.parse(readFileSync(new URL("../shared/questions.json", import.meta.url), "utf8"));

function roomWith(n: number) {
  const room = new Room("TEST", bank.pairs);
  const players = Array.from({ length: n }, (_, i) => room.join(`P${i + 1}`));
  return { room, players };
}
const finishRound = (room: Room) => { room.reveal(true); room.showImposter(); };

describe("question bank", () => {
  it("has at least 40 valid pairs", () => {
    expect(bank.pairs.length).toBeGreaterThanOrEqual(40);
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
  it("needs 6 players with a phone to start", () => {
    const { room } = roomWith(5);
    room.addName("NoPhone");
    expect(() => room.start()).toThrow(/at least 6/);
    room.join("P6");
    expect(() => room.start()).not.toThrow();
  });

  it("names are unique, case-insensitive, max 16 characters, emoji allowed", () => {
    const { room } = roomWith(1);
    expect(() => room.join("p1")).toThrow(/already/);
    expect(() => room.join("x".repeat(17))).toThrow(/16/);
    expect(room.join("🦊".repeat(16)).name).toBe("🦊".repeat(16));
  });

  it("joining claims a name the host added; kick frees it again", () => {
    const room = new Room("TEST", bank.pairs);
    const added = room.addName("Riya");
    expect(room.openNames()).toEqual(["Riya"]);
    const p = room.join("riya");
    expect(p.id).toBe(added.id);
    expect(() => room.join("Riya")).toThrow(/another phone/);
    room.kick(p.id);
    expect(room.join("Riya").id).toBe(added.id);
  });

  it("refuses the 21st player", () => {
    const { room } = roomWith(20);
    expect(() => room.join("Late")).toThrow(/Room is full \(20 players\)/);
    expect(() => room.addName("Late")).toThrow(/Room is full/);
  });
});

describe("dealing", () => {
  it("gives the imposter the decoy and everyone else the main question", () => {
    const { room, players } = roomWith(9);
    room.start();
    const views = players.map((p) => room.playerView(p.id)!);
    const qs = views.map((v) => (v.kind === "question" ? v.question : ""));
    const counts = new Map<string, number>();
    qs.forEach((q) => counts.set(q, (counts.get(q) ?? 0) + 1));
    expect([...counts.values()].sort((a, b) => a - b)).toEqual([1, 8]);
    // Nothing in a question view hints at the imposter; only the 3 jesters see a jester flag.
    for (const v of views) {
      const keys = Object.keys(v).filter((k) => k !== "jester").sort();
      expect(keys).toEqual(["answerLength", "kind", "locked", "name", "question", "roundId"]);
    }
    expect(views.filter((v) => v.kind === "question" && v.jester)).toHaveLength(3);
  });

  it("the TV never shows a question during answering, or the imposter before Show imposter", () => {
    const { room, players } = roomWith(7);
    room.start();
    const json = JSON.stringify(room.hostView(93));
    expect(json).not.toContain(room.round!.main);
    expect(json).not.toContain(room.round!.decoy);
    for (const p of players) room.lock(p.id, room.round!.id);
    room.reveal(false);
    const rv = room.hostView(93);
    expect(rv.main).toBe(room.round!.main);
    expect(JSON.stringify(rv)).not.toContain(room.round!.decoy);
    expect(rv.imposterNames).toBeUndefined();
    room.showImposter();
    expect(room.hostView(93).imposterNames).toHaveLength(1);
  });

  it("uses 2 imposters only from 10 players", () => {
    const small = roomWith(9).room;
    small.updateSettings({ imposters: 2 });
    small.start();
    expect(small.round!.imposters).toHaveLength(1);
    const big = roomWith(10).room;
    big.updateSettings({ imposters: 2 });
    big.start();
    expect(big.round!.imposters).toHaveLength(2);
  });

  it("shuffle bag: everyone is the imposter once before anyone repeats, never twice in a row", () => {
    for (let game = 0; game < 200; game++) {
      const { room, players } = roomWith(8);
      const picks: string[] = [];
      for (let r = 0; r < 30; r++) {
        r ? room.next() : room.start();
        picks.push(room.round!.imposters[0]);
        finishRound(room);
      }
      // Each block of 8 rounds is everyone exactly once.
      for (let c = 0; c + 8 <= 24; c += 8) expect(new Set(picks.slice(c, c + 8)).size).toBe(8);
      for (let i = 1; i < picks.length; i++) expect(picks[i]).not.toBe(picks[i - 1]);
      const counts = players.map((p) => picks.filter((x) => x === p.id).length);
      expect(Math.min(...counts)).toBeGreaterThanOrEqual(3);
      expect(Math.max(...counts)).toBeLessThanOrEqual(4);
    }
  });

  it("shuffle bag: a late joiner gets a turn in the current cycle", () => {
    const { room } = roomWith(6);
    room.start(); finishRound(room);
    const late = room.join("Late");
    const picks: string[] = [];
    for (let r = 0; r < 6; r++) { room.next(); picks.push(room.round!.imposters[0]); finishRound(room); }
    expect(picks).toContain(late.id);
  });

  it("shuffle bag: skip gives the turn back and keeps 'not twice in a row'", () => {
    const { room } = roomWith(6);
    room.start(); const first = room.round!.imposters[0]; finishRound(room);
    room.next();
    const skipped = room.round!.imposters[0];
    room.skip();
    expect(room.round!.imposters[0]).not.toBe(first);
    // After the skip, the 6-player cycle still covers everyone exactly once.
    const cycle = [first, room.round!.imposters[0]];
    finishRound(room);
    for (let r = 0; r < 4; r++) { room.next(); cycle.push(room.round!.imposters[0]); finishRound(room); }
    expect(new Set(cycle).size).toBe(6);
    expect(cycle).toContain(skipped);
  });

  it("shuffle bag: 2 imposters with 10+ players never repeat back to back", () => {
    const { room } = roomWith(10);
    room.updateSettings({ imposters: 2 });
    let last: string[] = [];
    const seen = new Set<string>();
    for (let r = 0; r < 5; r++) {
      r ? room.next() : room.start();
      const imps = room.round!.imposters;
      expect(imps).toHaveLength(2);
      for (const id of imps) { expect(last).not.toContain(id); seen.add(id); }
      last = imps;
      finishRound(room);
    }
    expect(seen.size).toBe(10); // 5 rounds x 2 = everyone once
  });

  it("reveal waits for everyone unless forced", () => {
    const { room, players } = roomWith(6);
    room.start();
    room.lock(players[0].id, room.round!.id);
    expect(() => room.reveal(false)).toThrow(/Not everyone/);
    room.reveal(true);
    const v = room.playerView(players[1].id)!;
    expect(v.kind === "reveal" && v.main).toBe(room.round!.main);
  });

  it("never repeats a pair until the bank runs out, then reshuffles and tells the host", () => {
    const { room } = roomWith(6);
    room.updateSettings({ categories: ["colours"] });
    const size = bank.pairs.filter((p) => p.category === "colours").length;
    const seen = new Set<string>();
    for (let i = 0; i < size; i++) {
      i === 0 ? room.start() : room.next();
      const key = [room.round!.main, room.round!.decoy].sort().join("|");
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      finishRound(room);
      expect(room.notice).toBeUndefined();
    }
    room.next();
    expect(room.notice).toMatch(/reshuffled/);
  });

  it("swaps main and decoy between uses", () => {
    const mains = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const { room } = roomWith(6);
      room.updateSettings({ categories: ["colours"], spiceMin: 3, spiceMax: 3 });
      room.start();
      mains.add(room.round!.main);
    }
    expect(mains.size).toBe(2);
  });

  it("late joiners wait for the next round", () => {
    const { room } = roomWith(6);
    room.start();
    const late = room.join("Late");
    expect(room.playerView(late.id)!.kind).toBe("waiting");
    finishRound(room);
    room.next();
    expect(room.playerView(late.id)!.kind).toBe("question");
  });

  it("flags when the imposter leaves, and skip deals a new pair", () => {
    const { room } = roomWith(7);
    room.start();
    room.remove(room.round!.imposters[0]);
    expect(room.notice).toMatch(/Skip round/);
    const before = room.round!.id;
    room.skip();
    expect(room.round!.id).not.toBe(before);
    expect(room.round!.imposters).toHaveLength(1);
    expect(room.roundNumber).toBe(1);
  });

  it("stops after the round limit", () => {
    const { room } = roomWith(6);
    room.updateSettings({ rounds: 3 });
    for (let i = 0; i < 3; i++) { i ? room.next() : room.start(); finishRound(room); }
    room.next();
    expect(room.phase).toBe("gameover");
    expect(room.history).toHaveLength(3);
    room.newGame();
    expect(room.phase).toBe("lobby");
  });

  it("survives a laptop reload (snapshot and restore)", () => {
    const { room, players } = roomWith(7);
    room.start();
    room.lock(players[0].id, room.round!.id);
    const back = Room.restore(JSON.parse(JSON.stringify(room.snapshot())), bank.pairs);
    expect(back.phase).toBe("question");
    expect(back.playerView(players[2].id)).toEqual(room.playerView(players[2].id));
    expect(back.round!.locked).toEqual([players[0].id]);
  });

  it("rejects bad actions", () => {
    const { room, players } = roomWith(6);
    expect(() => room.reveal(true)).toThrow(GameError);
    expect(() => room.showImposter()).toThrow(GameError);
    expect(() => room.lock(players[0].id, "nope")).toThrow(/over/);
    expect(() => room.updateSettings({ categories: [] })).toThrow(/at least one/);
  });
});

describe("voting and points", () => {
  function roundWith(n = 6) {
    const { room, players } = roomWith(n);
    room.start();
    const r = room.round!;
    const imp = r.imposters[0];
    const crew = players.map((p) => p.id).filter((id) => id !== imp);
    return { room, players, r, imp, crew };
  }
  const lockAll = (room: Room) => room.round!.participants.forEach((id) => room.lock(id, room.round!.id));

  it("opens after you lock in, can change until Show imposter, then closes", () => {
    const { room, r, imp, crew } = roundWith();
    expect(() => room.vote(crew[0], r.id, imp)).toThrow(/Lock in/);
    expect(room.playerView(crew[0])).not.toHaveProperty("voting");
    room.lock(crew[0], r.id);
    room.vote(crew[0], r.id, crew[1]);
    room.vote(crew[0], r.id, imp); // changed mind
    const v = room.playerView(crew[0]) as Extract<ReturnType<Room["playerView"]>, { kind: "question" }>;
    expect(v.voting!.myVote).toBe(imp);
    expect(v.voting!.options).toHaveLength(5); // everyone but yourself
    expect(v.voting!.options.map((o) => o.id)).not.toContain(crew[0]);
    lockAll(room); room.reveal(false);
    room.vote(crew[1], r.id, imp);
    room.showImposter();
    expect(() => room.vote(crew[2], r.id, imp)).toThrow(/closed/);
  });

  it("the TV sees how many voted during the round, and who voted for whom only at Show imposter", () => {
    const { room, r, imp, crew } = roundWith();
    lockAll(room);
    room.vote(crew[0], r.id, imp);
    room.vote(crew[1], r.id, crew[2]);
    room.reveal(false);
    const hv = room.hostView(57);
    expect(hv.votedCount).toBe(2);
    expect(hv.votes).toBeUndefined();
    for (const p of hv.players) expect(Object.keys(p).sort()).toEqual(["claimed", "connected", "id", "inRound", "locked", "name", "voted"]);
    room.showImposter();
    expect(room.hostView(57).votes!.filter((l) => l.point)).toHaveLength(1);
  });

  it("scores: right votes +1, wrong votes 0, imposter 0 when caught", () => {
    const { room, r, imp, crew } = roundWith();
    lockAll(room);
    room.vote(crew[0], r.id, imp);
    room.vote(crew[1], r.id, imp);
    room.vote(crew[2], r.id, crew[3]);
    room.reveal(false); room.showImposter();
    const score = (id: string) => room.player(id)!.score;
    expect(score(crew[0])).toBe(1);
    expect(score(crew[1])).toBe(1);
    expect(score(crew[2])).toBe(0);
    expect(score(imp)).toBe(0);
    const iv = room.playerView(imp) as Extract<ReturnType<Room["playerView"]>, { kind: "imposter" }>;
    expect(iv.result.caughtBy).toBe(2);
  });

  it("nobody can vote for themselves; an imposter nobody votes for scores", () => {
    const { room, r, imp, crew } = roundWith();
    lockAll(room);
    expect(() => room.vote(imp, r.id, imp)).toThrow(/yourself/);
    expect(() => room.vote(crew[0], r.id, crew[0])).toThrow(/yourself/);
    room.vote(crew[0], r.id, crew[1]);
    room.reveal(false); room.showImposter();
    expect(room.player(imp)!.score).toBe(1); // nobody caught them (self-vote ignored), and no voter point
    expect(room.hostView(57).imposterScored).toEqual([true]);
    expect(room.hostView(57).votes!.find((l) => l.voter === room.player(imp)!.name)!.target).toBeNull();
  });

  it("points stack across games and survive a reload; reset clears them", () => {
    const { room, r, imp, crew } = roundWith();
    lockAll(room); room.vote(crew[0], r.id, imp); room.reveal(false); room.showImposter();
    room.end(); room.newGame();
    room.start();
    const r2 = room.round!;
    lockAll(room);
    // If crew[0] is dealt imposter this time, they can't vote for themselves; nobody catches them instead.
    if (r2.imposters[0] !== crew[0]) room.vote(crew[0], r2.id, r2.imposters[0]);
    room.reveal(false); room.showImposter();
    // Either way crew[0] ends on 2: a right vote, or (if dealt imposter and only they voted for themselves) the uncaught-imposter point.
    const expected = 2;
    expect(room.player(crew[0])!.score).toBe(expected);
    const back = Room.restore(JSON.parse(JSON.stringify(room.snapshot())), bank.pairs);
    expect(back.player(crew[0])!.score).toBe(expected);
    expect(back.hostView(57).scores[0].score).toBeGreaterThanOrEqual(1);
    back.resetScores();
    expect(back.players.every((p) => p.score === 0)).toBe(true);
  });

  it("skipping a round throws its votes away; ending at Reveal still scores", () => {
    const { room, r, imp, crew } = roundWith();
    room.lock(crew[0], r.id); room.vote(crew[0], r.id, imp);
    room.skip();
    expect(Object.keys(room.round!.votes)).toHaveLength(0);
    const r2 = room.round!;
    const voter = r2.participants.find((id) => !r2.imposters.includes(id))!;
    lockAll(room); room.vote(voter, r2.id, r2.imposters[0]); room.reveal(false);
    room.end();
    expect(room.history.at(-1)!.votes).toBeDefined();
  });
});

describe("jesters", () => {
  function deal(n = 8) {
    const { room, players } = roomWith(n);
    room.start();
    const r = room.round!;
    const lockAll = () => r.participants.forEach((id) => room.lock(id, r.id));
    const crew = r.participants.filter((id) => !r.imposters.includes(id) && !r.jesters.includes(id));
    return { room, players, r, imp: r.imposters[0], jesters: r.jesters, crew, lockAll };
  }

  it("every round has 3 jesters with the crew's question, never the imposter", () => {
    for (let g = 0; g < 50; g++) {
      const { room, r, imp, jesters } = deal();
      expect(jesters).toHaveLength(3);
      expect(jesters).not.toContain(imp);
      for (const j of jesters) {
        const v = room.playerView(j)!;
        expect(v.kind === "question" && v.question).toBe(r.main);
        expect(v.kind === "question" && v.jester).toBe(true);
      }
      const iv = room.playerView(imp)!;
      expect(iv.kind === "question" && iv.jester).toBeFalsy();
    }
  });

  it("a jester scores once per round when others vote for them; the voters get nothing", () => {
    const { room, r, jesters, crew, lockAll } = deal();
    lockAll();
    room.vote(crew[0], r.id, jesters[0]);
    room.vote(crew[1], r.id, jesters[0]);
    room.reveal(false); room.showImposter();
    expect(room.player(jesters[0])!.score).toBe(1); // 2 votes, still 1 point
    expect(room.player(jesters[1])!.score).toBe(0);
    expect(room.player(crew[0])!.score).toBe(0);
    const line = room.hostView(57).votes!.find((l) => l.voter === room.player(jesters[0])!.name)!;
    expect(line).toMatchObject({ role: "jester", received: 2, jesterPoint: true });
    const jv = room.playerView(jesters[0]) as Extract<ReturnType<Room["playerView"]>, { kind: "imposter" }>;
    expect(jv.youWereJester).toBe(true);
    expect(jv.result.votesForMe).toBe(2);
  });

  it("a jester who votes for the imposter and draws a vote scores twice; jesters can't vote for themselves", () => {
    const { room, r, imp, jesters, crew, lockAll } = deal();
    lockAll();
    room.vote(jesters[0], r.id, imp);
    room.vote(crew[0], r.id, jesters[0]);
    expect(() => room.vote(jesters[1], r.id, jesters[1])).toThrow(/yourself/);
    room.reveal(false); room.showImposter();
    expect(room.player(jesters[0])!.score).toBe(2);
    expect(room.player(jesters[1])!.score).toBe(0);
    expect(room.player(imp)!.score).toBe(0); // caught by jesters[0]
  });

  it("the TV learns who the jesters were only at Show imposter", () => {
    const { room, jesters, lockAll } = deal();
    lockAll(); room.reveal(false);
    const rv = room.hostView(57);
    expect(rv.jesterNames).toBeUndefined();
    expect(JSON.stringify(rv)).not.toMatch(/jester/i);
    room.showImposter();
    expect(room.hostView(57).jesterNames!.sort()).toEqual(jesters.map((j) => room.player(j)!.name).sort());
  });

  it("2 imposters with 10 players still get 3 jesters and leave crew", () => {
    const { room } = roomWith(10);
    room.updateSettings({ imposters: 2 });
    room.start();
    const r = room.round!;
    expect(r.imposters).toHaveLength(2);
    expect(r.jesters).toHaveLength(3);
    expect(r.jesters.some((j) => r.imposters.includes(j))).toBe(false);
  });
});

