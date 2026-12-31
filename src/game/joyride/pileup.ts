import * as fixed from "./deterministic";
import { transmission } from "./drivetrain";
import { corridor, LENGTH, RAMPS, REACH } from "./course";
import { hit } from "./contacts";
import type { JoyrideInput, JoyrideState, Rider } from "./model";
import { crease, launch, shove, type Throw } from "./wreck";

/**
 * Your own crash. The Mustang becomes a wreck like any other, except that you
 * can lean it left and right while it tumbles. Then it is put back on clear
 * road, moving, with a moment in which nothing can touch it.
 */
const SHORTEST = 1.35;
const LONGEST = { arcade: 2.5, expert: 2.9 };
/** Sideways and forward pull on the wreck, m/s². */
const LEAN = 6;
const REACH_ON = 3;
export const SHIELD = 2.2;
const RESTART = 27;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

export function crashOut(
  state: JoyrideState,
  kind: "wall" | "traffic" | "blockade" | "container" | "missile",
  t: Partial<Throw> | "contact",
  side: number,
  front: number,
) {
  const game = state.takedown!;
  if (game.crash || state.elapsed < game.shield) return;
  const { car } = state;
  const { speed } = car;
  const w = launch(
    state,
    "mustang",
    car,
    // At a wall, container or hard vehicle contact, release the actual
    // incident motion. The reaction belongs to the structural solver.
    t === "contact"
      ? {
          along: speed,
          across: state.lateral,
          up: state.airtime ? state.vertical : state.ride.vy,
          pitch: state.airtime ? (state.pitchRate ?? 0) : state.ride.vp,
          roll: state.ride.vr,
          yaw: 0,
        }
      : {
          along: speed * 0.78,
          across: state.lateral,
          up: Math.min(1.8, Math.abs(state.lateral) * 0.1 + speed * 0.012),
          pitch: -0.35 - speed * 0.012,
          yaw: side * -2.4,
          roll: side * 1.8,
          ...t,
          ...(state.airtime ? { up: state.vertical } : {}),
        },
    { credit: Infinity, contact: t === "contact" },
  );
  if (!w.initialHit && t !== "contact") {
    const { half } = w.body;
    crease(
      w,
      { x: -side * half.x, y: 0, z: front * half.z },
      clamp(fixed.hypot(speed, state.lateral) / 42, 0.25, 1),
    );
    if (w.dents[0]) w.initialHit = { ...w.dents[0] };
  }
  w.burning = kind === "missile";
  game.crash = { since: state.elapsed, wreck: w, kicked: false, lean: 0 };
  game.ram.side = 0;
  game.crashes++;
  game.chain = 0;
  game.oncomingNow = 0;
  // A missile has already logged its own blow, and its own share of the damage.
  if (kind !== "missile") {
    hit(state, kind, 1, side, front);
    state.damage = Math.min(1, state.damage + 0.05 * game.tune.armour);
  }
  state.lastCrash = state.elapsed;
  state.boosting = state.braking = state.drifting = state.scraping = false;
  state.combo = state.driftMeters = state.turnLoad = state.driftAngle = 0;
  state.airtime = state.vertical = state.lateral = state.acceleration = 0;
  state.ramp = -1;
  state.pitchRate = 0;
  state.cleared = false;
  state.nitro *= 0.6;
  state.heat += 0.2;
}

/** Drives nothing: it leans the wreck, and keeps `car` where the wreck is. */
export function tumbleOn(state: JoyrideState, input: JoyrideInput, dt: number) {
  const { car } = state;
  const crash = state.takedown!.crash!;
  const { wreck } = crash;
  const { body } = wreck;
  const steer = clamp(input.steer, -1, 1);
  const ahead = clamp(Number(input.throttle), 0, 1) * 0.6 - clamp(Number(input.brake), 0, 1);
  if (!body.rest && body.p.y - wreck.reach.y < 0.08) {
    const across = Math.abs(wreck.across) > 15 && steer * wreck.across > 0 ? 0 : steer * LEAN * dt;
    crash.lean += Math.abs(across);
    shove(wreck, wreck.along > 34 && ahead > 0 ? 0 : ahead * REACH_ON * dt, across);
  }
  car.steer = steer * 0.3;
  state.grip = 0;
  state.load = 1;
  state.water = state.lock = state.transfer = 0;
  state.shaken = 0;
}

/** After the wrecks have moved. */
export function follow(state: JoyrideState, knock: number) {
  const { car } = state;
  const { wreck, since } = state.takedown!.crash!;
  // Never backwards: the course only counts up.
  car.s = clamp(wreck.body.s, car.s - 0.4, LENGTH);
  car.x = wreck.x;
  car.y = Math.max(0, wreck.body.p.y - wreck.reach.y);
  car.speed = Math.max(0, wreck.along);
  if (knock > 3) hit(state, "tumble", clamp(knock / 14, 0.15, 1), Math.sign(wreck.across), 1);
  const age = state.elapsed - since;
  const still = fixed.hypot(wreck.along, wreck.across) < 5 && wreck.body.p.y < 1.8;
  if (age > LONGEST[state.mode] || (age > SHORTEST && still)) recover(state);
}

/** Open road at or just past `s`, and the lane on it with the most room. */
export function clearSpot(
  state: JoyrideState,
  from: number,
  driver: Rider = state.car,
): { s: number; x: number } {
  const game = state.takedown!;
  let s = from;
  for (const r of RAMPS)
    if (s > r.s - r.length - 14 && s < r.blockade + REACH + 6) s = r.blockade + REACH + 9;
  s = Math.min(s, LENGTH - 1);
  let x = 0,
    best = -Infinity;
  for (const lane of [0, 2.4, -2.4, 4.9, -4.9]) {
    const [left, right] = corridor(s, 0);
    if (lane < left || lane > Math.min(right, 6.5)) continue;
    let room = 60 - Math.abs(lane);
    const near = (at: number, across: number, long: number, wide: number, weight = 1) => {
      const gap = Math.max(0, at - long > s ? at - long - s : s - at - long);
      if (gap < 60 && Math.abs(across - lane) < wide + 1.3) room = Math.min(room, gap * weight);
    };
    const own = driver === state.car ? game.crash?.wreck.id : game.duel?.wreck;
    for (const w of game.wrecks) if (w.id !== own) near(w.body.s, w.x, 2.5, 1.6);
    if (game.duel) {
      const opponent = driver === state.car ? state.police[0] : state.car;
      if (opponent.active) near(opponent.s, opponent.x, 2.4, 1.2);
    }
    // A car coming at you closes three times as fast as one going your way.
    for (const c of game.civilians) near(c.s, c.x, 3, 1.1, c.speed < 0 ? 0.35 : 1);
    for (const c of state.craters) near(c.s, c.x, c.radius, c.radius);
    if (room > best) {
      best = room;
      x = lane;
    }
  }
  return { s, x };
}

function recover(state: JoyrideState) {
  const { car } = state;
  const game = state.takedown!;
  const { wreck } = game.crash!;
  if (state.damage >= 1) {
    state.status = "wrecked";
    return;
  }
  // It comes back beaten straight, so it can take a few more. The price of a crash is the time.
  // Straightening the frame cannot replace metal ground off against the rail.
  state.damage = game.abrasion + Math.max(0, state.damage - game.abrasion) * 0.5;
  const { s, x } = clearSpot(state, car.s);
  state.transmission = transmission(RESTART);
  Object.assign(car, { s, x, y: 0, yaw: 0, pitch: 0, roll: 0, steer: 0, speed: RESTART });
  game.wrecks = game.wrecks.filter((w) => w !== wreck);
  game.crash = null;
  game.lastRecovery = state.elapsed;
  // After repeated wrecks, give Arcade drivers time to merge back into traffic.
  const merge = state.mode === "arcade" ? clamp((game.crashes - 2) * 0.4, 0, 1.6) : 0;
  game.shield = state.elapsed + SHIELD + merge;
  if (state.yard === "in") state.yard = "none";
  Object.assign(state.ride, { y: 0, vy: 0, pitch: 0, vp: 0, roll: 0, vr: 0 });
  state.load = 1;
  state.ride.hub.fill(0);
  state.ride.drop.fill(0);
  state.capture = 0;
  // Nobody waits on top of you.
  for (const u of state.police)
    if (!u.rival && u.active && Math.abs(u.s - s) < 9) {
      u.s = s - 11 - (u.x > 0 ? 6 : 0);
      u.speed = RESTART * 0.8;
      u.recovery = u.tell = u.lunge = 0;
    }
  for (const unit of game.units) unit.rest = Math.max(unit.rest, state.elapsed + 1.6);
}
