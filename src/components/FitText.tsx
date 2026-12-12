import { useLayoutEffect, useRef } from "react";

/**
 * Text auto-sized to the largest font that fits its box, wrapping to at most
 * `maxLines` lines. Used for the full-screen answer, readable across a room.
 */
export function FitText({ text, maxLines = 3, max = 400, min = 18, className = "" }: {
  text: string; maxLines?: number; max?: number; min?: number; className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const b = box.current, t = inner.current;
    if (!b || !t) return;
    const fit = () => {
      const W = b.clientWidth, H = b.clientHeight;
      if (!W || !H) return;
      // Words never break mid-word unless a single word can't fit even at the minimum size.
      t.style.overflowWrap = "normal";
      const fits = (size: number) => {
        t.style.fontSize = `${size}px`;
        const lineH = size * 1.08;
        return t.scrollWidth <= W && t.offsetWidth <= W && t.offsetHeight <= H && t.offsetHeight <= lineH * maxLines + 1;
      };
      let lo = min, hi = max;
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (fits(mid)) lo = mid; else hi = mid;
      }
      if (!fits(lo)) t.style.overflowWrap = "anywhere";
      t.style.fontSize = `${lo}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(b);
    document.fonts?.ready.then(fit);
    return () => ro.disconnect();
  }, [text, maxLines, max, min]);

  return (
    <div ref={box} className={`fit-box ${className}`}>
      <span ref={inner} className="fit-text">{text}</span>
    </div>
  );
}
