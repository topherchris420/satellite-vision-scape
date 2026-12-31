import * as T from "three";
import type { JoyrideState } from "./model";
import { CARS, SECTORS, hubShift, type Wheel } from "./structure";

const spec = CARS.mustang;

/** Skin the wheel in rotating (material) coordinates. Cache each vertex's
 * radial and angular weights once. Tyre squash affects only the rubber,
 * while a buckle changes the rim and its bead as well. */
export function wheelSkin(source: T.BufferGeometry, radius: number) {
  const g = source.clone();
  const original = source.getAttribute("position");
  const position = g.getAttribute("position") as T.BufferAttribute;
  position.setUsage(T.DynamicDrawUsage);
  const info = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) {
    const y = original.getY(i),
      z = original.getZ(i);
    const r = Math.sqrt(y * y + z * z);
    info[i * 4] = ((1 + Math.atan2(z, y) / (2 * Math.PI)) * SECTORS) % SECTORS;
    info[i * 4 + 1] = 1 / Math.max(0.01, r);
    info[i * 4 + 2] = T.MathUtils.smoothstep(r / radius, 0.29, 0.64);
    info[i * 4 + 3] = T.MathUtils.smoothstep(r / radius, 0.66, 1);
  }
  let work = -1;
  const apply = (w: Wheel) => {
    for (let i = 0; i < position.count; i++) {
      const k = info[i * 4] % SECTORS,
        u = Math.floor(k),
        v = (u + 1) % SECTORS;
      const blend = k - u;
      const bend = info[i * 4 + 2],
        rubber = info[i * 4 + 3];
      const radial = w.radial[u] * (1 - blend) + w.radial[v] * blend;
      const lateral = w.lateral[u] * (1 - blend) + w.lateral[v] * blend;
      const deflection = w.rubber[u] * (1 - blend) + w.rubber[v] * blend;
      const shear = w.shear[u] * (1 - blend) + w.shear[v] * blend;
      const loss = radial * bend * (1 - 0.32 * rubber) + rubber * deflection;
      const scale = Math.max(0.42, 1 - loss * info[i * 4 + 1]);
      const x = original.getX(i);
      position.setXYZ(
        i,
        x + lateral * bend + rubber * (shear + Math.sign(x) * deflection * 0.27),
        original.getY(i) * scale,
        original.getZ(i) * scale,
      );
    }
    position.needsUpdate = true;
    if (work !== w.work) {
      if (w.work > 0) g.computeVertexNormals();
      else {
        const norm = g.getAttribute("normal");
        norm.array.set(source.getAttribute("normal").array);
        norm.needsUpdate = true;
      }
      work = w.work;
    }
  };
  return { source, g, apply };
}

/** The garage shares original geometry between axles. Never write into
 * that cache, another car's wheels or the matching ghost. */
export function rollingSkin(wheels: T.Mesh[]) {
  const skins: Array<ReturnType<typeof wheelSkin> | undefined> = [];
  const move = new T.Vector3();
  function detach(i: number) {
    const skin = skins[i];
    if (!skin) return;
    if (wheels[i].geometry === skin.g) wheels[i].geometry = skin.source;
    skin.g.dispose();
    skins[i] = undefined;
  }
  function update(state: JoyrideState) {
    const game = state.takedown,
      loose = game?.crash?.wreck.frame;
    const f = loose ?? game?.rig;
    for (const [i, mesh] of wheels.entries()) {
      const w = f?.wheels[i];
      mesh.visible = !w?.detached;
      if (!f || !w) {
        detach(i);
        continue;
      }
      if (w.detached) continue;
      hubShift(f, w, move);
      if (loose) {
        mesh.position.set(spec.track * w.side, spec.radius, spec.axles[i >> 1]);
        const steer = i < 2 && !f.net.broken[w.links[3]] ? -f.steer * 0.56 : 0;
        mesh.rotation.set(w.angle, w.toe + steer, w.camber, "YZX");
      } else {
        mesh.rotation.x = w.angle;
        // A torn tie rod no longer transmits steering input.
        mesh.rotation.y = (f.net.broken[w.links[3]] ? 0 : mesh.rotation.y) + w.toe;
        mesh.rotation.z += w.camber;
        // On the ground, the ride solver has already placed the hub
        // on the loaded radius. A folded rim must not lower it twice.
        move.y = 0;
      }
      mesh.position.add(move);
      if (!w.work && !w.compression && !skins[i]) continue;
      if (skins[i]?.g !== mesh.geometry) {
        detach(i);
        const skin = wheelSkin(mesh.geometry, spec.radius);
        skins[i] = skin;
        mesh.geometry = skin.g;
      }
      skins[i]!.apply(w);
    }
  }
  return {
    update,
    dispose() {
      wheels.forEach((_, i) => detach(i));
    },
  };
}

/** A separated wheel keeps its circumferential runout in flight, even
 * when the camera seeks directly to a later frame of the replay. */
export function looseSkin(map: T.DataTexture, m: T.Material) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.profiles = { value: map };
    shader.vertexShader =
      `uniform highp sampler2D profiles;\n` +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        /* glsl */ `
    vec3 transformed=position;
    float radius=length(position.yz);
    if(radius>.01){
      float sector=fract(1.+atan(position.z,position.y)/6.28318530718)*${SECTORS}.;
      int u=int(sector)%${SECTORS};
      vec4 profile=mix(texelFetch(profiles,ivec2(u,gl_InstanceID),0),
        texelFetch(profiles,ivec2((u+1)%${SECTORS},gl_InstanceID),0),fract(sector));
      float rim=smoothstep(.093,.205,radius);
      float tyre=smoothstep(.21,.32,radius);
      transformed.yz*=max(.42,1.-(profile.x*rim*(1.-.32*tyre)+profile.z*tyre)/radius);
      transformed.x+=profile.y*rim+tyre*(profile.w+sign(position.x)*profile.z*.27);
    }
    `,
      );
  };
  m.customProgramCacheKey = () => "joyride-loose-rim";
}
