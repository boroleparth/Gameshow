/** Placeholder art for a game that isn't built yet. */
export function SoonArt({ size = 90 }: { size?: number }) {
  return (
    <svg width={size} height={Math.round(size * 0.75)} viewBox="0 0 160 120" aria-hidden="true">
      <g stroke="#05060c" strokeWidth="5">
        <circle cx="50" cy="60" r="34" fill="#f4f1ea" />
        <rect x="82" y="30" width="60" height="60" rx="12" fill="#14182b" transform="rotate(12 112 60)" />
      </g>
    </svg>
  );
}
