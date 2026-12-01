import { describe, expect, test } from "bun:test";
import { Game } from "../src/game/Game";
import { CityLife, LIFE_KEY, RAM, parseWallet } from "../src/game/city/CityLife";
import { MISSIONS, CONTACTS, alongRoute, cornersBetween, type MissionDef } from "../src/game/city/CityMissions";
import { CityStoryLayer } from "../src/game/campaign/CityStoryLayer";
import { BAKERY_KEY } from "../src/game/campaign/bakery";
import { CITY_DISTRICT } from "../src/game/world/buildCityWorld";
import { GameplayState } from "../src/game/core/GameState";
import type { Vehicle } from "../src/game/vehicles/Vehicle";

function city(saves = new Map<string, string>()) {
  const storage = {
    getItem: (k: string) => saves.get(k) ?? null,
    setItem: (k: string, v: string) => void saves.set(k, v),
    removeItem: (k: string) => void saves.delete(k),
  };
  const game = new Game({ visuals: false, district: CITY_DISTRICT, storage });
  const life = new CityLife(game, { storage, ambient: true });
  const mission = new CityStoryLayer(game, storage, undefined, life);
  const jobs = life.missions!;
  const frame = () => game.frame(1 / 30, { simulate: true, camera: null, establishing: false });
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds * 30; i++) {
      each?.();
      frame();
    }
  };
  const until = (done: () => boolean, seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds * 30 && !done(); i++) {
      each?.();
      frame();
    }
    return done();
  };
  const press = (code: string) => {
    game.input.keyDown(code);
    frame();
    game.input.keyUp(code);
  };
  const def = (id: string) => MISSIONS.find((m) => m.id === id)!;
  /** Walk up to the contact, hear the offer and take it. */
  const take = (id: string) => {
    const m = def(id);
    game.teleportPlayer(m.giver.x, m.giver.z, 0);
    frame();
    expect(game.interaction.prompt?.label).toBe(`${m.giver.name}: ${m.title}`);
    press("KeyE");
    expect(jobs.dialog?.title).toBe(m.title);
    jobs.dialog!.accept();
    expect(jobs.active?.def.id).toBe(id);
    return m;
  };
  const board = (v: Vehicle) => {
    game.teleportPlayer(v.physics.x - Math.cos(v.physics.yaw) * 2.2, v.physics.z + Math.sin(v.physics.yaw) * 2.2, v.physics.yaw);
    expect(until(() => game.interaction.promptTarget === v.id, 6)).toBe(true);
    press("KeyE");
    expect(until(() => game.interaction.state === GameplayState.Driving, 8)).toBe(true);
  };
  const getOut = () => {
    press("KeyE");
    expect(until(() => game.interaction.state === GameplayState.OnFoot, 12)).toBe(true);
  };
  const dispose = () => {
    mission.dispose();
    life.dispose();
    game.dispose();
  };
  return { game, life, jobs, mission, saves, frame, run, until, press, take, board, getOut, def, dispose };
}

/** Finish every job before `id` in its contact's line. */
function unlock(c: ReturnType<typeof city>, id: string) {
  let m: MissionDef | undefined = c.def(id);
  const chain: string[] = [];
  while (m?.requires) {
    chain.push(m.requires);
    m = c.def(m.requires);
  }
  for (const r of chain) c.life.wallet.paid.push(`mission:${r}`);
}

describe("San Fierro street jobs", () => {
  test("at Christopher's own car beside a contact's ring, E gets in; on the ring it hears the offer", () => {
    const c = city();
    try {
      // The research wagon waits at the lab kerb, its driver's door 1.7 m from Ines' ring.
      const wagon = c.mission.wagon;
      const ines = CONTACTS.rain;
      c.game.teleportPlayer(wagon.physics.x - 2.2, wagon.physics.z, 0);
      c.frame();
      expect(Math.hypot(c.game.player.position.x - ines.x, c.game.player.position.z - ines.z)).toBeLessThan(2.4);
      expect(c.game.interaction.promptTarget).toBe(wagon.id);
      c.board(wagon);
      expect(c.game.interaction.driven).toBe(wagon);
      expect(c.jobs.dialog).toBeNull();
      c.getOut();
      c.game.teleportPlayer(ines.x, ines.z, 0);
      c.frame();
      expect(c.game.interaction.prompt?.label).toBe("Ines Calder: False Positive");
    } finally {
      c.dispose();
    }
  });

  test("each contact offers their first job, the next unlocks after it, and none start during the tail", () => {
    const c = city();
    try {
      expect(c.jobs.available().map((m) => m.id).sort()).toEqual([
        "antenna-run",
        "cold-chain",
        "convoy",
        "false-positive",
        "fare-game",
        "flour-run",
        "repo-job",
        "stunt-double",
      ]);
      expect(MISSIONS).toHaveLength(18);
      expect(Object.keys(CONTACTS)).toHaveLength(8);
      for (const m of MISSIONS) expect(m.giver.name).toBe(CONTACTS[m.strand].name);
      c.life.wallet.paid.push("mission:cold-chain");
      expect(c.jobs.available().map((m) => m.id)).toContain("lunch-rush");
      // Nico's van on the move: the street jobs wait.
      c.saves.set(BAKERY_KEY, JSON.stringify({ version: 1, checkpoint: "departure" }));
      c.mission.syncSavedProgress();
      expect(c.mission.phase).toBe("board");
      expect(c.jobs.free).toBe(false);
      expect(c.jobs.start(c.def("antenna-run"))).toBe(false);
    } finally {
      c.dispose();
    }
  });

  test("Cold Chain: to Cold Store 9 and back to Harbor Table, against the clock, crates intact", () => {
    const c = city();
    try {
      c.take("cold-chain");
      const truck = c.jobs.active!.vehicle!;
      expect(truck.id).toBe("MORA-1");
      c.board(truck);
      expect(c.jobs.stage?.kind).toBe("goto");
      truck.place(-64.8, -73, Math.PI);
      c.run(0.5);
      expect(c.jobs.stage?.kind).toBe("hold");
      c.run(5.5);
      expect(c.jobs.stage?.kind).toBe("goto");
      truck.place(-8.4, 216, 0);
      c.run(0.5);
      expect(c.jobs.active).toBeNull();
      expect(c.life.cash).toBe(750);
      expect(c.life.banner?.title).toBe("MISSION COMPLETE");
      expect(c.jobs.done("cold-chain")).toBe(true);
      expect(parseWallet(c.saves.get(LIFE_KEY)!).paid).toContain("mission:cold-chain");
      expect(c.jobs.available().map((m) => m.id)).toContain("lunch-rush");
    } finally {
      c.dispose();
    }
  });

  test("Cold Chain fails on the clock or when the crates are smashed", () => {
    const c = city();
    try {
      c.take("cold-chain");
      c.board(c.jobs.active!.vehicle!);
      c.run(66);
      expect(c.jobs.active).toBeNull();
      expect(c.life.banner?.title).toBe("MISSION FAILED");
      expect(c.game.vehicles.vehicles.some((v) => v.id === "MORA-1")).toBe(true);
      c.getOut();
      c.run(0.2);
      c.take("cold-chain");
      // The old truck was left behind with the player; the new one is a fresh job vehicle.
      const truck = c.jobs.active!.vehicle!;
      truck.damage(35);
      c.run(0.1);
      expect(c.jobs.active).toBeNull();
      expect(c.life.banner?.detail).toContain("smashed");
      expect(c.jobs.done("cold-chain")).toBe(false);
    } finally {
      c.dispose();
    }
  });

  test("Lunch Rush: five downtown stops in order in any car", () => {
    const c = city();
    try {
      unlock(c, "lunch-rush");
      const m = c.take("lunch-rush");
      const car = c.life.parked[0];
      c.board(car);
      const stage = m.stages[0];
      if (stage.kind !== "checkpoints") throw new Error("checkpoints");
      // Out of order does not count.
      car.place(stage.points[2].x, stage.points[2].z, 0);
      c.run(0.3);
      expect(c.jobs.active?.checkpoint).toBe(0);
      for (const p of stage.points) {
        car.place(p.x, p.z, 0);
        c.run(0.3);
      }
      expect(c.jobs.done("lunch-rush")).toBe(true);
    } finally {
      c.dispose();
    }
  });

  test("Antenna Run: four parts found on foot", () => {
    const c = city();
    try {
      const m = c.take("antenna-run");
      const stage = m.stages[0];
      if (stage.kind !== "collect") throw new Error("collect");
      for (const it of stage.items) {
        c.game.teleportPlayer(it.x, it.z, 0);
        c.run(0.2);
      }
      expect(c.jobs.done("antenna-run")).toBe(true);
      expect(c.life.cash).toBe(700);
    } finally {
      c.dispose();
    }
  });

  test("Static: the jamming van runs, is stopped by damage, and the jammer is pulled out", () => {
    const c = city();
    try {
      unlock(c, "static");
      c.take("static");
      c.board(c.jobs.active!.vehicle!);
      expect(c.jobs.stage?.kind).toBe("chase");
      const van = c.jobs.active!.target!.vehicle;
      const start = van.physics.z;
      c.run(4);
      expect(van.physics.z).toBeGreaterThan(start + 10);
      van.damage(75);
      c.run(0.2);
      expect(c.jobs.stage?.kind).toBe("goto");
      c.getOut();
      c.game.teleportPlayer(van.physics.x - 2.5, van.physics.z, 0);
      c.run(0.3);
      expect(c.jobs.done("static")).toBe(true);
      expect(c.game.vehicles.vehicles.some((v) => v.id === "NOISE-1")).toBe(false);
    } finally {
      c.dispose();
    }
  });

  test("Static fails when the van reaches its depot", () => {
    const c = city();
    try {
      unlock(c, "static");
      c.take("static");
      c.board(c.jobs.active!.vehicle!);
      expect(c.until(() => c.jobs.active === null, 150)).toBe(true);
      expect(c.life.banner?.detail).toContain("got away");
    } finally {
      c.dispose();
    }
  });

  test("False Positive: the cab waits, is tailed to Market Avenue, and the handover is photographed", () => {
    const c = city();
    try {
      c.take("false-positive");
      const car = c.mission.wagon;
      c.board(car);
      const cab = c.jobs.active!.target!;
      c.run(2);
      expect(cab.waiting).toBe(true);
      expect(cab.vehicle.physics.speed).toBeLessThan(0.3);
      // Pull up behind it, then shadow it 30 m back.
      expect(
        c.until(() => c.jobs.stage?.kind === "photo", 120, () => {
          const p = cab.vehicle.physics;
          const back = { x: p.x - Math.sin(p.yaw) * 30, z: p.z - Math.cos(p.yaw) * 30 };
          if (Math.hypot(car.physics.x - back.x, car.physics.z - back.z) > 3) car.place(back.x, back.z, p.yaw);
        }),
      ).toBe(true);
      c.getOut();
      const s = c.jobs.stage!;
      if (s.kind !== "photo") throw new Error("photo");
      c.game.teleportPlayer(s.at.x, s.at.z - 8, 0);
      c.game.camera.yaw = 0;
      c.run(2.5);
      expect(c.jobs.done("false-positive")).toBe(true);
    } finally {
      c.dispose();
    }
  });

  test("False Positive fails if the cab spots you riding its bumper", () => {
    const c = city();
    try {
      c.take("false-positive");
      const car = c.mission.wagon;
      c.board(car);
      const cab = c.jobs.active!.target!;
      expect(
        c.until(() => c.jobs.active === null, 40, () => {
          const p = cab.vehicle.physics;
          car.place(p.x - Math.sin(p.yaw) * 8, p.z - Math.cos(p.yaw) * 8, p.yaw);
        }),
      ).toBe(true);
      expect(c.life.banner?.detail).toContain("spotted");
    } finally {
      c.dispose();
    }
  });

  test("Clean Getaway: the precinct's cruiser, three stars lost, the log at the lab", () => {
    const c = city();
    try {
      unlock(c, "clean-getaway");
      c.take("clean-getaway");
      const cruiser = c.jobs.active!.vehicle!;
      expect(cruiser.id).toBe("SFPD-L1");
      c.board(cruiser);
      c.run(0.2);
      expect(c.jobs.stage?.kind).toBe("escape");
      expect(c.life.stars).toBeGreaterThanOrEqual(3);
      c.life.attention.reset();
      c.run(0.2);
      expect(c.jobs.stage?.kind).toBe("goto");
      cruiser.place(-8.4, 4, 0);
      c.run(0.3);
      expect(c.jobs.done("clean-getaway")).toBe(true);
    } finally {
      c.dispose();
    }
  });

  test("The Witness: Marisol picked up at the motel and driven to the lab under pursuit, or failed in a wreck", () => {
    const c = city();
    try {
      unlock(c, "the-witness");
      c.take("the-witness");
      const car = c.life.parked[0];
      c.board(car);
      car.place(-64.8, 111.5, Math.PI);
      c.run(0.3);
      expect(c.jobs.stage?.kind).toBe("hold");
      c.run(3.3);
      expect(c.jobs.stage?.kind).toBe("goto");
      expect(c.life.stars).toBeGreaterThanOrEqual(2);
      expect(c.jobs.active!.vehicle).toBe(car);
      car.damage(80);
      c.run(0.1);
      expect(c.jobs.active).toBeNull();
      expect(c.life.banner?.detail).toContain("Marisol");
    } finally {
      c.dispose();
    }
    const again = city();
    try {
      unlock(again, "the-witness");
      again.take("the-witness");
      const car = again.life.parked[1];
      again.board(car);
      car.place(-64.8, 111.5, Math.PI);
      again.run(3.8);
      car.place(-8.4, 4, 0);
      again.run(0.3);
      expect(again.jobs.done("the-witness")).toBe(true);
    } finally {
      again.dispose();
    }
  });

  test("Flour Run: beat the rival van to the mill, or watch it win", () => {
    const c = city();
    try {
      c.take("flour-run");
      const van = c.life.roundsVan!;
      c.board(van);
      expect(c.jobs.stage?.kind).toBe("race");
      van.place(64.8, 111.5, 0);
      c.run(0.3);
      expect(c.jobs.done("flour-run")).toBe(true);
    } finally {
      c.dispose();
    }
    const slow = city();
    try {
      slow.take("flour-run");
      slow.board(slow.life.roundsVan!);
      expect(slow.until(() => slow.jobs.active === null, 120)).toBe(true);
      expect(slow.life.banner?.detail).toContain("first");
    } finally {
      slow.dispose();
    }
  });

  test("being knocked out fails a job, and finished jobs are not offered again after a reload", () => {
    const c = city();
    try {
      c.take("antenna-run");
      c.life.damagePlayer(500, "test");
      expect(c.jobs.active).toBeNull();
      expect(c.life.banner?.title).toBe("KNOCKED OUT");
      c.life.wallet.paid.push("mission:antenna-run");
      c.life.earn(1);
    } finally {
      c.dispose();
    }
    const reloaded = city(c.saves);
    try {
      expect(reloaded.jobs.available().map((m) => m.id)).toContain("static");
      expect(reloaded.jobs.available().map((m) => m.id)).not.toContain("antenna-run");
    } finally {
      reloaded.dispose();
    }
  });
});

/** Put a car somewhere already moving: `speed` m/s along `yaw`. */
function moving(car: Vehicle, x: number, z: number, yaw: number, speed: number) {
  car.place(x, z, yaw);
  car.physics.vx = Math.sin(yaw) * speed;
  car.physics.vz = Math.cos(yaw) * speed;
}

describe("San Fierro street jobs: the second batch", () => {
  test("a job's quarry takes damage from every solid knock, once per collision, though nobody can steal it", () => {
    const c = city();
    try {
      unlock(c, "static");
      c.take("static");
      const rex = c.jobs.active!.vehicle!;
      c.board(rex);
      const van = c.jobs.active!.target!.vehicle;
      expect(c.life.locked.has(van)).toBe(true);
      const p = van.physics;
      const knock = (speed: number) =>
        c.game.events.emit("impact", { x: p.x, y: 0.5, z: p.z, speed, vehicleId: rex.id, other: "vehicle", otherVehicleId: van.id });
      // A shove from its bumper at a few metres a second counts (it used to do nothing below 4 m/s).
      knock(3);
      expect(van.health).toBeCloseTo(100 - (3 - RAM.threshold) * RAM.damage, 5);
      // A second contact in the same collision is the same knock.
      knock(3);
      expect(van.health).toBeCloseTo(100 - (3 - RAM.threshold) * RAM.damage, 5);
      c.run(RAM.cooldown + 0.05);
      knock(10);
      expect(van.health).toBeCloseTo(100 - (3 - RAM.threshold) * RAM.damage - (10 - RAM.threshold) * RAM.damage, 5);
      // Christopher's own car only feels the hard ones.
      expect(rex.health).toBeGreaterThanOrEqual(100 - (10 - 5) * 2 - 0.001);
    } finally {
      c.dispose();
    }
  });

  test("Blind Spots: only a car at speed flattens a mast, and the first one is reported", () => {
    const c = city();
    try {
      unlock(c, "blind-spots");
      const m = c.take("blind-spots");
      const stage = m.stages[1];
      if (stage.kind !== "collect") throw new Error("collect");
      // On foot, standing at a mast: nothing.
      c.game.teleportPlayer(stage.items[0].x, stage.items[0].z, 0);
      c.run(0.3);
      expect(c.jobs.stage?.kind).toBe("enter");
      // Christopher's own wagon: taking it is no crime.
      const car = c.mission.wagon;
      c.board(car);
      expect(c.jobs.stage?.kind).toBe("collect");
      // Rolling into it is not enough.
      moving(car, stage.items[0].x, stage.items[0].z - 1, 0, 3);
      c.run(0.1);
      expect(c.jobs.active!.collected[0]).toBe(false);
      expect(c.life.stars).toBe(0);
      for (const [i, it] of stage.items.entries()) {
        moving(car, it.x, it.z - 1, 0, 12);
        c.run(0.1);
        if (i === 0) expect(c.life.stars).toBeGreaterThanOrEqual(1);
      }
      expect(c.jobs.done("blind-spots")).toBe(true);
    } finally {
      c.dispose();
    }
  });

  test("Repo Job: the owner calls it in, and the yard waits until the police have lost you", () => {
    const c = city();
    try {
      c.take("repo-job");
      const car = c.jobs.active!.vehicle!;
      expect(car.id).toBe("REPO-4");
      c.board(car);
      c.run(0.2);
      expect(c.life.stars).toBeGreaterThanOrEqual(1);
      expect(c.jobs.stage?.kind).toBe("goto");
      car.place(-80.2, -121, Math.PI);
      c.run(0.5);
      expect(c.jobs.active).not.toBeNull();
      expect(c.jobs.detail).toContain("Lose the police");
      c.life.attention.reset();
      c.run(0.3);
      expect(c.jobs.done("repo-job")).toBe(true);
    } finally {
      c.dispose();
    }
    const dented = city();
    try {
      dented.take("repo-job");
      const car = dented.jobs.active!.vehicle!;
      dented.board(car);
      car.damage(25);
      dented.run(0.1);
      expect(dented.jobs.active).toBeNull();
      expect(dented.life.banner?.detail).toContain("dents");
    } finally {
      dented.dispose();
    }
  });

  test("Scrap Value: the cut-and-shut leaves when you arrive, folds when wrecked, and burns where it stops", () => {
    const c = city();
    try {
      unlock(c, "scrap-value");
      c.take("scrap-value");
      const tow = c.jobs.active!.vehicle!;
      c.board(tow);
      const sham = c.jobs.active!.target!;
      expect(sham.vehicle.health).toBe(60);
      c.run(2);
      expect(sham.waiting).toBe(true);
      expect(c.jobs.detail).toContain("leaves when");
      tow.place(68.5, -140, 0);
      c.run(3);
      expect(sham.waiting).toBe(false);
      expect(sham.vehicle.physics.z).toBeGreaterThan(-95);
      sham.vehicle.damage(60);
      c.run(0.2);
      expect(c.jobs.done("scrap-value")).toBe(true);
      expect(c.game.vehicles.vehicles.some((v) => v.id === "SHAM-1")).toBe(true);
      // Long gone: the wreck is cleared away.
      tow.place(-80, 200, 0);
      c.run(0.2);
      expect(c.game.vehicles.vehicles.some((v) => v.id === "SHAM-1")).toBe(false);
    } finally {
      c.dispose();
    }
    const late = city();
    try {
      unlock(late, "scrap-value");
      late.take("scrap-value");
      const tow = late.jobs.active!.vehicle!;
      late.board(tow);
      tow.place(68.5, -140, 0);
      const sham = late.jobs.active!.target!.vehicle;
      // Follow it at a distance and never touch it.
      expect(
        late.until(() => late.jobs.active === null, 120, () => {
          const p = sham.physics;
          if (Math.hypot(tow.physics.x - p.x, tow.physics.z - p.z) > 70) tow.place(p.x - Math.sin(p.yaw) * 40, p.z - Math.cos(p.yaw) * 40, p.yaw);
        }),
      ).toBe(true);
      expect(late.life.banner?.detail).toContain("auction");
    } finally {
      late.dispose();
    }
  });

  test("Stunt Double: a real jump off the Harbor Avenue ramp clears 18 m; a short one is counted, not passed", () => {
    const c = city();
    try {
      c.take("stunt-double");
      const hero = c.jobs.active!.vehicle!;
      expect(hero.id).toBe("HERO-1");
      c.board(hero);
      expect(c.jobs.stage?.kind).toBe("stunt");
      // A short hop first.
      c.life.stunts++;
      c.life.lastStunt = { distance: 12.4, air: 0.6, ramp: 0, vehicle: hero };
      c.run(0.1);
      expect(c.jobs.active).not.toBeNull();
      expect(c.jobs.detail).toBe("Best 12 of 18 m");
      // Then flat out up the median and over the ramp.
      hero.place(0, 42, 0);
      c.game.input.keyDown("KeyW");
      const landed = c.until(() => c.jobs.active === null, 14);
      c.game.input.keyUp("KeyW");
      expect(landed).toBe(true);
      expect(c.life.lastStunt!.distance).toBeGreaterThanOrEqual(18);
      expect(c.jobs.done("stunt-double")).toBe(true);
    } finally {
      c.dispose();
    }
  });

  test("Chase Scene: thirty seconds above 50 km/h, and failing when the car slows for too long", () => {
    const c = city();
    try {
      unlock(c, "chase-scene");
      c.take("chase-scene");
      const hero = c.jobs.active!.vehicle!;
      c.board(hero);
      // Slow to start with is fine: the take begins once the car is up to speed.
      c.run(5);
      expect(c.jobs.active).not.toBeNull();
      let z = 400;
      expect(
        c.until(() => c.jobs.active === null, 40, () => {
          z -= 15 / 30;
          moving(hero, -106, z, Math.PI, 15);
        }),
      ).toBe(true);
      expect(c.jobs.done("chase-scene")).toBe(true);
    } finally {
      c.dispose();
    }
    const slow = city();
    try {
      unlock(slow, "chase-scene");
      slow.take("chase-scene");
      const hero = slow.jobs.active!.vehicle!;
      slow.board(hero);
      let z = 400;
      slow.run(4, () => {
        z -= 15 / 30;
        moving(hero, -106, z, Math.PI, 15);
      });
      expect(slow.jobs.active?.started).toBe(true);
      hero.place(-106, z, Math.PI);
      slow.run(3.5);
      expect(slow.jobs.active).toBeNull();
      expect(slow.life.banner?.detail).toContain("Too slow");
    } finally {
      slow.dispose();
    }
  });

  test("The Big Finish: two stars, the Market Avenue ramp only, then lose the police", () => {
    const c = city();
    try {
      unlock(c, "big-finish");
      c.take("big-finish");
      const hero = c.jobs.active!.vehicle!;
      c.board(hero);
      c.run(0.2);
      expect(c.life.stars).toBeGreaterThanOrEqual(2);
      expect(c.jobs.stage?.kind).toBe("stunt");
      c.life.stunts++;
      c.life.lastStunt = { distance: 24, air: 1.1, ramp: 0, vehicle: hero };
      c.run(0.1);
      expect(c.jobs.stage?.kind).toBe("stunt");
      c.life.stunts++;
      c.life.lastStunt = { distance: 21, air: 1, ramp: 3, vehicle: hero };
      c.run(0.1);
      expect(c.jobs.stage?.kind).toBe("escape");
      c.life.attention.reset();
      c.run(0.2);
      expect(c.jobs.done("big-finish")).toBe(true);
    } finally {
      c.dispose();
    }
  });

  test("Fare Game: three fares picked up and dropped on the clock, or a fare lost to the clock", () => {
    const c = city();
    try {
      const m = c.take("fare-game");
      const cab = c.jobs.active!.vehicle!;
      expect(cab.id).toBe("CAB-9");
      c.board(cab);
      for (const s of m.stages.slice(1)) {
        expect(c.jobs.stage?.text).toBe(s.text);
        if (s.kind === "goto" && s.at !== "target") {
          cab.place(s.at.x, s.at.z, 0);
          c.run(0.2);
        } else if (s.kind === "hold") c.run(s.seconds + 0.2);
      }
      expect(c.jobs.done("fare-game")).toBe(true);
    } finally {
      c.dispose();
    }
    const late = city();
    try {
      late.take("fare-game");
      const cab = late.jobs.active!.vehicle!;
      late.board(cab);
      cab.place(80.2, 112, 0);
      late.run(2);
      expect(late.jobs.stage?.text).toContain("Union Hotel");
      late.run(56);
      expect(late.jobs.active).toBeNull();
      expect(late.life.banner?.detail).toContain("Out of time");
    } finally {
      late.dispose();
    }
  });

  test("Rival Rank: first to the cinema, or the Rapid Cars driver takes the fare", () => {
    const c = city();
    try {
      unlock(c, "rival-rank");
      c.take("rival-rank");
      const cab = c.jobs.active!.vehicle!;
      c.board(cab);
      expect(c.jobs.stage?.kind).toBe("race");
      cab.place(8.4, 268, Math.PI);
      c.run(0.3);
      expect(c.jobs.done("rival-rank")).toBe(true);
    } finally {
      c.dispose();
    }
    const slow = city();
    try {
      unlock(slow, "rival-rank");
      slow.take("rival-rank");
      slow.board(slow.jobs.active!.vehicle!);
      expect(slow.until(() => slow.jobs.active === null, 90)).toBe(true);
      expect(slow.life.banner?.detail).toContain("the cinema first");
    } finally {
      slow.dispose();
    }
  });

  test("Convoy: contractors come up behind the truck; drive them off and it reaches the Union Hotel", () => {
    const c = city();
    try {
      c.take("convoy");
      const car = c.life.parked[8];
      c.board(car);
      expect(c.jobs.stage?.kind).toBe("escort");
      const truck = c.jobs.active!.target!;
      expect(truck.waiting).toBe(true);
      const seen = new Set<string>();
      expect(
        c.until(() => c.jobs.active === null, 150, () => {
          const p = truck.vehicle.physics;
          // Ride 14 m behind it, and wreck every raider the moment it shows.
          if (Math.hypot(car.physics.x - p.x, car.physics.z - p.z) > 20) car.place(p.x - Math.sin(p.yaw) * 14, p.z - Math.cos(p.yaw) * 14, p.yaw);
          for (const r of c.jobs.active?.raiders ?? []) {
            seen.add(r.vehicle.id);
            if (!r.disabled) r.vehicle.damage(70);
          }
        }),
      ).toBe(true);
      expect([...seen].sort()).toEqual(["CTR-1", "CTR-2"]);
      expect(c.jobs.done("convoy")).toBe(true);
      expect(c.game.vehicles.vehicles.some((v) => v.id.startsWith("CTR-"))).toBe(false);
    } finally {
      c.dispose();
    }
  });

  test("Convoy fails when a raider is left to force the truck off the road", () => {
    const c = city();
    try {
      c.take("convoy");
      const car = c.life.parked[8];
      c.board(car);
      const truck = c.jobs.active!.target!;
      expect(
        c.until(() => c.jobs.active === null, 120, () => {
          const p = truck.vehicle.physics;
          // Keep up, from the far lane, but leave the raiders alone.
          if (Math.hypot(car.physics.x - p.x, car.physics.z - p.z) > 40) car.place(p.x + Math.cos(p.yaw) * 9, p.z - Math.sin(p.yaw) * 9 - Math.cos(p.yaw) * 20, p.yaw);
        }),
      ).toBe(true);
      expect(c.life.banner?.detail).toContain("off the road");
    } finally {
      c.dispose();
    }
  });

  test("Hold the Gate: forty-five seconds inside the ring under two stars, then lose them; leaving the ring fails", () => {
    const c = city();
    try {
      unlock(c, "hold-the-gate");
      const m = c.take("hold-the-gate");
      const guard = m.stages[3];
      if (guard.kind !== "guard") throw new Error("guard");
      const car = c.life.parked[8];
      c.board(car);
      car.place(guard.at.x, guard.at.z, Math.PI);
      c.run(0.3);
      expect(c.jobs.stage?.kind).toBe("guard");
      expect(c.life.stars).toBeGreaterThanOrEqual(2);
      // Circle inside the ring so nobody can pull Christopher out.
      let a = 0;
      expect(
        c.until(() => c.jobs.stage?.kind !== "guard", 50, () => {
          a += 0.8 / 30;
          moving(car, guard.at.x + Math.cos(a) * 7, guard.at.z + Math.sin(a) * 7, Math.atan2(-Math.sin(a), Math.cos(a)), 6);
        }),
      ).toBe(true);
      expect(c.jobs.stage?.kind).toBe("escape");
      c.life.attention.reset();
      c.run(0.2);
      expect(c.jobs.done("hold-the-gate")).toBe(true);
    } finally {
      c.dispose();
    }
    const left = city();
    try {
      unlock(left, "hold-the-gate");
      const m = left.take("hold-the-gate");
      const guard = m.stages[3];
      if (guard.kind !== "guard") throw new Error("guard");
      const car = left.life.parked[8];
      left.board(car);
      car.place(guard.at.x, guard.at.z, Math.PI);
      left.run(0.3);
      car.place(guard.at.x, guard.at.z + 60, 0);
      left.run(9);
      expect(left.jobs.active).toBeNull();
      expect(left.life.banner?.detail).toContain("left your post");
    } finally {
      left.dispose();
    }
  });
});

/**
 * A player at the keys: steer for a point, flat out, and after each knock
 * against `ram` ease off for a moment, then go again.
 */
function atTheWheel(game: Game) {
  const held = new Set<string>();
  const key = (code: string, on: boolean) => {
    if (on && !held.has(code)) {
      game.input.keyDown(code);
      held.add(code);
    } else if (!on && held.has(code)) {
      game.input.keyUp(code);
      held.delete(code);
    }
  };
  let backOff = 0;
  return {
    toward(car: Vehicle, x: number, z: number, opts: { ram?: Vehicle } = {}) {
      const p = car.physics;
      let err = Math.atan2(x - p.x, z - p.z) - p.yaw;
      while (err > Math.PI) err -= 2 * Math.PI;
      while (err < -Math.PI) err += 2 * Math.PI;
      if (opts.ram && Math.hypot(opts.ram.physics.x - p.x, opts.ram.physics.z - p.z) < 5.6) backOff = 20;
      if (backOff > 0) backOff--;
      key("KeyW", backOff === 0);
      key("KeyA", err > 0.05);
      key("KeyD", err < -0.05);
    },
    release() {
      for (const k of [...held]) key(k, false);
    },
  };
}

/** Where to aim to hit a car: just behind its tail. */
const tailOf = (v: Vehicle) => ({ x: v.physics.x - Math.sin(v.physics.yaw) * 1.5, z: v.physics.z - Math.cos(v.physics.yaw) * 1.5 });

describe("San Fierro street jobs: winnable at the wheel", () => {
  test("Static: chasing the van and ramming it from behind stops it before it gets away", () => {
    const c = city();
    try {
      unlock(c, "static");
      c.take("static");
      const rex = c.jobs.active!.vehicle!;
      c.board(rex);
      const wheel = atTheWheel(c.game);
      const stopped = c.until(() => c.jobs.stage?.kind !== "chase", 90, () => {
        const van = c.jobs.active?.target?.vehicle;
        if (!van) return;
        const t = tailOf(van);
        wheel.toward(rex, t.x, t.z, { ram: van });
      });
      wheel.release();
      expect(stopped).toBe(true);
      expect(c.jobs.stage?.kind).toBe("goto");
      expect(c.jobs.active!.target!.disabled).toBe(true);
    } finally {
      c.dispose();
    }
  });

  test("Scrap Value: Dot's tow truck rams the cut-and-shut to a wreck before the auction", () => {
    const c = city();
    try {
      unlock(c, "scrap-value");
      c.take("scrap-value");
      const tow = c.jobs.active!.vehicle!;
      c.board(tow);
      // Round to Bayview behind it (getting there is not the question here).
      tow.place(68.5, -140, 0);
      const wheel = atTheWheel(c.game);
      const wrecked = c.until(() => c.jobs.active === null, 120, () => {
        const sham = c.jobs.active?.target?.vehicle;
        if (!sham) return;
        const t = tailOf(sham);
        wheel.toward(tow, t.x, t.z, { ram: sham });
      });
      wheel.release();
      expect(wrecked).toBe(true);
      expect(c.jobs.done("scrap-value")).toBe(true);
    } finally {
      c.dispose();
    }
  });

  test("Convoy: each contractor that reaches the truck can be rammed off it at the wheel in time", () => {
    const c = city();
    try {
      c.take("convoy");
      const car = c.mission.wagon;
      c.board(car);
      car.place(68.5, -80, 0);
      const wheel = atTheWheel(c.game);
      let driving = false;
      const rammedOff = new Set<string>();
      const delivered = c.until(() => c.jobs.active === null, 150, () => {
        const a = c.jobs.active;
        if (!a?.target) return;
        const truck = a.target.vehicle.physics;
        // A contractor closing on the truck: take the wheel and ram it until it stops.
        const raider = c.jobs.raiders.find((r) => Math.hypot(r.vehicle.physics.x - truck.x, r.vehicle.physics.z - truck.z) < 30)?.vehicle;
        if (raider) {
          if (!driving) {
            // Come up behind it, as a player riding with the truck would be.
            const rp = raider.physics;
            car.place(rp.x - Math.sin(rp.yaw) * 14, rp.z - Math.cos(rp.yaw) * 14, rp.yaw);
            car.physics.vx = rp.vx;
            car.physics.vz = rp.vz;
            driving = true;
          }
          const t = tailOf(raider);
          wheel.toward(car, t.x, t.z, { ram: raider });
          return;
        }
        if (driving) {
          wheel.release();
          driving = false;
        }
        for (const r of a.raiders) if (r.disabled) rammedOff.add(r.vehicle.id);
        // Otherwise ride along 16 m behind the truck.
        if (!a.target.waiting) car.place(truck.x - Math.sin(truck.yaw) * 16, truck.z - Math.cos(truck.yaw) * 16, truck.yaw);
        else if (Math.hypot(car.physics.x - truck.x, car.physics.z - truck.z) > 30) car.place(truck.x, truck.z - 20, 0);
      });
      wheel.release();
      expect(delivered).toBe(true);
      expect(c.jobs.done("convoy")).toBe(true);
      expect([...rammedOff].length).toBeGreaterThanOrEqual(1);
    } finally {
      c.dispose();
    }
  });

  test("Hold the Gate: circling inside the ring at the keys holds it for 45 s while the police ram", () => {
    const c = city();
    try {
      unlock(c, "hold-the-gate");
      const m = c.take("hold-the-gate");
      const guard = m.stages[3];
      if (guard.kind !== "guard") throw new Error("guard");
      const car = c.mission.wagon;
      c.board(car);
      car.place(guard.at.x, guard.at.z, Math.PI / 2);
      c.run(0.3);
      expect(c.jobs.stage?.kind).toBe("guard");
      expect(c.life.stars).toBeGreaterThanOrEqual(2);
      // Round a 9.5 m circle at walking-pace-plus, never stopping long enough to be pulled out.
      car.place(guard.at.x + 9.5, guard.at.z, 0);
      const held = new Set<string>();
      const key = (k: string, on: boolean) => {
        if (on && !held.has(k)) {
          c.game.input.keyDown(k);
          held.add(k);
        } else if (!on && held.has(k)) {
          c.game.input.keyUp(k);
          held.delete(k);
        }
      };
      const done = c.until(() => c.jobs.stage?.kind !== "guard", 60, () => {
        const p = car.physics;
        const ang = Math.atan2(p.z - guard.at.z, p.x - guard.at.x) + 1.2;
        let err = Math.atan2(guard.at.x + Math.cos(ang) * 9.5 - p.x, guard.at.z + Math.sin(ang) * 9.5 - p.z) - p.yaw;
        while (err > Math.PI) err -= 2 * Math.PI;
        while (err < -Math.PI) err += 2 * Math.PI;
        key("KeyW", p.speed < 5);
        key("KeyA", err > 0.08);
        key("KeyD", err < -0.08);
      });
      for (const k of [...held]) key(k, false);
      expect(done).toBe(true);
      expect(c.jobs.stage?.kind).toBe("escape");
      expect(c.life.alive).toBe(true);
    } finally {
      c.dispose();
    }
  });
});
