/** Two speech bubbles: one tilted and different, like the imposter's question. */
export function OffScriptArt({ size = 130 }: { size?: number }) {
  return (
    <svg width={size} height={Math.round(size * 0.75)} viewBox="0 0 160 120" aria-hidden="true">
      <g stroke="#05060c" strokeWidth="4" strokeLinejoin="round">
        <path d="M14 20h70a10 10 0 0 1 10 10v34a10 10 0 0 1-10 10H44l-18 16 4-16H14A10 10 0 0 1 4 64V30a10 10 0 0 1 10-10z" fill="#f4f1ea" />
        <path d="M84 40h62a10 10 0 0 1 10 10v30a10 10 0 0 1-10 10h-12l4 16-18-16H84a10 10 0 0 1-10-10V50a10 10 0 0 1 10-10z" fill="#14182b" transform="rotate(8 115 70)" />
      </g>
      <text x="49" y="58" textAnchor="middle" fontFamily="Fredoka, sans-serif" fontWeight="600" fontSize="34" fill="#05060c">?</text>
      <text x="116" y="80" textAnchor="middle" fontFamily="Fredoka, sans-serif" fontWeight="600" fontSize="30" fill="#ff7a59" transform="rotate(8 115 70)">?!</text>
    </svg>
  );
}
