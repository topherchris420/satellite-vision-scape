import { flexPanels, loadPanel } from "./panels";
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { CONTAINERS, heading, HALF_WIDTH, locate, path, YARD } from "./course";
import { collide } from "./collision";
import { tumble, type Lump, type Stuff } from "./debris";
import type { Bang, JoyrideState, Rider, Takedown, Vec, Wreck, WreckKind } from "./model";

/**
 * Cars off their wheels. Each is one rigid box, thrown into the world with the
 * speed it had and stepped by the solver that settles the thrown road. It is
 * part of the simulation: it blocks the road and takes others with it.
 */
export const CARS: Record<WreckKind, { half: Vector3; lift: number; mass: number }> = {
  mustang: { half: new Vector3(0.94, 0.62, 2.28), lift: 0.66, mass: 1650 },
  cruiser: { half: new Vector3(0.99, 0.84, 2.38), lift: 1, mass: 2100 },
  coupe: { half: new Vector3(0.97, 0.61, 2.3), lift: 0.69, mass: 1560 },
  sedan: { half: new Vector3(0.9, 0.64, 2.24), lift: 0.72, mass: 1350 },
  van: { half: new Vector3(1, 1, 2.6), lift: 1.12, mass: 2300 },
  truck: { half: new Vector3(1.2, 1.5, 3.9), lift: 1.68, mass: 8200 },
};
/** Sheet steel on wet asphalt. */
const STEEL: Stuff = { bounce: 0.11, friction: 0.62, air: 0.1, settle: 0.45, solid: true };
/** Radians a second. A car never spins faster than this, however it was hit. */
const SPIN = 13;
/** Metres behind you at which a wreck is dropped. */
const BEHIND = 150;
const EDGE = HALF_WIDTH - 1;
/** What stands in the yard: the containers, and the island between it and the road. */
const SOLIDS = [
  ...CONTAINERS.map((b) => ({ ...b, height: 2.6 })),
  {
    s: (YARD.split + YARD.rejoin) / 2,
    x: YARD.divider,
    length: (YARD.rejoin - YARD.split) / 2,
    width: YARD.half - 1,
    height: 1.1,
  },
];

const turn = new Matrix4(),
  ax = new Vector3(),
  ay = new Vector3(),
  az = new Vector3(),
  before = new Vector3(),
  euler = new Euler();
const contact = { at: new Vector3(), local: new Vector3(), push: 0, rail: false };
const point = new Vector3(),
  inverse = new Quaternion();

/** Keep pressure on a bent panel local to it. A pile-up can repeatedly hit
 * the same end, or fold the other end as the car spins. */
export function crease(w: Wreck, local: Vec, force: number) {
  if (force < 0.18) return;
  const { dents } = w;
  const { half } = w.body;
  const p = point.copy(local);
  if (Math.max(Math.abs(p.x / half.x), Math.abs(p.y / half.y), Math.abs(p.z / half.z)) > 1.5)
    return;
  p.clamp(ax.copy(half).negate(), half);
  const near = dents.find((dent) => p.distanceToSquared(dent) < 0.85 ** 2);
  if (near) {
    loadPanel(near, force);
    near.force = Math.min(1, Math.hypot(near.force, force));
    return;
  }
  const next = { x: p.x, y: p.y, z: p.z, force };
  loadPanel(next, force);
  if (dents.length < 2) dents.push(next);
  else {
    const light = dents[0].force < dents[1].force ? 0 : 1;
    if (force > dents[light].force) dents[light] = next;
  }
}

function hitPanel(w: Wreck, at: Vec, force: number) {
  point.copy(at).sub(w.body.p).applyQuaternion(inverse.copy(w.body.turn).invert());
  crease(w, point, force);
}

/** Forward, right and up at a place on the road, as a world vector. */
export function roadVector(s: number, along: number, across: number, up: number, out: Vector3) {
  const a = heading(s),
    sin = Math.sin(a),
    cos = Math.cos(a);
  return out.set(sin * along + cos * across, up, -cos * along + sin * across);
}

/** The box as the road sees it: how far it reaches along, across and up. */
function measure(w: Wreck) {
  const { body } = w;
  const { s, x } = locate(body.p, body.s);
  body.s = s;
  w.x = x;
  const a = heading(s),
    sin = Math.sin(a),
    cos = Math.cos(a);
  turn.makeRotationFromQuaternion(body.turn).extractBasis(ax, ay, az);
  const { x: hx, y: hy, z: hz } = body.half;
  const span = (px: number, py: number, pz: number) =>
    Math.abs(ax.x * px + ax.y * py + ax.z * pz) * hx +
    Math.abs(ay.x * px + ay.y * py + ay.z * pz) * hy +
    Math.abs(az.x * px + az.y * py + az.z * pz) * hz;
  w.reach.s = span(sin, 0, -cos);
  w.reach.x = span(cos, 0, sin);
  w.reach.y = span(0, 1, 0);
  w.along = body.v.x * sin - body.v.z * cos;
  w.across = body.v.x * cos + body.v.z * sin;
}

export interface Throw {
  along: number;
  across: number;
  up: number;
  /** Nose up, clockwise from above and over to the right are positive. Radians a second. */
  pitch: number;
  yaw: number;
  roll: number;
}

/** Take a car off its wheels where it stands. */
export function launch(
  state: JoyrideState,
  kind: WreckKind,
  r: Rider,
  t: Throw,
  { tint = 0, credit = 0 } = {},
): Wreck {
  const { half, lift } = CARS[kind];
  const game = state.takedown!;
  euler.set(-r.pitch, Math.PI - heading(r.s) - r.yaw, r.roll, "YXZ");
  const q = new Quaternion().setFromEuler(euler);
  const p = path(r.s, Math.max(-EDGE, Math.min(r.x, 16)), r.y, new Vector3());
  p.add(ay.set(0, lift, 0).applyQuaternion(q));
  const body: Lump = {
    p,
    v: roadVector(r.s, t.along, t.across, t.up, new Vector3()),
    turn: q,
    // About the road's own right, down and forward axes.
    spin: roadVector(r.s, t.roll, t.pitch, -t.yaw, new Vector3()).clampLength(0, SPIN),
    half: half.clone(),
    s: r.s,
    still: 0,
    anchor: p.clone(),
    rest: false,
  };
  const w: Wreck = {
    id: game.made++,
    kind,
    tint,
    born: state.elapsed,
    body,
    x: r.x,
    reach: { s: half.z, x: half.x, y: half.y },
    along: t.along,
    across: t.across,
    credit,
    lastBang: state.elapsed,
    dents: [],
    burning: false,
  };
  const blow = game.bangs.at(-1);
  if (blow && blow.t === state.elapsed && !blow.pair && blow.owner === undefined) {
    hitPanel(w, blow.p, blow.force);
    if (w.dents[0]) w.initialHit = { ...w.dents[0] };
  }
  measure(w);
  game.wrecks.push(w);
  return w;
}

/** Give it a shove, in road directions, and wake it. */
export function shove(w: Wreck, along: number, across: number, up = 0) {
  w.body.v.add(roadVector(w.body.s, along, across, up, ax));
  w.along += along;
  w.across += across;
  w.body.rest = false;
  w.body.still = 0;
}

/** Record metal hitting something at a point on the road. */
export function bang(
  game: Takedown,
  t: number,
  s: number,
  x: number,
  y: number,
  force: number,
  surface?: Bang["surface"],
) {
  const p = path(s, x, y, before);
  game.bangs.push({
    t,
    p: { x: p.x, y: p.y, z: p.z },
    v: { x: 0, y: 0, z: 0 },
    force: Math.min(1, force),
    ...(surface && { surface }),
  });
}

/** Out of a container by the shortest way, and back the way it came. */
function solids(w: Wreck) {
  for (const b of SOLIDS) {
    const ds = w.body.s - b.s,
      dx = w.x - b.x;
    const s = b.length + w.reach.s - Math.abs(ds),
      x = b.width + w.reach.x - Math.abs(dx);
    if (s <= 0 || x <= 0 || w.body.p.y - w.reach.y > b.height) continue;
    if (s < x) {
      const way = Math.sign(ds) || -1;
      if (w.along * way < 0) shove(w, -w.along * 1.25, 0);
      w.body.p.add(roadVector(w.body.s, way * s, 0, 0, ax));
    } else {
      const way = Math.sign(dx) || -1;
      if (w.across * way < 0) shove(w, 0, -w.across * 1.25);
      w.body.p.add(roadVector(w.body.s, 0, way * x, 0, ax));
    }
    measure(w);
  }
}

/** One step for every wreck. Returns the hardest knock yours took, m/s. */
export function roll(state: JoyrideState, dt: number): number {
  const game = state.takedown!;
  const mine = game.crash?.wreck;
  let knock = 0;
  const back = game.duel ? Math.min(state.car.s, state.police[0].s) : state.car.s;
  if (game.wrecks.some((w) => back - w.body.s > BEHIND))
    game.wrecks = game.wrecks.filter(
      (w) => w === mine || w.id === game.duel?.wreck || back - w.body.s <= BEHIND,
    );
  for (const w of game.wrecks) {
    const { body } = w;
    flexPanels(w, CARS[w.kind].half, dt);
    if (body.rest) {
      measure(w);
      w.along = w.across = 0;
      continue;
    }
    before.copy(body.v);
    tumble(body, state, dt, STEEL, contact);
    body.spin.clampLength(0, SPIN);
    measure(w);
    if (body.s > YARD.start && body.s < YARD.end) solids(w);
    before.y -= 9.81 * dt;
    const jolt = before.distanceTo(body.v);
    if (jolt > 2 && state.elapsed - w.lastBang > 0.09) {
      w.lastBang = state.elapsed;
      const { v } = body;
      const p = contact.push > 0 ? contact.at : body.p;
      const force = Math.min(1, jolt / 13);
      if (contact.push > 0) crease(w, contact.local, force);
      game.bangs.push({
        t: state.elapsed,
        p: { x: p.x, y: p.y, z: p.z },
        v: { x: v.x, y: v.y, z: v.z },
        force,
        owner: w.id,
        surface: contact.push > 0 ? (contact.rail ? "rail" : "road") : undefined,
      });
      if (w === mine) knock = Math.max(knock, jolt);
    }
  }
  return knock;
}

type Hit = NonNullable<ReturnType<typeof collide>>;
const upright: Lump = {
  p: new Vector3(),
  v: new Vector3(),
  spin: new Vector3(),
  turn: new Quaternion(),
  half: new Vector3(),
  s: 0,
  still: 0,
  anchor: new Vector3(),
  rest: false,
};

/** A loose car can catch a moving wheel or the roof of a truck. Resolve the
 * actual boxes before deciding which vehicles will stay on their wheels.
 * The vehicle keeps its share of the axial and angular impulse if it rolls. */
export function strikeVehicle(w: Wreck, r: Rider & { lateral: number }, kind: WreckKind) {
  if (Math.abs(r.s - w.body.s) > 14 || Math.abs(r.x - w.x) > 10) return null;
  const { half, lift, mass } = CARS[kind];
  const a = heading(r.s),
    sin = Math.sin(a),
    cos = Math.cos(a);
  const { p, v, spin, turn } = upright;
  upright.half.copy(half);
  upright.s = r.s;
  turn.setFromEuler(euler.set(-r.pitch, Math.PI - a - r.yaw, r.roll, "YXZ"));
  path(r.s, r.x, r.y, p);
  p.add(ay.set(0, lift, 0).applyQuaternion(turn));
  before.copy(p);
  roadVector(r.s, r.speed, r.lateral, 0, v);
  spin.set(0, 0, 0);
  const hit = collide(w.body, CARS[w.kind].mass, upright, mass);
  if (!hit) return null;
  w.body.spin.clampLength(0, SPIN);
  measure(w);
  // Project only the positional correction back onto the driven lane.
  // Keeping the original lift separate prevents a pitched car creeping.
  const dx = p.x - before.x,
    dz = p.z - before.z;
  r.s += sin * dx - cos * dz;
  r.x = Math.max(-EDGE, Math.min(EDGE, r.x + cos * dx + sin * dz));
  const motion: Throw = {
    along: sin * v.x - cos * v.z,
    across: cos * v.x + sin * v.z,
    up: v.y,
    pitch: cos * spin.x + sin * spin.z,
    yaw: -spin.y,
    roll: sin * spin.x - cos * spin.z,
  };
  return { hit, motion, change: hit.impulse / mass };
}

/** A contact patch can survive several ticks. Count the impact once for
 * audio, body damage and the energy readout. Copy the borrowed vectors. */
export function recordImpact(state: JoyrideState, a: Wreck, b: Wreck, hit: Hit) {
  const game = state.takedown!;
  const { elapsed } = state;
  for (let k = game.bangs.length - 1; k >= 0 && elapsed - game.bangs[k].t < 0.12; k--) {
    const pair = game.bangs[k].pair;
    if (pair?.[0] === a.id && pair[1] === b.id) return;
  }
  const { at, velocity, energy } = hit;
  const force = Math.min(1, Math.sqrt(energy / 145000));
  hitPanel(a, at, force);
  hitPanel(b, at, force);
  for (const w of [a, b])
    if (w.born === elapsed && !w.initialHit && w.dents[0]) w.initialHit = { ...w.dents[0] };
  game.collisions++;
  game.biggestHit = Math.max(game.biggestHit, energy);
  game.bangs.push({
    t: elapsed,
    p: { x: at.x, y: at.y, z: at.z },
    v: { x: velocity.x, y: velocity.y, z: velocity.z },
    force,
    pair: [a.id, b.id],
    joules: energy,
  });
}

/** A real secondary impact can pass credit along, never extend its deadline. */
export function pile(state: JoyrideState) {
  const { elapsed } = state;
  const game = state.takedown!;
  const cars = game.wrecks;
  let knock = 0;
  for (let i = 0; i < cars.length; i++) {
    const a = cars[i];
    for (let j = i + 1; j < cars.length; j++) {
      const b = cars[j];
      const ma = CARS[a.kind].mass,
        mb = CARS[b.kind].mass;
      const hit = collide(a.body, ma, b.body, mb);
      if (!hit) continue;
      for (const w of [a, b]) {
        w.body.spin.clampLength(0, SPIN);
        measure(w);
      }
      if (hit.speed < 3 || hit.energy < 1400) continue;
      const mine = game.crash?.wreck;
      if (a === mine || b === mine) knock = Math.max(knock, hit.impulse / (a === mine ? ma : mb));
      const until = a === mine || b === mine ? elapsed + 3.2 : Math.max(a.credit, b.credit);
      if (until > elapsed) {
        a.credit = Math.max(a.credit, until);
        b.credit = Math.max(b.credit, until);
      }
      recordImpact(state, a, b, hit);
    }
  }
  return knock;
}

/** Whether a wreck and an upright car share the same piece of road. */
export function touching(
  w: Wreck,
  r: { s: number; x: number; y: number },
  long = 2.25,
  wide = 0.95,
) {
  return (
    Math.abs(w.body.s - r.s) < w.reach.s + long &&
    Math.abs(w.x - r.x) < w.reach.x + wide &&
    w.body.p.y - w.reach.y < r.y + 1.35 &&
    w.body.p.y + w.reach.y > r.y
  );
}
