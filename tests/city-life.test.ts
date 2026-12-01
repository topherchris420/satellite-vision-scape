import { describe, expect, test } from "bun:test";
import { Game } from "../src/game/Game";
import { CityLife, LIFE_KEY, parseWallet } from "../src/game/city/CityLife";
import { CityStoryLayer } from "../src/game/campaign/CityStoryLayer";
import { BAKERY_KEY } from "../src/game/campaign/bakery";
import {
  DROPS,
  PICKUPS,
  PLACES,
  RECEIPTS,
  RESPRAY,
  STREET_GRAPH,
  clearLine,
  insideBlock,
  streetRoute,
} from "../src/game/city/streets";
import { AVENUE, CITY_BLOCKS, CITY_BOUNDS, CITY_DISTRICT } from "../src/game/world/buildCityWorld";
import { GameplayState } from "../src/game/core/GameState";

function memory(saves = new Map<string, string>()) {
  return {
    saves,
    getItem: (k: string) => saves.get(k) ?? null,
    setItem: (k: string, v: string) => void saves.set(k, v),
    removeItem: (k: string) => void saves.delete(k),
  };
}

function city(saves = new Map<string, string>()) {
  const storage = memory(saves);
  const game = new Game({ visuals: false, district: CITY_DISTRICT, storage });
  const life = new CityLife(game, { storage, ambient: true });
  const mission = new CityStoryLayer(game, storage, undefined, life);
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
  const dispose = () => {
    mission.dispose();
    life.dispose();
    game.dispose();
  };
  return { game, life, mission, storage, saves, frame, run, until, press, dispose };
}

describe("San Fierro street life", () => {
  test("the same frames make the same street", () => {
    const snapshot = () => {
      const c = city();
      c.run(45);
      const cars = c.life.traffic!.cars.map((x) => [x.vehicle.physics.x, x.vehicle.physics.z].map((n) => n.toFixed(4)).join(","));
      const peds = c.life.peds!.all.map((p) => [p.x, p.z].map((n) => n.toFixed(4)).join(","));
      c.dispose();
      return [...cars, ...peds].join(";");
    };
    expect(snapshot()).toBe(snapshot());
  });

  test("traffic keeps circulating on the right on every avenue without jams or crashes", () => {
    const c = city();
    try {
      // The whole city moving, not only the streets near Christopher.
      c.life.traffic!.activeRadius = Infinity;
      const cars = c.life.traffic!.cars;
      expect(cars.length).toBe(35);
      const moved = cars.map(() => 0);
      const stopped = cars.map(() => 0);
      const worst = cars.map(() => 0);
      let last = cars.map((x) => ({ x: x.vehicle.physics.x, z: x.vehicle.physics.z }));
      let crashes = 0;
      c.game.events.on("impact", (e) => {
        if (e.other === "vehicle" && e.speed > 2) crashes++;
      });
      c.run(150, () => {
        cars.forEach((car, i) => {
          const p = car.vehicle.physics;
          moved[i] += Math.hypot(p.x - last[i].x, p.z - last[i].z);
          stopped[i] = p.speed < 0.3 ? stopped[i] + 1 / 30 : 0;
          worst[i] = Math.max(worst[i], stopped[i]);
          // Keep right: northbound traffic on each avenue's east half (−X), southbound on its west.
          for (const centre of [0, AVENUE.bayview, AVENUE.market]) {
            const dx = p.x - centre;
            if (Math.abs(dx) < 8 && p.z > -140 && p.z < 375 && Math.abs(Math.cos(p.yaw)) > 0.9)
              expect(Math.sign(dx)).toBe(Math.cos(p.yaw) > 0 ? -1 : 1);
          }
        });
        last = cars.map((x) => ({ x: x.vehicle.physics.x, z: x.vehicle.physics.z }));
      });
      for (const m of moved) expect(m).toBeGreaterThan(900);
      for (const w of worst) expect(w).toBeLessThan(10);
      expect(crashes).toBe(0);
    } finally {
      c.dispose();
    }
  });

  test("the street grid reaches every corner of the city and routes round the blocks", () => {
    const { nodes, edges } = STREET_GRAPH;
    const seen = new Set([0]);
    const queue = [0];
    while (queue.length)
      for (const v of edges[queue.pop()!])
        if (!seen.has(v)) {
          seen.add(v);
          queue.push(v);
        }
    expect(seen.size).toBe(nodes.length);
    // Every block has open street on at least one side.
    for (const b of CITY_BLOCKS) {
      const sides = [
        { x: b.x - b.width / 2 - 3, z: b.z },
        { x: b.x + b.width / 2 + 3, z: b.z },
        { x: b.x, z: b.z - b.depth / 2 - 3 },
        { x: b.x, z: b.z + b.depth / 2 + 3 },
      ];
      expect(sides.some((p) => !insideBlock(p.x, p.z, 0.5))).toBe(true);
    }
    for (const [from, to] of [
      [{ x: -38, z: 60 }, { x: 38, z: 140 }],
      [{ x: -106, z: -170 }, { x: 106, z: 400 }],
      [{ x: AVENUE.market, z: -120 }, { x: -91.25, z: 285.75 }],
    ]) {
      const route = streetRoute(from, to);
      let at = from;
      for (const wp of route) {
        expect(clearLine(at, wp, 0.4)).toBe(true);
        at = wp;
      }
      expect(route.at(-1)).toEqual(to);
    }
    // The city is several times the size of the original avenue.
    const { halfWidth, minZ, maxZ } = CITY_BOUNDS;
    expect((2 * halfWidth * (maxZ - minZ)) / (90 * 283)).toBeGreaterThan(5);
    expect(CITY_BLOCKS.length).toBe(88);
  });

  test("traffic far from Christopher waits where it is and drives on when he comes back", () => {
    const c = city();
    try {
      const far = c.life.traffic!.cars.find((x) => Math.hypot(x.vehicle.physics.x - c.game.player.position.x, x.vehicle.physics.z - c.game.player.position.z) > 330)!;
      const at = { x: far.vehicle.physics.x, z: far.vehicle.physics.z };
      c.run(5);
      expect(Math.hypot(far.vehicle.physics.x - at.x, far.vehicle.physics.z - at.z)).toBeLessThan(0.5);
      c.game.teleportPlayer(far.vehicle.physics.x + 14, far.vehicle.physics.z, 0);
      c.run(5);
      expect(Math.hypot(far.vehicle.physics.x - at.x, far.vehicle.physics.z - at.z)).toBeGreaterThan(10);
    } finally {
      c.dispose();
    }
  });

  test("standing in front of traffic stops it, and taking the car throws the driver out", () => {
    const c = city();
    try {
      const car = c.life.traffic!.cars.find((x) => x.vehicle.physics.x === -4 || Math.abs(x.vehicle.physics.x + 4) < 0.5)!;
      const v = car.vehicle;
      // Step out in front of it on its lane.
      const ahead = v.physics.z + 34;
      c.game.teleportPlayer(-4, ahead, Math.PI);
      expect(c.until(() => v.physics.speed < 0.3 && Math.abs(v.physics.z - ahead) < 14, 12)).toBe(true);
      expect(v.physics.z + v.spec.collider.halfLength).toBeLessThan(ahead - 0.5);
      // Round to the driver's door (right-hand drive: the kerb side) and take it.
      c.game.teleportPlayer(v.physics.x - 2.2, v.physics.z, 0);
      c.frame();
      expect(c.game.interaction.prompt?.label).toBeTruthy();
      c.press("KeyE");
      expect(c.until(() => c.game.interaction.driven === v, 8)).toBe(true);
      expect(car.released).toBe(true);
      const driver = c.life.peds!.all.find((p) => p.spec.id === car.driverId)!;
      expect(driver.boarded).toBe(false);
      expect(driver.active).toBe(true);
      expect(c.life.stars).toBeGreaterThanOrEqual(2);
    } finally {
      c.dispose();
    }
  });

  test("one star: the police come and make an arrest; the precinct keeps the fine and the gun", () => {
    const c = city();
    try {
      c.life.report("assault", true);
      expect(c.life.stars).toBe(1);
      expect(c.until(() => c.life.police!.cruisers.some((x) => x.active), 6)).toBe(true);
      expect(c.until(() => c.life.down?.kind === "busted", 60)).toBe(true);
      expect(c.until(() => c.life.down === null, 6)).toBe(true);
      const p = c.game.player.position;
      expect(Math.hypot(p.x - PLACES.precinct.x, p.z - PLACES.precinct.z)).toBeLessThan(0.5);
      expect(c.life.cash).toBe(250);
      expect(c.life.stars).toBe(0);
      expect(c.life.sidearm.ammo + c.life.sidearm.reserve).toBe(0);
      expect(JSON.parse(c.saves.get(LIFE_KEY)!).cash).toBe(250);
    } finally {
      c.dispose();
    }
  });

  test("from three stars the police open fire, and a knockout ends at the clinic", () => {
    const c = city();
    try {
      c.life.report("pedestrian_killed", true);
      c.life.report("pedestrian_killed", true);
      expect(c.life.stars).toBe(4);
      c.life.armour = 30;
      expect(c.until(() => c.life.armour < 30, 60)).toBe(true);
      expect(c.until(() => c.life.down !== null, 120)).toBe(true);
      expect(c.until(() => c.life.down === null, 8)).toBe(true);
      const p = c.game.player.position;
      const atClinic = Math.hypot(p.x - PLACES.clinic.x, p.z - PLACES.clinic.z) < 0.5;
      const atPrecinct = Math.hypot(p.x - PLACES.precinct.x, p.z - PLACES.precinct.z) < 0.5;
      expect(atClinic || atPrecinct).toBe(true);
      expect(c.life.health).toBe(100);
    } finally {
      c.dispose();
    }
  });

  test("the respray clears the stars once the police have lost sight, for a price", () => {
    const c = city();
    try {
      const v = c.life.parked[0];
      c.game.teleportPlayer(v.physics.x - 2.2, v.physics.z, 0);
      c.frame();
      c.press("KeyE");
      expect(c.until(() => c.game.interaction.driven === v, 8)).toBe(true);
      c.life.attention.reset();
      c.life.attention.add(1.5, "test", c.life.elapsed);
      // Seen by an officer, the bay turns you away.
      v.place(RESPRAY.x, RESPRAY.z, 0);
      c.life.lastPoliceSight = c.life.elapsed;
      c.run(0.2);
      expect(c.life.stars).toBe(2);
      expect(c.life.note?.text).toContain("police");
      // Out of sight, back in: a fresh coat.
      for (const o of c.life.police!.officers) o.place(-40, -25, 0);
      v.place(RESPRAY.x - 10, RESPRAY.z, 0);
      c.run(0.3);
      c.life.lastPoliceSight = -Infinity;
      v.place(RESPRAY.x, RESPRAY.z, 0);
      c.run(1);
      expect(c.life.stars).toBe(0);
      expect(c.life.cash).toBe(250);
      expect(c.life.banner?.title).toBe("FRESH COAT");
      // Staying in the bay does not charge again.
      c.run(1);
      expect(c.life.cash).toBe(250);
    } finally {
      c.dispose();
    }
  });

  test("pickups heal, armour, pay and come back; receipts pay once and persist", () => {
    const c = city();
    try {
      const cash = PICKUPS.find((k) => k.kind === "cash")!;
      c.game.teleportPlayer(cash.x, cash.z, 0);
      c.run(0.2);
      expect(c.life.cash).toBe(350 + cash.value);
      expect(c.life.available(cash.id)).toBe(false);
      const health = PICKUPS.find((k) => k.kind === "health")!;
      c.life.damagePlayer(70, "test");
      c.game.teleportPlayer(health.x, health.z, 0);
      c.run(0.2);
      expect(c.life.health).toBe(80);
      c.run(91);
      expect(c.life.available(cash.id)).toBe(true);
      for (const r of RECEIPTS) {
        c.game.teleportPlayer(r.x, r.z, 0);
        c.run(0.2);
      }
      expect(c.life.wallet.receipts).toHaveLength(RECEIPTS.length);
      expect(c.life.armour).toBe(100);
      const saved = parseWallet(c.saves.get(LIFE_KEY)!);
      expect(saved.receipts).toHaveLength(RECEIPTS.length);
      expect(saved.cash).toBe(c.life.cash);
    } finally {
      c.dispose();
    }
    const again = city(c.saves);
    try {
      const before = again.life.cash;
      again.game.teleportPlayer(RECEIPTS[0].x, RECEIPTS[0].z, 0);
      again.run(0.2);
      expect(again.life.cash).toBe(before);
    } finally {
      again.dispose();
    }
  });

  test("Morning Rounds: five levels of deliveries against the clock in Dawn Bread's van", () => {
    const c = city();
    try {
      const van = c.life.roundsVan!;
      c.game.teleportPlayer(van.physics.x - 2.2, van.physics.z, 0);
      c.until(() => c.game.interaction.promptTarget === van.id, 10);
      c.press("KeyE");
      expect(c.until(() => c.game.interaction.driven === van, 8)).toBe(true);
      expect(c.life.canStartRounds).toBe(true);
      c.press("KeyR");
      expect(c.life.rounds?.level).toBe(1);
      const start = c.life.cash;
      for (let level = 1; level <= 5; level++) {
        expect(c.life.rounds?.level).toBe(level);
        for (let k = 0; k < level + 2; k++) {
          const drop = c.life.dropPoint!;
          expect(DROPS).toContain(drop);
          van.place(drop.x, drop.z, 0);
          c.run(0.3);
        }
      }
      expect(c.life.rounds).toBeNull();
      expect(c.life.wallet.roundsBest).toBe(5);
      expect(c.life.cash).toBeGreaterThan(start + 2500);
    } finally {
      c.dispose();
    }
  });

  test("Morning Rounds ends when the clock runs out or the driver walks off", () => {
    const c = city();
    try {
      const van = c.life.roundsVan!;
      c.game.teleportPlayer(van.physics.x - 2.2, van.physics.z, 0);
      c.until(() => c.game.interaction.promptTarget === van.id, 10);
      c.press("KeyE");
      c.until(() => c.game.interaction.driven === van, 8);
      c.press("KeyR");
      expect(c.until(() => c.life.rounds === null, 150)).toBe(true);
      expect(c.life.banner?.title).toBe("ROUNDS OVER");
    } finally {
      c.dispose();
    }
  });

  test("Dawn Bread's van makes its run through live traffic to Harbor Table", () => {
    const c = city();
    try {
      c.saves.set(BAKERY_KEY, JSON.stringify({ version: 1, checkpoint: "departure" }));
      c.mission.syncSavedProgress();
      const wagon = c.mission.wagon;
      c.game.teleportPlayer(wagon.physics.x - 2.2, wagon.physics.z, 0);
      c.until(() => c.game.interaction.promptTarget === wagon.id, 10);
      c.press("KeyE");
      expect(c.until(() => c.mission.phase === "tail", 8)).toBe(true);
      // Shadow the van 30 m back along the kerb, as a careful driver would.
      const van = c.mission.van;
      const arrived = c.until(() => c.mission.arrived, 120, () => {
        const z = Math.max(8, van.physics.z - 30);
        if (Math.abs(wagon.physics.z - z) > 1) wagon.place(-12.6, z, 0);
      });
      expect(arrived).toBe(true);
      expect(van.physics.z).toBeGreaterThan(215);
      expect(van.health).toBeGreaterThanOrEqual(90);
      expect(c.mission.phase).not.toBe("failed");
    } finally {
      c.dispose();
    }
  });

  test("a chase near the van calls off the delivery, and a knockout fails the tail", () => {
    const c = city();
    try {
      c.saves.set(BAKERY_KEY, JSON.stringify({ version: 1, checkpoint: "departure" }));
      c.mission.syncSavedProgress();
      expect(c.mission.phase).toBe("board");
      const wagon = c.mission.wagon;
      c.game.teleportPlayer(wagon.physics.x - 2.2, wagon.physics.z, 0);
      c.frame();
      c.press("KeyE");
      expect(c.until(() => c.mission.phase === "tail", 8)).toBe(true);
      c.life.attention.add(1.6, "test", c.life.elapsed);
      c.run(0.2);
      expect(c.mission.phase).toBe("failed");
      expect(c.mission.failure).toContain("police");
      c.mission.retry();
      expect(c.life.stars).toBe(0);
      expect(c.mission.phase).toBe("board");
    } finally {
      c.dispose();
    }
  });

  test("punches knock people down and are an assault someone may report", () => {
    const c = city();
    try {
      const ped = c.life.peds!.live.find((p) => p.alive && Math.abs(p.x) > 11)!;
      c.game.teleportPlayer(ped.x, ped.z - 1, 0);
      c.frame();
      ped.place(c.game.player.position.x, c.game.player.position.z + 1.1, Math.PI);
      c.press("KeyZ");
      expect(ped.down || ped.health < ped.maxHealth).toBe(true);
      expect(c.life.stars).toBeGreaterThanOrEqual(1);
    } finally {
      c.dispose();
    }
  });

  test("someone knocked over in the road gets back up and gets out of the way", () => {
    const c = city();
    try {
      // A crosser half way over Harbor Avenue, knocked down the way a car's bumper does it.
      const ped = c.life.peds!.live.find((p) => p.alive && p.id.startsWith("crosser"))!;
      ped.place(2.7, 11, Math.PI / 2);
      ped.knockDown(2.4, 0, 0, { kind: "vehicle", id: "SF-110", driver: "ai", source: "human", x: 2.7, z: 14 });
      expect(ped.pedState).toBe("down");
      c.run(6);
      expect(ped.pedState).not.toBe("down");
      expect(ped.down).toBe(false);
      expect(Math.hypot(ped.x - 2.7, ped.z - 11)).toBeGreaterThan(2);
    } finally {
      c.dispose();
    }
  });

  test("traffic stops short of a car standing in its lane, then pulls round it", () => {
    for (const z of [70, 150]) {
      const c = city();
      try {
        const wagon = c.mission.wagon;
        c.game.teleportPlayer(wagon.physics.x - 2.2, wagon.physics.z, 0);
        c.until(() => c.game.interaction.promptTarget === wagon.id, 10);
        c.press("KeyE");
        expect(c.until(() => c.game.interaction.driven === wagon, 8)).toBe(true);
        // Stopped in the northbound lane with the handbrake on, as for someone on the crossing.
        wagon.place(-4, z, 0);
        c.game.input.keyDown("Space");
        const knocks: number[] = [];
        c.game.events.on("impact", (e) => {
          if (e.other === "vehicle" && (e.vehicleId === wagon.id || e.otherVehicleId === wagon.id) && e.speed > 1)
            knocks.push(e.speed);
        });
        const behind = c.life.traffic!.cars.filter((car) => car.vehicle.physics.x < 0 && car.vehicle.physics.x > -8 && car.vehicle.physics.z < z - 4);
        let passed = 0;
        c.run(60, () => {
          for (const car of behind) if (car.vehicle.physics.z > z + 6 && Math.abs(car.vehicle.physics.x) < 9) passed = Math.max(passed, 1);
        });
        c.game.input.keyUp("Space");
        expect(knocks).toEqual([]);
        expect(passed).toBe(1);
      } finally {
        c.dispose();
      }
    }
  });

  test("the outfitters' counter sells armour and ammunition for cash", () => {
    const c = city();
    try {
      c.game.teleportPlayer(PLACES.shop.x, PLACES.shop.z, 0);
      c.frame();
      expect(c.game.interaction.prompt?.label).toBe("Buy body armour · $150");
      c.press("KeyE");
      expect([c.life.armour, c.life.cash]).toEqual([100, 200]);
      c.frame();
      expect(c.game.interaction.prompt?.label).toBe("Fully stocked");
      c.life.sidearm.ammo = 0;
      c.life.sidearm.reserve = 0;
      c.frame();
      c.press("KeyE");
      expect([c.life.sidearm.ammo, c.life.sidearm.reserve, c.life.cash]).toEqual([12, 12, 140]);
      c.life.sidearm.reserve = 0;
      c.life.wallet.cash = 20;
      c.press("KeyE");
      expect(c.life.sidearm.reserve).toBe(0);
      expect(c.life.note?.text).toContain("$60");
    } finally {
      c.dispose();
    }
  });

  test("a wreck burns, then the fuel goes up and hurts whoever is close", () => {
    const c = city();
    try {
      const v = c.life.parked[0];
      const neighbour = c.game.vehicles.spawn(v.spec, { ...v.variant, callsign: "SF-NEXT" }, v.physics.x, v.physics.z + 6, 0);
      c.game.teleportPlayer(v.physics.x - 4, v.physics.z, 0);
      c.run(0.2);
      const blasts: string[] = [];
      c.life.events.on("explosion", (e) => blasts.push(e.vehicleId));
      v.damage(1000);
      c.run(2);
      expect(blasts).toEqual([]);
      expect(c.life.health).toBe(100);
      c.run(3);
      expect(blasts).toEqual([v.id]);
      expect(c.life.health).toBeLessThan(80);
      expect(neighbour.health).toBeLessThan(100);
      c.run(5);
      expect(blasts).toEqual([v.id]);
    } finally {
      c.dispose();
    }
  });

  test("a run at the median ramp leaves the ground and pays a stunt bonus on landing", () => {
    const c = city();
    try {
      const v = c.life.parked[0];
      c.game.teleportPlayer(v.physics.x - 2.2, v.physics.z, 0);
      c.until(() => c.game.interaction.promptTarget === v.id, 10);
      c.press("KeyE");
      expect(c.until(() => c.game.interaction.state === GameplayState.Driving, 8)).toBe(true);
      // Down the median from the south, foot to the floor.
      v.place(0, 30, 0);
      const cash = c.life.cash;
      let aloft = 0;
      c.game.input.keyDown("KeyW");
      c.until(() => c.life.banner?.title === "STUNT BONUS", 12, () => {
        if (v.physics.contact < 0.01) aloft++;
      });
      c.game.input.keyUp("KeyW");
      expect(aloft / 30).toBeGreaterThan(0.6);
      expect(c.life.banner?.title).toBe("STUNT BONUS");
      expect(c.life.cash).toBeGreaterThan(cash + 80);
      expect(c.life.stunts).toBe(1);
      expect(v.health).toBeGreaterThan(80);
    } finally {
      c.dispose();
    }
  });

  test("a filed case pays its fee once and the city stays open afterwards", () => {
    const c = city();
    try {
      c.saves.set(BAKERY_KEY, JSON.stringify({ version: 1, checkpoint: "report", cargo: "reject" }));
      c.mission.syncSavedProgress();
      c.mission.answer(4, "accept");
      expect(c.mission.phase).toBe("filed");
      expect(c.life.cash).toBe(600);
      c.mission.roam();
      expect(c.mission.phase).toBe("free");
      expect(c.game.interaction.state).toBe(GameplayState.OnFoot);
      c.run(1);
      expect(c.life.cash).toBe(600);
    } finally {
      c.dispose();
    }
  });
});
