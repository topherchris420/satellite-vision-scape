import * as THREE from "three";
import { underBody, underTyres } from "../vehicles/mustang/ContactShade";
import { SUN } from "./sunset";
import { groundHeight } from "./course";
import type { Look } from "./catalog";
import { NOZZLES, type Outlet } from "./exhaust";
import type { Rider } from "./model";
import { rushAt } from "./speed";

/** The patch of road the contact shade covers, metres, under a car the size of the Mustang. */
const FOOTPRINT = { width: 3, length: 6 };

/** The road a car's neon lights, metres. */
const GLOW = { width: 5.2, length: 7.6 };

/** All cars in a race share these assets, including cloned meshes and materials. */
export class RaceArt {
  private readonly owned = new Set<{ dispose(): void }>();
  readonly root = new THREE.Group();
  readonly soft = this.radial(1);
  readonly shadow = this.radial(2.7);
  readonly footprint = this.contact();
  readonly glare = this.radial(0.38);
  readonly underglow = this.tubes();
  private readonly plane = this.keep(new THREE.PlaneGeometry(1, 1));

  keep<T extends { dispose(): void }>(resource: T): T {
    this.owned.add(resource);
    return resource;
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const resource of this.owned) resource.dispose();
    this.owned.clear();
    this.root.clear();
  }

  private radial(falloff: number): THREE.Texture {
    const size = 64,
      pixels = new Uint8Array(size * size * 4).fill(255);
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const r = Math.min(1, Math.hypot(i - 31.5, j - 31.5) / 31.5);
        pixels[(j * size + i) * 4 + 3] = Math.round(255 * (1 - r ** falloff) ** 2);
      }
    }
    const map = this.keep(new THREE.DataTexture(pixels, size, size));
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    return map;
  }

  /** The dark a car makes on the road under it: soft beneath the floor, black under each tyre. */
  private contact(): THREE.Texture {
    const [w, h] = [96, 192];
    const pixels = new Uint8Array(w * h * 4);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const x = ((i + 0.5) / w - 0.5) * FOOTPRINT.width,
          z = (0.5 - (j + 0.5) / h) * FOOTPRINT.length;
        // The neon under the car lights what the floor would leave black.
        const dark = 1 - (1 - 0.8 * underBody(x, z)) * (1 - underTyres(x, z));
        pixels[(j * w + i) * 4 + 3] = Math.round(255 * dark);
      }
    const map = this.keep(new THREE.DataTexture(pixels, w, h));
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.anisotropy = 4;
    map.needsUpdate = true;
    return map;
  }

  /** Four neon tubes behind the sills, seen as the light they throw on the road. */
  private tubes(): THREE.Texture {
    const [w, h] = [64, 96];
    const pixels = new Uint8Array(w * h * 4).fill(255);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const x = Math.abs((i + 0.5) / w - 0.5) * GLOW.width,
          z = Math.abs((j + 0.5) / h - 0.5) * GLOW.length;
        const out = Math.hypot(Math.max(0, x - 0.74), Math.max(0, z - 1.95));
        const edge = Math.min(1, Math.max(0, GLOW.width / 2 - x, 0) / 0.5, Math.max(0, GLOW.length / 2 - z) / 0.5); // prettier-ignore
        pixels[(j * w + i) * 4 + 3] = Math.round(255 * Math.exp(-out * 1.7) * edge * edge);
      }
    const map = this.keep(new THREE.DataTexture(pixels, w, h));
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    return map;
  }

  halo(
    parent: THREE.Group,
    color: number,
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
  ) {
    const material = this.keep(
      new THREE.SpriteMaterial({
        color,
        transparent: true,
        map: this.glare,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(width, height, 1);
    sprite.position.set(x, y, z);
    parent.add(sprite);
    return sprite;
  }

  patch(
    parent: THREE.Group,
    color: number,
    x: number,
    z: number,
    width: number,
    length: number,
    shadow = false,
  ) {
    const material = this.keep(
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: shadow ? 0.9 : 0.3,
        map: shadow ? this.shadow : this.soft,
        blending: shadow ? THREE.NormalBlending : THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const patch = new THREE.Mesh(this.plane, material);
    patch.scale.set(width, length, 1);
    patch.rotation.x = -Math.PI / 2;
    patch.position.set(x, shadow ? 0.018 : 0.024, z);
    patch.renderOrder = shadow ? 1 : 2;
    parent.add(patch);
    return patch;
  }
}

/** The contact patch follows the road, not the roll or flight of the chassis. */
export function underCar(art: RaceArt, body: THREE.Group, isPlayer: boolean, lite: boolean) {
  const floor = new THREE.Group();
  art.root.add(floor);
  // Over the neon, not under it: a glow laid on top of the tyres' shadows made the car hover.
  const shade = art.patch(floor, 0x030208, 0, 0, 1, 1, true);
  shade.name = "contact-shade";
  shade.material.map = art.footprint;
  shade.position.y = 0.026;
  shade.renderOrder = 3;
  // The cruisers stand wider and longer than the car the shade was worked out for.
  const wide = FOOTPRINT.width * (isPlayer ? 1 : 1.07),
    long = FOOTPRINT.length * (isPlayer ? 1 : 1.15);
  // A projected penumbra keeps the car grounded without a shadow-map pass.
  // The full path has that pass, and leaves this one out. Project in world space so steering cannot rotate the light source.
  const cast = art.patch(floor, 0x24172a, 0, 0, 3.5, 7.4, true);
  cast.name = "sun-shadow";
  cast.rotation.order = "YXZ";
  const sunYaw = Math.atan2(SUN.x, SUN.z);
  const neon = isPlayer
    ? art.patch(floor, 0x24e7ff, 0, 0, GLOW.width, GLOW.length)
    : art.patch(floor, 0x24e7ff, 0, 0, 4.05, 5.1);
  if (isPlayer) neon.material.map = art.underglow;
  const contact = new THREE.Group();
  floor.add(contact);
  const beams: ReturnType<RaceArt["patch"]>[] = [];
  if (isPlayer && !lite) {
    for (const side of [-1, 1]) {
      beams.push(art.patch(contact, 0x77eaff, side * 0.8, 4, 2.5, 6));
      art.patch(contact, 0xff1b11, side * 0.55, -2.49, 1.14, 2.6);
    }
  }

  function place(r: Rider) {
    const y = groundHeight(r.s, r.x);
    const gap = Math.max(0, r.y - y);
    floor.position.copy(body.position);
    floor.position.y = y;
    floor.rotation.set(y > 0 ? -r.pitch : 0, body.rotation.y, 0, "YXZ");
    const distance = ((gap + 0.52) * Math.hypot(SUN.x, SUN.z)) / SUN.y;
    const yaw = sunYaw - body.rotation.y;
    cast.position.set(-Math.sin(yaw) * distance, 0.012, -Math.cos(yaw) * distance);
    cast.rotation.y = yaw;
    cast.visible = lite && y === 0 && gap < 3;
    cast.material.opacity = 0.58 / (1 + gap);
    shade.material.opacity = 0.96 / (1 + gap * 1.1);
    shade.scale.set(wide + 0.26 * gap, long + 0.5 * gap, 1);
    neon.material.opacity = (isPlayer ? 0.4 : 0.3) / (1 + gap);
    contact.visible = gap < 0.22;
  }
  return { floor, contact, neon, beams, place };
}

/** What nitrous burns like from the factory. */
const FLAME = 0x28bbff;
/** Petrol, burning late. */
const SPIT = 0xff8a30;
/** One burning nozzle, blowing back along -Z from its mouth: a metre long, before it is stretched. */
function jet(art: RaceArt) {
  const outline = [
    [0.078, 0],
    [0.112, 0.05],
    [0.13, 0.13],
    [0.128, 0.24],
    [0.112, 0.4],
    [0.086, 0.58],
    [0.054, 0.77],
    [0.024, 0.92],
    [0.002, 1],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const geometry = art.keep(new THREE.LatheGeometry(outline, 18).rotateX(-Math.PI / 2));
  const material = art.keep(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        clock: new THREE.Uniform(0),
        tint: new THREE.Uniform(new THREE.Color(FLAME)),
      },
      vertexShader: `
        varying vec2 at; varying vec3 out_, eye, along;
        void main(){
          vec4 p=modelViewMatrix*vec4(position,1.);
          at=uv; out_=normalMatrix*normal; eye=-p.xyz;
          along=normalize((modelViewMatrix*vec4(0.,0.,-1.,0.)).xyz);
          gl_Position=projectionMatrix*p;
        }`,
      fragmentShader: `
        uniform float clock; uniform vec3 tint;
        varying vec2 at; varying vec3 out_, eye, along;
        void main(){
          vec3 v=normalize(eye);
          // How deep the flame is here: 1 through its middle, 0 at its edge, from any angle.
          float across=length(cross(v,normalize(along)));
          float deep=clamp(dot(normalize(out_),v)/max(.22,across),0.,1.);
          float l=at.y;
          float lick=sin(l*21.-clock*63.+at.x*12.566)*.5+sin(l*8.-clock*39.)*.5;
          float end=1.-smoothstep(.22,1.,l+.13*lick*l);
          // Gas leaving faster than sound stands in diamonds, tighter and fainter downstream.
          float beat=abs(fract(pow(l,.82)*4.4+.52)-.5)*2.;
          float diamond=pow(beat,3.)*exp(-l*2.4)*smoothstep(.02,.1,l);
          float core=smoothstep(.62,1.,deep)*(1.-smoothstep(.10,.72,l+.05*lick));
          vec3 c=mix(tint*1.12,tint*tint*.9+tint*.08,smoothstep(.15,.9,l))*deep*deep*end*1.7;
          c+=(.52+.48*tint)*core*(1.25+2.4*diamond);
          gl_FragColor=vec4(c,1.);
        }`,
    }),
  );
  return { geometry, material };
}

/** The nozzles stay on the car. Only their glow spills onto the road. */
export function nitro(art: RaceArt, body: THREE.Group, contact: THREE.Group, lite: boolean) {
  const flames = new THREE.Group(),
    spill = new THREE.Group();
  body.add(flames);
  contact.add(spill);
  const { geometry, material } = jet(art);
  const sides = [-1, 1].map((side) => ({
    side,
    tips: [0, 1].map(() => {
      const tip = new THREE.Mesh(geometry, material);
      tip.rotation.order = "YXZ";
      flames.add(tip);
      return tip;
    }),
    // Low enough to glow, high enough that the road does not slice it.
    glow: art.halo(flames, FLAME, 0.627 * side, 0.47, -2.63, 2.96, 0.94),
    pool: lite ? null : art.patch(spill, 0x0aaeff, 0.64 * side, -3.68, 1.3, 4),
  }));
  // The light of the shot trails out behind the car, further the faster it goes.
  const wash = art.patch(spill, FLAME, 0, -5, 5, 9);
  const tint = new THREE.Color(FLAME);
  let lit = -1;
  let nozzles = NOZZLES.stock;
  function fit(exhaust: Look["exhaust"] | readonly Outlet[], hex: number) {
    tint.set(hex);
    material.uniforms.tint.value.copy(tint);
    wash.material.color.copy(tint);
    nozzles = typeof exhaust === "string" ? NOZZLES[exhaust] : exhaust;
    for (const { side, tips, glow, pool } of sides) {
      tips.forEach((tip, i) => {
        tip.visible = i < nozzles.length;
        const [x, y, z, out] = nozzles[i] ?? nozzles[0];
        tip.position.set(x * side, y, z);
        tip.rotation.y = -out * side;
        // Two small pipes burn two small flames.
        tip.scale.x = tip.scale.y = nozzles.length > 1 ? 0.72 : 1;
      });
      const [x, , z, out] = nozzles[0];
      glow.position.set((x + out * 0.4) * side, 0.47, z - 0.44);
      glow.material.color.set(hex);
      pool?.position.set((x + 0.013 + out) * side, 0.024, z - 1.49);
      pool?.material.color.set(hex);
    }
  }
  fit("stock", FLAME);
  return {
    fit,
    tint,
    get nozzles() {
      return nozzles;
    },
    /** `pop` is a backfire dying away from 1. The shot itself takes over from it. */
    update(on: boolean, time: number, reducedMotion: boolean, speed = 0, pop = 0) {
      const spit = !on && pop > 0 && !reducedMotion;
      flames.visible = on || spit;
      spill.visible = on;
      material.uniforms.clock.value = reducedMotion ? 0 : time;
      material.uniforms.tint.value.copy(tint);
      if (spit) material.uniforms.tint.value.set(SPIT).multiplyScalar(0.4 + pop);
      for (const { glow } of sides)
        glow.material.color.copy(spit ? material.uniforms.tint.value : tint);
      if (!on) lit = -1;
      else if (lit < 0 || time < lit) lit = time;
      const rush = rushAt(speed);
      // It lights with a bark, twice its length, and speed draws it out again.
      const burst = on ? Math.exp(-7 * (time - lit)) : 0;
      const long = spit ? 0.5 + 0.5 * pop : 1.24 + 0.75 * rush + 0.9 * burst;
      for (const { tips } of sides)
        for (const tip of tips)
          tip.scale.z = reducedMotion ? 1.2 : long + 0.16 * Math.sin(79 * time + tip.position.x);
      wash.scale.y = 5.6 + 3.4 * rush;
      wash.position.z = -1.2 - wash.scale.y / 2;
      wash.material.opacity =
        (reducedMotion ? 0.24 : 0.24 + 0.24 * rush + 0.2 * burst) * (lite ? 0.7 : 1);
    },
  };
}

export function lightBar(art: RaceArt, root: THREE.Group, lite: boolean) {
  const box = art.keep(new THREE.BoxGeometry());
  function block(x: number, y: number, w: number, h: number, color: number) {
    const mat = art.keep(new THREE.MeshBasicMaterial({ color, toneMapped: false }));
    const piece = new THREE.Mesh(box, mat);
    piece.scale.set(w, h, 0.3);
    piece.position.set(x, y, 0.15);
    root.add(piece);
    return piece;
  }
  const base = block(0, 2.1, 1.14, 0.09, 0x111724);
  const top = base.position.y + base.scale.y / 2;
  const lights = [-1, 1].map((side) => {
    const color = side > 0 ? 0xff2828 : 0x2682ff;
    const lens = block(side * 0.29, top + 0.055, 0.5, 0.11, color);
    const halo = art.halo(root, color, side * 0.31, 2.22, 0.17, 2.4, 1.5);
    const streak = lite ? null : art.halo(root, color, side * 0.31, 2.24, 0.17, 3.5, 0.13);
    if (streak) streak.material.opacity = 0.35;
    return { side, lens, halo, streak, color };
  });
  // Hidden except on the cruiser that is braking in front of you.
  const stop = art.halo(root, 0xff1a10, 0, 0.95, -2.35, 2.6, 0.85);
  stop.material.opacity = 0.7;
  return (
    time: number,
    steady: boolean,
    ground: THREE.Color,
    /** 0 on patrol, up to 1 as it commits to a move. */
    tell = 0,
    braking = false,
  ) => {
    stop.visible = braking;
    const red = Math.floor(time * 6) % 2 === 0;
    // The solid bar thickens as the cruiser commits. The cue still builds
    // without colour or flashing, even against a bright sky.
    const warning = tell > 0;
    const progress = THREE.MathUtils.clamp(tell, 0, 1);
    for (const { side, lens, halo, streak, color } of lights) {
      const on = steady || (warning ? red : red === (side === 1));
      const tint = warning ? 0xffa51f : color;
      lens.material.color.setHex(tint).multiplyScalar(on ? 1 : warning ? 0.55 : 0.15);
      lens.scale.y = 0.11 + 0.09 * progress;
      lens.position.y = top + lens.scale.y / 2;
      halo.material.color.setHex(tint);
      halo.scale.set(2.4 + progress, 1.5 + 0.75 * progress, 1);
      halo.material.opacity = warning ? (on ? 0.62 : 0.35) : steady ? 0.3 : on ? 0.45 : 0.05;
      if (streak) streak.visible = on && !steady && !warning;
    }
    ground.setHex(warning ? 0xff8a10 : steady ? 0x7752ff : red ? 0xff0d16 : 0x0d64ff);
  };
}
