import * as T from "three";
import { mulberry32 } from "@/lib/freeroam/rng";
import { heading, path, railSide } from "./course";
import { DEBRIS_STEP, tumble, type Lump, type Stuff } from "./debris";
import type { FleetArt } from "./fleetArt";
import { suspensionArt } from "./suspensionArt";
import { looseSkin } from "./wheelSkin";
import { SECTORS } from "./structure";
import { block, coat, loft, turned, Workshop, type V } from "./shapes";
import type { Plumes } from "./plumes";
import type { GroundLight } from "./light";
import type { Bang, JoyrideState, Wreck } from "./model";
import { createSparks } from "./sparks";
import { GOLD } from "./fleetShapes";
import { TINTS } from "./traffic";
import type { RaceArt } from "./vehicleLights";
import { CARS } from "./wreck";

/**
 * What comes off a car: wheels, doors, bumpers, glass, sparks, steam and fire.
 * All of it is thrown by what the simulation records, and none of it is read
 * back. The pieces settle by the solver that settles the thrown road.
 */
const LOOSE: Stuff = { bounce: 0.42, friction: 0.5, air: 0.12, settle: 0.5, solid: false };
export { RUBBER } from "./runningGear";
type Piece = "wheel" | "panel" | "bumper" | "shard";
export interface Landing {
  piece: Piece;
  p: T.Vector3;
  push: number;
}
const HALF: Record<Piece, T.Vector3> = {
  wheel: new T.Vector3(0.11, 0.32, 0.32),
  panel: new T.Vector3(0.5, 0.05, 0.38),
  bumper: new T.Vector3(0.8, 0.09, 0.1),
  shard: new T.Vector3(0.05, 0.015, 0.045),
};
const NONE = new T.MeshBasicMaterial();

/** `skin` is white, so that an instance's colour is its paint. */
function shape(piece: Piece): T.BufferGeometry {
  const w = new Workshop();
  const skin = coat([1, 1, 1], 0.4);
  if (piece === "wheel") {
    const tyre = coat([0.018, 0.018, 0.019], 0.85),
      rim = coat([0.4, 0.41, 0.43], 0.4, 0.5);
    w.add(tyre, turned([[0.2, 0.1], [0.29, 0.11], [0.32, 0.08], [0.32, -0.08], [0.29, -0.11], [0.2, -0.1]], 18)); // prettier-ignore
    w.add(
      rim,
      turned(
        [
          [0, 0.05],
          [0.2, 0.08],
          [0.2, -0.06],
          [0, -0.04],
        ],
        12,
      ),
    );
  }
  if (piece === "panel") {
    // A door skin, folded across the middle.
    const at = (t: number): V[] => {
      const z = -0.38 + 0.76 * t,
        y = 0.09 * Math.sin(t * 3.1) - 0.04;
      return [[-0.5, y - 0.03, z], [-0.1, y + 0.05, z + 0.02], [0.3, y, z - 0.03], [0.5, y - 0.07, z], [0.3, y - 0.014, z - 0.03], [-0.1, y + 0.036, z + 0.02]]; // prettier-ignore
    };
    w.add(skin, loft([at(0), at(0.3), at(0.55), at(1)]));
  }
  if (piece === "bumper") {
    const at = (x: number): V[] => {
      const z = -0.16 * x * x * (x > 0 ? 1.5 : 1);
      return [[x, -0.09, z - 0.04], [x, -0.07, z + 0.06], [x, 0.07, z + 0.07], [x, 0.09, z - 0.03]]; // prettier-ignore
    };
    w.add(skin, loft([-0.8, -0.4, 0.05, 0.5, 0.8].map(at)));
    w.add(coat([0.02, 0.02, 0.022], 0.7), block([1.1, 0.05, 0.05], [0, 0, -0.02]));
  }
  if (piece === "shard")
    w.add(skin, loft([[[-0.05, 0, -0.04], [0.02, 0.01, -0.045], [0.04, 0, 0.01]], [[-0.03, 0.012, -0.03], [0.03, 0.02, -0.03], [0.02, 0.012, 0.045]]])); // prettier-ignore
  const g = w.finish([NONE, NONE])[0].geometry;
  for (const name of ["rest", "shade", "wear", "rub", "surface"]) g.deleteAttribute(name);
  g.clearGroups();
  return g;
}

const GLASS = [0xbfd6d8, 0xd9e6e4, 0xff7a1e, 0xd0201c].map((c) => new T.Color(c));

export function wreckArt(
  art: RaceArt,
  fleet: FleetArt,
  smoke: Pick<Plumes, "emit">,
  light: GroundLight,
  paint: () => T.Color,
  lite: boolean,
) {
  const root = new T.Group();
  root.name = "Wreckage";
  art.root.add(root);
  const most: Record<Piece, number> = lite
    ? { wheel: 8, panel: 12, bumper: 5, shard: 40 }
    : { wheel: 22, panel: 46, bumper: 14, shard: 260 };
  const material = art.keep(
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.12 }),
  );
  const heaps = (["wheel", "panel", "bumper", "shard"] as Piece[]).map((piece) => {
    const mesh = art.keep(new T.InstancedMesh(art.keep(shape(piece)), material, most[piece]));
    mesh.name = piece;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.castShadow = !lite && piece !== "shard";
    mesh.receiveShadow = !lite;
    mesh.setColorAt(0, new T.Color());
    mesh.count = 0;
    root.add(mesh);
    return { piece, mesh, lumps: [] as Lump[], next: 0 };
  });
  const rods = suspensionArt(art, root, lite);
  const profiles = new Float32Array(most.wheel * SECTORS * 4);
  const map = art.keep(new T.DataTexture(profiles, SECTORS, most.wheel, T.RGBAFormat, T.FloatType));
  map.needsUpdate = true;
  const tyres = heaps[0].mesh;
  tyres.material = art.keep(material.clone());
  looseSkin(map, tyres.material);
  if (!lite) {
    tyres.customDepthMaterial = art.keep(
      new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking }),
    );
    looseSkin(map, tyres.customDepthMaterial);
  }
  const sparks = art.keep(createSparks(lite ? 220 : 1300));
  root.add(sparks.mesh);

  let rng = mulberry32(90210),
    seen = new Set<number>(),
    heard = 0,
    hits = 0,
    last = -1,
    owed = 0;
  const vents = new Map<string, number>();
  const landings: Landing[] = [];
  const strikePoint = { at: new T.Vector3(), local: new T.Vector3(), rail: false, push: 0 };
  const m = new T.Matrix4(),
    one = new T.Vector3(1, 1, 1),
    scale = new T.Vector3(),
    v = new T.Vector3(),
    at = new T.Vector3(),
    tint = new T.Color();
  const wide = () => rng() - 0.5;

  function shed(
    piece: Exclude<Piece, "wheel">,
    from: Lump,
    how: { out: number; up: number },
    colour: T.Color,
  ) {
    const heap = heaps.find((h) => h.piece === piece)!;
    const half = HALF[piece];
    // Somewhere on the shell it is leaving, moving as that bit of it moves.
    at.set(wide() * 2 * from.half.x, wide() * 1.4 * from.half.y, wide() * 2 * from.half.z);
    at.applyQuaternion(from.turn);
    const p = at.clone().add(from.p);
    p.y = Math.max(p.y, half.length() * 0.6);
    const flung = v.crossVectors(from.spin, at).clone();
    const lump: Lump = {
      p,
      v: flung
        .add(from.v)
        .addScaledVector(at.setY(0).normalize(), how.out * (0.4 + rng()))
        .add(at.set(wide() * how.out, how.up * (0.3 + rng()), wide() * how.out)),
      turn: new T.Quaternion().setFromEuler(new T.Euler(rng() * 6, rng() * 6, rng() * 6)),
      spin: new T.Vector3(wide(), wide(), wide()).multiplyScalar(20),
      half,
      s: from.s,
      still: 0,
      anchor: p.clone(),
      rest: false,
    };
    // The oldest piece gives up its place.
    const i = heap.next;
    heap.next = (i + 1) % most[piece];
    heap.lumps[i] = lump;
    heap.mesh.setColorAt(i, colour);
    heap.mesh.instanceColor!.needsUpdate = true;
  }

  const shell = (w: Wreck) =>
    w.kind === "mustang"
      ? tint.copy(paint())
      : w.kind === "coupe"
        ? tint.setHex(GOLD)
        : w.kind === "cruiser"
          ? tint.setHex(rng() < 0.55 ? 0x15181d : 0xd9d6cc)
          : tint.setHex(TINTS[w.tint % TINTS.length]);
  const plain = new T.Color(1, 1, 1);

  /** Glass, trim and hot metal, all at once. */
  function burst(w: Wreck, force: number, calm: boolean) {
    const some = (n: number) => Math.round(n * force * (lite ? 0.3 : 1) * (calm ? 0.5 : 1));
    for (let i = some(17); i > 0; i--)
      shed("shard", w.body, { out: 5, up: 5 }, GLASS[Math.floor(rng() ** 1.7 * GLASS.length)]);
    for (let i = some(1.5); i > 0; i--) shed("panel", w.body, { out: 4, up: 5 }, shell(w));
  }

  function strike(b: Bang, calm: boolean) {
    const n = Math.round((lite ? 12 : 46) * (0.25 + b.force) * (calm ? 0.35 : 1));
    const speed = Math.hypot(b.v.x, b.v.z);
    for (let i = 0; i < n; i++) {
      // A fan that leaves along the slide, most of it low and fast.
      const a = rng() * 2 * Math.PI,
        r = 2 + 9 * rng() * (0.4 + b.force);
      sparks.emit(
        { x: b.p.x + wide() * 0.7, y: Math.max(0.06, b.p.y), z: b.p.z + wide() * 0.7 },
        [
          b.v.x * (0.5 + 0.6 * rng()) + Math.cos(a) * r,
          0.8 + 6.5 * rng() * rng() * (0.5 + b.force) + speed * 0.02,
          b.v.z * (0.5 + 0.6 * rng()) + Math.sin(a) * r,
        ],
        b.t + 0.03 * rng(),
        0.25 + 0.75 * rng(),
      );
    }
  }

  /** Your own car, against a rail or another car. */
  function mine(state: JoyrideState, now: number, calm: boolean) {
    const { car, impacts } = state;
    const a = heading(car.s);
    const spray = (x: number, z: number, force: number) => {
      const p = path(car.s + z * 2, car.x + x * 0.98, car.y + 0.42, at);
      const v = car.speed * 0.62;
      // Off the metal and away from what it touched.
      strike(
        {
          t: now,
          p: { x: p.x, y: p.y, z: p.z },
          v: { x: Math.sin(a) * v - Math.cos(a) * x * 3, y: 0, z: -Math.cos(a) * v - Math.sin(a) * x * 3 },
          force,
        },
        calm,
      ); // prettier-ignore
    };
    for (; hits < impacts.length; hits++) {
      const i = impacts[hits];
      if (now - i.t < 0.32 && i.kind !== "crater")
        spray(i.kind === "landing" ? 0 : i.x, i.z * 0.8, i.force * 0.7);
    }
    if (state.scraping && due("scrape", now, lite ? 0.06 : 0.02))
      spray(railSide(car), wide(), -0.14);
  }

  function clear() {
    for (const heap of heaps) {
      heap.lumps.length = heap.next = heap.mesh.count = 0;
    }
    sparks.clear();
    vents.clear();
    seen = new Set();
    heard = hits = owed = 0;
    rng = mulberry32(90210);
  }

  /** True once every `gap` seconds for each name. */
  function due(name: string, now: number, gap: number) {
    if (now < (vents.get(name) ?? 0)) return false;
    vents.set(name, now + gap);
    return true;
  }

  function burn(w: Wreck, now: number, calm: boolean) {
    const { body } = w;
    const { half } = body;
    const age = now - w.born;
    const size = w.kind === "truck" ? 1.7 : 1;
    const puff = (heat: number, spread: number) => {
      at.set(wide() * 1.5 * half.x, half.y * 0.5, (0.25 + wide() * spread) * half.z);
      at.applyQuaternion(body.turn).add(body.p);
      return { x: at.x, y: Math.max(0.3, at.y), z: at.z, heat, born: now };
    };
    const drift = { vx: body.v.x * 0.55, vz: body.v.z * 0.55 };
    if (w.burning) {
      const rate = (lite ? 0.16 : 0.055) * (age > 14 ? 2.4 : 1);
      if (due("fire" + w.id, now, rate)) {
        smoke.emit({
          ...puff(1, 1.4), ...drift, vy: 1.4 + rng(), life: 0.5 + 0.35 * rng(), from: 0.5 * size, to: 1.5 * size,
          alpha: calm ? 0.4 : 0.85, drag: 1.6, lift: 3.4, tint: 0x2a1a12,
        }); // prettier-ignore
        smoke.emit({
          ...puff(0.12, 1.2), ...drift, vy: 2.2 + rng(), life: 3 + 1.6 * rng(), from: 0.7 * size, to: 4.6 * size,
          alpha: calm ? 0.22 : 0.5, drag: 0.8, lift: 2.1, tint: 0x141214,
        }); // prettier-ignore
      }
      return;
    }
    if (age < 7 && due("steam" + w.id, now, lite ? 0.22 : 0.09))
      smoke.emit({
        ...puff(0, 0.6), ...drift, vy: 1.3 + rng(), life: 1.2 + rng(), from: 0.4, to: 2.4,
        alpha: (calm ? 0.12 : 0.3) * (1 - age / 7), drag: 1.1, lift: 1.2, tint: 0x9aa0a6,
      }); // prettier-ignore
  }

  /** A hurt cruiser says so before it goes. */
  function trouble(state: JoyrideState, now: number, calm: boolean) {
    state.takedown!.units.forEach(({ hurt }, i) => {
      const unit = state.police[i];
      if (!unit?.active || hurt < 0.4 || Math.abs(unit.s - state.car.s) > 90) return;
      if (!due("unit" + i, now, (lite ? 0.18 : 0.07) / hurt)) return;
      const a = heading(unit.s) + unit.yaw;
      path(unit.s, unit.x, unit.y + 1.05, at);
      const bad = hurt > 0.8 && rng() < 0.4;
      smoke.emit({
        x: at.x + Math.sin(a) * 1.8 + wide() * 0.8,
        y: at.y,
        z: at.z - Math.cos(a) * 1.8 + wide() * 0.8,
        vx: Math.sin(a) * unit.speed * 0.6,
        vy: 1.2 + rng(),
        vz: -Math.cos(a) * unit.speed * 0.6,
        born: now,
        life: bad ? 0.35 : 0.7 + 0.7 * hurt,
        from: 0.35,
        to: bad ? 0.9 : 1.2 + 1.5 * hurt,
        heat: bad ? 0.9 : 0,
        alpha: (calm ? 0.14 : 0.4) * hurt,
        drag: 1.4,
        lift: 1.4,
        tint: hurt > 0.7 ? 0x24211f : 0x82868c,
      });
    });
  }

  /** The ground lights up round the nearest thing on fire. */
  function glow(state: JoyrideState, now: number, calm: boolean) {
    let near: Wreck | null = null;
    for (const w of state.takedown!.wrecks)
      if (w.burning && (!near || Math.abs(w.body.s - state.car.s) < Math.abs(near.body.s - state.car.s)))
        near = w; // prettier-ignore
    const flash = light.uniforms.flash.value;
    if (!near) return;
    const fresh = Math.max(0, 1 - (now - near.born) / 0.8);
    const flicker = 0.08 * Math.sin(now * 17) + 0.05 * Math.sin(now * 41 + 1);
    const power = 0.4 + (calm ? 0 : flicker + 0.8 * fresh * fresh);
    if (power > flash.w) flash.set(near.body.p.x, near.body.p.y + 0.7, near.body.p.z, power);
  }

  return {
    /** Shaded by the scene and shown in the wet road. */
    solid: root,
    landings,
    update(state: JoyrideState, dt: number, calm: boolean, flashing = true) {
      landings.length = 0;
      const now = state.elapsed;
      const previous = last;
      const game = state.takedown;
      if (now < last || now - last > 0.5 || !game) clear();
      last = now;
      root.visible = !!game;
      if (!game) return;
      for (const w of game.wrecks) {
        if (!seen.has(w.id)) {
          seen.add(w.id);
          // Scrubbing into the middle of a run must not re-launch every
          // bumper or plume from the start. Missing wheels stay missing.
          const fresh = now - w.born < 0.32;
          if (fresh) burst(w, fleet.looks.get(w.id)?.crush ?? 0.3, calm);
          if (fresh && (w.initialHit?.force ?? 0) > 0.75 && Math.abs(w.initialHit?.z ?? 0) > 1.42)
            shed("bumper", w.body, { out: 2, up: 2.8 }, shell(w));
          if (fresh && w.burning && !lite)
            for (let i = 0; i < 9; i++)
              smoke.emit({
                x: w.body.p.x + wide(), y: w.body.p.y + rng(), z: w.body.p.z + wide(),
                vx: w.body.v.x * 0.5 + wide() * 7, vy: 2 + 5 * rng(), vz: w.body.v.z * 0.5 + wide() * 7,
                born: now, life: 0.5 + 0.5 * rng(), from: 0.8, to: 3.6 + 2 * rng(), heat: 1, alpha: 0.9, drag: 2.2, lift: 3, tint: 0x3a2418,
              }); // prettier-ignore
        }
        if (Math.abs(w.body.s - state.car.s) > 170) continue;
        burn(w, now, calm);
        // Dragging steel leaves a tail of fire on the road behind it.
        const speed = Math.hypot(w.body.v.x, w.body.v.z);
        const low = w.frame.sliding;
        if (low && speed > 5 && due("drag" + w.id, now, lite ? 0.07 : 0.022))
          strike(
            {
              t: now,
              p: { x: w.body.p.x + wide() * w.reach.x, y: 0.08, z: w.body.p.z + wide() * w.reach.x },
              v: { x: w.body.v.x * 0.7, y: 0, z: w.body.v.z * 0.7 },
              force: -0.12 + Math.min(0.16, speed * 0.004),
            },
            calm,
          ); // prettier-ignore
      }
      for (; heard < game.bangs.length; heard++) {
        const b = game.bangs[heard];
        if (now - b.t > 0.4) continue;
        strike(b, calm);
        if (b.force <= 0.5 || (b.surface && !b.pair)) continue;
        if (b.pair) {
          // A resolved contact names both cars, even after a skipped frame.
          for (const w of game.wrecks) {
            if (!b.pair.includes(w.id)) continue;
            burst(w, 0.55 * b.force, calm);
          }
          continue;
        }
        const hit = game.wrecks.find((w) =>
          b.owner !== undefined
            ? w.id === b.owner
            : w.body.p.distanceTo(b.p) < CARS[w.kind].half.z + 1.2,
        );
        if (hit) burst(hit, 0.35 * b.force, calm);
      }
      mine(state, now, calm);
      trouble(state, now, calm);
      glow(state, now, calm || !flashing);
      owed = Math.min(owed + dt, 0.1);
      const steps = Math.floor(owed / DEBRIS_STEP);
      owed -= steps * DEBRIS_STEP;
      rods(state);
      tyres.count = 0;
      for (const { body: l, wheel, contact, push } of game.loose) {
        if (contact >= 0 && previous >= 0 && contact > previous && now - previous < 0.16)
          landings.push({ piece: "wheel", p: l.p.clone(), push });
        if (Math.abs(l.s - state.car.s) > 160 || tyres.count >= most.wheel) continue;
        const i = tyres.count++;
        const sx = l.half.x / HALF.wheel.x,
          sy = l.half.y / HALF.wheel.y;
        tyres.setMatrixAt(i, m.compose(l.p, l.turn, scale.set(sx, sy, sy)));
        tyres.setColorAt(i, plain);
        for (let k = 0; k < SECTORS; k++) {
          const j = (i * SECTORS + k) * 4;
          profiles[j] = wheel.radial[k] / sy;
          profiles[j + 1] = wheel.lateral[k] / sx;
          profiles[j + 2] = wheel.rubber[k] / sy;
          profiles[j + 3] = wheel.shear[k] / sx;
        }
      }
      tyres.visible = !!tyres.count;
      if (tyres.count)
        tyres.instanceColor!.needsUpdate =
          tyres.instanceMatrix.needsUpdate =
          map.needsUpdate =
            true;
      for (const { piece, mesh, lumps } of heaps) {
        if (piece === "wheel") continue;
        for (const [i, l] of lumps.entries()) {
          for (let n = 0; n < steps && !l.rest; n++) {
            tumble(l, state, DEBRIS_STEP, LOOSE, strikePoint);
            // Ignore normal resting support. Each audible knock belongs
            // to a real contact in this frame, not to the parent wreck.
            if (strikePoint.push > 1.55) {
              landings.push({ piece, p: strikePoint.at.clone(), push: strikePoint.push });
            }
          }
          // Carried on to the moment shown, or slow motion would show each step.
          at.copy(l.p);
          if (!l.rest) at.addScaledVector(l.v, owed);
          mesh.setMatrixAt(i, m.compose(at, l.turn, one));
        }
        mesh.count = lumps.length;
        mesh.visible = lumps.length > 0;
        if (lumps.length) mesh.instanceMatrix.needsUpdate = true;
      }
      sparks.update(now);
    },
  };
}
