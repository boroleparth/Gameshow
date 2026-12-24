// What devices see of a Poor Taste game, and the messages they send.

/** The game's name, in one place: it's a working title. */
export const TASTE_NAME = "Poor Taste";

export const MIN_SEATS = 3;
export const MAX_SEATS = 20;
export const HAND_SIZE = 10;
export const POINTS_CHOICES = [5, 7, 10, 20] as const;
export const TIME_CHOICES = [60, 90, null] as const; // seconds; null = no limit

export interface TasteSettings {
  points: (typeof POINTS_CHOICES)[number];
  seconds: (typeof TIME_CHOICES)[number];
}

export type TastePhase = "lobby" | "choose" | "judge" | "result" | "over";

export interface HandCard { id: number; text: string }

export interface TasteSeatView {
  id: string;
  name: string;
  connected: boolean;
  score: number;
  /** Dealt into this round (a late joiner waits for the next one). */
  inRound: boolean;
  /** Their answer is on the table. Never says which one. */
  played: boolean;
}

/** One player's answer on the table: its cards once the judge has opened it, or null while face down. */
export type SlotView = string[] | null;

export interface TasteView {
  phase: TastePhase;
  code: string;
  hostId: string | null;
  you: string | null;
  settings: TasteSettings;
  players: TasteSeatView[]; // in join order
  round: number;
  judge: string | null;
  question: { text: string; pick: number } | null;
  hand: HandCard[]; // yours only
  /** Time left to answer when this was sent; null when there's no limit or nobody is choosing. */
  msLeft: number | null;
  slots: SlotView[];       // judging: shuffled, so a slot never says whose it is
  focus: number | null;    // judging: the answer last opened, shown on the question card
  picked: number | null;   // judging: the judge's favourite so far
  /** The judge's device is gone: time before the round is dropped. */
  judgeGoneMs: number | null;
  result: { winner: string | null; cards: string[]; reason?: string } | null; // winner null = round skipped
  nextJudge: string | null; // after a round: who judges the next one
}

export type TasteMove =
  | { type: "play"; cards: number[] } // your answer, in the order the blanks are filled
  | { type: "open"; slot?: number }   // judge: turn over this answer, or the next one
  | { type: "pick"; slot: number }    // judge: favourite so far
  | { type: "confirm" }               // judge: this one wins
  | { type: "next" };                 // the next judge or the host starts the next round

export type TasteHostAction =
  | { type: "settings"; settings: Partial<TasteSettings> }
  | { type: "start" }
  | { type: "again" }
  | { type: "lobby" }
  | { type: "skipRound" }
  | { type: "remove"; playerId: string }
  | { type: "release"; playerId: string };
