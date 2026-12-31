import * as T from "three";
import { mulberry32 } from "@/lib/freeroam/rng";
import type { Comfort } from "./actors";
import { heading, path } from "./course";
import type { GroundLight } from "./light";
import type { Blast, JoyrideState } from "./model";
import { gunship, rocket } from "./gunship";
import { plumes } from "./plumes";
import { SUN } from "./sunset";
import type { RaceArt } from "./vehicleLights";

/**
 * Everything in the air and everything that burns, drawn from the state of the
 * race. The helicopter leans the way its own speed says it must. Fire, smoke
 * and light are placed by the blasts the simulation records.
 */
const MOST_MISSILES = 4;
const smooth = T.MathUtils.smoothstep;

/** Light from a blast, `age` seconds on. Without flashing it swells instead of popping. */
export function glare(age: number, flashing: boolean): number {
  if (age < 0 || age > 1.6) return 0;
  const after = 0.5 * Math.max(0, 1 - age / 1.6) ** 2;
  if (!flashing) return 0.9 * after * smooth(age, 0, 0.35);
  return Math.max(0, 1 - age / 0.32) ** 2 * 2.2 + after * 1.4;
}

export function airArt(
  art: RaceArt,
  ground: { tile: T.Texture; light: GroundLight; haze: T.Color; storm: T.Vector3 },
  lite: boolean,
) {
  const root = new T.Group();
  root.name = "Airstrike";
  art.root.add(root);
  const ship = art.keep(gunship(lite));
  root.add(ship.root);
  const smoke = art.keep(plumes(lite ? 260 : 1100, ground.tile, SUN));
  root.add(smoke.mesh);
  const { light } = ground;
  smoke.material.uniforms.flash = light.uniforms.flash;

  // Real lamps for the cars and scenery. The road reads the same values itself.
  const blaze = lite ? null : new T.PointLight(0xff8a3a, 0, 60, 1.6);
  const spot = lite ? null : new T.SpotLight(0xd9ecff, 0, 170, 0.095, 0.55, 0.25);
  if (blaze) root.add(blaze);
  if (spot) root.add(spot, spot.target);

  const shell = art.keep(rocket());
  const skin = art.keep(
    new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.4, roughness: 0.42 }),
  );
  const rounds = Array.from({ length: MOST_MISSILES }, () => {
    const body = new T.Mesh(shell, skin);
    body.castShadow = !lite;
    body.scale.setScalar(1.25);
    root.add(body);
    const glow = art.halo(root, 0xffa04a, 0, 0, 0, 3.4, 3.4);
    const core = art.halo(root, 0xfff2cf, 0, 0, 0, 1.2, 1.2);
    return { body, glow, core };
  });
  const beaconGlow = art.halo(root, 0xff2418, 0, 0, 0, 4, 4);
  const lampGlow = art.halo(root, 0xdcebff, 0, 0, 0, 6, 6);

  /** Trails are laid by distance flown, so a slow frame leaves no gaps. */
  const trails = new Map<number, { at: T.Vector3; left: number }>();

  // The marker: a ring on the road and a low curtain above it, so it can be
  // read from a driver's height as well as from above.
  const markMaterial = (curtain: boolean) =>
    art.keep(
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
        // The front and back of the curtain overlap the ring. Alpha keeps
        // the bright marks coloured and the road visible through the centre.
        blending: T.NormalBlending,
        uniforms: { time: new T.Uniform(0), close: new T.Uniform(0), held: new T.Uniform(0) },
        vertexShader: `varying vec2 at;
          void main(){at=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `varying vec2 at; uniform float time,close,held;
          void main(){
            ${
              curtain
                ? `float a=pow(1.-at.y,2.2)*(.35+.65*step(.5,fract(at.x*12.+time*.35*(1.-held))));
                   a*=.16+.12*held;`
                : `vec2 p=at*2.-1.; float r=length(p), t=atan(p.y,p.x);
                   float rim=1.-smoothstep(0.,.045,abs(r-.93));
                   float shut=1.-smoothstep(0.,.05,abs(r-mix(.12,.93,close)));
                   float dash=step(.42,fract(t*1.9099+time*.5*(1.-held)));
                   float cross=(1.-smoothstep(0.,.03,min(abs(p.x),abs(p.y))))*step(.55,r)*step(r,.93);
                   float marks=max(rim*(.55+.4*dash),max(shut*.9,cross*.8));
                   float a=max(marks,(.07+.05*held)*step(r,.93));`
            }
            gl_FragColor=vec4(mix(vec3(1.,.12,.025),vec3(1.,.36,.06),held),a);
            #include <colorspace_fragment>
          }`,
      }),
    );
  const disc = art.keep(new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2));
  const wall = art.keep(new T.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0));
  const marks = Array.from({ length: MOST_MISSILES }, () => {
    const ring = new T.Mesh(disc, markMaterial(false)),
      curtain = new T.Mesh(wall, markMaterial(true));
    ring.renderOrder = 104;
    curtain.renderOrder = 105;
    curtain.scale.set(1, 1.5, 1);
    const group = new T.Group();
    group.add(ring, curtain);
    root.add(group);
    return { group, ring, curtain };
  });

  // The sight it lays on you while it locks.
  const laser = new T.Mesh(
    art.keep(new T.CylinderGeometry(1, 1, 1, 5, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5)),
    art.keep(
      new T.MeshBasicMaterial({
        color: 0xff2a14,
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    ),
  );
  laser.renderOrder = 106;
  root.add(laser);
  // The shock front, pressed flat by the road.
  const shock = new T.Mesh(
    disc,
    art.keep(
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        uniforms: { power: new T.Uniform(0) },
        vertexShader: `varying vec2 at;
          void main(){at=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `varying vec2 at; uniform float power;
          void main(){
            float r=length(at);
            float a=smoothstep(.84,.97,r)*(1.-smoothstep(.97,1.,r));
            gl_FragColor=vec4(vec3(1.,.72,.45)*a*power,1.);
            #include <colorspace_fragment>
          }`,
      }),
    ),
  );
  shock.renderOrder = 104;
  root.add(shock);
  // Without the volumetric pass, the beam is a cone of its own.
  const cone = lite
    ? new T.Mesh(
        art.keep(
          new T.CylinderGeometry(0.012, 0.085, 1, 18, 1, true)
            .translate(0, -0.5, 0)
            .rotateX(-Math.PI / 2),
        ),
        art.keep(
          new T.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: T.DoubleSide,
            blending: T.AdditiveBlending,
            uniforms: { power: new T.Uniform(0) },
            vertexShader: `varying float along,facing;
              void main(){
                along=1.-uv.y; vec4 p=modelViewMatrix*vec4(position,1.);
                facing=abs(dot(normalize(normalMatrix*vec3(normal.xy,0.)),normalize(p.xyz)));
                gl_Position=projectionMatrix*p;
              }`,
            fragmentShader: `varying float along,facing; uniform float power;
              void main(){
                float a=power*facing*facing*(1.-smoothstep(.1,1.,along))*.16;
                gl_FragColor=vec4(vec3(.75,.88,1.)*a,1.);
                #include <colorspace_fragment>
              }`,
          }),
        ),
      )
    : null;
  if (cone) {
    cone.renderOrder = 106;
    root.add(cone);
  }

  let last = -1,
    seen = 0,
    wash = 0;
  const lean = { pitch: 0, roll: 0, yaw: 0, speed: 0, lateral: 0 };
  const aim = new T.Vector3();
  let rng = mulberry32(50321);
  const p = new T.Vector3(),
    q = new T.Vector3(),
    fwd = new T.Vector3(),
    lookAt = new T.Matrix4(),
    zero = new T.Vector3(),
    up = new T.Vector3(0, 1, 0);

  function explode(state: JoyrideState, b: Blast, reduced: boolean) {
    if (state.elapsed - b.t > 0.55) return;
    const n = (full: number) => Math.round(full * (lite ? 0.34 : 1) * (reduced ? 0.55 : 1));
    const a = heading(b.s);
    path(b.s, b.x, b.y + 0.3, p);
    const { x, y, z } = p;
    const carry = b.direct ? state.car.speed * 0.45 : 0;
    const cx = Math.sin(a) * carry,
      cz = -Math.cos(a) * carry;
    const ball = () => {
      const t = rng() * 2 * Math.PI,
        h = rng();
      const f = Math.sqrt(1 - h * h);
      return q.set(Math.cos(t) * f, h, Math.sin(t) * f);
    };
    // The fireball, then the smoke it turns into.
    for (let i = 0; i < n(26); i++) {
      const d = ball(),
        v = 3 + 9 * rng();
      smoke.emit({
        x: x + d.x * 0.6,
        y: y + d.y * 0.6,
        z: z + d.z * 0.6,
        vx: d.x * v + cx,
        vy: d.y * v * 1.15 + 1.5,
        vz: d.z * v + cz,
        born: b.t + 0.05 * rng(),
        life: 0.55 + 0.75 * rng(),
        from: 0.9,
        to: 3.6 + 2.6 * rng(),
        heat: 0.72 + 0.5 * rng(),
        alpha: 0.95,
        drag: 3.4,
        lift: 2.6,
        tint: 0x2a2421,
      });
    }
    for (let i = 0; i < n(20); i++) {
      const d = ball(),
        v = 1.5 + 5 * rng();
      smoke.emit({
        x: x + d.x,
        y: y + 0.4 + d.y,
        z: z + d.z,
        vx: d.x * v + cx * 0.5,
        vy: 2.5 + d.y * v * 1.4,
        vz: d.z * v + cz * 0.5,
        born: b.t + 0.12 + 0.55 * rng(),
        life: 2.6 + 2.8 * rng(),
        from: 1.4,
        to: 5 + 4.5 * rng(),
        heat: 0.16 * rng(),
        alpha: 0.72,
        drag: 1.5,
        lift: 1.5,
        tint: i % 3 ? 0x3a3533 : 0x5a4a40,
      });
    }
    // Red earth, driven out flat along the road.
    for (let i = 0; i < n(26); i++) {
      const t = ((i + rng()) / n(26)) * 2 * Math.PI,
        v = 11 + 12 * rng();
      smoke.emit({
        x: x + Math.cos(t) * 1.2,
        y: 0.35,
        z: z + Math.sin(t) * 1.2,
        vx: Math.cos(t) * v + cx * 0.4,
        vy: 0.6 + 2 * rng(),
        vz: Math.sin(t) * v + cz * 0.4,
        born: b.t + 0.03,
        life: 1.3 + 1.5 * rng(),
        from: 0.9,
        to: 3.6 + 2.4 * rng(),
        heat: 0,
        alpha: 0.5,
        drag: 2.7,
        lift: 0.25,
        tint: 0xa5673f,
      });
    }
    // Fingers of earth and burning grit, thrown up and pulled back down.
    for (let i = 0; i < n(54); i++) {
      const d = ball(),
        v = 7 + 15 * rng();
      const hot = i % 3 !== 0;
      smoke.emit({
        x,
        y,
        z,
        vx: d.x * v * 0.8 + cx,
        vy: 4 + d.y * v,
        vz: d.z * v * 0.8 + cz,
        born: b.t,
        life: 0.7 + 0.9 * rng(),
        from: hot ? 0.13 : 0.4,
        to: hot ? 0.05 : 1.1,
        heat: hot ? 1.5 : 0,
        alpha: 1,
        drag: 0.7,
        lift: -9.8,
        tint: hot ? 0xff9a40 : 0x6d3b22,
      });
    }
  }

  function clear() {
    smoke.clear();
    trails.clear();
    last = -1;
    seen = 0;
    wash = 0;
    lean.pitch = lean.roll = lean.yaw = lean.speed = lean.lateral = 0;
    rng = mulberry32(50321);
  }

  function fly(
    state: JoyrideState,
    dt: number,
    { flashing, reducedMotion }: Comfort,
    mounted: boolean,
  ) {
    const h = state.heli;
    const present = !!h && Math.abs(h.s - state.car.s) < 260;
    ship.root.visible = beaconGlow.visible = lampGlow.visible = present;
    laser.visible = false;
    if (cone) cone.visible = present;
    if (spot) spot.intensity = 0;
    light.uniforms.beam.value.w = 0;
    if (!h || !present) return;
    path(h.s, h.x, h.y, ship.root.position);
    // It comes about to face you when it hovers ahead to fire.
    const facing = h.station === "ahead" && h.tell > 0 ? Math.PI : 0;
    if (dt > 0) {
      const push = (h.speed - lean.speed) / dt,
        slide = (h.lateral - lean.lateral) / dt;
      lean.speed = h.speed;
      lean.lateral = h.lateral;
      const ease = 1 - Math.exp(-dt * 4);
      const turn = Math.cos(lean.yaw);
      // Nose down to go faster, nose up to flare: the disc pulls where it points.
      const pitch = T.MathUtils.clamp((push / 9.81) * 0.2 + h.speed * 0.0022, -0.38, 0.3) * turn;
      const roll = T.MathUtils.clamp((slide / 9.81) * 0.35 + h.lateral * 0.022, -0.4, 0.4) * turn;
      lean.pitch += (pitch - lean.pitch) * ease;
      lean.roll += (roll - lean.roll) * ease;
      lean.yaw += T.MathUtils.clamp(facing - lean.yaw, -3.4 * dt, 3.4 * dt);
    }
    const sway = reducedMotion ? 0 : 0.012 * Math.sin(state.elapsed * 2.3);
    ship.root.rotation.set(lean.pitch, Math.PI - heading(h.s) - lean.yaw, lean.roll + sway, "YXZ");
    const lit = ship.update(state.elapsed, flashing, reducedMotion);
    ship.root.updateMatrixWorld(true);
    beaconGlow.position.set(0, -1.02, -0.6).applyMatrix4(ship.root.matrixWorld);
    beaconGlow.material.opacity = lit.beacon ? (flashing ? 1 : 0.5) : 0.05;

    // The searchlight swings after you a little late, as a hand on it would.
    const { car } = state;
    path(car.s + car.speed * 0.12, car.x, car.y + 0.5, p);
    if (aim.lengthSq() === 0 || aim.distanceTo(p) > 90) aim.copy(p);
    aim.lerp(p, reducedMotion ? 1 : 1 - Math.exp(-dt * 7));
    // Following a moving car, so carry its speed as well as its place.
    q.copy(ship.chin).applyMatrix4(ship.root.matrixWorld);
    fwd.copy(aim).sub(q);
    const range = fwd.length();
    fwd.divideScalar(range);
    const night = ground.storm.y;
    const power = (0.35 + 0.65 * night) * (1 - smooth(range, 130, 190));
    light.uniforms.beam.value.set(q.x, q.y, q.z, power);
    light.uniforms.beamAxis.value.copy(fwd);
    lampGlow.position.copy(q);
    // Brightest when you are looking straight into it.
    lampGlow.scale.setScalar((lite ? 5 : 7) * (0.6 + 0.4 * night));
    lampGlow.material.opacity = 0.2 + 0.42 * power;
    if (spot) {
      spot.position.copy(q);
      spot.target.position.copy(aim);
      // Enough to find the car by. Any more bleaches white paint, and hides what it reflects.
      spot.intensity = power * 5;
    }
    if (cone) {
      cone.position.copy(q);
      cone.quaternion.setFromRotationMatrix(lookAt.lookAt(q, aim, up));
      cone.scale.setScalar(range);
      (cone.material as T.ShaderMaterial).uniforms.power.value = power;
    }
    const target = state.missiles.length ? null : h.tell;
    if (target && target < 1) {
      laser.visible = true;
      laser.position.copy(q);
      // On the roof, or on the bonnet when you are sitting under it.
      path(car.s + (mounted ? 2.1 : 0), car.x, car.y + (mounted ? 0.86 : 1.25), p);
      laser.quaternion.setFromRotationMatrix(lookAt.lookAt(p, q, up));
      const w = (0.018 + 0.03 * target) * (mounted ? 0.35 : 1);
      laser.scale.set(w, w, p.distanceTo(q));
      laser.material.opacity = 0.25 + 0.65 * target;
    }
    // Rotor wash lifts dust and spray off the road when it comes in low.
    wash += dt * (lite ? 6 : 26) * smooth(-h.y, -17, -12.5) * (reducedMotion ? 0.4 : 1);
    for (; wash >= 1; wash--) {
      const t = rng() * 6.283,
        r = 2.5 + 3 * rng();
      path(h.s, h.x, 0.2, p);
      smoke.emit({
        x: p.x + Math.cos(t) * r,
        y: 0.25,
        z: p.z + Math.sin(t) * r,
        vx: Math.cos(t) * 13,
        vy: 0.5,
        vz: Math.sin(t) * 13,
        born: state.elapsed,
        life: 0.9 + 0.5 * rng(),
        from: 0.9,
        to: 3.2,
        heat: 0,
        alpha: 0.14,
        drag: 2,
        lift: 0.4,
        tint: 0xb7a99b,
      });
    }
  }

  function chase(state: JoyrideState, dt: number, { reducedMotion, flashing }: Comfort) {
    for (const [i, { body, glow, core }] of rounds.entries()) {
      const m = state.missiles[i];
      body.visible = glow.visible = core.visible = !!m;
      const mark = marks[i];
      mark.group.visible = !!m;
      if (!m) continue;
      body.position.set(m.p.x, m.p.y, m.p.z);
      fwd.set(m.axis.x, m.axis.y, m.axis.z);
      body.quaternion.setFromRotationMatrix(lookAt.lookAt(fwd, zero, up));
      glow.position.copy(body.position).addScaledVector(fwd, -1.5);
      core.position.copy(glow.position);
      const flick =
        reducedMotion || !flashing ? 1 : 0.86 + 0.22 * Math.sin(state.elapsed * 91 + i * 2);
      glow.scale.setScalar(2.6 * flick);
      core.scale.setScalar(1.3 * flick);

      let trail = trails.get(m.id);
      if (!trail) trails.set(m.id, (trail = { at: glow.position.clone(), left: 0 }));
      const gap = lite ? 2.2 : 0.95;
      const run = trail.at.distanceTo(glow.position);
      for (let d = gap - trail.left; d <= run; d += gap) {
        p.copy(trail.at).lerp(glow.position, d / run);
        smoke.emit({
          x: p.x,
          y: p.y,
          z: p.z,
          vx: -fwd.x * 7 + (rng() - 0.5) * 1.3,
          vy: -fwd.y * 7 + (rng() - 0.5) * 1.3,
          vz: -fwd.z * 7 + (rng() - 0.5) * 1.3,
          born: state.elapsed - dt * (1 - d / run),
          life: 1.5 + 0.9 * rng(),
          from: 0.42,
          to: 2.1 + rng(),
          heat: 0.62,
          alpha: 0.62,
          drag: 3,
          lift: 0.35,
          tint: 0xd8d0c8,
        });
      }
      trail.left = (trail.left + run) % gap;
      trail.at.copy(glow.position);

      path(m.aim.s, m.aim.x, 0.05, mark.group.position);
      mark.group.rotation.y = -heading(m.aim.s);
      const size = 2.5;
      mark.ring.scale.set(size, 1, size);
      mark.curtain.scale.set(size, 1.6, size);
      for (const o of [mark.ring, mark.curtain]) {
        const u = o.material.uniforms;
        u.time.value = reducedMotion ? 0 : state.elapsed;
        u.close.value = T.MathUtils.clamp(m.ttg / 1.5, 0, 1);
        u.held.value = m.committed ? 1 : 0;
      }
    }
    for (const id of trails.keys()) if (!state.missiles.some((m) => m.id === id)) trails.delete(id);
  }

  function burn(state: JoyrideState, dt: number, { flashing, reducedMotion }: Comfort) {
    for (; seen < state.blasts.length; seen++) explode(state, state.blasts[seen], reducedMotion);
    const b = state.blasts.at(-1);
    const age = b ? state.elapsed - b.t : Infinity;
    const power = b ? glare(age, flashing) : 0;
    if (b) path(b.s, b.x, b.y + 1.6, p);
    light.uniforms.flash.value.set(p.x, p.y, p.z, power);
    if (blaze) {
      blaze.position.copy(p);
      blaze.intensity = power * 95;
    }
    shock.visible = !!b && age < 0.42 && !reducedMotion;
    if (b && shock.visible) {
      path(b.s, b.x, 0.07, shock.position);
      const r = 1.5 + 17 * (1 - (1 - age / 0.42) ** 2);
      shock.scale.set(r, 1, r);
      shock.material.uniforms.power.value = (flashing ? 0.8 : 0.25) * (1 - age / 0.42) ** 1.5;
    }
    // Fresh holes smoulder.
    if (!(dt > 0)) return;
    for (const c of state.craters) {
      const old = state.elapsed - c.t;
      if (old < 0.4 || old > 9 || Math.abs(c.s - state.car.s) > 130) continue;
      if (rng() > dt * (lite ? 3 : 11) * (1 - old / 9)) continue;
      const t = rng() * 6.283,
        r = c.radius * 0.6 * rng();
      path(c.s + Math.sin(t) * r, c.x + Math.cos(t) * r, -0.15, p);
      smoke.emit({
        x: p.x,
        y: p.y,
        z: p.z,
        vx: (rng() - 0.5) * 0.7,
        vy: 0.7 + rng(),
        vz: (rng() - 0.5) * 0.7,
        born: state.elapsed,
        life: 2 + 2 * rng(),
        from: 0.5,
        to: 2.6,
        heat: old < 3 && rng() < 0.35 ? 0.55 : 0,
        alpha: 0.3,
        drag: 0.8,
        lift: 1.1,
        tint: 0x55504e,
      });
    }
  }

  return {
    ship: ship.root,
    smoke: smoke.mesh,
    plumes: smoke,
    /** `mounted` when the camera is inside the car or on its bonnet. */
    update(state: JoyrideState, dt: number, comfort: Comfort, mounted = false) {
      if (state.elapsed < last || state.blasts.length < seen) clear();
      const moved = last < 0 ? 0 : Math.max(0, Math.min(state.elapsed - last, 0.25));
      last = state.elapsed;
      const u = smoke.material.uniforms;
      u.night.value = ground.storm.y;
      u.mist.value = ground.storm.z;
      u.haze.value = ground.haze;
      fly(state, moved, comfort, mounted);
      chase(state, moved, comfort);
      burn(state, moved, comfort);
      smoke.update(state.elapsed);
    },
    dispose() {
      ship.dispose();
      smoke.dispose();
    },
  };
}
