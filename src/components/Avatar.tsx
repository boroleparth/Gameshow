const COLOURS = ["#ff7a59", "#ffdb58", "#4ecdc4", "#b59cff", "#6fe0b0", "#ff8fb1", "#7cc4ff"];

/** A player's coloured initial. The colour follows their seat, so it stays put all game. */
export function Avatar({ name, index, size }: { name: string; index: number; size?: number }) {
  const initial = [...new Intl.Segmenter().segment(name.trim())][0]?.segment.toUpperCase() ?? "?";
  return (
    <span className="av" aria-hidden="true" style={{ background: COLOURS[index % COLOURS.length], ...(size ? { width: size, height: size, fontSize: size * 0.46 } : {}) }}>
      {initial}
    </span>
  );
}
