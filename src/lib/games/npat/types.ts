/* Name Place Animal Thing — the school-notebook classic, on a blackboard.
   A letter is drawn; everyone fills in a name, a place, an animal and a thing
   (plus any extra categories the host added) starting with it. The first to
   fill every box can shout "Stop!" and the rest get a few seconds to finish.
   Then the answers go up for everyone to see: anything the table vetoes by
   majority scores nothing; a unique answer scores 10, one someone else also
   wrote scores 5, a blank or a wrong letter 0. Most points after the last
   round wins. */

export const SETUP_MS = 90_000;
/** After someone shouts Stop, everyone else has this long to finish. */
export const STOP_GRACE_MS = 5_000;
/** Pens down: the time clients get to hand in what's on their page. */
export const COLLECT_MS = 4_000;
export const REVIEW_MS = 60_000;
export const RESULTS_MS = 12_000;
export const LOG_CAP = 60;

export const ROUND_OPTIONS = [3, 5, 7, 10];
export const SECONDS_OPTIONS = [45, 60, 90, 120];
export const DEFAULT_ROUNDS = 5;
export const DEFAULT_SECONDS = 60;
export const BASE_CATEGORIES = ["Name", "Place", "Animal", "Thing"];
export const EXTRA_CATEGORIES = ["Food", "Movie", "Brand", "Profession", "Song"];
/** The base four plus up to this many extras. */
export const MAX_EXTRAS = 4;
/** No Q, X or Z — nobody has fun with those. */
export const LETTERS = "ABCDEFGHIJKLMNOPRSTUVWY".split("");
export const MAX_ANSWER = 32;

export const POINTS_UNIQUE = 10;
export const POINTS_SHARED = 5;

export type NpatPhase = "setup" | "write" | "collect" | "review" | "results" | "over";

/** Why an answer scored what it did. */
export type Mark = "unique" | "shared" | "blank" | "letter" | "vetoed";

export type NpatMove =
  /** host, during setup */
  | { type: "settings"; rounds?: number; seconds?: number; extras?: string[] }
  /** host, during setup: draw the first letter */
  | { type: "start" }
  /** save what's on your page (and hand it in, once pens are down) */
  | { type: "write"; round: number; answers: string[] }
  /** every box filled: everyone else gets STOP_GRACE_MS */
  | { type: "stop"; round: number; answers: string[] }
  /** during review: you don't believe `player`'s answer for category `cat` */
  | { type: "dispute"; round: number; player: string; cat: number; on: boolean }
  /** during review: you're happy with the marking */
  | { type: "done"; round: number }
  /** host, between rounds: next letter now */
  | { type: "next" };

export interface NpatPlayer {
  id: string;
  name: string;
  seat: number;
  score: number;
  left: boolean;
}

export interface NpatRound {
  /** 1-based */
  n: number;
  letter: string;
  /** per player, one answer per category (may be blank) */
  answers: Record<string, string[]>;
  /** handed in once pens were down */
  submitted: string[];
  stoppedBy: string | null;
  /** `${playerId}:${cat}` → who disputes that answer */
  disputes: Record<string, string[]>;
  /** happy with the marking */
  done: string[];
  /** set when the review closes */
  points: Record<string, number[]> | null;
  marks: Record<string, Mark[]> | null;
}

export interface NpatLogEntry {
  i: number;
  ts: number;
  kind: "setup" | "round" | "stop" | "review" | "scored" | "left" | "win" | "draw";
  seat?: number;
  letter?: string;
  n?: number;
}

export interface NpatState {
  phase: NpatPhase;
  players: NpatPlayer[];
  /** sets the game up and moves it on between rounds */
  host: string;
  rounds: number;
  seconds: number;
  categories: string[];
  /** letters drawn so far, in order */
  used: string[];
  round: NpatRound | null;
  /** each finished round's letter and points per player */
  history: { letter: string; totals: Record<string, number> }[];
  deadline: number | null;
  winner: string | null;
  winBy: "points" | "forfeit" | null;
  startedAt: number;
  log: NpatLogEntry[];
  logSeq: number;
  updatedAt: number;
}

export interface NpatViewRound {
  n: number;
  letter: string;
  stoppedBy: string | null;
  submitted: string[];
  done: string[];
  /** boxes filled, per player — everyone can watch the race */
  filled: Record<string, number>;
  /** your own page */
  mine: string[];
  /** everyone's pages, once they're up for review */
  answers: Record<string, string[]> | null;
  disputes: Record<string, string[]>;
  points: Record<string, number[]> | null;
  marks: Record<string, Mark[]> | null;
}

export interface NpatView extends Omit<NpatState, "round" | "logSeq" | "updatedAt"> {
  round: NpatViewRound | null;
  youId: string;
  now: number;
}
