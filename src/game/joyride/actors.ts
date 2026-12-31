import { crankHz } from "./drivetrain";
import { xray } from "./xray";
import * as THREE from "three";
import { MeshBatcher } from "../core/MeshBatcher";
import { subsurface } from "../effects/Subsurface";
import { RESPONSE_UNIT } from "../freeroam/fleet";
import { CharacterAnimator } from "../player/CharacterAnimator";
import { CharacterVisual, CHARACTER_PELVIS_HEIGHT } from "../player/CharacterVisual";
import { VehicleMaterialLibrary } from "../vehicles/VehicleMaterials";
import { VehicleVisual } from "../vehicles/VehicleVisual";
import { MustangVisual } from "../vehicles/mustang/MustangVisual";
import { MUSTANG_SPEC, MUSTANGS } from "../vehicles/mustang/spec";
import { rearMirrors } from "./mirrors";
import { wake } from "./wake";
import { windscreen } from "./windscreen";
import { conditions } from "./presentation";
import { mountedBody } from "./mounted";
import { batchPatrol, compactRig, patrolInstances } from "./compactRig";
import { airArt } from "./airArt";
import { heading, path } from "./course";
import { craterArt } from "./craterArt";
import { roadHeight } from "./craters";
import type { JoyrideState, Pursuer, Rider } from "./model";
import { bodywork } from "./bodywork";
import { rollingSkin } from "./wheelSkin";
import { entry, newLook, type Look } from "./catalog";
import { chassis, struts } from "./chassis";
import { dresser } from "./dresser";
import type { Mover } from "./film";
import { STOCK, type Build } from "./garage";
import { gloss } from "./gloss";
import { rival } from "./rival";
import type { GhostPose } from "./ghost";
import { MIRROR_LAYER, type Scene } from "./scene";
import { brokenAsphalt } from "./sunset";
import { createFlares } from "./flares";
import { COUPE_TIPS } from "./exhaust";
import { crushable, fleetArt, fleetMaterial } from "./fleetArt";
import { createTrails } from "./trails";
import { lightBar, nitro, RaceArt, underCar } from "./vehicleLights";
import { CARS } from "./wreck";
import { wreckArt } from "./wreckArt";

/** Vehicle meshes face +Z. Road yaw and steering increase to the driver's right. */
function place(root: THREE.Group, rider: GhostPose) {
  if (rider.tumble) {
    placeTumble(root, rider.tumble);
    return;
  }
  path(rider.s, rider.x, rider.y, root.position);
  root.rotation.set(-rider.pitch, Math.PI - heading(rider.s) - rider.yaw, rider.roll, "YXZ");
}

function placeTumble(root: THREE.Group, body: NonNullable<GhostPose["tumble"]>) {
  root.position.set(0, -CARS.mustang.lift, 0).applyQuaternion(body.turn).add(body.p);
  root.quaternion.copy(body.turn);
}

type PaintedBody = THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial[]>;

/** What the player can turn down. Neither choice changes the race. */
export interface Comfort {
  reducedMotion: boolean;
  flashing: boolean;
}

/**
 * The white car, as film would take it at dusk. At its daylight white it
 * burned out against the wet road, and enamel that has burned out shows
 * nothing of what is around it.
 */
const EVENING = {
  ...MUSTANGS.white,
  trim: {
    ...MUSTANGS.white.trim,
    paint: [0.52, 0.525, 0.515],
    roof: [0.47, 0.465, 0.445],
  },
} as const;

/** Nothing under the wheels, so the springs push them right out. */
const HANGING = [-0.07, -0.07, -0.07, -0.07];

async function driver(
  art: RaceArt,
  lib: VehicleMaterialLibrary,
  lite: boolean,
  ground: Scene["ground"],
) {
  const car = art.keep(
    new MustangVisual(MUSTANG_SPEC, EVENING, lib, lite ? "phone" : undefined, "rigid"),
  );
  await car.ready;
  if (!car.poseRigid(0, 0, 0)) throw new Error("The Mustang could not be loaded.");
  // The independent ground projection below stays on the road during jumps.
  const shade = car.root.getObjectByName("contact-shade");
  if (shade) shade.visible = false;
  const wardrobe = dresser(car, art, lite);
  // Before anything else hangs on the car: these are its own materials, not the pool's.
  const underglow = new THREE.Color();
  const street = lite ? null : gloss(car.root, ground, underglow);
  const mount = mountedBody(car.root, art);
  const wear = bodywork(car.root, wardrobe.kit);
  const best = rival(art, car.root, lite);
  const rolling = art.keep(rollingSkin(car.rolling.map(([mesh]) => mesh)));
  const rear = rearMirrors(car.root, art, lite);
  const screen = windscreen(car.root);
  let wiping = false;
  const springs = chassis();
  const wheels = struts();
  const floor = underCar(art, car.root, true, lite);
  const boost = nitro(art, car.root, floor.contact, lite);
  const mist = wake(art, floor.contact, ground, lite);
  const tails = [-1, 1].map((side) =>
    art.halo(car.root, 0xff171b, side * 0.64, 0.8, -2.21, 1.38, 0.73),
  );
  const person = art.keep(new CharacterVisual());
  const skin = new Set<THREE.Material>();
  const animator = new CharacterAnimator();
  const seat = MUSTANG_SPEC.seats.driver;
  if (!lite)
    person.root.traverse((o) => {
      // Skin is the one physical material on the driver. Light goes into it and comes out red.
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshPhysicalMaterial)
        skin.add(o.material);
    });
  for (const m of skin)
    subsurface(m, { tint: [1, 0.36, 0.22], wrap: 0.42, through: 0.7, focus: 4 });
  // The wet road shows the car. Its lamps are already in the road's own shader.
  if (!lite)
    car.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.layers.enable(MIRROR_LAYER);
    });
  person.root.position.set(seat[0], seat[1] - CHARACTER_PELVIS_HEIGHT, seat[2]);
  car.root.add(person.root);
  art.root.add(car.root);
  function seated(dt: number, steer: number) {
    person.applyPose(
      animator.update(dt, {
        speed: 0,
        grounded: true,
        airTime: 0,
        verticalVelocity: 0,
        turnRate: 0,
        seatWeight: 1,
        steer: steer / MUSTANG_SPEC.steering.maxAngle,
        seat: {
          pelvis: seat,
          cockpit: MUSTANG_SPEC.cockpit,
          turn: steer * MUSTANG_SPEC.steering.wheelRatio,
        },
      }),
    );
  }
  // Keep a baked exterior silhouette on light devices, but retain the
  // articulated original for the driver camera and its steering-wheel IK.
  seated(0, 0);
  const silhouette = lite ? person.root.clone() : null;
  if (silhouette) {
    car.root.add(silhouette);
    compactRig(art, silhouette, 0x897e61);
  }
  /** Whatever the garage has done to it, in place and at once. */
  function dress(look: Look, build: Build) {
    if (wardrobe.dress(look, build)) wear.refit(look.spoiler !== "stock");
    boost.fit(look.exhaust, entry("flame", look.flame).hex);
    const neon = entry("neon", look.neon);
    floor.neon.visible = neon.id !== "off";
    floor.neon.material.color.set(neon.hex);
    underglow.set(neon.hex);
    const beam = new THREE.Color(entry("head", look.head).hex);
    for (const pool of floor.beams) pool.material.color.copy(beam);
  }
  dress(newLook(), STOCK);
  const update = (
    state: JoyrideState,
    dt: number,
    reducedMotion: boolean,
    cockpit: boolean,
    hood: boolean,
    ghost: GhostPose | null,
    sideways: boolean,
  ) => {
    // Looking through either side window needs the complete door mesh.
    mount(cockpit && !sideways, hood && !sideways);
    rear.mount(cockpit);
    const r = state.car;
    wear.update(state);
    // The bonnet camera looks over the kit, not through it.
    wardrobe.kit.visible = !hood;
    wardrobe.rain(ground.storm.x);
    const rain =
      cockpit && !reducedMotion ? conditions(state.elapsed, r.s, state.takedown?.dry).rain : 0;
    wiping = rain > 0;
    screen(state.elapsed, wiping ? rain * (0.72 + Math.min(1, r.speed / 70)) : 0);
    best(state, ghost, place);
    place(car.root, r);
    // The body moves on its springs over the pose the simulation gives it.
    const sprung = springs.update(state, dt, reducedMotion, wardrobe.stand.drop);
    const thrown = state.takedown?.crash?.wreck.body;
    if (thrown) {
      // The safety cell supplies the pose. Skinning adds its local displacements.
      placeTumble(car.root, thrown);
    } else {
      car.root.rotation.x += sprung.pitch - state.ride.pitch;
      car.root.rotation.z += sprung.roll + state.ride.roll;
      car.root.position.y += sprung.heave - wardrobe.stand.drop;
    }
    const stopping = state.braking || state.drifting;
    car.setLights(true, stopping);
    for (const [i, lamp] of tails.entries()) {
      // Past this much damage one tail lamp is out: a sign you can read from the chase view.
      const dead = i === 0 && state.damage > 0.6;
      lamp.material.opacity = dead ? 0.05 : stopping ? 0.6 : 0.26;
    }
    car.poseRigid(
      r.s / MUSTANG_SPEC.tyreRadius,
      -r.steer,
      r.speed,
      thrown ? HANGING : wheels(state, car.root, dt, wardrobe.stand.drop),
      wardrobe.stand,
      60 * crankHz(state.transmission.rpm, !!thrown),
    );
    rolling.update(state);
    if (silhouette) silhouette.visible = !cockpit;
    person.visible = !lite || cockpit;
    person.headVisible = !cockpit;
    if (person.visible) seated(dt, -r.steer);
    street?.(r);
    floor.place(r);
    // There is no road to lie on over a hole.
    floor.floor.visible =
      roadHeight(state, r.s, r.x) > -0.12 &&
      (!thrown || (thrown.p.y - car.root.position.y > 0.6 && thrown.p.y < 1.1));
    const box = state.transmission;
    // Unburnt fuel goes off in the pipes as an upshift cuts the drive.
    const pop = box.changes > 0 && box.direction > 0 && !thrown ? 1 - box.age / 0.13 : 0;
    boost.update(state.boosting, state.elapsed, reducedMotion, r.speed, pop);
    mist.update(r.s, thrown ? 0 : r.speed, state.boosting ? boost.tint : null, reducedMotion);
    return car.root;
  };
  const paint = () => (car.root.getObjectByName("body") as PaintedBody).material[0].color;
  return {
    update,
    dress,
    paint,
    teach: street?.teach,
    root: car.root,
    boost,
    rear: rear.draw,
    get wiping() {
      return wiping;
    },
  };
}

/** Build the game's response unit once. The pool shares all its meshes and lamp materials. */
function police(art: RaceArt, lib: VehicleMaterialLibrary, lite: boolean) {
  const source = art.keep(
    new VehicleVisual(
      RESPONSE_UNIT,
      {
        callsign: "SFPD-1",
        paint: "#15181d",
        canvas: "#1b2733",
        rear: "hardtop",
        roof: "bare",
        stripe: "#f1efe8",
      },
      lib,
      true,
    ),
  );
  source.setLights(true, false);
  source.wheels.forEach(({ spin }, i) => (spin.name = "hub-" + i));
  // The same car for when it is thrown on its roof: one shape that can be crushed.
  const shell = crushable(
    source.root,
    source.wheels.map(({ mount, spin }) => ({
      root: spin,
      radius: RESPONSE_UNIT.tyreRadius,
      z: mount.position.z,
    })),
    0x8d8a80,
    lite ? 0.09 : 0,
  );
  for (const wheel of source.wheels) wheel.mount.removeFromParent();
  if (lite) compactRig(art, source.root, 0xbaa995);
  else batchPatrol(art, source.root);
  for (const wheel of source.wheels) {
    if (lite) compactRig(art, wheel.spin, 0x22232b);
    source.root.add(wheel.mount);
  }
  // Four chasers plus the pair stationed on the next landing strip.
  const bodies = Array.from({ length: 6 }, () => source.root.clone());
  const audible: (THREE.Object3D | null)[] = [];
  const submit = lite ? undefined : patrolInstances(art, bodies);
  const pool = bodies.map((body, i) => {
    const hubs = source.wheels.map(({ spin }) => body.getObjectByName(spin.name)!);
    const floor = underCar(art, body, false, lite);
    const strobe = lightBar(art, body, lite);
    art.root.add(body);
    return { body, hubs, floor, strobe, offset: i / 6 };
  });
  let used = 0;
  function show(r: Rider, time: number, flashing: boolean, tell = 0, braking = false) {
    const { body, hubs, floor, strobe, offset } = pool[used++];
    body.visible = floor.floor.visible = true;
    place(body, r);
    if ("lateral" in r) body.rotation.z += (r as Pursuer).lateral * 0.0075;
    for (let i = 0; i < hubs.length; i++) {
      hubs[i].rotation.set(r.s / RESPONSE_UNIT.tyreRadius, i < 2 ? -r.steer : 0, 0, "YXZ");
    }
    floor.place(r);
    strobe(time + offset, !flashing, floor.neon.material.color, tell, braking);
  }

  function update(state: JoyrideState, flashing: boolean) {
    used = 0;
    for (const r of state.roadblocks) {
      if (used < 2 && r.active && Math.abs(r.s - state.car.s) < (lite ? 105 : 165))
        show(r, state.elapsed, flashing);
    }
    // Even when a blockade is visible, never hide a cruiser close enough to hit.
    for (let i = 0; i < state.police.length; i++) {
      const r = state.police[i];
      audible[i] = null;
      if (r.rival) continue;
      // The unit making a move is always drawn, however far off it signals.
      const range = i === state.playUnit ? 120 : lite ? (i < 2 ? 56 : 30) : 105;
      if (r.active && used < pool.length && Math.abs(r.s - state.car.s) < range) {
        audible[i] = pool[used].body;
        show(r, state.elapsed, flashing, r.tell, state.play === "box" && r.tell >= 1);
      }
    }
    for (let i = used; i < pool.length; i++)
      pool[i].body.visible = pool[i].floor.floor.visible = false;
  }
  /** Everything drawn for them, but not the light and shade they lay on the road. */
  const shown = [...bodies, ...art.root.children.filter((o) => o instanceof THREE.InstancedMesh)];
  return { update, submit, bodies, shown, shell, audible };
}

/** Each striped barricade is one rigid prop, not a set of individually simulated boards. */
function barriers(art: RaceArt) {
  const batch = new MeshBatcher();
  const box = new THREE.BoxGeometry();
  const material = (color: number) => art.keep(new THREE.MeshBasicMaterial({ color }));
  const posts = material(0x222940),
    coral = material(0xff462d),
    white = material(0xfff8df),
    amber = material(0xffbd39);
  for (const x of [-0.68, 0.68]) {
    batch.add(box, posts, [x, 0.62, 0], undefined, [0.08, 1.21, 0.09]);
    batch.add(box, posts, [x, 0.045, 0], undefined, [0.29, 0.09, 0.64]);
  }
  for (const y of [0.47, 0.99]) {
    batch.add(box, coral, [0, y, 0], undefined, [1.85, 0.25, 0.058]);
    for (let i = -3; i <= 3; i++)
      batch.add(box, white, [i * 0.24, y, -0.036], [0, 0, -0.35], [0.114, 0.24, 0.012]);
  }
  batch.add(box, amber, [0, 1.26, 0], undefined, [0.15, 0.2, 0.135]);
  box.dispose();
  const template = new THREE.Group();
  for (const g of batch.build(template, { castShadow: false, receiveShadow: false })) art.keep(g);
  const props: THREE.Group[] = [];
  return (state: JoyrideState, reducedMotion: boolean) => {
    let count = 0;
    for (const panel of state.panels) {
      const age = panel.hitAt < 0 ? 0 : state.elapsed - panel.hitAt;
      if (age > 2 || Math.abs(panel.s - state.car.s) > 128) continue;
      if (count === props.length) {
        const next = template.clone();
        props.push(next);
        art.root.add(next);
      }
      const prop = props[count++];
      prop.visible = true;
      const dir = panel.x < 0 ? -1 : 1;
      const t = age * (reducedMotion ? 0.4 : 1);
      const lift = Math.max(0, 8 * t - 4.905 * t * t);
      path(panel.s + t * 14, panel.x + dir * t * 5.8, lift, prop.position);
      prop.rotation.set(8 * t * dir, Math.PI - heading(panel.s) + 6.88 * dir * t, 5.55 * t);
    }
    for (let i = count; i < props.length; i++) props[i].visible = false;
  };
}

const mover = (
  root: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
): Mover => ({ root, centre: new THREE.Vector3(x, y, z), half: new THREE.Vector3(w, h, d) });

export async function createActors(
  { scene, ground }: Pick<Scene, "scene" | "ground">,
  lite: boolean,
) {
  const art = new RaceArt();
  try {
    const materials = art.keep(new VehicleMaterialLibrary());
    const player = await driver(art, materials, lite, ground);
    const chase = police(art, materials, lite);
    const props = barriers(art);
    const trails = createTrails(art, lite);
    const wreckage = art.keep(
      craterArt(art.root, art.keep(brokenAsphalt(ground.road)), lite, lite ? null : ground.detail),
    );
    const air = art.keep(airArt(art, ground, lite));
    const skin = art.keep(fleetMaterial(lite));
    if (skin instanceof THREE.MeshStandardMaterial) player.teach?.(skin);
    const flares = art.keep(createFlares(lite ? 40 : 96));
    art.root.add(flares.mesh);
    const fleet = fleetArt(art, skin, chase.shell, flares, lite);
    // A mount on the instanced coupé for the camera shutter, the exhaust
    // jets and their sound. Its tyre shadow stays on the ground in flight.
    const coupe = new THREE.Group();
    coupe.visible = false;
    fleet.root.add(coupe);
    const footprint = underCar(art, coupe, true, lite);
    const flame = nitro(art, coupe, footprint.contact, lite);
    flame.fit(COUPE_TIPS, 0xff7c19);
    footprint.neon.material.color.setHex(0xff860d);
    footprint.floor.visible = false;
    const inspect = xray(art);
    const damage = wreckArt(art, fleet, air.plumes, ground.light, player.paint, lite);
    // The wet road shows what is overhead, and who is behind.
    for (const o of [air.ship, air.smoke, flares.mesh, fleet.root, damage.solid, ...chase.shown])
      o.traverse((part) => part.layers.enable(MIRROR_LAYER));
    scene.add(art.root);
    return {
      dress: player.dress,
      rear: player.rear,
      emitters: {
        get wiping() {
          return player.wiping;
        },
        patrol: chase.audible,
        aircraft: air.ship,
        landings: damage.landings,
        get exhaust() {
          return player.boost.nozzles;
        },
      },
      update(
        state: JoyrideState,
        dt: number,
        { reducedMotion, flashing }: Comfort,
        cockpit = false,
        hood = false,
        ghost: GhostPose | null = null,
        sideways = false,
        subject?: number,
      ) {
        const body = player.update(state, dt, reducedMotion, cockpit, hood, ghost, sideways);
        chase.update(state, flashing);
        const other = state.police[0];
        coupe.visible = !!other.rival && other.active && Math.abs(other.s - state.car.s) < 140;
        footprint.floor.visible = coupe.visible && roadHeight(state, other.s, other.x) > -0.12;
        if (coupe.visible) {
          place(coupe, other);
          chase.audible[0] = coupe;
          footprint.place(other);
          flame.update(state.takedown!.duel!.boosting, state.elapsed, reducedMotion);
        }
        props(state, reducedMotion);
        wreckage.update(state, dt, reducedMotion);
        trails(state, dt, reducedMotion);
        flares.begin();
        flares.material.uniforms.mist.value = ground.storm.z;
        fleet.update(state, dt, flashing);
        flares.end();
        air.update(state, dt, { reducedMotion, flashing }, cockpit || hood);
        damage.update(state, dt, reducedMotion, flashing);
        inspect(
          subject === undefined ? undefined : state.takedown?.wrecks.find((w) => w.id === subject),
        );
        return body;
      },
      submit: chase.submit,
      /** What the camera's shutter has to follow: every vehicle, by the box it fills. */
      movers: [
        mover(player.root, 0, 0.78, 0, 1.08, 0.75, 2.5),
        mover(air.ship, 0, 0.2, -1.6, 6, 2.6, 7),
        mover(coupe, 0, 0.68, 0, 1, 0.69, 2.35),
        ...chase.bodies.map((body) => mover(body, 0, 1.22, 0, 1.15, 1.19, 2.6)),
      ],
      dispose: () => art.dispose(),
    };
  } catch (error) {
    art.dispose();
    throw error;
  }
}
