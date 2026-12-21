// 20 simulated phones talking to the host engine over fake links.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { HostEngine, type Link } from "../shared/engine";
import { Room } from "../shared/room";
import type { HostView, QuestionBank, ToPhone } from "../shared/types";

const bank: QuestionBank = JSON.parse(readFileSync(new URL("../shared/questions.json", import.meta.url), "utf8"));

class Phone {
  inbox: ToPhone[] = [];
  seq = 0;
  link: Link;
  constructor(public engine: HostEngine, public id: string) {
    this.link = { id, send: (m) => this.inbox.push(JSON.parse(JSON.stringify(m))), close: () => {} };
    engine.open(this.link);
  }
  req(req: object) {
    const id = ++this.seq;
    this.engine.message(this.id, { t: "req", id, req });
    const res = this.inbox.find((m) => m.t === "res" && m.id === id);
    return (res as Extract<ToPhone, { t: "res" }>).res as any;
  }
  get state() { return [...this.inbox].reverse().find((m) => m.t === "state") as Extract<ToPhone, { t: "state" }> | undefined; }
  get raw() { return JSON.stringify(this.inbox); }
}

function setup(n: number) {
  let tv: HostView | null = null;
  const engine = new HostEngine(new Room("WPDZ", bank.pairs), bank.pairs, (v) => { tv = v; });
  const phones = Array.from({ length: n }, (_, i) => new Phone(engine, `link${i}`));
  phones.forEach((p, i) => expect(p.req({ type: "join", name: `P${i + 1}` }).ok).toBe(true));
  return { engine, phones, tv: () => tv! };
}

describe("host engine with 20 phones", () => {
  it("plays 3 rounds without leaking the other question or the role", () => {
    const { engine, phones, tv } = setup(20);
    const extra = new Phone(engine, "extra");
    expect(extra.req({ type: "join", name: "Extra" })).toEqual({ ok: false, error: "Room is full (20 players)." });

    for (let round = 1; round <= 3; round++) {
      phones.forEach((p) => (p.inbox = []));
      expect(engine.action(round === 1 ? { type: "start" } : { type: "next" }).ok).toBe(true);
      const { main, decoy } = engine.room.round!;
      // Every phone got exactly one state message with its own question.
      for (const p of phones) {
        expect(p.inbox.filter((m) => m.t === "state")).toHaveLength(1);
        const me = p.state!.state.me;
        expect(me.kind).toBe("question");
        const mine = me.kind === "question" ? me.question : "";
        const other = mine === main ? decoy : main;
        expect(p.raw).not.toContain(other);
        expect(p.raw).not.toMatch(/youWereImposter|imposterNames/);
      }
      expect(phones.filter((p) => (p.state!.state.me as any).question === decoy)).toHaveLength(1);
      expect(JSON.stringify(tv())).not.toContain(decoy);
      expect(JSON.stringify(tv())).not.toContain(main);

      const roundId = engine.room.round!.id;
      for (const p of phones) expect(p.req({ type: "lock", roundId }).ok).toBe(true);
      expect(tv().players.every((x) => x.locked)).toBe(true);
      expect(engine.action({ type: "reveal" }).ok).toBe(true);
      expect(phones.every((p) => (p.state!.state.me as any).main === main)).toBe(true);
      // Before Show imposter, the decoy reached only the imposter's phone.
      expect(phones.filter((p) => p.raw.includes(decoy))).toHaveLength(1);
      expect(engine.action({ type: "showImposter" }).ok).toBe(true);
      const imps = phones.filter((p) => (p.state!.state.me as any).youWereImposter);
      expect(imps).toHaveLength(1);
      expect(tv().imposterNames).toEqual([(imps[0].state!.state.me as any).name]);
    }
    expect(engine.action({ type: "end" }).ok).toBe(true);
    expect(tv().history).toHaveLength(3);
  });

  it("a phone that reconnects gets its seat and question back; the old link is signed out", () => {
    const { engine, phones } = setup(7);
    engine.action({ type: "start" });
    const seat = phones[0].inbox.find((m) => m.t === "res") as any;
    const { playerId, token } = seat.res;
    const before = (phones[0].state!.state.me as any).question;
    engine.closed("link0");
    const back = new Phone(engine, "link0b");
    expect(back.req({ type: "resume", playerId, token }).ok).toBe(true);
    expect((back.state!.state.me as any).question).toBe(before);
    const thief = new Phone(engine, "thief");
    expect(thief.req({ type: "resume", playerId, token: "wrong" }).ok).toBe(false);
    const second = new Phone(engine, "link0c");
    second.req({ type: "resume", playerId, token });
    expect(back.inbox.some((m) => m.t === "kicked")).toBe(true);
  });

  it("refuses bad messages and lock before joining", () => {
    const { engine } = setup(6);
    const p = new Phone(engine, "x");
    engine.message("x", { nonsense: true });
    engine.message("x", null);
    expect(p.inbox).toHaveLength(0);
    expect(p.req({ type: "lock", roundId: "r" }).ok).toBe(false);
    expect(p.req({ type: "nope" }).ok).toBe(false);
  });

  it("kick and remove sign the phone out", () => {
    const { engine, phones } = setup(6);
    const id = (phones[1].inbox.find((m) => m.t === "res") as any).res.playerId;
    engine.action({ type: "remove", playerId: id });
    expect(phones[1].inbox.at(-1)).toMatchObject({ t: "kicked" });
  });
});

describe("online rooms", () => {
  function online(n: number) {
    const engine = new HostEngine(new Room("WXYZ", bank.pairs, undefined, "online"), bank.pairs, () => {});
    const phones = Array.from({ length: n }, (_, i) => new Phone(engine, `o${i}`));
    phones.forEach((p, i) => expect(p.req({ type: "join", name: `P${i + 1}` }).ok).toBe(true));
    engine.room.hostId = engine.room.players[0].id;
    engine.broadcast();
    return { engine, phones };
  }

  it("shares answers only at Reveal and the imposter only at Show imposter", () => {
    const { engine, phones } = online(5);
    expect(phones[0].state!.state.table?.hostId).toBe(engine.room.players[0].id);
    expect(engine.action({ type: "start" }).ok).toBe(true);
    const roundId = engine.room.round!.id;
    const { decoy } = engine.room.round!;

    expect(phones[0].req({ type: "lock", roundId })).toEqual({ ok: false, error: "Type an answer first." });
    phones.forEach((p, i) => expect(p.req({ type: "lock", roundId, answer: `secret answer ${i}` }).ok).toBe(true));
    // Before Reveal, nobody else's answer reaches any phone, and no role does.
    for (const [i, p] of phones.entries()) {
      const latest = JSON.stringify(p.state!.state);
      for (let j = 0; j < phones.length; j++) if (j !== i) expect(latest).not.toContain(`secret answer ${j}`);
      expect(latest).not.toMatch(/imposterNames/);
    }
    expect(phones[0].state!.state.table!.players.every((x) => x.locked)).toBe(true);

    expect(engine.action({ type: "reveal" }).ok).toBe(true);
    const t = phones[1].state!.state.table!;
    expect(t.answers!.map((a) => a.answer)).toEqual(phones.map((_, i) => `secret answer ${i}`));
    expect(JSON.stringify(phones[1].state!.state.table)).not.toContain(decoy);
    expect(t.imposterNames).toBeUndefined();

    expect(engine.action({ type: "showImposter" }).ok).toBe(true);
    const after = phones[1].state!.state.table!;
    expect(after.imposterNames).toHaveLength(1);
    expect(after.decoy).toBe(decoy);
  });

  it("trims long answers to the answer length", () => {
    const { engine, phones } = online(4);
    engine.action({ type: "start" });
    const roundId = engine.room.round!.id;
    phones.forEach((p) => p.req({ type: "lock", roundId, answer: "x".repeat(500) }));
    engine.action({ type: "reveal" });
    expect(phones[0].state!.state.table!.answers![0].answer).toHaveLength(engine.room.settings.answerLength);
  });

  it("TV rooms never send answers or a table", () => {
    const { engine, phones } = setup(4);
    engine.action({ type: "start" });
    const roundId = engine.room.round!.id;
    phones.forEach((p) => p.req({ type: "lock", roundId, answer: "should stay on the phone" }));
    engine.action({ type: "reveal" });
    for (const p of phones) expect(p.raw).not.toContain("\"table\":");
    expect(JSON.stringify(engine.room.snapshot())).not.toContain("should stay on the phone");
  });

  it("restores mode, host and answers after a reload", () => {
    const { engine, phones } = online(4);
    engine.action({ type: "start" });
    const roundId = engine.room.round!.id;
    phones[0].req({ type: "lock", roundId, answer: "kept" });
    const back = Room.restore(JSON.parse(JSON.stringify(engine.room.snapshot())), bank.pairs);
    expect(back.mode).toBe("online");
    expect(back.hostId).toBe(engine.room.hostId);
    expect(back.round!.answers![engine.room.players[0].id]).toBe("kept");
  });
});
