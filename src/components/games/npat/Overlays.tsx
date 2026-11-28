"use client";

/* The final scores and the rules — both chalked on a small slate in a wooden
   frame, like the one on the teacher's desk. */

import { motion } from "framer-motion";
import type { NpatView } from "@/lib/games/npat/types";
import type { PartyView } from "@/lib/party/types";
import { chalkHand, sketch } from "./font";
import { BOARD_BG, CHALK, CHALK_2, CHALK_3, chalkGlow, chalkOf, SWIFT, WOOD, YELLOW_CHALK } from "./palette";

const SLATE_CARD = { background: BOARD_BG, color: CHALK, border: `8px solid ${WOOD}`, boxShadow: "0 30px 80px rgba(0,0,0,0.6), inset 0 0 30px rgba(0,0,0,0.4)" };

export function GameOverCard({ v, party, youId, isHost, playAgain, exitToLobby }: { v: NpatView; party: PartyView; youId: string; isHost: boolean; playAgain: () => void; exitToLobby: () => void }) {
  const winner = v.players.find((p) => p.id === v.winner) ?? null;
  const tallies = party.tallies.npat ?? {};
  const order = [...v.players].sort((a, b) => (a.left !== b.left ? (a.left ? 1 : -1) : b.score - a.score));
  const headline = !winner ? "A dead heat!" : winner.id === youId ? "You win!" : `${winner.name} wins!`;
  const sub = !winner ? "Level at the top — the board is shared." : v.winBy === "forfeit" ? "Everyone else put their chalk down." : `${winner.score} points over ${v.history.length} letters: ${v.used.join(" ")}`;
  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3, delay: 0.5 }} style={{ background: "rgba(8,14,10,0.55)", backdropFilter: "blur(3px)" }}>
      <motion.div className="w-full max-w-sm rounded-md px-6 pb-6 pt-5" style={SLATE_CARD} initial={{ y: 30, rotate: -3, opacity: 0 }} animate={{ y: 0, rotate: -1, opacity: 1 }} transition={{ delay: 0.6, type: "spring", stiffness: 240, damping: 22, ease: SWIFT }}>
        <h2 className={`${sketch.className} text-[38px] font-bold leading-tight`} style={{ color: winner ? chalkOf(winner.seat) : CHALK, textShadow: chalkGlow(winner ? chalkOf(winner.seat) : CHALK) }}>
          {headline}
        </h2>
        <p className={`${chalkHand.className} text-[17px]`} style={{ color: CHALK_3 }}>
          {sub}
        </p>
        <div className="mt-3 space-y-1">
          {order.map((p) => (
            <div key={p.id} className={`${chalkHand.className} flex items-baseline gap-3 text-[21px]`} style={{ color: chalkOf(p.seat), opacity: p.left ? 0.5 : 1, textShadow: chalkGlow(chalkOf(p.seat)) }}>
              <span className={`min-w-0 flex-1 truncate ${p.left ? "line-through" : ""}`}>
                {p.name}
                {p.id === youId ? " (you)" : ""}
              </span>
              {(tallies[p.id] ?? 0) > 0 && <span className="text-[15px]">★{tallies[p.id]}</span>}
              <span className={`${sketch.className} font-bold tabular-nums`}>{p.score}</span>
            </div>
          ))}
        </div>
        <div className="mt-5 flex gap-2">
          {isHost ? (
            <>
              <button type="button" onClick={playAgain} className={`${sketch.className} rounded-lg px-4 py-1.5 text-[20px] font-bold`} style={{ color: YELLOW_CHALK, border: `2.5px solid ${YELLOW_CHALK}`, textShadow: chalkGlow(YELLOW_CHALK) }}>
                New game
              </button>
              <button type="button" onClick={exitToLobby} className={`${chalkHand.className} rounded-lg px-4 py-1.5 text-[19px]`} style={{ color: CHALK_2, border: `1.5px dashed ${CHALK_3}` }}>
                Lobby
              </button>
            </>
          ) : (
            <span className={`${chalkHand.className} text-[17px]`} style={{ color: CHALK_3 }}>
              Waiting for the host…
            </span>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

export function NpatRulesModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ background: "rgba(8,14,10,0.6)", backdropFilter: "blur(3px)" }} onClick={onClose}>
      <div className={`${chalkHand.className} max-h-[86dvh] w-full max-w-md overflow-y-auto rounded-md px-6 pb-6 pt-5`} style={SLATE_CARD} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <h2 className={`${sketch.className} text-[30px] font-bold leading-tight`} style={{ textShadow: chalkGlow() }}>
            How to play
          </h2>
          <button type="button" onClick={onClose} aria-label="Close rules" className="text-[20px]" style={{ color: CHALK_3 }}>
            ✕
          </button>
        </div>
        <ol className="mt-2 list-decimal space-y-2 pl-5 text-[18px] leading-snug" style={{ color: CHALK_2 }}>
          <li>The host picks how many rounds, how long to write, and any extra categories.</li>
          <li>A letter goes up on the board. Write a name, a place, an animal and a thing — every one starting with that letter.</li>
          <li>Fill every box and you can shout <b style={{ color: CHALK }}>STOP!</b> Everyone else gets five more seconds.</li>
          <li>Then every page goes up. Don&apos;t believe an answer? Tap ✗ — if most of the table agrees, it scores nothing.</li>
          <li>An answer nobody else wrote scores 10; one someone else wrote too scores 5; a blank or a wrong letter scores 0.</li>
          <li>Most points after the last round wins.</li>
        </ol>
        <p className="mt-4 text-[16px]" style={{ color: CHALK_3 }}>
          Tip: the obvious answer (Mumbai for M) is the one everyone else wrote too. Go weird — Mysuru scores double.
        </p>
      </div>
    </div>
  );
}
