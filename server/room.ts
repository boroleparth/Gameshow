import { randomBytes, randomInt } from "node:crypto";
import {
  DEFAULT_SETTINGS, MAX_NAME, MAX_PLAYERS, MIN_PLAYERS,
  type HostView, type Pair, type Phase, type PlayerView, type RoundSummary, type Settings,
} from "../shared/types.js";

export class GameError extends Error {}

export interface Player {
  id: string;
  name: string;
  isHost: boolean;
  token: string | null;    // set once a device claims the seat
  socketId: string | null; // live connection, if any
}

interface Round {
  id: string;
  n: number;
  main: string;
  decoy: string;
  imposters: Set<string>;
  participants: Set<string>;
  locked: Set<string>;
}

const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // no I or O

export const newId = (bytes = 9) => randomBytes(bytes).toString("base64url");
export const nameLength = (s: string) => [...new Intl.Segmenter().segment(s)].length;

export function makeCode(taken: (c: string) => boolean): string {
  for (;;) {
    let c = "";
    for (let i = 0; i < 4; i++) c += CODE_LETTERS[randomInt(CODE_LETTERS.length)];
    if (!taken(c)) return c;
  }
}

function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function cleanName(raw: unknown): string {
  if (typeof raw !== "string") throw new GameError("Type a name.");
  const name = raw.replace(/\s+/g, " ").trim();
  if (!name) throw new GameError("Type a name.");
  if (nameLength(name) > MAX_NAME) throw new GameError(`Names can be up to ${MAX_NAME} characters.`);
  return name;
}

export class Room {
  readonly code: string;
  readonly hostToken = newId(18);
  hostSocketId: string | null = null;
  hostDisconnectedAt: number | null = null;
  lastActive = Date.now();

  settings: Settings = structuredClone(DEFAULT_SETTINGS);
  players: Player[] = [];
  phase: Phase = "lobby";
  round: Round | null = null;
  roundNumber = 0;
  history: RoundSummary[] = [];
  notice: string | undefined;

  private used = new Set<string>();

  constructor(code: string, hostName: string, private bank: Pair[], settings?: Partial<Settings>) {
    this.code = code;
    this.players.push({ id: newId(), name: cleanName(hostName || "Host"), isHost: true, token: this.hostToken, socketId: null });
    if (settings) this.updateSettings(settings);
  }

  touch() { this.lastActive = Date.now(); }

  get hostPlayer(): Player { return this.players.find((p) => p.isHost)!; }
  player(id: string) { return this.players.find((p) => p.id === id); }

  /** Players who would be dealt into the next round. */
  dealable(): Player[] {
    return this.players.filter((p) => (p.isHost ? this.settings.hostPlaying : p.token !== null));
  }

  private assertUnique(name: string, exceptId?: string) {
    const lower = name.toLocaleLowerCase();
    if (this.players.some((p) => p.id !== exceptId && p.name.toLocaleLowerCase() === lower))
      throw new GameError(`"${name}" is already taken in this room.`);
  }

  /** Seats taken: every named player, plus the host if playing. */
  seatsUsed() {
    return this.players.filter((p) => !p.isHost).length + (this.settings.hostPlaying ? 1 : 0);
  }

  private assertRoom() {
    if (this.seatsUsed() >= MAX_PLAYERS) throw new GameError(`Room is full (${MAX_PLAYERS} players).`);
  }

  // ---------------------------------------------------------------- players
  addName(raw: string): Player {
    const name = cleanName(raw);
    this.assertUnique(name);
    this.assertRoom();
    const p: Player = { id: newId(), name, isHost: false, token: null, socketId: null };
    this.players.push(p);
    return p;
  }

  /** A device joins: claims an open name the host added, or takes a new seat. */
  join(raw: string): Player {
    const name = cleanName(raw);
    const lower = name.toLocaleLowerCase();
    const existing = this.players.find((p) => p.name.toLocaleLowerCase() === lower);
    if (existing) {
      if (existing.isHost || existing.token) throw new GameError(`"${existing.name}" is already on another phone. Pick another name, or ask the host to kick that device.`);
      existing.token = newId(18);
      return existing;
    }
    this.assertRoom();
    const p: Player = { id: newId(), name, isHost: false, token: newId(18), socketId: null };
    this.players.push(p);
    return p;
  }

  openNames(): string[] {
    return this.players.filter((p) => !p.isHost && !p.token).map((p) => p.name);
  }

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
    if (p.isHost) throw new GameError("The host can't be removed. Turn off \"Host is playing\" instead.");
    this.players = this.players.filter((x) => x !== p);
    this.dropFromRound(id);
    return p;
  }

  /** Frees the seat from its device so another phone can claim the name. */
  kick(id: string): Player {
    const p = this.player(id);
    if (!p) throw new GameError("That player has left.");
    if (p.isHost) throw new GameError("The host device can't be kicked.");
    p.token = null;
    p.socketId = null;
    this.dropFromRound(id);
    return p;
  }

  private dropFromRound(id: string) {
    const r = this.round;
    if (!r || !r.participants.has(id)) return;
    r.participants.delete(id);
    r.locked.delete(id);
    if (r.imposters.delete(id) && r.imposters.size === 0 && this.phase === "question")
      this.notice = "The imposter left the room. Tap Skip round to deal a new pair.";
  }

  updateSettings(s: Partial<Settings>) {
    const n = { ...this.settings };
    if (typeof s.hostPlaying === "boolean") {
      if (s.hostPlaying && !this.settings.hostPlaying && this.seatsUsed() >= MAX_PLAYERS)
        throw new GameError(`Room is full (${MAX_PLAYERS} players), so the host can't join in.`);
      n.hostPlaying = s.hostPlaying;
    }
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
    if (this.phase !== "lobby" && n.hostPlaying !== this.settings.hostPlaying && this.round?.participants.has(this.hostPlayer.id))
      throw new GameError("Change \"Host is playing\" between rounds.");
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
    const imposters = new Set(shuffle(players.map((p) => p.id)).slice(0, count));
    this.round = { id: newId(6), n, main, decoy, imposters, participants: new Set(players.map((p) => p.id)), locked: new Set() };
    this.phase = "question";
  }

  start() {
    this.assertPhase("lobby", "imposter");
    if (this.settings.rounds && this.roundNumber >= this.settings.rounds) throw new GameError("That was the last round.");
    this.notice = undefined;
    this.deal(this.roundNumber + 1);
    this.roundNumber++;
  }

  /** Deal a fresh pair for the same round number (e.g. the imposter left). */
  skip() {
    this.assertPhase("question");
    this.notice = undefined;
    this.deal(this.roundNumber);
  }

  lock(playerId: string, roundId: string) {
    const r = this.round;
    if (this.phase !== "question" || !r || r.id !== roundId) throw new GameError("This round is over.");
    if (!r.participants.has(playerId)) throw new GameError("You're not in this round.");
    r.locked.add(playerId);
  }

  allLocked() {
    const r = this.round;
    return !!r && [...r.participants].every((id) => r.locked.has(id));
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
    this.history.push({ n: r.n, main: r.main, decoy: r.decoy, imposterNames: this.imposterNames() });
    this.phase = "imposter";
  }

  lastRoundDone() {
    return !!this.settings.rounds && this.roundNumber >= this.settings.rounds;
  }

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
    this.notice = undefined;
  }

  private imposterNames(): string[] {
    const r = this.round;
    if (!r) return [];
    return [...r.imposters].map((id) => this.player(id)?.name ?? "Someone who left");
  }

  // ---------------------------------------------------------------- views
  /** Exactly what one player's phone is allowed to know. */
  playerView(id: string): PlayerView | null {
    const p = this.player(id);
    if (!p) return null;
    if (p.isHost && !this.settings.hostPlaying && !this.round?.participants.has(id)) return null;
    const name = p.name;
    if (this.phase === "lobby") return { kind: "lobby", name };
    if (this.phase === "gameover") return { kind: "gameover", name };
    const r = this.round;
    if (!r || !r.participants.has(id)) return { kind: "waiting", name };
    const isImposter = r.imposters.has(id);
    const locked = r.locked.has(id);
    switch (this.phase) {
      case "question":
        return { kind: "question", name, roundId: r.id, question: isImposter ? r.decoy : r.main, locked, answerLength: this.settings.answerLength };
      case "reveal":
        return { kind: "reveal", name, roundId: r.id, main: r.main, locked };
      case "imposter":
        return { kind: "imposter", name, roundId: r.id, youWereImposter: isImposter, imposterNames: this.imposterNames(), decoy: r.decoy, main: r.main };
    }
  }

  hostView(bankSize: number): HostView {
    const r = this.round;
    const v: HostView = {
      code: this.code,
      phase: this.phase,
      settings: this.settings,
      roundNumber: this.roundNumber,
      readyCount: this.dealable().length,
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        isHost: p.isHost,
        claimed: p.token !== null,
        connected: p.isHost ? this.hostSocketId !== null : p.socketId !== null,
        inRound: !!r?.participants.has(p.id),
        locked: !!r?.locked.has(p.id),
      })),
      history: this.history,
      notice: this.notice,
      bankSize,
    };
    if (r && (this.phase === "reveal" || this.phase === "imposter")) v.main = r.main;
    if (r && this.phase === "imposter") {
      v.imposterNames = this.imposterNames();
      v.decoy = r.decoy;
    }
    return v;
  }
}
