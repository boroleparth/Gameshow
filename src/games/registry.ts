// The games on the hub's picker. Each game lives in its own folder under
// src/games/ with its info, art and screens; its rules run on the host device.
import type { ComponentType } from "react";
import type { PlayMode } from "../../shared/types";
import { OffScriptArt } from "./offscript/Art";
import { GlintArt } from "./glint/art";
import { TasteArt } from "./taste/art";
import { TASTE_NAME } from "../../shared/taste/types";

export interface GameInfo {
  id: string;
  name: string;
  pitch: string;
  steps: string[];      // how a round goes, shown on the game's page
  players: [number, number];
  minutes: number;
  colour: string;       // the game's card colour
  modes: PlayMode[];    // the ways this game can be played
  ready: boolean;       // false: shown as "Coming soon"
  upright?: boolean;    // also plays on a phone held upright
  oneScreen?: boolean;  // can also be played by everyone on one device, passing turns
  Art: ComponentType<{ size?: number }>;
}

export const GAMES: GameInfo[] = [
  {
    id: "offscript",
    name: "Off Script",
    pitch: "Everyone gets a weird question. Someone got a different one.",
    steps: ["Everyone answers a weird question", "Reveal: one person had a different one", "Argue on the call, vote them out"],
    players: [4, 20],
    minutes: 20,
    colour: "#ff7a59",
    modes: ["online", "tv"],
    ready: true,
    Art: OffScriptArt,
  },
  {
    id: "glint",
    name: "Glint",
    pitch: "Trade gems at the night bazaar. First to 15 fame ends the night.",
    steps: ["Take gems from the bank", "Open stalls: each one is a gem you keep forever", "First to 15 fame ends the night. Most fame wins"],
    players: [2, 4],
    minutes: 30,
    colour: "#ffdb58",
    modes: ["online"],
    oneScreen: true,
    ready: true,
    Art: GlintArt,
  },
  {
    id: "taste",
    name: TASTE_NAME,
    pitch: "Fill in the blank with something awful. For adults.",
    steps: ["A question with a blank goes on the table", "Everyone drops an answer face down", "The judge picks a favourite. Its owner scores and judges next"],
    players: [3, 20],
    minutes: 30,
    colour: "#4ecdc4",
    modes: ["online"],
    ready: true,
    upright: true,
    Art: TasteArt,
  },
];

export const gameById = (id: string) => GAMES.find((g) => g.id === id);
