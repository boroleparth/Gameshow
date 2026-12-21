// Glint's rules. Runs on the host device; every other device only sees views.
import { GameError, cleanName, newId, randomInt } from "../room";
import { CARDS, COLOURS, GEMS, PATRONS, cardById, patronById, type Card, type Colour, type Cost, type Gem, type Tier } from "./cards";
import type { BuyEvent, GlintView, LogLine, PublicCard, SeatView } from "./types";

export const MIN_SEATS = 2;
export const MAX_SEATS = 4;
export const WIN_FAME = 15;
export const MAX_GEMS = 10;
export const MAX_HELD = 3;
const TIERS: Tier[] = [1, 2, 3];

export type Pile = Record<Gem, number>;
const emptyPile = (): Pile => ({ ruby: 0, jade: 0, sapphire: 0, amber: 0, amethyst: 0, moon: 0 });

export interface Seat {
  id: string;
  name: string;
  token: string | null;
  connected: boolean;
  gems: Pile;
  cards: string[];                       // stalls opened (bought cards)
  held: { id: string; blind: boolean }[]; // cards held (reserved); blind = drawn face down from a deck
  patrons: string[];
}

export type Pending = null | { kind: "discard"; n: number } | { kind: "patron"; options: string[] };

export type Move =
  | { type: "take"; gems: Colour[] }
  | { type: "buy"; card: string }
  | { type: "hold"; card?: string; tier?: Tier }
  | { type: "discard"; gems: Gem[] }
  | { type: "patron"; id: string }
  | { type: "pass" };

export interface GlintSnapshot {
  game: "glint";
  code: string;
  mode: "online";
  phase: GlintPhase;
  hostId: string | null;
  players: Seat[];
  turn: number;
  round: number;
  decks: Record<Tier, string[]>;
  market: Record<Tier, (string | null)[]>;
  bank: Pile;
  patrons: string[];
  pending: Pending;
  lastRound: boolean;
  log: LogLine[];
  winners: string[];
  seq: number;
}
export type GlintPhase = "lobby" | "play" | "over";

type Rng = (n: number) => number;
function shuffle<T>(a: T[], rng: Rng): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) { const j = rng(i + 1); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}

export const bonusesOf = (s: Seat): Record<Colour, number> => {
  const b = { ruby: 0, jade: 0, sapphire: 0, amber: 0, amethyst: 0 };
  for (const id of s.cards) b[cardById.get(id)!.bonus]++;
  return b;
};
export const fameOf = (s: Seat) => s.cards.reduce((n, id) => n + cardById.get(id)!.fame, 0) + 3 * s.patrons.length;
export const gemCount = (p: Pile) => GEMS.reduce((n, g) => n + p[g], 0);

/** What paying for a card takes from a player's gems, or null if they can't afford it. */
export function payment(s: Seat, card: Card): Pile | null {
  const bonus = bonusesOf(s);
  const pay = emptyPile();
  let short = 0;
  for (const c of COLOURS) {
    const need = Math.max(0, (card.cost[c] ?? 0) - bonus[c]);
    const use = Math.min(need, s.gems[c]);
    pay[c] = use;
    short += need - use;
  }
  if (short > s.gems.moon) return null;
  pay.moon = short;
  return pay;
}

const meets = (s: Seat, need: Cost) => { const b = bonusesOf(s); return COLOURS.every((c) => b[c] >= (need[c] ?? 0)); };
const NAMES: Record<Gem, string> = { ruby: "ruby", jade: "jade", sapphire: "sapphire", amber: "amber", amethyst: "amethyst", moon: "moonstone" };
const list = (xs: string[]) => xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1];
const TIER_NAME: Record<Tier, string> = { 1: "cart", 2: "shop", 3: "palace" };

export class GlintRoom {
  readonly mode = "online" as const;
  code: string;
  phase: GlintPhase = "lobby";
  hostId: string | null = null;
  players: Seat[] = [];
  turn = 0;
  round = 1;
  decks: Record<Tier, string[]> = { 1: [], 2: [], 3: [] };
  market: Record<Tier, (string | null)[]> = { 1: [], 2: [], 3: [] };
  bank: Pile = emptyPile();
  patrons: string[] = [];
  pending: Pending = null;
  lastRound = false;
  log: LogLine[] = [];
  winners: string[] = [];
  seq = 0;
  lastBuy: BuyEvent | null = null; // not saved: only for animations

  constructor(code: string, private rng: Rng = randomInt) { this.code = code; }

  // ---------------------------------------------------------------- seats
  player(id: string) { return this.players.find((p) => p.id === id); }

  /** A new seat in the lobby, or, once the game is on, the seat of that name if its device is gone. */
  join(raw: string): Seat {
    const name = cleanName(raw);
    const same = this.players.find((p) => p.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (this.phase !== "lobby") {
      if (same && !same.connected) { same.token = newId(); return same; }
      throw new GameError(same ? "That seat is in use on another device. If that device is gone, ask the host to free your seat (Host menu)." : "This game has started. Only the players at the table can rejoin, with the same name.");
    }
    if (same) {
      if (same.connected) throw new GameError("Someone here already has that name. Add a letter.");
      same.token = newId();
      return same;
    }
    if (this.players.length >= MAX_SEATS) throw new GameError(`This table is full (${MAX_SEATS} players).`);
    const s: Seat = { id: newId(8), name, token: newId(), connected: false, gems: emptyPile(), cards: [], held: [], patrons: [] };
    this.players.push(s);
    if (!this.hostId) this.hostId = s.id;
    return s;
  }

  /** The host takes a seat out of the lobby. */
  remove(id: string) {
    if (this.phase !== "lobby") throw new GameError("Seats can only change before the game starts.");
    if (id === this.hostId) throw new GameError("The host can't leave their own room. Close it instead.");
    this.players = this.players.filter((p) => p.id !== id);
  }

  // ---------------------------------------------------------------- game flow
  start() {
    if (this.phase === "play") throw new GameError("The game is already on.");
    const n = this.players.length;
    if (n < MIN_SEATS) throw new GameError(`You need at least ${MIN_SEATS} players.`);
    this.players = shuffle(this.players, this.rng);
    for (const p of this.players) { p.gems = emptyPile(); p.cards = []; p.held = []; p.patrons = []; }
    const each = n === 2 ? 4 : n === 3 ? 5 : 7;
    this.bank = { ruby: each, jade: each, sapphire: each, amber: each, amethyst: each, moon: 5 };
    for (const t of TIERS) {
      const deck = shuffle(CARDS.filter((c) => c.tier === t).map((c) => c.id), this.rng);
      this.market[t] = deck.splice(0, 4);
      this.decks[t] = deck;
    }
    this.patrons = shuffle(PATRONS.map((p) => p.id), this.rng).slice(0, n + 1);
    this.lastBuy = null;
    this.turn = 0;
    this.round = 1;
    this.pending = null;
    this.lastRound = false;
    this.winners = [];
    this.log = [];
    this.phase = "play";
    this.note(null, `The night begins. ${this.players[0].name} goes first.`);
  }

  get current(): Seat | undefined { return this.phase === "play" ? this.players[this.turn] : undefined; }

  private note(who: string | null, text: string) {
    this.log.push({ n: ++this.seq, who, text });
    if (this.log.length > 30) this.log.shift();
  }

  /** A move by the player whose turn it is. */
  move(playerId: string, m: Move) {
    const me = this.current;
    if (!me) throw new GameError(this.phase === "over" ? "The game is over." : "The game hasn't started yet.");
    if (me.id !== playerId) throw new GameError(`It's ${me.name}'s turn.`);
    if (this.pending) {
      if (this.pending.kind === "discard" && m.type !== "discard") throw new GameError("Give back gems first.");
      if (this.pending.kind === "patron" && m.type !== "patron") throw new GameError("Pick which patron visits you first.");
    } else if (m.type === "discard" || m.type === "patron") throw new GameError("Nothing to choose right now.");

    switch (m.type) {
      case "take": this.take(me, m.gems); break;
      case "buy": this.buy(me, String(m.card)); break;
      case "hold": this.hold(me, m.card, m.tier); break;
      case "discard": this.discard(me, m.gems); break;
      case "patron": this.choosePatron(me, String(m.id)); return this.endTurn(me);
      case "pass":
        if (this.canAct(me)) throw new GameError("You still have a move: take gems, hold a card or open a stall.");
        this.note(me.id, `${me.name} had no move and passed.`);
        break;
      default: throw new GameError("Unknown move.");
    }
    this.afterAction(me);
  }

  private take(me: Seat, raw: unknown) {
    if (!Array.isArray(raw)) throw new GameError("Pick some gems.");
    const gems = raw.map(String) as Colour[];
    if (gems.some((g) => !COLOURS.includes(g))) throw new GameError("Moonstones only come from holding a card.");
    const kinds = new Set(gems);
    if (gems.length === 2 && kinds.size === 1) {
      if (this.bank[gems[0]] < 4) throw new GameError("You can take 2 of a kind only when the bank has 4 or more of it.");
    } else {
      if (kinds.size !== gems.length) throw new GameError("Take 3 different gems, or 2 of the same kind.");
      const open = COLOURS.filter((c) => this.bank[c] > 0).length;
      if (gems.length < 1 || gems.length > 3) throw new GameError("Take 3 different gems, or 2 of the same kind.");
      if (gems.length < Math.min(3, open)) throw new GameError(`Take ${Math.min(3, open)} different gems.`);
      if (gems.some((g) => this.bank[g] < 1)) throw new GameError("The bank is out of that gem.");
    }
    for (const g of gems) { this.bank[g]--; me.gems[g]++; }
    this.note(me.id, `${me.name} took ${list(gems.map((g) => NAMES[g]))}.`);
  }

  private findMarket(id: string): Tier | null {
    for (const t of TIERS) if (this.market[t].includes(id)) return t;
    return null;
  }

  private refill(t: Tier, id: string) {
    const i = this.market[t].indexOf(id);
    this.market[t][i] = this.decks[t].shift() ?? null;
  }

  private buy(me: Seat, id: string) {
    const card = cardById.get(id);
    if (!card) throw new GameError("That card isn't on the table.");
    const fromMarket = this.findMarket(id);
    const heldAt = me.held.findIndex((h) => h.id === id);
    if (fromMarket === null && heldAt < 0) throw new GameError("That card isn't on the table.");
    const pay = payment(me, card);
    if (!pay) throw new GameError("You can't afford that stall yet.");
    for (const g of GEMS) { me.gems[g] -= pay[g]; this.bank[g] += pay[g]; }
    me.cards.push(id);
    const slot = fromMarket !== null ? this.market[fromMarket].indexOf(id) : heldAt;
    this.lastBuy = { seq: this.seq + 1, who: me.id, card: { ...card }, from: fromMarket !== null ? "market" : "held", tier: card.tier, slot, pay: { ...pay } };
    if (fromMarket !== null) this.refill(fromMarket, id);
    else me.held.splice(heldAt, 1);
    const fame = card.fame ? ` (+${card.fame} fame)` : "";
    this.note(me.id, `${me.name} opened a ${NAMES[card.bonus]} ${TIER_NAME[card.tier]}${fame}.`);
  }

  private hold(me: Seat, cardId: unknown, tier: unknown) {
    if (me.held.length >= MAX_HELD) throw new GameError(`You can hold ${MAX_HELD} cards at most.`);
    let what: string;
    if (cardId) {
      const id = String(cardId);
      const t = this.findMarket(id);
      if (t === null) throw new GameError("That card isn't on the table.");
      me.held.push({ id, blind: false });
      this.refill(t, id);
      what = `a ${NAMES[cardById.get(id)!.bonus]} ${TIER_NAME[t]}`;
    } else {
      const t = Number(tier) as Tier;
      if (!TIERS.includes(t)) throw new GameError("Pick a card or a deck.");
      const id = this.decks[t].shift();
      if (!id) throw new GameError("That deck is empty.");
      me.held.push({ id, blind: true });
      what = `a ${TIER_NAME[t]} from the deck`;
    }
    const moon = this.bank.moon > 0;
    if (moon) { this.bank.moon--; me.gems.moon++; }
    this.note(me.id, `${me.name} held ${what}${moon ? " and took a moonstone" : ""}.`);
  }

  private discard(me: Seat, raw: unknown) {
    const p = this.pending;
    if (!p || p.kind !== "discard") throw new GameError("Nothing to give back.");
    if (!Array.isArray(raw) || raw.length !== p.n) throw new GameError(`Give back exactly ${p.n}.`);
    const gems = raw.map(String) as Gem[];
    const left = { ...me.gems };
    for (const g of gems) { if (!GEMS.includes(g) || left[g] < 1) throw new GameError("You don't have those gems."); left[g]--; }
    for (const g of gems) { me.gems[g]--; this.bank[g]++; }
    this.pending = null;
    this.note(me.id, `${me.name} gave back ${list(gems.map((g) => NAMES[g]))}.`);
  }

  private choosePatron(me: Seat, id: string) {
    const p = this.pending;
    if (!p || p.kind !== "patron" || !p.options.includes(id)) throw new GameError("Pick one of the patrons shown.");
    this.pending = null;
    this.visit(me, id);
  }

  private visit(me: Seat, id: string) {
    this.patrons = this.patrons.filter((x) => x !== id);
    me.patrons.push(id);
    this.note(me.id, `${patronById.get(id)!.name} visits ${me.name} (+3 fame).`);
  }

  /** After the main action: give back extra gems, then patrons, then the next turn. */
  private afterAction(me: Seat) {
    const over = gemCount(me.gems) - MAX_GEMS;
    if (over > 0) { this.pending = { kind: "discard", n: over }; return; }
    const options = this.patrons.filter((id) => meets(me, patronById.get(id)!.need));
    if (options.length > 1) { this.pending = { kind: "patron", options }; return; }
    if (options.length === 1) this.visit(me, options[0]);
    this.endTurn(me);
  }

  /** Called again after a discard, from move(): finishes the turn. */
  private endTurn(me: Seat) {
    if (this.pending) return;
    if (!this.lastRound && fameOf(me) >= WIN_FAME) {
      this.lastRound = true;
      if (this.turn < this.players.length - 1) this.note(null, `${me.name} reached ${WIN_FAME} fame. Last round: everyone after them plays once more.`);
    }
    this.advance();
  }

  private advance() {
    this.turn++;
    if (this.turn >= this.players.length) {
      if (this.lastRound) return this.finish();
      this.turn = 0;
      this.round++;
    }
  }

  /** Host: skip the turn of a player who isn't here. */
  skipTurn() {
    const me = this.current;
    if (!me) throw new GameError("No turn to skip.");
    if (this.pending?.kind === "discard") {
      // Give back their most plentiful gems for them.
      const back: Gem[] = [];
      const left = { ...me.gems };
      for (let i = 0; i < this.pending.n; i++) { const g = GEMS.reduce((a, b) => (left[b] > left[a] ? b : a)); left[g]--; back.push(g); }
      for (const g of back) { me.gems[g]--; this.bank[g]++; }
    } else if (this.pending?.kind === "patron") {
      this.visit(me, this.pending.options[0]);
    }
    this.pending = null;
    this.note(null, `The host skipped ${me.name}'s turn.`);
    this.endTurn(me);
  }

  private finish() {
    this.phase = "over";
    this.pending = null;
    const score = (s: Seat) => [fameOf(s), -s.cards.length];
    const best = this.players.map(score).reduce((a, b) => (b[0] > a[0] || (b[0] === a[0] && b[1] > a[1]) ? b : a));
    this.winners = this.players.filter((p) => { const s = score(p); return s[0] === best[0] && s[1] === best[1]; }).map((p) => p.id);
    this.note(null, `The night is over. ${list(this.winners.map((id) => this.player(id)!.name))} ${this.winners.length > 1 ? "share the win" : "wins"}.`);
  }

  /** Host: back to the lobby with the same seats, for another game. */
  newGame() {
    this.lastBuy = null;
    this.phase = "lobby";
    this.pending = null;
    this.lastRound = false;
    this.winners = [];
    this.log = [];
    for (const p of this.players) { p.gems = emptyPile(); p.cards = []; p.held = []; p.patrons = []; }
  }

  /** Host ends the game early: scores as they stand. */
  end() {
    if (this.phase !== "play") throw new GameError("No game to end.");
    this.finish();
  }

  /** Is there any legal main action? */
  canAct(me: Seat): boolean {
    if (COLOURS.some((c) => this.bank[c] > 0)) return true;
    if (me.held.length < MAX_HELD && (TIERS.some((t) => this.decks[t].length) || TIERS.some((t) => this.market[t].some(Boolean)))) return true;
    const mine = [...me.held.map((h) => h.id), ...TIERS.flatMap((t) => this.market[t].filter((x): x is string => !!x))];
    return mine.some((id) => payment(me, cardById.get(id)!));
  }

  // ---------------------------------------------------------------- views
  /** What one player may see. showAll (one-screen mode): every held card face up. */
  view(forId: string | null, showAll = false): GlintView {
    const pub = (id: string): PublicCard => ({ ...cardById.get(id)! });
    const seat = (s: Seat): SeatView => ({
      id: s.id, name: s.name, connected: s.connected,
      gems: { ...s.gems }, bonus: bonusesOf(s), fame: fameOf(s), cards: s.cards.length,
      held: s.held.map((h) => (h.blind && !showAll && s.id !== forId && this.phase !== "over" ? { hidden: true, tier: cardById.get(h.id)!.tier } : pub(h.id))),
      patrons: s.patrons.map((id) => patronById.get(id)!),
    });
    return {
      phase: this.phase,
      code: this.code,
      hostId: this.hostId,
      you: forId,
      players: this.players.map(seat),
      turn: this.phase === "play" ? this.players[this.turn]?.id ?? null : null,
      round: this.round,
      market: { 1: this.market[1].map((x) => (x ? pub(x) : null)), 2: this.market[2].map((x) => (x ? pub(x) : null)), 3: this.market[3].map((x) => (x ? pub(x) : null)) },
      decks: { 1: this.decks[1].length, 2: this.decks[2].length, 3: this.decks[3].length },
      bank: { ...this.bank },
      patrons: this.patrons.map((id) => patronById.get(id)!),
      pending: this.phase === "play" && this.current?.id === forId ? this.pending : null,
      waitingOn: this.pending ? this.pending.kind : null,
      lastRound: this.lastRound,
      log: this.log.slice(-8),
      winners: this.winners,
      canPass: this.phase === "play" && !!this.current && this.current.id === forId && !this.pending && !this.canAct(this.current),
      lastBuy: this.lastBuy,
    };
  }

  // ---------------------------------------------------------------- saving
  snapshot(): GlintSnapshot {
    return JSON.parse(JSON.stringify({
      game: "glint", code: this.code, mode: "online", phase: this.phase, hostId: this.hostId, players: this.players, turn: this.turn, round: this.round,
      decks: this.decks, market: this.market, bank: this.bank, patrons: this.patrons, pending: this.pending, lastRound: this.lastRound,
      log: this.log, winners: this.winners, seq: this.seq,
    }));
  }

  static restore(s: GlintSnapshot, rng?: Rng): GlintRoom {
    const r = new GlintRoom(s.code, rng);
    Object.assign(r, {
      phase: s.phase, hostId: s.hostId, players: s.players.map((p) => ({ ...p, connected: false })), turn: s.turn, round: s.round,
      decks: s.decks, market: s.market, bank: s.bank, patrons: s.patrons, pending: s.pending, lastRound: s.lastRound,
      log: s.log ?? [], winners: s.winners ?? [], seq: s.seq ?? 0,
    });
    return r;
  }
}
