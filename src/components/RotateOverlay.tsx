/** Shown by CSS on phones held in portrait. The game keeps running underneath. */
export function RotateOverlay() {
  return (
    <div className="rotate-overlay" role="alert" aria-live="assertive">
      <svg viewBox="0 0 64 64" width="96" height="96" aria-hidden="true" className="rotate-icon">
        <rect x="20" y="6" width="24" height="44" rx="4" fill="none" stroke="currentColor" strokeWidth="3" />
        <path d="M50 44 a18 18 0 0 1 -18 14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        <path d="M30 54 l3 4 -4 3" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <p className="rotate-title">Turn your phone sideways</p>
      <p className="small">Off Script plays in landscape.</p>
    </div>
  );
}
