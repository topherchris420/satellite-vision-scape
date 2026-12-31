import * as fixed from "./deterministic";
import { curvature, HALF_WIDTH, LENGTH, RAMPS, waterAt } from "./course";
import { breakBoards } from "./contacts";
import { roadHeight } from "./craters";
import { flight, land } from "./flight";
import type { JoyrideState, Pursuer } from "./model";
import { clearSpot } from "./pileup";
import { RULES } from "./rules";
import { SIZE } from "./traffic";
import { bang } from "./wreck";

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
const approach = (v: number, to: number, max: number) => v + clamp(to - v, -max, max);
const EDGE = HALF_WIDTH - 1.26;
const LANES = [-6, -4.4, -3.1, -1.6, 0, 1.6, 3.1, 4.4, 6];

/** Score clearances at estimated intercept time. Commit to a side early
 * enough to avoid a stopped truck. Keep a margin for oncoming traffic,
 * but take the smallest usable gap if two trucks block the same bend. */
function line(state: JoyrideState, r: Pursuer, target: number) {
  const game = state.takedown!;
  const danger = LANES.map((x) => 0.57 * Math.abs(x - r.x) + Math.abs(x - target));
  function avoid(s: number, x: number, speed: number, long: number, wide: number, weight: number) {
    const ds = s - r.s;
    const time = Math.max(0, ds - long - 2.3) / Math.max(2, r.speed - speed);
    if (ds < -long - 2.3 || time > 1.62) return;
    for (let i = 0; i < LANES.length; i++) {
      const space = Math.abs(LANES[i] - x) - wide - 0.98;
      if (space >= 0.54) continue;
      danger[i] += (0.54 - space) * weight * (1.8 - time) + (space < 0.07 ? 16 : 0);
    }
  }
  for (const c of game.civilians) {
    const size = SIZE[c.kind];
    avoid(c.s, c.x, c.speed, size.long, size.wide, 23);
  }
  for (const w of game.wrecks) avoid(w.body.s, w.x, w.along, w.reach.s, w.reach.x, 22);
  for (const c of state.craters) avoid(c.s, c.x, 0, c.radius, c.radius, 5);
  for (const p of state.police) if (!p.rival && p.active) avoid(p.s, p.x, p.speed, 2.38, 1, 9);
  if (!game.crash) avoid(state.car.s, state.car.x, state.car.speed, 2.28, 0.94, 9);
  let best = 0;
  for (let i = 1; i < LANES.length; i++) if (danger[i] < danger[best]) best = i;
  return LANES[best];
}

/** A driver with its own engine, nitrous reserve and traction. The opponent's
 * throttle never reads the player's position, lap time or input. */
export function driveRival(state: JoyrideState, dt: number) {
  const { car, elapsed } = state;
  const game = state.takedown!;
  const race = game.duel!;
  const r = state.police[0];
  const unit = game.units[0];
  const previous = r.s;
  const expert = state.mode === "expert";
  const ramp = RAMPS.find((a) => a.s - r.s < 93 && a.s >= r.s);
  const bend = curvature(r.s + 22);
  const water = game.dry ? 0 : waterAt(r.s, r.x);
  const grip = 1 - 0.32 * water;
  if (race.airtime > 0) {
    r.roll *= fixed.exp(-1.2 * dt);
    race.boosting = false;
  } else if (r.recovery > 0) {
    r.recovery -= dt;
    r.speed = Math.max(0, r.speed - (7 + 0.08 * r.speed) * dt);
    r.lateral *= fixed.exp(-1.1 * dt);
    r.tell = r.lunge = 0;
    unit.rest = elapsed + 0.5;
    race.boosting = false;
  } else {
    const straight = LENGTH - r.s < 170 || !!ramp;
    race.boosting = straight && race.nitro > 0 && r.speed < 61;
    race.nitro = clamp(race.nitro + dt * (race.boosting ? -28 : bend ? 9 : 2), 0, 100);
    const throttle = race.boosting ? 25 : expert ? 19 : 16;
    const drag = 1.45 + 0.00515 * r.speed * r.speed + water * 5 + 0.095 * Math.abs(r.lateral);
    r.speed = clamp(r.speed + (throttle - drag) * dt, 0, 61);

    const distance = car.s - r.s;
    const side = Math.sign(r.x - car.x) || 1;
    const alongside = Math.abs(distance) < 3.85 && Math.abs(r.x - car.x) < 4.75;
    const flanking = distance > -4 && distance < 15 && !game.crash;
    const aim = flanking ? car.x + side * 3.2 : Math.sign(bend) * 3.1;
    let target = ramp ? ramp.x : line(state, r, aim);
    const canSwing =
      !ramp &&
      !game.crash &&
      !state.airtime &&
      elapsed >= unit.rest &&
      elapsed >= game.shield &&
      !state.missiles.length &&
      !state.heli?.tell;
    if (r.lunge > 0) {
      r.lunge = Math.max(0, r.lunge - dt);
      target = r.aim;
      if (!r.lunge) {
        r.tell = 0;
        unit.rest = elapsed + 1.8;
        state.dodges++;
        state.lastDodge = elapsed;
        state.score += 300;
      }
    } else if (alongside && canSwing) {
      r.tell = Math.min(1, r.tell + dt / RULES[state.mode].warning);
      target = aim;
      if (r.tell >= 1) {
        r.lunge = 0.44;
        r.aim = car.x - side * 1.4;
      }
    } else r.tell = Math.max(0, r.tell - dt * 4);
    const max = r.lunge > 0 ? 13 : 10;
    const steer = clamp((clamp(target, -EDGE, EDGE) - r.x) * 4.8, -max, max);
    r.lateral = approach(r.lateral, steer, dt * grip * (r.lunge > 0 ? 79 : 37));
    if (race.ramp >= 0) r.lateral *= fixed.exp(-3 * dt);
  }
  if (race.airtime === 0) {
    const spin = r.recovery > 0 ? Math.sign(r.lateral || 1) * Math.min(0.5, r.recovery * 0.55) : 0;
    r.yaw += (fixed.atan2(r.lateral, Math.max(9, r.speed)) + spin - r.yaw) * Math.min(1, dt * 14);
    r.steer = r.yaw;
    r.roll = approach(r.roll, clamp(r.lateral * (spin ? -0.02 : 0.006), -0.22, 0.22), 0.64 * dt);
    if (race.ramp < 0) {
      const a = roadHeight(state, r.s + 1.4, r.x),
        b = roadHeight(state, r.s - 1.4, r.x);
      r.y += ((a + b) * 0.5 - r.y) * Math.min(1, dt * 24);
      r.pitch += (fixed.atan2(a - b, 2.8) - r.pitch) * Math.min(1, dt * 24);
      if (a < -0.12) r.speed = Math.max(Math.min(r.speed, 18), r.speed - dt * 22);
    }
  }
  const forward = Math.sqrt(Math.max(0, r.speed ** 2 - r.lateral ** 2));
  r.s += (forward * dt) / Math.max(0.5, 1 - r.x * curvature(r.s));
  r.x += r.lateral * dt;
  const speed = flight(r, race, previous, dt, true);
  const panel = breakBoards(state, r, previous);
  if (panel) bang(game, elapsed, panel.s, panel.x, 0.7, 0.3, "wood");
  if (speed) {
    const cleared = r.s > RAMPS[race.ramp].blockade;
    const drop = land(r, race, speed);
    if (cleared) {
      race.jumps++;
      race.nitro = Math.min(100, race.nitro + 35);
    }
    if (drop > 0.35) bang(game, elapsed, r.s, r.x, 0.1, drop * 0.37, "road");
  }
}

/** A wreck keeps its momentum, even across the finish. The car restarts
 * at the crash site once the same recovery delay has expired. */
export function recoverRival(state: JoyrideState) {
  const game = state.takedown!;
  const duel = game.duel!;
  const r = state.police[0];
  const wreck = game.wrecks.find((w) => w.id === duel.wreck);
  if (!wreck) return;
  r.x = wreck.x;
  r.s = wreck.body.s;
  r.speed = Math.max(0, wreck.along);
  if (state.elapsed < game.units[0].back || r.s >= LENGTH) return;
  const { s, x } = clearSpot(state, r.s, r);
  Object.assign(r, {
    active: true,
    s,
    x,
    speed: 27,
    lateral: 0,
    roll: 0,
    pitch: 0,
    yaw: 0,
    y: 0,
    steer: 0,
    recovery: 0,
    tell: 0,
    lunge: 0,
    aim: 0,
  });
  Object.assign(duel, {
    shield: state.elapsed + 1.4,
    wreck: null,
    ramp: -1,
    vertical: 0,
    airtime: 0,
  });
  game.units[0].rest = duel.shield;
  game.wrecks = game.wrecks.filter((w) => w !== wreck);
}
