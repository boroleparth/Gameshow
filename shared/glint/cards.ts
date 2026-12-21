// Glint's stall cards and patrons. Our own list: each tier repeats a set of
// cost shapes for every gem colour, turned around the colour wheel.
export const COLOURS = ["ruby", "jade", "sapphire", "amber", "amethyst"] as const;
export type Colour = (typeof COLOURS)[number];
export type Gem = Colour | "moon";
export const GEMS: Gem[] = [...COLOURS, "moon"];
export type Tier = 1 | 2 | 3;
export type Cost = Partial<Record<Colour, number>>;

export interface Card { id: string; tier: Tier; bonus: Colour; fame: number; cost: Cost }
export interface Patron { id: string; name: string; look: 0 | 1 | 2; need: Cost }

/** A cost shape: offset 0 is the card's own colour, 1–4 the others round the wheel. */
type Shape = { fame: number; cost: [offset: number, n: number][] };

const SHAPES: Record<Tier, Shape[]> = {
  1: [
    { fame: 0, cost: [[1, 1], [2, 1], [3, 1], [4, 1]] },
    { fame: 0, cost: [[1, 1], [2, 1], [3, 2], [4, 1]] },
    { fame: 0, cost: [[1, 2], [2, 2], [4, 1]] },
    { fame: 0, cost: [[0, 1], [2, 3], [4, 1]] },
    { fame: 0, cost: [[1, 2], [3, 1]] },
    { fame: 0, cost: [[2, 2], [4, 2]] },
    { fame: 0, cost: [[3, 3]] },
    { fame: 1, cost: [[1, 4]] },
  ],
  2: [
    { fame: 1, cost: [[1, 2], [2, 2], [3, 3]] },
    { fame: 1, cost: [[0, 2], [1, 3], [4, 3]] },
    { fame: 2, cost: [[2, 1], [3, 4], [4, 2]] },
    { fame: 2, cost: [[1, 5], [3, 3]] },
    { fame: 2, cost: [[2, 5]] },
    { fame: 3, cost: [[0, 6]] },
  ],
  3: [
    { fame: 3, cost: [[1, 3], [2, 3], [3, 5], [4, 3]] },
    { fame: 4, cost: [[2, 7]] },
    { fame: 4, cost: [[0, 3], [2, 6], [3, 3]] },
    { fame: 5, cost: [[0, 3], [2, 7]] },
  ],
};

function build(): Card[] {
  const out: Card[] = [];
  for (const tier of [1, 2, 3] as Tier[]) {
    COLOURS.forEach((bonus, ci) => {
      SHAPES[tier].forEach((s, si) => {
        const cost: Cost = {};
        for (const [off, n] of s.cost) cost[COLOURS[(ci + off) % 5]] = n;
        out.push({ id: `${tier}${bonus[0]}${bonus === "amethyst" ? "m" : ""}${si}`, tier, bonus, fame: s.fame, cost });
      });
    });
  }
  return out;
}

export const CARDS: Card[] = build();
export const cardById = new Map(CARDS.map((c) => [c.id, c]));

export const PATRONS: Patron[] = [
  { id: "duchess", name: "The Duchess", look: 0, need: { ruby: 4, amethyst: 4 } },
  { id: "brine", name: "Captain Brine", look: 1, need: { sapphire: 3, jade: 3, amber: 3 } },
  { id: "mo", name: "Old Mo", look: 2, need: { jade: 4, amber: 4 } },
  { id: "vex", name: "Lady Vex", look: 0, need: { ruby: 3, sapphire: 3, amethyst: 3 } },
  { id: "quill", name: "Master Quill", look: 2, need: { sapphire: 4, jade: 4 } },
  { id: "rhee", name: "Sultana Rhee", look: 0, need: { amber: 3, ruby: 3, amethyst: 3 } },
  { id: "ash", name: "Baron Ash", look: 1, need: { amber: 4, ruby: 4 } },
  { id: "lark", name: "Widow Lark", look: 0, need: { jade: 3, amethyst: 3, sapphire: 3 } },
  { id: "hale", name: "Professor Hale", look: 2, need: { amethyst: 4, sapphire: 4 } },
  { id: "twins", name: "The Twins", look: 1, need: { ruby: 3, jade: 3, amber: 3 } },
];
export const patronById = new Map(PATRONS.map((p) => [p.id, p]));
