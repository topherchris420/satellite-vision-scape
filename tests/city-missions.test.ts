import { describe, expect, test } from "bun:test";
import { Game } from "../src/game/Game";
import { CityLife, LIFE_KEY, parseWallet } from "../src/game/city/CityLife";
import { MISSIONS, CONTACTS, type MissionDef } from "../src/game/city/CityMissions";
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
  test("each contact offers their first job, the next unlocks after it, and none start during the tail", () => {
    const c = city();
    try {
      expect(c.jobs.available().map((m) => m.id).sort()).toEqual(["antenna-run", "cold-chain", "false-positive", "flour-run"]);
      expect(MISSIONS).toHaveLength(8);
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
      c.run(86);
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
