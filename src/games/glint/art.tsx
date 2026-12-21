// Glint's pieces, drawn in SVG: cut gems, night-scene stall cards and patrons.
import { useId } from "react";
import type { Card, Colour, Gem, Patron, Tier } from "../../../shared/glint/cards";
import { COLOURS } from "../../../shared/glint/cards";

type Pt = [number, number];
const ring = (n: number, r: number, turn = 0): Pt[] =>
  Array.from({ length: n }, (_, i) => [24 + r * Math.cos(turn + (i * 2 * Math.PI) / n), 24 + r * Math.sin(turn + (i * 2 * Math.PI) / n)]);

/** Each gem has its own cut, so colour is never the only clue. */
const OUTLINE: Record<Gem, Pt[]> = {
  ruby: [[8, 8], [40, 8], [44, 13], [27, 43], [21, 43], [4, 13]],
  jade: [[13, 5], [35, 5], [42, 12], [42, 36], [35, 43], [13, 43], [6, 36], [6, 12]],
  sapphire: ring(12, 20),
  amber: ring(6, 20, Math.PI / 6),
  amethyst: [[24, 3], [33, 13], [38, 24], [33, 35], [24, 45], [15, 35], [10, 24], [15, 13]],
  moon: ring(16, 19),
};

export const TONE: Record<Gem, { deep: string; mid: string; light: string; dark: string }> = {
  ruby: { deep: "#5c0a16", mid: "#c4223a", light: "#ff8392", dark: "#8e1428" },
  jade: { deep: "#0a4a30", mid: "#1f9a63", light: "#7ee8b4", dark: "#137048" },
  sapphire: { deep: "#0b2560", mid: "#2462cc", light: "#8cc0ff", dark: "#173f99" },
  amber: { deep: "#7a4004", mid: "#e08f12", light: "#ffd77a", dark: "#ad6509" },
  amethyst: { deep: "#341160", mid: "#7c3fc4", light: "#d2b0ff", dark: "#552694" },
  moon: { deep: "#7d869e", mid: "#cdd3e3", light: "#ffffff", dark: "#a9b2c8" },
};
export const GEM_NAME: Record<Gem, string> = { ruby: "Ruby", jade: "Jade", sapphire: "Sapphire", amber: "Amber", amethyst: "Amethyst", moon: "Moonstone" };

const f = (n: number) => Math.round(n * 10) / 10;
const poly = (pts: Pt[]) => "M" + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join("L") + "z";

const CUT = Object.fromEntries(
  (Object.keys(OUTLINE) as Gem[]).map((k) => {
    const o = OUTLINE[k];
    const cx = o.reduce((s, p) => s + p[0], 0) / o.length;
    const cy = o.reduce((s, p) => s + p[1], 0) / o.length;
    const kk = k === "moon" ? 0.62 : 0.52;
    const t = o.map(([x, y]) => [cx + (x - cx) * kk, cy + (y - cy) * kk] as Pt);
    let a = "", b = "", lines = "";
    o.forEach((p, i) => {
      const j = (i + 1) % o.length;
      const q = poly([p, o[j], t[j], t[i]]);
      if (i % 2) b += q; else a += q;
      lines += `M${f(p[0])} ${f(p[1])}L${f(t[i][0])} ${f(t[i][1])}`;
    });
    return [k, { outer: poly(o), table: poly(t), a, b, lines, shine: `M${f(cx - 9)} ${f(cy - 6)}l5 -4 2 2 -5 4z` }];
  }),
) as Record<Gem, { outer: string; table: string; a: string; b: string; lines: string; shine: string }>;

function GemPaths({ g }: { g: Gem }) {
  const c = CUT[g], t = TONE[g];
  return (
    <>
      <path d={c.outer} fill={t.deep} />
      <path d={c.a} fill={t.mid} />
      <path d={c.b} fill={t.dark} />
      <path d={c.table} fill={t.light} />
      <path d={c.lines} fill="none" stroke={t.deep} strokeWidth=".8" opacity=".55" />
      <path d={c.outer} fill="none" stroke="#0b0d18" strokeWidth="1.6" strokeLinejoin="round" />
      <path d={c.shine} fill="#fff" opacity=".85" />
    </>
  );
}

/** A cut gem. `loose` adds a shadow and a sparkle, for gems lying on the table. */
export function GemIcon({ g, size = 24, loose, label }: { g: Gem; size?: number | string; loose?: boolean; label?: string }) {
  return (
    <svg className="gl-gem" width={size} height={size} viewBox="0 0 48 48" style={{ overflow: "visible" }} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {loose && <ellipse cx="24" cy="45" rx="15" ry="3" fill="#000" opacity=".45" />}
      {loose && <circle cx="24" cy="24" r="20" fill={TONE[g].mid} opacity=".18" />}
      <g transform={loose ? "translate(1.2 0) scale(.95)" : undefined}><GemPaths g={g} /></g>
      {loose && <path d="M30 9l1.2 3 3 1.2-3 1.2-1.2 3-1.2-3-3-1.2 3-1.2z" fill="#fff" opacity=".9" />}
    </svg>
  );
}

const STARS = "M14 22h1.6v1.6H14z M34 12h1.2v1.2H34z M58 28h1.6v1.6H58z M80 14h1.2v1.2H80z M120 24h1.6v1.6H120z M100 56h1.2v1.2H100z M24 50h1.2v1.2H24z M128 66h1.2v1.2H128z";
const SCENE: Record<Tier, { sil: string; glow: string; awning?: string; moon?: boolean }> = {
  1: {
    sil: "M0 152Q70 142 140 152V190H0z M28 116h70v22H28z M34 142a10 10 0 1 1 20 0a10 10 0 1 1-20 0z M72 142a10 10 0 1 1 20 0a10 10 0 1 1-20 0z M98 120l24-11 2 4-24 11z M113 152V94h3v58z M110 92h9v4h-9z",
    glow: "M36 116l6-9 6 9z M52 116l6-11 6 11z M70 116l5-8 5 8z M110 96h9v9h-9z",
  },
  2: {
    sil: "M0 154H140V190H0z M22 108h5v46h-5z M113 108h5v46h-5z M16 126h108v28H16z M12 92h116l-9 16H21z",
    glow: "M40 112a5 5 0 1 1 10 0a5 5 0 1 1-10 0z M90 112a5 5 0 1 1 10 0a5 5 0 1 1-10 0z M30 122l5-7 5 7z M50 122l5-9 5 9z M72 122l5-6 5 6z M96 122l5-8 5 8z",
    awning: "M12 92h116l-9 16H21z",
  },
  3: {
    sil: "M0 154H140V190H0z M18 154V110h104v44z M44 110a26 26 0 0 1 52 0z M69 84h2v-16h-2z M22 110V80h10v30z M108 110V80h10v30z M22 80a5 5 0 0 1 10 0z M108 80a5 5 0 0 1 10 0z",
    glow: "M52 124h7v12h-7z M66 118h8v18h-8z M81 124h7v12h-7z M25 92h4v8h-4z M111 92h4v8h-4z",
    moon: true,
  },
};
export const TIER_NAME: Record<Tier, string> = { 1: "Cart", 2: "Shop", 3: "Palace" };
export const TIER_PLURAL: Record<Tier, string> = { 1: "Carts", 2: "Shops", 3: "Palaces" };
export const NUMERAL: Record<Tier, string> = { 1: "I", 2: "II", 3: "III" };

export const costList = (card: Card) => COLOURS.filter((c) => card.cost[c]).map((c) => [c, card.cost[c]!] as [Colour, number]);
export const cardLabel = (card: Card) => `${GEM_NAME[card.bonus]} ${TIER_NAME[card.tier].toLowerCase()}, ${card.fame} fame, costs ${costList(card).map(([c, n]) => `${n} ${GEM_NAME[c].toLowerCase()}`).join(", ")}`;

/** A stall card: a night scene in its gem's colours, the gem it gives (top left), fame (top right) and cost (bottom). */
export function CardFace({ card }: { card: Card }) {
  const id = "sky" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const t = TONE[card.bonus], s = SCENE[card.tier];
  return (
    <span className="gl-card-face">
      <svg className="gl-scene" viewBox="0 0 140 190" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={t.deep} /><stop offset="1" stopColor={t.mid} /></linearGradient></defs>
        <rect width="140" height="190" fill={`url(#${id})`} />
        <path d={STARS} fill="#fff" opacity=".75" />
        {s.moon && <circle cx="111" cy="40" r="13" fill="#f6e7b8" />}
        <path d={s.sil} fill="#0b0d18" opacity=".94" />
        {s.awning && <path d={s.awning} fill={t.light} opacity=".35" />}
        <path d={s.glow} fill="#ffd27a" />
      </svg>
      <span className="gl-card-rim" />
      <span className="gl-card-gem"><GemIcon g={card.bonus} size="100%" /></span>
      {card.fame > 0 && <span className="gl-card-fame">{card.fame}</span>}
      <span className="gl-card-cost">
        {costList(card).map(([c, n]) => <span key={c}><GemIcon g={c} size="1.15em" />{n}</span>)}
      </span>
    </span>
  );
}

/** The back of a card, for decks and cards held face down. */
export function CardBack({ tier, count }: { tier: Tier; count?: number }) {
  return (
    <span className="gl-card-back">
      <span className="gl-back-num">{NUMERAL[tier]}</span>
      <span className="gl-back-name">{TIER_PLURAL[tier]}</span>
      {count !== undefined && <span className="gl-back-count">{count} left</span>}
    </span>
  );
}

const BUSTS = [
  "M20 46c0-10 6-16 14-16s14 6 14 16z M27 20a7 7 0 1 1 14 0a7 7 0 1 1-14 0z M23 18c2-8 20-8 22 0l-2 -4h-18z",
  "M18 46c0-10 7-16 16-16s16 6 16 16z M27 21a7 7 0 1 1 14 0a7 7 0 1 1-14 0z M24 15h20l-3-6h-14z",
  "M19 46c0-11 6-17 15-17s15 6 15 17z M27 20a7 7 0 1 1 14 0a7 7 0 1 1-14 0z M26 26c-6 4-8 10-7 14l6-6z M42 26c6 4 8 10 7 14l-6-6z",
];

/** A patron: a cameo portrait, their name, and the stalls they want to see. */
export function PatronTile({ p, small }: { p: Patron; small?: boolean }) {
  const first = COLOURS.find((c) => p.need[c])!;
  const need = COLOURS.filter((c) => p.need[c]);
  return (
    <span className={`gl-patron ${small ? "small" : ""}`} aria-label={`${p.name}, 3 fame, visits once you have ${need.map((c) => `${p.need[c]} ${GEM_NAME[c].toLowerCase()}`).join(", ")} stalls`}>
      <svg className="gl-cameo" viewBox="0 0 68 56" aria-hidden="true">
        <ellipse cx="34" cy="28" rx="31" ry="26" fill={TONE[first].dark} stroke="#6b4e16" strokeWidth="3" />
        <path d={BUSTS[p.look]} fill="#0b0d18" opacity=".85" transform="translate(0 6)" />
      </svg>
      <span className="gl-patron-body">
        <span className="gl-patron-name">{p.name}</span>
        <span className="gl-need">{need.map((c) => <Stall key={c} c={c} n={p.need[c]!} />)}</span>
      </span>
      <span className="gl-patron-fame">3</span>
    </span>
  );
}

/** A little stack showing how many stalls of a colour. */
export function Stall({ c, n, dim }: { c: Colour; n: number; dim?: boolean }) {
  const t = TONE[c];
  return <span className="gl-stall" style={{ background: `linear-gradient(${t.light}, ${t.mid} 45%, ${t.deep})`, opacity: dim ? 0.3 : 1 }}>{n}</span>;
}

/** The game's picture on the hub's picker. */
export function GlintArt({ size = 130 }: { size?: number }) {
  const gems: Gem[] = ["ruby", "jade", "sapphire", "amber", "amethyst", "moon"];
  return (
    <svg width={size} height={Math.round(size * 0.5)} viewBox="0 0 192 96" aria-hidden="true">
      {gems.map((g, i) => (
        <g key={g} transform={`translate(${4 + i * 30} ${i % 2 ? 40 : 14}) scale(.9)`}><GemPaths g={g} /></g>
      ))}
    </svg>
  );
}
