# Joyride Replay Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Joyride a daily run, challenge links, contracts, a results screen that says what is next, and thumb steering.

**Architecture:** A `Grid` overrides the competition rules for one race, as `filmGrid` does today, and carries a traffic seed and a ghost. Daily runs, challenges and the film are three grids. Contracts and the daily record are pure modules that read a finished run. The page wires them to storage. The simulation gains one parameter, the traffic seed, whose default is today's.

**Tech Stack:** TypeScript, React, three.js, bun test, CompressionStream. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-31-joyride-replay-design.md`

## Global Constraints

- The four events keep their driving, scoring, records, medals and ghosts. `joyride-classic`, `joyride-film-race` and `joyride-rush` tests pass unedited.
- No `Math.random`, `Date` or `performance` in simulation files. The page reads the date.
- A comparison prints the numbers and their difference. It does not name a winner.
- No new dependency. Nothing is uploaded. A challenge lives after `#` and is under 2,000 characters.
- Everything read from a link or from storage is checked first. Bad data falls back and never throws.

## Review Focus

1. A cut, edited or oversized link: the normal menu with one line of explanation. (Task 3)
2. A daily run that crosses 00:00 UTC: it counts for the day it started. (Task 2)
3. Edited or blocked storage for contracts and the daily record: safe defaults. (Tasks 2, 4)
4. A challenge in upgrades the player does not own: no record, ghost or garage of theirs changes. (Task 3)
5. A thumb still down on pause, a cancelled touch or a second finger: the wheel comes back to centre. (Task 6)

---

### Task 1: Traffic seed and grids

**Files:** Create `src/game/joyride/grid.ts`. Modify `takedown.ts`, `simulation.ts`, `model.ts`, `runtime.ts`, `filmRace.ts`, `records.ts`. Test `tests/joyride-daily.test.ts`.

**Produces:**
- `TRAFFIC = 0x7a4e` in `traffic.ts`; `Takedown.seed: number`; `newRun|newDuel|newRush(mode, helicopter, build, dry, seed = TRAFFIC)`; `runtime.play(restart, mode, best, build, seed?)`
- `interface Grid { kind: "film" | "daily" | "challenge"; name: string; event; mode; helicopter; dry; build: Build | null; seed: number; ghost: Ghost | null; day?: string; target?: Target }`, `interface Target { name: string; time: number; takedowns: number; chain: number; jumps: number }`, `applyGrid(settings, grid): Settings`
- `counts(run, own: Build): boolean` in `records.ts`: the standard seed, and a stock car or the player's own upgrades

- [ ] Tests: the default seed gives the same road as before; another seed gives other cars, none on a ramp, landing or roadblock, over 200 seeds; `filmGrid` still returns what it did; `counts` is false for another seed and for borrowed upgrades
- [ ] Run, expect FAIL; implement; run with `joyride-classic`, `joyride-film-race`, `joyride-rush`; commit

### Task 2: Daily run

**Files:** Create `src/game/joyride/daily.ts`. Test `tests/joyride-daily.test.ts`.

**Produces:** `dayOf(date: Date): string` (UTC `YYYY-MM-DD`), `dailyGrid(day: string): Grid` (Arcade, `STOCK`, one of takedown, rush, duel, weather and Air One from the seed), `interface Daily { day: string; time: number; score: number; ghost: Ghost | null }`, `parseDaily(raw, day): Daily`, `improveDaily(before: Daily, day, run, ghost): Daily`, `DAILY_KEY = "pine-gap.joyride.daily.v1"`

- [ ] Tests: the same day gives the same grid; 60 days use all three events and both kinds of weather and air; each of 14 days can be escaped by a scripted driver; yesterday's or damaged storage is blank; only an escape counts; a run finished after midnight is kept under its own day
- [ ] Run, expect FAIL; implement; pass; commit

### Task 3: Challenge links

**Files:** Create `src/game/joyride/challenge.ts`. Test `tests/joyride-challenge.test.ts`.

**Produces:** `interface Challenge extends Target { event; mode; helicopter; dry; build: Build | null; day: string | null; ghost: Ghost }`, `packChallenge(c): Promise<string>`, `unpackChallenge(code: string): Promise<Challenge | null>`, `challengeGrid(c): Grid`, `challengeFrom(run, ghost, plate, day): Challenge`, `MARK = "#race="`

Encoding: zigzag varints, one column at a time, `deflate-raw`, base64url. Poses at 5 Hz in steps of 10 cm, 5 cm, 10 cm, 10 mrad and 20 mrad, second differences for `s` and first differences for the rest. Tumbles at 5 Hz in 10 cm and 1/62.5 of a unit. Odd samples are rebuilt by cubic interpolation. The time is stored as 120 Hz ticks, so it is exact. A 16-bit checksum ends the data. Reading stops at 40,000 bytes.

- [ ] Tests: round trip for all four events keeps rules, build, plate and exact time, poses within 0.35 m and 0.2 rad; every code is under 1,900 characters; cut, flipped, empty, oversized and foreign codes give `null`; a daily code whose rules do not match its day gives `null`
- [ ] Run, expect FAIL; implement; pass; commit

### Task 4: Contracts

**Files:** Create `src/game/joyride/contracts.ts`. Test `tests/joyride-contracts.test.ts`.

**Produces:** `interface Book { runs: number; queue: ContractId[]; level: Record<ContractId, 0|1|2|3> }`, `newBook()`, `parseBook(raw)`, `onOffer(book): Offer[]` (first three; `Offer { id, name, goal, need, pay }`), `progress(offer, run): { have: number; share: number }`, `settle(book, run): { book: Book; done: Offer[]; paid: number }`, `swap(book, id): Book`, `closest(offers, run): Offer | null`, `BOOK_KEY = "pine-gap.joyride.contracts.v1"`

Levels pay $200, $400, $800. In queue order, with targets measured from scripted drivers:

| id | Goal | Targets |
| --- | --- | --- |
| rail | Put cruisers into the rail | 2, 4, 6 |
| near | Near misses | 4, 8, 12 |
| jumps | Jump roadblocks | 1, 2, 3 |
| spin | Spin cruisers out | 1, 2, 3 |
| clean | Escape a fight with at most this many crashes | 2, 1, 0 |
| rush | Escape Dome Rush with seconds left | 5, 9, 12 |
| counter | Counter rams | 1, 2, 3 |
| oncoming | Metres into oncoming traffic | 400, 800, 1,200 |
| duel | Beat the coupé by metres | 1, 50, 150 |
| revenge | Take cruisers down with your wreck | 1, 2, 3 |
| drift | Metres in one slide | 25, 40, 60 |
| kinds | Different kinds of takedown | 3, 4, 5 |
| chain | Takedowns in a row, 8 s apart at most | 3, 5, 8 |
| missile | Lead a missile onto cruisers (Air One) | 1, 2, 3 |
| fast | Escape Takedown under seconds | 64, 58, 54 |
| pursuit | Escape Pursuit after dodging or breaking moves | 2, 4, 6 |

- [ ] Tests: pile-ups add nothing to any contract; a lost run keeps moves and refuses escapes; a contract pays once, moves to the back at its next level and leaves after the third; a new offer is not settled by the run that revealed it; swap keeps three on offer; damaged storage falls back; `closest` picks the largest share under 1
- [ ] Run, expect FAIL; implement; pass; commit

### Task 5: Results, menu and wiring

**Files:** Create `src/components/joyride/Results.tsx`, `src/components/joyride/Contracts.tsx`. Modify `Joyride.tsx`, `RaceMenu.tsx`, `instruments.ts`, `joyride.css`, `menu.css`.

**Consumes:** everything above. **Produces:** `Results({ outcome })`, `Contracts({ book, run?, swap? })`, `Target({ grid, run })` replacing `FilmTarget`, and `rival?: string` replacing `filmRace` in the HUD readout.

- [ ] Events gains a first tab, Daily. Its briefing names the date, event, weather and air. The conditions row is replaced by one line
- [ ] Results order: outcome, reason, time with takedowns and pay, gap to best, next goal, buttons, contracts, medals, event choice, full stats. At 1280 × 720 everything to the contracts is visible without scrolling
- [ ] An escape offers **Challenge a friend**: the share sheet on touch, otherwise the clipboard, otherwise a selected text field
- [ ] A challenge opens like the film race: target table, one start button, All events to leave. A bad link says so on the normal menu
- [ ] The menu shows controls before the first finished run and contracts after it. Pause shows both, with progress
- [ ] Typecheck, lint, all Joyride tests; commit

### Task 6: Thumb steering

**Files:** Create `src/game/joyride/touch.ts`, `src/components/joyride/SteerPad.tsx`. Modify `settings.ts`, `JoyrideOptions.tsx`, `Joyride.tsx`, `joyride.css`. Test `tests/joyride-touch.test.ts`.

**Produces:** `slide(offset: number): number` (offset in half widths; dead zone 0.08, full lock at 0.85, power 1.3), `Settings.touchSteer: "slide" | "buttons"` with default `"slide"`, `SteerPad({ steer: (value: number) => void })`

- [ ] Tests: centred, odd, monotonic, full at the edge and beyond; old saved settings gain `"slide"`; `"buttons"` survives storage
- [ ] Browser: gentle and hard slides give different steering, a cancelled touch and a pause centre it, and the buttons still work when chosen
- [ ] Implement; pass; commit

### Task 7: Check it in a browser and write it down

**Files:** Create `scripts/verify-joyride-replay.mjs`. Modify `docs/JOYRIDE.md`, `README.md`.

- [ ] The script plays a daily run to its end, copies a challenge, opens it in a clean browser, and checks the target, the offered contracts and a damaged link
- [ ] Screenshots at 1280 × 720, 390 × 844 and 844 × 390
- [ ] `bun run typecheck && bun run lint && bun run test`, `bun run build`, `bun run verify:secrets`; commit, push, open a draft pull request
