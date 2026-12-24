# Local Co-op Games — agent instructions

Single source of truth for every AI coding agent working in this repo. Per-agent
files only point here.

## Project

A TypeScript web app hosting several local co-op games. One machine renders the
game in a browser (the host screen); players join as controllers by scanning a
QR code on their phones. Host and controllers talk directly over WebSocket.
Monorepo managed with npm workspaces. Currently only the frontend web app
exists.

## Layout

- `apps/web/` — Vite + TypeScript frontend (`src/main.ts`, `index.html`).
- `apps/web/src/net.ts` — PeerJS wrapper: `Room` (host side), `joinRoom` (phone side).
  No backend; WebRTC data channels, PeerJS server only for the handshake.
- `apps/relay/` — the fallback for phones whose network blocks a direct link (PeerJS's own TURN servers no longer exist): a Cloudflare Worker
  with one Durable Object per room code (`worker.js` documents the protocol), client in `apps/web/src/relay.ts`. The host is always on both; a phone
  tries direct for 7 s (`DIRECT_MS`), then the relay, and stays on it for reconnects. On only when the build has `VITE_RELAY` (`wss://...`; `pages.yml` takes it from the
  repository variable of that name) and never with a foreign `?peer=` (the desktop app). The first host's key owns a code for 12 h; only the
  origins in `wrangler.jsonc` may connect. No `package.json`: run it with `npx wrangler@4 dev` in that folder; `relay.yml` deploys it when it changes on `main`. Live: `local-coop-games-relay.local-coop-games-relay.workers.dev`. Check: `e2e/relay.mjs` (setup in its header).
- Feedback: `apps/web/src/feedback.ts` is the 💬 button (`feedbackButton(where)`: shared header, phone header; hidden and closed while playing) and its form: kind, then which games (at least one, or "App / other"; the list is `games`, the one you are at is ticked), then that kind's own questions (`KINDS[kind].asks`, only the first must be answered). It posts to
  `/feedback` on the relay Worker (URL from `VITE_RELAY`, also in the desktop build), which opens a PUBLIC issue in `REPO` with the secret `FEEDBACK_TOKEN` (repository secret, a fine-grained
  token for this repo with Issues: write; `relay.yml` uploads it on deploy). Strangers' text goes in a code block (no @mentions, links, HTML); never add player names or room codes. At most 50 issues a day, 10 per address.
  Whatever fails (no token, offline, limit) falls back to a filled-in GitHub page, without `labels` (GitHub answers 404 to people who may not set them). Check: `e2e/feedback.mjs` (self-contained, fake GitHub).
- `apps/web/src/games/index.ts` — the `Game` interface and registry. A game declares an
  optional `lobby` and a `play`, each a big-screen `host()` view plus a phone `controller()`
  view (own layout). Add a game: new file in `games/`, add it to `games`; the home page lists it. Keep heavy
  big-screen code (three.js…) in a separate `<game>-host.ts` loaded with `lazyHost` (`games/lazy.ts`),
  so phones, which only need the controller, do not download it (`coin-clash.ts` is the example;
  `ayam-rush.ts` and `panjat-kelapa.ts` are the others). A game may declare `modes` (e.g. free for all / teams): the host shell shows the
  picker while players gather and passes the pick to `host()` as `opts.mode`; `finish(results, title?)`
  takes an optional summary headline.
- `apps/web/src/controls.ts` — controller kit. A game's `controller` is `controls({ sticks?, buttons? })`
  (or any `(zones, link, me) => Cleanup` filling the phone's `left`/`mid`/`right` zones). Placement is
  fixed by rule: one stick → left; stick + buttons → buttons right; two sticks → left/right, buttons
  middle; buttons only → right. Rule for every game: left stick = movement, right stick = aiming
  (`sticks: ["move", "aim"]`, only if the game aims). The host's `onInput` gets `{ [id]: {x,y} | boolean }` (null = dropped).
  The host talks back with `room.send(player, Feedback)`: `{ label: { id: "Throw" }, flash: id, note, tint: "#rrggbb", buzz: ms }`
  (all optional; text only, a bad colour is ignored; vibration works on Android only). `feedback(zones, btns)` is that part alone, for a
  game's own controller (Panjat Kelapa's limb pads). Check: `e2e/controls.mjs` (dev server only).
- Sound: `kit/sfx.ts`, synthesised with Web Audio (no files): `sfx.play(name, { pitch, vol })`, `sfx.rain(level)`; at most 12 at once,
  each name at most every 80 ms. `sfx.log` records what played (also when muted), for tests. The mute switch is in the header on the big
  screen (`lcg-mute`).
- The session flow is shared, not per game: `Room` (net.ts) owns names, ready, the 5 s
  countdown and the phase (`lobby → countdown → playing → ended`); `host.ts` is the big-screen
  shell (QR panel, roster, countdown, summary), `phone.ts` the phone shell (name, Ready/Unready
  in the header; once ready the lobby controller stays playable, owner's choice 2026-12-24, and it is kept, not rebuilt, into the round so a held thumb goes on working).
  The controller is always landscape: a portrait phone draws it a quarter turned (`#app.play` in `style.css`; size things with `--h`, 1% of its height, never `vh`), and
  finger movements go through `unturn` (`controls.ts`). Android also goes full screen and locks landscape on the first tap. No zoom on the phone pages (`.nozoom`, `noZoom` in `main.ts`:
  iPhones ignore the viewport tag). Check: `e2e/phone.mjs` (Android and iPhone browsers, no 3D page).
  A game only fills the stage: `play.host` builds the round from `room.players` with
  `inRound` and calls `finish(results)` once. Phone names are untrusted: use `textContent`.
- `apps/desktop/` — offline desktop app (Electron), no internet needed. `server.mjs` serves the built web app and the controllers' relay (the protocol of
  `apps/relay/worker.js`, in memory) on ONE port (8787, or any free one if taken). No PeerJS or WebRTC there: hotspots and OS privacy settings block its UDP, so
  a phone that opens the page can play. The server marks the page (`<meta name="lcg-lan">`, `onLan` in `relay.ts`), whatever address it was opened with. The window is on
  `localhost`; `host.ts` asks `/lan.json` (this computer only) every 3 s for the addresses phones can use, best first (`rank`: this computer's own hotspot, an iPhone
  hotspot, LAN, then VMs/VPNs), so the QR code follows a network change; a button tries the next address, and a help line (mobile data, firewall) stays until a phone has
  opened the page. `LCG_HOST_IP` forces an address. Phones must be on the same WiFi or hotspot and the OS firewall must allow the app. Phones load plain `http` there, so no
  in-page camera scan or PWA install (the phone's own camera app opens the QR link). `npm run serve -w @local-coop-games/desktop`
  runs the same server without a window (after `npm run build`). Release: push a `v*` tag and
  `.github/workflows/desktop.yml` attaches AppImage / portable exe / dmg to a GitHub release (unsigned; the dmg is ad hoc signed so macOS says "unidentified developer" not "damaged": right-click → Open).
  Check: `e2e/desktop.mjs`; also `join.mjs` and `session.mjs` with `APP=http://localhost:8787/`.
- Look: one shared header (`.topbar` in `index.html`, driven by `main.ts`) on every page except the phone controller:
  brand, "All games", "Join with phone", GitHub link, feedback, theme switch; a game puts its title in `.crumb` and Stop in `.slot`.
  During a round the header is hidden and the game fills the page: only the timer (`.clock`, in `.slot`) floats at the top centre, and Stop and sound show for
  2.5 s when the mouse moves (`awake`, `host.ts`). A HUD must keep clear of the top centre.
  Every game calls `seeThrough` (`kit/hud.ts`) each frame: a panel (and the timer) with a player behind it fades to 22% (`.behind`).
  Themes: `theme.ts` + CSS variables (`:root[data-theme="light"]`), dark default, saved as `lcg-theme`. Style: chunky
  "toy block" buttons (hard under-shadow) on a faceted low-poly backdrop. 3D games: smooth-shaded low poly with gradient
  colour; the old kampong models come from Blender (see below), repeats are instanced, and the look recolours on the `themechange` event. Light it like a real scene: ACES tone
  mapping, image-based light (RoomEnvironment), soft shadows, a little bloom. Vertex colours are sRGB: convert them.
- Theme for every game (a game may override it): Brunei kampong, in the spirit of Upin & Ipin. Wooden stilt-style houses
  with tiled roofs, a garage, a balai (open hut), palms, warm lamps and fireflies at night.
- Coin Clash (`games/coin-clash*.ts`): a river course (Kampong Ayer), 30x22, built from the prototype kit (`src/kit`). Everything worth having stands on a platform
  over a knee-deep river (bed y 0, water 0.3, grass banks round it); there are no ground coins. A fall is a splash (no daze): wade at half speed
  (`WADE`) to one of seven 0.8 decks with stairs (`rec`: each HOME, JETTY_M, JETTY_B, and JETTY_F), out of the water you jump 1.32 (`WATER_JUMP`:
  a 0.8 deck, never a 1.6 top). `coin-clash-map.ts` is the level as data plus pure maths (`BLOCKS` with ids, `piece(id)`, `SPOTS`, `GATES`, `PLATES`,
  `HOMES`, `solids(gates)`, `floorAt`, `walls`, `hides`, `ballSlip`, and the obstacle functions of round time): the west half is mirrored to the east
  (`_W`/`_E`), the centre is shared. Three ways to the crown (a round summit at the back, with a hub and a turning sweeper): the long easy edge road
  (HOME, punch-wall ledge, towers 2.4/3.2/4.0, then the 9 m team BRIDGE that runs while its PLATE is down), the short hard balance beam (0.3 wide, 5.6 m,
  between two posts, then a 1.46 m jump), and the middle Wipeout course (two giant takraw balls, the hammer bridge, the balai). Camera rules the layout
  follows: precision along x, tall pieces at the back, depth jumps 1.5 m or less. Coins: 27 spots by id, value 2/5/10 by height and risk, every one
  comes back after 6/10/15 s (a ghost ring for the last 2 s; not while someone stands within 1 m); the round always runs the full 120 s (day, then
  sunset at 80 s and night); pickup tests the path walked since the last frame. Jumps: 0.12 s buffer, 0.10 s coyote time; you are dazed (1.2 s) only
  by a drop of 2.4 m or more onto a deck, measured from the floor you left; the shared camera shakes only for that and for obstacle hits. Teams
  are Biru (blue) vs Kuning (yellow), team 0 west, team 1 east; seats alternate sides in both modes. A plate is down under a rock or under feet (anyone's
  in free for all, only its own side's team in teams); the bridge extends in 1 s, and after release blinks and ticks 1.5 s, then retracts 2 s from the crown
  end. 1 vs 1: the one button is context (the phone relabels it): Push, or Grab when a free rock is within 0.9 m in front, or Throw/Drop (stick past
  0.35 / not) while carrying; carrying is x0.7 speed, jump 7, no push; a rock snaps onto a plate within 0.6 m, drops when you are shoved, hit or dazed, and
  goes home to its pile after 8 s anywhere else. Obstacles are hit volumes (`Knock` through the push's knock fields, 0.6 s cooldown, a note and buzz on the
  phone, red/white and glowing at night): sweeper (day 4.5 s a turn, 3.6 s after sunset (80 s) with a whistle and a note; hit when feet are between 1.65 and
  3.75, so a jump clears it), two hammers (3.2 s, a quarter apart, knock sideways into the river), eight punch pistons (3 s cycle, 0.45 s offset wave,
  0.6 s red-lamp wind-up), and takraw balls (you stand only within 0.6 m of the top; else you slip off). Push lands only in front and never on a teammate (as
  before: a hit knocks them ~3.7 m and you ~0.8 m back, a miss lunges you ~1.2 m). Physics steps in 0.02 s substeps (frames up to 0.25 s), and obstacle hits
  are tested per step on the obstacle clock. Dev-only `window.__lcg` hooks (`ids`, `pos`, `teleport`, `coins`, `gates`, `wet`, `rocks`, `label`,
  `face`, `clock(t|null)` to freeze the obstacles, `warp`...) drive the `Playthrough` and `OneVsOne` stories, whose waits fail only after both their
  timeout and 120 frames (software GL can stall the page). Check: `e2e/coin-map.mjs` (jump simulation from the shared constants: every piece reachable
  with the bridges in and out, the crown without the beams or without the hammer bridge, bridge span >= 7 m, a wade of at most 10.5 m, every coin on its piece,
  where each obstacle can reach, and that the punch, hammer and sweeper runs have windows); run it with `node --experimental-strip-types` on Node < 22.18.
- Ayam Rush (`games/ayam*.ts`, id `ayam-rush`; was Kampong Clash, whose coin gameplay and Blender-model code were removed 2026-12-18, see git history): a team chicken-catching game on a kampong street, 54x40, made for 4 vs 4, Biru (blue, conical terendak hat) vs Kuning (yellow, songkok); red is kept for hazards. The camera is the only boundary (owner's choice, 2026-12-23): it frames the four corners of that rectangle, the yards (FOV 30, `TILT` 0.66, low enough to see walls), and whatever else the screen shows is in play too, about 38 m either side at the far edge. The host works that out from the real screen after every resize (`view`: a trapezoid; `edge(z)`, `keepIn`). There is no fence round it, only a few loose lengths (`FENCES`, solid); everything that grows past the yards (`WILD`) is solid, spaced to run between, and mirrored left to right as the view is. Two neighbours either side of a road along z: team 0 west, team 1 east (join order alternates; the smaller team carries at full speed, "Underdog"), the east side is the west turned half way round, and so is everything random: `makeField` and `henSpawns` mirror the west half (`e2e/ayam-map.mjs` checks it). Each side has a house in the same solid block (Biru: concrete below, timber above, tile roof; Kuning: all timber on stilts, zinc roof; `HOUSE_SCALE` 0.8), a coop, a parked car, a kapcai, a roadside stall, a well, a balai (open hut: posts solid, walk under the roof, which fades), a clothesline, seven coconut palms, rambutan/banana/papaya plants and crates/barrels/jars/bushes, all solid; the vegetable plot is only to look at. The two coops (`PENS`) stand back to back across the middle of the road, gates away from it, each toward its own yard: a raider has to go round. Teams start in front of their own gate. Electricity poles stand along the west edge of the road and telephone poles along the east (`POLE_X`, `POLE_Z`, solid), with sagging wires, a transformer, a drop to each house, street lamps, and mynahs that fly up at a horn or thunder. `ayam-map.ts` is the level as data plus pure maths (`BOXES`, `DISCS`, `PENS`, `spawn`, `walls`, `makeField(seed)`, `henSpawns`, `penSlot`, `dodgeChance`, `soak`, `grip`, `rockAt`, `carHits`); `ayam-art.ts` the models: `street()` builds the whole static set (about 1 s, so it is built once per page and moved from the lobby to each round), coloured per vertex and `bake`d to one mesh per material; the ground is one painted canvas (`YARDS` and `PATHS` say where the grass is worn to sand), plants are instanced and sway in the wind, `lamps` light windows and bulbs at dusk and in rain, chickens are drawn instanced by `flock` (one mesh per body part). Mix whites and greys warm: the sky fills shade with blue. It exports its tools and paints for Panjat Kelapa and Tambang Rush; `ayam-host.ts` the round. Rules: nineteen loose chickens (`HENS_A_SIDE` 9 and one between the car lanes; they flee at 4.8 m/s at most, react a little late; players run 6.6); at 70% of the round (`GOLD_AT`) three golden chickens land along the middle of the road (`GOLDEN_Z`): 3 points each (`GOLD`; a flush takes them off again), up to 6 m/s, warier, never walk into a coop by themselves; every jump that is foreseen to land on one plays the golden catch (`show`): time runs at 0.25 (0.08 during the 2 s look at the catch), the round clock waits, the camera goes in on the jumper and back, nobody can jump, be knocked down or be run over until a second after; stick + one button whose meaning comes from context (the phone relabels it): Pounce, a flying belly-flop that keeps your run (`max(5.2, speed + 0.6)` m/s, follows the stick). Hold the button to aim (you run at `AIM` 0.9 speed; dots show the arc and a ring shows where the hands will land), let go to jump; a tap jumps at once. `leap` picks the jump: full length (~4 m), or 0.75/0.5/0.25 of it if that is what lands on someone (first a rival carrying a chicken, then a loose chicken, then a settled one in their coop, then any rival); the ring turns white when it will hit (`foresee`, `SURE` 1.1 m), and a chicken the hands will reach bolts straight on (`bolt`), so a white ring is a catch unless it dodges. What the hands land on (a loose chicken or a player within `CATCH` 1.3 m of a point 0.95 m ahead; a settled chicken within `HAND` 0.8 m) is decided at touch-down: a rival carrying a chicken is knocked over (`knock`: flies ~4 m, down 1 s, the chicken flies loose for a 0.5 s scramble; nobody can knock them down again until `SAFE` 1.5 s after they get up, their ring flickers); a settled chicken (4 s, it sits down) in the rival coop is flushed out over the gate, one point off their score; else a loose chicken is caught; else any rival, then any teammate (owner's choice: everyone can be hit), is knocked over; else a belly-flop (flat 0.95 s). Crates and barrels (`PROPS`, seven a side) can be carried and thrown: beside one, facing it, the button says Grab (a white ring shows which); hold to aim, let go to throw it ~7 m (`lob`, `flyProp`). It knocks over the first player it hits, stuns chickens, bounces off trunks, poles and houses, then stays where it lands, solid (its `DISCS` entry moves; `resetProps` puts them home each round), so players can build barriers; it bounces out of a coop, and a car knocks it off the road. A chicken dodges at most once per dive, rolled at takeoff (`dodgeChance`: none under 1.6 m, up to 0.3; golden none under 1.1 m, up to 0.85), after a 0.15 s crouch-and-flap tell, away from the dive line, then is flustered 1.4 s. Carry it (slower, with a pulsing team ring: the tackle target) into a coop: only a coop's own team can put a chicken in it: carried, thrown (the button throws while you carry) or chased in; a loose chicken never strolls in, a rival who walks in keeps theirs, and one a rival drops or throws in flaps out again over the side fence (owner's choice, issue #1). Defending: within `GUARD` 2.5 m of your own coop, with free hands and a raider within `SWEEP` 2.6 m, the button says Sweep: a broom (penyapu lidi) sends every raider in reach flying back to their own yard (`swept`, 1.1 s, then 0.7 s down), also one who is flat, just up or in mid-jump; 1 s between sweeps; penned chickens roost on a 4x5 grid, the score floats over each coop. Round ends at 0:00 (4 min); when none is loose the clock keeps running until the golden chickens land ("Raid their coop!"); after that it drops to 15 s ("Last call!") so a raid can still turn it; the bigger coop wins. Hazards: cars every 2-4 s in two lanes (a red warning and a horn where one enters; a hit flings you, drops the chicken, stuns chickens); coconuts (bump a trunk, a red mark swells, the coconut bonks a player or stuns a chicken); weather: the ground starts dry; showers (round: 29-55 s and 96-118 s, both by day; lobby: every 50 s) bring rain streaks, a dark tint, thunder and lightning, and fill random low spots with puddles (x0.72 speed); when the rain stops each puddle soaks away into as much mud (x0.45, slides, short dive), which stays (`soak` in the map; mud under a puddle is still mud); boulders (pale rim; run into one at speed or land on it: you fall and drop what you carry), pebbles are decoration. Only cars, boulders and lightning shake the shared camera. Name tags show at the start and after getting up; outlines show players through roofs and palms. Sound for every event (`kit/sfx.ts`); phones get the button label, team tint, and a note and buzz for big moments. The HUD shows team totals only, a pill each side of the clock so it covers neither yard more (`.hud.duel`; per-player catches are in the summary). Dev-only `window.__lcg` hooks (`park`, `give`, `pounce`, `spawnCar`, `bump`, `rain(on|null)`, `pen`, `props`, `placeProp`, `warp`, `calls`, `mem`, `sfx`...) drive `stories/ayam-rush` (Playthrough, Aim, Props, Defend, PounceDrill, LastCall, Golden) and `e2e/flow.mjs`.
- Panjat Kelapa (`games/panjat*.ts`, id `panjat-kelapa`): co-op coconut-palm climbing; every phone drives one or more limbs of a climber
  (left/right hand, left/right foot). Modes "One climber" and "Race" (two palms, the screen split in two with the stage's
  `views(2)`; five or more players in One climber race too). Roles (`assign`, by `Player.index`): 1 player = all four limbs (four pads),
  2 = hands | feet, 3 = left hand | right hand | feet, 4 = one
  each, extras (9+) cheer; a dropped phone's limbs go to the connected teammates, and back when it returns. Phone: press = the limb lets go,
  drag = where it reaches (0.35 deck heights = a full reach, `DRAG`), lift = it grabs; it sends `{ [limb]: {x,y} | false }`. There is no jump
  (owner's choice, 2026-12-23: too hard). `panjat-map.ts` is the rules as data and pure maths (tree 12 m, a hand at 11.6 = top, rope rings at
  0/3/6/9; balance drains by how many and which limbs are off, at 0 the climber slides to the highest ring below it, on its own side; letting go
  onto no grip snaps back). Trunk space: x runs round the trunk (`R0`, `GIRTH`) and limbs reach relative to the body's middle (`mid`), so
  dragging limbs sideways in turn takes the climber round the tree, and the camera follows (dragging the big screen with a mouse looks round too, and eases back).
  Obstacles are short: the first 3 m are clean, moss (3.6-4.4, 9.4-10.2 m) grips only on its notch, kerengga nests (8-8.7, 10.4-11.1 m) sting (snap back,
  1.2 s stunned), the zinc guard (6.45-6.85 m) slips feet, which step over it; moss and nests leave one side free (`inArc`). Coins: twelve a round, random
  (`coins`), the same on both palms; any limb that grabs within `TAKE` takes it. One climber: reach the top, coins are counted; race: the first at the top ends it and
  gets `TOP_POINTS` (5), most points win, then height. `trunk()` is the palm's curve: it leans, and bends more the higher the climber is (`LEAN`, `SAG`).
  `panjat-art.ts` the models: `palms()` (skinned trunk on 25 bones, a damped spring, instanced fronds; `at`/`turn` put things on the bent trunk, `kick` shoves it; fronds lift
  off the climber's side near the top) and `kampong()` (built once per page, seen from every side: roped ring with an instanced crowd that `cheer`s, rebana drummers, stalls, homes, padi, river
  and Kampong Ayer, road, kites, hens, fireflies), from Ayam Rush's and Tambang Rush's tools; `coarse` thins figures seen from afar. `panjat-host.ts` draws the climbers
  (elbows and knees bend to their holds (`bend`, two-bone; a limb stretches past its length); a ball in the colour of whoever drives
  each limb, drawn over everything, and a halo where a free limb would grab; Biru's terendak hangs on its back; a HUD per climber), 180 s
  round; the lobby is practice. Dev-only `window.__lcg` hooks (`climbers`, `roles`, `views`, `place`, `pose`, `round`, `coins`, `warp`, `events`,
  `calls`, `sfx`) drive `stories/panjat-kelapa` (Playthrough, Pads, Race, RaceDuo, Solo, Lobby). Check: `e2e/panjat-map.mjs`.
- Tambang Rush (`games/tambang*.ts`, id `tambang-rush`, first plan in `PLAN-tambang-rush.md`): water taxis on a Brunei river, 100 m wide at the near edge, 80 deep, modes Free for all
  and Teams (Biru/Kuning by join order, fares pooled, a teammate's bump throws nobody). The river fills the screen: the camera backs off until the width fits and leans (`TILTS`) until the depth does,
  and the far bank slants (`bankX(z)`: mangrove) along the edge of the view. Town wharf with 2 tambing on the west (`LAND_X`); five Kampong Ayer villages (`VILLAGES`) spread over the rest, each two decks 9 m apart
  joined by a low titi, one building a deck, a tambing on each deck's open side; a few moored boats (`MOORED`) are solid. Under a titi you pass below 3.5 m/s (faster: bonk, one passenger out).
  A customer asks for a place (`PLACES`: the villages, then Darat, the town), not for one tambing: either of its two will do. Each place has a colour and a mark (▲ ■ ● ◆ ★ ♥), and labels differ by shape, never only by colour:
  a signboard over the roofs = a place's name; the mark alone = whose jetty; a white speech bubble = where a customer wants to go, and the fare; a pill with an arrow over a boat = its passengers' stops, ringed at both berths. Keep to that.
  Stick = heading (direction) and throttle (length), the boat turns at a limited rate with drift; Boost (1 s, 5 s cooldown), Brake (held: full speed to a stop in about 4 m, and it holds against the current), Hon (3 s: rivals
  ahead ease off, customers wave). Stop (under 1.5 m/s for 0.4 s) beside a tambing to drop off and pick up; 2 seats, the floating extra-bench crate
  gives 4 for 20 s. Fare = B$1 + trip m / 12.5 in half dollars, +B$1 each when dropped from a full 4; the biggest total wins (3 min). Passengers go
  overboard on a hard bump (all of the boat that got hit; both in a head-on), a log or drum at speed, a
  titi, the ship's hull (all) or its wake crossed fast (one); swimmers drift, any slow boat picks them up, after 12 s they swim to a tambing.
  60 pieces of rubbish drift down and pile up by the villages (small: three in 2 s foul the propeller; clumps drag; logs and drums spin you). No AI taxis (removed 2026-12-23, owner's choice);
  a small cruise ship (20 m) alternates up and down the lane by the town every 40-60 s after a red warning and a horn.
  `tambang-map.ts` is the rules as data and pure maths (`TAMBING`, `TITI`, `push`, `steer`, `hullWalls`, `fare`,
  `destination`, ship and wake), `tambang-art.ts` the models, made with Ayam Rush's exported tools and paints: `scenery()` builds the whole set once per page (mosque, shophouses,
  promenade, `village()`, mangrove with bekantan, traffic, walkers) and `update`s it; `water()` is one shader (silt along the banks, foam lapping at `shore()`,
  wakes from a coarse foam grid: call `foam(x, z, r, k)`; the ship's wake is stamped exactly where `inWake` bites). People are drawn at `TALL` 1.3 because the river is so wide; `tambang-host.ts` the round. Phone notes are short
  events ("→ ◆ Tamoi", "+B$4.50", "Overboard!"). Dev-only `window.__lcg` hooks (`boat`, `place`, `spawnAt(tambing, place)`, `give`, `custs`, `quiet`, `addJunk`,
  `ship`, `bench`, `warp`...) drive `stories/tambang-rush` (Round, Teams, Lobby, Playthrough). Check: `e2e/tambang-map.mjs` (villages spread out, every berth reachable,
  destinations, fares, handling and braking, walls). `kit/tag.ts` has the floating labels: `tag` (a name or score, also Ayam Rush) and `card` (any drawing).
- Kikik (`games/kikik*.ts`, id `kikik`): kite fighting (the Brunei word for a kite; the diamond shape is ours, not checked against a real kikik). Modes Free for all and Teams (Biru/Kuning by join order; team-mates' strings
  pass each other, kite and string in the team's colour, its heart and tail in the player's). 180 s, most cuts wins; a cut flier is down 5 s, then up again on a new string that is untouchable for 2.5 s (owner's choice, 2026-12-24).
  Stick walks, Pull in / Let out work the string (9-28 m); the kite has NO steering: string length picks its height, and three wind layers (`LAYERS`, each its own direction and speed, always apart from its neighbours', gliding to a new
  one every 14-26 s) push it sideways. Two bamboo masts carry a flag and a sign (arrow: up = away from us; m/s) at each layer's real height. `kikik-map.ts` is the whole simulation, pure (`step`, `Flier`, `Touch`, `crossing`, `pitch`, `think`):
  strings touch where they cross on the screen (seen from `eye`) AND are within `CATCH` 2.5 m in depth; else one passes over the other (`misses`, an open ring that shrinks as they get nearer; the nearer string is drawn on top). A kite left alone sinks where the wind is under `HOLD` 7 m/s (`sink`, the weaker the faster) until it lands (down 5 s, nobody's point); walking or working the string lifts it (owner's choices, 2026-12-24). A string's thickness is kept per metre from the kite (`thick`); at a touch both lose `WEAR * (REST + speed of both strings through it)`, less for a string that runs, so the one
  that runs spreads its wear and the one that stands still is sawn through in one place. A lone player gets a "Village kid" (`think`). One fixed camera (`CAM`), low behind the fliers; every wind blows away from it, and the check proves each
  kite stays on a 16:9 screen, so re-run it after changing FIELD, MAX or CAM. The set is Panjat Kelapa's `kampong(scene, "field")`: no near crowd, bunting, tall palms or birds under the strings. `kikik-art.ts`: `kite`, `twine` (a ribbon as thick
  and as red as its wear), `mast`, `wisps`. Dev-only `window.__lcg` hooks (`flier`, `place`, `len`, `thin`, `safe`, `wind`, `sink`, `touches`, `misses`, `warp`...) drive `stories/kikik` (Round, Teams, Solo, Lobby, Crossed, Playthrough). Check: `e2e/kikik-map.mjs`.
- Models (`tools/blender/`): Python that runs inside Blender (MCP `execute_blender_code`, or `blender -b -P`):
  `exec(open("tools/blender/build_all.py").read())` rebuilds and exports every `.glb`. `lib.py` is the builder (1 unit = 1 m, front = -Y,
  one mesh per model, a shared vertical gradient palette atlas `palette.png` where each colour is a dark->light band picked by UV, bevel 0.03
  only on pieces thicker than 9 cm, smooth shading + weighted normals, a separate "glow" material that the host lights at night);
  `houses.py` (rumah, bangsal, pondok, Kampong Ayer houses, titi walkway), `props.py` (perahu, pickup, crate, tower, baskets, jars, fence,
  lamp post), `nature.py` (palm, banana, fern, hibiscus bush). Rule: render front, 3/4 and top views and look before exporting. Models and
  no game uses these models now (Ayam Rush builds its own from boxes). The game draws foliage
  double sided (`atlasDS`); the atlas has no mipmaps (8 px bands would bleed). three 0.187 has no PCFSoftShadowMap (it falls back to PCF).
- Routes are hash-based (`#/`, `#/host/<game>`, `#/play/<code>`, `#/join[/scan]`) so any
  static host works. `join.ts` is the phone's front door (name, in-page camera scan with
  `jsqr`, room-code entry). A scanned QR code is untrusted: `parseJoin` takes only the room
  code and peer server from it and never follows its origin. The phone learns which game a
  room is from the host's welcome message, not from the URL.
- PWA: `public/manifest.webmanifest` (start page `#/join`), icons, `public/sw.js` (network
  first, cache fallback: never serves a stale app online, opens offline). The name is kept in
  `localStorage` (`lcg-name`).
- Gotcha: never write `el.onkeydown = e => cond && act()`. It returns `false` and cancels the
  key press (it once made the name field untypeable). Use `addEventListener`. Peer server: `?peer=host:port/path` or `VITE_PEER_SERVER`; default is the
  PeerJS cloud. A custom server also drops STUN (LAN-only, works offline).
- Checks (Playwright; header of each lists setup): `e2e/join.mjs` (join, move, drop),
  `e2e/session.mjs` (rejoin keeps seat, host reload keeps code and positions, new session),
  `e2e/flow.mjs` (Ayam Rush: names, ready, cancel, countdown, pounce, coop, summary, time limit, play again; dev server only),
  `e2e/ayam-map.mjs` (Ayam Rush level data), `e2e/tambang-map.mjs` (Tambang Rush map and handling), `e2e/coin-map.mjs` (Coin Clash level data) `e2e/panjat-map.mjs` (Panjat Kelapa rules,
  roles and reachability) and `e2e/kikik-map.mjs` (Kikik physics, cutting and balance); no browser, Node 22.18+ (or `--experimental-strip-types`),
  `e2e/controls.mjs` (stick/button placement and input), `e2e/scan.mjs` (typing, saved name, fake-camera scan, scan again after a session, manifest,
  offline reload). Run from the repo root with `npm i --no-save playwright` done.
  Screenshots matter: layout bugs do not fail these, so look at `flow.mjs`'s output.
- Storybook (ONE server for all games; the way the owner reviews, and how the agent tests): `apps/web/.storybook/` + `apps/web/stories/`.
  `npm run storybook -w @local-coop-games/web` (port 6006, loopback) loads every `stories/**/*.stories.ts`: each game's folder plus the shared kit. `stories/harness.ts` `scene(game, { players, mode, phase })` is the wrapper every game's stories use:
  the game's real big-screen view on a real `Room` (no network, seats are `addBot()` players) plus one phone per player running the
  game's real controller; its `Pad` driver (`stick`, `rest`, `tap`, and `limb`/`letgo` for limb pads, each its own finger) sends scripted pointer events through the same path as a phone
  (controller -> link -> `room.onInput`). Click a phone to give it WASD (`data-keys` in `controls.ts`); drag sticks with the mouse.
  Each game has a `Playthrough` story: ONE long `play` run (walk, jump, collect, push, clock out, summary) that is the end-to-end
  test and shows in the Interactions panel. A new game gets a `stories/<game>/` folder and nothing else: no script, port or tunnel host. `e2e/stories.mjs` runs every story headless and screenshots it (`SB=http://127.0.0.1:6006 node apps/web/e2e/stories.mjs [id]`).
  Public URL: `https://local-coop-games-storybook.lordsayur.fyi` (needs its own `cloudflared tunnel route dns` once, ingress to `http://localhost:6006`; the old `coin-clash-storybook` host is retired). The tunnel passes Storybook's server channel (`/storybook-server-channel`) through on purpose (owner's choice, 2026-12-17): it can write files in the project and has no auth, so the public URL is a write hole; keep the URL private and never bind Storybook to 0.0.0.0.
- Home-page previews: each card on the home page shows a short GIF of its game (`apps/web/public/previews/<game-id>.gif`, 480 px, 10 fps, ~1-2 MB; the card's `<img>` is in `main.ts`, hidden under reduced motion).
  `node apps/web/e2e/previews.mjs [game-id]` makes them (Storybook up, ffmpeg installed: the devcontainer has both; `?full` on a story URL = full quality, no lite probe):
  software GL draws ~3 fps, so the page's `performance.now` and `requestAnimationFrame` are faked and every GIF frame is ONE 100 ms game frame, screenshotted. Each game has a driver in `GAMES` (what the bots do per frame,
  through the same pads and `window.__lcg` hooks the stories use; a little staging at t=0, e.g. Ayam Rush puts a chicken 1.2 m ahead of each player). Rule: when a game's look changes in a way a visitor would notice (map, art, HUD,
  camera, theme), re-run it for that game, look at the GIF and commit it with the change. A new game: a story with no `play` (or one that finishes before filming starts) and a `GAMES` entry. `SECS=3 LOG="<js expr>" KEEP=1` help when tuning a driver.
- Prototype kit (`apps/web/src/kit/`, reusable by every game; replaces Blender for new work): stylized clay-diorama pieces with kampong touches (grass-capped earth blocks with stones in the sides, chunky planks, faceted rocks, clay-tile roofs, a coconut palm as `tree`) modelled in
  Sculta (MCP `eval`/`export`, which can only write under `tools/sculta/`; source `tools/sculta/kit.pipe`, 1 unit = 1 m, Z up, base on z=0).
  `kit.glb` -> `loadKit().make(name)`, 17 pieces (plus `buddy.ts`, the player figure for every game: a slim, tall young Malay man, 1.75 m and seven heads high (owner's choice: never chibi), in a t-shirt, shorts and selipar, lofted (`loft`) with real folds, face, hair and hands; shoulders, elbows, hips, knees and the waist (`chest`) are pivots, `gait` bends the joints for a walk, `sit` seats it, a game's hat goes in `chest`; one vertex-coloured mesh per part, geometry cached per outfit; each game dresses it with a `Look`: Coin Clash a striped tee, cap and shorts rolled up to wade, Ayam Rush a towel round the neck and three-quarter shorts, Panjat Kelapa a rope across the chest and a parang at the hip; story "Kit/Figures") listed in `KIT` (`kit/index.ts`): pickups coin, gem; climbing block, pad, stairs, ramp, beam, bridge, tower;
  props crate, barrel, fence, lantern (its "glow" material is emissive), flag (its "cloth" material is cream so a game can tint it), bush, tree, rock.
  Material names the game uses: "dirt"/"stone" (Coin Clash builds each tower as one rounded earth column with instanced stones, topped by a kit block), "cloth" (tinted: plates, the glowing vault bridge). Colours in `kit.pipe` are final. Exports Y-up; the `Check` story asserts each piece's height and lowest point.
  `stage.ts` is the shared lit scene (Neutral tone mapping, three's physical `Sky` with clouds plus an additive layer for the twilight afterglow, the moonlit night, stars and moon; the sky is captured into a small cube every 0.5 s (1.2 s in lite) and the environment light blends from the previous capture to the newest every frame (every 0.4 s in lite), so it never steps; the sun runs a real arc, its colour and strength from air-mass extinction, and the full moon rises opposite it; one soft-shadow light follows whichever is up; exposure adapts to the light on the ground; a night pass shifts moonlit colour toward blue (Purkinje, partial: grass stays green); GTAO, bloom; call `hour(0-24)` every frame for smooth motion (every round uses `roundHour(u, start)`: day until 60%, sunset, full night from 75%; a scene must have lamps or a `fill` light for it: `GLOW`, `pool` and `lamps` in `ayam-art.ts`), `dark()` for lamps, `night(on)` jumps; `ground` can be moved; `views(n)` splits the screen into n views side by side (a camera and an effect chain each, the sun's shadow drawn once a frame) and returns the cameras, `camera` is the first); `shadowReach(m)` is how far from the centre shadows fall (20 m by default: a bigger field must raise it). Adaptive quality: from 1 s to 3 s the stage takes the median frame time; over 1/30 s it goes lite for good (`quality.lite` in `kit/index.ts`: no AO or bloom, no sheen on materials made after (changing built ones recompiles every shader: a multi-second freeze), 1024 shadows, fewer environment bakes), which is what headless Storybook runs get. `loadKit().many(name, matrices)` draws repeats instanced (fences, trees, lanterns). Kit pieces load as clay PBR (`clay()`, `tone()` in `kit/index.ts`: matte, sheen, a world-space thumb-pressed bump);  `particles.ts`
  the shared effects (`new Particles(scene).burst(at, colour, { n, speed, up, life })`, call `update(dt)`). Stories: `stories/shared/` (in every
  game's Storybook, "Kit/Prototype objects": Day, Night, Check). Add a piece: model it in `kit.pipe`, export the scene to `kit.glb`, add its name to `KIT`.
- Add shared code later as `packages/*` and register it in the root
  `package.json` `workspaces` array. Nothing exists there yet.

## Commands

Run everything inside the devcontainer. Never install dependencies on the host.

- `npm run dev` — Vite dev server on `0.0.0.0:5173`.
- `npm run build` — typecheck and production build.
- `npm run typecheck` — typecheck all workspaces.

Prefix build and test commands with `headroom` or `snip` (see the token protocol
below).

## Exposing the dev server (Cloudflare Tunnel)

Do not publish host ports. Inside the devcontainer (state persists in the
`local-coop-games-cloudflared` volume; the tunnel auto-starts after rebuilds
once `~/.cloudflared/config.yml` exists). Reference: `felip-family`.

Setup is done (tunnel `local-coop-games`, id `991f3e4f-cb2b-4917-bf85-df75887b0314`;
DNS CNAME created; credentials and `config.yml` seeded into the volume). After a
rebuild the tunnel auto-starts; just run `npm run dev`. Only a deleted volume
needs redoing: `cloudflared tunnel create local-coop-games`, then
`cloudflared tunnel route dns -f <id> local-coop-games.lordsayur.fyi` (use the
ID, not the name, or a stale default `config.yml` hijacks the route), and a
`config.yml` with ingress `local-coop-games.lordsayur.fyi` -> `http://localhost:5173`.

Public URL: `https://local-coop-games.lordsayur.fyi`. Storybook has one host (see Storybook above). A new tunnel host needs `cloudflared tunnel route dns -f <id> <host>` run on the HOST (the container has no `cert.pem`), then restart the tunnel in the container (`pkill -x cloudflared`, not `pkill -f`: that matches the shell running it). Do not use routeup: its
relay is blocked on this network.

Gotcha: Cloudflare caches `*.css` and other static extensions for 4 hours whatever Vite
sends, so a browser can run a stale stylesheet against fresh JS (symptoms: layout half
updated, panels hidden). `vite.config.ts` forces `Cache-Control: no-store` in dev to stop it.
If the page looks wrong after a change, hard-reload once (Cmd+Shift+R) before debugging.

## Conventions

- TypeScript `strict`. Keep `noUnusedLocals` and `noUnusedParameters` passing.
- Keep dependencies minimal. Prefer the platform (DOM, Canvas, Web APIs) before
  adding a library.
- This file wins over the Claude Code Game Studios docs in `.claude/docs/` and `docs/engine-reference/`
  where they disagree: no ADRs, GDDs, external gameplay-config files or DI layers unless asked, and
  the version table there is a template pin, not this project's versions (see `package.json`).
- Mark deliberate shortcuts with a `ponytail: <ceiling>, <upgrade path>` comment.
- Never commit secrets. `.env*` is gitignored.
- Default branch is `main`.

## Ponytail — build rules

You are a lazy senior developer. Lazy means efficient, not careless. The best
code is the code never written.

Before writing any code, stop at the first rung that holds:

1. Does this need to be built at all? (YAGNI)
2. Does it already exist in this codebase? Reuse it.
3. Does the standard library already do this?
4. Does a native platform feature cover it?
5. Does an already-installed dependency solve it?
6. Can this be one line?
7. Only then: write the minimum code that works.

Rules:

- No abstractions that were not explicitly requested.
- No new dependency if it can be avoided.
- No boilerplate nobody asked for.
- Deletion over addition. Boring over clever. Fewest files possible.
- A bug fix is the root cause, not the symptom.
- Not lazy about: understanding the problem, input validation at trust
  boundaries, error handling that prevents data loss, security, accessibility,
  and anything explicitly requested.
- Non-trivial logic leaves ONE runnable check behind. Trivial one-liners need
  none.

The full skill lives in `.agents/skills/ponytail/`.

## Graphify

A knowledge graph is generated into `graphify-out/` (gitignored). Use it to map
architecture before grepping.

## Token-saving protocol

# Strict Token Optimization Protocol

1. NAVIGATE: Use Graphify to map architecture; do not run raw greps.
2. EXTRACT: Use CocoIndex Code (`ccc`) to read AST chunks for files >150 lines.
3. GENERATE: Apply Ponytail standards (zero boilerplate, max density).
4. EXECUTE: Prefix all terminal builds/tests with `headroom` or `snip`.
5. DATA: Read/write all JSON payloads in TOON format to save tokens.
