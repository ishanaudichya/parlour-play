"use client";

/* Name Place Animal Thing — a classroom blackboard. Green slate in a wooden
   frame, the round's letter chalked big inside a ring that rubs itself out as
   the time goes, one chalk-ruled line per category, and a STOP! for whoever
   fills every box first. Then the pages go up on the board: the marking is
   live as people veto each other, and a duster wipes the board between
   rounds. Quiet chrome — the board is the game. */

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PartyMenu } from "@/components/party/PartyMenu";
import { useBoxSize } from "@/lib/client/useBox";
import { getMutedServerSnapshot, getMutedSnapshot, primeSound, setMuted, subscribeMuted } from "@/lib/client/synthCore";
import { disputeKey, markRound, normalize } from "@/lib/games/npat/engine";
import {
  COLLECT_MS,
  EXTRA_CATEGORIES,
  MAX_ANSWER,
  MAX_EXTRAS,
  RESULTS_MS,
  REVIEW_MS,
  ROUND_OPTIONS,
  SECONDS_OPTIONS,
  SETUP_MS,
  STOP_GRACE_MS,
  type Mark,
  type NpatMove,
  type NpatView,
} from "@/lib/games/npat/types";
import type { GameScreenProps } from "@/lib/party/types";
import { chalkHand, sketch } from "./font";
import { GameOverCard, NpatRulesModal } from "./Overlays";
import { BOARD_BG, CHALK, CHALK_2, CHALK_3, CHALK_LINE, chalkGlow, chalkOf, RED_CHALK, SLATE, SMUDGE, SWIFT, WOOD, WOOD_DARK, YELLOW_CHALK } from "./palette";
import { npatSfx } from "./sfx";

function useNowEst(serverNow: number, skew: number) {
  const [n, setN] = useState(serverNow);
  useEffect(() => {
    const id = setInterval(() => setN(Date.now() + skew), 250);
    return () => clearInterval(id);
  }, [skew]);
  return Math.max(n, serverNow);
}

const filledCount = (a: string[]) => a.filter((x) => x.trim()).length;

/* ---------------- bits of chalk ---------------- */

function ChalkButton({ children, onClick, disabled, big = false, color = CHALK }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; big?: boolean; color?: string }) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      disabled={disabled}
      whileTap={{ scale: 0.96 }}
      className={`${sketch.className} rounded-xl font-bold transition-opacity disabled:opacity-30 ${big ? "px-7 py-2.5 text-[26px]" : "px-4 py-1.5 text-[18px]"}`}
      style={{ color, border: `2.5px solid ${color}`, textShadow: chalkGlow(color), boxShadow: `inset 0 0 12px ${SMUDGE}` }}
    >
      {children}
    </motion.button>
  );
}

function Chip({ on, children, onClick, disabled }: { on: boolean; children: React.ReactNode; onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      disabled={disabled}
      className={`${chalkHand.className} rounded-lg px-3 py-1 text-[18px] leading-tight transition-colors disabled:cursor-default`}
      style={{ color: on ? SLATE : CHALK_2, background: on ? CHALK : "transparent", border: `1.5px ${on ? "solid" : "dashed"} ${on ? CHALK : CHALK_LINE}` }}
    >
      {children}
    </button>
  );
}

/** The round's letter, chalked in, inside a ring that rubs out as time runs. */
function Letter({ letter, frac, size, urgent }: { letter: string; frac: number; size: number; urgent: boolean }) {
  const R = 44;
  const C = 2 * Math.PI * R;
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className="shrink-0" role="img" aria-label={`Letter ${letter}`}>
      <circle cx="50" cy="50" r={R} fill="none" stroke={CHALK_LINE} strokeWidth="2" strokeDasharray="2 4" />
      <circle
        cx="50"
        cy="50"
        r={R}
        fill="none"
        stroke={urgent ? RED_CHALK : YELLOW_CHALK}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeDasharray={C}
        strokeDashoffset={C * (1 - frac)}
        transform="rotate(-90 50 50)"
        style={{ transition: "stroke-dashoffset 250ms linear, stroke 300ms" }}
      />
      <motion.text
        key={letter}
        x="50"
        y="68"
        textAnchor="middle"
        fontSize="58"
        fontWeight={700}
        className={sketch.className}
        fill={CHALK}
        stroke={CHALK}
        strokeWidth="0.6"
        strokeDasharray="300"
        initial={{ strokeDashoffset: 300, fillOpacity: 0 }}
        animate={{ strokeDashoffset: 0, fillOpacity: 1 }}
        transition={{ strokeDashoffset: { duration: 0.7, ease: "easeOut" }, fillOpacity: { delay: 0.45, duration: 0.4 } }}
        style={{ filter: "drop-shadow(0 0 2px rgba(255,255,255,0.35))" }}
      >
        {letter}
      </motion.text>
    </svg>
  );
}

const MARK_LABEL: Record<Mark, string> = { unique: "10", shared: "5", blank: "—", letter: "✗", vetoed: "✗" };

/** A teacher's mark beside an answer. */
function MarkBadge({ mark }: { mark: Mark }) {
  const good = mark === "unique" || mark === "shared";
  return (
    <span
      className={`${sketch.className} flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full px-1 text-[15px] font-bold leading-none`}
      style={{ color: good ? (mark === "unique" ? YELLOW_CHALK : CHALK) : mark === "blank" ? CHALK_3 : RED_CHALK, border: good ? `2px solid ${mark === "unique" ? YELLOW_CHALK : CHALK_2}` : "none" }}
      title={{ unique: "Nobody else wrote it: 10", shared: "Someone else wrote it too: 5", blank: "Blank", letter: "Wrong letter", vetoed: "Vetoed by the table" }[mark]}
    >
      {MARK_LABEL[mark]}
    </span>
  );
}

/* ---------------- the screen ---------------- */

export function NpatScreen(props: GameScreenProps<NpatView>) {
  const { view: v, party, youId, isHost, skew, spectating, move, playAgain, exitToLobby } = props;
  const nowEst = useNowEst(v.now, skew);
  const muted = useSyncExternalStore(subscribeMuted, getMutedSnapshot, getMutedServerSnapshot);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [stageRef, stage] = useBoxSize();

  const me = v.players.find((p) => p.id === youId) ?? null;
  const seated = !spectating && !!me && !me.left;
  const iHost = seated && v.host === youId;
  const round = v.round;
  const cats = v.categories.length;
  const live = v.players.filter((p) => !p.left);
  const tallies = party.tallies.npat ?? {};
  const name = (id: string | null | undefined) => (id === youId ? "You" : (v.players.find((p) => p.id === id)?.name ?? "Someone"));

  /* --- your page ------------------------------------------------------------ */

  const roundKey = round ? `${v.startedAt}:${round.n}` : "";
  const [draft, setDraft] = useState<{ key: string; a: string[] }>({ key: "", a: [] });
  const answers = draft.key === roundKey ? draft.a : round?.mine.length === cats ? round.mine : Array<string>(cats).fill("");
  const writing = seated && v.phase === "write";
  const allFilled = answers.every((a) => a.trim());
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  // what the server has; a save goes out when the count of filled boxes moves or a box loses focus
  const sent = useRef({ key: "", json: "" });
  function save(a: string[], type: "write" | "stop" = "write") {
    if (!round) return;
    const json = JSON.stringify(a);
    if (type === "write" && sent.current.key === roundKey && sent.current.json === json) return;
    sent.current = { key: roundKey, json };
    void move({ type, round: round.n, answers: a } satisfies NpatMove);
  }
  function edit(i: number, text: string) {
    const next = answers.slice();
    next[i] = text.slice(0, MAX_ANSWER);
    setDraft({ key: roundKey, a: next });
    if (filledCount(next) !== filledCount(answers)) save(next);
  }

  // pens down: hand the page in (staggered by seat so a full table doesn't arrive at once)
  const latest = useRef({ answers, move });
  useEffect(() => {
    latest.current = { answers, move };
  });
  const handedIn = useRef("");
  const mySeat = me?.seat ?? 0;
  const submitted = round?.submitted.includes(youId) ?? false;
  useEffect(() => {
    if (v.phase !== "collect" || !seated || !round || submitted || handedIn.current === roundKey) return;
    handedIn.current = roundKey;
    const n = round.n;
    const hand = () => latest.current.move({ type: "write", round: n, answers: latest.current.answers } satisfies NpatMove);
    window.setTimeout(() => {
      void hand().then((ok) => {
        if (!ok) window.setTimeout(() => void hand(), 900);
      });
    }, mySeat * 120);
  }, [v.phase, seated, round, submitted, roundKey, mySeat]);

  // a new round: straight into the first box
  useEffect(() => {
    if (v.phase === "write" && seated && window.matchMedia("(pointer: fine)").matches) inputs.current[0]?.focus();
  }, [roundKey, v.phase, seated]);

  /* --- sounds ------------------------------------------------------------- */

  const prev = useRef<NpatView | null>(null);
  useEffect(() => {
    const p = prev.current;
    prev.current = v;
    if (!p || p.startedAt !== v.startedAt) return;
    const seen = p.log.at(-1)?.i ?? 0;
    for (const e of v.log) {
      if (e.i <= seen) continue;
      if (e.kind === "round") {
        npatSfx("bell");
        window.setTimeout(() => npatSfx("chalk"), 350);
      }
      if (e.kind === "stop") npatSfx(v.round?.stoppedBy === youId ? "yourStop" : "bell");
    }
    if (v.phase === "collect" && p.phase === "write") npatSfx("pensDown");
    if (v.phase === "results" && p.phase === "review") npatSfx("mark");
    if (v.phase === "write" && p.phase === "results") npatSfx("duster");
    if (v.phase === "over" && p.phase !== "over") window.setTimeout(() => npatSfx(v.winner ? "win" : "draw"), 400);
  }, [v, youId]);

  useEffect(() => {
    document.title = writing ? `● ${round?.letter} — Name Place Animal Thing` : v.phase === "review" && seated && !round?.done.includes(youId) ? "● Marking — Name Place Animal Thing" : "Name Place Animal Thing";
  }, [writing, round, v.phase, seated, youId]);

  /* --- clock ---------------------------------------------------------------- */

  const limit = { setup: SETUP_MS, write: round?.stoppedBy ? STOP_GRACE_MS : v.seconds * 1000, collect: COLLECT_MS, review: REVIEW_MS, results: RESULTS_MS, over: 1 }[v.phase];
  const left = v.deadline ? Math.max(0, v.deadline - nowEst) : 0;
  const frac = Math.min(1, left / limit);
  const secs = Math.ceil(left / 1000);

  const W = stage?.w ?? 0;
  const wide = W >= 860;
  const toolbarBtn = "flex h-9 items-center rounded-lg px-2.5 text-[12px] transition-colors hover:bg-white/5 sm:px-3";

  /* --- review: provisional marks, live as the vetoes come in --------------- */

  const shownAnswers = round?.answers ?? {};
  const liveIds = live.map((p) => p.id);
  const provisional = round && round.answers ? markRound(round.letter, cats, round.answers, round.disputes, liveIds) : null;
  const marks = round?.marks ?? provisional?.marks ?? {};
  const [tab, setTab] = useState(0);
  const columns = W >= cats * 168 + 120;

  /* --- pieces ------------------------------------------------------------- */

  const header = (
    <header className="relative z-[55] flex h-14 shrink-0 items-center justify-between gap-3 px-3 sm:h-16 sm:px-5">
      <div className="min-w-0">
        <h1 className={`${sketch.className} truncate text-[19px] font-bold leading-none min-[400px]:text-[22px] sm:text-[28px]`} style={{ textShadow: chalkGlow() }}>
          Name Place Animal Thing
        </h1>
        <div className={`${chalkHand.className} mt-1 truncate text-[14px] leading-none`} style={{ color: CHALK_3 }}>
          {spectating ? "Watching · " : ""}
          {v.phase === "setup" ? "Setting up" : `Round ${Math.min(round?.n ?? 1, v.rounds)} of ${v.rounds}`}
          {v.used.length ? ` · ${v.used.join(" ")}` : ""}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button type="button" onClick={() => setMuted(!muted)} aria-label={muted ? "Unmute" : "Mute"} className={toolbarBtn} style={{ border: `1px solid ${CHALK_LINE}`, color: muted ? CHALK_3 : CHALK_2 }}>
          <span className="hidden sm:inline">{muted ? "Sound off" : "Sound on"}</span>
          <span className={`text-[14px] sm:hidden ${muted ? "line-through" : ""}`} aria-hidden>
            ♪
          </span>
        </button>
        <button type="button" onClick={() => setRulesOpen(true)} className={`${toolbarBtn} font-medium`} style={{ border: `1px solid ${CHALK_LINE}`, color: CHALK_2 }}>
          Rules
        </button>
        <PartyMenu style={{ height: 36, borderRadius: 8, color: CHALK_2, borderColor: CHALK_LINE }} />
      </div>
    </header>
  );

  const roster = (
    <div className="flex shrink-0 flex-wrap justify-center gap-x-3 gap-y-1 px-3">
      {v.players.map((p) => {
        const c = chalkOf(p.seat);
        const filled = round?.filled[p.id] ?? 0;
        const status =
          v.phase === "write" || v.phase === "collect"
            ? `${filled}/${cats}`
            : v.phase === "review"
              ? round?.done.includes(p.id)
                ? "✓"
                : "marking"
              : null;
        return (
          <div key={p.id} className={`${chalkHand.className} flex items-baseline gap-1.5 text-[18px] leading-tight`} style={{ color: c, opacity: p.left ? 0.4 : 1, textShadow: chalkGlow(c) }}>
            <span className={`max-w-[110px] truncate ${p.left ? "line-through" : ""}`}>
              {p.name}
              {p.id === youId ? " (you)" : ""}
            </span>
            {v.phase !== "setup" && <span className={`${sketch.className} font-bold`}>{p.score}</span>}
            {status && (
              <span className="text-[14px]" style={{ color: CHALK_3 }}>
                {status}
              </span>
            )}
            {(tallies[p.id] ?? 0) > 0 && (
              <span className="text-[13px]" style={{ color: CHALK_3 }}>
                ★{tallies[p.id]}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );

  /* setup: the host's chalk menu */
  const setup = (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 px-2 text-center">
      <div className={`${sketch.className} text-[30px] font-bold leading-tight sm:text-[46px]`} style={{ textShadow: chalkGlow() }}>
        {v.categories.join(" · ")}
      </div>
      <div className="flex flex-col items-center gap-2">
        <div className={`${chalkHand.className} text-[16px]`} style={{ color: CHALK_3 }}>
          Rounds
        </div>
        <div className="flex gap-1.5">
          {ROUND_OPTIONS.map((n) => (
            <Chip key={n} on={v.rounds === n} disabled={!iHost} onClick={() => move({ type: "settings", rounds: n } satisfies NpatMove)}>
              {n}
            </Chip>
          ))}
        </div>
      </div>
      <div className="flex flex-col items-center gap-2">
        <div className={`${chalkHand.className} text-[16px]`} style={{ color: CHALK_3 }}>
          Time to write
        </div>
        <div className="flex gap-1.5">
          {SECONDS_OPTIONS.map((n) => (
            <Chip key={n} on={v.seconds === n} disabled={!iHost} onClick={() => move({ type: "settings", seconds: n } satisfies NpatMove)}>
              {n}s
            </Chip>
          ))}
        </div>
      </div>
      <div className="flex flex-col items-center gap-2">
        <div className={`${chalkHand.className} text-[16px]`} style={{ color: CHALK_3 }}>
          Extra categories {iHost ? `(up to ${MAX_EXTRAS})` : ""}
        </div>
        <div className="flex max-w-md flex-wrap justify-center gap-1.5">
          {EXTRA_CATEGORIES.map((c) => {
            const on = v.categories.includes(c);
            const extras = v.categories.slice(4);
            const next = on ? extras.filter((x) => x !== c) : [...extras, c];
            return (
              <Chip key={c} on={on} disabled={!iHost || (!on && extras.length >= MAX_EXTRAS)} onClick={() => move({ type: "settings", extras: next } satisfies NpatMove)}>
                {c}
              </Chip>
            );
          })}
        </div>
      </div>
      {iHost ? (
        <ChalkButton big color={YELLOW_CHALK} onClick={() => move({ type: "start" } satisfies NpatMove)}>
          Ring the bell
        </ChalkButton>
      ) : (
        <div className={`${chalkHand.className} text-[18px]`} style={{ color: CHALK_2 }}>
          {name(v.host)} is setting up the board… ({secs}s)
        </div>
      )}
    </div>
  );

  /* writing: the letter, the lines, the stop */
  const page = round && (
    <div className={`flex min-h-0 flex-1 ${wide ? "flex-row items-center justify-center gap-10" : "flex-col gap-3"} px-1`}>
      <div className={`flex shrink-0 ${wide ? "flex-col" : "flex-row justify-between"} items-center gap-3`}>
        <Letter letter={round.letter} frac={v.phase === "write" ? frac : 0} size={wide ? Math.min(280, Math.max(200, (stage?.h ?? 0) * 0.42)) : 96} urgent={v.phase === "write" && left < 10_000} />
        <div className={`flex ${wide ? "flex-col" : "flex-col items-end"} items-center gap-2`}>
          <div className={`${chalkHand.className} text-[18px] leading-tight`} style={{ color: CHALK_2 }}>
            {v.phase === "collect" ? "Pens down!" : round.stoppedBy ? `${name(round.stoppedBy)} shouted Stop! ${secs}s` : `${secs}s left`}
          </div>
          {seated && (
            <ChalkButton big={wide} color={RED_CHALK} disabled={!writing || !allFilled || !!round.stoppedBy} onClick={() => save(answers, "stop")}>
              STOP!
            </ChalkButton>
          )}
        </div>
      </div>
      {seated ? (
        <div className={`min-h-0 ${wide ? "w-full max-w-[560px]" : "flex-1"} overflow-y-auto`}>
          <div className="flex flex-col gap-1.5 pb-2">
            {v.categories.map((c, i) => {
              const a = answers[i] ?? "";
              const off = !!a.trim() && normalize(a)[0] !== round.letter.toLowerCase();
              return (
                <label key={c} className="flex items-end gap-3">
                  <span className={`${sketch.className} w-[96px] shrink-0 pb-1 text-right text-[18px] font-bold sm:w-[118px] sm:text-[21px] lg:w-[136px] lg:text-[24px]`} style={{ color: CHALK_2 }}>
                    {c}
                  </span>
                  <span className="relative min-w-0 flex-1">
                    <input
                      ref={(el) => {
                        inputs.current[i] = el;
                      }}
                      value={a}
                      disabled={!writing}
                      maxLength={MAX_ANSWER}
                      onChange={(e) => edit(i, e.target.value)}
                      onBlur={() => save(answers)}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter") return;
                        e.preventDefault();
                        if (i < cats - 1) inputs.current[i + 1]?.focus();
                        else if (allFilled && !round.stoppedBy) save(answers, "stop");
                        else e.currentTarget.blur();
                      }}
                      placeholder={writing ? `${round.letter}…` : ""}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="words"
                      spellCheck={false}
                      enterKeyHint={i < cats - 1 ? "next" : "done"}
                      aria-label={`${c} starting with ${round.letter}`}
                      className={`${chalkHand.className} w-full bg-transparent px-1 pb-0.5 text-[22px] outline-none placeholder:opacity-30 disabled:opacity-80 sm:text-[26px] lg:text-[30px]`}
                      style={{ color: CHALK, borderBottom: `2px dashed ${off ? RED_CHALK : CHALK_LINE}`, textShadow: chalkGlow() }}
                    />
                    {off && (
                      <span className={`${chalkHand.className} absolute -top-1 right-1 text-[13px]`} style={{ color: RED_CHALK }}>
                        doesn&apos;t start with {round.letter}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ) : (
        <div className={`${chalkHand.className} flex flex-1 items-center justify-center text-[20px]`} style={{ color: CHALK_2 }}>
          Watching the race — everyone&apos;s writing words that start with {round.letter}.
        </div>
      )}
    </div>
  );

  /* review: every page on the board */
  const answerRow = (pid: string, c: number, named = false) => {
    const p = v.players.find((q) => q.id === pid)!;
    const a = shownAnswers[pid]?.[c] ?? "";
    const mark: Mark = marks[pid]?.[c] ?? (a.trim() ? "letter" : "blank");
    const by = round?.disputes[disputeKey(pid, c)] ?? [];
    const mine = by.includes(youId);
    const canVeto = v.phase === "review" && seated && pid !== youId && !!a.trim() && normalize(a)[0] === round!.letter.toLowerCase();
    return (
      <div key={pid} className="flex min-h-[34px] items-center gap-2">
        {named ? (
          <span className={`${chalkHand.className} w-[72px] shrink-0 truncate text-[16px]`} style={{ color: chalkOf(p.seat) }}>
            {p.id === youId ? "You" : p.name}
          </span>
        ) : (
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: chalkOf(p.seat) }} />
        )}
        <span className={`${chalkHand.className} min-w-0 flex-1 truncate text-[19px] leading-tight`} style={{ color: a ? CHALK : CHALK_3, textDecoration: mark === "vetoed" || mark === "letter" ? `line-through ${RED_CHALK}` : "none", textShadow: chalkGlow() }} title={`${p.name}: ${a || "blank"}`}>
          {a || "—"}
        </span>
        {canVeto && (
          <button
            type="button"
            onClick={() => {
              npatSfx("veto");
              void move({ type: "dispute", round: round!.n, player: pid, cat: c, on: !mine } satisfies NpatMove);
            }}
            aria-pressed={mine}
            aria-label={`${mine ? "Take back your veto on" : "Veto"} ${p.name}'s ${v.categories[c]}`}
            className={`${chalkHand.className} shrink-0 rounded-md px-1.5 text-[15px] leading-6`}
            style={{ color: mine ? SLATE : RED_CHALK, background: mine ? RED_CHALK : "transparent", border: `1.5px dashed ${RED_CHALK}` }}
          >
            ✗{by.length ? ` ${by.length}` : ""}
          </button>
        )}
        {!canVeto && by.length > 0 && (
          <span className={`${chalkHand.className} shrink-0 text-[14px]`} style={{ color: RED_CHALK }}>
            ✗{by.length}
          </span>
        )}
        <MarkBadge mark={mark} />
      </div>
    );
  };
  const reviewOrder = v.players.filter((p) => shownAnswers[p.id] || !p.left).map((p) => p.id);
  const review = round && (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex shrink-0 items-center justify-between gap-3 px-1">
        <div className={`${sketch.className} shrink-0 whitespace-nowrap text-[22px] font-bold sm:text-[28px]`} style={{ textShadow: chalkGlow() }}>
          Marking — {round.letter}
        </div>
        <div className={`${chalkHand.className} min-w-0 text-right text-[14px] leading-tight sm:text-[15px]`} style={{ color: CHALK_3 }}>
          {v.phase === "review" ? `Tap ✗ on anything you don't believe · ${secs}s` : "Marked"}
        </div>
      </div>
      {!columns && (
        <div className="flex shrink-0 flex-wrap gap-1.5 px-1" role="tablist">
          {v.categories.map((c, i) => (
            <Chip key={c} on={tab === i} disabled={false} onClick={() => setTab(i)}>
              {c}
            </Chip>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-1">
        {columns ? (
          <div className="grid gap-x-5" style={{ gridTemplateColumns: `auto repeat(${cats}, minmax(0, 1fr))` }}>
            {/* who wrote each line */}
            <div className="min-w-0">
              <div className="mb-1 border-b-2 border-dashed pb-1 text-[20px]" style={{ borderColor: "transparent" }}>
                &nbsp;
              </div>
              {reviewOrder.map((pid) => {
                const p = v.players.find((q) => q.id === pid)!;
                return (
                  <div key={pid} className={`${chalkHand.className} flex min-h-[34px] max-w-[120px] items-center truncate text-[18px]`} style={{ color: chalkOf(p.seat), opacity: p.left ? 0.45 : 1, textShadow: chalkGlow(chalkOf(p.seat)) }}>
                    {p.id === youId ? "You" : p.name}
                  </div>
                );
              })}
            </div>
            {v.categories.map((c, i) => (
              <div key={c} className="min-w-0">
                <div className={`${sketch.className} mb-1 border-b-2 border-dashed pb-1 text-[20px] font-bold`} style={{ borderColor: CHALK_LINE, color: CHALK_2 }}>
                  {c}
                </div>
                {reviewOrder.map((pid) => answerRow(pid, i))}
              </div>
            ))}
          </div>
        ) : (
          <div className="mx-auto max-w-md">{reviewOrder.map((pid) => answerRow(pid, Math.min(tab, cats - 1), true))}</div>
        )}
      </div>
      {v.phase === "review" && (
        <div className="flex shrink-0 items-center justify-center gap-3 pb-1">
          {seated && (
            <ChalkButton color={YELLOW_CHALK} disabled={round.done.includes(youId)} onClick={() => move({ type: "done", round: round.n } satisfies NpatMove)}>
              {round.done.includes(youId) ? "Happy ✓" : "Looks right"}
            </ChalkButton>
          )}
          <span className={`${chalkHand.className} text-[16px]`} style={{ color: CHALK_3 }}>
            {round.done.length}/{live.length} happy
          </span>
        </div>
      )}
    </div>
  );

  /* results: the scoreboard */
  const lastTotals = v.history.at(-1)?.totals ?? {};
  const standings = [...v.players].sort((a, b) => (a.left !== b.left ? (a.left ? 1 : -1) : b.score - a.score));
  const finalRound = v.history.length >= v.rounds;
  const results = (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4">
      <div className={`${sketch.className} text-[26px] font-bold sm:text-[34px]`} style={{ textShadow: chalkGlow() }}>
        After round {v.history.length}
      </div>
      <div className="w-full max-w-sm space-y-1.5">
        {standings.map((p, i) => {
          const c = chalkOf(p.seat);
          const plus = lastTotals[p.id];
          return (
            <motion.div key={p.id} initial={{ opacity: 0, x: -12 }} animate={{ opacity: p.left ? 0.4 : 1, x: 0 }} transition={{ delay: i * 0.07 }} className={`${chalkHand.className} flex items-baseline gap-3 text-[22px]`} style={{ color: c, textShadow: chalkGlow(c) }}>
              <span className="w-5 text-right text-[16px]" style={{ color: CHALK_3 }}>
                {i + 1}
              </span>
              <span className={`min-w-0 flex-1 truncate ${p.left ? "line-through" : ""}`}>{p.name}</span>
              {plus !== undefined && (
                <span className="text-[17px]" style={{ color: CHALK_2 }}>
                  +{plus}
                </span>
              )}
              <span className={`${sketch.className} w-12 text-right font-bold`}>{p.score}</span>
            </motion.div>
          );
        })}
      </div>
      {iHost ? (
        <ChalkButton color={YELLOW_CHALK} onClick={() => move({ type: "next" } satisfies NpatMove)}>
          {finalRound ? "See who won" : "Next letter"} · {secs}s
        </ChalkButton>
      ) : (
        <div className={`${chalkHand.className} text-[17px]`} style={{ color: CHALK_3 }}>
          {finalRound ? "Final scores" : "Next letter"} in {secs}s
        </div>
      )}
    </div>
  );

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden p-[6px] sm:p-[10px]" style={{ background: `linear-gradient(135deg, ${WOOD} 0%, ${WOOD_DARK} 100%)` }} onPointerDown={primeSound}>
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[4px]" style={{ background: BOARD_BG, color: CHALK, boxShadow: "inset 0 0 0 2px rgba(0,0,0,0.35), inset 0 0 40px rgba(0,0,0,0.45)" }}>
        {header}
        {roster}
        <main ref={stageRef} className="relative flex min-h-0 flex-1 flex-col px-3 pb-3 pt-3 sm:px-6 sm:pb-4">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={`${v.phase === "collect" ? "write" : v.phase}:${roundKey}`} className="flex min-h-0 flex-1 flex-col" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: SWIFT }}>
              {v.phase === "setup" && setup}
              {(v.phase === "write" || v.phase === "collect") && page}
              {v.phase === "review" && review}
              {(v.phase === "results" || v.phase === "over") && (v.phase === "over" ? review : results)}
            </motion.div>
          </AnimatePresence>
          {/* the duster: wipes the board as each new letter comes up */}
          <AnimatePresence>
            {v.phase === "write" && (
              <motion.div
                key={`duster${roundKey}`}
                className="pointer-events-none absolute inset-0 z-20"
                style={{ background: `linear-gradient(90deg, transparent, ${SLATE} 18%, ${SLATE} 82%, transparent)` }}
                initial={{ x: "-110%" }}
                animate={{ x: "110%" }}
                transition={{ duration: 0.55, ease: "easeInOut" }}
              />
            )}
          </AnimatePresence>
          {/* STOP! chalked across the board */}
          <AnimatePresence>
            {round?.stoppedBy && v.phase === "write" && (
              <motion.div
                key={`stop${roundKey}`}
                className={`${sketch.className} pointer-events-none absolute left-1/2 top-[38%] z-30 whitespace-nowrap text-[64px] font-bold sm:text-[110px]`}
                style={{ color: RED_CHALK, textShadow: chalkGlow(RED_CHALK) }}
                initial={{ x: "-50%", y: "-50%", scale: 1.8, rotate: -10, opacity: 0 }}
                animate={{ x: "-50%", y: "-50%", scale: 1, rotate: -6, opacity: [0, 1, 1, 0] }}
                transition={{ duration: 1.6, times: [0, 0.15, 0.7, 1] }}
              >
                STOP!
              </motion.div>
            )}
          </AnimatePresence>
        </main>
        {/* the chalk tray */}
        <div className="flex h-[10px] shrink-0 items-end justify-center gap-2 px-6" aria-hidden style={{ background: `linear-gradient(180deg, transparent, rgba(0,0,0,0.25))` }}>
          {v.players.map((p) => (
            <span key={p.id} className="mb-[2px] block h-[6px] w-7 rounded-full" style={{ background: chalkOf(p.seat), opacity: p.left ? 0.3 : 0.85 }} />
          ))}
        </div>
      </div>

      <AnimatePresence>
        {v.phase === "over" && <GameOverCard key="npat-over" v={v} party={party} youId={youId} isHost={isHost} playAgain={playAgain} exitToLobby={exitToLobby} />}
      </AnimatePresence>
      {rulesOpen && <NpatRulesModal onClose={() => setRulesOpen(false)} />}
    </div>
  );
}
