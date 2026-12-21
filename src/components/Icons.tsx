// Line icons (24px grid, 2px stroke). Decorative unless given a label.
import type { ReactNode } from "react";

const Svg = ({ size = 20, children }: { size?: number; children: ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

export const Users = ({ size }: { size?: number }) => <Svg size={size}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></Svg>;
export const Clock = ({ size }: { size?: number }) => <Svg size={size}><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></Svg>;
export const Globe = ({ size }: { size?: number }) => <Svg size={size}><circle cx="12" cy="12" r="10" /><path d="M2 12h20" /><path d="M12 2a15 15 0 0 1 0 20a15 15 0 0 1 0-20" /></Svg>;
export const Tv = ({ size }: { size?: number }) => <Svg size={size}><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M8 21h8" /><path d="M12 17v4" /></Svg>;
export const Back = ({ size }: { size?: number }) => <Svg size={size}><path d="M15 18l-6-6 6-6" /></Svg>;
export const Check = ({ size = 16 }: { size?: number }) => <Svg size={size}><path d="M20 6L9 17l-5-5" /></Svg>;
export const Copy = ({ size }: { size?: number }) => <Svg size={size}><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></Svg>;
export const Gear = ({ size }: { size?: number }) => <Svg size={size}><circle cx="12" cy="12" r="3" /><path d="M12 1v3M12 20v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M1 12h3M20 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></Svg>;
export const Mask = ({ size = 34 }: { size?: number }) => <Svg size={size}><path d="M2 12c2-4 6-6 10-6s8 2 10 6c-2 4-6 6-10 6S4 16 2 12z" /><circle cx="8.5" cy="12" r="1.6" /><circle cx="15.5" cy="12" r="1.6" /></Svg>;
