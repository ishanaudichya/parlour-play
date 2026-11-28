/* Game-picker poster for Name Place Animal Thing — a corner of a classroom
   blackboard in its wooden frame: a big chalked letter in a ring, and the four
   column heads with an answer each in different chalks. */

import { chalkHand, sketch } from "./font";
import { BOARD_BG, CHALK, CHALK_2, chalkGlow, CHALKS, WOOD, YELLOW_CHALK } from "./palette";

const ROWS: [string, string][] = [
  ["Name", "Meera"],
  ["Place", "Mysuru"],
  ["Animal", "Mongoose"],
  ["Thing", "Mirror"],
];

export function NpatPoster() {
  return (
    <div className="relative flex h-full min-h-[190px] w-full items-center justify-center gap-4 overflow-hidden rounded-lg px-4" style={{ background: BOARD_BG, border: `7px solid ${WOOD}`, color: CHALK }}>
      <div className={`${sketch.className} flex h-[86px] w-[86px] shrink-0 items-center justify-center rounded-full text-[56px] font-bold`} style={{ border: `3px solid ${YELLOW_CHALK}`, textShadow: chalkGlow() }}>
        M
      </div>
      <div className="space-y-0.5">
        {ROWS.map(([k, a], i) => (
          <div key={k} className="flex items-baseline gap-2">
            <span className={`${sketch.className} w-[58px] text-right text-[14px] font-bold`} style={{ color: CHALK_2 }}>
              {k}
            </span>
            <span className={`${chalkHand.className} text-[19px] leading-tight`} style={{ color: CHALKS[i], textShadow: chalkGlow(CHALKS[i]) }}>
              {a}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
