# Joyride Takedown Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Takedown mode to Joyride with cruiser takedowns, traffic, full crashes and a garage, leaving the classic chase untouched.

**Architecture:** `JoyrideState.takedown` is null on the classic chase, as `heli` is on the classic course. When set, `step()` swaps `pursuit()` for the new combat step and lets a crash suspend driving. Wrecks are rigid boxes in world space, stepped at 120 Hz by the existing `tumble()`. Presentation (pace, cameras, art, sound, HUD) reads the state only.

**Tech Stack:** TypeScript, three.js, React, bun test. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-30-joyride-takedown-design.md`

## Global Constraints

- No `Math.random`, `Date` or `performance` in simulation files.
- Classic runs are identical to `main`, to the last digit.
- Presentation never writes to `JoyrideState`.
- Reduced motion: no slow motion, no camera cuts.
- HUD copy says what happened and prints numbers. It names no other game.

## Review Focus

1. Crashing inside a ramp, tunnel or the yard: the car comes back on clear road, never inside something.
2. Crashing across the finish line or as the clock runs out: the run ends once, with one status.
3. Edited or damaged garage storage: bad levels and cash fall back to safe values, and nothing throws.
4. Pausing, restarting or changing view during a slow-motion crash: the next frame is normal.
5. Two cruisers wrecked on the same tick, or a wreck hitting a cruiser during respawn: each counts once.

## Tasks

### Task 1: Pin the classic chase

**Files:** Create `tests/joyride-classic.test.ts`.
**Produces:** a digest of four scripted classic runs taken from `main` before any change.

- [x] Record `elapsed, score, damage, car.s, car.x, heat` for Arcade and Expert, with and without the helicopter, to full precision
- [x] Test asserts them exactly; run, expect PASS; commit

### Task 2: Garage model

**Files:** Create `src/game/joyride/garage.ts`, `tests/joyride-garage.test.ts`.
**Produces:** `Build {engine, nitro, armour, ram: 0|1|2|3}`, `STOCK`, `Garage {cash, build, paint, neon, owned}`, `parseGarage(raw)`, `buy(garage, item)`, `tune(build): Tune`, `payout(state)`, `tuned(build)`.

- [x] Tests: buying takes the price once and only when affordable; levels stop at 3; tampered storage falls back; every level makes its number strictly better; paint is not an upgrade
- [x] Implement, pass, commit

### Task 3: Wreck physics

**Files:** Create `src/game/joyride/wreck.ts`, `tests/joyride-wreck.test.ts`. Modify `debris.ts` (`tumble` takes an optional material and side walls).
**Produces:** `Wreck`, `wreckFrom(state, rider, kind, push)`, `moveWrecks(state, dt)`.

- [x] Tests: a wreck stays between the rails and above the road, never gains energy without a push, comes to rest, and is identical on replay
- [x] Implement, pass, commit

### Task 4: Traffic

**Files:** Create `src/game/joyride/traffic.ts`, `tests/joyride-traffic.test.ts`.
**Produces:** `Civilian`, `traffic(state, dt)`, near-miss and oncoming rewards.

- [x] Tests: no vehicle ever stands on a ramp, a landing or in the yard; a near miss pays once per vehicle; oncoming pays only on the left at speed
- [x] Implement, pass, commit

### Task 5: Combat, takedowns and crashes

**Files:** Create `src/game/joyride/takedown.ts`, `brawl.ts`, `pileup.ts`, `tests/joyride-takedown.test.ts`. Modify `model.ts`, `simulation.ts`, `airstrike.ts`, `rules.ts`.
**Produces:** `JoyrideState.takedown: Takedown | null`, `newRun(mode, helicopter, build?)`, `credit(state, unit, how)`.

- [x] Tests: each of the takedown kinds in the spec; chain grows and expires; nitrous refills; revenge; crash ends on clear road (ramp, yard, tunnel, finish); body at zero ends the run; stars raise toughness; replay is exact; no unit counted twice
- [x] Implement, pass, commit

### Task 6: Art

**Files:** Create `civilians.ts`, `wreckArt.ts`, `bodykit.ts`. Modify `actors.ts`, `bodywork.ts`, `airArt.ts`, `vehicleLights.ts`.
**Produces:** traffic, crushed wrecks, parts, glass, fire and smoke, the ram bar, paint and neon.

- [x] Tests: every wreck in range is drawn; a crushed body stays inside its box; watching changes nothing
- [x] Implement, pass, commit

### Task 7: Director, camera and sound

**Files:** Create `director.ts`. Modify `runtime.ts`, `rig.ts`, `audio.ts`.
**Produces:** `director()` with `pace`, `between(previous, state, k)`, crash and takedown cameras.

- [x] Tests: reduced motion keeps pace at 1; pace returns to 1; a restart clears it; interpolation does not write to the state
- [x] Implement, pass, commit

### Task 8: HUD, garage screen, menus, medals and records

**Files:** Create `Garage.tsx`. Modify `Joyride.tsx`, `JoyrideOptions.tsx`, `instruments.ts`, `joyride.css`, `settings.ts`, `challenges.ts`, `records.ts`, `ghost.ts`.

- [x] Tests: classic keys and records are read as before; tuned runs use their own board; medals; money is paid once
- [x] Implement, pass, commit

### Added on the way

- [x] Deep customisation: `catalog.ts`, `bodykit.ts`, `wheels.ts`, `paint.ts`, `plate.ts`, `dresser.ts`, `showroom.ts`; every look and dial tested
- [x] The surveyed site beside the road: `facility.ts`, `landscape.ts`, `bush.ts`; a test keeps the road clear of it and its distances true
- [x] The picture: wet-road streaks, teal night and clear air in `sunset.ts`, depth of field in `film.ts`, boards and flags in `eventArt.ts`

### Task 9: Play it, tune it, document it

- [x] Drive scripted runs for balance, then play it in a browser on both graphics paths and look at the frames
- [x] Update `docs/JOYRIDE.md`, the README rows and the page description
- [x] `bun run typecheck && bun run lint && bun run test`, `bun run verify:secrets`, review the diff, push, draft pull request
