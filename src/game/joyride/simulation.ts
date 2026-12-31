import * as fixed from "./deterministic";
import { loadDriver, settleDriver } from "./drivenFrame";
import {
  CLEARANCE,
  CONTAINERS,
  corridor,
  curvature,
  HALF_WIDTH,
  inYard,
  LENGTH,
  PUDDLES,
  RAMPS,
  REACH,
  SECTORS,
  sectorAt,
  SWEEP,
  waterAt,
  YARD,
} from "./course";
import { airstrike, newHelicopter } from "./airstrike";
import { combat } from "./combat";
import { breakBoards, crash, GRIND_GRACE, GRIND_SPEED, grindWear, hit } from "./contacts";
import { flight, land } from "./flight";
import { engage, transmission } from "./drivetrain";
import { STOCK, type Build } from "./garage";
import type { JoyrideInput, JoyrideState, Rider } from "./model";
import { crashOut, tumbleOn } from "./pileup";
import { conditions } from "./presentation";
import { pursuer, pursuit } from "./pursuit";
import { ramSpeed, tapRam } from "./ram";
import { RULES, type Mode } from "./rules";
import { touchDown, restingRide, suspend } from "./ride";
import { burst, newTakedown } from "./takedown";
import { TRAFFIC, wakeTraffic } from "./traffic";

export const STEP = 1 / 120;
export const LIMIT = RULES.arcade.limit;
const BODY = 0.92;
/** Sideways speed into a rail that takes the car off its wheels, m/s. */
const STEEP = 9.6;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
const approach = (v: number, to: number, max: number) => v + clamp(to - v, -max, max);

/** The classic car. Its records depend on these numbers. */
const CLASSIC = {
  throttle: 10.6,
  nitro: 24,
  top: 61,
  burn: 31,
  charge: 20,
  bend: 1.74,
  grip: 1,
  loose: 1,
};

function rider(s: number, x: number, speed: number): Rider {
  return { s, x, speed, y: 0, roll: 0, yaw: 0, pitch: 0, steer: 0, active: true };
}

/** With a build the run is a Takedown. Without one it is the classic chase. */
export function newRun(
  mode: Mode = "arcade",
  helicopter = false,
  build?: Build,
  dry = false,
  seed = TRAFFIC,
): JoyrideState {
  const police = [-6, -13, -25, -33].map((s, i) => ({
    ...pursuer(rider(s, (i % 2 ? 1 : -1) * 3.2, 14)),
    active: i < 2,
  }));
  const roadblocks = RAMPS.flatMap(({ blockade, x }) =>
    [-1, 1].map((side) => ({
      ...rider(blockade, side * 2.46 + x * 0.32, 0),
      yaw: (side * Math.PI) / 2,
    })),
  );
  const panels = [
    ...RAMPS.flatMap(({ s }) =>
      [-2, -1, 0, 1, 2].map((i) => ({ s: s - 62, x: 2.05 * i, hitAt: -1 })),
    ),
    // The works yard is shut. Two boards say so.
    ...[-1, 0, 1].map((i) => ({ s: YARD.split + 6, x: 13.3 + 2.05 * i, hitAt: -1 })),
  ];
  return {
    mode,
    takedown: build ? newTakedown(build, dry, seed) : null,
    heli: helicopter ? newHelicopter() : null,
    missiles: [],
    blasts: [],
    craters: [],
    ride: restingRide(),
    load: 1,
    evaded: 0,
    lastEvaded: -1,
    struck: 0,
    lastStruck: -1,
    roughRoad: 0,
    lastRough: -1,
    limit: build ? RULES[mode].takedown : RULES[mode].limit,
    car: rider(0, 0, 10),
    police,
    roadblocks,
    panels,
    elapsed: 0,
    status: "running",
    stars: 2,
    heat: 2.35,
    capture: 0,
    score: 0,
    nitro: 100,
    boosting: false,
    braking: false,
    drifting: false,
    driftMeters: 0,
    driftPoints: 0,
    turnLoad: 0,
    transmission: transmission(10),
    acceleration: 0,
    longestDrift: 0,
    combo: 0,
    lastDrift: -1,
    lastImpact: -1,
    lastLanding: -1,
    lastClear: -1,
    lastAirTime: 0,
    lastBoost: -1,
    airtime: 0,
    jumps: 0,
    bestJump: 0,
    vertical: 0,
    lateral: 0,
    driftAngle: 0,
    lastCrash: -1,
    lastSmash: -1,
    lastTag: -1,
    ramp: -1,
    cleared: false,
    jumpStart: 0,
    gapTime: 0,
    grip: 1,
    water: 0,
    transfer: 0,
    lock: 0,
    shaken: 0,
    scraping: false,
    damage: 0,
    impacts: [],
    play: "none",
    playUnit: -1,
    playStart: -1,
    // The first bend and the first jump are for learning the car. Then the patrol starts.
    nextPlay: 9,
    plays: 0,
    boxOpen: 0,
    dodges: 0,
    lastDodge: -1,
    breaks: 0,
    lastBreak: -1,
    threads: 0,
    lastThread: -1,
    sweep: 0,
    lastSweep: -1,
    yard: "none",
    lastYard: -1,
  };
}

/** A rolling start with the gold coupé. Both drivers get the entire course. */
export function newDuel(
  mode: Mode = "arcade",
  helicopter = false,
  build: Build = STOCK,
  dry = false,
  seed = TRAFFIC,
) {
  const run = newRun(mode, helicopter, build, dry, seed);
  const game = run.takedown!;
  game.duel = {
    wreck: null,
    shield: 0,
    boosting: false,
    nitro: 100,
    vertical: 0,
    airtime: 0,
    ramp: -1,
    jumps: 0,
  };
  Object.assign(run.car, { speed: 24, x: -1.7 });
  Object.assign(run.police[0], { rival: true, s: 0, x: 1.7, speed: run.car.speed });
  game.units[0].rest = 0.36;
  run.transmission = transmission(run.car.speed);
  wakeTraffic(run);
  return run;
}

/** Start at 144 km/h as the gantries open onto the historical skyline.
 * All positions remain on the original course, including the ghost, yards,
 * route markers and air patrol. Only the race clock starts here. */
export function newRush(
  mode: Mode = "arcade",
  helicopter = false,
  build: Build = STOCK,
  dry = false,
  seed = TRAFFIC,
) {
  const run = newRun(mode, helicopter, build, dry, seed);
  const game = run.takedown!;
  game.rush = true;
  run.limit = RULES[mode].rush;
  run.car.s = YARD.start;
  run.car.speed = 40;
  run.heat = 3.65;
  run.stars = 3;
  if (run.heli) run.heli.s += run.car.s;
  // Leave the yard lane open. The two flankers wind up at different times.
  const pack = [
    { s: 0.8, x: -3.25, rest: 0.58 },
    { s: 3.5, x: 3.45, rest: 1.64 },
    { s: -8, x: -1.4, rest: 1.1 },
  ];
  for (const [i, { s, x, rest }] of pack.entries()) {
    Object.assign(run.police[i], { active: true, s: run.car.s + s, x, speed: run.car.speed });
    game.units[i].rest = rest;
  }
  // No teleporting cars on a bumper, no virtual time step of length zero.
  while (game.met < game.road.length && game.road[game.met].s < run.car.s + 55) game.met++;
  run.transmission = transmission(run.car.speed);
  wakeTraffic(run);
  return run;
}

/** The rails give at a shallow angle and bite at a steep one. */
function walls(state: JoyrideState, previousS: number, previousX: number) {
  const c = state.car;
  const game = state.takedown;
  const [left, right] = corridor(c.s, previousX);
  // A scrape clamps the car to the rail and cancels its closing speed.
  // Staying flush between shoves continues that scrape until the car pulls away.
  const contact =
    game && state.scraping ? c.x <= left || c.x >= right : c.x < left || c.x > right;
  if (game) game.railTime = contact && state.scraping ? game.railTime + STEP : 0;
  state.scraping = false;
  if (!contact) return;
  const side = c.x >= right ? 1 : -1;
  const wall = side > 0 ? right : left;
  const before = corridor(previousS, previousX)[side > 0 ? 1 : 0];
  // A tapering wall closes on you even if you hold a straight line.
  const drift = clamp((wall - before) / STEP, -12, 12);
  const closing = side * (state.lateral - drift);
  c.x = wall;
  state.drifting = false;
  // Over the rail there is nothing to steer with, so there is nothing to punish.
  if (c.y > 1) {
    state.lateral = 0;
    return;
  }
  if (game && closing > STEEP && c.speed > 24 && state.elapsed > game.shield) {
    crashOut(state, "wall", "contact", side, 0.7);
    return;
  }
  if (closing > 2.6 && (state.lastCrash < 0 || state.elapsed - state.lastCrash > 0.48)) {
    // In Takedown a rail costs less, because the police will put you into a lot of them.
    const severity = clamp(0.07 + closing * 0.034, 0, 0.46) * (game ? 0.5 : 1);
    crash(state, "wall", severity, clamp(closing / 13, 0.15, 1), side, 0.7);
    state.lateral = drift - side * clamp(closing * 0.3, 1.2, 3.2);
    state.shaken = Math.max(state.shaken, 0.3);
  } else {
    state.scraping = c.speed > 6;
    state.lateral = drift;
    // Let a glance slide. Hold against the wall and friction also removes
    // forward momentum in proportion to the normal impulse. Cap that term
    // at the tyre force limit, leaving a single heavy contact to crash().
    const rub = game ? clamp((game.railTime - 0.12) / 0.25, 0, 1) : 0;
    const friction = 0.52 * clamp(closing, 0, 48 * STEP) * rub;
    const initial = c.speed;
    c.speed = Math.max(0, c.speed - STEP * (3 + c.speed * 0.36) * (game ? 0.6 : 1) - friction);
    if (
      game &&
      game.railTime > GRIND_GRACE &&
      c.speed > GRIND_SPEED &&
      state.elapsed > game.shield
    ) {
      // High-load sliding removes metal. Recovery can straighten a
      // bent panel, but it cannot undo this work against the rail.
      const work = grindWear(initial, c.speed) * game.tune.armour * (game.dry ? 1.25 : 1);
      game.abrasion = Math.min(1, game.abrasion + work);
      state.damage = Math.min(1, state.damage + work);
      if (state.damage >= 1) {
        crashOut(
          state,
          "wall",
          { across: -side * 6, roll: side * 3.6, yaw: -side * 3 },
          side,
          0.85,
        );
        return;
      }
    }
    // A long scrape abrades the sill even when the closing speed is small.
    // Charge by distance once loaded against the rail, including during recovery.
    const armour = game?.tune.armour ?? 1;
    const wear = game ? STEP * (0.15 + 0.85 * rub) * c.speed * 0.0175 * armour : 0;
    if (game) game.abrasion = Math.min(1, game.abrasion + wear);
    state.damage = Math.min(1, state.damage + STEP * 0.05 * armour + wear);
  }
}

function drive(state: JoyrideState, input: JoyrideInput) {
  const c = state.car,
    dt = STEP,
    rules = RULES[state.mode];
  const airborne = state.airtime > 0;
  const tune = state.takedown?.tune ?? CLASSIC;
  const rig = state.takedown?.rig;
  const throttle = clamp(Number(input.throttle), 0, 1);
  const pedal = clamp(Number(input.brake), 0, 1);
  const turn = clamp(input.steer, -1, 1);

  // What the tyres have to work with. Rain follows the race clock, water and gravel the road.
  state.water = airborne || state.takedown?.dry ? 0 : waterAt(c.s, c.x);
  const gravel = !airborne && inYard(c.s, c.x);
  state.shaken = Math.max(0, state.shaken - dt);
  const { rain } = conditions(state.elapsed, c.s, state.takedown?.dry);
  // Broken road is loose, and a tyre with no weight on it holds nothing at all.
  const surface =
    (1 - rules.rain * rain - rules.water * state.water - (gravel ? rules.gravel : 0)) *
    (1 - 0.2 * state.roughRoad) *
    (rig?.grip ?? 1) *
    state.load;
  state.grip = surface * (state.shaken > 0 ? 0.62 : 1);
  const upset = state.grip;
  // Weight pitches onto the nose under brakes and onto the tail under power.
  state.transfer = approach(
    state.transfer,
    airborne ? 0 : clamp(-state.acceleration / 17, -0.7, 1),
    dt * 5.2,
  );
  // Without ABS a stamped pedal locks the wheels. Ease off, or pump it, to steer again.
  const locking = !rules.abs && !airborne && pedal > 0.82 && c.speed > 9;
  state.lock = approach(state.lock, locking ? 1 : 0, dt * (locking ? 2.3 + (1 - surface) * 2 : 6));

  // A quick tap corrects the line. Only sustained, fast cornering loads
  // the rear enough to step out. Countersteering unloads it immediately.
  const returning = turn * c.steer <= 0;
  const steering = approach(c.steer, turn * 0.49, dt * (returning ? 4.2 : 3.05));
  const steer = steering / 0.49;
  const powered = !rules.stability && state.boosting && Math.abs(steer) > 0.55;
  const load = !airborne && (turn * steer > 0.78 || powered) && c.speed > 29;
  state.turnLoad = load
    ? approach(
        state.turnLoad,
        Math.sign(steer),
        // Lifting or braking into a bend lightens the tail and brings the slide sooner.
        dt * (4.4 + (c.speed - 29) * 0.06) * (1 + 0.35 * Math.max(0, state.transfer)) * tune.loose,
      )
    : approach(state.turnLoad, 0, dt * 9);
  const slide = load && Math.abs(state.turnLoad) >= 0.9;
  const locked = !airborne && input.handbrake && Math.abs(steer) > 0.26 && c.speed > 12;
  const drift = locked || slide;
  const nitro =
    input.boost &&
    !state.takedown?.releaseNitro &&
    !pedal &&
    !input.handbrake &&
    !airborne &&
    (state.boosting ? state.nitro > 0 : state.nitro >= 14);
  if (nitro && !state.boosting) state.lastBoost = state.elapsed;
  state.boosting = nitro;
  state.braking = pedal > 0 || input.handbrake;
  c.steer = steering;
  const box = state.transmission;
  engage(box, dt, c.speed, state.braking ? 0 : nitro ? 1 : throttle * 0.8, airborne, Number(drift));
  // Overlapping clutches transmit residual torque during the handoff.
  // Pursuit retains its original acceleration curve for existing times.
  const driveFraction = state.takedown ? 0.25 + 0.75 * box.clutch : 1;
  if (!airborne) {
    // Quadratic drag gives a sustainable top speed around 152 km/h without boost.
    const engine =
      (pedal ? 0 : nitro ? tune.nitro : throttle * tune.throttle) *
      driveFraction *
      (1 - 0.06 * state.damage) *
      state.load;
    const brakes = pedal * (18 + 1.5 * (surface - 1)) * (1 - 0.42 * state.lock) * state.load;
    const braking = pedal ? brakes : input.handbrake ? (locked ? 6.3 : 10) : 0;
    // Past the angle the tyres can hold, a slide only scrubs speed away.
    const over = Math.max(0, Math.abs(state.driftAngle) - 0.44);
    const drag =
      1.45 +
      0.00515 * c.speed * c.speed +
      (drift ? 1.6 * Math.abs(steer) : 0) +
      state.water * 5 +
      state.roughRoad * 2 +
      over * 46 +
      (rig?.resistance ?? 0);
    // The drivetrain takes up load progressively. Braking cuts torque
    // immediately and develops full pressure more quickly than the throttle.
    if (pedal) state.acceleration = Math.min(0, state.acceleration);
    state.acceleration = approach(
      state.acceleration,
      engine - drag - braking,
      dt * (pedal ? 175 : nitro ? 140 : 86),
    );
    c.speed = clamp(c.speed + dt * state.acceleration, 0, tune.top);
    if (c.speed === 0) state.acceleration = 0;
    if (state.ramp < 0)
      c.pitch = approach(c.pitch, clamp(state.acceleration * 0.0015, -0.03, 0.022), dt * 0.22);

    const lateralSpeed = Math.min(12, c.speed * 0.52);
    const bendForce = tune.bend * curvature(c.s) * c.speed ** 2;
    // Front bite rises as the nose loads up, and goes away with the wheels locked.
    const bite = (1 + 0.1 * state.transfer) * (1 - 0.72 * state.lock);
    const grip = (locked ? 3.8 : slide ? 4.4 : 7.5) * upset * tune.grip;
    // Tyres oppose the slip angle, not a fixed sideways speed. The same
    // 3 m/s drift deflects the tread less at 200 km/h than at 100. Fade
    // the stability assist into this response at speed.
    const restoring = state.takedown ? Math.min(1, 41 / Math.max(1, c.speed)) : 1;
    const sideForce =
      (steer * bite * lateralSpeed - state.lateral * restoring) * grip -
      bendForce +
      (rig?.pull ?? 0) * Math.min(1, c.speed / 20) * grip;
    state.lateral = clamp(
      state.lateral + clamp(sideForce, -48, 48) * dt,
      -lateralSpeed,
      lateralSpeed,
    );
    if (state.takedown?.ram.side) ramSpeed(state, dt);
    const most = rules.stability ? 0.43 : 0.62;
    const slip = locked ? 0.55 : slide ? clamp(0.23 + (c.speed - 29) * 0.008, 0, most) : 0;
    state.driftAngle = approach(
      state.driftAngle,
      steer * slip,
      dt * (drift ? 1.65 : (returning ? 2.1 : 1.6) * (rules.stability ? 1 : 0.72)),
    );
    // Arcade settles the car on a ramp, so a last-second correction is not a sideways launch.
    if (rules.stability && state.ramp >= 0) state.lateral *= fixed.exp(-3 * dt);
    c.yaw = fixed.atan2(state.lateral, Math.max(9, c.speed)) * 0.6 + state.driftAngle;
    c.roll = approach(c.roll, steer * Math.min(0.056, c.speed * 0.003), dt * 0.46);
  } else {
    // No extra grip or engine thrust in flight.
    state.acceleration = 0;
    // Arcade straightens a crooked take-off a little. Expert lands where it was thrown.
    if (rules.stability) state.lateral *= fixed.exp(-1.1 * dt);
    c.roll *= fixed.exp(-1.2 * dt);
    state.driftAngle *= fixed.exp(-2.45 * dt);
  }
  state.nitro = clamp(
    state.nitro +
      dt * (nitro ? -tune.burn : drift ? tune.charge : !input.boost && c.speed > 10 ? 1.85 : 0),
    0,
    100,
  );
  if (nitro && state.stars > 0) state.heat += 0.38 * dt;
  state.drifting = drift;
  const previousS = c.s,
    previousX = c.x;
  const forward = Math.sqrt(Math.max(0, c.speed * c.speed - state.lateral * state.lateral));
  // The inside of a bend is a shorter way round. This is what a cut line buys.
  c.s += (forward * dt) / Math.max(0.5, 1 - c.x * curvature(c.s));
  c.x += state.lateral * dt;
  walls(state, previousS, previousX);
  if (state.drifting) {
    state.driftMeters += forward * dt;
    state.longestDrift = Math.max(state.longestDrift, state.driftMeters);
    state.lastDrift = state.elapsed;
    state.combo = Math.min(4, 1 + Math.floor(state.driftMeters / 20));
    const points = forward * dt * 9 * state.combo;
    state.score += points;
    state.driftPoints += points;
    state.heat += 0.34 * dt;
    if (state.lastSweep < 0 && c.s > SWEEP.start && c.s < SWEEP.end) {
      state.sweep += forward * dt;
      if (state.sweep >= SWEEP.target) {
        state.lastSweep = state.elapsed;
        state.score += 1500;
      }
    }
  } else if (state.lastDrift < 0 || state.elapsed - state.lastDrift > 0.35) {
    state.driftMeters = 0;
    state.combo = 0;
  }
}

function jump(state: JoyrideState, previousS: number) {
  const c = state.car;
  const grounded = !state.airtime;
  const speed = flight(c, state, previousS, STEP, !!state.takedown);
  if (grounded && state.airtime) {
    state.jumpStart = c.s;
    state.cleared = false;
  }
  if (!speed) return;
  state.lastLanding = state.elapsed;
  state.lastAirTime = state.airtime;
  if (state.takedown) touchDown(state);
  const drop = land(c, state, speed);
  state.shaken = Math.max(state.shaken, 0.32 * drop);
  state.impacts.push({
    t: state.elapsed,
    kind: "landing",
    force: clamp(speed / 15, 0.1, 1),
    x: 0,
    z: 0,
  });
  loadDriver(state, "landing", clamp(speed / 15, 0.1, 1), 0, 0);
  if (state.cleared) {
    state.lastClear = state.elapsed;
    state.jumps++;
    state.score += 2500;
    state.nitro = Math.min(100, state.nitro + 35);
    state.bestJump = Math.max(state.bestJump, c.s - state.jumpStart);
    state.heat -= 0.85;
  }
}

/** Takedown: nitrous carries you through a roadblock. Without it the roadblock wins. */
function breach(state: JoyrideState, unit: number) {
  const { car: c } = state;
  const game = state.takedown!;
  const side = unit % 2 ? 0.5 : -0.5;
  const through = state.boosting || state.elapsed < game.shield;
  burst(state, Math.floor(unit / 2), c.speed, true);
  state.cleared = false;
  if (!through) {
    crashOut(state, "blockade", { along: c.speed * 0.62, up: 2.4, pitch: 1.65 }, side, 1);
    return;
  }
  game.breaches++;
  game.lastBreach = state.elapsed;
  c.speed *= 0.93;
  state.score += 1500;
  state.shaken = Math.max(state.shaken, 0.2);
  hit(state, "slam", 1, side, 1);
}

function obstacles(state: JoyrideState, previousS: number) {
  const c = state.car;
  const panel = breakBoards(state, c, previousS);
  if (panel) {
    state.score += 500;
    state.heat += 0.96;
    state.lastSmash = state.elapsed;
    hit(state, "barricade", 0.3, clamp((panel.x - c.x) / BODY, -1, 1), 1);
  }
  for (const box of CONTAINERS) {
    const face = box.s - box.length - 2.2;
    const width = box.width + BODY;
    if (c.s <= face || c.s >= box.s + box.length + 2.2 || Math.abs(box.x - c.x) >= width) continue;
    // Each box leaves one way round, away from the fence it is parked against.
    const side = box.x > 13 ? -1 : 1;
    if (previousS <= face || state.lateral * side < -1) {
      if (state.takedown && previousS <= face && c.speed > 18) {
        c.s = Math.max(previousS, face);
        crashOut(state, "container", "contact", -side, 1);
        if (state.takedown.crash) return;
      }
      if (state.elapsed - Math.max(0, state.lastCrash) > 0.48)
        crash(state, "container", 0.42, 0.85, -side, previousS <= face ? 1 : 0);
    }
    if (c.s - face < 1.2) {
      // Nose on: hold against the face and slide off its corner.
      c.s = Math.max(previousS, face);
      c.x += side * Math.min(14 * STEP, width - side * (c.x - box.x));
      state.lateral = side * 3;
    } else {
      c.x = box.x + side * width;
      state.lateral = Math.max(0, state.lateral * side) * side;
    }
  }
  for (const [i, unit] of state.roadblocks.entries()) {
    if (Math.abs(unit.s - c.s) > REACH || Math.abs(unit.x - c.x) > 2.43 + BODY) continue;
    if (!unit.active || c.y > CLEARANCE) continue;
    if (state.takedown) {
      breach(state, i);
      break;
    }
    unit.active = false;
    state.cleared = false;
    // Both cruisers give way to one blow.
    if (state.lastCrash < 0 || state.elapsed - state.lastCrash > 0.6) {
      crash(state, "blockade", RULES[state.mode].blockade, 1, i % 2 ? 0.5 : -0.5, 1);
      state.shaken = Math.max(state.shaken, 0.5);
    }
    state.lateral = -Math.sign(c.x || 1) * 2;
  }
  for (const [i, r] of RAMPS.entries()) {
    const line = r.blockade + REACH;
    if (previousS >= line || c.s < line) continue;
    // Award a clear only after the rear axle has passed, never just for taking off.
    if (state.airtime > 0) {
      if (state.ramp === i && c.y > CLEARANCE && Math.abs(c.x - r.x * 0.32) < 4.9)
        state.cleared = true;
    } else if (state.roadblocks[i * 2].active && state.roadblocks[i * 2 + 1].active) {
      // The other way past: flat out along the shoulder with the paint an inch away.
      state.threads++;
      state.lastThread = state.elapsed;
      state.score += 750;
    }
  }
}

function yard(state: JoyrideState, previousS: number) {
  const { s, x } = state.car;
  if (previousS < YARD.split && s >= YARD.split && x > YARD.divider) state.yard = "in";
  if (state.yard === "in" && s >= YARD.rejoin) {
    state.yard = "cut";
    state.lastYard = state.elapsed;
    state.score += 1500;
    state.nitro = Math.min(100, state.nitro + 30);
    state.heat = Math.max(1, state.heat - 0.6);
  }
}

/** A strut that ran out of travel. */
function thump(state: JoyrideState, force: number, x: number, z: number) {
  state.lastRough = state.elapsed;
  state.shaken = Math.max(state.shaken, 0.3 * force);
  hit(state, "crater", force, x, z);
}

/** One deterministic tick. The renderer can drop frames without skipping a collision. */
export function step(state: JoyrideState, input: JoyrideInput) {
  if (state.status !== "running") return;
  const prev = state.car.s;
  const { takedown: game, heat } = state;
  const opponent = game?.duel ? state.police[0] : null;
  const rivalStart = opponent?.s ?? 0;
  state.elapsed += STEP;
  if (game) {
    tapRam(state, input.ram);
    // A held slow-motion control must not empty the tank on recovery.
    game.releaseNitro = input.boost && (!!game.crash || game.releaseNitro);
  }
  // Off your wheels there is nothing to drive. The wreck goes where it goes.
  if (game?.crash) tumbleOn(state, input, STEP);
  else {
    drive(state, input);
    if (!game?.crash) jump(state, prev);
  }
  airstrike(state, STEP);
  if (state.status !== "running") return;
  if (!game?.crash) {
    if (state.heli || game) suspend(state, STEP, thump);
    obstacles(state, prev);
    yard(state, prev);
  }
  // Every sector has a fresh patrol, even if the player lost the last one.
  if (sectorAt(prev) < sectorAt(state.car.s)) {
    state.heat = Math.max(state.car.s >= SECTORS[2].from ? 3.35 : 2.35, state.heat + 0.9);
  }
  if (game) combat(state, prev, heat, STEP);
  else pursuit(state, STEP, hit);
  if (game?.rig) {
    settleDriver(state, STEP);
    if (game.rig.crippled) crashOut(state, "traffic", "contact", Math.sign(state.lateral) || 1, 0);
  }
  if (state.status !== "running") return;
  // Sub-step finish order, including two cars crossing in the same tick.
  if (opponent && opponent.s >= LENGTH) {
    const them = (LENGTH - rivalStart) / (opponent.s - rivalStart);
    const us = state.car.s < LENGTH ? Infinity : (LENGTH - prev) / (state.car.s - prev);
    opponent.s = LENGTH;
    if (them < us) {
      state.car.s = Math.min(state.car.s, LENGTH);
      state.status = "outrun";
      return;
    }
  }
  if (state.car.s >= LENGTH) {
    state.car.s = LENGTH;
    state.status = "escaped";
    state.stars = state.heat = 0;
    state.score += Math.round(Math.max(0, state.limit - state.elapsed) * 100);
  } else if (state.elapsed >= state.limit - 1e-9) state.status = "timeout";
}
