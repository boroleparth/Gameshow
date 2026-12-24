// Poor Taste's rules. Runs on the host device; every other device only sees views.
import { GameError, cleanName, newId, randomInt } from "../room";
import deck from "./deck.json";
import {
  HAND_SIZE, MAX_SEATS, MIN_SEATS, POINTS_CHOICES, TIME_CHOICES,
  type TasteMove, type TastePhase, type TasteSettings, type TasteView,
} from "./types";

export const QUESTIONS = deck.questions as [string, number][];
export const ANSWERS = deck.answers as string[];

/** A device that drops out for this long is treated as gone. Shorter gaps are reloads and locked phones. */
export const GRACE_MS = 20_000;
/** The last answer gets a moment to land before the judging starts. */
export const LAND_MS = 1_400;

export interface TasteSeat {
  id: string;
  name: string;
  token: string | null;
  connected: boolean;
  goneAt: number | null; // when the device dropped out
  hand: number[];
  score: number;
  inRound: boolean;
}

interface Play { seat: string; cards: number[] }

export interface TasteSnapshot {
  game: "taste";
  code: string;
  mode: "online";
  phase: TastePhase;
  hostId: string | null;
  settings: TasteSettings;
  players: TasteSeat[];
  round: number;
  judge: string | null;
  question: number | null;
  plays: Play[];
  opened: number[];
  focus: number | null;
  picked: number | null;
  deadline: number | null;
  result: TasteView["result"];
  answers: number[];
  spent: number[];
  questions: number[];
}

type Rng = (n: number) => number;
function shuffle<T>(a: T[], rng: Rng): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) { const j = rng(i + 1); [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

export class TasteRoom {
  readonly mode = "online" as const;
  code: string;
  phase: TastePhase = "lobby";
  hostId: string | null = null;
  settings: TasteSettings = { points: 7, seconds: 60 };
  players: TasteSeat[] = [];
  round = 0;
  judge: string | null = null;
  question: number | null = null;
  plays: Play[] = [];             // the answers on the table; shuffled before the judge opens them
  opened: number[] = [];          // which plays are face up, in the order they were opened
  focus: number | null = null;
  picked: number | null = null;
  deadline: number | null = null; // when answering ends
  result: TasteView["result"] = null;
  private landAt: number | null = null; // everyone has answered: judging starts then
  private answers: number[] = [];   // answer pile
  private spent: number[] = [];     // played answers, shuffled back in when the pile runs out
  private questions: number[] = [];

  constructor(code: string, private rng: Rng = randomInt, private now: () => number = Date.now) { this.code = code; }

  // ---------------------------------------------------------------- seats
  player(id: string | null) { return this.players.find((p) => p.id === id); }

  /** Takes a new seat (also mid-game: they play from the next round), or the seat of that name if its device is gone. */
  join(raw: string): TasteSeat {
    const name = cleanName(raw);
    const same = this.players.find((p) => p.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (same) {
      if (same.connected) {
        throw new GameError(this.phase === "lobby"
          ? "Someone here already has that name. Add a letter."
          : "That name is in use on another device. If that device is gone, ask the host to free the seat (Menu).");
      }
      same.token = newId();
      return same;
    }
    if (this.players.length >= MAX_SEATS) throw new GameError(`This table is full (${MAX_SEATS} players).`);
    const s: TasteSeat = { id: newId(8), name, token: newId(), connected: false, goneAt: null, hand: [], score: 0, inRound: false };
    this.players.push(s);
    if (!this.hostId) this.hostId = s.id;
    if (this.phase !== "lobby" && this.phase !== "over") this.fill(s);
    return s;
  }

  /** The host takes a seat away: anyone in the lobby, or, during a game, someone whose device is gone. */
  remove(id: string) {
    const p = this.player(id);
    if (!p) return;
    if (id === this.hostId) throw new GameError("The host can't leave their own room. Close it instead.");
    if (this.phase !== "lobby" && p.connected) throw new GameError("Free their seat first.");
    if (id === this.judge && (this.phase === "choose" || this.phase === "judge")) this.drop(`${p.name} was judging and left the table.`);
    this.spent.push(...p.hand);
    p.hand = [];
    this.players = this.players.filter((x) => x !== p);
  }

  /** Which seats have a live device right now. */
  setConnected(live: Set<string>) {
    for (const p of this.players) {
      const on = live.has(p.id);
      if (on) p.goneAt = null;
      else if (p.connected || p.goneAt === null) p.goneAt = this.now();
      p.connected = on;
    }
  }

  private gone(p: TasteSeat | undefined) { return !p || (!p.connected && (p.goneAt === null || this.now() - p.goneAt >= GRACE_MS)); }

  // ---------------------------------------------------------------- piles
  private drawAnswer(): number | undefined {
    if (!this.answers.length) { this.answers = shuffle(this.spent, this.rng); this.spent = []; }
    return this.answers.pop();
  }
  private fill(p: TasteSeat) {
    while (p.hand.length < HAND_SIZE) {
      const c = this.drawAnswer();
      if (c === undefined) break;
      p.hand.push(c);
    }
  }

  // ---------------------------------------------------------------- game flow
  setSettings(s: Partial<TasteSettings>) {
    if (this.phase !== "lobby") throw new GameError("Settings can only change in the lobby.");
    if (s.points !== undefined) {
      if (!POINTS_CHOICES.includes(s.points)) throw new GameError("Pick one of the listed points.");
      this.settings.points = s.points;
    }
    if (s.seconds !== undefined) {
      if (!TIME_CHOICES.includes(s.seconds)) throw new GameError("Pick one of the listed times.");
      this.settings.seconds = s.seconds;
    }
  }

  start() {
    if (this.phase !== "lobby" && this.phase !== "over") throw new GameError("The game is already on.");
    const here = this.players.filter((p) => p.connected);
    if (here.length < MIN_SEATS) throw new GameError(`You need at least ${MIN_SEATS} players.`);
    // Seats nobody came back to don't get a place in the new game.
    this.players = this.players.filter((p) => p.connected || p.id === this.hostId);
    this.answers = shuffle(range(ANSWERS.length), this.rng);
    this.questions = shuffle(range(QUESTIONS.length), this.rng);
    this.spent = [];
    for (const p of this.players) { p.hand = []; p.score = 0; p.inRound = false; }
    this.round = 0;
    this.deal(here[this.rng(here.length)].id);
  }

  toLobby() {
    if (this.phase === "lobby") return;
    this.clearTable();
    for (const p of this.players) { p.hand = []; p.score = 0; p.inRound = false; }
    this.players = this.players.filter((p) => p.connected || p.id === this.hostId);
    this.judge = null;
    this.result = null;
    this.round = 0;
    this.phase = "lobby";
  }

  private clearTable() {
    this.plays = [];
    this.opened = [];
    this.focus = null;
    this.picked = null;
    this.deadline = null;
    this.landAt = null;
    this.question = null;
  }

  /** A new round: everyone draws back to 10 and a new question goes up. */
  private deal(judge: string) {
    this.clearTable();
    this.result = null;
    this.round++;
    this.judge = judge;
    for (const p of this.players) {
      this.fill(p);
      p.inRound = !this.gone(p);
    }
    if (!this.questions.length) this.questions = shuffle(range(QUESTIONS.length), this.rng);
    this.question = this.questions.pop()!;
    this.deadline = this.settings.seconds === null ? null : this.now() + this.settings.seconds * 1000;
    this.phase = "choose";
  }

  /** The round's winner, or, if they left or nobody won, the next connected player after the last judge. */
  nextJudge(): TasteSeat | undefined {
    const w = this.result?.winner ? this.player(this.result.winner) : undefined;
    if (w && !this.gone(w)) return w;
    const from = this.players.findIndex((p) => p.id === (w ?? this.player(this.judge))?.id);
    for (let i = 1; i <= this.players.length; i++) {
      const p = this.players[(from + i + this.players.length) % this.players.length];
      if (p.connected) return p;
    }
    return undefined;
  }

  /** Ends the round with no point. The answers on the table go back to the players who gave them. */
  private drop(reason: string) {
    for (const play of this.plays) (this.player(play.seat)?.hand ?? this.spent).push(...play.cards); // spent: their owner left the table
    const q = this.question;
    this.clearTable();
    this.question = q;
    this.result = { winner: null, cards: [], reason };
    this.phase = "result";
  }

  skipRound() {
    if (this.phase !== "choose" && this.phase !== "judge") throw new GameError("There's no round to skip right now.");
    this.drop("The host skipped this round.");
  }

  private hasPlayed(id: string) { return this.plays.some((p) => p.seat === id); }
  private waitingFor() { return this.players.filter((p) => p.inRound && p.id !== this.judge && !this.hasPlayed(p.id) && !this.gone(p)); }

  private closeAnswers() {
    if (this.plays.length < 2) return this.drop(this.plays.length ? "Only one answer came in." : "No answers came in.");
    this.plays = shuffle(this.plays, this.rng);
    this.deadline = null;
    this.landAt = null;
    this.phase = "judge";
  }

  /**
   * Moves the game on when time has passed or a device is gone for good.
   * Returns when it next needs a look, or null when only a move can change anything.
   */
  tick(): number | null {
    const t = this.now();
    if (this.phase === "result") {
      // If the winner doesn't come back, someone else judges: devices need to hear it.
      const w = this.result?.winner ? this.player(this.result.winner) : undefined;
      return w && !w.connected && !this.gone(w) ? w.goneAt! + GRACE_MS : null;
    }
    if (this.phase !== "choose" && this.phase !== "judge") return null;
    const judge = this.player(this.judge);
    if (this.gone(judge)) { this.drop(`${judge?.name ?? "The judge"} was judging and lost connection.`); return null; }
    if (this.phase === "choose") {
      if (this.waitingFor().length) this.landAt = null;
      else this.landAt ??= t + (this.plays.length ? LAND_MS : 0);
      const end = Math.min(this.landAt ?? Infinity, this.deadline ?? Infinity);
      if (t >= end) { this.closeAnswers(); return null; }
    }
    const wakes = this.players.filter((p) => !p.connected && !this.gone(p)).map((p) => p.goneAt! + GRACE_MS);
    if (this.phase === "choose") wakes.push(this.landAt ?? Infinity, this.deadline ?? Infinity);
    const at = Math.min(...wakes, Infinity);
    return at === Infinity ? null : at;
  }

  move(playerId: string, m: TasteMove) {
    const me = this.player(playerId);
    if (!me) throw new GameError("Your seat is gone. Join again with the room code.");
    if (m?.type === "play") return this.play(me, m.cards);
    if (m?.type === "next") return this.next(me);
    if (this.phase !== "judge") throw new GameError("The answers aren't on the table yet.");
    if (me.id !== this.judge) throw new GameError("Only the judge can do that.");
    switch (m?.type) {
      case "open": {
        const slot = m.slot ?? this.plays.findIndex((_, i) => !this.opened.includes(i));
        if (!this.plays[slot] || this.opened.includes(slot)) throw new GameError("That answer is already open.");
        this.opened.push(slot);
        this.focus = slot;
        return;
      }
      case "pick":
        if (this.opened.length < this.plays.length) throw new GameError("Turn over every answer first.");
        if (!this.plays[m.slot]) throw new GameError("Pick one of the answers.");
        this.picked = this.focus = m.slot;
        return;
      case "confirm": {
        const win = this.picked === null ? undefined : this.plays[this.picked];
        if (!win) throw new GameError("Tap your favourite answer first.");
        const p = this.player(win.seat);
        if (p) p.score++;
        for (const play of this.plays) this.spent.push(...play.cards);
        this.result = { winner: p?.id ?? null, cards: win.cards.map((c) => ANSWERS[c]) };
        if (!p) this.result.reason = "Whoever played that has left the table, so nobody gets the point.";
        this.phase = p && p.score >= this.settings.points ? "over" : "result";
        return;
      }
      default: throw new GameError("Unknown move.");
    }
  }

  private play(me: TasteSeat, cards: unknown) {
    if (this.phase !== "choose" || this.question === null) throw new GameError("Time's up for this round.");
    if (me.id === this.judge) throw new GameError("You're the judge this round.");
    if (!me.inRound) throw new GameError("You're in from the next round.");
    if (this.hasPlayed(me.id)) throw new GameError("Your answer is already on the table.");
    const pick = QUESTIONS[this.question][1];
    if (!Array.isArray(cards) || cards.length !== pick || new Set(cards).size !== pick || !cards.every((c) => me.hand.includes(c))) {
      throw new GameError(pick === 1 ? "Pick a card from your hand." : `Pick ${pick} cards from your hand.`);
    }
    me.hand = me.hand.filter((c) => !cards.includes(c));
    this.plays.push({ seat: me.id, cards: [...cards] });
  }

  private next(me: TasteSeat) {
    if (this.phase !== "result") throw new GameError("The next round can't start yet.");
    const judge = this.nextJudge();
    if (me.id !== this.hostId && me.id !== judge?.id) throw new GameError(`${judge?.name ?? "The host"} starts the next round.`);
    if (!judge || this.players.filter((p) => p.connected).length < MIN_SEATS) throw new GameError(`You need ${MIN_SEATS} players at the table. Wait for someone to come back.`);
    this.deal(judge.id);
  }

  // ---------------------------------------------------------------- views
  /** What one player's device may know: their own hand, and never whose answer is whose. */
  view(you: string): TasteView {
    const t = this.now();
    const me = this.player(you);
    const judge = this.player(this.judge);
    const live = this.phase === "choose" || this.phase === "judge";
    const q = this.question === null ? null : QUESTIONS[this.question];
    return {
      phase: this.phase,
      code: this.code,
      hostId: this.hostId,
      you: me?.id ?? null,
      settings: { ...this.settings },
      players: this.players.map((p) => ({ id: p.id, name: p.name, connected: p.connected, score: p.score, inRound: p.inRound, played: this.phase === "choose" && this.hasPlayed(p.id) })),
      round: this.round,
      judge: this.judge,
      question: q && { text: q[0], pick: q[1] },
      hand: (me?.hand ?? []).map((id) => ({ id, text: ANSWERS[id] })),
      msLeft: this.phase === "choose" && this.deadline !== null ? Math.max(0, this.deadline - t) : null,
      slots: this.phase === "judge" ? this.plays.map((p, i) => (this.opened.includes(i) ? p.cards.map((c) => ANSWERS[c]) : null))
        : this.phase === "result" || this.phase === "over" ? this.plays.map(() => null) : [],
      focus: this.phase === "judge" ? this.focus : null,
      picked: this.phase === "judge" ? this.picked : null,
      judgeGoneMs: live && judge && !judge.connected && judge.goneAt !== null ? Math.max(0, judge.goneAt + GRACE_MS - t) : null,
      result: this.result && { ...this.result, cards: [...this.result.cards] },
      nextJudge: this.phase === "result" ? this.nextJudge()?.id ?? null : null,
    };
  }

  snapshot(): TasteSnapshot {
    return JSON.parse(JSON.stringify({
      game: "taste", code: this.code, mode: "online", phase: this.phase, hostId: this.hostId, settings: this.settings, players: this.players,
      round: this.round, judge: this.judge, question: this.question, plays: this.plays, opened: this.opened, focus: this.focus, picked: this.picked,
      deadline: this.deadline, result: this.result, answers: this.answers, spent: this.spent, questions: this.questions,
    }));
  }

  static restore(s: TasteSnapshot, rng?: Rng, now?: () => number): TasteRoom {
    const r = new TasteRoom(s.code, rng, now);
    const t = r.now();
    Object.assign(r, {
      phase: s.phase, hostId: s.hostId, settings: s.settings, round: s.round, judge: s.judge, question: s.question, plays: s.plays,
      opened: s.opened, focus: s.focus, picked: s.picked, result: s.result, answers: s.answers, spent: s.spent, questions: s.questions,
      // Everyone gets a moment to reconnect after the host's device reloads.
      players: s.players.map((p) => ({ ...p, connected: false, goneAt: t })),
      deadline: s.deadline === null ? null : Math.max(s.deadline, t + 15_000),
    });
    return r;
  }
}
