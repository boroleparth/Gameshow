// Poor Taste's drawings: the characters round the table and the laughing card back.
import type { CSSProperties, ReactNode } from "react";

const INK = "#05060c";
const line = { stroke: INK, strokeWidth: 3.5, strokeLinejoin: "round" as const };

/** Hair behind the head, then hair in front of it. */
const HAIR: Record<string, [ReactNode, ReactNode]> = {
  bun: [<circle key="b" cx="60" cy="15" r="13" />, <path key="f" d="M31 48C32 24 88 24 89 48C74 36 46 36 31 48Z" />],
  spikes: [null, <path key="f" d="M30 46L34 22L45 28L52 14L62 25L74 13L78 27L90 24L90 46C76 36 46 36 30 46Z" />],
  cap: [null, <g key="f"><path d="M27 42C27 16 93 16 93 42Z" /><path d="M27 42H106" fill="none" /></g>],
  long: [<path key="b" d="M27 52C22 20 98 20 93 52L97 98H23Z" />, <path key="f" d="M31 54C30 22 90 22 89 54C80 42 66 34 58 32C50 40 40 46 31 54Z" />],
  bob: [<path key="b" d="M26 50C20 18 100 18 94 50L90 78H30Z" />, <path key="f" d="M31 56C28 20 92 20 89 56C86 46 80 40 74 40H46C40 40 34 46 31 56Z" />],
  short: [null, <path key="f" d="M31 50C27 20 54 14 72 19C92 22 93 38 89 52C82 38 66 36 52 38C42 39 35 43 31 50Z" />],
};

// hair, hair colour, shirt, skin, open mouth, glasses. One look per seat, in join order.
const LOOKS: [keyof typeof HAIR, string, string, string, boolean, boolean][] = [
  ["short", "#17171f", "#ffdb58", "#f2c7a5", false, false],
  ["long", "#b5462f", "#8fb8ff", "#6b412b", true, false],
  ["spikes", "#4a3b6b", "#ff9ec4", "#a86e46", false, false],
  ["bun", "#2a1c1a", "#6fe0b0", "#f6d6bd", false, true],
  ["cap", "#7a3f1d", "#ffa94d", "#d99a6c", true, false],
  ["bob", "#17171f", "#c9a7ff", "#8d5a3b", false, false],
  ["short", "#b5462f", "#ff7a59", "#8d5a3b", false, false],
  ["long", "#4a3b6b", "#7fd6e8", "#f2c7a5", true, false],
  ["spikes", "#2a1c1a", "#d8e36b", "#6b412b", false, true],
  ["bun", "#7a3f1d", "#f3b6a0", "#a86e46", false, false],
  ["cap", "#17171f", "#ffdb58", "#f6d6bd", true, false],
  ["bob", "#b5462f", "#8fb8ff", "#d99a6c", false, false],
  ["short", "#4a3b6b", "#ff9ec4", "#d99a6c", false, false],
  ["long", "#2a1c1a", "#6fe0b0", "#8d5a3b", true, true],
  ["spikes", "#7a3f1d", "#ffa94d", "#f2c7a5", false, false],
  ["bun", "#17171f", "#c9a7ff", "#6b412b", false, false],
  ["cap", "#b5462f", "#ff7a59", "#a86e46", true, false],
  ["bob", "#4a3b6b", "#7fd6e8", "#f6d6bd", false, false],
  ["short", "#2a1c1a", "#d8e36b", "#f6d6bd", false, true],
  ["long", "#17171f", "#f3b6a0", "#d99a6c", true, false],
];

/** Someone at the table. `look` is -1 to 1: which way their eyes point. `cheer` puts their arms up. */
export function Person({ index, look = 0, cheer }: { index: number; look?: number; cheer?: boolean }) {
  const [hair, hairColour, shirt, skin, open, glasses] = LOOKS[index % LOOKS.length];
  const [back, front] = HAIR[hair];
  const dx = look * 3;
  return (
    <svg viewBox="0 0 120 160" aria-hidden="true">
      <g fill={hairColour} {...line}>{back}</g>
      {cheer && (
        <g className="pt-arms" strokeLinecap="round">
          <path d="M22 112L6 62M98 112L114 62" stroke={INK} strokeWidth="25" />
          <path d="M22 112L6 62M98 112L114 62" stroke={shirt} strokeWidth="18" />
          <circle cx="5" cy="55" r="10" fill={skin} {...line} />
          <circle cx="115" cy="55" r="10" fill={skin} {...line} />
        </g>
      )}
      <path d="M12 160C10 116 28 100 60 100C92 100 110 116 108 160Z" fill={shirt} {...line} />
      <path d="M50 84H70V103C66 110 54 110 50 103Z" fill={skin} {...line} />
      <ellipse cx="60" cy="58" rx="29" ry="31" fill={skin} {...line} />
      <g fill={hairColour} {...line}>{front}</g>
      <circle cx={49 + dx} cy="58" r="3.6" fill={INK} />
      <circle cx={71 + dx} cy="58" r="3.6" fill={INK} />
      {glasses && <g fill="none" stroke={INK} strokeWidth="3"><circle cx="49" cy="57" r="9" /><circle cx="71" cy="57" r="9" /><path d="M58 57H62" /></g>}
      {open || cheer
        ? <path d="M47 69C52 84 68 84 73 69Z" fill={INK} />
        : <path d="M51 72C56 77 64 77 69 72" fill="none" stroke={INK} strokeWidth="3.5" strokeLinecap="round" />}
    </svg>
  );
}

const face = (
  <>
    <path d="M26 66C36 98 64 98 74 66Z" fill={INK} />
    <path d="M42 84H58V95C54 101 46 101 42 95Z" fill="#ff9ec4" />
    <circle cx="37" cy="50" r="5" fill={INK} />
    <circle cx="63" cy="50" r="5" fill={INK} />
  </>
);

/** The laughing face on the back of every card. Fills its parent. */
export const CardBack = () => <svg className="pt-back" viewBox="0 0 100 140" preserveAspectRatio="xMidYMid slice" aria-hidden="true">{face}</svg>;

/** The game's picture on the hub's picker. */
export function TasteArt({ size = 130 }: { size?: number }) {
  const card = (style: CSSProperties, fill: string, inner?: ReactNode) => (
    <g style={style}><rect x="0" y="0" width="100" height="140" rx="12" fill={fill} stroke={INK} strokeWidth="7" />{inner}</g>
  );
  return (
    <svg width={size} height={Math.round(size * 0.75)} viewBox="0 0 240 180" aria-hidden="true">
      {card({ transform: "translate(22px, 34px) rotate(-12deg)" }, "#ff7a59", <g fill="#05060c"><rect x="16" y="24" width="62" height="10" rx="5" /><rect x="16" y="46" width="46" height="10" rx="5" /><rect x="16" y="68" width="66" height="14" rx="5" fill="#c74a2c" /></g>)}
      {card({ transform: "translate(116px, 12px) rotate(9deg)" }, "#f7f2e6", face)}
    </svg>
  );
}
