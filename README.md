<div align="center">

# ✦ PARLOUR

**Game night, right in your browser.**

Start a party, send the link, and everyone plays on their own phone — live, in real time, with
no accounts, no installs and no app store. Every game is drawn in code in a look of its own.

### [▶ Play now — parlour-play.vercel.app](https://parlour-play.vercel.app)

![Next.js 16](https://img.shields.io/badge/Next.js-16-000?logo=nextdotjs)
![React 19](https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Tailwind CSS 4](https://img.shields.io/badge/Tailwind-4-38bdf8?logo=tailwindcss&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-Fluid_Compute-000?logo=vercel)
![Upstash Redis](https://img.shields.io/badge/Upstash-Redis-00e9a3?logo=upstash&logoColor=white)
![Realtime](https://img.shields.io/badge/realtime-SSE_+_pub%2Fsub-ff4d2e)
![Fuzz tested](https://img.shields.io/badge/engines-fuzz--tested-22a35a)

<a href="docs/media/parlour-demo.mp4"><img src="docs/media/teaser.gif" width="720" alt="Parlour: phones joining a party, then Bluff, UNO and Pocket Tanks mid-play"></a>

<sub><a href="docs/media/parlour-demo.mp4">▶ Watch the 45-second film</a> — real games, played by scripted players, cut in code. <a href="#how-the-film-was-made">How it was made ↓</a></sub>

</div>

---

## Contents

- [The idea](#the-idea)
- [Architecture](#architecture)
- [Real time without polling](#real-time-without-polling)
- [One contract for every game](#one-contract-for-every-game)
- [Never stuck, never slow](#never-stuck-never-slow)
- [Fuzz-tested engines](#fuzz-tested-engines)
- [Drawn in code](#drawn-in-code)
- [How the film was made](#how-the-film-was-made)
- [Run it](#run-it) · [Deploy](#deploy) · [Add a game](#add-a-game) · [Layout](#project-layout)
- [The games and their rules](#the-games)

## The idea

A party is a room with a five-letter code. One person opens it, everyone else joins from the
link on their own phone, and the host deals game after game — votes in the lobby, wins tallied
for the night, late arrivals watching until the next deal. The whole thing has to feel like
a native app on a cheap phone on hotel Wi-Fi, run on serverless functions, and never let a
player see a card they shouldn't.

That shapes everything below: the **server is the only source of truth**, every player gets a
**private, redacted view** of it, changes are **pushed** rather than polled, and every game is a
**pure, deterministic engine** that can be fuzz-tested to death and replayed on the client.

## Architecture

```mermaid
flowchart LR
  subgraph Phones
    A[Player A] & B[Player B] & C[Spectator]
  end
  A & B -- "POST /move" --> M[Move route]
  M -- "read → tick → engine.applyMove → CAS write" --> R[(Upstash Redis<br/>party document)]
  M -- PUBLISH --> P{{Redis pub/sub}}
  P --> S1[Stream for A] & S2[Stream for B] & S3[Stream for C]
  S1 & S2 & S3 -- "re-read + engine.redact(viewer)" --> R
  S1 -- SSE --> A
  S2 -- SSE --> B
  S3 -- SSE --> C
```

**A party is one JSON document** in Redis — members, lobby votes, win tallies and the game in
progress — with a version number and a 24-hour TTL that slides with activity. There is no
other database.

**Every write is a compare-and-set.** `mutateParty` reads the document, expires any clocks
(`tick`), applies the move through the game's engine, bumps the version and writes it back with
a small Lua script that only succeeds if the version hasn't moved. Lose the race and it retries
— up to ten times, with a jittered back-off so a burst of simultaneous taps spreads out instead
of colliding again. Engine validation failures come back as a `409` with a human message.

**Auth is a capability, not an account.** Joining returns a player id and a 24-character
secret, kept in the browser and sent as headers on every request. Party codes come from an
alphabet with no `I`, `L`, `O`, `U`, `0` or `1`, so they survive being read out across a room.

**The functions live next to the data.** Every move costs a few Redis round trips, so
`vercel.json` pins the functions to the database's region (`bom1`, Mumbai). From another
continent a move took ~0.6 s; side by side it's ~0.1 s.

## Real time without polling

Each phone holds one **Server-Sent Events** stream (`/api/party/[code]/stream`), running on
Vercel's Fluid Compute so a function can hold it open for minutes.

- **Writes publish, streams re-read.** After a successful write, the move route `PUBLISH`es a
  tiny "party changed" signal. Every open stream is subscribed through Upstash's REST SSE
  endpoint; on a signal it re-reads the document and pushes *that viewer's* redacted view — but
  only if the version moved, and never two reads at once (a signal mid-read just queues one
  more). An in-process bus runs alongside, so streams on the same instance hear about a write
  with zero network hops.
- **The streams run the clocks.** Turn timers, reaction windows and auto-plays don't need
  anyone to tap: every stream re-reads every 5 s, and a read that finds an expired clock ticks
  the game and persists it. The same re-read heals any pub/sub frame that went missing.
- **Bounded and self-healing.** Streams send a heartbeat every 8 s and end themselves cleanly
  after ~280 s; the client reconnects without a flicker. Versions travel with every frame, so a
  stale frame is simply dropped.
- **Zero setup locally.** With no Redis configured, an in-memory store and the in-process bus
  stand in, and the exact same code paths run.

## One contract for every game

Every game, from a two-player board to an eight-player social-deduction game, is a pure engine
behind one interface:

```ts
interface GameModule<State, View, Move> {
  init(players, now, rng): State;                    // deal a fresh game
  applyMove(state, playerId, move, now, rng): void;  // validate + mutate, or throw MoveError
  tick(state, now, rng): boolean;                    // expire clocks; true if anything changed
  redact(state, viewerId, now): View;                // exactly what this person may see
  result(state): { winnerId } | null;
  isOver?(state): boolean;                           // for games that can end in a draw
  forfeit(state, playerId, now, rng): void;          // someone walked out
}
```

- **Randomness only from `rng`, time only from `now`.** No engine touches `Math.random` or
  `Date.now`, which makes every game reproducible, fuzzable, and runnable on the client.
- **Redaction is the privacy boundary.** The full state never leaves the server; `redact` builds
  each viewer's world — your hand, your role, your answers — and spectators get their own view.
  Reading the network tab won't help you cheat: hidden ships, other hands and secret roles are
  simply never sent.
- **The party layer is generic.** Lobby, votes, the host's spin, dealing, rematches, tallies and
  walk-outs are written once in `src/lib/party/` against the contract; adding a game never
  touches it.
- **Optimistic where it's certain.** When a move's outcome is fully determined (drawing a line
  in Dots and Boxes, a play or pass in Bluff), the client runs the *same engine* on its copy of
  the table and shows the result on the tap. The server's view replaces it a beat later — or
  rolls it back if the move was refused, since every move resolves to "accepted or not".
- **Replays, not guesses.** For the big moments the server records what happened and the
  client replays it: Chain Reaction stores each cascade wave, Ludo its roll and hop path, and
  Pocket Tanks resolves every shot on the server at 60 ticks/s into a `ShotRecord` (sampled
  tracks plus a timeline of terrain edits, explosions, damage and tank moves) that a canvas
  scene plays back identically on every phone.

## Never stuck, never slow

Party games die from one frozen phone, so the client assumes the network will misbehave:

| Failure | What happens |
| --- | --- |
| Stream silently dies | A watchdog notices 15 s without a heartbeat and reconnects |
| Server unreachable | Exponential back-off (to 10 s, jittered) — and the UI keeps refreshing by polling meanwhile |
| A move hangs | It gives up after 8 s instead of spinning forever |
| Two players tap at once | CAS + retries; both moves land in order, or one gets a clear refusal |
| Someone closes the tab mid-game | The engine's `forfeit` takes them out cleanly; nobody waits on a ghost |
| Nobody touches anything | Streams tick the clocks; turns still time out and auto-play |
| A frame arrives out of order | Dropped by version |

## Fuzz-tested engines

Every engine ships with a simulator in `scripts/` that plays thousands of random games at every
table size — legal moves, illegal moves, timeouts, walk-outs — and re-checks the invariants
after **every single step**: nothing created or destroyed (cards, chips, orbs, the 106-card
Monopoly Deal deck), no leaks through `redact`, turn order, scoring re-derived by an independent
implementation, and guaranteed termination. Where the client predicts, the simulator checks the
prediction matches the server exactly.

```bash
npm run simulate:all      # every suite, about five minutes
npm run simulate:bluff    # or one game
```

<details>
<summary>What each suite checks</summary>

| Suite | Command | What it covers |
| --- | --- | --- |
| Coup | `simulate` | 3000 games; challenges, blocks, forced coups |
| UNO | `simulate:uno` | 3000 games; catches, forfeits, timeouts |
| Teen Patti | `simulate:teenpatti` | 2500 sessions + hand-ranking unit tests |
| Monopoly Deal | `simulate:monodeal` | 2000 games; the 106-card deck is conserved every step |
| Mafia | `simulate:mafia` | 1500 games; privacy and phase invariants |
| Battleship | `simulate:battleship` | 3000 games; hidden ships never leak |
| Four in a Row | `simulate:connect4` | 5000 games; wins re-derived independently |
| Avalon | `simulate:avalon` | 3000 games; who-knows-whom privacy |
| Secret Hitler | `simulate:secrethitler` | 3000 games; policy conservation, powers, privacy |
| Chain Reaction | `simulate:chainreaction` | 3000 games; every cascade re-derived |
| Ludo | `simulate:ludo` | 600 games + board geometry cases |
| Dots and Boxes | `simulate:dots` | 1120 games on every page size; client predictions match the server |
| STACCS | `simulate:staccs` | 2100 games; every placement re-derived |
| Pocket Tanks | `simulate:tanks` | 30 weapons × 220 shots with replay checks + 360 games |
| Bluff | `simulate:bluff` | 2100 games; 52-card conservation, leak checks, client predictions |
| Name Place Animal Thing | `simulate:npat` | 2100 games; marking re-derived by an independent scorer, pages hidden until review |
| Party layer | `simulate:party` | lobby votes, spins, deals and walk-outs |

</details>

## Drawn in code

There are no image assets for the games. Every card, board, table and token is SVG, CSS or
canvas, and each game has its own palette, its own Google Font that no other game uses, and its
own sounds — nothing is a reskin of a shared component.

- **Sound is synthesized.** Every effect is built live with the Web Audio API from oscillators,
  noise and envelopes (`src/lib/client/synthCore.ts`); the only audio file on the site is the
  optional lobby music.
- **Fits the screen, never scrolls.** Every game screen is laid out to the viewport at phone,
  laptop and desktop sizes; boards and hands measure their box (`useBox`) and scale to it.
- **Real geometry where it matters.** STACCS stacks hexagonal-cube cards into one shared 3D
  structure; legality is exact bookkeeping on a triangular lattice (each card covers six
  triangles, each surface two), shared by server, client and fuzz test. Pocket Tanks runs on a
  destructible heightmap where overhanging dirt falls into the holes beneath it.
- **The shell is a gig poster.** The landing is a festival bill of the games, dealt in a fresh
  order on every visit and fitted wall to wall; the lobby is a shelf of posters with votes and a
  roulette spin that plays on every screen at once. The shell's ambient motion switches off
  under `prefers-reduced-motion`.

## How the film was made

The film at the top is **not a screen recording, and nothing in it is mocked up.** Every shot is
a real party on a production build of this repo, played by scripted players through the same
HTTP API the phones use, recorded from a real player's screen, and cut in code.

```mermaid
flowchart LR
  B[next build<br/>in-memory store] --> S[Scripted players<br/>via the party API]
  S --> R[Zoomed iframe<br/>in headless Chrome]
  R --> C[CDP screencast<br/>timestamped frames]
  C --> F[ffmpeg<br/>re-timed to 60 fps]
  F --> E[Remotion edit<br/>on the beat]
  E --> V[1080p60 film]
```

1. **Scripted parties.** Each shot is one function (`bluffCaught`, `tanksBlast`, …) that opens a
   party through the API, seats scripted players, plays into position, then performs the moment
   on camera — Bilal claims two Kings, Asha calls it, *CAUGHT!* The scripts drive
   [Playwright](https://playwright.dev) against the system's Chrome.
2. **Sharp enough to push into.** The site is loaded in an iframe that is CSS-`zoom`ed inside a
   bigger capture page: the desktop layout (1920×1080) drawn at 1.5×, a phone (430×932) at 3×.
   The layout is the real one, but every frame is high-resolution, so the edit can push in on a
   card without going soft. (It has to be `zoom`, not a `transform` — a transformed iframe only
   paints its unscaled box.)
3. **Honest frame timing.** Frames come from the Chrome DevTools Protocol's screencast, each
   stamped by the compositor; ffmpeg's concat demuxer gives every frame its real duration and
   re-times the lot to a constant 60 fps, so motion is never sped up or stuttered.
4. **Marks, not timecodes.** While recording, a shot calls `mark("hero")` the instant its moment
   happens. The edit anchors each cut a fixed lead before its mark, so a re-captured take still
   lands on the beat with no re-timing.
5. **Cut in React.** The edit is a [Remotion](https://www.remotion.dev) composition: keyframed
   camera push-ins with an eased, hand-held feel, each game's title set in that game's own font,
   three phones fanned out in CSS 3D for the lobby, and a wall of every game that the camera
   pulls back from. The sound effects are the games' own synth, rendered to WAV.
6. **On the beat, by measurement.** The music is Kevin MacLeod's "Funkorama". A small NumPy
   onset detector (spectral flux plus autocorrelation) found its tempo (101 BPM), the phase of
   its downbeat and the shape of its sections, and the whole timeline is written in beats. To end
   on the song's real final hit, the edit splices from bar 16 to bar 80: the groove repeats
   every eight bars (spectral correlation 0.93–0.97 across the join), and both bars open with
   the same breath of silence, so the cut can't be heard.
7. **One bug worth knowing about.** Rendered in several Chrome tabs at once, the lobby's
   captions vanished from about 40% of frames beside the 3D phones — a flicker that never shows
   in single-frame previews. A per-frame check (bright pixels in the caption band) proved it,
   and rendering with one tab fixed it completely.

Nothing on screen dates: the film never states how many games there are or where the site
lives, so it survives new games and a new domain. The Remotion project lives outside the repo;
the finished film is [`docs/media/parlour-demo.mp4`](docs/media/parlour-demo.mp4).

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000 and join your own party from a second private window. With no Redis
configured, an in-memory store and in-process pub/sub stand in — zero setup.

## Deploy

1. Import the repo into Vercel.
2. Add Redis credentials — `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`, `KV_REST_API_*`,
   or a `REDIS_URL` with an Upstash `rediss://` string (see `.env.example`). The Vercel
   Marketplace Upstash integration sets them for you.
3. **Put the functions next to the database:** set `regions` in `vercel.json` to your Redis
   region.

## Add a game

1. **Engine** — `src/lib/games/<game>/types.ts` and `engine.ts` implementing `GameModule`;
   export it from `index.ts`, add the key to `GameType` and register it (plus title, tagline and
   player limits) in `src/lib/games/registry.ts`.
2. **Simulator** — `scripts/simulate-<game>.ts`: random games at every table size with
   invariants checked every step; add it to `simulate:all`.
3. **Screen** — `src/components/games/<game>/`: a screen that fits the viewport, keeps
   `<PartyMenu />` in its toolbar, and a `Poster` for the lobby; register both in
   `src/components/games/registry.tsx`.
4. **Billing** — a pitch, typical length and shelves in `src/components/party/catalog.ts`.
5. **Its own look** — a palette, a font nobody else uses, its own sounds.

## Project layout

```
src/
  app/                    Next.js App Router: landing, /p/[code] party page, API routes
    api/party/[code]/       join · move · state · stream (SSE)
  components/
    Landing.tsx             the doors and the gig-poster landing
    party/                  lobby, room, Parlour menu, catalog, shared shell pieces
    games/<game>/           each game's screen, art, palette, fonts, sounds, poster
  lib/
    games/<game>/           each game's engine + types (shared by server, client and tests)
    party/                  the party layer: members, lobby, votes, starting and ending games
    client/                 the SSE client, music, synth, measuring hooks
    api.ts · store.ts · realtime.ts   CAS writes, Redis store, pub/sub relay
scripts/simulate-*.ts     one fuzz-testing simulator per game, plus the party layer
docs/media/               the film and README images
```

## The games

Each one follows its published rules; where online play forced a choice (timers, leavers,
house rules) it's noted below.

![Every game mid-play, each in its own look](docs/media/games.jpg)

| Game | Players | What you do | Look |
| --- | :---: | --- | --- |
| **Coup** | 2–6 | Claim any character's power and dare anyone to call your bluff | ink & gold art-deco court |
| **UNO** | 2–8 | Match colour or number, stack the draw-twos, shout when you're down to one | neon arcade |
| **Monopoly Deal** | 2–5 | Bank money, charge rent, steal the sets you need | cream banknote ledger |
| **Teen Patti** | 2–8 | Three cards and a pot — bet blind or seen, then bluff the table | midnight casino felt |
| **Bluff** | 2–8 | Put cards down face down and say what they are. Lie if you like | Indian truck art at night |
| **Mafia** | 6–8 | The mafia picks a victim by night; the town votes someone out by day | rain-soaked noir case file |
| **Avalon** | 5–8 | Loyal knights run quests while hidden minions sabotage them | moonlit illuminated manuscript |
| **Secret Hitler** | 5–8 | Liberals against fascists in a parliament of liars | 1930s ministry letterpress |
| **Name Place Animal Thing** | 2–8 | A letter goes up; race to fill every category; unique answers score double | classroom blackboard |
| **Battleship** | 2 | Hide your fleet, then trade shots in the dark | phosphor-green sonar room |
| **Four in a Row** | 2 | Drop discs, block threats, line up four | chunky arcade cabinet |
| **Chain Reaction** | 2–8 | Load orbs until cells burst and convert every neighbour | black glass, luminous orbs |
| **Ludo** | 2–4 | Race four tokens home and send anyone you land on back to their yard | heirloom lacquered board |
| **Dots and Boxes** | 2–8 | Draw lines; close a box and go again | engineer's notebook |
| **STACCS** | 2–8 | Build one shared 3D stack of hexagonal cards | isometric toy blocks |
| **Pocket Tanks** | 2–4 | Draft an arsenal of the original thirty weapons and level the ridge | army-surplus fire-control console |

<details>
<summary><b>Coup</b></summary>

Full base game: challenges on every claim, blocks (Duke / Contessa / Captain / Ambassador),
challengeable blocks, forced coup at 10+, assassination coins spent even when blocked, proven
cards reshuffled, 30 s reaction windows that auto-allow.

</details>

<details>
<summary><b>UNO</b></summary>

Standard 108-card rules, draw-then-play, no stacking; UNO call with catch penalty; 45 s turns
auto-draw.

</details>

<details>
<summary><b>Monopoly Deal</b></summary>

Full 106-card deck, 3 plays/turn, payments from the table only, Just Say No counter-windows
(JSN vs JSN), Deal Breaker / Sly / Forced Deal, houses & hotels, double-the-rent; buildings paid
out convert to bank money (house rule).

</details>

<details>
<summary><b>Teen Patti</b></summary>

Blind/seen stakes (×1/×2 blind, ×2/×4 seen), show rules with asker-loses ties, full hand ranking
(trail > pure sequence > sequence > colour > pair > high, A-K-Q > A-2-3 > K-Q-J); simplified
all-in without side pots; sessions end when one player can post the boot or after 50 hands.

</details>

<details>
<summary><b>Bluff</b></summary>

The Indian way of playing Cheat (pagat.com's "Bluff", West Bengal), 2–8 players, the whole
52-card pack dealt out. The leader puts down one to four cards face down and names any rank;
everyone after must put down more of that same rank or pass, and a pass sits you out for the
rest of the round. The count is public, the cards aren't. Anyone — even someone who passed — can
call "Bluff!" on the latest play: its cards are turned up, a liar takes the whole pile and a
wrongly accused player hands it to the caller, and whoever was right leads the next round. If
everyone else passes, the pile is set aside unseen and the last player to put cards down leads.
Put down your last cards and the table gets one last call (9 s, or until everyone lets it go):
survive it and you win. 40 s turns — a leader who runs out leads their biggest set honestly, a
follower passes; leavers' hands are set aside.

</details>

<details>
<summary><b>Mafia</b></summary>

Moderator-free 6–8 player social deduction with simultaneous Mafia / Detective / Doctor night
actions, private investigations, 90 s in-person discussion, secret ballots, one tied-vote
runoff, public role reveals, and faction-wide victories.

</details>

<details>
<summary><b>Avalon</b></summary>

The Resistance: Avalon for 5–8: Merlin/Assassin always, Percival & Morgana at 7+; public
simultaneous votes with a 5-reject evil win, shuffled quest cards (good cannot fail), the
two-fail fourth quest at 7+, and the assassination endgame. Faction victories tally for every
winner; rage-quitting concedes for your faction.

</details>

<details>
<summary><b>Secret Hitler</b></summary>

5–8 players: 6+11 policy deck, term-limited nominations, public ballots, secret legislative
sessions, the full presidential-power track per player count (peek / investigate / special
election / executions), veto after five fascist policies, election-tracker chaos, and both
Hitler endgames. Team wins tally for every member.

</details>

<details>
<summary><b>Name Place Animal Thing</b></summary>

2–8 players. The host picks the rounds (3/5/7/10), the writing time (45–120 s) and up to four
extra categories (Food, Movie, Brand, Profession, Song) on top of Name, Place, Animal and Thing.
Each round draws a letter (never Q, X or Z, never twice in a game). Everyone writes privately —
the table only sees how many boxes each player has filled — and the first to fill every box can
shout **Stop!**, which gives everyone else five seconds. Pens down, every page goes up: tap ✗ on
anything you don't believe, and an answer vetoed by more than half of the other players scores
nothing. Answers are compared ignoring case, accents, spaces and punctuation: one nobody else
wrote scores 10, one someone else wrote too scores 5, a blank or a wrong letter scores 0. Most
points after the last round wins; level scores are a dead heat. Every phase has a clock, and the
marking closes as soon as everyone is happy.

</details>

<details>
<summary><b>Battleship</b></summary>

Classic 10×10, fleet of 5/4/3/3/2, simultaneous private placement (90 s, auto-scatter),
hit-shoots-again house rule, 45 s turns auto-fire; sunk ships are revealed, hidden ships never
leave the server.

</details>

<details>
<summary><b>Four in a Row</b></summary>

7×6 board, drop to connect four in any direction, winning line highlighted; 45 s turns
auto-drop; a full board with no line is a draw (see `isOver` in the contract).

</details>

<details>
<summary><b>Chain Reaction</b></summary>

2–8 players on a board that grows with the table (6×8 / 7×9 / 8×10). Place on an empty cell or
your own; a cell bursts at its neighbour count (corner 2, edge 3, middle 4), sending one orb to
each neighbour and converting them; bursts cascade in simultaneous waves, orbs are conserved,
and a never-settling cascade stops the moment the mover owns every orb. Knocked out when you
hold nothing after your first turn; last one standing wins. 45 s turns auto-place; leavers'
orbs are swept off the board. The client replays the recorded cascade wave by wave.

</details>

<details>
<summary><b>Ludo</b></summary>

2–4 players (two sit opposite), four tokens each, classic 52-square loop with the eight safe
squares (starts + stars). A six brings a token out and earns another roll; three sixes forfeit
the turn; captures send every token on the square home (a stack is no shelter) and earn another
roll; exact count into home, home earns another roll; first to four wins. Tokens sharing a
square are interchangeable, so a roll with only one real choice moves by itself. 30 s per
roll/choice with a sensible auto-play; leavers' tokens are swept. The client replays every roll
and move from the recorded `lastRoll` / `lastMove`.

</details>

<details>
<summary><b>Dots and Boxes</b></summary>

2–8 players. The game opens on a setup page: the host chooses how many boxes across and down
(2×2 to 12×12, with presets), everyone watching a live preview, and the host's last size is
remembered for the next page. Draw a line between neighbouring dots; the fourth side of a box
claims it and you go again; most boxes when every line is drawn wins, level scores draw. 30 s a
line with a sensible auto-line (take a free box, else hand nothing over, else hand over the
least); leavers are skipped and keep their boxes.

</details>

<details>
<summary><b>STACCS</b></summary>

The 3D matching card game (official "UH OH!" rules; "UH OH! PARTY" with two decks from 6
players). Hexagonal cube cards stack into one shared structure: same suit on a TOP, same number
on a SIDE, same letter on a FACE, and a card must match every surface it lands squarely on.
Zeros block and reverse, J/K attack (counterable, additive), Q gives, A goes again, wilds turn
the STACC (only into an open direction) and lock everything behind them, multiple numbers at
once, UH OH with catches, table edges, fewest-cards on a jam.

</details>

<details>
<summary><b>Pocket Tanks</b></summary>

2–4 players on a destructible heightmap ridge (dirt left hanging over a hole falls into it,
tanks fall with it, no fall damage). The arsenal is Pocket Tanks' original 30 — Single Shot, Big
Shot, 3 Shot, 5 Shot, Jackhammer, Heatseeker, Tracer, Pile Driver, Dirt Mover, Crazy Ivan,
Spider, Sniper Rifle, Magic Wall, Dirt Slinger, Zapper, Napalm, Hail Storm, Ground Hog, Worm,
Homing Worm, Skipper, Chain Reaction, Pineapple, Firecracker, Homing Missile, Dirtball, Tommy
Gun, Mountain Mover, Scatter Shot, Cruiser — each behaving as its official description says. A
snake draft fills each arsenal (10/7/6 by table size) with a Random pick and "pick the rest at
random"; each weapon fires once; every point of damage dealt scores (self-damage costs), highest
score after the last shot wins, level scores draw. No wind, four drives per tank.

</details>

## Credits

- Made by **Ishan Audichya** — [github.com/ishanaudichya/parlour-play](https://github.com/ishanaudichya/parlour-play).
- Lobby music: "Ghost Duet" by [Louie Zong](https://louiezong.bandcamp.com/album/ghost-songs), used with credit as he asks.
- Film music: "Funkorama" by Kevin MacLeod ([incompetech.com](https://incompetech.com)), licensed under
  [Creative Commons: By Attribution 4.0](https://creativecommons.org/licenses/by/4.0/).
- Indian Bluff and Cheat rules: [pagat.com](https://www.pagat.com/beating/doubt.html).
- Fonts from Google Fonts — each game has its own.
- Coup, UNO, Monopoly Deal, Avalon, Secret Hitler, Battleship, Pocket Tanks and other game names
  belong to their owners; this is a fan project for playing with friends.
