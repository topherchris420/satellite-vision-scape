import * as fixed from "./deterministic";
import { releaseCorners } from "./drivenFrame";
import { flexPanels, loadPanel } from "./panels";
import { Quaternion, Vector3 } from "three";
import { heading, HALF_WIDTH, locate, path } from "./course";
import { collide } from "./collision";
import { tumble, type Lump } from "./debris";
import type { Bang, JoyrideState, Rider, Takedown, Vec, Wreck, WreckKind } from "./model";

import { deflect, freeBelt } from "./tyreBelt";
import { transmit, connect } from "./contactPatch";
import { advanceFrame, SUBSTEPS } from "./crashMotion";
import { CARS, newFrame, release, SHELL, SKIN, stress } from "./structure";
import { RUBBER, strikeRim } from "./runningGear";
export { CARS } from "./structure";

/** Radians a second. A car never spins faster than this, however it was hit. */
const SPIN = 13;
/** Metres behind you at which a wreck is dropped. */
const BEHIND = 150;
const EDGE = HALF_WIDTH - 1;
const ax = new Vector3(),
  ay = new Vector3(),
  before = new Vector3();
const contact = { at: new Vector3(), local: new Vector3(), push: 0, rail: false };
const point = new Vector3(),
  inverse = new Quaternion();

/** Keep pressure on a bent panel local to it. A pile-up can repeatedly hit
 * the same end, or fold the other end as the car spins. */
export function crease(
  w: Wreck,
  local: Vec,
  force: number,
  joules = force ** 2 * 145000,
  normal?: Vec,
) {
  if (force < 0.18) return;
  const { dents } = w;
  const { half } = w.body;
  const p = point.copy(local);
  if (Math.max(Math.abs(p.x / half.x), Math.abs(p.y / half.y), Math.abs(p.z / half.z)) > 1.5)
    return;
  if (joules > 0) {
    p.clamp(ax.copy(half).negate(), half);
    stress(w.frame, w.body, p, joules * 0.78, normal);
    strikeRim(w.frame, p, joules);
  }
  // The collision point may lie beyond the undeformed body after a
  // fold. Creases are bound to the original mesh in material space.
  const envelope = CARS[w.kind].half;
  p.clamp(ax.copy(envelope).negate(), envelope);
  const near = dents.find((dent) => p.distanceToSquared(dent) < 0.85 ** 2);
  if (near) {
    loadPanel(near, force);
    near.force = Math.min(1, fixed.hypot(near.force, force));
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

function hitPanel(w: Wreck, at: Vec, force: number, joules?: number, normal?: Vec) {
  point.copy(at).sub(w.body.p).applyQuaternion(inverse.copy(w.body.turn).invert());
  crease(w, point, force, joules, normal);
}

/** Forward, right and up at a place on the road, as a world vector. */
export function roadVector(s: number, along: number, across: number, up: number, out: Vector3) {
  const a = heading(s),
    sin = fixed.sin(a),
    cos = fixed.cos(a);
  return out.set(sin * along + cos * across, up, -cos * along + sin * across);
}

/** Project the deformed hull and each surviving tyre onto the road axes. */
function measure(w: Wreck) {
  const { body } = w;
  const { s, x } = locate(body.p, body.s);
  body.s = s;
  w.x = x;
  const a = heading(s),
    sin = fixed.sin(a),
    cos = fixed.cos(a);
  const { net, offset, wheels } = w.frame;
  const { width, radius } = CARS[w.kind];
  let along = 0,
    across = 0,
    low = 0,
    high = 0;
  const include = (hx: number, hy: number, hz: number) => {
    along = Math.max(along, Math.abs(ax.x * sin - ax.z * cos) + hz);
    across = Math.max(across, Math.abs(ax.x * cos + ax.z * sin) + hx);
    low = Math.max(low, hy - ax.y);
    high = Math.max(high, hy + ax.y);
  };
  const local = (i: number, v: Vector3) => {
    const j = i * 3;
    return v
      .set(
        net.rest[j] + offset[j],
        net.rest[j + 1] + offset[j + 1],
        net.rest[j + 2] + offset[j + 2],
      )
      .applyQuaternion(body.turn);
  };
  for (let i = 0; i < SHELL; i++) {
    local(i, ax);
    include(SKIN, SKIN, SKIN);
  }
  for (const wheel of wheels) {
    if (wheel.detached) continue;
    local(wheel.inner, ax);
    local(wheel.outer, ay);
    ax.lerp(ay, 0.5);
    ay.sub(ax).normalize();
    const extent = (dot: number) =>
      Math.abs(dot) * width * 0.5 + Math.sqrt(Math.max(0, 1 - dot * dot)) * radius;
    include(
      extent(ay.x * cos + ay.z * sin),
      extent(ay.y) - wheel.compression,
      extent(ay.x * sin - ay.z * cos),
    );
  }
  w.reach.s = along;
  w.reach.x = across;
  w.reach.y = low;
  w.reach.top = high;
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
  { tint = 0, credit = 0, contact = false } = {},
): Wreck {
  const { half, lift } = CARS[kind];
  const game = state.takedown!;
  const rig = kind === "mustang" ? game.rig : null;
  const q = fixed.orient(
    new Quaternion(),
    -r.pitch - (rig ? state.ride.pitch : 0),
    Math.PI - heading(r.s) - r.yaw,
    r.roll + (rig ? state.ride.roll : 0),
  );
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
  if (rig) releaseCorners(state, rig);
  const w: Wreck = {
    id: game.made++,
    kind,
    tint,
    born: state.elapsed,
    body,
    frame: rig ?? newFrame(kind),
    x: r.x,
    reach: { s: half.z, x: half.x, y: half.y, top: half.y },
    along: t.along,
    across: t.across,
    credit,
    lastBang: state.elapsed - (contact ? 0.1 : 0),
    pulse: 0,
    dents: [],
    burning: false,
  };
  release(
    w.frame,
    body,
    (r.speed || t.along) * fixed.cos(r.yaw) + t.across * fixed.sin(r.yaw),
    !!rig,
  );
  if (rig) game.rig = null;
  const blow = game.bangs.at(-1);
  if (!contact && blow && blow.t === state.elapsed && !blow.pair && blow.owner === undefined) {
    hitPanel(w, blow.p, blow.force, blow.surface === "rail" ? 0 : undefined);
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
  for (const part of game.loose) {
    const { body, wheel } = part;
    if (body.rest) continue;
    const h = dt / 3;
    for (let k = 0; k < 3; k++) {
      freeBelt(wheel, h);
      tumble(body, state, h, RUBBER, contact, wheel);
      const { y, z } = contact.local;
      if (contact.push > 0 && y * y + z * z > 0.01) {
        const n = wheel.radial.length;
        const u = Math.round((1 + fixed.atan2(z, y) / (2 * Math.PI)) * n) % n;
        deflect(wheel, u, contact.push * wheel.unsprung, 0, h, body.half.y);
      }
      if (contact.push > 1.7 && state.elapsed - part.contact > 0.06) {
        part.contact = state.elapsed;
        part.push = contact.push;
      }
    }
  }
  if (game.loose.some((p) => state.elapsed - p.born > 9 || back - p.body.s > BEHIND))
    game.loose = game.loose.filter((p) => state.elapsed - p.born <= 9 && back - p.body.s <= BEHIND);
  const pairs = game.patches.flatMap((p) => {
    const a = game.wrecks.find((w) => w.id === p.a.id),
      b = game.wrecks.find((w) => w.id === p.b.id);
    return a && b ? [{ p, a, b, active: true }] : [];
  });
  const linked: {
    clock: NonNullable<ReturnType<typeof advanceFrame>>;
    w: Wreck;
    velocity: Vector3;
    work: number;
  }[] = [];
  for (const w of game.wrecks) {
    const { body } = w;
    flexPanels(w, CARS[w.kind].half, dt);
    const coupled = pairs.some((c) => c.a === w || c.b === w);
    if (w.support && !game.wrecks.some((other) => other.id === w.support!.id)) {
      body.rest = false;
      body.still = 0;
      w.support = undefined;
    }
    if (coupled) body.rest = false;
    if (body.rest) {
      w.along = w.across = 0;
      continue;
    }
    const work = w.frame.net.crushed;
    before.copy(body.v);
    const clock = advanceFrame(state, w, dt, contact, coupled);
    if (clock) linked.push({ clock, w, velocity: before.clone(), work });
    else report(w, before, work);
  }
  if (game.patches.length) {
    for (let k = 0; k < SUBSTEPS; k++) {
      for (const pair of pairs) {
        if (pair.active) pair.active = transmit(pair.p, pair.a.frame, pair.b.frame, dt / SUBSTEPS);
      }
      for (const car of linked) car.clock.substep();
    }
    game.patches = pairs.filter((pair) => pair.active).map((pair) => pair.p);
    for (const { clock, w, velocity, work } of linked) {
      clock.finish();
      report(w, velocity, work);
    }
  }
  function report(w: Wreck, before: Vector3, crushed: number) {
    const { body } = w;
    measure(w);
    before.y -= 9.81 * dt;
    // A deformable shell stops over tens of milliseconds. Integrate
    // the patch pulse above the static support load, including the
    // energy dissipated internally. A continuous slide dies away.
    const speed = Math.max(0, Math.max(before.distanceTo(body.v), contact.push) - dt * 12);
    const flow = Math.max(0, w.frame.net.crushed - crushed);
    w.pulse = w.pulse * fixed.exp(-dt / 0.044) + speed;
    const jolt = Math.max(w.pulse, Math.sqrt((2 * flow) / w.frame.mass) * 1.75);
    if (jolt > 1.18 && contact.push > 0.14 && state.elapsed - w.lastBang > 0.09) {
      w.pulse = 0;
      w.lastBang = state.elapsed;
      const { v } = body;
      const p = contact.push > 0 ? contact.at : body.p;
      const force = Math.min(1, Math.sqrt(jolt / 13));
      crease(w, contact.local, force, 0);
      if (!w.initialHit && w.dents[0] && state.elapsed - w.born < 0.1)
        w.initialHit = { ...w.dents[0] };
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
const fleet = new Map<WreckKind, ReturnType<typeof newFrame>>();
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
    sin = fixed.sin(a),
    cos = fixed.cos(a);
  const { p, v, spin, turn } = upright;
  upright.half.copy(half);
  upright.s = r.s;
  fixed.orient(turn, -r.pitch, Math.PI - a - r.yaw, r.roll);
  path(r.s, r.x, r.y, p);
  p.add(ay.set(0, lift, 0).applyQuaternion(turn));
  before.copy(p);
  roadVector(r.s, r.speed, r.lateral, 0, v);
  spin.set(0, 0, 0);
  let parked = fleet.get(kind);
  if (!parked) {
    parked = newFrame(kind);
    fleet.set(kind, parked);
  }
  release(parked, upright, r.speed);
  const hit = collide(w.body, w.frame.mass, upright, mass, w.frame, parked);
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
  // A scrape can use the rigid solution. In a heavy collision let
  // pressure travel through both structures before either rebounds.
  const coupled = hit.speed > 6 && energy > 9500;
  const share = coupled ? 0 : energy / (a.frame.mass + b.frame.mass);
  if (coupled) {
    game.patches.push(connect(a, b, hit, !game.dry));
    for (const w of [a, b]) {
      const where = point
        .copy(at)
        .sub(w.body.p)
        .applyQuaternion(inverse.copy(w.body.turn).invert());
      const other = w === a ? b : a;
      strikeRim(w.frame, where, (energy * other.frame.mass) / (a.frame.mass + b.frame.mass));
      measure(w);
    }
  }
  hitPanel(a, at, force, share * b.frame.mass, ay.copy(hit.normal).negate());
  hitPanel(b, at, force, share * a.frame.mass, hit.normal);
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
      if (
        game.patches.some(
          (p) => (p.a.id === a.id && p.b.id === b.id) || (p.a.id === b.id && p.b.id === a.id),
        )
      )
        continue;
      const ma = a.frame.mass,
        mb = b.frame.mass;
      const hit = collide(a.body, ma, b.body, mb, a.frame, b.frame);
      if (!hit) continue;
      for (const w of [a, b]) {
        w.body.spin.clampLength(0, SPIN);
        measure(w);
      }
      // Vertical contact on another car supports a stack just as
      // ground contact does. Keep the strongest load until next tick.
      if (Math.abs(hit.normal.y) > 0.58 && hit.impulse > 0) {
        const upper = hit.normal.y > 0 ? b : a;
        const lower = upper === a ? b : a;
        const push = hit.impulse * Math.abs(hit.normal.y);
        if (push > (upper.support?.push ?? 0)) upper.support = { id: lower.id, push };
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
    w.body.p.y + w.reach.top > r.y
  );
}
