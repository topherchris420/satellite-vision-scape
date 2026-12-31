import * as T from "three";
import { heading, path } from "./course";
import { FLEET, GOLD, LAMPS, PATCH } from "./fleetShapes";
import type { CivilianKind, JoyrideState, Rider, Wreck, WreckKind } from "./model";
import type { Flares } from "./flares";
import { TINTS } from "./traffic";
import type { RaceArt } from "./vehicleLights";
import { CARS } from "./wreck";

/**
 * Every car in Takedown but yours and the police that are still driving. One
 * draw a kind, whole or wrecked: the crumpling happens on the graphics card,
 * from how hard each one has been hit.
 */
const CRUMPLE_GLSL = /* glsl */ `
attribute vec3 surface;
// Radius, place along the car and number of the wheel this corner is part of.
attribute vec3 hub;
// How crushed it is, which car it is, its lamps, and how far its wheels have turned.
attribute vec4 iState;
// How burned, which wheels are gone, half its length, its height.
attribute vec4 iFate;
// Two pressure centres in the mesh's own space, and their severity.
attribute vec4 iDentA, iDentB;
varying vec3 vSurface, vRestAt;
varying vec4 vState;
varying float vBurn;
float fhash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float fnoise(vec3 x){
  vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
  return mix(mix(mix(fhash(i),fhash(i+vec3(1,0,0)),f.x),mix(fhash(i+vec3(0,1,0)),fhash(i+vec3(1,1,0)),f.x),f.y),
    mix(mix(fhash(i+vec3(0,0,1)),fhash(i+vec3(1,0,1)),f.x),mix(fhash(i+vec3(0,1,1)),fhash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
// The face nearest the impact gives the direction. At an edge the two
// panels bend together. A raised lip surrounds the depressed metal.
vec3 pressPanel(vec3 p,vec4 hit){
  if(hit.w<=0.) return vec3(0.);
  vec3 n=(hit.xyz-vec3(0.,iFate.w*.5,0.))/vec3(1.,iFate.w*.476,iFate.z);
  n*=n*n;
  n*=inversesqrt(max(.001,dot(n,n)));
  vec3 d=p-hit.xyz;
  float r=dot(d,d)/(.5+hit.w*1.1);
  float amount=hit.w*(1.-smoothstep(.0,1.,r));
  vState.x=max(vState.x,amount);
  float crease=smoothstep(.16,.55,r)*(1.-smoothstep(.55,1.1,r));
  return n*(.07*crease*hit.w-.41*amount*amount);
}
vec3 crumpled(vec3 p){
  float c=iState.x, seed=iState.y*61.;
  vec3 q=p+pressPanel(p,iDentA);
  q+=pressPanel(p,iDentB);
  // Preserve the silhouette away from the strike.
  c*=1.-.50*max(iDentA.w,iDentB.w);
  // Each end folds up by its own amount, the roof comes down askew and the flanks cave in.
  float end=smoothstep(.3,1.,abs(p.z)/iFate.z);
  q.z-=sign(p.z)*end*end*c*(.2+.8*fnoise(vec3(sign(p.z)*3.+seed,seed,0.)))*iFate.z*.24;
  float up=smoothstep(.5,1.,p.y/iFate.w);
  q.y-=up*c*(.12+.5*fnoise(vec3(p.xz*.9,seed)))*iFate.w*.42;
  q.x+=up*c*(fnoise(vec3(seed,p.z*.6,2.))-.5)*.55;
  q.x*=1.-c*.34*fnoise(vec3(p.y*1.4,p.z*1.1,seed+4.));
  vec3 fold=vec3(fnoise(p*2.7+seed),fnoise(p*2.7+seed+9.),fnoise(p*2.7+seed+17.))-.5;
  return q+fold*c*.42;
}
`;

const PLACE_GLSL = /* glsl */ `
vec3 transformed=position;
vSurface=surface; vRestAt=position; vState=iState; vBurn=iFate.x;
if(hub.z>.5){
  float gone=mod(floor(iFate.y/exp2(hub.z-1.)),2.);
  vec2 d=position.yz-hub.xy;
  float a=iState.w, co=cos(a), si=sin(a);
  transformed.yz=hub.xy+vec2(d.x*co-d.y*si,d.x*si+d.y*co);
  // A wheel on a bent axle leans, and one that has been torn off is not here.
  transformed.x+=sign(position.x)*d.x*iState.x*.35*fhash(vec3(hub.z,iState.y,3.));
  transformed*=1.-gone;
  vState.x*=.2;
} else if(iState.x>.001) transformed=crumpled(position);
`;

export function fleetMaterial(lite: boolean): T.Material {
  const m = lite
    ? new T.MeshLambertMaterial({ vertexColors: true })
    : new T.MeshPhysicalMaterial({
        vertexColors: true,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
      });
  if (lite) m.defines = { ...m.defines, PLAIN: 1 };
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${CRUMPLE_GLSL}`)
      .replace(
        "#include <color_vertex>",
        // Only the paint takes the car's own colour. Tyres and glass are the same on all of them.
        `vColor=vec4(color,1.);
        #ifdef USE_INSTANCING_COLOR
          if(abs(surface.z-${PATCH.paint}.)<.5) vColor.rgb*=instanceColor.rgb;
        #endif`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        `#include <beginnormal_vertex>
        if(hub.z>.5) objectNormal.yz=vec2(normal.y*cos(iState.w)-normal.z*sin(iState.w),normal.y*sin(iState.w)+normal.z*cos(iState.w));`,
      )
      .replace("#include <begin_vertex>", PLACE_GLSL);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vSurface, vRestAt; varying vec4 vState; varying float vBurn;
        const float vShade=1.;
        float ghash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}
        float gnoise(vec2 x){vec2 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
          return mix(mix(ghash(i),ghash(i+vec2(1,0)),f.x),mix(ghash(i+vec2(0,1)),ghash(i+vec2(1,1)),f.x),f.y);}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float fKind=floor(vSurface.z+.5), fCoat=(fKind==1.||fKind>1.5&&fKind<4.5)?1.:0.;
        vec2 fAt=vRestAt.zy+vRestAt.x*vec2(.83,.57);
        #ifdef PLAIN
          float fWorn=vState.x*.4, fFilm=(1.-smoothstep(.2,.8,vRestAt.y))*.34;
        #else
        float fWorn=vState.x*smoothstep(.42,.72,gnoise(fAt*4.3)*.7+gnoise(fAt*17.)*.3);
        // Road film low on the doors, and bare metal where the paint has gone.
        float fFilm=(1.-smoothstep(.2,.85,vRestAt.y+.2*gnoise(fAt*6.)))*.42;
        #endif
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.056,.036),fFilm);
        if(fKind==1.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.13,.125,.12),fWorn*.85);
        #ifndef PLAIN
        if(fKind==4.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.20,.22,.23),smoothstep(.1,.4,vState.x)*gnoise(fAt*31.));
        #endif
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.009,.008,.008),vBurn*.94);
        fCoat*=(1.-fWorn)*(1.-vBurn)*(1.-.8*fFilm);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "float roughnessFactor=mix(mix(vSurface.x,.55,fWorn),.93,max(vBurn,fFilm*.9));",
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "float metalnessFactor=max(vSurface.y,fWorn*.7)*(1.-vBurn);",
      )
      .replace(
        "#include <normal_fragment_begin>",
        `#include <normal_fragment_begin>
        // Folded sheet is flat between its creases.
        vec3 fFacet=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
        normal=normalize(mix(normal,fFacet,min(.92,vState.x*1.7)));
        nonPerturbedNormal=normal;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float fLive=step(-.5,vState.z)*(1.-vBurn);
        if(fKind==2.) totalEmissiveRadiance=vColor.rgb*3.2*fLive;
        if(fKind==3.) totalEmissiveRadiance=vec3(1.,.02,.018)*(1.1+2.8*max(0.,vState.z))*fLive;
        if(fKind==5.) totalEmissiveRadiance=vColor.rgb*.8*fLive;`,
      )
      .replace(
        "#include <lights_physical_fragment>",
        `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat*=fCoat;
        #endif`,
      );
  };
  m.customProgramCacheKey = () => "joyride-fleet-pressure" + (lite ? "-lite" : "");
  return m;
}

/** The low evening sun throws long shadows. A torn-off wheel or a folded
 * roof has to disappear from the shadow map as well as the main view. */
function fleetDepth() {
  const depth = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
  depth.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${CRUMPLE_GLSL}`)
      .replace("#include <begin_vertex>", PLACE_GLSL);
  };
  depth.customProgramCacheKey = () => "joyride-fleet-depth";
  return depth;
}

/** How a wreck looks beyond where it lies. Kept here because nothing in the race depends on it. */
interface Look {
  crush: number;
  burn: number;
  lost: number;
}
export const FIRST_CRUSH: Record<WreckKind, number> = {
  mustang: 0.3,
  coupe: 0.41,
  cruiser: 0.5,
  sedan: 0.55,
  van: 0.5,
  truck: 0.3,
};

type Kind = Exclude<WreckKind, "mustang">;

export interface Hub {
  centre: T.Vector3;
  radius: number;
}

/** One tyre at the struck corner. A hard, broad hit can tear away its
 * neighbour too. Blasts without a contact patch use a stable fallback. */
export function detached(w: Pick<Wreck, "id" | "initialHit">, hubs: readonly Hub[]): number {
  const n = hubs.length;
  if (!n) return 0;
  const hit = w.initialHit;
  if (!hit) {
    const k = w.id % n;
    return (1 << k) | (w.id % 3 ? 0 : 1 << ((k + 1) % n));
  }
  let first = 0,
    second = 0,
    near = Infinity,
    next = Infinity;
  for (let i = 0; i < n; i++) {
    const d = hubs[i].centre.distanceToSquared(hit);
    if (d < near) {
      second = first;
      next = near;
      first = i;
      near = d;
    } else if (d < next) {
      second = i;
      next = d;
    }
  }
  const both = hit.force >= 0.82 && next - near < 1.5 ** 2;
  return (1 << first) | (both ? 1 << second : 0);
}

/** Derive attachment points from the very vertices hidden by the damage
 * shader. Stored relative to the centre of the rigid body, in local axes. */
export function wheelHubs(g: T.BufferGeometry, lift: number): Hub[] {
  const p = g.getAttribute("position");
  const tags = g.getAttribute("hub");
  const hubs: Hub[] = [];
  const lo: number[] = [],
    hi: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const index = tags.getZ(i) - 1;
    if (index < 0) continue;
    const x = p.getX(i);
    if (!hubs[index]) {
      const radius = tags.getX(i);
      hubs[index] = { centre: new T.Vector3(x, radius - lift, tags.getY(i)), radius };
      lo[index] = hi[index] = x;
    }
    lo[index] = Math.min(lo[index], x);
    hi[index] = Math.max(hi[index], x);
  }
  hubs.forEach(({ centre }, i) => (centre.x = (lo[i] + hi[i]) / 2));
  return hubs;
}

/** `cruiser` is the police car's own shape, made of the same stuff, for when it stops being police. */
export function fleetArt(
  art: RaceArt,
  material: T.Material,
  cruiser: T.BufferGeometry,
  flares: Flares,
  lite: boolean,
) {
  const range = lite ? 150 : 290;
  const capacity = lite ? 10 : 20;
  const white = new T.Color(0xffffff);
  const gold = new T.Color(GOLD);
  const tints = TINTS.map((c) => new T.Color(c));
  const root = new T.Group();
  root.name = "Traffic";
  art.root.add(root);
  const depth = lite ? undefined : art.keep(fleetDepth());
  const batches = new Map(
    (["sedan", "van", "truck", "cruiser", "coupe"] as Kind[]).map((kind) => {
      const g = art.keep(kind === "cruiser" ? cruiser : FLEET[kind](lite));
      const state = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      const fate = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      const dents = ["iDentA", "iDentB"].map((name) => {
        const a = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
        g.setAttribute(name, a.setUsage(T.DynamicDrawUsage));
        return a;
      });
      state.setUsage(T.DynamicDrawUsage);
      fate.setUsage(T.DynamicDrawUsage);
      g.setAttribute("iState", state).setAttribute("iFate", fate);
      const mesh = art.keep(new T.InstancedMesh(g, material, capacity));
      mesh.name = kind;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.castShadow = mesh.receiveShadow = !lite;
      if (depth) mesh.customDepthMaterial = depth;
      mesh.setColorAt(0, white);
      mesh.count = 0;
      root.add(mesh);
      const hubs = wheelHubs(g, CARS[kind].lift);
      return [kind, { mesh, state, fate, dents, hubs }];
    }),
  );
  const looks = new Map<number, Look>();
  let run: unknown = null;
  const m = new T.Matrix4(),
    q = new T.Quaternion(),
    p = new T.Vector3(),
    one = new T.Vector3(1, 1, 1),
    lift = new T.Vector3(),
    euler = new T.Euler();
  const spot = new T.Vector3(),
    out = new T.Vector3();

  function add(kind: Kind, tint: number, state: number[], look: Look, w?: Wreck) {
    const batch = batches.get(kind)!;
    const { mesh } = batch;
    if (mesh.count === capacity) return;
    const i = mesh.count++;
    mesh.setMatrixAt(i, m.compose(p, q, one));
    mesh.setColorAt(
      i,
      kind === "cruiser" ? white : kind === "coupe" ? gold : tints[tint % tints.length],
    );
    batch.state.set(state, i * 4);
    const { half } = CARS[kind];
    batch.fate.set([look.burn, look.lost, half.z, half.y * 2.1], i * 4);
    for (let j = 0; j < batch.dents.length; j++) {
      const d = w?.dents[j];
      if (d)
        batch.dents[j].setXYZW(
          i,
          d.x,
          d.y + CARS[kind].lift,
          d.z,
          d.depth === undefined ? d.force : Math.sqrt(d.depth / 0.41),
        );
      else batch.dents[j].setXYZW(i, 0, 0, 0, 0);
    }
  }

  function lamps(kind: CivilianKind | "coupe", stopping: boolean) {
    const { head, tail } = LAMPS[kind];
    for (const side of [-1, 1]) {
      out.set(0, 0, 1).applyQuaternion(q);
      spot
        .set(head[0] * side, head[1], head[2])
        .applyQuaternion(q)
        .add(p);
      flares.add(spot, out, 0.85, 1, 0.93, 0.78, 0.55);
      out.negate();
      spot
        .set(tail[0] * side, tail[1], tail[2])
        .applyQuaternion(q)
        .add(p);
      flares.add(spot, out, stopping ? 0.76 : 0.5, 1, 0.05, 0.035, stopping ? 0.72 : 0.34);
    }
  }

  const fine: Look = { crush: 0, burn: 0, lost: 0 };
  return {
    root,
    looks,
    hub(kind: Kind, index: number) {
      return batches.get(kind)!.hubs[index];
    },
    update(state: JoyrideState, _dt: number, flashing = true) {
      for (const { mesh } of batches.values()) mesh.count = 0;
      const game = state.takedown;
      // The list of wrecks is made anew as they are left behind. The road they are on is not.
      if (game?.road !== run) looks.clear();
      run = game?.road;
      if (game) {
        const s = state.car.s;
        const rank = (r: { s: number }) => Math.abs(r.s - s);
        const rival = state.police[0];
        if (rival.rival && rival.active && rank(rival) <= range) {
          place(rival);
          const warning = rival.tell > 0.1;
          add(
            "coupe",
            0,
            [
              Math.min(0.32, game.units[0].hurt * 0.31),
              0.55,
              warning ? 1 : 0,
              (rival.s / 0.337) % (2 * Math.PI),
            ],
            fine,
          );
          lamps("coupe", warning);
        }
        for (const c of game.civilians) {
          if (!c.active || rank(c) > range) continue;
          place(c);
          const stopping = Math.abs(c.speed) < c.cruise * 0.86;
          // It rolls the way it faces, whichever way along the road that is.
          const roll = (c.s * (Math.abs(c.yaw) > 1.6 ? -1 : 1)) / 0.33;
          add(c.kind, c.tint, [0, 0, stopping ? 1 : 0, roll % (2 * Math.PI)], fine);
          lamps(c.kind, stopping);
        }
        for (const w of game.wrecks) {
          let look = looks.get(w.id);
          if (!look) {
            const lost = w.kind === "mustang" ? 0 : detached(w, batches.get(w.kind)!.hubs);
            look = { crush: FIRST_CRUSH[w.kind], burn: 0, lost };
            looks.set(w.id, look);
          }
          // Compute the permanent damage from the run even on the very first
          // frame after a seek, independently of the presentation frame rate.
          look.crush = Math.min(
            1,
            FIRST_CRUSH[w.kind] + w.dents.reduce((sum, d) => sum + d.force * 0.29, 0),
          );
          look.burn = w.burning ? Math.min(1, Math.max(0, state.elapsed - w.born) * 0.13) : 0;
          // Yours is the real car, thrown about by the same box.
          if (w.kind === "mustang" || rank(w.body) > range) continue;
          pose(w, p, q);
          const alive = !w.burning && state.elapsed - w.born < 1.4;
          const lit = alive && (!flashing || Math.sin(w.id * 3 + state.elapsed * 41) > -0.2);
          add(w.kind, w.tint, [look.crush, (w.id * 0.618) % 1, lit ? 0 : -1, w.id], look, w);
        }
      }
      for (const { mesh, state: a, fate, dents } of batches.values()) {
        mesh.visible = mesh.count > 0;
        if (!mesh.count) continue;
        a.needsUpdate = fate.needsUpdate = mesh.instanceMatrix.needsUpdate = true;
        for (const d of dents) d.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
      }
    },
  };

  function place(r: Rider) {
    path(r.s, r.x, r.y, p);
    euler.set(-r.pitch, Math.PI - heading(r.s) - r.yaw, r.roll, "YXZ");
    q.setFromEuler(euler);
  }

  /** Where the car stands, from the box it tumbles as. */
  function pose(w: Wreck, at: T.Vector3, turn: T.Quaternion) {
    turn.copy(w.body.turn);
    at.copy(w.body.p).sub(lift.set(0, CARS[w.kind].lift, 0).applyQuaternion(turn));
  }
}

/** The police car as one crushable shape: the colours of its parts, without their textures. */
export function crushable(
  root: T.Object3D,
  wheels: { root: T.Object3D; radius: number; z: number }[],
  mapped: number,
  /** Metres to round every corner to. What falls flat is dropped, which leaves far less to draw. */
  coarse = 0,
): T.BufferGeometry {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const position: number[] = [],
    normal: number[] = [],
    color: number[] = [],
    surface: number[] = [],
    hub: number[] = [];
  const m = new T.Matrix4(),
    n = new T.Matrix3(),
    v = new T.Vector3(),
    c = new T.Color();
  /** Into the car's own space and onto the grid. Two corners with one name are one corner. */
  const rounded = (p: T.Vector3) => {
    p.applyMatrix4(m);
    if (coarse) p.divideScalar(coarse).round().multiplyScalar(coarse);
    return `${p.x} ${p.y} ${p.z}`;
  };
  root.traverseVisible((mesh) => {
    if (!(mesh instanceof T.Mesh) || Array.isArray(mesh.material)) return;
    const material = mesh.material as T.MeshStandardMaterial;
    if (!material.visible || !material.color) return;
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    if (mesh.geometry.boundingSphere!.radius < (coarse ? 0.2 : 0.11)) return;
    c.copy(material.color);
    if (material.transparent) {
      if (material.opacity < 0.2 || material.blending === T.AdditiveBlending) return;
      c.setHex(0x0c1114);
    } else if (material.map) c.setHex(mapped);
    const kind = material.transparent ? PATCH.glass : PATCH.plain;
    const rough = material.transparent ? 0.08 : (material.roughness ?? 0.6);
    let of = 0;
    for (let i = 0; i < wheels.length; i++)
      for (let o: T.Object3D | null = mesh; o; o = o.parent) if (o === wheels[i].root) of = i + 1;
    const wheel = wheels[of - 1];
    m.multiplyMatrices(inverse, mesh.matrixWorld);
    n.getNormalMatrix(m);
    const g: T.BufferGeometry = mesh.geometry;
    const [at, face] = [g.getAttribute("position"), g.getAttribute("normal")];
    const count = g.index?.count ?? at.count;
    const corner = (i: number) => (g.index ? g.index.getX(i) : i);
    for (let i = 0; i < count; i++) {
      if (coarse && i % 3 === 0) {
        const [a, b, c] = [0, 1, 2].map((j) => rounded(v.fromBufferAttribute(at, corner(i + j))));
        if (a === b || b === c || c === a) {
          i += 2;
          continue;
        }
      }
      const k = corner(i);
      rounded(v.fromBufferAttribute(at, k));
      position.push(v.x, v.y, v.z);
      normal.push(...v.fromBufferAttribute(face, k).applyMatrix3(n).normalize().toArray());
      color.push(c.r, c.g, c.b);
      surface.push(rough, material.metalness ?? 0, kind);
      hub.push(wheel?.radius ?? 0, wheel?.z ?? 0, of);
    }
  });
  const g = new T.BufferGeometry();
  for (const [name, list] of Object.entries({ position, normal, color, surface, hub }))
    g.setAttribute(name, new T.Float32BufferAttribute(list, 3));
  return g;
}
export type FleetArt = ReturnType<typeof fleetArt>;
