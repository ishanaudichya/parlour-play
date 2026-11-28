/* Name Place Animal Thing palette: a classroom blackboard — green slate
   with old chalk ghosts, a varnished wooden frame, white chalk, and one stick
   of coloured chalk per player from the box in the tray. */

export const SLATE = "#1e3b30";
export const SLATE_DEEP = "#15291f";
export const WOOD = "#7a4a26";
export const WOOD_DARK = "#4e2d15";
export const CHALK = "#f2f0e6";
export const CHALK_2 = "rgba(242,240,230,0.72)";
export const CHALK_3 = "rgba(242,240,230,0.45)";
export const CHALK_LINE = "rgba(242,240,230,0.22)";
export const SMUDGE = "rgba(242,240,230,0.06)";
export const RED_CHALK = "#ff8a80";
export const YELLOW_CHALK = "#ffe27a";
export const SWIFT = [0.16, 1, 0.3, 1] as const;

/** One stick of coloured chalk per seat. */
export const CHALKS = ["#ffe27a", "#9fd3ff", "#ff9fc4", "#b5ec9c", "#ffbf80", "#cdb8ff", "#8ee8dc", "#ff8a80"];
export const chalkOf = (seat: number) => CHALKS[seat % CHALKS.length];

/** Chalk on slate: soft edges and a little dust. */
export const chalkGlow = (c = CHALK) => `0 0 1px ${c}, 0 0 6px rgba(255,255,255,0.08)`;

/* the slate: old wiped chalk, a few smudges, fine grain */
export const BOARD_BG = [
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.05 0'/%3E%3C/filter%3E%3Crect width='220' height='220' filter='url(%23n)'/%3E%3C/svg%3E\")",
  "radial-gradient(42% 30% at 22% 28%, rgba(242,240,230,0.07), transparent 70%)",
  "radial-gradient(35% 26% at 78% 68%, rgba(242,240,230,0.05), transparent 70%)",
  "radial-gradient(60% 40% at 55% 12%, rgba(242,240,230,0.035), transparent 70%)",
  `linear-gradient(180deg, ${SLATE} 0%, ${SLATE_DEEP} 100%)`,
].join(", ");
