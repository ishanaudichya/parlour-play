# PARLOUR — fifteen games, one table

A real-time multiplayer party-games platform built for Vercel. Create a **party**, share the
link or 5-letter code, and your group can play game after game — no accounts, no installs.

**Fifteen games, fifteen design languages:**

| Game | Players | Look |
| --- | --- | --- |
| **Coup** | 2–6 | ink & gold art-deco court |
| **UNO** | 2–8 | neon arcade playful |
| **Monopoly Deal** | 2–5 | cream banknote ledger |
| **Teen Patti** | 2–8 | midnight casino felt |
| **Mafia** | 6–8 | rain-soaked noir case file |
| **Battleship** | 2 | phosphor-green sonar ops room |
| **Four in a Row** | 2 | chunky blue arcade cabinet |
| **Avalon** | 5–8 | moonlit Camelot, illuminated manuscript |
| **Secret Hitler** | 5–8 | 1930s ministry letterpress |
| **Chain Reaction** | 2–8 | black glass, luminous orbs, grid glows in the mover's colour |
| **Ludo** | 2–4 | heirloom lacquered board, brass bevel, ivory enamel, glossy tokens |
| **Dots and Boxes** | 2–8 | an engineer's notebook on a desk: quad ruling, one ink per player, hatched boxes |
| **STACCS** | 2–8 | isometric toy blocks: white enamel cubes, pixel suits, a cobalt table |
| **Pocket Tanks** | 2–4 | army-surplus fire-control console, stencil type, amber readouts, a canvas battlefield |
| **Bluff** | 2–8 | Indian truck art at night: enamel paint, jhalar fringe, brush lettering, the evil eye on every card back |

Everything is code — hand-drawn SVG card art, WebAudio-synthesized sound design, and
server-authoritative engines for every game (nobody can cheat by reading the network tab).

## How it works

- **Party layer** — a party is the durable thing: members join once, the host picks games
  repeatedly, win tallies accumulate per game. Friends who arrive mid-game spectate and get
  dealt into the next one. In the lobby, guests vote for what they'd like to play and the
  host's pick (or a spin of the shelf) shows on every screen — but the host still deals.
- **Games own the screen** — there's no site header during play. Every game screen keeps
  the full viewport and carries the small Parlour menu (`src/components/party/PartyMenu.tsx`)
  in its own toolbar: invite, sound, end the game (host), leave. If a screen ever renders
  without one, the room floats its own so nobody is stuck in a game.
- **Doors and music** — a first visit opens on the doors: come in with music or quietly
  (the tap is what lets the browser play sound). The music (`src/lib/client/music.ts`) plays
  in the Parlour's own rooms, fades out while a game is on and follows the site-wide mute.
  The track is Louie Zong's "Ghost Duet", credited on the page as he asks
  ([louiezong.bandcamp.com](https://louiezong.bandcamp.com/album/ghost-songs)).
- **No headliners** — the landing deals the fifteen games in a fresh random running order on
  every visit (rows balanced so no game is billed bigger for good), and the lobby shelf is A–Z.
- **Real-time, not polling** — clients hold a fetch-based **SSE stream**
  (`/api/party/[code]/stream`, Fluid Compute, 300 s max duration with transparent
  reconnects). Writers `PUBLISH` to **Upstash Redis pub/sub**; streams relay the signal and
  push freshly redacted state. Server-side game timers are driven by the streams themselves
  (a 5 s safety re-read inside each stream), so windows expire even when nobody acts.
- **Fault tolerant by design** — heartbeats every 8 s with a 15 s client watchdog, moves that
  give up after 8 s (and re-read the state) rather than hang on a stalled connection, exponential
  backoff reconnects, version-gated resync (stale frames dropped), and if the stream is down
  the client **automatically degrades to polling** until it recovers — the game never
  freezes. All writes are atomic compare-and-set against Redis; conflicting writes retry.
- **Engines** — each game implements one `GameModule` contract (`init / applyMove / tick /
  redact / result`) in `src/lib/games/<game>/`. State is JSON in Redis (24 h TTL); every
  view is redacted per player server-side, so your cards are only ever sent to you.

## Stack

Next.js (App Router) · TypeScript · Tailwind v4 · framer-motion · @upstash/redis.
Local dev falls back to an in-memory store + in-process pub/sub — `npm run dev` works with
zero setup.

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000, then join your own party from a second private-browsing window.

## Deploy to Vercel

1. Push to GitHub and import in Vercel (or run `vercel`).
2. Add Redis env vars (any of these forms work — see `.env.example`):
   `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`, or `KV_REST_API_*`, or just
   `REDIS_URL` with an Upstash `rediss://` string. The Vercel Marketplace Upstash
   integration injects them automatically.
3. Deploy. No other configuration.

## Engine testing

Every game engine is fuzz-tested: thousands of randomized games with invariants checked on
every step (card/chip conservation, no negative balances, redaction leak checks, guaranteed
termination, winner validity).

```bash
npm run simulate            # Coup        (3000 games)
npm run simulate:uno        # UNO         (3000 games)
npm run simulate:teenpatti  # Teen Patti  (2500 sessions + 30 ranking unit tests)
npm run simulate:monodeal   # Monopoly Deal (2000 games, deck-of-106 conservation)
npm run simulate:mafia      # Mafia       (1500 games + privacy/phase invariants)
npm run simulate:battleship # Battleship  (3000 games + secrecy leak checks)
npm run simulate:connect4   # Four in a Row (5000 games + independent win-line verification)
npm run simulate:avalon     # Avalon      (3000 games + role-knowledge privacy invariants)
npm run simulate:secrethitler # Secret Hitler (3000 games + policy-conservation & privacy invariants)
npm run simulate:chainreaction # Chain Reaction (3000 games, 2–8 players, independent cascade re-derivation)
npm run simulate:ludo       # Ludo        (600 games, 2–4 players + geometry and rule unit cases)
npm run simulate:dots       # Dots and Boxes (1120 games on every page size 2×2–12×12, 2–8 players, page re-derived every step)
npm run simulate:staccs     # STACCS      (2100 games, 2–8 players, every placement re-derived + rule cases)
npm run simulate:tanks      # Pocket Tanks (30 weapons × 220 random shots with independent replay check, 360 games, rule cases)
npm run simulate:bluff      # Bluff       (2100 games, 2–8 players, 52-card conservation + view leak checks every step, rule cases)
npm run simulate:party      # Party lobby (vote + spotlight rule cases, 400 fuzzed lobbies)
npm run simulate:all
```

## Rules notes

- **Coup** — full base game: challenges on every claim, blocks (Duke / Contessa /
  Captain / Ambassador), challengeable blocks, forced coup at 10+, assassination coins spent
  even when blocked, proven cards reshuffled, 30 s reaction windows that auto-allow.
- **UNO** — standard 108-card rules, draw-then-play, no stacking; UNO call with
  catch penalty; 45 s turns auto-draw.
- **Monopoly Deal** — full 106-card deck, 3 plays/turn, payments from the table only,
  Just Say No counter-windows (JSN vs JSN), Deal Breaker / Sly / Forced Deal, houses &
  hotels, double-the-rent; buildings paid out convert to bank money (house rule).
- **Teen Patti** — blind/seen stakes (×1/×2 blind, ×2/×4 seen), show rules with
  asker-loses ties, full hand ranking (trail > pure sequence > sequence > colour > pair >
  high, A-K-Q > A-2-3 > K-Q-J); simplified all-in without side pots; sessions end when one
  player can post the boot or after 50 hands.
- **Mafia** — moderator-free 6–8 player social deduction with simultaneous Mafia /
  Detective / Doctor night actions, private investigations, 90 s in-person discussion,
  secret ballots, one tied-vote runoff, public role reveals, and faction-wide victories.
- **Battleship** — classic 10×10, fleet of 5/4/3/3/2, simultaneous private placement
  (90 s, auto-scatter), hit-shoots-again house rule, 45 s turns auto-fire; sunk ships are
  revealed, hidden ships never leave the server.
- **Four in a Row** — 7×6 board, drop to connect four in any direction, winning line
  highlighted; 45 s turns auto-drop, draws supported (a full board with no line ends the
  game with no winner — see `isOver` in the `GameModule` contract).
- **Avalon** — The Resistance: Avalon for 5–8: Merlin/Assassin always, Percival & Morgana
  at 7+; public simultaneous votes with a 5-reject evil win, shuffled quest cards (good
  cannot fail), the two-fail fourth quest at 7+, and the assassination endgame. Faction
  victories tally for every winner; rage-quitting concedes for your faction.
- **Secret Hitler** — 5–8 players: 6+11 policy deck, term-limited nominations, public
  ballots, secret legislative sessions, the full presidential-power track per player count
  (peek / investigate / special election / executions), veto after five fascist policies,
  election-tracker chaos, and both Hitler endgames. Team wins tally for every member.
- **Chain Reaction** — 2–8 players on a board that grows with the table (6×8 / 7×9 / 8×10).
  Place on an empty cell or your own; a cell bursts at its neighbour count (corner 2, edge 3,
  middle 4), sending one orb to each neighbour and converting them; bursts cascade in
  simultaneous waves, orbs are conserved, and a never-settling cascade stops the moment the
  mover owns every orb (the game is over anyway). Knocked out when you hold nothing after
  your first turn; last one standing wins, no draws. 45 s turns auto-place; leavers' orbs
  are swept off the board. The client replays the recorded cascade wave by wave.
- **Ludo** — 2–4 players (two sit opposite), four tokens each, classic 52-square loop with the
  eight safe squares (starts + stars). A six brings a token out and earns another roll; three
  sixes forfeit the turn; captures send every token on the square home (a stack is no shelter)
  and earn another roll; exact count into home, home earns another roll; first to four wins,
  no draws. Tokens sharing a square are interchangeable, so a roll with only one real choice
  moves by itself. 30 s per roll/choice with a sensible auto-play; leavers' tokens are swept.
  The client replays every roll (die tumble) and move (square-by-square hop, captures flying
  home) from the recorded `lastRoll` / `lastMove`.
- **Dots and Boxes** — 2–8 players. The game opens on a setup page: the host chooses how many
  boxes across and down (2×2 to 12×12, with presets), everyone watching a live preview, and the
  host's last size is remembered for the next page. Draw a line between neighbouring dots; the
  fourth side of a box claims it and you go again; most boxes when every line is drawn wins,
  level scores draw. 30 s a line with a sensible auto-line (take a free box, else hand nothing
  over, else hand over the least); leavers are skipped and keep their boxes.
- **STACCS** — the 3D matching card game (official "UH OH!" rules; "UH OH! PARTY" with two
  decks from 6 players). Hexagonal cube cards stack into one shared structure: same suit on a
  TOP, same number on a SIDE, same letter on a FACE, and a card must match every surface it
  lands squarely on. The geometry is a triangular lattice — each card covers six triangles,
  each surface two — so legality is exact bookkeeping, shared by server, client and fuzz test.
  Zeros block and reverse, J/K attack (counterable, additive), Q gives, A goes again, wilds
  turn the STACC (only into an open direction) and lock everything behind them, multiple
  numbers at once, UH OH with catches, table edges, fewest-cards on a jam.
- **Pocket Tanks** — 2–4 players on a destructible heightmap ridge (dirt left hanging over a
  hole falls into it, tanks fall with it, no fall damage). The arsenal is Pocket Tanks' original
  30 — Single Shot, Big Shot, 3 Shot, 5 Shot, Jackhammer, Heatseeker, Tracer, Pile Driver, Dirt
  Mover, Crazy Ivan, Spider, Sniper Rifle, Magic Wall, Dirt Slinger, Zapper, Napalm, Hail Storm,
  Ground Hog, Worm, Homing Worm, Skipper, Chain Reaction, Pineapple, Firecracker, Homing Missile,
  Dirtball, Tommy Gun, Mountain Mover, Scatter Shot, Cruiser — each behaving as its official
  description says. A snake draft fills each arsenal (10/7/6 by table size) with a Random pick
  and "pick the rest at random"; each weapon fires once; every point of damage dealt scores
  (self-damage costs), highest score after the last shot wins, level scores draw. No wind, four
  drives per tank. The server resolves each shot at 60 ticks/s into a `ShotRecord` (sampled
  tracks + a timeline of terrain ops, explosions, damage, beams, tracer marks, tank moves); the
  canvas client replays it with Pocket Tanks-style colour-cycling explosions.
- **Bluff** — the Indian way of playing Cheat (pagat.com's "Bluff", West Bengal), 2–8 players,
  the whole 52-card pack dealt out. The leader puts down one to four cards face down and names
  any rank; everyone after must put down more of that same rank or pass, and a pass sits you out
  for the rest of the round. The count is public, the cards aren't. Anyone — even someone who
  passed — can call "Bluff!" on the latest play: its cards are turned up, a liar takes the whole
  pile and a wrongly accused player hands it to the caller, and whoever was right leads the next
  round. If everyone else passes, the pile is set aside unseen and the last player to put cards
  down leads. Put down your last cards and the table gets one last call (9 s, or until everyone
  lets it go): survive it and you win. 40 s turns — a leader who runs out leads their biggest
  set honestly, a follower passes; leavers' hands are set aside.
