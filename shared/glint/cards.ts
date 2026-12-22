// Glint's stall cards and patrons: our own hand-made list.
export const COLOURS = ["ruby", "jade", "sapphire", "amber", "amethyst"] as const;
export type Colour = (typeof COLOURS)[number];
export type Gem = Colour | "moon";
export const GEMS: Gem[] = [...COLOURS, "moon"];
export type Tier = 1 | 2 | 3;
export type Cost = Partial<Record<Colour, number>>;

export interface Card { id: string; tier: Tier; bonus: Colour; fame: number; cost: Cost }
export interface Patron { id: string; name: string; look: 0 | 1 | 2; need: Cost }

/**
 * The deck, written out card by card. Each tier keeps the usual spread of prices
 * (Carts cost 3–5 and mostly score nothing, Shops 5–8, Palaces 7–14), but which
 * colours a card asks for is mixed by hand rather than turned round the colour
 * wheel, so no colour's stalls all lean on the same neighbour and every colour is
 * asked for about as often as the others.
 */
export const CARDS: Card[] = [
  // Carts · ruby
  { id: "1r0", tier: 1, bonus: "ruby", fame: 0, cost: { jade: 1, sapphire: 1, amber: 1, amethyst: 1 } },
  { id: "1r1", tier: 1, bonus: "ruby", fame: 0, cost: { jade: 1, sapphire: 1, amber: 2, amethyst: 1 } },
  { id: "1r2", tier: 1, bonus: "ruby", fame: 0, cost: { jade: 2, sapphire: 1, amethyst: 2 } },
  { id: "1r3", tier: 1, bonus: "ruby", fame: 0, cost: { ruby: 1, jade: 1, amber: 3 } },
  { id: "1r4", tier: 1, bonus: "ruby", fame: 0, cost: { amber: 2, amethyst: 1 } },
  { id: "1r5", tier: 1, bonus: "ruby", fame: 0, cost: { sapphire: 2, amethyst: 2 } },
  { id: "1r6", tier: 1, bonus: "ruby", fame: 0, cost: { jade: 3 } },
  { id: "1r7", tier: 1, bonus: "ruby", fame: 1, cost: { sapphire: 4 } },
  // Carts · jade
  { id: "1j0", tier: 1, bonus: "jade", fame: 0, cost: { ruby: 1, sapphire: 1, amber: 1, amethyst: 1 } },
  { id: "1j1", tier: 1, bonus: "jade", fame: 0, cost: { ruby: 1, sapphire: 2, amber: 1, amethyst: 1 } },
  { id: "1j2", tier: 1, bonus: "jade", fame: 0, cost: { ruby: 1, sapphire: 2, amber: 2 } },
  { id: "1j3", tier: 1, bonus: "jade", fame: 0, cost: { ruby: 3, jade: 1, sapphire: 1 } },
  { id: "1j4", tier: 1, bonus: "jade", fame: 0, cost: { ruby: 1, sapphire: 2 } },
  { id: "1j5", tier: 1, bonus: "jade", fame: 0, cost: { amber: 2, amethyst: 2 } },
  { id: "1j6", tier: 1, bonus: "jade", fame: 0, cost: { amber: 3 } },
  { id: "1j7", tier: 1, bonus: "jade", fame: 1, cost: { amethyst: 4 } },
  // Carts · sapphire
  { id: "1s0", tier: 1, bonus: "sapphire", fame: 0, cost: { ruby: 1, jade: 1, amber: 1, amethyst: 1 } },
  { id: "1s1", tier: 1, bonus: "sapphire", fame: 0, cost: { ruby: 1, jade: 1, amber: 1, amethyst: 2 } },
  { id: "1s2", tier: 1, bonus: "sapphire", fame: 0, cost: { ruby: 2, amber: 2, amethyst: 1 } },
  { id: "1s3", tier: 1, bonus: "sapphire", fame: 0, cost: { jade: 3, sapphire: 1, amethyst: 1 } },
  { id: "1s4", tier: 1, bonus: "sapphire", fame: 0, cost: { ruby: 2, amber: 1 } },
  { id: "1s5", tier: 1, bonus: "sapphire", fame: 0, cost: { ruby: 2, amber: 2 } },
  { id: "1s6", tier: 1, bonus: "sapphire", fame: 0, cost: { amethyst: 3 } },
  { id: "1s7", tier: 1, bonus: "sapphire", fame: 1, cost: { jade: 4 } },
  // Carts · amber
  { id: "1a0", tier: 1, bonus: "amber", fame: 0, cost: { ruby: 1, jade: 1, sapphire: 1, amethyst: 1 } },
  { id: "1a1", tier: 1, bonus: "amber", fame: 0, cost: { ruby: 1, jade: 2, sapphire: 1, amethyst: 1 } },
  { id: "1a2", tier: 1, bonus: "amber", fame: 0, cost: { ruby: 2, jade: 1, amethyst: 2 } },
  { id: "1a3", tier: 1, bonus: "amber", fame: 0, cost: { ruby: 1, amber: 1, amethyst: 3 } },
  { id: "1a4", tier: 1, bonus: "amber", fame: 0, cost: { jade: 1, amethyst: 2 } },
  { id: "1a5", tier: 1, bonus: "amber", fame: 0, cost: { jade: 2, sapphire: 2 } },
  { id: "1a6", tier: 1, bonus: "amber", fame: 0, cost: { sapphire: 3 } },
  { id: "1a7", tier: 1, bonus: "amber", fame: 1, cost: { ruby: 4 } },
  // Carts · amethyst
  { id: "1am0", tier: 1, bonus: "amethyst", fame: 0, cost: { ruby: 1, jade: 1, sapphire: 1, amber: 1 } },
  { id: "1am1", tier: 1, bonus: "amethyst", fame: 0, cost: { ruby: 2, jade: 1, sapphire: 1, amber: 1 } },
  { id: "1am2", tier: 1, bonus: "amethyst", fame: 0, cost: { jade: 2, sapphire: 2, amber: 1 } },
  { id: "1am3", tier: 1, bonus: "amethyst", fame: 0, cost: { sapphire: 3, amber: 1, amethyst: 1 } },
  { id: "1am4", tier: 1, bonus: "amethyst", fame: 0, cost: { jade: 2, sapphire: 1 } },
  { id: "1am5", tier: 1, bonus: "amethyst", fame: 0, cost: { ruby: 2, jade: 2 } },
  { id: "1am6", tier: 1, bonus: "amethyst", fame: 0, cost: { ruby: 3 } },
  { id: "1am7", tier: 1, bonus: "amethyst", fame: 1, cost: { amber: 4 } },
  // Shops · ruby
  { id: "2r0", tier: 2, bonus: "ruby", fame: 1, cost: { jade: 2, amber: 2, amethyst: 3 } },
  { id: "2r1", tier: 2, bonus: "ruby", fame: 1, cost: { ruby: 2, jade: 3, amber: 3 } },
  { id: "2r2", tier: 2, bonus: "ruby", fame: 2, cost: { sapphire: 1, amber: 2, amethyst: 4 } },
  { id: "2r3", tier: 2, bonus: "ruby", fame: 2, cost: { jade: 3, sapphire: 5 } },
  { id: "2r4", tier: 2, bonus: "ruby", fame: 2, cost: { sapphire: 5 } },
  { id: "2r5", tier: 2, bonus: "ruby", fame: 3, cost: { ruby: 6 } },
  // Shops · jade
  { id: "2j0", tier: 2, bonus: "jade", fame: 1, cost: { sapphire: 3, amber: 2, amethyst: 2 } },
  { id: "2j1", tier: 2, bonus: "jade", fame: 1, cost: { ruby: 3, jade: 2, amethyst: 3 } },
  { id: "2j2", tier: 2, bonus: "jade", fame: 2, cost: { ruby: 2, sapphire: 4, amber: 1 } },
  { id: "2j3", tier: 2, bonus: "jade", fame: 2, cost: { amber: 5, amethyst: 3 } },
  { id: "2j4", tier: 2, bonus: "jade", fame: 2, cost: { ruby: 5 } },
  { id: "2j5", tier: 2, bonus: "jade", fame: 3, cost: { jade: 6 } },
  // Shops · sapphire
  { id: "2s0", tier: 2, bonus: "sapphire", fame: 1, cost: { ruby: 2, jade: 2, amber: 3 } },
  { id: "2s1", tier: 2, bonus: "sapphire", fame: 1, cost: { sapphire: 2, amber: 3, amethyst: 3 } },
  { id: "2s2", tier: 2, bonus: "sapphire", fame: 2, cost: { ruby: 4, jade: 1, amethyst: 2 } },
  { id: "2s3", tier: 2, bonus: "sapphire", fame: 2, cost: { jade: 5, amber: 3 } },
  { id: "2s4", tier: 2, bonus: "sapphire", fame: 2, cost: { amethyst: 5 } },
  { id: "2s5", tier: 2, bonus: "sapphire", fame: 3, cost: { sapphire: 6 } },
  // Shops · amber
  { id: "2a0", tier: 2, bonus: "amber", fame: 1, cost: { ruby: 3, sapphire: 2, amethyst: 2 } },
  { id: "2a1", tier: 2, bonus: "amber", fame: 1, cost: { ruby: 3, sapphire: 3, amber: 2 } },
  { id: "2a2", tier: 2, bonus: "amber", fame: 2, cost: { jade: 4, sapphire: 2, amethyst: 1 } },
  { id: "2a3", tier: 2, bonus: "amber", fame: 2, cost: { ruby: 3, amethyst: 5 } },
  { id: "2a4", tier: 2, bonus: "amber", fame: 2, cost: { jade: 5 } },
  { id: "2a5", tier: 2, bonus: "amber", fame: 3, cost: { amber: 6 } },
  // Shops · amethyst
  { id: "2am0", tier: 2, bonus: "amethyst", fame: 1, cost: { ruby: 2, jade: 3, sapphire: 2 } },
  { id: "2am1", tier: 2, bonus: "amethyst", fame: 1, cost: { jade: 3, sapphire: 3, amethyst: 2 } },
  { id: "2am2", tier: 2, bonus: "amethyst", fame: 2, cost: { ruby: 1, jade: 2, amber: 4 } },
  { id: "2am3", tier: 2, bonus: "amethyst", fame: 2, cost: { ruby: 5, sapphire: 3 } },
  { id: "2am4", tier: 2, bonus: "amethyst", fame: 2, cost: { amber: 5 } },
  { id: "2am5", tier: 2, bonus: "amethyst", fame: 3, cost: { amethyst: 6 } },
  // Palaces · ruby
  { id: "3r0", tier: 3, bonus: "ruby", fame: 3, cost: { jade: 3, sapphire: 3, amber: 3, amethyst: 5 } },
  { id: "3r1", tier: 3, bonus: "ruby", fame: 4, cost: { amber: 7 } },
  { id: "3r2", tier: 3, bonus: "ruby", fame: 4, cost: { ruby: 3, jade: 6, amethyst: 3 } },
  { id: "3r3", tier: 3, bonus: "ruby", fame: 5, cost: { ruby: 3, sapphire: 7 } },
  // Palaces · jade
  { id: "3j0", tier: 3, bonus: "jade", fame: 3, cost: { ruby: 3, sapphire: 5, amber: 3, amethyst: 3 } },
  { id: "3j1", tier: 3, bonus: "jade", fame: 4, cost: { ruby: 7 } },
  { id: "3j2", tier: 3, bonus: "jade", fame: 4, cost: { jade: 3, amber: 3, amethyst: 6 } },
  { id: "3j3", tier: 3, bonus: "jade", fame: 5, cost: { jade: 3, amber: 7 } },
  // Palaces · sapphire
  { id: "3s0", tier: 3, bonus: "sapphire", fame: 3, cost: { ruby: 3, jade: 3, amber: 5, amethyst: 3 } },
  { id: "3s1", tier: 3, bonus: "sapphire", fame: 4, cost: { amethyst: 7 } },
  { id: "3s2", tier: 3, bonus: "sapphire", fame: 4, cost: { ruby: 6, jade: 3, sapphire: 3 } },
  { id: "3s3", tier: 3, bonus: "sapphire", fame: 5, cost: { jade: 7, sapphire: 3 } },
  // Palaces · amber
  { id: "3a0", tier: 3, bonus: "amber", fame: 3, cost: { ruby: 5, jade: 3, sapphire: 3, amethyst: 3 } },
  { id: "3a1", tier: 3, bonus: "amber", fame: 4, cost: { jade: 7 } },
  { id: "3a2", tier: 3, bonus: "amber", fame: 4, cost: { ruby: 3, sapphire: 6, amber: 3 } },
  { id: "3a3", tier: 3, bonus: "amber", fame: 5, cost: { amber: 3, amethyst: 7 } },
  // Palaces · amethyst
  { id: "3am0", tier: 3, bonus: "amethyst", fame: 3, cost: { ruby: 3, jade: 5, sapphire: 3, amber: 3 } },
  { id: "3am1", tier: 3, bonus: "amethyst", fame: 4, cost: { sapphire: 7 } },
  { id: "3am2", tier: 3, bonus: "amethyst", fame: 4, cost: { sapphire: 3, amber: 6, amethyst: 3 } },
  { id: "3am3", tier: 3, bonus: "amethyst", fame: 5, cost: { ruby: 7, amethyst: 3 } },
];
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
