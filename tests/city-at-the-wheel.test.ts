import { describe, expect, test } from "bun:test";
import { Game } from "../src/game/Game";
import { CityLife, LIFE_KEY, parseWallet } from "../src/game/city/CityLife";
import { CityStoryLayer } from "../src/game/campaign/CityStoryLayer";
import { BAKERY_KEY } from "../src/game/campaign/bakery";
import { PLACES, STREET_GRAPH, clearLine } from "../src/game/city/streets";
import { CITY_DISTRICT } from "../src/game/world/buildCityWorld";
import { GameplayState } from "../src/game/core/GameState";
import {
  DAILY_BREAD,
  createDriver,
  driveLeg,
  readStreet,
  streetLane,
  tailCap,
  walkTo,
} from "../scripts/city-autopilot.mjs";

/**
 * San Fierro played at the keys on a live street, as the browser playtest plays it: the same
 * driver (`scripts/city-autopilot.mjs`) sees the cars and people round Christopher and holds
 * W, S, A, D, Space and E. Nothing is placed or teleported. It decides every third 30 Hz frame,
 * about as often as the browser playtest manages under software rendering.
 */

const KEYS = { forward: "KeyW", back: "KeyS", left: "KeyA", right: "KeyD", handbrake: "Space" } as const;

function street(saves = new Map<string, string>()) {
  const storage = {
    getItem: (k: string) => saves.get(k) ?? null,
    setItem: (k: string, v: string) => void saves.set(k, v),
    removeItem: (k: string) => void saves.delete(k),
  };
  const game = new Game({ visuals: false, district: CITY_DISTRICT, storage });
  const life = new CityLife(game, { storage, ambient: true });
  const mission = new CityStoryLayer(game, storage, undefined, life);
  const frame = () => game.frame(1 / 30, { simulate: true, camera: null, establishing: false });
  const held = new Set<string>();
  const io = {
    view: () => readStreet({ game, life, mission }),
    hold(keys: Record<string, boolean>) {
      for (const [k, code] of Object.entries(KEYS)) {
        if (keys[k] && !held.has(code)) {
          game.input.keyDown(code);
          held.add(code);
        } else if (!keys[k] && held.has(code)) {
          game.input.keyUp(code);
          held.delete(code);
        }
      }
    },
    step() {
      for (let i = 0; i < 3; i++) frame();
    },
  };
  const press = (code: string) => {
    game.input.keyDown(code);
    frame();
    game.input.keyUp(code);
    frame();
  };
  const until = (done: () => boolean, seconds: number) => {
    for (let i = 0; i < seconds * 30 && !done(); i++) frame();
    return done();
  };
  /** Collisions between Christopher's car and any other vehicle, with their closing speed. */
  const knocks: { other: string; speed: number }[] = [];
  game.events.on("impact", (e) => {
    const mine = game.interaction.driven?.id;
    if (!mine || e.other !== "vehicle" || e.speed < 1) return;
    if (e.vehicleId === mine) knocks.push({ other: String(e.otherVehicleId), speed: e.speed });
    else if (e.otherVehicleId === mine) knocks.push({ other: String(e.vehicleId), speed: e.speed });
  });
  const dispose = () => {
    mission.dispose();
    life.dispose();
    game.dispose();
  };
  return { game, life, mission, saves, io, press, until, knocks, dispose };
}

describe("San Fierro at the keys, through live traffic", () => {
  test("Daily Bread: a police response recovered from, the van tailed, the wagon brought back and the case filed", async () => {
    const s = street();
    try {
      const { game, life, mission, io, press } = s;
      s.until(() => false, 1);
      expect(life.cash).toBe(350);

      // A shot on Harbor Avenue brings the police. Standing still, Christopher is arrested and
      // released at Pier 9 Precinct, fined, with the sidearm emptied and the stars cleared.
      press("KeyG");
      press("KeyZ");
      expect(life.stars).toBeGreaterThanOrEqual(1);
      press("KeyG");
      let released = false;
      const off = life.events.on("playerRespawned", () => (released = true));
      expect(s.until(() => released, 90)).toBe(true);
      off();
      expect(life.stars).toBe(0);
      expect(life.cash).toBe(250);
      expect(life.sidearm.ammo + life.sidearm.reserve).toBe(0);
      expect(Math.hypot(game.player.position.x - PLACES.precinct.x, game.player.position.z - PLACES.precinct.z)).toBeLessThan(2);
      expect(mission.phase).toBe("meet");

      // Walk back to Ines along the sidewalk and take the assignment.
      for (const p of DAILY_BREAD.precinctToLab) await walkTo(io, p, { arrive: 1 });
      expect(s.until(() => game.interaction.prompt?.label === "Speak to Ines", 2)).toBe(true);
      press("KeyE");
      expect(mission.phase).toBe("briefing");
      mission.acceptBriefing();
      s.until(() => mission.phase === "board", 1);
      expect(mission.phase).toBe("board");

      // Into the wagon, and after Dawn Bread's van through the traffic.
      await walkTo(io, DAILY_BREAD.wagonDoor, { until: (v) => v.promptTarget === mission.wagon.id });
      press("KeyE");
      expect(s.until(() => mission.phase === "tail", 6)).toBe(true);
      const driver = createDriver();
      await driveLeg(io, driver, DAILY_BREAD.tail, { cap: tailCap, until: () => mission.phase !== "tail", seconds: 150 });
      expect(mission.phase).toBe("interview");
      expect(mission.van.health).toBeGreaterThanOrEqual(90);
      expect(life.stars).toBe(0);

      press("KeyE");
      expect(s.until(() => game.interaction.state === GameplayState.OnFoot, 6)).toBe(true);
      expect(s.until(() => game.interaction.prompt?.label === "Speak to the driver", 2)).toBe(true);
      press("KeyE");
      expect(mission.phase).toBe("receipt");
      mission.collectReceipt();
      s.until(() => mission.phase === "return", 1);

      // Back with the traffic round the north plaza and down the east service alley.
      expect(s.until(() => game.interaction.promptTarget === mission.wagon.id, 2)).toBe(true);
      press("KeyE");
      expect(s.until(() => game.interaction.driven === mission.wagon, 6)).toBe(true);
      await driveLeg(io, driver, DAILY_BREAD.back, { seconds: 150 });
      press("KeyE");
      expect(s.until(() => game.interaction.prompt?.label === "File findings", 6)).toBe(true);
      press("KeyE");
      expect(mission.phase).toBe("report");
      mission.answer(3, "reject");
      mission.answer(4, "accept");
      s.until(() => mission.phase === "filed", 1);
      expect(mission.phase).toBe("filed");

      // The case fee is paid once, into a wallet that survives a reload; nothing was hit.
      expect(life.cash).toBe(500);
      expect(s.knocks).toEqual([]);
      expect(parseWallet(s.saves.get(LIFE_KEY) ?? null)).toMatchObject({ cash: 500, paid: ["daily-bread"] });
      const again = street(s.saves);
      try {
        expect(again.mission.phase).toBe("filed");
        expect(again.life.cash).toBe(500);
      } finally {
        again.dispose();
      }
    } finally {
      s.dispose();
    }
  });

  test("Morning Rounds: level 1 delivered at the keys through traffic, and the takings kept", async () => {
    const s = street();
    try {
      const { game, life, io, press } = s;
      s.saves.set(BAKERY_KEY, JSON.stringify({ version: 1, checkpoint: "filed", cargo: "reject", delivery: "accept" }));
      s.mission.syncSavedProgress();
      s.mission.roam();
      const van = life.roundsVan!;
      for (const p of DAILY_BREAD.labToRoundsVan.slice(0, -1)) await walkTo(io, p, { arrive: 1 });
      await walkTo(io, DAILY_BREAD.labToRoundsVan.at(-1)!, { until: (v) => v.promptTarget === van.id });
      press("KeyE");
      expect(s.until(() => game.interaction.driven === van, 6)).toBe(true);
      // Pull out of the kerbside space into the northbound lane, then start the round: its clock
      // starts at R.
      const driver = createDriver();
      await driveLeg(io, driver, DAILY_BREAD.roundsPullOut, { seconds: 90, pullOut: true });
      press("KeyR");
      expect(life.rounds?.level).toBe(1);
      const start = life.cash;
      // Against the clock: a little quicker on the straights and through the corners.
      const courier = createDriver({ cruise: 13, grip: 4 });
      for (let order = 0; order < 3; order++) {
        const r = life.rounds!;
        const drop = life.dropPoint!;
        const done = r.done;
        const from = { x: van.physics.x, z: van.physics.z, yaw: van.physics.yaw };
        await driveLeg(io, courier, streetLane(STREET_GRAPH, clearLine, from, drop), {
          until: () => !life.rounds || life.rounds.done !== done || life.rounds.level !== 1,
          seconds: 90,
        });
        expect(life.rounds).not.toBeNull();
      }
      expect(life.rounds?.level).toBe(2);
      expect(life.wallet.roundsBest).toBe(1);
      expect(life.cash).toBeGreaterThan(start + 100);
      expect(s.knocks.filter((k) => k.speed >= 2)).toEqual([]);
      const kept = parseWallet(s.saves.get(LIFE_KEY) ?? null);
      expect(kept.roundsBest).toBe(1);
      expect(kept.cash).toBe(life.cash);
    } finally {
      s.dispose();
    }
  });
});
