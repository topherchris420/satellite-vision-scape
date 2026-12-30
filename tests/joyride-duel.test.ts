import { describe, expect, test } from "bun:test";
import { LENGTH, RAMPS } from "../src/game/joyride/course";
import { breakBoards } from "../src/game/joyride/contacts";
import { STOCK } from "../src/game/joyride/garage";
import { duelGap, prompt } from "../src/components/joyride/instruments";
import { boardFor, boardOf, improve, blank } from "../src/game/joyride/records";
import { defaults, restore } from "../src/game/joyride/settings";
import { newDuel, step, STEP } from "../src/game/joyride/simulation";
import { wakeTraffic } from "../src/game/joyride/traffic";
import { brawler, idle } from "./joyride-helpers";

const gas = { ...idle, throttle: true };
function duel() {
  const r = newDuel();
  const game = r.takedown!;
  game.met = game.road.length;
  game.civilians.length = 0;
  for (let i = 1; i < r.police.length; i++) {
    r.police[i].active = false;
    game.units[i].back = Infinity;
  }
  return { r, rival: r.police[0], game, race: game.duel! };
}

describe("Duel", () => {
  test("the opponent owns its position, even out of sight with no heat", () => {
    const a = duel(),
      b = duel();
    a.r.car.s = 420;
    b.r.car.s = 1350;
    for (const { r } of [a, b]) {
      r.stars = r.heat = 0;
      for (let k = 0; k < 300; k++) step(r, idle);
    }
    expect(a.rival.active).toBe(true);
    expect(a.rival.s).toBeGreaterThan(70);
    expect(a.rival.s).toBeLessThan(116);
    expect(a.rival).toEqual(b.rival);
    expect(a.race).toEqual(b.race);
  });

  test("the rival can signal and launch a hit, but never arrest the player", () => {
    const { r, rival } = duel();
    let warned = 0;
    for (let k = 0; k < 250 && r.lastTag < 0; k++) {
      step(r, gas);
      if (rival.tell > 0 && r.playUnit === 0) warned++;
    }
    expect(warned).toBeGreaterThan(80);
    expect(r.lastTag).toBeGreaterThan(1);
    expect(r.lateral).toBeLessThan(-9);
    const stopped = duel();
    for (let i = 0; i < 360; i++) {
      stopped.r.car.speed = 0;
      stopped.rival.s = stopped.r.car.s;
      stopped.rival.x = 2;
      step(stopped.r, idle);
    }
    expect(stopped.r.status).toBe("running");
    expect(stopped.r.capture).toBe(0);
  });

  test("a counter turns the actual coupé into one wreck and it restarts at its own crash site", () => {
    const { r, game, rival, race } = duel();
    while (r.elapsed < 2 && rival.active) step(r, { ...gas, ram: rival.tell >= 0.6 ? 1 : 0 });
    expect(rival.active).toBe(false);
    expect(game.log).toHaveLength(1);
    expect(game.log[0]).toMatchObject({ how: "counter", rival: true, wreck: race.wreck });
    expect(prompt(r)[0]).toBe("RIVAL DOWN");
    const wreck = game.wrecks[0];
    expect(wreck.kind).toBe("coupe");
    expect(wreck.id).toBe(0);
    r.car.s = 970;
    while (!rival.active && r.elapsed < 6) step(r, gas);
    expect(rival.active).toBe(true);
    expect(race.wreck).toBeNull();
    expect(rival.s).toBeCloseTo(wreck.body.s);
    expect(rival.s).toBeLessThan(300);
    expect(game.wrecks).not.toContain(wreck);
    expect(race.shield).toBeGreaterThan(r.elapsed);
  });

  test("traffic wakes for the leader and stays for the driver who is behind", () => {
    const r = newDuel();
    const game = r.takedown!;
    const first = game.civilians[0];
    r.police[0].s = 810;
    wakeTraffic(r);
    expect(game.civilians.at(-1)!.s).toBeGreaterThan(860);
    expect(game.civilians).toContain(first);
    r.car.s = 710;
    wakeTraffic(r);
    expect(game.civilians).not.toContain(first);
  });

  test("the first bumper takes the boards, and jumps use the same ramps and gravity", () => {
    const { r, rival, race } = duel();
    const at = r.panels[2].s;
    rival.s = r.car.s = at - 2;
    rival.x = r.car.x = 0;
    expect(breakBoards(r, rival, at - 3)).toBeTruthy();
    expect(breakBoards(r, r.car, at - 3)).toBeUndefined();
    expect(r.car.speed).toBeGreaterThan(rival.speed);
    r.car.s = 0;
    rival.speed = 53;
    while (rival.s <= RAMPS[0].s + 2 && r.elapsed < 5) step(r, idle);
    expect(race.airtime).toBeGreaterThan(0);
    const before = race.vertical;
    step(r, idle);
    expect(race.vertical).toBeCloseTo(before - 9.81 * STEP, 6);
    while (race.airtime && r.elapsed < 6) step(r, idle);
    expect(race.jumps).toBe(1);
    expect(rival.y).toBe(0);
    expect(r.roadblocks.every((unit) => unit.active)).toBe(true);
  });

  test("a falling coupé can crush the roof, but one passing overhead cannot", () => {
    const { r, rival, race, game } = duel();
    rival.x = r.car.x;
    Object.assign(race, { ramp: 0, airtime: 2.5, vertical: -8 });
    rival.y = 3.1;
    step(r, gas);
    expect(game.crash).toBeNull();
    rival.y = 1.19;
    step(r, gas);
    expect(game.crash?.wreck.kind).toBe("mustang");
    expect(race.vertical).toBeGreaterThan(0);
  });

  test("the first crossing within a tick wins, and second place never gets an escape record", () => {
    for (const first of [true, false]) {
      const { r, rival } = duel();
      r.car.speed = rival.speed = 43;
      r.car.s = LENGTH - (first ? 0.06 : 0.28);
      rival.s = LENGTH - (first ? 0.28 : 0.06);
      step(r, gas);
      expect(r.status).toBe(first ? "escaped" : "outrun");
      expect(improve(blank(), r).fastest).toBe(first);
      expect(r.car.s).toBe(LENGTH);
      expect(rival.s).toBe(LENGTH);
    }
  });

  test("the event loads with independent times, scores and driving assists", () => {
    expect(restore(JSON.stringify({ ...defaults(), event: "duel" }), defaults()).event).toBe(
      "duel",
    );
    const r = newDuel();
    expect(duelGap(r)).toBe("Level");
    r.car.s += 19;
    expect(duelGap(r)).toBe("19 m ahead");
    for (const mode of ["arcade", "expert"] as const)
      for (const air of [false, true])
        for (const tuned of [false, true]) {
          const run = newDuel(mode, air, tuned ? { ...STOCK, engine: 1 } : STOCK);
          expect(boardOf(run)).toBe(boardFor(mode, air, "duel", tuned));
          expect(boardOf(run)).not.toBe(boardFor(mode, air, "takedown", tuned));
        }
  });

  test("there is a line to win and the opponent will finish unattended", () => {
    const a = newDuel();
    const drive = brawler({ fight: true, react: 12 });
    while (a.status === "running") step(a, drive(a));
    expect(a.status).toBe("escaped");
    const { r, rival } = duel();
    while (r.status === "running") step(r, idle);
    expect(r.status).toBe("outrun");
    expect(rival.s).toBe(LENGTH);
    expect(r.car.s).toBeLessThan(200);
  });
});
