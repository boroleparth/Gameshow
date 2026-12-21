// What devices see of a Glint game, and the messages they send.
import type { Card, Colour, Gem, Patron, Tier } from "./cards";

export type PublicCard = Card;
export type HiddenCard = { hidden: true; tier: Tier };
/** The last stall opened, so screens can animate it: the card flies to the buyer, the gems paid fly to the bank. */
export interface BuyEvent { seq: number; who: string; card: Card; from: "market" | "held"; tier: Tier; slot: number; pay: Record<Gem, number> }
export interface LogLine { n: number; who: string | null; text: string }

export interface SeatView {
  id: string;
  name: string;
  connected: boolean;
  gems: Record<Gem, number>;
  bonus: Record<Colour, number>;
  fame: number;
  cards: number;
  held: (PublicCard | HiddenCard)[];
  patrons: Patron[];
}

export interface GlintView {
  phase: "lobby" | "play" | "over";
  code: string;
  hostId: string | null;
  you: string | null;
  players: SeatView[];            // in turn order once the game starts
  turn: string | null;            // whose turn
  round: number;
  market: Record<Tier, (PublicCard | null)[]>;
  decks: Record<Tier, number>;
  bank: Record<Gem, number>;
  patrons: Patron[];
  pending: null | { kind: "discard"; n: number } | { kind: "patron"; options: string[] }; // only for the player whose turn it is
  waitingOn: "discard" | "patron" | null;
  lastRound: boolean;
  log: LogLine[];
  winners: string[];
  canPass: boolean;
  lastBuy: BuyEvent | null;
}

export type GlintHostAction = { type: "start" } | { type: "newGame" } | { type: "end" } | { type: "skipTurn" } | { type: "remove"; playerId: string } | { type: "release"; playerId: string };
