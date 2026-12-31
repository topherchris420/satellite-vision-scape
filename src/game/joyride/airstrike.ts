import * as fixed from "./deterministic";
import { Vector3 } from "three";
import { crash, hit } from "./contacts";
import { GATES, heading, LENGTH, locate, path, sectorAt } from "./course";
import { addCrater, breakable, roadHeight } from "./craters";
import type { Helicopter, JoyrideState, Missile, Vec } from "./model";
import { RULES } from "./rules";

export { locate };

// Pursuit keeps its historical coordinates for its existing leaderboards.
const basis = (r: JoyrideState) => (r.takedown ? fixed : Math);

/**
 * Air One: a police helicopter and what it fires. It flies the same road the
 * car does, holds off ahead until you close on it, fires, lets you pass
 * underneath, fires again from behind and overtakes. It chooses from the state
 * of the race alone, with no random numbers, so a replay sees the same strike.
 *
 * Missiles fly in world space on thrust, drag, lift and gravity. They steer
 * for a marker on the road. The marker follows you slowly, then stops: that is
 * the moment to leave it. These are game numbers and describe no real weapon.
 */
const G = 9.81;
const AHEAD = 112;
const BEHIND = -36;
const EDGE = 5.8;
const SALVO = 0.52;
const EJECT = 9;
const THRUST = 46;
const BURN = 2.2;
const DRAG = 0.0055;
/** Sideways force per degree of slip through the air, and how fast the nose comes round. */
const LIFT = 0.055;
const TURN = 5.2;
const LIFE = 4;
/** How far a blast reaches past the bodywork. */
const REACH = 8;
const DIRECT = 0.9;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
const approach = (v: number, to: number, max: number) => v + clamp(to - v, -max, max);
const at = new Vector3(),
  want = new Vector3(),
  nose = new Vector3(),
  flow = new Vector3();

export function newHelicopter(): Helicopter {
  return {
    s: 96,
    x: -7,
    y: 16,
    speed: 0,
    lateral: 0,
    climb: 0,
    station: "ahead",
    tell: 0,
    rounds: 0,
    next: 3.4,
    fired: 0,
    shotAt: -1,
  };
}

/** Somewhere a missile can reach without coming down through the light tunnels. */
const openSky = (s: number) =>
  breakable(s, 75, 16) &&
  s < LENGTH - 100 &&
  !GATES.some(([from, to]) => s > from - 28 && s < to + 14);

function mayLock(state: JoyrideState, h: Helicopter) {
  const { car } = state;
  const gap = h.s - car.s;
  if (state.elapsed < h.next || state.play !== "none" || state.missiles.length) return false;
  if (car.speed < 14 || state.stars === 0 || !breakable(car.s, 30, 0)) return false;
  if (state.lastCrash >= 0 && state.elapsed - state.lastCrash < 2.2) return false;
  if (h.station === "ahead" ? gap < 78 || gap > 130 : gap > -22 || gap < -60) return false;
  const { lock } = RULES[state.mode];
  return [0.7, 1.2, 2.2].every((t) => openSky(car.s + car.speed * (lock + t)));
}

function launch(state: JoyrideState, h: Helicopter) {
  const { car } = state;
  const side = h.fired % 2 ? 1 : -1;
  const p = path(h.s, h.x + side * 1.25, h.y - 0.55, new Vector3(), basis(state));
  const bracket = clamp(state.lateral * 0.3, -2.5, 2.5);
  const missile: Missile = {
    id: h.fired++,
    born: state.elapsed,
    p: { x: p.x, y: p.y, z: p.z },
    v: { x: 0, y: 0, z: 0 },
    axis: { x: 0, y: 0, z: 0 },
    aim: { s: car.s + car.speed * 1.2, x: clamp(car.x + bracket, -EDGE, EDGE) },
    ttg: 1.2,
    committed: false,
  };
  path(missile.aim.s, missile.aim.x, 0, want, basis(state)).sub(p).normalize();
  const a = heading(h.s);
  missile.axis = { x: want.x, y: want.y, z: want.z };
  // It leaves the rail with whatever speed the helicopter had.
  missile.v = {
    x: want.x * EJECT + basis(state).sin(a) * h.speed + basis(state).cos(a) * h.lateral,
    y: want.y * EJECT + h.climb,
    z: want.z * EJECT - basis(state).cos(a) * h.speed + basis(state).sin(a) * h.lateral,
  };
  state.missiles.push(missile);
  h.shotAt = state.elapsed;
  // Settle the marker on the first tick instead of the second.
  sight(state, missile, 0);
}

/** Seconds to the marker, and where the marker is. It chases, then commits. */
function sight(state: JoyrideState, m: Missile, dt: number) {
  const { car } = state;
  const rules = RULES[state.mode];
  for (let i = 0; i < (dt ? 1 : 8); i++) {
    path(m.aim.s, m.aim.x, 0.2, want, basis(state)).sub(at.set(m.p.x, m.p.y, m.p.z));
    const d = want.length();
    const v = Math.max(1, (m.v.x * want.x + m.v.y * want.y + m.v.z * want.z) / Math.max(d, 0.01));
    const a = state.elapsed - m.born < BURN ? Math.max(0, THRUST * 0.86 - DRAG * v * v) : 0;
    m.ttg = (2 * d) / (v + Math.sqrt(v * v + 2 * a * d));
    if (m.committed) return;
    if (dt && m.ttg < rules.commit) {
      m.committed = true;
      return;
    }
    m.aim.s = car.s + car.speed * m.ttg;
    m.aim.x = clamp(approach(m.aim.x, car.x, rules.track * dt), -EDGE, EDGE);
  }
}

function fly(state: JoyrideState, m: Missile, dt: number): boolean {
  sight(state, m, dt);
  const age = state.elapsed - m.born;
  flow.set(m.v.x, m.v.y, m.v.z);
  const speed = Math.max(0.1, flow.length());
  // Aim high by the drop still to come, then lead by the drift still to be taken out.
  path(m.aim.s, m.aim.x, 0.2 + 0.5 * G * m.ttg * m.ttg, want, basis(state))
    .sub(at.set(m.p.x, m.p.y, m.p.z))
    .normalize();
  want.addScaledVector(at.copy(flow).divideScalar(-speed).add(want), 1.6).normalize();
  nose.set(m.axis.x, m.axis.y, m.axis.z);
  const angle = !state.takedown
    ? nose.angleTo(want)
    : fixed.atan2(at.crossVectors(nose, want).length(), nose.dot(want));
  if (angle > 1e-5) nose.lerp(want, Math.min(1, (TURN * dt) / angle)).normalize();
  m.axis.x = nose.x;
  m.axis.y = nose.y;
  m.axis.z = nose.z;
  // Lift acts across the airflow, towards wherever the nose points off it.
  flow.divideScalar(speed);
  const facing = nose.dot(flow);
  const lift = LIFT * speed * speed;
  const push = age < BURN ? THRUST : 0;
  const drag = DRAG * speed * speed;
  m.v.x += (nose.x * push + (nose.x - flow.x * facing) * lift - flow.x * drag) * dt;
  m.v.y += (nose.y * push + (nose.y - flow.y * facing) * lift - flow.y * drag - G) * dt;
  m.v.z += (nose.z * push + (nose.z - flow.z * facing) * lift - flow.z * drag) * dt;
  m.p.x += m.v.x * dt;
  m.p.y += m.v.y * dt;
  m.p.z += m.v.z * dt;
  if (age > LIFE) return true;
  if (m.p.y > 2.6) return false;
  const { s, x } = locate(m.p, m.aim.s, basis(state));
  if (m.p.y <= Math.max(-0.3, roadHeight(state, s, x)) + 0.04) return true;
  const touches = (r: { s: number; x: number; y: number }) =>
    Math.abs(r.s - s) < 2.4 && Math.abs(r.x - x) < 1.02 && m.p.y < r.y + 1.35;
  return touches(state.car) || state.police.some((p) => p.active && touches(p));
}

/** Everything a blast does, from one distance: it digs, it shoves, it throws and it wounds. */
export function detonate(state: JoyrideState, p: Vec, speed: number, id: number, tracked: boolean) {
  const { car } = state;
  const rules = RULES[state.mode];
  const { s, x } = locate(p, car.s, basis(state));
  const gapTo = (r: { s: number; x: number; y: number }) =>
    basis(state).hypot(
      Math.max(0, Math.abs(r.s - s) - 2.3),
      Math.max(0, Math.abs(r.x - x) - 0.95),
      Math.max(0, Math.abs(r.y + 0.6 - p.y) - 0.6),
    );
  const distance = gapTo(car);
  const direct = distance < DIRECT;
  const power = Math.max(0, 1 - distance / REACH) ** 2;
  let crater = -1;
  if (p.y < 1.4 && breakable(s) && Math.abs(x) < 8) {
    crater = state.craters.length;
    addCrater(state, s, x, speed, direct ? 0.35 : 1);
  }
  state.blasts.push({ id, t: state.elapsed, s, x, y: Math.max(0, p.y), direct, crater });

  const side = Math.sign(car.x - x) || (car.x > 0 ? -1 : 1);
  if (direct) {
    const mercy = state.lastCrash >= 0 && state.elapsed - state.lastCrash < 1 ? 0.4 : 1;
    crash(
      state,
      "missile",
      rules.missile * mercy,
      1,
      clamp((x - car.x) / 0.9, -1, 1),
      s < car.s ? -1 : 1,
    );
    state.damage = Math.min(
      1,
      state.damage + rules.wound * mercy * (state.takedown?.tune.armour ?? 1),
    );
    state.lateral += side * 4.5;
    state.shaken = Math.max(state.shaken, 0.8);
    state.struck++;
    state.lastStruck = state.elapsed;
    if (state.airtime > 0) state.vertical += 2;
    else state.ride.vy += 3.3;
    // In Takedown the car is still tumbling. The run ends when it lands.
    if (state.damage >= 1 && !state.takedown) state.status = "wrecked";
  } else {
    if (power > 0) {
      state.lateral = clamp(state.lateral + side * 9 * power, -12, 12);
      state.shaken = Math.max(state.shaken, 0.7 * power);
      if (state.airtime > 0) state.vertical += 2.4 * power;
      else {
        state.ride.vy += 2.6 * power;
        state.ride.vr -= side * 2.2 * power;
      }
      if (power > 0.04)
        hit(
          state,
          "blast",
          Math.min(1, 1.3 * power),
          clamp((x - car.x) / 3, -1, 1),
          s < car.s ? -1 : 1,
        );
    }
    if (tracked) {
      state.evaded++;
      state.lastEvaded = state.elapsed;
      state.score += 400;
    }
  }
  // It does not care whose car it is.
  for (const unit of state.police) {
    if (!unit.active) continue;
    const force = Math.max(0, 1 - gapTo(unit) / REACH) ** 2;
    if (force < 0.04) continue;
    unit.lateral += (Math.sign(unit.x - x) || 1) * 14 * force;
    unit.speed *= 1 - 0.7 * force;
    unit.recovery = Math.max(unit.recovery, 2.6 * Math.min(1, 2 * force));
  }
}

function pilot(state: JoyrideState, h: Helicopter, dt: number) {
  const { car, elapsed } = state;
  const rules = RULES[state.mode];
  const gap = h.s - car.s;
  const attacking = h.tell > 0;
  if (attacking) {
    if (h.tell < 1) {
      h.tell = Math.min(1, h.tell + dt / rules.lock);
      // Off the ground, in the tunnel or already hit: hold fire, and say so by going quiet.
      if (state.airtime > 0 || !openSky(car.s + car.speed * 1.2)) {
        h.tell = 0;
        h.next = elapsed + 0.8;
      }
    } else if (h.rounds > 0) {
      if (h.shotAt < 0 || elapsed - h.shotAt >= SALVO) {
        if (openSky(car.s + car.speed * 1.2)) launch(state, h);
        h.rounds--;
      }
    } else if (!state.missiles.length) {
      h.tell = 0;
      h.shotAt = -1;
      h.next = elapsed + rules.reload;
      // Let you pass underneath after the first, then come round again.
      h.station = h.station === "behind" ? "ahead" : "behind";
    }
  } else {
    if (h.station === "behind" && elapsed > h.next + 3.5) h.station = "ahead";
    if (mayLock(state, h)) {
      h.tell = 1e-6;
      h.shotAt = -1;
      h.rounds = 1 + Number(sectorAt(car.s) > 0) + Number(rules.lock < 1 && sectorAt(car.s) > 1);
    }
  }
  // Flare to a near hover ahead of you, or match your speed from behind.
  const ahead = h.station === "ahead";
  const speed =
    ahead && attacking
      ? Math.min(7, car.speed)
      : car.speed + clamp(((ahead ? AHEAD : BEHIND) - gap) * 0.8, ahead ? -car.speed : -30, 38);
  h.speed = approach(h.speed, clamp(speed, -6, 90), dt * 34);
  h.s += h.speed * dt;
  const overhead = Math.abs(gap) < 34;
  const lane = attacking ? clamp(h.x, -6, 6) : 6.5 * basis(state).sin(elapsed * 0.55 - 1.4);
  h.lateral = approach(h.lateral, clamp((lane - h.x) * 1.4, -9, 9), dt * 14);
  h.x += h.lateral * dt;
  const height = ahead ? (overhead ? 13.5 : attacking ? 15 : 17) : 19;
  h.climb = approach(h.climb, clamp((height - h.y) * 1.3, -7, 9), dt * 13);
  h.y += h.climb * dt;
}

/** One 120 Hz step of everything in the air. */
export function airstrike(state: JoyrideState, dt: number) {
  if (!state.heli) return;
  pilot(state, state.heli, dt);
  const flying = state.missiles;
  if (!flying.length) return;
  state.missiles = [];
  for (const m of flying) {
    if (fly(state, m, dt))
      detonate(state, m.p, basis(state).hypot(m.v.x, m.v.y, m.v.z), m.id, true);
    else state.missiles.push(m);
  }
}

/** The next marker to be hit. */
export function groundZero(state: JoyrideState): Missile | undefined {
  let next: Missile | undefined;
  for (const m of state.missiles) if (!next || m.ttg < next.ttg) next = m;
  return next;
}

/** Which way leaves the marker, and the lane that is clear of it. */
export function wayOut(state: JoyrideState): { open: number; lane: number; ttg: number } | null {
  const m = groundZero(state);
  if (!m) return null;
  const { car } = state;
  const clear = 4.4;
  const lane = (side: number) => clamp(m.aim.x + side * clear, -6.2, 6.2);
  const room = (side: number) => {
    let space = Math.abs(lane(side) - m.aim.x);
    for (const c of state.craters)
      if (Math.abs(c.s - m.aim.s) < 14 && Math.abs(c.x - lane(side)) < c.radius + 1) space -= 2;
    for (const o of state.missiles)
      if (o !== m && Math.abs(o.aim.x - lane(side)) < 2.6) space -= 1.5;
    return space;
  };
  // Keep going the way you already lean, unless that side is shut.
  const lean = Math.sign(car.x + state.lateral * 0.3 - m.aim.x) || (m.aim.x > 0 ? -1 : 1);
  const open = room(lean) >= Math.min(3.4, room(-lean)) ? lean : -lean;
  return { open, lane: lane(open), ttg: m.ttg };
}
