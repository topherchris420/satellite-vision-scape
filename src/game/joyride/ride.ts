import { roadHeight, roadSlope, rubble, SKIRT } from "./craters";
import { rideStep, ARM, DROOP } from "./roadContact";
import type { JoyrideState } from "./model";

/**
 * The Mustang on its springs: a rigid body that heaves, pitches and rolls on
 * four struts, each over a wheel with a weight of its own. Everything a hole
 * does to the drive comes out of them. A wheel falls in only as fast as its
 * spring can throw it, so a quick car skims; a wheel off the road has no grip;
 * and the speed at which it meets the far wall is the blow you feel.
 *
 * The solver follows the vehicle constraint in Jolt Physics (github.com/
 * jrouwe/JoltPhysics, MIT), written afresh for one car on a height field. Each
 * strut is a soft constraint solved implicitly, so it cannot blow up at any
 * stiffness; it can push and never pull. The bump stop is a hard constraint
 * that only takes speed away, so it cannot throw the car back out. Impulses
 * are found by going round the wheels until they agree.
 *
 * Impulses are per kilogram of car, so they read as changes of speed.
 */
const G = 9.81;
const AXLE = 1.36;

const TRACK = 0.79;
/** Squared radii of gyration. */
const PITCH = 1.75;
const ROLL = 0.45;
/** Per corner, per kilogram: 1.5 Hz on its springs, and firmer closing than opening. */
const STIFF = 22;
const BUMP = 3.6;
const REBOUND = 2.1;
/** Stiffness the anti-roll bar adds for each metre one side sinks below the other. */
const BAR = 9;
/** Compression at rest, and where the bump stop takes over. */
const SAG = G / 4 / STIFF;
const TRAVEL = SAG + 0.08;
/** The most one corner can push: past this the damper blows off and the tyre folds. */
const MOST = 26;
/** Rounds of the solver, and how a leftover overlap is taken out. Jolt's own defaults. */
const ROUNDS = 10;
const SUBSTEPS = 4;
const SLOP = 0.02;
const BAUMGARTE = 0.2;
/** Nothing here tips the car over. */
const LEAN = 0.24;
/** How hard a strut throws its unloaded wheel at the road, m/s², and the wheel's share of the car's weight. */
const THROW = 80;
const HUB = 0.05;
/** The fastest a wheel leaves the lip of a hole, m/s. */
const FLING = 3;
/** A wheel can meet the road this fast before anyone inside notices, m/s. */
const BLOW = 2.6;
const WHEELS = [
  [AXLE, -TRACK],
  [AXLE, TRACK],
  [-AXLE, -TRACK],
  [-AXLE, TRACK],
] as const;
const RADIUS = 0.34;
const DRUM = [-0.26, -0.15, 0, 0.15, 0.26].map(
  (d) => [d, RADIUS - Math.sqrt(RADIUS * RADIUS - d * d)] as const,
);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

export const restingRide = () => ({
  y: 0,
  vy: 0,
  pitch: 0,
  vp: 0,
  roll: 0,
  vr: 0,
  hub: [0, 0, 0, 0],
  drop: [0, 0, 0, 0],
});

export type Blow = (state: JoyrideState, force: number, x: number, z: number) => void;

function near(state: JoyrideState) {
  const { s } = state.car;
  return state.craters.some((c) => Math.abs(c.s - s) < c.radius * SKIRT * 1.2 + 4);
}

/**
 * The road as a wheel feels it. A tyre is a drum, not a point: it rides over a
 * lip before its centre gets there and cannot reach the bottom of a crack.
 */
export function underWheel(state: JoyrideState, s: number, x: number): number {
  let h = -1;
  for (const [reach, drop] of DRUM) h = Math.max(h, roadHeight(state, s + reach, x) - drop);
  return h;
}

/** The first axle to touch loads the struts. The other follows in free
 * flight. Feed the incoming vertical and angular momentum to the normal
 * corner solver, keeping compression, rebound and road load continuous. */
export function touchDown(state: JoyrideState) {
  const { ride, car } = state;
  ride.pitch = car.pitch;
  ride.vp = state.pitchRate ?? 0;
  ride.y = car.y;
  ride.vy = state.vertical;
  for (let i = 0; i < WHEELS.length; i++) {
    const a = i < 2 ? ARM : -ARM;
    ride.hub[i] = Math.max(0, ride.y + ride.pitch * a - DROOP);
    ride.drop[i] = ride.vy + ride.vp * a;
  }
}

/** One 120 Hz step of the body. Only runs on the level road; ramps and jumps have their own rules. */
export function suspend(state: JoyrideState, dt: number, blow: Blow) {
  const { car, ride } = state;
  if (state.airtime > 0 || state.ramp >= 0) {
    state.ride = restingRide();
    state.load = state.takedown && state.airtime > 0 ? 0 : 1;
    state.roughRoad = 0;
    return;
  }
  if (state.takedown && state.lastLanding === state.elapsed)
    dt = Math.max(1e-5, state.groundTime ?? dt);
  const moving =
    Math.abs(ride.y) + Math.abs(ride.pitch) + Math.abs(ride.roll) > 1e-4 ||
    Math.abs(ride.vy) + Math.abs(ride.vp) + Math.abs(ride.vr) > 1e-3;
  const rough = near(state);
  if (!moving && !rough && !state.takedown?.rig?.uneven) {
    if (ride.y !== 0 || ride.vy !== 0) state.ride = restingRide();
    state.load = 1;
    state.roughRoad = 0;
    car.y = 0;
    return;
  }
  // At speed one step covers half a metre, more than the lip of a hole. Take it in quarters.
  const h = dt / SUBSTEPS;
  const sum = { lift: 0, back: 0, aside: 0, worst: 0, hits: 0, front: 0, right: 0 };
  for (let k = SUBSTEPS - 1; k >= 0; k--) {
    const at = car.s - car.speed * h * k;
    if (state.takedown) rideStep(state, at, h, sum, k / SUBSTEPS, underWheel);
    else settle(state, at, h, sum);
  }
  for (const w of state.takedown?.rig?.wheels ?? []) w.previousLoss = w.loss;
  car.y = ride.y;
  car.speed = Math.max(0, car.speed - sum.back);
  state.lateral -= sum.aside;
  const load = sum.lift / (G * dt);
  // Rubber takes a few hundredths of a second to bite again.
  state.load += (Math.min(1, load) - state.load) * Math.min(1, dt * (load < state.load ? 60 : 22));
  state.roughRoad = Math.max(
    rubble(state, car.s + AXLE, car.x),
    rubble(state, car.s - AXLE, car.x),
  );
  // A flat running on its rim excites the strut on level asphalt.
  // This oscillation is not another strike on the lip of a crater.
  if ((state.takedown && !rough) || sum.worst <= BLOW) return;
  const force = clamp(0.06 + (sum.worst - BLOW) / 17, 0, 1);
  // One hole is one blow, unless the far wall turns out worse than the near lip.
  const last = state.impacts.at(-1);
  const before = last?.kind === "crater" && state.elapsed - last.t <= 0.2 ? last.force + 0.12 : 0;
  if (force > before)
    blow(state, force, clamp(sum.right / sum.hits, -1, 1), clamp(sum.front / sum.hits, -1, 1));
}

export interface Tally {
  lift: number;
  back: number;
  aside: number;
  /** The hardest wheel strike, all of them together, and which corner they came from. */
  worst: number;
  hits: number;
  front: number;
  right: number;
}

/** Preserve the original Pursuit solver for existing ghosts and records. */
function settle(state: JoyrideState, at: number, dt: number, sum: Tally) {
  const { car, ride } = state;
  // Gravity first, then find the impulses that keep the wheels out of the road.
  ride.vy -= G * dt;
  const struts = WHEELS.map(([a, b], i) => {
    const s = at + a,
      x = car.x + b;
    const road = underWheel(state, s, x);
    const corner = ride.y + ride.pitch * a - ride.roll * b;
    // The hub flies until the road stops it, or its strut runs out of droop.
    const from = ride.hub[i];
    let speed = ride.drop[i] - THROW * dt,
      hub = from + speed * dt,
      strike = 0;
    const down = hub <= road;
    if (down) {
      const climb = (road - from) / dt;
      strike = Math.max(0, climb - ride.drop[i]);
      hub = road;
      // The tyre soaks up the rest. It does not fire the wheel off the lip.
      speed = Math.min(climb, FLING);
    } else if (hub < corner - SAG) {
      hub = corner - SAG;
      speed = ride.vy + ride.vp * a - ride.vr * b;
    }
    ride.hub[i] = hub;
    ride.drop[i] = speed;
    const squeeze = SAG + hub - corner;
    const mass = 1 + (a * a) / PITCH + (b * b) / ROLL;
    return {
      a,
      b,
      s,
      x,
      hub,
      speed,
      down,
      strike,
      squeeze,
      mass,
      soft: 0,
      bias: 0,
      spring: 0,
      stop: 0,
    };
  });
  for (const [i, w] of struts.entries()) {
    if (w.squeeze <= 0) continue;
    const across = Math.max(0, struts[i ^ 1].squeeze);
    const closing = w.speed - (ride.vy + ride.vp * w.a - ride.vr * w.b);
    const damp = closing > 0 ? BUMP : REBOUND;
    w.soft = 1 / (dt * (damp + dt * STIFF));
    w.bias = -dt * w.soft * (STIFF * w.squeeze + BAR * (w.squeeze - across));
  }
  const press = (w: (typeof struts)[number], impulse: number) => {
    ride.vy += impulse;
    ride.vp += (impulse * w.a) / PITCH;
    ride.vr -= (impulse * w.b) / ROLL;
  };
  for (let n = 0; n < ROUNDS; n++) {
    for (const w of struts) {
      if (w.squeeze <= 0) continue;
      // How fast this corner is leaving the road.
      const leaving = () => ride.vy + ride.vp * w.a - ride.vr * w.b - w.speed;
      const was = w.spring;
      w.spring = clamp(
        was - (leaving() + w.soft * was + w.bias) / (w.mass + w.soft),
        0,
        MOST * dt - w.stop,
      );
      press(w, w.spring - was);
      if (w.squeeze <= TRAVEL) continue;
      const held = w.stop;
      w.stop = clamp(held - leaving() / w.mass, 0, MOST * dt - w.spring);
      press(w, w.stop - held);
    }
  }
  ride.y += ride.vy * dt;
  ride.pitch += ride.vp * dt;
  ride.roll += ride.vr * dt;
  // What overlap is left is moved out, not pushed out, so it adds no speed.
  for (const w of struts) {
    const deep = SAG + w.hub - (ride.y + ride.pitch * w.a - ride.roll * w.b) - TRAVEL - SLOP;
    if (deep <= 0) continue;
    const move = (BAUMGARTE * deep) / w.mass;
    ride.y += move;
    ride.pitch += (move * w.a) / PITCH;
    ride.roll -= (move * w.b) / ROLL;
  }
  if (Math.abs(ride.pitch) > LEAN) {
    ride.pitch = Math.sign(ride.pitch) * LEAN;
    ride.vp = 0;
  }
  if (Math.abs(ride.roll) > LEAN) {
    ride.roll = Math.sign(ride.roll) * LEAN;
    ride.vr = 0;
  }
  for (const { a, b, s, x, spring, stop, down, strike } of struts) {
    if (!down) continue;
    // What the road has to give: the strut's push, and turning the wheel round.
    const push = spring + stop + HUB * strike;
    sum.lift += spring + stop;
    if (push > 0) {
      // It pushes square to its own surface: uphill is backwards.
      const slope = roadSlope(state, s, x);
      sum.back += push * slope.ds;
      sum.aside += push * slope.dx;
    }
    sum.worst = Math.max(sum.worst, strike);
    sum.hits += strike;
    sum.front += strike * Math.sign(a);
    sum.right += strike * Math.sign(b);
  }
}
