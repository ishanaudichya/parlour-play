import { MoveError, type GameModule, type GamePlayer } from "@/lib/games/types";
import {
  BASE_CATEGORIES,
  COLLECT_MS,
  DEFAULT_ROUNDS,
  DEFAULT_SECONDS,
  EXTRA_CATEGORIES,
  LETTERS,
  LOG_CAP,
  MAX_ANSWER,
  MAX_EXTRAS,
  POINTS_SHARED,
  POINTS_UNIQUE,
  RESULTS_MS,
  REVIEW_MS,
  ROUND_OPTIONS,
  SECONDS_OPTIONS,
  SETUP_MS,
  STOP_GRACE_MS,
  type Mark,
  type NpatLogEntry,
  type NpatMove,
  type NpatPlayer,
  type NpatState,
  type NpatView,
} from "./types";

export type Rng = () => number;

const err = (msg: string): never => {
  throw new MoveError(msg);
};

/* ---------------- marking (shared with UI + fuzz) ---------------- */

/** How two answers are compared: case, accents, spaces and punctuation don't count. */
export function normalize(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** What a page holds: trimmed, single-spaced, capped. */
export function tidy(s: unknown): string {
  return typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, MAX_ANSWER) : "";
}

export const disputeKey = (player: string, cat: number) => `${player}:${cat}`;

/**
 * Mark a round. Only `scored` players' answers count. An answer is vetoed when
 * more than half of the other scored players dispute it; of the answers left
 * standing in a category, one nobody else gave scores 10 and a shared one 5.
 */
export function markRound(
  letter: string,
  cats: number,
  answers: Record<string, string[]>,
  disputes: Record<string, string[]>,
  scored: string[]
): { points: Record<string, number[]>; marks: Record<string, Mark[]> } {
  const points: Record<string, number[]> = {};
  const marks: Record<string, Mark[]> = {};
  const first = letter.toLowerCase();
  for (const id of scored) {
    points[id] = Array(cats).fill(0);
    marks[id] = Array(cats).fill("blank");
  }
  for (let c = 0; c < cats; c++) {
    const standing = new Map<string, string[]>();
    for (const id of scored) {
      const n = normalize(answers[id]?.[c] ?? "");
      if (!n) continue;
      if (n[0] !== first) {
        marks[id][c] = "letter";
        continue;
      }
      const against = (disputes[disputeKey(id, c)] ?? []).filter((d) => d !== id && scored.includes(d)).length;
      if (against * 2 > scored.length - 1) {
        marks[id][c] = "vetoed";
        continue;
      }
      standing.set(n, [...(standing.get(n) ?? []), id]);
    }
    for (const ids of standing.values())
      for (const id of ids) {
        marks[id][c] = ids.length === 1 ? "unique" : "shared";
        points[id][c] = ids.length === 1 ? POINTS_UNIQUE : POINTS_SHARED;
      }
  }
  return { points, marks };
}

/* ---------------- internals ---------------- */

const player = (s: NpatState, id: string) => s.players.find((p) => p.id === id);
const active = (s: NpatState) => s.players.filter((p) => !p.left);
const liveIds = (s: NpatState) => active(s).map((p) => p.id);

function log(s: NpatState, kind: NpatLogEntry["kind"], e: Partial<NpatLogEntry> = {}) {
  s.log.push({ i: ++s.logSeq, ts: s.updatedAt, kind, ...e });
  if (s.log.length > LOG_CAP) s.log.splice(0, s.log.length - LOG_CAP);
}

function startRound(s: NpatState, rng: Rng) {
  const left = LETTERS.filter((l) => !s.used.includes(l));
  const letter = left[Math.floor(rng() * left.length)];
  s.used.push(letter);
  s.round = { n: s.history.length + 1, letter, answers: {}, submitted: [], stoppedBy: null, disputes: {}, done: [], points: null, marks: null };
  s.phase = "write";
  s.deadline = s.updatedAt + s.seconds * 1000;
  log(s, "round", { letter, n: s.round.n });
}

/** Pens down: a few seconds for every page to come in. */
function pensDown(s: NpatState) {
  s.phase = "collect";
  s.deadline = s.updatedAt + COLLECT_MS;
}

function openReview(s: NpatState) {
  s.phase = "review";
  s.deadline = s.updatedAt + REVIEW_MS;
  log(s, "review", { n: s.round!.n });
}

function closeReview(s: NpatState) {
  const r = s.round!;
  const { points, marks } = markRound(r.letter, s.categories.length, r.answers, r.disputes, liveIds(s));
  r.points = points;
  r.marks = marks;
  const totals: Record<string, number> = {};
  for (const p of active(s)) {
    totals[p.id] = points[p.id].reduce((a, b) => a + b, 0);
    p.score += totals[p.id];
  }
  s.history.push({ letter: r.letter, totals });
  s.phase = "results";
  s.deadline = s.updatedAt + RESULTS_MS;
  log(s, "scored", { n: r.n });
}

function finish(s: NpatState, forfeit = false) {
  s.phase = "over";
  s.deadline = null;
  const live = active(s).sort((a, b) => b.score - a.score);
  if (live.length === 0) return;
  if (!forfeit && live.length > 1 && live[0].score === live[1].score) {
    s.winner = null;
    s.winBy = null;
    log(s, "draw", { n: live[0].score });
    return;
  }
  s.winner = live[0].id;
  s.winBy = forfeit ? "forfeit" : "points";
  log(s, "win", { seat: live[0].seat, n: live[0].score });
}

function nextRound(s: NpatState, rng: Rng) {
  if (s.history.length >= s.rounds) finish(s);
  else startRound(s, rng);
}

/** Every live player has handed in / is done: move on without waiting for the clock. */
function maybeAdvance(s: NpatState) {
  const r = s.round;
  if (!r) return;
  const live = liveIds(s);
  if (s.phase === "collect" && live.every((id) => r.submitted.includes(id))) openReview(s);
  else if (s.phase === "review" && live.every((id) => r.done.includes(id))) closeReview(s);
}

function page(s: NpatState, raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length !== s.categories.length) err("That page doesn't match the categories.");
  return (raw as unknown[]).map(tidy);
}

/* ---------------- lifecycle ---------------- */

export function initNpat(players: GamePlayer[], now: number): NpatState {
  const seated: NpatPlayer[] = players.map((p) => ({ id: p.id, name: p.name, seat: p.seat, score: 0, left: false }));
  const s: NpatState = {
    phase: "setup",
    players: seated,
    // the first seat is the party host
    host: seated[0].id,
    rounds: DEFAULT_ROUNDS,
    seconds: DEFAULT_SECONDS,
    categories: [...BASE_CATEGORIES],
    used: [],
    round: null,
    history: [],
    deadline: now + SETUP_MS,
    winner: null,
    winBy: null,
    startedAt: now,
    log: [],
    logSeq: 0,
    updatedAt: now,
  };
  log(s, "setup", { seat: seated[0].seat });
  return s;
}

export function applyNpatMove(s: NpatState, playerId: string, move: NpatMove, now: number, rng: Rng): void {
  const p = player(s, playerId) ?? (err("You are not in this game.") as never);
  if (s.phase === "over") err("The game is over.");
  if (!move || typeof move !== "object") err("Unknown move.");
  if (p.left) err("You left this game.");

  switch (move.type) {
    case "settings": {
      if (s.phase !== "setup") err("The game has started.");
      if (s.host !== p.id) err("The host sets the game up.");
      if (move.rounds !== undefined && !ROUND_OPTIONS.includes(move.rounds)) err("Pick a number of rounds from the list.");
      if (move.seconds !== undefined && !SECONDS_OPTIONS.includes(move.seconds)) err("Pick a time from the list.");
      if (move.extras !== undefined) {
        const ok = Array.isArray(move.extras) && move.extras.length <= MAX_EXTRAS && new Set(move.extras).size === move.extras.length && move.extras.every((c) => EXTRA_CATEGORIES.includes(c));
        if (!ok) err(`Add up to ${MAX_EXTRAS} extra categories.`);
      }
      s.updatedAt = now;
      if (move.rounds !== undefined) s.rounds = move.rounds;
      if (move.seconds !== undefined) s.seconds = move.seconds;
      // extras keep the list's order, after the four that give the game its name
      if (move.extras !== undefined) s.categories = [...BASE_CATEGORIES, ...EXTRA_CATEGORIES.filter((c) => move.extras!.includes(c))];
      return;
    }
    case "start": {
      if (s.phase !== "setup") err("The game has started.");
      if (s.host !== p.id) err("The host starts the game.");
      s.updatedAt = now;
      return startRound(s, rng);
    }
    case "write":
    case "stop": {
      const r = s.round;
      if (!r || move.round !== r.n) err("That round is over.");
      if (s.phase !== "write" && !(s.phase === "collect" && move.type === "write")) err("Pens are down.");
      const answers = page(s, move.answers);
      if (move.type === "stop" && answers.some((a) => !a)) err("Fill every box before you shout Stop.");
      s.updatedAt = now;
      r!.answers[p.id] = answers;
      if (s.phase === "collect") {
        if (!r!.submitted.includes(p.id)) r!.submitted.push(p.id);
        return maybeAdvance(s);
      }
      if (move.type === "stop" && !r!.stoppedBy) {
        r!.stoppedBy = p.id;
        s.deadline = Math.min(s.deadline ?? Infinity, now + STOP_GRACE_MS);
        log(s, "stop", { seat: p.seat, n: r!.n });
      }
      return;
    }
    case "dispute": {
      const r = s.round;
      if (s.phase !== "review" || !r || move.round !== r.n) err("There's nothing up for review.");
      if (move.player === p.id) err("You can't veto your own answer.");
      const target = player(s, move.player);
      if (!target || target.left) err("They're not in the game.");
      if (!Number.isInteger(move.cat) || move.cat < 0 || move.cat >= s.categories.length) err("No such category.");
      if (!normalize(r!.answers[move.player]?.[move.cat] ?? "")) err("There's nothing there to veto.");
      s.updatedAt = now;
      const key = disputeKey(move.player, move.cat);
      const by = (r!.disputes[key] ?? []).filter((id) => id !== p.id);
      if (move.on) by.push(p.id);
      if (by.length) r!.disputes[key] = by;
      else delete r!.disputes[key];
      return;
    }
    case "done": {
      const r = s.round;
      if (s.phase !== "review" || !r || move.round !== r.n) err("There's nothing up for review.");
      s.updatedAt = now;
      if (!r!.done.includes(p.id)) r!.done.push(p.id);
      return maybeAdvance(s);
    }
    case "next": {
      if (s.phase !== "results") err("Not yet.");
      if (s.host !== p.id) err("The host moves the game on.");
      s.updatedAt = now;
      return nextRound(s, rng);
    }
    default:
      err("Unknown move.");
  }
}

/** The clock ran out: the page opens as it is, pens go down, the marking closes, the next letter comes. */
export function tickNpat(s: NpatState, now: number, rng: Rng): boolean {
  if (s.phase === "over" || s.deadline === null || now < s.deadline) return false;
  s.updatedAt = now;
  if (s.phase === "setup") startRound(s, rng);
  else if (s.phase === "write") pensDown(s);
  else if (s.phase === "collect") openReview(s);
  else if (s.phase === "review") closeReview(s);
  else if (s.phase === "results") nextRound(s, rng);
  return true;
}

/** A player left: they stop counting; nobody waits on them; the last one standing wins. */
export function forfeitNpat(s: NpatState, playerId: string, now: number, rng: Rng): void {
  void rng;
  if (s.phase === "over") return;
  const p = player(s, playerId);
  if (!p || p.left) return;
  s.updatedAt = now;
  p.left = true;
  log(s, "left", { seat: p.seat });
  const live = active(s);
  if (live.length <= 1) return finish(s, true);
  if (s.host === p.id) {
    s.host = live[0].id;
    if (s.phase === "setup") s.deadline = now + SETUP_MS;
  }
  const r = s.round;
  if (r) {
    for (const [key, by] of Object.entries(r.disputes)) {
      const keep = key.startsWith(`${p.id}:`) ? [] : by.filter((id) => id !== p.id);
      if (keep.length) r.disputes[key] = keep;
      else delete r.disputes[key];
    }
    r.done = r.done.filter((id) => id !== p.id);
    r.submitted = r.submitted.filter((id) => id !== p.id);
  }
  maybeAdvance(s);
}

const SHOWN = new Set(["review", "results", "over"]);

export function redactNpat(s: NpatState, viewerId: string, now: number): NpatView {
  const r = s.round;
  const shown = SHOWN.has(s.phase);
  const filled: Record<string, number> = {};
  if (r) for (const p of s.players) filled[p.id] = (r.answers[p.id] ?? []).filter((a) => a).length;
  return {
    phase: s.phase,
    players: s.players.map((p) => ({ ...p })),
    host: s.host,
    rounds: s.rounds,
    seconds: s.seconds,
    categories: s.categories.slice(),
    used: s.used.slice(),
    round: r
      ? {
          n: r.n,
          letter: r.letter,
          stoppedBy: r.stoppedBy,
          submitted: r.submitted.slice(),
          done: r.done.slice(),
          filled,
          mine: (r.answers[viewerId] ?? []).slice(),
          answers: shown ? Object.fromEntries(Object.entries(r.answers).map(([k, a]) => [k, a.slice()])) : null,
          disputes: shown ? Object.fromEntries(Object.entries(r.disputes).map(([k, a]) => [k, a.slice()])) : {},
          points: r.points ? Object.fromEntries(Object.entries(r.points).map(([k, a]) => [k, a.slice()])) : null,
          marks: r.marks ? Object.fromEntries(Object.entries(r.marks).map(([k, a]) => [k, a.slice()])) : null,
        }
      : null,
    history: s.history.map((h) => ({ letter: h.letter, totals: { ...h.totals } })),
    deadline: s.deadline,
    winner: s.winner,
    winBy: s.winBy,
    startedAt: s.startedAt,
    log: s.log.slice(-30),
    youId: viewerId,
    now,
  };
}

export const npatModule: GameModule<NpatState, NpatView, NpatMove> = {
  type: "npat",
  minPlayers: 2,
  maxPlayers: 8,
  init: (players, now) => initNpat(players, now),
  applyMove: applyNpatMove,
  tick: tickNpat,
  redact: redactNpat,
  /** A level score is a draw — no winner to tally. */
  result: (s) => (s.phase === "over" && s.winner ? { winnerId: s.winner } : null),
  isOver: (s) => s.phase === "over",
  forfeit: forfeitNpat,
};
