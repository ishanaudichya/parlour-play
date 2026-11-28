/* Name Place Animal Thing engine fuzz test: thousands of random games at
   every table size (2–8) with random settings — players who write good
   answers, copy each other, get the letter wrong, leave boxes blank, shout
   Stop, veto each other, dawdle until the clock runs out, or walk out —
   with every round's marking re-derived by an independent scorer, scores
   re-summed from the history, letters never repeated, and every view
   checked to hide other pages until they're up for review. Plus rule cases.
   Run: npx tsx scripts/simulate-npat.ts */
import { applyNpatMove, forfeitNpat, initNpat, npatModule, redactNpat, tickNpat } from "../src/lib/games/npat/engine";
import {
  BASE_CATEGORIES,
  COLLECT_MS,
  EXTRA_CATEGORIES,
  LETTERS,
  REVIEW_MS,
  RESULTS_MS,
  ROUND_OPTIONS,
  SECONDS_OPTIONS,
  SETUP_MS,
  STOP_GRACE_MS,
  type NpatMove,
  type NpatState,
} from "../src/lib/games/npat/types";
import { MoveError, type GamePlayer } from "../src/lib/games/types";

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const fail = (m: string): never => {
  throw new Error(m);
};
const players = (n: number): GamePlayer[] => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, seat: i }));

function rejects(s: NpatState, id: string, mv: NpatMove, why: string) {
  const before = JSON.stringify(s);
  try {
    applyNpatMove(s, id, mv, s.updatedAt + 1, () => 0.5);
  } catch (e) {
    if (!(e instanceof MoveError)) throw e;
    if (JSON.stringify(s) !== before) fail(`refused move changed the state: ${why}`);
    return;
  }
  fail(`accepted: ${why}`);
}

/* an independent marker: written from the rules, not from the engine */
const squash = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[^a-z0-9]/g, "");
function expected(letter: string, cats: number, answers: Record<string, string[]>, disputes: Record<string, string[]>, scored: string[]) {
  const pts: Record<string, number[]> = Object.fromEntries(scored.map((id) => [id, Array(cats).fill(0)]));
  for (let c = 0; c < cats; c++) {
    const ok: [string, string][] = [];
    for (const id of scored) {
      const a = squash(answers[id]?.[c] ?? "");
      if (!a || a[0] !== letter.toLowerCase()) continue;
      const vetoes = (disputes[`${id}:${c}`] ?? []).filter((d) => d !== id && scored.includes(d)).length;
      if (vetoes > (scored.length - 1) / 2) continue;
      ok.push([id, a]);
    }
    for (const [id, a] of ok) pts[id][c] = ok.filter(([, b]) => b === a).length === 1 ? 10 : 5;
  }
  return pts;
}

function invariants(s: NpatState, where: string) {
  const live = s.players.filter((p) => !p.left);
  if (new Set(s.used).size !== s.used.length) fail(`${where}: a letter came up twice`);
  if (s.used.some((l) => !LETTERS.includes(l))) fail(`${where}: drew a letter that isn't allowed`);
  const inRound = s.round && s.phase !== "results" && s.phase !== "over" ? 1 : 0;
  if (s.phase !== "setup" && s.used.length !== s.history.length + inRound) fail(`${where}: ${s.used.length} letters for ${s.history.length} rounds`);
  if (s.categories.slice(0, 4).join() !== BASE_CATEGORIES.join()) fail(`${where}: lost the base four`);
  for (const p of s.players) {
    const sum = s.history.reduce((a, h) => a + (h.totals[p.id] ?? 0), 0);
    if (p.score !== sum) fail(`${where}: ${p.name} scores ${p.score}, history says ${sum}`);
  }
  if (s.phase !== "over" && !live.some((p) => p.id === s.host)) fail(`${where}: the host isn't playing`);
  if (s.phase !== "over" && s.deadline === null) fail(`${where}: no clock`);
  const r = s.round;
  if (r) for (const a of Object.values(r.answers)) if (a.length !== s.categories.length) fail(`${where}: a page of the wrong length`);
  if (s.history.length > s.rounds) fail(`${where}: played past the last round`);
  // views: other pages stay hidden until review
  for (const viewer of [...s.players.map((p) => p.id), "spectator"]) {
    const v = redactNpat(s, viewer, s.updatedAt);
    const shown = s.phase === "review" || s.phase === "results" || s.phase === "over";
    if (v.round && !shown && (v.round.answers !== null || Object.keys(v.round.disputes).length)) fail(`${where}: ${viewer} sees pages before review`);
    if (v.round && JSON.stringify(v.round.mine) !== JSON.stringify(r?.answers[viewer] ?? [])) fail(`${where}: ${viewer}'s own page`);
    if (v.round && !shown) {
      const json = JSON.stringify(v);
      for (const [id, a] of Object.entries(r!.answers))
        if (id !== viewer) for (const ans of a) if (ans.length > 3 && !(r!.answers[viewer] ?? []).includes(ans) && json.includes(`"${ans}"`)) fail(`${where}: ${viewer} can read ${id}'s "${ans}"`);
    }
  }
}

/* answers a table might write: real words, copies, wrong letters, blanks */
const WORDS = ["apple", "Ankit", "Agra", "ant", "Bob", "Berlin", "bear", "bat", "Chennai", "cat", "cup", "Delhi", "dog", "drum", "Eve", "eagle", "egg", "Faridabad", "fox", "fan", "Goa", "goat", "glass", "Hyderabad", "hen", "hat", "Indore", "ibis", "ink", "Jaipur", "jackal", "jug", "Kochi", "koala", "kite", "Lucknow", "lion", "lamp", "Mumbai", "monkey", "mug", "Nagpur", "newt", "nail", "Ooty", "owl", "oven", "Pune", "parrot", "pen", "Ranchi", "rat", "ring", "Surat", "snake", "spoon", "Thane", "tiger", "table", "Udaipur", "urial", "umbrella", "Varanasi", "vulture", "vase", "Warangal", "wolf", "watch", "Yavatmal", "yak", "yo-yo"];
function write(rng: () => number, letter: string, cats: number, pool: string[], skill: number): string[] {
  return Array.from({ length: cats }, () => {
    const x = rng();
    if (x < 0.12) return "";
    const fits = WORDS.filter((w) => w[0].toLowerCase() === letter.toLowerCase());
    if (x < skill && (fits.length || pool.length)) {
      // share an answer someone else wrote, or think of your own
      if (pool.length && rng() < 0.3) return pool[Math.floor(rng() * pool.length)];
      const w = fits.length ? fits[Math.floor(rng() * fits.length)] : `${letter}${Math.floor(rng() * 1e6)}`;
      return rng() < 0.2 ? `  ${w.toUpperCase()} ` : `${w}${rng() < 0.15 ? String(Math.floor(rng() * 9)) : ""}`;
    }
    return WORDS[Math.floor(rng() * WORDS.length)];
  });
}

const stats = { games: 0, rounds: 0, stops: 0, vetoes: 0, timeouts: 0, walkovers: 0, draws: 0, early: 0 };

function playGame(n: number, seed: number) {
  const rng = mulberry32(seed);
  let now = 1000;
  const s = initNpat(players(n), now);
  invariants(s, "deal");
  if (n > 1) rejects(s, "p1", { type: "settings", rounds: 3 }, "a guest set the game up");
  rejects(s, "p0", { type: "settings", rounds: 4 }, "a round count off the list");
  rejects(s, "p0", { type: "settings", extras: ["Food", "Pizza"] }, "an unknown category");
  rejects(s, "p0", { type: "settings", extras: EXTRA_CATEGORIES }, "too many extras");
  rejects(s, "p0", { type: "write", round: 1, answers: ["a", "b", "c", "d"] }, "writing before the start");
  const rounds = ROUND_OPTIONS[Math.floor(rng() * ROUND_OPTIONS.length)];
  const seconds = SECONDS_OPTIONS[Math.floor(rng() * SECONDS_OPTIONS.length)];
  const extras = EXTRA_CATEGORIES.filter(() => rng() < 0.35).slice(0, 4);
  applyNpatMove(s, "p0", { type: "settings", rounds, seconds, extras }, ++now, rng);
  if (rng() < 0.1) tickNpat(s, (now = s.deadline!), rng);
  else applyNpatMove(s, "p0", { type: "start" }, ++now, rng);
  invariants(s, "start");
  const cats = s.categories.length;
  const skill = s.players.map(() => 0.4 + rng() * 0.6);
  const leaver = n > 2 && rng() < 0.2 ? 1 + Math.floor(rng() * (n - 1)) : -1;
  const leaveRound = 1 + Math.floor(rng() * rounds);

  for (let guard = 0; s.phase !== "over"; guard++) {
    if (guard > 200) fail(`game ${seed} never ended`);
    const r = s.round!;
    const live = () => s.players.filter((p) => !p.left);
    if (s.phase === "write") {
      if (leaver >= 0 && r.n === leaveRound && !s.players[leaver].left) {
        forfeitNpat(s, `p${leaver}`, (now += 10), rng);
        invariants(s, `leave ${r.n}`);
        if (s.phase === "over") break;
      }
      const pool: string[] = [];
      for (const p of live()) {
        const a = write(rng, r.letter, cats, pool, skill[p.seat]);
        pool.push(...a.filter(Boolean));
        applyNpatMove(s, p.id, { type: "write", round: r.n, answers: a }, (now += 50), rng);
      }
      const filled = live().find((p) => r.answers[p.id].every((x) => x.trim()));
      if (filled && rng() < 0.6) {
        rejects(s, filled.id, { type: "stop", round: r.n - 1, answers: r.answers[filled.id] }, "stop on an old round");
        const blanky = live().find((p) => r.answers[p.id].some((x) => !x.trim()));
        if (blanky) rejects(s, blanky.id, { type: "stop", round: r.n, answers: r.answers[blanky.id] }, "stop with a blank box");
        applyNpatMove(s, filled.id, { type: "stop", round: r.n, answers: r.answers[filled.id] }, (now += 50), rng);
        if (r.stoppedBy !== filled.id || s.deadline! > now + STOP_GRACE_MS) fail("stop didn't cut the clock");
        stats.stops++;
      }
      invariants(s, `write ${r.n}`);
      tickNpat(s, (now = s.deadline!), rng);
      if (s.phase !== "collect") fail("pens didn't go down");
      continue;
    }
    if (s.phase === "collect") {
      // most hand in; some dawdle and the clock moves on without them
      const late = rng() < 0.3;
      for (const p of live()) if (!late || rng() < 0.5) applyNpatMove(s, p.id, { type: "write", round: r.n, answers: r.answers[p.id] ?? Array(cats).fill("") }, (now += 20), rng);
      if (s.phase === "collect") {
        tickNpat(s, (now = s.deadline!), rng);
        stats.timeouts++;
      } else stats.early++;
      if (s.phase !== "review") fail("review didn't open");
      invariants(s, `collect ${r.n}`);
      continue;
    }
    if (s.phase === "review") {
      const L = live();
      for (const p of L) rejects(s, p.id, { type: "dispute", round: r.n, player: p.id, cat: 0, on: true }, "vetoed their own answer");
      for (const p of L)
        for (const q of L)
          for (let c = 0; c < cats; c++)
            if (q !== p && (r.answers[q.id]?.[c] ?? "").trim() && rng() < 0.12) applyNpatMove(s, p.id, { type: "dispute", round: r.n, player: q.id, cat: c, on: rng() < 0.9 }, (now += 5), rng);
      const disputes = JSON.parse(JSON.stringify(r.disputes));
      const answers = JSON.parse(JSON.stringify(r.answers));
      const scored = L.map((p) => p.id);
      const before = Object.fromEntries(s.players.map((p) => [p.id, p.score]));
      if (rng() < 0.5) for (const p of L) applyNpatMove(s, p.id, { type: "done", round: r.n }, (now += 5), rng);
      else tickNpat(s, (now = s.deadline!), rng);
      if (s.phase !== "results") fail("the marking didn't close");
      const want = expected(r.letter, cats, answers, disputes, scored);
      for (const id of scored) {
        if (JSON.stringify(r.points![id]) !== JSON.stringify(want[id])) fail(`round ${r.n} marked ${id} ${JSON.stringify(r.points![id])}, expected ${JSON.stringify(want[id])} (letter ${r.letter}, ${JSON.stringify(answers[id])})`);
        if (s.players.find((p) => p.id === id)!.score - before[id] !== want[id].reduce((a, b) => a + b, 0)) fail("score didn't add up");
      }
      stats.vetoes += Object.values(r.marks!).flat().filter((m) => m === "vetoed").length;
      stats.rounds++;
      invariants(s, `review ${r.n}`);
      continue;
    }
    if (s.phase === "results") {
      if (n > 1) rejects(s, s.players.find((p) => p.id !== s.host && !p.left)?.id ?? "p1", { type: "next" }, "a guest moved the game on");
      if (rng() < 0.5) applyNpatMove(s, s.host, { type: "next" }, (now += 10), rng);
      else tickNpat(s, (now = s.deadline!), rng);
      invariants(s, `results ${r.n}`);
    }
  }
  if (!npatModule.isOver!(s)) fail("isOver false");
  const live = s.players.filter((p) => !p.left).sort((a, b) => b.score - a.score);
  if (s.winBy === "forfeit") stats.walkovers++;
  else {
    if (s.history.length !== rounds) fail(`ended after ${s.history.length} of ${rounds} rounds`);
    if (live.length > 1 && live[0].score === live[1].score ? s.winner !== null : s.winner !== live[0].id) fail("wrong winner");
    if (!s.winner) stats.draws++;
  }
  stats.games++;
}

function cases() {
  const rng = () => 0.5;
  // 1. the clock runs every phase on its own
  let s = initNpat(players(3), 0);
  tickNpat(s, SETUP_MS, rng);
  if (s.phase !== "write" || s.rounds !== 5 || s.seconds !== 60 || s.categories.length !== 4) fail("case: setup timeout plays the defaults");
  tickNpat(s, s.deadline!, rng);
  if (s.phase !== "collect" || s.deadline! - s.updatedAt !== COLLECT_MS) fail("case: pens down");
  tickNpat(s, s.deadline!, rng);
  if (s.phase !== "review" || s.deadline! - s.updatedAt !== REVIEW_MS) fail("case: review opens");
  tickNpat(s, s.deadline!, rng);
  if (s.phase !== "results" || s.deadline! - s.updatedAt !== RESULTS_MS || s.history[0].totals.p0 !== 0) fail("case: empty pages score nothing");

  // 2. marking: unique 10, shared 5, wrong letter / blank 0, a majority veto 0
  s = initNpat(players(4), 0);
  applyNpatMove(s, "p0", { type: "start" }, 1, rng);
  const L = s.round!.letter;
  const page = (a: string, b: string, c: string, d: string) => [a, b, c, d];
  applyNpatMove(s, "p0", { type: "write", round: 1, answers: page(`${L}aa`, `${L}bb`, `${L}cc`, "") }, 2, rng);
  applyNpatMove(s, "p1", { type: "write", round: 1, answers: page(`${L}AA `, `${L}zz`, "nope", `${L}dd`) }, 3, rng);
  applyNpatMove(s, "p2", { type: "stop", round: 1, answers: page(`${L}qq`, `${L}yy`, `${L}cc`, `${L}ee`) }, 4, rng);
  if (s.deadline !== 4 + STOP_GRACE_MS) fail("case: stop clock");
  rejects(s, "p3", { type: "stop", round: 1, answers: page(`${L}a`, "", `${L}c`, `${L}d`) }, "stop with a blank");
  tickNpat(s, s.deadline!, rng);
  rejects(s, "p3", { type: "stop", round: 1, answers: page(`${L}a`, `${L}b`, `${L}c`, `${L}d`) }, "stop after pens down");
  for (const id of ["p0", "p1", "p2"]) applyNpatMove(s, id, { type: "write", round: 1, answers: s.round!.answers[id] }, 5, rng);
  if (s.phase !== "collect") fail("case: waits for everyone's page");
  applyNpatMove(s, "p3", { type: "write", round: 1, answers: page("", "", "", "") }, 6, rng);
  if (s.phase !== "review") fail("case: review opens once every page is in");
  rejects(s, "p0", { type: "dispute", round: 1, player: "p3", cat: 0, on: true }, "vetoed a blank");
  // two of the other three veto p2's Place: a majority
  applyNpatMove(s, "p0", { type: "dispute", round: 1, player: "p2", cat: 1, on: true }, 7, rng);
  applyNpatMove(s, "p1", { type: "dispute", round: 1, player: "p2", cat: 1, on: true }, 7, rng);
  // one of three on p1's Place: not enough; and p3 changes their mind about p0's Animal
  applyNpatMove(s, "p3", { type: "dispute", round: 1, player: "p1", cat: 1, on: true }, 7, rng);
  applyNpatMove(s, "p3", { type: "dispute", round: 1, player: "p0", cat: 2, on: true }, 7, rng);
  applyNpatMove(s, "p3", { type: "dispute", round: 1, player: "p0", cat: 2, on: false }, 7, rng);
  for (const id of ["p0", "p1", "p2", "p3"]) applyNpatMove(s, id, { type: "done", round: 1 }, 8, rng);
  const pts = s.round!.points!;
  if (JSON.stringify(pts.p0) !== "[5,10,5,0]" || JSON.stringify(pts.p1) !== "[5,10,0,10]" || JSON.stringify(pts.p2) !== "[10,0,5,10]") fail(`case: marking ${JSON.stringify(pts)}`);
  if (s.round!.marks!.p2[1] !== "vetoed" || s.round!.marks!.p1[2] !== "letter" || s.round!.marks!.p0[3] !== "blank") fail("case: marks");
  rejects(s, "p1", { type: "next" }, "a guest moved on");
  applyNpatMove(s, "p0", { type: "next" }, 9, rng);
  if (s.phase !== "write" || s.round!.n !== 2 || s.round!.letter === L) fail("case: next round, new letter");

  // 3. walk-outs: the host hands over; the last one standing wins
  s = initNpat(players(3), 0);
  forfeitNpat(s, "p0", 1, rng);
  if (s.host !== "p1" || s.phase !== "setup") fail("case: host hands over");
  rejects(s, "p0", { type: "start" }, "a leaver started the game");
  applyNpatMove(s, "p1", { type: "start" }, 2, rng);
  forfeitNpat(s, "p2", 3, rng);
  if (s.phase !== "over" || s.winner !== "p1" || s.winBy !== "forfeit") fail("case: walkover");
  // a leaver mid-review: nobody waits for them
  s = initNpat(players(3), 0);
  applyNpatMove(s, "p0", { type: "start" }, 1, rng);
  tickNpat(s, s.deadline!, rng);
  tickNpat(s, s.deadline!, rng);
  applyNpatMove(s, "p0", { type: "done", round: 1 }, s.updatedAt + 1, rng);
  applyNpatMove(s, "p1", { type: "done", round: 1 }, s.updatedAt + 1, rng);
  forfeitNpat(s, "p2", s.updatedAt + 1, rng);
  if (s.phase !== "results") fail("case: review closes when the last undecided player leaves");
}

const t0 = Date.now();
cases();
console.log("rule cases ok");
for (const n of [2, 3, 4, 5, 6, 7, 8]) for (let i = 0; i < 300; i++) playGame(n, n * 10_000 + i);
console.log(
  `OK: ${stats.games} games, ${stats.rounds} rounds marked — ${stats.stops} stops, ${stats.vetoes} answers vetoed, ${stats.early} early reviews, ${stats.timeouts} clock-closed collections, ${stats.draws} draws, ${stats.walkovers} walkovers`
);
console.log(`all Name Place Animal Thing checks passed in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
