// Types shared by the server and the app.
import type { GlintHostAction, GlintView } from "./glint/types";
import type { Move } from "./glint/game";
import type { TasteHostAction, TasteMove, TasteView } from "./taste/types";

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
  { id: "og-crew", label: "OG Crew pack" }, // questions from the OG Crew's Imposter Challenge videos; off by default
];

/** Categories dealt unless the host changes them: everything except special packs. */
const SPECIAL_PACKS = ["og-crew"];

export const JESTERS = 0;      // jesters are switched off (set to 3 to bring them back)
export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 20;
export const MAX_NAME = 16;
export const MAX_QUESTION = 90;

export interface Settings {
  imposters: 1 | 2;
  rounds: number | null; // null = unlimited
  answerLength: 30 | 50 | 80;
  spiceMin: 1 | 2 | 3;
  spiceMax: 1 | 2 | 3;
  categories: string[];
  sound: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  imposters: 1,
  rounds: null,
  answerLength: 50,
  spiceMin: 1,
  spiceMax: 3,
  categories: CATEGORIES.map((c) => c.id).filter((id) => !SPECIAL_PACKS.includes(id)),
  sound: true,
};

export type Phase = "lobby" | "question" | "reveal" | "imposter" | "gameover";

/** "tv": one laptop on a TV hosts, phones are private screens, people argue in the room.
 *  "online": friends in different places; every device shows the shared table and its own private part. */
export type PlayMode = "tv" | "online";

/** What a player phone may know. Built per player on the server. */
export type PlayerView =
  | { kind: "lobby"; name: string }
  | { kind: "waiting"; name: string } // late joiner, or sitting out this round
  | { kind: "question"; name: string; roundId: string; question: string; locked: boolean; answerLength: number; voting?: Voting; jester?: boolean }
  | { kind: "reveal"; name: string; roundId: string; main: string; locked: boolean; voting: Voting }
  | { kind: "imposter"; name: string; roundId: string; youWereImposter: boolean; youWereJester: boolean; imposterNames: string[]; jesterNames: string[]; decoy: string; main: string; result: MyResult }
  | { kind: "gameover"; name: string };

/** Voting on a phone: everyone in the round (yourself included) and your current vote. */
export interface Voting {
  options: { id: string; name: string }[];
  myVote: string | null;
}

/** A phone's own outcome at Show imposter. */
export interface MyResult {
  votedFor: string | null; // name
  points: number;          // earned this round
  total: number;           // running total
  caughtBy: number;        // how many others voted for the imposter (shown to the imposter)
  votesForMe: number;      // how many others voted for you (shown to a jester)
}

export interface VoteLine {
  voter: string;
  target: string | null; // null = didn't vote
  point: boolean;        // voted for the imposter
  role: "crew" | "imposter" | "jester";
  received: number;      // votes this player got from others
  jesterPoint: boolean;  // a jester who drew at least one vote
}

export interface ScoreLine {
  id: string;
  name: string;
  score: number;
  delta: number; // points from the latest round
}

export interface HostPlayer {
  id: string;
  name: string;
  claimed: boolean;   // a device has taken this seat
  connected: boolean;
  inRound: boolean;
  locked: boolean;
  voted: boolean;
}

export interface RoundSummary {
  n: number;
  main: string;
  decoy: string;
  imposterNames: string[];
  jesterNames?: string[];
  votes?: VoteLine[];
  imposterScored?: boolean[]; // per imposter: nobody caught them
}

/** What the host device may know. Never contains answers, and never the imposter before Show imposter. */
export interface HostView {
  code: string;
  mode: PlayMode;
  phase: Phase;
  settings: Settings;
  players: HostPlayer[];
  roundNumber: number;
  readyCount: number; // players with a device who would be dealt in
  main?: string;                // from Reveal on
  imposterNames?: string[];     // from Show imposter on
  decoy?: string;               // from Show imposter on
  history: RoundSummary[];
  votedCount: number;          // during question and reveal
  votes?: VoteLine[];          // from Show imposter on
  jesterNames?: string[];      // from Show imposter on
  imposterScored?: boolean[];  // from Show imposter on
  scores: ScoreLine[];
  notice?: string;
  bankSize: number;
}

/** What a player phone holds. */
export interface PlayerState {
  code: string;
  playerId: string;
  sound: boolean;
  me: PlayerView;
  v?: string; // the laptop's app version: phones on an older one update themselves
  table?: TableView; // online rooms only: the shared screen everyone sees
  host?: HostView;   // Off Script online: what the host's buttons need, sent to the host only
  glint?: GlintView; // Glint rooms: the whole table as this player may see it
  taste?: TasteView; // Poor Taste rooms: the table, with only this player's own hand
}

/** Online rooms: what every player sees on the shared side of their screen. Never holds the imposter before Show imposter. */
export interface TableView {
  phase: Phase;
  roundNumber: number;
  rounds: number | null;
  hostId: string | null;
  players: { id: string; name: string; connected: boolean; inRound: boolean; locked: boolean; voted: boolean; score: number; delta: number }[];
  votedCount: number;
  main?: string;                                              // from Reveal on
  answers?: { id: string; name: string; answer: string | null }[]; // from Reveal on
  imposterNames?: string[];                                   // from Show imposter on
  decoy?: string;                                             // from Show imposter on
  votes?: VoteLine[];                                         // from Show imposter on
  history?: RoundSummary[];                                   // at game over
  notice?: string;
}

export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: string };

// ------------------------------------------------------------ phone <-> laptop messages
// Phones connect straight to the host laptop (WebRTC data channel via PeerJS).
export type Request =
  | { type: "peek" }
  | { type: "join"; name: string }
  | { type: "resume"; playerId: string; token: string }
  | { type: "lock"; roundId: string; answer?: string } // online rooms send the answer, shown to everyone at Reveal
  | { type: "vote"; roundId: string; target: string }
  | { type: "leave" }
  | { type: "close" }                             // the host closes a room the relay runs
  | { type: "host"; action: HostAction }          // Off Script online: the host's buttons
  | { type: "glint"; move: Move }                 // Glint: a move by the player whose turn it is
  | { type: "glintHost"; action: GlintHostAction } // Glint: the host's buttons
  | { type: "taste"; move: TasteMove }            // Poor Taste: play an answer, or judge
  | { type: "tasteHost"; action: TasteHostAction }; // Poor Taste: the host's buttons

export type ToHost =
  | { t: "req"; id: number; req: Request }
  | { t: "sync"; rev: number }; // "still here, and this is the last state I saw" (see sync.ts)

export type ToPhone =
  | { t: "res"; id: number; res: Ack<Record<string, unknown>> }
  | { t: "state"; state: PlayerState; rev?: number }
  | { t: "sync" }
  | { t: "ended"; reason: string }
  | { t: "kicked"; reason: string };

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
  | { type: "resetScores" };

/** Peer id the host laptop registers for a room code. */
export const peerIdFor = (code: string) => `offscript-v1-${code.toUpperCase()}`;
