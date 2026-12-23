# Plan: 4th game — water taxi race (Tambang Rush)

> The plan as first agreed (2026-12-20). Changed since: no AI taxis, a Brake button, a smaller ship, villages of two decks spread over the whole river, and customers ask for a village (either tambing). The game as it is now: AGENTS.md.

Status: v3, all owner answers 2026-12-20 folded in, ready to build, nothing built. Numbers are first guesses to tune at playtest.

Decided: name **Tambang Rush** (id `tambang-rush`) · buttons **Boost + Hon** · **2 seats, extra-bench power-up to 4** · **5 villages, low titi** · **lots of rubbish** ·
score = **fare (B$)** · modes **Free for all and Teams**.

## 1. Pitch

Everyone drives a *perahu tambang* (Brunei water taxi) on the river. Customers appear at random *tambing* (jetties)
on the land side and in Kampong Ayer. Race to them, pick them up, drop each at the tambing they ask for. Most
fare money when the clock runs out wins. Crash, turn too hard, hit trash or a cruise ship's wake and your
customers go flying into the river, and anyone can fish them out and steal the fare.

- Modes (host picks while players gather, via `modes`):
  - **Free for all:** every boat for itself, highest fare wins.
  - **Teams:** Biru vs Kuning (as in Ayam Rush, join order alternates), fares pooled per team. Bumping a teammate
    still pushes the boats but never throws customers.
- 1-8 players, 3 min round, lobby is free practice (like the other games).

## 2. The field (top view, screen = whole field, like Ayam Rush)

```
 LAND (west)  |          RIVER (main channel)            |      KAMPONG AYER (east)
              |                                          |   ___      channel     ___
  shophouses  |  T                                       |  |V1 |T  <------->  T|   |
  road, palms |  T     ~ current flows top -> bottom ~    T |___|               |V4 |
  tambing (T) |  T                                       |   ___                |___|
  on the bank |         cruise ship lane (centre)        T  |V2 |T          T  ___
              |  T                                       |  |___|             |V5 |
              |  T          AI taxis, trash drift        |   ___               |___|
              |                                          T  |V3 |T
```

- **Land (west strip, ~15% of width):** a solid bank with a timber wharf edge, shophouses, road, palms. **5 tambing**
  along the bank.
- **River (middle):** open water, the main racing lane. The cruise ship uses its centre. A slow current pushes
  floating things downstream.
- **Kampong Ayer (east):** **5 village groups** (clusters of stilt houses on piles joined by *titi* walkways),
  water channels between and behind them so boats can go round. Each group has tambing on **both its west face
  (river side) and its east face (back channel)**, 2 per group, 10 tambing in total. Houses and piles are solid.
- **Low titi:** some walkways cross the channels between groups low over the water. Boats **can pass under
  slowly** (under ~2 m/s, the driver ducks): a shortcut. Faster = the canopy hits the titi: the boat stops dead
  and one passenger falls in.
- Map layout is data in `tambang-map.ts`, fixed for now (option later: shuffle which tambing are active per round).

Size guess: 80 x 45 m, boats 4.5 m long. Camera frames the four corners (long lens, as in Ayam Rush).

## 3. Controls (phone)

`controls({ sticks: ["move"], buttons: [{ id: "boost", label: "Boost" }, { id: "hon", label: "Hon" }] })`, same kit
as the other games (stick left, buttons right).

- **Stick:** direction = where the boat should head, push distance = throttle. The boat turns toward it at a limited
  rate (slower turn at high speed) with a little drift, so it feels like a boat, not a car. Stick alone is enough
  to play; the buttons are extras.
- **Boost** (1 s burst, 5 s cooldown, the button shows the cooldown in its label). Faster, but a turn or bump during
  boost throws customers more easily.
- **Hon** (horn, 3 s cooldown): AI taxis ahead (cone 12 m) slow and swerve aside; rival boats in the cone get a
  small wobble that eases their throttle for 0.5 s (no throw). Waiting customers at a tambing you hon near wave
  at you (just a cue, no lock). Everyone hears it.
- Pickup and drop-off are **automatic**: slow down (under ~1.5 m/s) next to the tambing or the swimmer for 0.4 s.
  One slow stop drops every passenger for that tambing and picks up everyone waiting there (seats allowing).
- Phone feedback: boat colour tint, note listing the next drop ("Next: V3 east, Darat 2"), seats "1/2" (or "3/4" with the extra bench), buzz on
  throw-out, a warning buzz when the turn is near the limit ("Steady!").

## 4. Rules

### Customers
- Up to `players + 2` customers waiting at once; a new one spawns at a random free tambing every 2-4 s.
- Each has a **destination tambing** shown as a floating tag (colour + short name, e.g. "V2", "Darat 4") and a line
  on the big screen from the carrier to the drop point.
- **Seats: 2 per boat** (shown as little figures on the bench). Customers can share a boat with different
  destinations; drop them in any order. A fuller boat is a bigger prize and a bigger risk.
- **Power-up "Bangku Tambahan" (extra bench):** a floating crate with a glowing ring appears on open water every
  25-35 s (one at a time). Drive through it: **4 seats for 20 s** (a second bench pops onto the boat, a timer ring on
  the phone and over the boat). When it ends, passengers 3 and 4 stay aboard until dropped, but no new pickup
  until you are under 2 again. Losing the boat's load is now the big swing.
- **Fare (the score):** set when the customer is picked up, paid on drop-off:
  `fare = B$1 + trip distance / 10 m`, rounded to B$0.50 (a short hop ~B$3, land to the far back channel ~B$8).
  A swimmer keeps the fare; whoever delivers them gets it all. Highest total wins; a tie is a shared win.
- A **full boat bonus**: dropping off while carrying 4 (extra bench) adds B$1 per passenger (rewards the risky load).
- A waiting customer gives up after 25 s (walks off), so spawns keep moving around.
- Destinations are always on the other side or another group, never the same jetty (minimum trip ~25 m).

### Losing customers (the core chaos)
Customers are **thrown into the water** (a splash, swimmers bobbing and waving) when:
1. **Collision** with another boat (player or AI) above ~3 m/s relative speed: the boat that gets hit loses
   **all** its passengers; a head-on hit throws everyone in both boats. (Teams: never from a teammate.)
2. **High-speed turn:** sideways force (speed x turn rate) above a limit for 0.3 s throws **one** passenger
   (the outermost) out of the turn; keep it up and the next goes 0.5 s later. A wobble and the warning buzz come
   first, so it can be learned. The limit drops a little per passenger aboard (a full boat corners carefully).
3. **Big trash** (log, drum) at speed: one passenger. **Cruise ship hull:** all. Crossing its **wake** fast: one.

A swimmer keeps destination and fare and drifts with the current. **Any boat can pick them up** (slow down next to
them, seats allowing), including the one that rammed. After 12 s unpicked they swim to the nearest tambing and
wait there as a normal customer.

### Hazards
- **Lots of floating rubbish** (owner's pick for the Kampong Ayer feel): 25-35 pieces on the water at once,
  drawn instanced so it stays cheap. They drift with the current and respawn upstream; thicker near the villages
  and in the back channels, where the current is slow and rubbish piles up.
  - Small (plastic bags, bottles, polystyrene boxes, nipah fronds): slows you, "prop fouled" for 1 s if you hit 3
    in a row within 2 s.
  - Clumps (a raft of rubbish and water hyacinth, 2-3 m): drive through = heavy drag (x0.4 speed) while inside.
  - Big (logs, oil drums): stop and spin; throws one passenger above ~4 m/s.
- **AI water taxis:** 3-4 neutral boats running between tambing on simple waypoint routes, at a steady speed.
  They do not dodge players much. Collisions count like player collisions. They can block a tambing for a moment.
- **Cruise ship:** a big slow ship (about 30 m) sails the centre lane every 40-60 s, alternating up and down. Before it enters:
  a red lane marker and a deep horn. Its hull is solid (big bounce + throw). It leaves a **wake** (rolling waves)
  for a few seconds: cross it slowly = fine, fast = customer thrown.
- (Option, not planned) rain like Ayam Rush: choppier water, lower turn limit.

## 5. Look

Brunei river and Kampong Ayer, same clay-diorama style as the other games (`kit/stage.ts`, sun arc over the round).
- Water: a large plane with gentle vertex waves and a tinted, glossy material; foam trails behind boats (kit
  `Particles`), splashes on throws.
- Boats: built from boxes like Ayam Rush art: long narrow hull, coloured canopy per player, outboard motor, the
  driver is the kit `buddy` (dressed: cap, sunnies). Customer = a smaller buddy sitting in the boat.
- Kampong Ayer: stilt houses from boxes (timber walls, zinc / tile roofs), piles instanced, titi walkways, potted
  plants, washing lines. Land: shophouses, a wharf, palms, lamps at dusk.
- Bake static meshes and instance repeats (lesson from Ayam Rush: draw calls).

## 6. Code plan (follows the existing games exactly)

| File | Role |
|---|---|
| `games/tambang-rush.ts` | `Game` entry: id, title, blurb, controller, `lazyHost` |
| `games/tambang-map.ts` | level as data + pure maths: land, `VILLAGES`, `TAMBING`, solids, `boatStep` (turn, drift, lateral force), `throwCheck`, `fare`, collision, spawn picking, AI routes, ship schedule |
| `games/tambang-art.ts` | models: boats, houses, piles, tambing, trash, ship, water |
| `games/tambang-host.ts` | the round: three.js scene, input, rules, HUD, sound, `finish(results)` |
| `games/index.ts` | register the game |
| `stories/tambang-rush/` | Playthrough (pickup, ram + steal, hard-turn throw, trash, ship wake, delivery, summary), plus small drills |
| `e2e/tambang-map.mjs` | no-browser check: every tambing reachable by boat, no tambing inside a solid, throw maths, destination rules |
| `AGENTS.md` | one paragraph for the game, like the others |

Dev-only `window.__lcg` hooks (`boats`, `place`, `give`, `spawnTrash`, `bench`, `ship`, `customers`, `sfx`) drive the stories.
Sounds via `kit/sfx.ts` (engine hum pitch by speed, splash, horn, ship horn, bump, cash).

## 7. Milestones

1. **Water and boats:** map data, water, land/villages as blocks, boat handling on stick. Story: drive around.
2. **Customers:** spawn, pickup, destinations, seats, fares, both modes, HUD, summary. *Playable here.*
3. **Throw-outs:** collisions, hard turns, swimmers, stealing, Boost and Hon, extra bench, low titi.
4. **Hazards:** trash, AI taxis, cruise ship + wake.
5. **Art and sound pass:** stilt houses, shophouses, boats, foam, splashes, sfx, phone feedback.
6. **Checks:** `tambang-map.mjs`, Playthrough story, AGENTS.md, then your real-phone playtest.

## 8. Questions for you

Answered 2026-12-20: Tambang Rush · all buttons (read as Boost + Hon; the stick alone still plays) · several
customers per boat (2 seats) · fare · both modes.

Second round, 2026-12-20: 2 seats with a timed power-up to 4 (the extra bench) · Hon as described · 5 villages,
low titi you can pass under slowly · ship both ways, its wake throws one passenger · lots of floating rubbish.

Nothing open. Next: build milestone 1 when you say go.
