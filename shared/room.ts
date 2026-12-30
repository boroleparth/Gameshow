// Game rules and round flow. Runs on the host laptop, in the browser.
import {
  DEFAULT_SETTINGS, JESTERS, MAX_NAME, MAX_PLAYERS, MIN_PLAYERS,
  type HostView, type MyResult, type Pair, type Phase, type PlayMode, type TableView, type PlayerView, type RoundSummary, type Settings, type VoteLine, type Voting,
} from "./types";

export class GameError extends Error {}

export interface Player {
  id: string;
  name: string;
  token: string | null; // set once a phone claims the seat
  connected: boolean;
  score: number;        // points across games in this room
  delta: number;        // points from the latest scored round
}

interface Round {
  id: string;
  n: number;
  main: string;
  decoy: string;
  imposters: string[];
  jesters: string[];
  participants: string[];
  locked: string[];
  votes: Record<string, string>; // voter id -> target id
  answers?: Record<string, string>; // online rooms only: player id -> answer, shown at Reveal
  scored?: boolean;
}

const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // no I or O

/** Unbiased random integer in [0, n) from the platform's secure generator. */
export function randomInt(n: number): number {
  const max = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= max);
  return buf[0] % n;
}

export function newId(len = 16): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < len; i++) s += chars[randomInt(chars.length)];
  return s;
}

export function makeCode(): string {
  let c = "";
  for (let i = 0; i < 4; i++) c += CODE_LETTERS[randomInt(CODE_LETTERS.length)];
  return c;
}

export const nameLength = (s: string) => [...new Intl.Segmenter().segment(s)].length;

export function cleanName(raw: unknown): string {
  if (typeof raw !== "string") throw new GameError("Type a name.");
  const name = raw.replace(/\s+/g, " ").trim();
  if (!name) throw new GameError("Type a name.");
  if (nameLength(name) > MAX_NAME) throw new GameError(`Names can be up to ${MAX_NAME} characters.`);
  return name;
}

/** Everything needed to restore a room after the laptop reloads. */
export interface RoomSnapshot {
  code: string;
  mode?: PlayMode;
  hostId?: string | null;
  settings: Settings;
  players: Player[];
  phase: Phase;
  round: Round | null;
  roundNumber: number;
  history: RoundSummary[];
  notice?: string;
  used: string[];
  served?: string[];        // players who have been the imposter in this cycle
  lastImposters?: string[]; // last round's imposters, never picked twice in a row
  prevLast?: string[];
}

export class Room {
  readonly code: string;
  readonly mode: PlayMode;
  /** Online rooms: the player who made the room and plays on the hosting device. */
  hostId: string | null = null;
  settings: Settings = structuredClone(DEFAULT_SETTINGS);
  players: Player[] = [];
  phase: Phase = "lobby";
  round: Round | null = null;
  roundNumber = 0;
  history: RoundSummary[] = [];
  notice: string | undefined;
  private used = new Set<string>();
  /** Shuffle bag: who has already been the imposter this cycle. */
  private served = new Set<string>();
  private lastImposters: string[] = [];
  private prevLast: string[] = []; // lastImposters before the current deal, restored by skip()

  constructor(code: string, private bank: Pair[], settings?: Partial<Settings>, mode: PlayMode = "tv") {
    this.code = code;
    this.mode = mode;
    if (settings) {
      try { this.updateSettings(settings); } catch { /* ignore stale saved settings */ }
    }
  }

  snapshot(): RoomSnapshot {
    return {
      code: this.code, mode: this.mode, hostId: this.hostId, settings: this.settings, players: this.players, phase: this.phase,
      round: this.round, roundNumber: this.roundNumber, history: this.history, notice: this.notice,
      used: [...this.used],
      served: [...this.served],
      lastImposters: this.lastImposters,
      prevLast: this.prevLast,
    };
  }

  static restore(s: RoomSnapshot, bank: Pair[]): Room {
    const r = new Room(s.code, bank, undefined, s.mode ?? "tv");
    r.hostId = s.hostId ?? null;
    r.settings = { ...DEFAULT_SETTINGS, ...s.settings };
    r.players = s.players.map((p) => ({ ...p, score: p.score ?? 0, delta: p.delta ?? 0, connected: false }));
    r.phase = s.phase;
    r.round = s.round ? { ...s.round, votes: s.round.votes ?? {}, jesters: s.round.jesters ?? [] } : null;
    r.roundNumber = s.roundNumber;
    r.history = s.history;
    r.notice = s.notice;
    r.used = new Set(s.used);
    r.served = new Set(s.served ?? []);
    r.lastImposters = s.lastImposters ?? [];
    r.prevLast = s.prevLast ?? [];
    return r;
  }

  player(id: string) { return this.players.find((p) => p.id === id); }

  /** Players who would be dealt into the next round: everyone with a phone. */
  dealable(): Player[] { return this.players.filter((p) => p.token !== null); }

  private assertUnique(name: string, exceptId?: string) {
    const lower = name.toLocaleLowerCase();
    if (this.players.some((p) => p.id !== exceptId && p.name.toLocaleLowerCase() === lower))
      throw new GameError(`"${name}" is already taken in this room.`);
  }

  private assertRoom() {
    if (this.players.length >= MAX_PLAYERS) throw new GameError(`Room is full (${MAX_PLAYERS} players).`);
  }

  // ---------------------------------------------------------------- players
  addName(raw: string): Player {
    const name = cleanName(raw);
    this.assertUnique(name);
    this.assertRoom();
    const p: Player = { id: newId(), name, token: null, connected: false, score: 0, delta: 0 };
    this.players.push(p);
    return p;
  }

  /** A phone joins: claims an open name the host added, or takes a new seat. */
  join(raw: string): Player {
    const name = cleanName(raw);
    const lower = name.toLocaleLowerCase();
    const existing = this.players.find((p) => p.name.toLocaleLowerCase() === lower);
    if (existing) {
      // Online, a seat whose device is gone can be taken back by name, as in the other games.
      if (existing.token && (this.mode === "tv" || existing.connected)) throw new GameError(`"${existing.name}" is already on another phone. Pick another name, or ask the host to kick that device.`);
      existing.token = newId(24);
      return existing;
    }
    this.assertRoom();
    const p: Player = { id: newId(), name, token: newId(24), connected: false, score: 0, delta: 0 };
    this.players.push(p);
    return p;
  }

  openNames(): string[] { return this.players.filter((p) => !p.token).map((p) => p.name); }

  rename(id: string, raw: string) {
    const p = this.player(id);
    if (!p) throw new GameError("That player has left.");
    const name = cleanName(raw);
    this.assertUnique(name, id);
    p.name = name;
  }

  remove(id: string): Player {
    const p = this.player(id);
    if (!p) throw new GameError("That player has left.");
    this.players = this.players.filter((x) => x !== p);
    this.dropFromRound(id);
    return p;
  }

  /** Frees the seat from its phone so another phone can claim the name. */
  kick(id: string): Player {
    const p = this.player(id);
    if (!p) throw new GameError("That player has left.");
    p.token = null;
    p.connected = false;
    this.dropFromRound(id);
    return p;
  }

  private dropFromRound(id: string) {
    const r = this.round;
    if (!r || !r.participants.includes(id)) return;
    r.participants = r.participants.filter((x) => x !== id);
    r.locked = r.locked.filter((x) => x !== id);
    if (r.answers) delete r.answers[id];
    r.jesters = r.jesters.filter((x) => x !== id);
    delete r.votes[id];
    for (const [voter, target] of Object.entries(r.votes)) if (target === id) delete r.votes[voter];
    if (r.imposters.includes(id)) {
      r.imposters = r.imposters.filter((x) => x !== id);
      if (r.imposters.length === 0 && this.phase === "question")
        this.notice = "The imposter left the room. Press Skip round to deal a new pair.";
    }
  }

  updateSettings(s: Partial<Settings>) {
    const n = { ...this.settings };
    if (s.imposters === 1 || s.imposters === 2) n.imposters = s.imposters;
    if (s.rounds === null || (Number.isInteger(s.rounds) && s.rounds! >= 3 && s.rounds! <= 20)) n.rounds = s.rounds ?? null;
    if (s.answerLength === 30 || s.answerLength === 50 || s.answerLength === 80) n.answerLength = s.answerLength;
    if ([1, 2, 3].includes(s.spiceMin as number)) n.spiceMin = s.spiceMin!;
    if ([1, 2, 3].includes(s.spiceMax as number)) n.spiceMax = s.spiceMax!;
    if (n.spiceMin > n.spiceMax) [n.spiceMin, n.spiceMax] = [n.spiceMax, n.spiceMin];
    if (Array.isArray(s.categories)) {
      const known = new Set(this.bank.map((p) => p.category));
      const cats = s.categories.filter((c) => known.has(c));
      if (cats.length === 0) throw new GameError("Pick at least one category.");
      n.categories = cats;
    }
    if (typeof s.sound === "boolean") n.sound = s.sound;
    this.settings = n;
  }

  // ---------------------------------------------------------------- bank
  private pool(): Pair[] {
    const { spiceMin, spiceMax, categories } = this.settings;
    return this.bank.filter((p) => p.spice >= spiceMin && p.spice <= spiceMax && categories.includes(p.category));
  }

  private draw(): { main: string; decoy: string } {
    const pool = this.pool();
    if (pool.length === 0) throw new GameError("No questions match these settings. Widen the spice range or categories.");
    let fresh = pool.filter((p) => !this.used.has(p.id));
    if (fresh.length === 0) {
      for (const p of pool) this.used.delete(p.id);
      fresh = pool;
      this.notice = "Every question for these settings has been used, so the deck was reshuffled.";
    }
    const pair = fresh[randomInt(fresh.length)];
    this.used.add(pair.id);
    return randomInt(2) ? { main: pair.main, decoy: pair.decoy } : { main: pair.decoy, decoy: pair.main };
  }

  // ---------------------------------------------------------------- round flow
  private assertPhase(...ok: Phase[]) {
    if (!ok.includes(this.phase)) throw new GameError("That isn't available right now.");
  }

  private deal(n: number) {
    const players = this.dealable();
    if (players.length < MIN_PLAYERS) throw new GameError(`Need at least ${MIN_PLAYERS} players.`);
    const { main, decoy } = this.draw();
    const count = this.settings.imposters === 2 && players.length >= 10 ? 2 : 1;
    const ids = players.map((p) => p.id);
    const imposters = this.pickImposters(ids, count);
    // Jesters: random among the rest, always leaving at least 2 normal crew.
    const rest = ids.filter((id) => !imposters.includes(id));
    const jesters: string[] = [];
    while (jesters.length < Math.min(JESTERS, rest.length - 2)) {
      const left = rest.filter((id) => !jesters.includes(id));
      jesters.push(left[randomInt(left.length)]);
    }
    this.round = { id: newId(8), n, main, decoy, imposters, jesters, participants: ids, locked: [], votes: {} };
    this.phase = "question";
  }

  /**
   * Shuffle bag: everyone is the imposter once, in random order, before anyone
   * repeats, and nobody is picked two rounds in a row. Players who join
   * mid-game simply haven't been served yet, so they get a turn this cycle.
   */
  private pickImposters(ids: string[], count: number): string[] {
    this.prevLast = this.lastImposters;
    const picks: string[] = [];
    const avoid = new Set(this.lastImposters);
    const take = (pool: string[]) => {
      const fresh = pool.filter((id) => !picks.includes(id));
      const preferred = fresh.filter((id) => !avoid.has(id));
      const from = preferred.length ? preferred : fresh;
      if (from.length) picks.push(from[randomInt(from.length)]);
    };
    while (picks.length < count) {
      let left = ids.filter((id) => !this.served.has(id) && !picks.includes(id));
      if (left.length === 0) {
        // Cycle done: start a new one (anyone already picked this round stays served).
        for (const id of ids) if (!picks.includes(id)) this.served.delete(id);
        left = ids.filter((id) => !picks.includes(id));
      }
      take(left);
      this.served.add(picks[picks.length - 1]);
    }
    this.lastImposters = picks;
    return picks;
  }

  start() {
    this.assertPhase("lobby", "imposter");
    if (this.lastRoundDone()) throw new GameError("That was the last round.");
    this.notice = undefined;
    this.deal(this.roundNumber + 1);
    this.roundNumber++;
  }

  /** Deal a fresh pair for the same round number (e.g. the imposter left). */
  skip() {
    this.assertPhase("question");
    this.notice = undefined;
    // The skipped round doesn't use up anyone's turn as imposter.
    const prev = this.round!;
    for (const id of prev.imposters) this.served.delete(id);
    this.lastImposters = this.prevLast;
    this.deal(this.roundNumber);
  }

  lock(playerId: string, roundId: string, answer?: unknown) {
    const r = this.round;
    if (this.phase !== "question" || !r || r.id !== roundId) throw new GameError("This round is over.");
    if (!r.participants.includes(playerId)) throw new GameError("You're not in this round.");
    if (this.mode === "online" && !r.locked.includes(playerId)) {
      // Online, nobody can hold a phone up, so the answer travels to the host and is shown to everyone at Reveal.
      const text = typeof answer === "string" ? answer.replace(/\s+/g, " ").trim() : "";
      if (!text) throw new GameError("Type an answer first.");
      (r.answers ??= {})[playerId] = [...text].slice(0, this.settings.answerLength).join("");
    }
    if (!r.locked.includes(playerId)) r.locked.push(playerId);
  }

  /** A vote can be cast once you've locked in, and changed until Show imposter. */
  vote(playerId: string, roundId: string, target: string) {
    const r = this.round;
    if (!r || r.id !== roundId || (this.phase !== "question" && this.phase !== "reveal")) throw new GameError("Voting is closed.");
    if (!r.participants.includes(playerId)) throw new GameError("You're not in this round.");
    if (this.phase === "question" && !r.locked.includes(playerId)) throw new GameError("Lock in your answer first.");
    if (!r.participants.includes(target)) throw new GameError("That player isn't in this round.");
    // Nobody votes for themselves. (Hiding only the imposter's or jesters' own
    // name would give their role away, so the rule is the same for everyone.)
    if (target === playerId) throw new GameError("You can't vote for yourself.");
    r.votes[playerId] = target;
  }

  private canVote(id: string) {
    const r = this.round!;
    return this.phase === "reveal" || (this.phase === "question" && r.locked.includes(id));
  }

  private votingFor(id: string): Voting {
    const r = this.round!;
    return {
      options: r.participants.filter((pid) => pid !== id).map((pid) => ({ id: pid, name: this.player(pid)?.name ?? "?" })),
      myVote: r.votes[id] ?? null,
    };
  }

  /**
   * Points for the round:
   * - a vote for an imposter earns the voter 1 point (voting for yourself earns nothing);
   * - an imposter nobody else voted for earns 1 point (their own vote doesn't count).
   */
  private score(): { lines: VoteLine[]; imposterScored: boolean[] } {
    const r = this.round!;
    if (r.scored) return this.lastScore(r);
    for (const p of this.players) p.delta = 0;
    const received = (id: string) => Object.entries(r.votes).filter(([voter, t]) => t === id && voter !== id).length;
    const award = (id: string) => { const p = this.player(id); if (p) { p.score++; p.delta++; } };
    const lines: VoteLine[] = [];
    for (const voter of r.participants) {
      const target = r.votes[voter] ?? null;
      // A vote for an imposter scores for anyone, jesters included; voting for yourself never does.
      const point = !!target && target !== voter && r.imposters.includes(target);
      if (point) award(voter);
      const isJester = r.jesters.includes(voter);
      // A jester scores once per round if anyone else voted for them.
      const jesterPoint = isJester && received(voter) > 0;
      if (jesterPoint) award(voter);
      lines.push({
        voter: this.player(voter)?.name ?? "?",
        target: target ? this.player(target)?.name ?? "?" : null,
        point,
        role: r.imposters.includes(voter) ? "imposter" : isJester ? "jester" : "crew",
        received: received(voter),
        jesterPoint,
      });
    }
    const imposterScored = r.imposters.map((imp) => {
      const caught = received(imp) > 0;
      if (!caught) award(imp);
      return !caught;
    });
    r.scored = true;
    return { lines, imposterScored };
  }

  private lastScore(r: Round) {
    const h = this.history.find((x) => x.n === r.n && x.main === r.main);
    return { lines: h?.votes ?? [], imposterScored: h?.imposterScored ?? [] };
  }

  resetScores() {
    for (const p of this.players) { p.score = 0; p.delta = 0; }
  }

  private result(id: string): MyResult {
    const r = this.round!;
    const p = this.player(id)!;
    const target = r.votes[id];
    const caughtBy = Object.entries(r.votes).filter(([voter, t]) => r.imposters.includes(t) && !r.imposters.includes(voter)).length;
    const votesForMe = Object.entries(r.votes).filter(([voter, t]) => t === id && voter !== id).length;
    return { votedFor: target ? this.player(target)?.name ?? null : null, points: p.delta, total: p.score, caughtBy, votesForMe };
  }

  allLocked() {
    const r = this.round;
    return !!r && r.participants.every((id) => r.locked.includes(id));
  }

  reveal(force: boolean) {
    this.assertPhase("question");
    if (!force && !this.allLocked()) throw new GameError("Not everyone has locked in yet.");
    this.notice = undefined;
    this.phase = "reveal";
  }

  showImposter() {
    this.assertPhase("reveal");
    const r = this.round!;
    const { lines, imposterScored } = this.score();
    this.history.push({ n: r.n, main: r.main, decoy: r.decoy, imposterNames: this.imposterNames(), jesterNames: this.jesterNames(), votes: lines, imposterScored });
    this.phase = "imposter";
  }

  lastRoundDone() { return !!this.settings.rounds && this.roundNumber >= this.settings.rounds; }

  next() {
    if (this.lastRoundDone()) return this.end();
    this.start();
  }

  end() {
    if (this.phase === "reveal") this.showImposter();
    this.phase = "gameover";
    this.round = null;
    this.notice = undefined;
  }

  newGame() {
    this.assertPhase("gameover");
    this.phase = "lobby";
    this.round = null;
    this.roundNumber = 0;
    this.history = [];
    this.used.clear();
    this.served.clear();
    this.lastImposters = [];
    this.prevLast = [];
    this.notice = undefined;
  }

  private jesterNames(): string[] {
    return (this.round?.jesters ?? []).map((id) => this.player(id)?.name ?? "Someone who left");
  }

  private imposterNames(): string[] {
    return (this.round?.imposters ?? []).map((id) => this.player(id)?.name ?? "Someone who left");
  }

  // ---------------------------------------------------------------- views
  /** Exactly what one player's phone is allowed to know. */
  playerView(id: string): PlayerView | null {
    const p = this.player(id);
    if (!p) return null;
    const name = p.name;
    if (this.phase === "lobby") return { kind: "lobby", name };
    if (this.phase === "gameover") return { kind: "gameover", name };
    const r = this.round;
    if (!r || !r.participants.includes(id)) return { kind: "waiting", name };
    const isImposter = r.imposters.includes(id);
    const locked = r.locked.includes(id);
    switch (this.phase) {
      case "question":
        return { kind: "question", name, roundId: r.id, question: isImposter ? r.decoy : r.main, locked, answerLength: this.settings.answerLength, ...(this.canVote(id) ? { voting: this.votingFor(id) } : {}), ...(r.jesters.includes(id) ? { jester: true } : {}) };
      case "reveal":
        return { kind: "reveal", name, roundId: r.id, main: r.main, locked, voting: this.votingFor(id) };
      case "imposter":
        return { kind: "imposter", name, roundId: r.id, youWereImposter: isImposter, youWereJester: r.jesters.includes(id), imposterNames: this.imposterNames(), jesterNames: this.jesterNames(), decoy: r.decoy, main: r.main, result: this.result(id) };
    }
  }

  /** What the TV shows. No answers, and no imposter or decoy before Show imposter. */
  hostView(bankSize: number): HostView {
    const r = this.round;
    const v: HostView = {
      code: this.code,
      mode: this.mode,
      phase: this.phase,
      settings: this.settings,
      roundNumber: this.roundNumber,
      readyCount: this.dealable().length,
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        claimed: p.token !== null,
        connected: p.connected,
        inRound: !!r?.participants.includes(p.id),
        locked: !!r?.locked.includes(p.id),
        voted: !!r && p.id in r.votes,
      })),
      votedCount: r ? Object.keys(r.votes).length : 0,
      scores: [...this.players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
        .map((p) => ({ id: p.id, name: p.name, score: p.score, delta: p.delta })),
      history: this.history,
      notice: this.notice,
      bankSize,
    };
    if (r && (this.phase === "reveal" || this.phase === "imposter")) v.main = r.main;
    if (r && this.phase === "imposter") {
      v.imposterNames = this.imposterNames();
      v.decoy = r.decoy;
      const last = this.history[this.history.length - 1];
      v.votes = last?.votes ?? [];
      v.jesterNames = this.jesterNames();
      v.imposterScored = last?.imposterScored ?? [];
    }
    return v;
  }

  /** Online rooms: the shared screen. Answers only from Reveal, the imposter only from Show imposter. */
  tableView(): TableView {
    const r = this.round;
    const t: TableView = {
      phase: this.phase,
      roundNumber: this.roundNumber,
      rounds: this.settings.rounds,
      hostId: this.hostId,
      players: this.players.filter((p) => p.token !== null || p.id === this.hostId).map((p) => ({
        id: p.id, name: p.name, connected: p.connected,
        inRound: !!r?.participants.includes(p.id), locked: !!r?.locked.includes(p.id), voted: !!r && p.id in r.votes,
        score: p.score, delta: p.delta,
      })),
      votedCount: r ? Object.keys(r.votes).length : 0,
      notice: this.notice,
    };
    if (r && (this.phase === "reveal" || this.phase === "imposter")) {
      t.main = r.main;
      t.answers = r.participants.map((id) => ({ id, name: this.player(id)?.name ?? "?", answer: r.answers?.[id] ?? null }));
    }
    if (r && this.phase === "imposter") {
      t.imposterNames = this.imposterNames();
      t.decoy = r.decoy;
      t.votes = this.history[this.history.length - 1]?.votes ?? [];
    }
    if (this.phase === "gameover") t.history = this.history;
    return t;
  }
}
