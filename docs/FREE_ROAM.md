# GTA-Style Free Roam

An optional mode of Satellite Vision Scape in which **a person and Jev play the same game**: the same third-person avatar, the same vehicles, physics, collisions, weapon, objectives and consequences. "GTA-style" describes only the gameplay grammar (a third-person open world, on foot and behind the wheel, get in any car, a crowd and traffic, a sidearm, a site that notices you, free-roam objectives). Nothing here comes from any commercial game: the site, the people, the vehicles, the words and the rules are this project's own.

Choose **GTA-Style Free Roam** on the briefing card, pick a challenge and a seed, then:

| Button | What happens |
| --- | --- |
| **Play** | You play. |
| **Let Jev Play** | Jev plays the same character. The camera keeps following; a **JEV CONTROL** panel shows what it is doing. |
| **Play with Jev assist** | You play; Jev advises and may add small, bounded corrections. |
| **Scripted baseline (offline)** | A scripted player that needs no network. It is labelled as what it is and never called Jev. |
| **Replay a trace** | Watch a saved run. No decision service is called. |

In a run, `J` lets Jev play, `K` lets it assist, and `H` (or touching any control) takes the avatar back within the same frame. **Reset** starts the same seed again from its first frame, in your hands.

## Controls

| | |
| --- | --- |
| `W A S D` · mouse | Move relative to the camera · look |
| `Shift` · `C` · `Space` | Sprint · walk toggle · jump (handbrake in a vehicle) |
| Right mouse or `Q` (hold) | Raise the sights and aim |
| Left mouse or `Z` | Fire (mouse fire needs the pointer captured) |
| `F` or `E` | Get into the vehicle at your side, or out of the one you are in; use a service point |
| `W` `S` `A` `D` in a vehicle | Throttle · brake and reverse · steer |
| `L` | Headlights |
| `J` · `K` · `H` | Let Jev play · Jev assists · take the controls back |
| `Esc` | Pause (hands the avatar back to you, so Jev is never left driving unseen) |

On a touch screen the stick moves and drives, dragging turns the camera, and the buttons are jump / handbrake, interact, **AIM** (tap to raise or lower the sights) and **FIRE** (hold). They write the same input the mouse buttons do, so a shot from a thumb is judged exactly like a shot from a mouse (there is a test that says so), and touching any of them takes the avatar back from Jev.

Free Roam sets its own light (`N` is left alone while a scenario runs).

## How it is built

The whole feature is one small extension of the existing game. Nothing was rebuilt.

```
keyboard / mouse ──▶ HumanActionSource ─┐
                                        ├─▶ ActionBus ─▶ AvatarController ─▶ the same input channel
Jev's local controllers ─▶ agent ───────┤   (per-mode        (writes the keys a person's
Jev's advice ─▶ assist (bounded) ───────┤    arbitration)     hands always wrote)
a recorded stream ─▶ replay ────────────┘

Jev (server-side) ─▶ typed decision ─▶ Pilot (local behaviours: walk, drive, aim, fire, enter…) ─▶ GameAction
```

- **One action interface.** `GameAction`s (`MOVE LOOK SPRINT JUMP AIM FIRE INTERACT ENTER_VEHICLE EXIT_VEHICLE ACCELERATE BRAKE STEER HANDBRAKE HEADLIGHTS WAIT`, `src/lib/freeroam/contracts.ts`) are the *only* way to move the avatar. There is no `position.set`, no teleport, no AI-only physics, no scripted animation. `FIRE` names no target; nothing names a place. A person's keys are turned into the same actions (`HumanActionSource`), meet Jev's on the `ActionBus`, and reach the world through `AvatarController`, which writes the input channel the keyboard always wrote. Every source is subject to the same limits (turn rate, quantisation).
- **Controller modes.** `HUMAN`, `JEV`, `ASSIST`, plus the internal `replay`. The bus accepts only the source that is in control; anything else is dropped and counted. `ASSIST` keeps the person primary and lets an assist add only a look nudge (≤ 1.4 rad/s, only while aiming, only towards a hostile within 14° of the crosshair: the one Jev suggests if it is in view, else the one the sights are nearest, not merely the nearest) or a steering correction (≤ 0.25, fading as the person steers harder). Switching is immediate and never resets the world.
- **Deterministic world.** A scenario is a seed and a challenge. `buildScenario` is a pure function; nothing in the simulation reads a clock or `Math.random`. A fresh start, a restart and a reset are bit-identical (`worldHash()` proves it), and a run can be replayed exactly.
- **Jev never sees the game object.** The agent layer reads the world through one read-only bridge, builds a bounded observation from what the player could see and hear, chooses among decisions derived from that observation, and returns controls. `tests/freeroam-authority.test.ts` enforces the import and write boundaries on the source tree.

### Systems reused

`Game` and its fixed 120 Hz step with render interpolation · `InputState`/`DomInput` · `ControlArbiter` and the synthetic input channel · `InteractionManager` (enter/exit, the safe-exit rules) · `PlayerController`, `VehiclePhysics`, `CollisionWorld` and the fleet · `ThirdPersonCamera` (with its aim mode) · `BarrierGate`/`WorldManager` · the generic `DecisionLoop`, `SimulationClock` and `AgentProvider<O, I>` · the After Hours server route, its origin/size/rate checks and TypeSafe adapter · the HUD stores and `useSyncExternalStore` pattern · the trace/replay ideas of the agent runtime.

## The world

Seeded and reproducible (markers for driving challenges are road points a car can actually reach, since the traced roads run under a few buildings, and the two idle vehicles are kept apart): thirty pedestrians (walkers, road-crossers and loiterers), lane-following traffic (left-hand, slowing for what is ahead), eight guards on post, and six crew who ride out in three response units, all seeing only what a person would, 24 signal shards, three kinds of service point (clinic, ammo locker, motor pool), and scheduled events (a dust front that cuts visibility, a siren test, a convoy). Pedestrians, guards and traffic are simulated only near the player and wake as it approaches; the crowd is drawn instanced. Vehicles can be entered from either side and exited only when it is safe.

**Attention** (0–5: Calm, Noticed, Investigating, Pursuit, Coordinated pursuit, Maximum response) rises with what the site could see or hear: gunshots, drawing the weapon in view, shooting, running over or killing bystanders, taking a vehicle, crashing one, and shooting security (each weighs more if witnessed), and it drains while the player stays out of sight. From level 2 guards investigate; from 3 they chase and shoot; response units are dispatched. Pursuit and its consequences are identical for a person and for Jev.

**Health, weapon, damage.** One sidearm with a magazine, reserve, cooldown, reload, recoil and speed-dependent spread. Bullets are raycasts from the muzzle toward the crosshair's aim point, against structures, vehicles, the ground and people (with a head zone), for every shooter. Damage, downing, respawn and collisions follow the same rules for everyone.

### What you see and hear

Everything below is presentation. It reads the simulation and the events it announces and writes nothing back; the world hash is the same with all of it running (`tests/vehicle-effects.test.ts` holds that), and headless runs build none of it.

- **Driving leaves marks.** A sliding tyre lays black rubber on asphalt and concrete and dark ruts in the red dirt, and burns a white cloud of tyre smoke on a hard surface. Marks are one ring-buffered mesh that fades over about a minute.
- **Crashes.** A hard hit throws sparks (more for metal on metal) and debris in the vehicle's paint and window glass; the camera shakes for the driver.
- **Damage you can read.** An engine below 60% smokes white, below 30% grey, and a wreck burns: the body chars, sheets of flame rise out of the engine bay and then the cab, embers lift and black smoke climbs, for about half a minute before it only smoulders. (A wreck does not explode: that would be a rule of the world, not a picture of it.)
- **Four kinds of vehicle that look it.** On the same chassis (so the same collider fits every one): the canopied 4×4, an open-topped runabout with a roll hoop and half doors, a tray-back hauler carrying crates under a tarp, and a striped response unit with a bare roof for its light bar.
- **A crowd you can read.** People hold their hands up when something alarms them, sprint with their arms pumping (some with their hands over their heads) when they run, shift their weight or fold their arms while they wait, and security stands at ease with their hands behind their backs until the alarm goes up. Hair, caps and a little variety in height tell them apart. The poses are read from the state each person already publishes.
- **Response units look the part.** Each carries a roof light bar, dark at the depot and strobing red and blue while the unit is out on a call. Each unit on a call has its own siren, placed where the unit is and pitched up or down by how fast it is closing (a Doppler shift); a low site alarm runs underneath while a pursuit is on.
- **Gunfire.** A muzzle flash, dust kicked up where a bullet hits the ground and sparks where it hits metal or masonry, a report that rolls back off the ranges, a whiz when a guard's shot goes past your ear, and a small kick of the view when you fire (the render camera only; the aim is computed from the gameplay camera, so it does not move the shot).
- **The radar.** A round, zoomed map centred on you that turns with the camera, zooming out with speed. It shows the objective (pinned to the rim with an arrow when it is out of range), vehicles, response units on a call (flashing), guards you can see or who are hunting you, the service points, the shards and a race ghost. The rim carries the attention level and pulses during a pursuit; underneath are the name of the place you are in (a public landmark, the main compound, the antenna enclosure, or outside the fence) and the distance to the objective.
- **Moments.** A title card when a run begins, at each new stage, and when it is decided (the results open after it); the vehicle's name as you climb in; a notice when a pursuit starts and when you have lost it; a hit marker on the crosshair (amber for a head, red when it drops someone); a red arc pointing at whoever just shot you; a vignette that tightens as health runs low; and a grey screen while you are down.

### Challenges (16)

Each has machine-readable success and failure criteria (`metric op value`), stage parameters that are plain data, and a time limit.

`borrowed-wheels` · `checkpoint-race` · `vehicle-delivery` · `reach-destination` · `escape-pursuit` · `precision-drive` · `collect-shards` · `shooting-range` · `follow-target` · `survive` · `stealth-approach` · `clean-drive` · `exploration` · `getaway` · `courier-run` · `free-play`

The two newest are built only from rules the world already had. **Getaway** (at dusk): take the runabout idling at the kerb, hit three drop points in order with security already on its way, then lose them. **Courier run**: get the transport hauler waiting at the kerb to the depot with at least a quarter of it left while security tries to stop you. Any stage may carry an `alarm` parameter (attention jumps to it when the stage begins, as an escape or a survival stage always did); no stage that existed before has one it did not have, so every older scenario, seed and recorded run is bit-identical. The scripted baseline (the same local controllers a Jev decision uses) completed Getaway on 6 of 8 seeds (48291, 7, 1, 2, 3, 5, 11, 13: one death and one timeout while shaking the pursuit) and Courier run on 5 of 8 (the hauler was shot below a quarter on two seeds, and one ran out of time). Those are measurements of a scripted player; Jev has not attempted either.

## What Jev sees, and what it can answer

### Observation (`svs-freeroam-observation/v1`, ≤ 16 KiB)

Built from legitimate state only, validated strictly in the browser and again on the server.

| Field | Content |
| --- | --- |
| `scenario` | seed, challenge, title, light, elapsed seconds, active environmental events |
| `player` | locomotion, position, heading, speed, health, weapon, current vehicle, the on-screen prompt, `sightRangeM` |
| `objective` | kind, title, hint, stage `i/n`, progress, target distance/bearing/radius, time remaining, human-readable success/failure conditions |
| `places` | landmarks and service points anyone can read off the map |
| `nearbyEntities` | people, vehicles and shards, each `visible` (in line of sight, in range for the light and dust) or `occluded` (`basis: sound` or `memory`, with `lastSeenAgoS`, approximate). Everything else is *unknown*: not listed at all. Positions are `relative: [right, up, ahead]` in the player's frame |
| `driving` | on-road, lane offset, road heading, heading error, upcoming turn, collision risk, time to collision, the nearest obstacle (kind, gap, closing speed, bearing) |
| `aiming` | sights up, spread, what the crosshair rests on, **who a bullet would strike first**, and for the nearest threat the angular error (yaw/pitch/total) |
| `attention` | level, name, meter, pursuit, guards in view, last seen, response units |
| `recentEvents` | up to 8: shots, hits, collisions, attention changes, pickups, `stuck`… |
| `execution`, `previousOutcome` | what is being carried out, and how the last decision ended |
| `legal` | the decisions on offer (≤ 64), derived by the pure function `deriveLegal` |

### Decision (`svs-freeroam-decision/v1`) — three tiers

| Tier | Decisions |
| --- | --- |
| On foot | `MOVE_TO_TARGET` `SPRINT_TO_TARGET` `TURN_LEFT` `TURN_RIGHT` `JUMP` `AIM_TARGET` `FIRE` `ENTER_NEARBY_VEHICLE` `TAKE_COVER` `FLEE` `WAIT` |
| Driving | `ACCELERATE` `BRAKE` `REVERSE` `STEER_LEFT` `STEER_RIGHT` `STRAIGHTEN` `AVOID_OBSTACLE` `FOLLOW_ROAD` `PURSUE_TARGET` `ESCAPE` `EXIT_VEHICLE` |
| Strategy | `CONTINUE_OBJECTIVE` `CHANGE_ROUTE` `ENTER_VEHICLE` `LEAVE_VEHICLE` `EVADE_PURSUIT` `COLLECT_ITEM` `ENGAGE_TARGET` `DISENGAGE` `EXPLORE` |

Targets are ids that the observation lists (or `objective`), never coordinates. The legal set follows the situation: no braking at a standstill, no steering a car that is not moving, no firing without ammunition, no boarding a vehicle that is not there. A decision is checked against the offered set when it arrives, and again against the world *as it is now*.

## Decision cadence and the local controllers

Jev is **never called per frame**. The runtime asks when it is idle or an urgent event happened (a stage change, a collision, a shot at the player), otherwise every *review interval* = 1.5 × the measured round-trip latency, clamped to 1.2–4.5 s (2 s until one has been measured; in `ASSIST` mode advice is asked for every 4 s). One request is in flight at a time; a floor of 250 ms separates requests; a decision that just failed is not asked for again for 1.5 s.

Between decisions, **local controllers** do the real-time work: path following (pure pursuit on a planned route that joins a road ahead on a slant rather than hooking back to its nearest point), lane keeping, speed control, reflex braking, creeping round a wall the car is turning away from, three-point turns (also when stopped with a wall ahead and the way on off to one side), camera turning onto a target, trigger discipline (settle, burst, hold fire for a bystander in the bullet's path), entering (taking the far door when another vehicle's is the one on offer), running from a threat to a place away from it that the roads reach, and exiting. A strategy such as "carry on with the objective" remembers, for the stage in hand, which steps failed and which places it has seen, so choosing it again does not walk into the same fence; when no place can be reached on foot it strikes out across open ground. They run every frame; Jev supplies intent. The pilot holds a *lease* on each layer, renewed each time the decision service is heard from; a lapsed lease stops the layer.

The driver has reflexes of its own that need no decision: an emergency brake for what is closing, and **backing out of a spot it is wedged in**. Both are counted in the trace, so it stays clear how much was the driver's and how much Jev's.

## API integration and failure behaviour

`POST /api/agent/jev/decision` (the After Hours route, dispatched on the observation's schema). The browser sends `{ session, observation }` and nothing else: no prompt, no instructions, no credential. The server owns every word of the TypeSafe question (a single Choice question whose options are exactly the legal decisions, each with a plain-language description), renders the observation as words, quotes displayed game text as data, validates the answer against the offered options, and returns a typed decision with TypeSafe's own confidence and alternatives.

`TYPESAFE_API_KEY` is read on the server only (`src/server/agent/jev.server.ts`). It is never in a `VITE_*` variable, in client JavaScript, in static HTML or in the repository; `tests/agent-secret-boundary.test.ts` and `bun run verify:secrets` (which builds the client with a canary key and scans every emitted asset) enforce it.

| Failure | Behaviour |
| --- | --- |
| Timeout (request outlives 6 s of simulated time; server upstream limit 4.5 s) | typed `timeout`; two in a row → safe hold |
| Malformed or unoffered answer | rejected (recorded as `rejected`), the world untouched; two in a row → safe hold |
| Rate limit | honours `Retry-After`; keeps its current decision; no hold |
| Missing key / service absent | typed `unavailable` → **immediate safe hold** |
| Network failure, upstream 5xx | typed failure; two in a row → safe hold |
| Stale answer (control or objective changed first) | dropped, never applied |

**Safe hold:** `JEV ACTIVE → API unavailable → HOLD/STOP → the person may retake control`. On foot the avatar stands still; in a vehicle it brakes to a stop and stays in it. The panel says so ("Jev is unavailable: holding safely. You can take control."). If the service returns, the hold lifts on its own and a notice says so. Nothing crashes.

## Trace, replay and comparison

`svs-freeroam-trace/v1` keeps three questions apart:

- **Decisions:** timestamp, controller and provider, the observation's hash (the last 24 observations are kept in full), the legal keys, the decision, confidence and alternatives, round-trip and server latency, disposition (`executed`/`continued`/`advised`/`rejected`), and later how it ended.
- **Actions executed:** the frame log: every frame's length and controls (run-length coded), camera deltas, one-shot pulses, and a world hash every 120 frames.
- **Outcomes:** samples every 0.25 s (position, heading, speed, locomotion, vehicle, camera, health, attention, objective progress, source), shots (aim direction, hit, zone, distance, angular error, whether a target was in the cone), and events (collisions, pursuit, pickups, control changes, failures, reflexes).

It contains no credentials and no prompts. **Replay** rebuilds the scenario from its seed and feeds the recorded controls through the bus at the recorded frame lengths; it verifies the world hash against the recording and never calls the decision service. **Compare** shows two runs side by side (with an optional ghost of the second path drawn in the first's replay) as 33 rows in seven groups: *Result* (objective, objective time, elapsed, stages completed), *Travel* (distance on foot and driven, route efficiency, idle time), *Driving* (average speed, vehicle / pedestrian / world collisions, route deviation, off-road time, hard braking, braking efficiency), *Shooting* (shots fired and hit, accuracy, mean aim error, time to acquire, unnecessary shots), *Combat* (damage caused and received), *Attention* (peak level, pursuit time, time to escape) and *Control* (decisions, median API latency, control lag, human interventions, reflex brakes and back-outs). The summary kept with each run also carries the mean and 95th-percentile latency. It prints numbers and their difference; it never names a winner.

**Import validation:** choose an exported JSON trace up to 32 MiB. Invalid JSON, mismatched action/observation/decision schemas, incompatible scenario versions, unknown challenges and seeds outside the unsigned 32-bit range are rejected before changing the current run or controller. Each frame-log channel must contain unique, increasing indices within its recorded frame count; frame lengths must add up, and pulse names cannot repeat within a frame. A rejected import leaves the briefing, paused run or existing replay in place and displays a message.

## Tests and commands

```
bun run test             # 465 tests, 174 of them for Free Roam (bun run test:freeroam)
bun run typecheck
bun run lint
bun run build
bun run verify:secrets   # builds the client with a canary key and scans every asset

# a headless, billable, wall-clock-paced run against the real decision service
FREEROAM_LIVE_TEST=1 TYPESAFE_API_KEY=… bun scripts/verify-freeroam-live.ts --challenge reach-destination --minutes 4 --trace out.json
```

| Suite | Covers |
| --- | --- |
| `freeroam-actions` | the action contract, bus arbitration and limits, assist bounds, the person's keys as actions, the avatar controller |
| `freeroam-world` | scenario purity, every challenge's criteria, fresh = restart = reset, deterministic replays, wake-on-approach, traffic, pickups, enter/drive/exit by keys and by actions, identical shots for a person and for an agent, objective completion and failure |
| `freeroam-agent` | observation bounds/visibility/tampering, decision parsing and legality, the local controllers' effect through the ordinary controls, aiming discipline |
| `freeroam-runtime` | Human → Jev → Human, the takeover within the frame, J/K, cadence, hold on every failure, recovery, malformed and stale answers, the wedged-car reflex, and the assist in play (it leans the camera onto the hostile the crosshair is nearest and never fires; steers by at most a quarter of the stick and yields to the person's own steering; speaks in words only) |
| `freeroam-trace` | recording, separation of decision/action/outcome, exact replay with jittered frame lengths and no provider call, measurement and comparison, malformed/incompatible imports preserving the current run or replay, frame-log ordering and bounds |
| `freeroam-server` | the question, the answer validation, request hardening, rate limits, typed upstream errors, the credential never in a response, header or log, the browser client |
| `freeroam-authority` | import and write boundaries; no clock or random number in the simulation |
| `freeroam-race` | the race target against its trace, the recording replayed through today's simulation, the live gap, shared links, a whole race end to end, and the world hash with and without a race running |
| `freeroam-audio` | silence before unlock, the siren against every way a pursuit or run can end, and no path from the sound back to the simulation |
| `freeroam-challenges` | Getaway and Courier run: their stages, the alarm going up exactly when a stage names one, and none where it does not |
| `freeroam-hud` | the radar's screen angles and place names, and that the radar, combat feedback and title cards only listen |
| `vehicle-effects` | tyre marks only when a tyre slides, smoke, sparks, debris, a wreck that burns then smoulders, light bars that strobe only on a call, the siren's Doppler and near-miss maths, the four fleet bodies, and the world hash identical with every effect running |

## Racing a recorded run

**Race Jev** on the first screen starts Borrowed Wheels on seed 48291 in the person's hands, with the committed run [`traces/jev-free-roam-borrowed-wheels-live-2026-09-30.json`](traces/jev-free-roam-borrowed-wheels-live-2026-09-30.json) drawn beside them. No model is called and no key is needed, so anyone can do the thing this project is about.

- **The target is derived, not typed.** `src/lib/freeroam/race-target.generated.json` comes from the trace (`bun run race:build`), and `tests/freeroam-race.test.ts` fails if the two disagree. It also replays the trace through the current simulation and checks that it still finishes at the stated time.
- **The fastest committed run is the target, and the card says so.** The result card names the model and date, links the trace, and quotes the other committed run of this seed (2:23.6). Other uncommitted runs took 100.8 s and 109.7 s, so 1:44.5 is one run, not Jev's limit. Four or five runs are not a distribution.
- **A hand-written script beats it.** The scripted baseline, which uses the same local controllers, finishes this seed in 98.6 s headless, 5.9 s faster than the target and with no model. The race tests a person against one recording. It is not evidence that the model drives well.
- **The two runs were not recorded the same way.** Jev's was recorded headless through the decision service, and the person plays in the browser. Both clocks are simulation time, so a slow frame rate costs control but not seconds. Jev reads structured observations and has local controllers for movement; the person has eyes and thumbs. Beating or losing to it says nothing about human-equivalent ability.
- **Racing writes nothing to the world.** `RaceTracker` only listens, and a test holds the world hash identical with and without it. The ghost is drawn from the recording's positions.
- **Help is not hidden.** If Jev or the assist has the controls at any point in the run, the result says for how long and gives no comparison, no personal best and no link.
- **A shared link is a claim.** `/?race=1&beat=91.2` carries a number and nothing else. It is shown as what the link claims, and nothing verifies it.

The result prints the two times and the difference and names no winner, as the compare view does.

## Known limitations

- **How reliable the local controllers are.** The scripted baseline (it uses exactly the controllers a Jev decision uses: the same path following, driving, turning and aiming) was run over the 13 challenges that have a goal (`free-play` has none), on 14 seeds: 182 runs, **168 completed (92%)**. On the two seeds it was tuned on (48291 and 7) it completed all 26; on the twelve it was not, 142 of 156. The 14 that did not: eight deaths in the three challenges where the site hunts the player (`escape-pursuit` 5 of 14, `borrowed-wheels` 2, `survive` 1; in the one traced, a response unit stops nose to nose with the car on a narrow road and the crew do the rest), four timeouts (a hauler wedged at a corner its planner path was too tight for; a walker who found every landmark shut inside the compound and could not search wide enough for the shards outside it; two more of the same kind of stall) and two collisions in the challenges that allow none. Everything the sweep found that was general has been fixed and has a regression test: markers on roads that run under buildings, two vehicles sharing one door prompt, a wall dead ahead with the way on to one side, oncoming traffic on a narrow road treated as a wall, a route that hooked back to the road instead of joining it ahead, a walker's strategy that forgot what had failed, a reflex that only fired for eight seconds, an escape that ran for places no road reaches and sat at the marker trying them one by one. Those numbers are a measurement of a scripted player, not of Jev. Jev's results are what they are: see the live checks below.
- **What Jev has done here, live** (the real decision service, simulation paced to the wall clock, `scripts/verify-freeroam-live.ts`):
  - `reach-destination`: success in 64.5 s, 48 decisions, 284 ms mean latency, no failures.
  - `shooting-range`: success in 12.8 s, 18 shots, 12 hits.
  - `borrowed-wheels` (walk to a vehicle, take it, drive to a checkpoint, shake the pursuit): success in 104.6 s and in 106.3 s on the two runs made after the fixes below; 92 and 76 decisions, ~300 ms mean latency, no failures, 565–571 m driven with no collisions. The run is committed as [`traces/jev-free-roam-borrowed-wheels-live-2026-09-30.json`](traces/jev-free-roam-borrowed-wheels-live-2026-09-30.json) and replays frame for frame in the test suite. Two later runs, made after the sweep hardening (not committed), also succeeded: 100.8 s and 109.7 s, 79 and 93 decisions, 287 and 303 ms mean latency, no failures and no collisions. Jev chose different steps each time (the last one used more manual swerves and straightening-ups, and drove 779 m to the others' ~566). A run recorded in the browser through Let Jev Play on 3 October 2026, after the graphics overhaul, also succeeded: 143.7 s, 126 decisions, 183 ms mean latency (269 ms p95), no failures or holds, 1,060 m driven, one pedestrian collision. It is committed as [`traces/jev-free-roam-borrowed-wheels-live-2026-10-03.json`](traces/jev-free-roam-borrowed-wheels-live-2026-10-03.json), replays to the finish in the browser without diverging, and is the run filmed at the top of the README (`scripts/record-live-freeroam.mjs` records such a run; `scripts/record-replay.mjs` renders a trace to frames). It replays exactly only in the browser it was recorded in: Chromium 141 (Playwright 1.56.1's build 1194, the version `package.json` pins). Chromium 158's V8 returns different last bits from `Math.sin`, `cos`, `atan2`, `exp`, `log` and the other transcendental functions. The differences build up, and the hash check fails at frame 4560 (76 s), while a guard searches. The player stays within the trace's 0.1 m rounding to the finish, but the replay HUD reports the drift. Film replays with `npx playwright install chromium`, not with a newer preinstalled browser. The README clip is `record-replay.mjs --fps 8 --speed 8 --w 960 --h 540`, encoded to H.264 for the MP4 and to an 800 px GIF (ffmpeg palette, then `gifsicle -O3 --lossy=80`).
  - The runs *before* those fixes failed, and instructively: Jev got the car wedged against a wall and kept choosing "accelerate" for five minutes. That produced the driver's own back-out reflex (the driver, not the model, gets a car out of a wall), driving options that are only offered when they would do something, wording that steers the model to phrase-sized decisions (the manual driving options are described as interruptions), and a "blocked" outcome that says so when a manoeuvre could not move the car. Five back-outs happened in the committed run and six in the 100.8 s one, all while shaking the pursuit: the escape kept choosing places no road reaches and sat at the checkpoint until each attempt timed out. It now chooses only places a route reaches (a regression test holds it to no back-outs on that seed), and the run made after that fix needed none. Four live runs are not a success rate.
- One weapon, one site, one crowd and one traffic model. Pedestrians do not drive; traffic obeys obstacles, not signals.
- Free Roam's sound is procedural and presentation only (`src/game/audio/FreeRoamAudio.ts`: shots by distance with an echo, bullets going past, a siren on each unit on a call and a site alarm during a pursuit, hits, objective cues); it has been checked for correct behaviour and for errors, but nobody has listened to it on a range of speakers yet.
- The effects were checked in software-rendered captures, not on a range of GPUs. They add a handful of draw calls (one each for tyre marks, smoke, flame, sparks and debris, plus sprites) and are compiled with the rest of the scene while it loads. The touch buttons have been exercised in a phone-sized emulation, not on a range of devices.
- Guards shown on the minimap are those hunting the player. That is a HUD affordance for the person; Jev's observation contains no such thing.
- Replays are exact for the same build on the same JavaScript engine. Transcendental math can differ in the last bit between engines, and if the game changes, a recorded run reports drift (`divergence`) instead of pretending. A run recorded headless (`scripts/verify-freeroam-live.ts`, the test suite) replays exactly headless but not in the browser, where the gameplay camera and the visuals take part in the simulation: in a browser it reports drift within the first seconds. A run recorded in the browser replays exactly in the browser.

## Next

Engine stress and traffic engines in the mix; a second weapon and melee; passengers and Jev as a co-driver; more traffic behaviours (signals, yielding); challenge authoring from data; a shared, server-attested benchmark board; letting Jev pick among *plans* (routes) rather than steps.
