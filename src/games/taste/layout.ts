// Where everything sits for a given screen: the tilted table, the people round
// it and the cards on it. Sizes come from the approved designs (1280x800, and
// 390x844 for phones) and scale to the screen.

export type Shape = "wide" | "tall" | "short"; // laptop, upright phone, sideways phone

export interface Layout {
  shape: Shape;
  /** One design pixel, in screen pixels. */
  u: number;
  W: number;
  H: number;
  table: { d: number; cx: number; cy: number; tilt: number; persp: number };
}

const RAD = Math.PI / 180;

export function shapeOf(W: number, H: number): Shape {
  if (H >= W) return "tall";
  return W < 900 || H < 540 ? "short" : "wide";
}

export function layoutFor(W: number, H: number, judging: boolean): Layout {
  const shape = shapeOf(W, H);
  if (shape === "wide") {
    const u = Math.min(W / 1280, H / 800);
    const spare = H - 800 * u; // squarer screens: let the table sink a little into the extra height
    return {
      shape, u, W, H,
      table: judging
        ? { d: 1120 * u, cx: W / 2, cy: 560 * u + spare * 0.3, tilt: 26, persp: 1300 * u }
        : { d: 1000 * u, cx: W / 2, cy: 392 * u + spare * 0.4, tilt: 56, persp: 1300 * u },
    };
  }
  if (shape === "tall") {
    const u = Math.min(W / 390, H / 844);
    // Judging: the table fills the width, with its far edge always at the same height.
    const r = 330 * Math.max(u, W / 390), far = (r * Math.cos(20 * RAD) * 900 * u) / (900 * u + r * Math.sin(20 * RAD));
    const spare = H - 844 * u;
    return {
      shape, u, W, H,
      table: judging
        ? { d: 2 * r, cx: W / 2, cy: 212 * u + far, tilt: 20, persp: 900 * u }
        : { d: 464 * u, cx: W / 2, cy: 318 * u + spare * 0.3, tilt: 50, persp: 700 * u },
    };
  }
  const u = Math.min(W / 844, H / 390);
  const spare = H - 390 * u; // nearly square screens: clear the top bar, which does not shrink
  return {
    shape, u, W, H,
    table: judging
      ? { d: 2600 * u, cx: W / 2, cy: 768 * u, tilt: 30, persp: 1000 * u } // a gentle curve, so the people clear the answers
      : { d: 680 * u, cx: W / 2, cy: 206 * u + spare * 0.25, tilt: 60, persp: 900 * u },
  };
}

/** A point on the table top (from its centre, y towards you) as it looks on screen, with its scale. */
export function onScreen(l: Layout, x: number, y: number) {
  const { cx, cy, tilt, persp } = l.table;
  const f = persp / (persp - y * Math.sin(tilt * RAD));
  return { x: cx + x * f, y: cy + y * Math.cos(tilt * RAD) * f, f };
}

export interface Seat {
  /** Screen position of the person's middle and feet, their width, and whether their name fits. */
  x: number; y: number; w: number; named: boolean;
  /** Where their answer lands on the table top, and its turn. */
  cardX: number; cardY: number; turn: number;
  look: number;
}

/** Seats for everyone but you, left to right round the far side of the table. */
export function seatsFor(l: Layout, n: number, judging: boolean): Seat[] {
  const R = l.table.d / 2;
  const full = Math.min(1, Math.max(0, (n - 5) / 14)); // 0 with 6 at the table, 1 with 20
  const crowded = l.shape !== "wide" && n > 7;
  const mix = (a: number, b: number) => a + (b - a) * full;
  let spread: number, wide: number, size: number;
  if (l.shape === "wide") [spread, wide, size] = judging ? [mix(82, 92), mix(1.03, 1.06), mix(110, 84)] : [mix(103, 106), mix(1.09, 1.14), mix(115, 86)];
  else if (l.shape === "tall") [spread, wide, size] = judging ? [30, 1.06, crowded ? 48 : 83] : [crowded ? 50 : 54, 1, crowded ? 50 : 82];
  else [spread, wide, size] = judging ? [14, 1, crowded ? 62 : 74] : [crowded ? 78 : 72, 1.06, crowded ? 50 : 70];
  if (n < 5) spread *= n < 2 ? 0 : 0.5 + n * 0.1;
  return Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
    const a = t * spread * RAD;
    const px = Math.sin(a) * R, py = -Math.cos(a) * R;
    const p = onScreen(l, px * wide, py);
    const w = size * l.u * p.f;
    // Crowded phones: every second person stands a little further back.
    const back = crowded && i % 2 ? w * 0.5 : 0;
    const ring = n > 8 ? 0.7 : 0.58;
    return {
      x: Math.min(l.W - w * 0.42, Math.max(w * 0.42, p.x)),
      y: p.y - back + w * 0.06, w, named: !crowded,
      cardX: px * ring, cardY: py * ring + R * (n > 8 ? 0.06 : 0.1), turn: ((i * 47) % 40) - 20 - t * 14,
      look: -t,
    };
  });
}
