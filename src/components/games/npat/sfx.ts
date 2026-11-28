/* Name Place Animal Thing sound bank — a classroom. The school bell to start
   a round and for "Stop!", chalk squeaks for the letter and the marks, a
   duster swipe between rounds, a pencil-down tap when pens go down. */

import { makeBank, noise, tone } from "@/lib/client/synthCore";

export type NpatSfx = "bell" | "chalk" | "duster" | "pensDown" | "tick" | "veto" | "mark" | "yourStop" | "win" | "draw";

export const npatSfx = makeBank<NpatSfx>({
  bell() {
    // a brass bell: a bright partial and a long shimmer, struck a few times
    for (const at of [0, 0.13, 0.26, 0.39]) {
      tone({ f: 1567.98, type: "sine", at, dur: 0.5, g: 0.04 });
      tone({ f: 2349.3, type: "sine", at, dur: 0.35, g: 0.018 });
      tone({ f: 3729, type: "sine", at, dur: 0.12, g: 0.01 });
    }
  },
  chalk() {
    noise({ dur: 0.16, g: 0.05, filter: { type: "bandpass", f: 4200, f2: 2600, q: 2.2 } });
    noise({ at: 0.18, dur: 0.12, g: 0.04, filter: { type: "bandpass", f: 3600, f2: 4800, q: 2.2 } });
  },
  duster() {
    noise({ dur: 0.42, g: 0.06, filter: { type: "lowpass", f: 900, f2: 2400, q: 0.6 } });
  },
  pensDown() {
    tone({ f: 220, f2: 140, type: "triangle", dur: 0.12, g: 0.06 });
    noise({ dur: 0.05, g: 0.04, filter: { type: "highpass", f: 3000 } });
  },
  tick() {
    tone({ f: 1800, type: "square", dur: 0.016, g: 0.02 });
  },
  veto() {
    noise({ dur: 0.1, g: 0.05, filter: { type: "bandpass", f: 2400, f2: 1500, q: 3 } });
  },
  mark() {
    noise({ dur: 0.07, g: 0.04, filter: { type: "bandpass", f: 3800, q: 3 } });
    tone({ f: 988, type: "sine", at: 0.05, dur: 0.12, g: 0.025 });
  },
  yourStop() {
    tone({ f: 659.25, type: "triangle", dur: 0.1, g: 0.05 });
    tone({ f: 987.77, type: "triangle", at: 0.09, dur: 0.18, g: 0.05 });
  },
  win() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ f, type: "triangle", at: i * 0.1, dur: 0.35, g: 0.05 }));
  },
  draw() {
    tone({ f: 523.25, type: "triangle", dur: 0.25, g: 0.05 });
    tone({ f: 523.25, type: "triangle", at: 0.28, dur: 0.35, g: 0.05 });
  },
});
