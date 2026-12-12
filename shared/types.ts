// Types shared by the server and the app.

export type AnswerType =
  | "person-in-room" | "number" | "object" | "place" | "action" | "food"
  | "time" | "animal" | "word" | "money" | "colour";

export interface Pair {
  id: string;
  category: string;
  answerType: AnswerType;
  main: string;
  decoy: string;
  spice: 1 | 2 | 3;
}

export interface QuestionBank {
  version: number;
  pairs: Pair[];
}

export const CATEGORIES: { id: string; label: string }[] = [
  { id: "who-here", label: "Who here" },
  { id: "numbers", label: "Numbers" },
  { id: "objects", label: "Objects" },
  { id: "places", label: "Places" },
  { id: "actions", label: "Actions" },
  { id: "food", label: "Food" },
  { id: "time", label: "Time" },
  { id: "animals", label: "Animals" },
  { id: "words", label: "Words and names" },
  { id: "money", label: "Money" },
  { id: "colours", label: "Colours" },
];

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 20;
export const MAX_NAME = 16;
export const MAX_QUESTION = 90;

export interface Settings {
  hostPlaying: boolean;
  imposters: 1 | 2;
  rounds: number | null; // null = unlimited
  answerLength: 30 | 50 | 80;
  spiceMin: 1 | 2 | 3;
  spiceMax: 1 | 2 | 3;
  categories: string[];
  sound: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  hostPlaying: true,
  imposters: 1,
  rounds: null,
  answerLength: 50,
  spiceMin: 1,
  spiceMax: 3,
  categories: CATEGORIES.map((c) => c.id),
  sound: true,
};

export type Phase = "lobby" | "question" | "reveal" | "imposter" | "gameover";

/** What a player phone may know. Built per player on the server. */
export type PlayerView =
  | { kind: "lobby"; name: string }
  | { kind: "waiting"; name: string } // late joiner, or sitting out this round
  | { kind: "question"; name: string; roundId: string; question: string; locked: boolean; answerLength: number }
  | { kind: "reveal"; name: string; roundId: string; main: string; locked: boolean }
  | { kind: "imposter"; name: string; roundId: string; youWereImposter: boolean; imposterNames: string[]; decoy: string; main: string }
  | { kind: "gameover"; name: string };

export interface HostPlayer {
  id: string;
  name: string;
  isHost: boolean;
  claimed: boolean;   // a device has taken this seat
  connected: boolean;
  inRound: boolean;
  locked: boolean;
}

export interface RoundSummary {
  n: number;
  main: string;
  decoy: string;
  imposterNames: string[];
}

/** What the host device may know. Never contains answers, and never the imposter before Show imposter. */
export interface HostView {
  code: string;
  phase: Phase;
  settings: Settings;
  players: HostPlayer[];
  roundNumber: number;
  readyCount: number; // players with a device who would be dealt in
  main?: string;                // from Reveal on
  imposterNames?: string[];     // from Show imposter on
  decoy?: string;               // from Show imposter on
  history: RoundSummary[];
  notice?: string;
  bankSize: number;
}

export interface ClientState {
  code: string;
  playerId: string | null;
  sound: boolean;
  host: HostView | null; // only on the host device
  me: PlayerView | null; // null for a host who is not playing
}

export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: string };

// ------------------------------------------------------------ socket events
export interface ClientToServer {
  "room:create": (p: { hostName: string; settings?: Partial<Settings> }, cb: (r: Ack<{ code: string; hostToken: string }>) => void) => void;
  "host:resume": (p: { code: string; hostToken: string }, cb: (r: Ack) => void) => void;
  "room:peek": (p: { code: string }, cb: (r: Ack<{ openNames: string[] }>) => void) => void;
  "player:join": (p: { code: string; name: string }, cb: (r: Ack<{ playerId: string; token: string }>) => void) => void;
  "player:resume": (p: { code: string; playerId: string; token: string }, cb: (r: Ack) => void) => void;
  "player:lock": (p: { roundId: string }, cb: (r: Ack) => void) => void;
  "player:leave": () => void;
  "host:action": (a: HostAction, cb: (r: Ack) => void) => void;
}

export type HostAction =
  | { type: "addName"; name: string }
  | { type: "rename"; playerId: string; name: string }
  | { type: "remove"; playerId: string }
  | { type: "kick"; playerId: string }
  | { type: "settings"; settings: Partial<Settings> }
  | { type: "start" }
  | { type: "forceReveal" }
  | { type: "reveal" }
  | { type: "showImposter" }
  | { type: "skip" }
  | { type: "next" }
  | { type: "end" }
  | { type: "newGame" }
  | { type: "closeRoom" };

export interface ServerToClient {
  state: (s: ClientState) => void;
  ended: (p: { reason: string }) => void;
  kicked: (p: { reason: string }) => void;
}
