import { describe, expect, it } from "vitest";
import { GlintRoom, gemCount, payment, fameOf, type Move } from "../shared/glint/game";
import { CARDS, COLOURS, GEMS, PATRONS, cardById } from "../shared/glint/cards";
import { GlintEngine } from "../shared/glint/engine";

/** A small seeded generator so games replay the same way. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return (n: number) => { s = (s * 1664525 + 1013904223) >>> 0; return s % n; };
}

function table(n: number, seed = 1) {
  const r = new GlintRoom("TEST", seeded(seed));
  for (let i = 0; i < n; i++) r.join(`P${i + 1}`);
  r.start();
  return r;
}

const total = (r: GlintRoom) => {
  const t: Record<string, number> = {};
  for (const g of GEMS) t[g] = r.bank[g] + r.players.reduce((n, p) => n + p.gems[g], 0);
  return t;
};

/** A simple player: buy the dearest card it can, else take gems, else hold, else pass. */
function botMove(r: GlintRoom, rng: (n: number) => number): Move {
  const me = r.current!;
  if (r.pending?.kind === "discard") {
    const out: string[] = []; const left = { ...me.gems };
    for (let i = 0; i < r.pending.n; i++) { const g = GEMS.filter((x) => left[x] > 0)[0]; left[g]--; out.push(g); }
    return { type: "discard", gems: out as never };
  }
  if (r.pending?.kind === "patron") return { type: "patron", id: r.pending.options[0] };
  const options = [...me.held.map((h) => h.id), ...[1, 2, 3].flatMap((t) => r.market[t as 1].filter(Boolean) as string[])];
  const affordable = options.filter((id) => payment(me, cardById.get(id)!)).sort((a, b) => cardById.get(b)!.fame - cardById.get(a)!.fame);
  if (affordable.length && rng(4) > 0) return { type: "buy", card: affordable[0] };
  const open = COLOURS.filter((c) => r.bank[c] > 0);
  if (open.length && rng(5) > 0) {
    const twin = COLOURS.find((c) => r.bank[c] >= 4);
    if (twin && rng(3) === 0) return { type: "take", gems: [twin, twin] };
    const pick = [...open].sort(() => rng(3) - 1).slice(0, 3);
    return { type: "take", gems: pick.length >= Math.min(3, open.length) ? pick : open.slice(0, 3) };
  }
  if (me.held.length < 3) {
    const card = r.market[1].find(Boolean);
    if (card) return { type: "hold", card };
    if (r.decks[2].length) return { type: "hold", tier: 2 };
  }
  if (affordable.length) return { type: "buy", card: affordable[0] };
  if (open.length) return { type: "take", gems: open.slice(0, Math.min(3, open.length)) };
  return { type: "pass" };
}

describe("Glint cards", () => {
  it("has 40 carts, 30 shops, 20 palaces and 10 patrons", () => {
    expect(CARDS.filter((c) => c.tier === 1)).toHaveLength(40);
    expect(CARDS.filter((c) => c.tier === 2)).toHaveLength(30);
    expect(CARDS.filter((c) => c.tier === 3)).toHaveLength(20);
    expect(new Set(CARDS.map((c) => c.id)).size).toBe(90);
    expect(PATRONS).toHaveLength(10);
    for (const c of COLOURS) expect(CARDS.filter((k) => k.bonus === c)).toHaveLength(18);
  });

  it("has no two cards alike, and no colour's stalls lean on one other colour", () => {
    expect(new Set(CARDS.map((c) => `${c.tier}${c.bonus}${JSON.stringify(c.cost)}`)).size).toBe(90);
    for (const t of [1, 2, 3]) {
      // gems of each colour asked for, summed over a tier: every colour about as wanted as the others
      const asked = Object.fromEntries(COLOURS.map((c) => [c, 0]));
      for (const k of CARDS.filter((x) => x.tier === t)) {
        for (const [c, n] of Object.entries(k.cost)) asked[c] += n!;
        // nothing costs more than 14 or fewer than 3
        const total = Object.values(k.cost).reduce((a, b) => a + b!, 0);
        expect(total).toBeGreaterThanOrEqual(3);
        expect(total).toBeLessThanOrEqual(14);
      }
      const v = Object.values(asked);
      expect(Math.max(...v) - Math.min(...v)).toBeLessThanOrEqual(3);
      // one colour's stalls never ask for more than 13 gems of a single other colour in a tier
      for (const b of COLOURS) for (const c of COLOURS) {
        if (b === c) continue;
        const n = CARDS.filter((x) => x.tier === t && x.bonus === b).reduce((a, x) => a + (x.cost[c] ?? 0), 0);
        expect(n).toBeLessThanOrEqual(13);
      }
    }
  });
});

describe("Glint setup", () => {
  it.each([[2, 4], [3, 5], [4, 7]])("%i players get %i of each gem, 5 moonstones and players + 1 patrons", (n, each) => {
    const r = table(n);
    for (const c of COLOURS) expect(r.bank[c]).toBe(each);
    expect(r.bank.moon).toBe(5);
    expect(r.patrons).toHaveLength(n + 1);
    for (const t of [1, 2, 3] as const) expect(r.market[t]).toHaveLength(4);
  });
  it("needs 2 to 4 players", () => {
    const r = new GlintRoom("TEST");
    r.join("Solo");
    expect(() => r.start()).toThrow(/at least 2/);
    for (const n of ["B", "C", "D"]) r.join(n);
    expect(() => r.join("E")).toThrow(/full/);
  });
});

describe("Glint moves", () => {
  it("takes 3 different gems, or 2 of a kind only from a pile of 4+", () => {
    const r = table(2);
    const a = r.current!.id;
    expect(() => r.move(a, { type: "take", gems: ["ruby", "ruby", "jade"] })).toThrow();
    expect(() => r.move(a, { type: "take", gems: ["ruby", "jade"] })).toThrow(/3 different/);
    r.move(a, { type: "take", gems: ["ruby", "ruby"] }); // 2-player bank has exactly 4
    const b = r.current!.id;
    expect(b).not.toBe(a);
    expect(() => r.move(b, { type: "take", gems: ["ruby", "ruby"] })).toThrow(/4 or more/);
    expect(() => r.move(a, { type: "take", gems: ["jade", "sapphire", "amber"] })).toThrow(/turn/);
    r.move(b, { type: "take", gems: ["jade", "sapphire", "amber"] });
    expect(r.bank.ruby).toBe(2);
  });

  it("never lets anyone take moonstones directly", () => {
    const r = table(2);
    expect(() => r.move(r.current!.id, { type: "take", gems: ["moon" as never] })).toThrow(/Moonstones/);
  });

  it("holding gives a moonstone, caps at 3, and hides blind draws from others", () => {
    const r = table(2);
    const me = r.current!;
    const other = r.players.find((p) => p !== me)!;
    r.move(me.id, { type: "hold", tier: 3 });
    expect(me.gems.moon).toBe(1);
    expect(r.view(other.id).players.find((p) => p.id === me.id)!.held[0]).toEqual({ hidden: true, tier: 3 });
    expect(r.view(me.id).players.find((p) => p.id === me.id)!.held[0]).toHaveProperty("bonus");
    r.move(other.id, { type: "take", gems: ["ruby", "jade", "sapphire"] });
    r.move(me.id, { type: "hold", card: r.market[1][0]! });
    r.move(other.id, { type: "take", gems: ["ruby", "jade", "sapphire"] });
    r.move(me.id, { type: "hold", card: r.market[2][0]! });
    expect(r.market[2][0]).toBeTruthy(); // refilled
    r.move(other.id, { type: "take", gems: ["ruby", "jade", "sapphire"] });
    expect(() => r.move(me.id, { type: "hold", tier: 1 })).toThrow(/3 cards/);
  });

  it("makes you give back gems above 10 before the turn passes", () => {
    const r = table(4);
    const me = r.current!;
    me.gems = { ruby: 3, jade: 3, sapphire: 3, amber: 0, amethyst: 0, moon: 0 };
    for (const g of ["ruby", "jade", "sapphire"] as const) r.bank[g] -= 3;
    r.move(me.id, { type: "take", gems: ["amber", "amethyst", "ruby"] });
    expect(r.pending).toEqual({ kind: "discard", n: 2 });
    expect(r.current).toBe(me);
    expect(() => r.move(me.id, { type: "take", gems: ["jade", "sapphire", "amber"] })).toThrow(/Give back/);
    expect(() => r.move(me.id, { type: "discard", gems: ["moon", "ruby"] })).toThrow();
    r.move(me.id, { type: "discard", gems: ["ruby", "jade"] });
    expect(gemCount(me.gems)).toBe(10);
    expect(r.current).not.toBe(me);
  });

  it("pays with stall discounts first and moonstones for the rest", () => {
    const r = table(2);
    const me = r.current!;
    const card = cardById.get(r.market[1][0]!)!;
    me.gems = { ruby: 0, jade: 0, sapphire: 0, amber: 0, amethyst: 0, moon: 0 };
    const need = COLOURS.reduce((n, c) => n + (card.cost[c] ?? 0), 0);
    expect(payment(me, card)).toBeNull();
    me.gems.moon = need;
    r.bank.moon -= need;
    r.move(me.id, { type: "buy", card: card.id });
    expect(me.cards).toEqual([card.id]);
    expect(me.gems.moon).toBe(0);
    expect(r.bank.moon).toBe(5);
  });

  it("a patron visits on its own once your stalls match", () => {
    const r = table(2);
    const me = r.current!;
    const p = PATRONS.find((x) => r.patrons.includes(x.id))!;
    for (const [c, n] of Object.entries(p.need)) for (let i = 0; i < n!; i++) me.cards.push(CARDS.find((k) => k.bonus === c && k.fame === 0 && !me.cards.includes(k.id))!.id);
    r.move(me.id, { type: "take", gems: ["ruby", "jade", "sapphire"] });
    expect(me.patrons).toContain(p.id);
    expect(r.patrons).not.toContain(p.id);
  });
});

describe("Glint ending", () => {
  it("finishes the round after someone reaches 15, so everyone gets equal turns", () => {
    const r = table(3);
    const [a, b, c] = r.players;
    a.cards.push(...CARDS.filter((k) => k.tier === 3 && k.fame === 5).slice(0, 3).map((k) => k.id)); // 15 fame
    r.move(a.id, { type: "take", gems: ["ruby", "jade", "sapphire"] });
    expect(r.lastRound).toBe(true);
    expect(r.phase).toBe("play");
    r.move(b.id, { type: "take", gems: ["ruby", "jade", "sapphire"] });
    r.move(c.id, { type: "take", gems: ["ruby", "jade", "sapphire"] });
    expect(r.phase).toBe("over");
    expect(r.winners).toEqual([a.id]);
  });

  it("breaks a tie on fame with fewer stalls", () => {
    const r = table(2);
    const [a, b] = r.players;
    a.cards.push(...CARDS.filter((k) => k.tier === 3 && k.fame === 5).slice(0, 3).map((k) => k.id));
    b.cards.push(...CARDS.filter((k) => k.tier === 3 && k.fame === 4).slice(0, 3).map((k) => k.id), ...CARDS.filter((k) => k.tier === 3 && k.fame === 3).slice(0, 1).map((k) => k.id));
    expect(fameOf(a)).toBe(15);
    expect(fameOf(b)).toBe(15);
    r.move(a.id, { type: "take", gems: ["ruby", "jade", "sapphire"] });
    r.move(b.id, { type: "take", gems: ["ruby", "jade", "sapphire"] });
    expect(r.winners).toEqual([a.id]);
  });
});

describe("Glint seats", () => {
  it("lets a player rejoin by name once the game is on, but no newcomers", () => {
    const r = table(2);
    expect(() => r.join("Stranger")).toThrow(/started/);
    const p = r.players[0];
    const old = p.token;
    expect(r.join(p.name).id).toBe(p.id);
    expect(p.token).not.toBe(old);
  });

  it("survives a save and restore mid-game", () => {
    const r = table(3, 7);
    r.move(r.current!.id, { type: "take", gems: ["ruby", "jade", "sapphire"] });
    const back = GlintRoom.restore(r.snapshot());
    expect(back.view(null)).toEqual({ ...r.view(null), players: r.view(null).players.map((p) => ({ ...p, connected: false })) });
  });
});

describe("Glint host freeing a seat", () => {
  it("lets a player whose phone froze rejoin on another device", () => {
    const room = new GlintRoom("TEST", seeded(3));
    const engine = new GlintEngine(room, () => {});
    const sent: Record<string, unknown[]> = {};
    let n = 0;
    const link = (id: string) => { sent[id] = []; engine.open({ id, send: (m) => sent[id].push(m), close: () => {} }); return id; };
    const req = (linkId: string, req: unknown) => { engine.message(linkId, { t: "req", id: ++n, req }); const last = sent[linkId].filter((m) => (m as { t: string }).t === "res").pop() as { res: { ok: boolean; error?: string } }; return last.res; };
    const h = link("host"), a = link("a");
    expect(req(h, { type: "join", name: "Host" }).ok).toBe(true);
    expect(req(a, { type: "join", name: "Asha" }).ok).toBe(true);
    expect(req(h, { type: "glintHost", action: { type: "start" } }).ok).toBe(true);
    // Asha's phone froze: its link never closed, so her seat still looks taken.
    const b = link("b");
    expect(req(b, { type: "join", name: "Asha" }).error).toMatch(/in use/);
    // Only the host can free it.
    const asha = room.players.find((p) => p.name === "Asha")!;
    expect(req(a, { type: "glintHost", action: { type: "release", playerId: asha.id } }).ok).toBe(false);
    expect(req(h, { type: "glintHost", action: { type: "release", playerId: asha.id } }).ok).toBe(true);
    expect(sent.a.some((m) => (m as { t: string }).t === "kicked")).toBe(true);
    expect(asha.connected).toBe(false);
    expect(req(b, { type: "join", name: "Asha" }).ok).toBe(true);
    expect(asha.connected).toBe(true);
    expect(req(h, { type: "glintHost", action: { type: "release", playerId: room.hostId } }).ok).toBe(false);
  });
});

describe("Glint full games", () => {
  it.each([2, 3, 4])("simple bots finish 40 games with %i players, keeping every gem and card", (n) => {
    for (let seed = 1; seed <= 40; seed++) {
      const r = table(n, seed * 31 + n);
      const rng = seeded(seed);
      const start = total(r);
      let steps = 0;
      while (r.phase === "play" && steps++ < 2000) {
        r.move(r.current!.id, botMove(r, rng));
        expect(total(r)).toEqual(start);
        for (const p of r.players) if (r.current !== p || !r.pending) expect(gemCount(p.gems)).toBeLessThanOrEqual(10);
        for (const g of GEMS) expect(r.bank[g]).toBeGreaterThanOrEqual(0);
      }
      expect(r.phase).toBe("over");
      const cards = [1, 2, 3].flatMap((t) => [...r.decks[t as 1], ...(r.market[t as 1].filter(Boolean) as string[])]);
      const owned = r.players.flatMap((p) => [...p.cards, ...p.held.map((h) => h.id)]);
      expect(new Set([...cards, ...owned]).size).toBe(90);
      expect(cards.length + owned.length).toBe(90);
      expect(r.winners.length).toBeGreaterThan(0);
    }
  });
});
