import * as T from "three";
import { mulberry32 } from "@/lib/freeroam/rng";
import {
  getFoliageAtlas,
  getFoliageAtlasMean,
  atlasRect,
  ATLAS_CELLS,
} from "@/lib/vegetation/foliage-atlas";
import {
  shrubGeometry,
  spinifexGeometry,
  tussockGeometry,
} from "@/lib/vegetation/ground-cover-geometry";
import { buildTree, type Species } from "@/lib/vegetation/tree-builder";
import { createLeafMaterials } from "@/lib/vegetation/tree-materials";
import { windUniforms } from "@/lib/wind";
import { LENGTH, path, rightEdge, HALF_WIDTH } from "./course";
import { beside, built, FACILITY, inWorks, type Spot } from "./facility";
import { SUN } from "./sunset";
import { plantBand, plantView } from "./visibility";

/**
 * What grows round Pine Gap: spinifex and tussock on red sand, groves of
 * mulga, a few desert oaks, ghost gums on the open ground and river red gums
 * along the dry creek. The same plants as the reconstruction grows.
 *
 * Plants are batched by distance from the eye and culled against the view, so
 * one mesh of each kind serves the whole course.
 */
type Plant = { s: number; x: number; z: number; yaw: number; size: number; tint: number };
type Kind = Species | "spinifex" | "tussock" | "shrub" | "brush";

const RANGE: Record<Kind, number> = {
  spinifex: 165,
  tussock: 48,
  shrub: 170,
  brush: 150,
  mulga: 380,
  desertOak: 420,
  ghostGum: 420,
  redGum: 420,
  gardenGum: 420,
};
const CLOSE = 22;

/** The reconstruction widens each blade in its own shader. Here the width is built in. */
function widened(g: T.BufferGeometry) {
  const at = g.getAttribute("position"),
    side = g.getAttribute("aSide");
  for (let i = 0; i < at.count; i++)
    at.setXYZ(i, at.getX(i) + side.getX(i), at.getY(i) + side.getY(i), at.getZ(i) + side.getZ(i));
  // Sand throws light back up into the heart of a tuft. Without it the core is a black bowl.
  const shade = g.getAttribute("color");
  for (let i = 0; i < shade.count; i++) {
    const c = 0.3 + 0.7 * shade.getX(i);
    shade.setXYZ(i, c, c, c);
  }
  g.deleteAttribute("aSide");
  return g;
}

/**
 * What a dry year leaves of a bush: bare stems fanned out from one root, each
 * forking as it climbs. Ribbons, wide enough at `thick` to hold a pixel.
 */
function brushGeometry(stems: number, thick: number) {
  const rand = mulberry32(6121);
  const position: number[] = [],
    normal: number[] = [],
    color: number[] = [];
  const n = new T.Vector3(),
    side = new T.Vector3();
  function twig(from: T.Vector3, way: T.Vector3, long: number, wide: number, forks: number) {
    const to = from.clone().addScaledVector(way, long);
    side.set(-way.z, 0.25 * (rand() - 0.5), way.x).normalize().multiplyScalar(wide / 2);
    const s = side.clone();
    const ends: [T.Vector3, number, number][] = [
      [from, 1, 1], [from, -1, 1], [to, 0.55, 1], [from, -1, 1], [to, -0.55, 1], [to, 0.55, 1],
    ]; // prettier-ignore
    for (const [p, k] of ends) {
      position.push(p.x + s.x * k, p.y + s.y * k, p.z + s.z * k);
      n.set(p.x, p.y * 0.9 + 0.3, p.z).normalize();
      normal.push(n.x, n.y, n.z);
      const c = 0.34 + 0.66 * Math.min(1, p.y / 0.7);
      color.push(c, c, c);
    }
    for (let i = 0; i < (forks ? 3 : 0); i++) {
      const next = way.clone();
      next.x += (rand() - 0.5) * 1.1;
      next.z += (rand() - 0.5) * 1.1;
      next.y += 0.1 + 0.35 * rand();
      const start = from.clone().lerp(to, 0.45 + 0.55 * rand());
      twig(start, next.normalize(), long * (0.55 + 0.3 * rand()), wide * 0.62, forks - 1);
    }
  }
  for (let i = 0; i < stems; i++) {
    const a = i * 2.39996 + rand(),
      lean = 0.15 + 0.85 * Math.sqrt((i + 0.5) / stems);
    const way = new T.Vector3(Math.cos(a) * lean, 1.05 - 0.6 * lean, Math.sin(a) * lean);
    const root = new T.Vector3(Math.cos(a) * 0.06, 0, Math.sin(a) * 0.06);
    twig(root, way.normalize(), 0.42 + 0.22 * rand(), thick, 2);
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(normal, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(color, 3));
  return g;
}

/**
 * The shadow a low plant throws across the sand. There are far too many for the
 * shadow map, and all of them point the same way.
 */
function thrownShade() {
  const g = new T.PlaneGeometry(1, 1, 1, 1);
  const away = new T.Vector2(-SUN.x, -SUN.z).normalize();
  const at = g.getAttribute("position"),
    uv = g.getAttribute("uv");
  for (let i = 0; i < at.count; i++) {
    const t = uv.getX(i) * 5.8 - 1,
      s = (uv.getY(i) - 0.5) * 2.4;
    at.setXYZ(i, away.x * t - away.y * s, 0.1, away.y * t + away.x * s);
  }
  // The quad is seen from above only, whichever way the light turned it.
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    uniforms: { power: new T.Uniform(1), mist: new T.Uniform(0) },
    vertexShader: `varying vec2 st; varying float depth;
     void main(){
       st=vec2(uv.x*5.8-1.,(uv.y-.5)*2.4);
       vec4 p=viewMatrix*instanceMatrix*vec4(position,1.);
       depth=-p.z; gl_Position=projectionMatrix*p;
     }`,
    fragmentShader: `uniform float power,mist; varying vec2 st; varying float depth;
     void main(){
       // Dark and tight at the root, thin and ragged where the tips fall.
       float t=max(st.x,0.);
       float wide=.92*(1.-.13*t)+.05*sin(st.y*19.+st.x*2.);
       float body=(1.-smoothstep(wide*.5,wide,abs(st.y)))*(1.-smoothstep(.6,4.7,t+.5*sin(st.y*23.)))*smoothstep(-.8,.0,st.x);
       float foot=1.-smoothstep(.45,1.15,length(st));
       float a=max(body*.66*power,foot*.55)*exp(-mist*mist*depth*depth);
       if(a<.004) discard;
       gl_FragColor=vec4(.055,.022,.026,a);
     }`,
  });
  return { geometry: g, material };
}

/** The same leaves without wind or light through them, for machines that draw in software. */
function plainLeaves(map: T.Texture, mean: T.Vector3) {
  const m = new T.MeshLambertMaterial({
    map,
    alphaTest: 0.5,
    side: T.DoubleSide,
    vertexColors: true,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uLeafMean = { value: mean };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uLeafMean;")
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\ndiffuseColor.rgb/=max(uLeafMean,vec3(.02));",
      );
  };
  m.customProgramCacheKey = () => "joyride-plain-leaves";
  return m;
}

/** Slow swells of the country: where the groves are, and where the ground lies bare. */
const swell = (x: number, z: number, wide: number, phase: number) =>
  0.5 +
  0.25 * Math.sin(x / wide + phase + 1.3 * Math.sin(z / (wide * 1.7))) +
  0.25 * Math.sin(z / (wide * 0.8) - phase + 0.9 * Math.sin(x / (wide * 1.3)));

/** Where everything stands. A fixed seed: the same bush every time. */
export function plantings(lite: boolean): Record<Kind, Plant[]> {
  const out: Record<Kind, Plant[]> = {
    spinifex: [], tussock: [], shrub: [], brush: [], mulga: [], desertOak: [], ghostGum: [], redGum: [], gardenGum: [],
  }; // prettier-ignore
  const rand = mulberry32(40813);
  const add = (kind: Kind, [x, z]: Spot, size: number) => {
    const { s } = beside([x, z]);
    out[kind].push({ s, x, z, yaw: rand() * 7, size, tint: rand() });
  };
  const scatter = (count: number, near: number, wide: number, bias: number, put: (p: Spot) => void) => {
    for (let i = 0; i < count; i++) {
      const s = -150 + rand() * (LENGTH + 420),
        side = rand() < 0.5 ? -1 : 1;
      const edge = side > 0 ? rightEdge(s) : HALF_WIDTH;
      const x = side * (edge + near + wide * rand() ** bias);
      const at = path(s, x);
      const p: Spot = [at.x, at.z];
      // The road doubles back on itself. Nothing may grow on the other leg.
      if (inWorks(s, x) || beside(p).clear < near * 0.8 || built(p)) continue;
      put(p);
    }
  }; // prettier-ignore
  scatter(lite ? 3600 : 21000, 1.9, 80, 1.7, (p) => {
    if (rand() < 0.25 + swell(p[0], p[1], 34, 0.4)) add("spinifex", p, 0.42 + 0.75 * rand());
  });
  if (!lite) scatter(5200, 1.3, 20, 1.4, (p) => add("tussock", p, 0.3 + 0.35 * rand()));
  scatter(lite ? 300 : 900, 3, 60, 1.2, (p) => add("shrub", p, 0.6 + 0.7 * rand()));
  scatter(lite ? 280 : 760, 6.5, 130, 1.05, (p) => {
    const grove = swell(p[0], p[1], 47, 2.1);
    if (grove > 0.55 && rand() < grove) add("mulga", p, 0.75 + 0.5 * rand());
  });
  scatter(30, 14, 120, 1, (p) => add("desertOak", p, 0.85 + 0.5 * rand()));
  scatter(110, 8, 90, 1, (p) => add("ghostGum", p, 0.8 + 0.6 * rand()));
  for (let i = 0; i + 1 < FACILITY.creek.length; i++) {
    const [a, b] = [FACILITY.creek[i], FACILITY.creek[i + 1]];
    const count = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 24);
    for (let k = 0; k < count; k++) {
      const t = (k + rand()) / count,
        off = (rand() < 0.5 ? -1 : 1) * (7 + 6 * rand());
      const p: Spot = [a[0] + (b[0] - a[0]) * t + off, a[1] + (b[1] - a[1]) * t + off * 0.4];
      if (beside(p).clear > 6 && !built(p)) add("redGum", p, 0.75 + 0.4 * rand());
    }
  }
  for (const p of FACILITY.trees) if (beside(p).clear > 4) add("gardenGum", p, 0.8 + 0.35 * rand());
  // Dry brush has numbers of its own, so everything above stands where it always did.
  if (!lite) {
    const own = mulberry32(9377);
    for (let i = 0; i < 3400; i++) {
      const s = -150 + own() * (LENGTH + 420),
        side = own() < 0.5 ? -1 : 1;
      const x = side * ((side > 0 ? rightEdge(s) : HALF_WIDTH) + 2.6 + 95 * own() ** 1.5);
      const at = path(s, x);
      const p: Spot = [at.x, at.z];
      const [yaw, size, tint] = [own() * 7, 0.55 + 0.95 * own() ** 1.6, own()];
      if (inWorks(s, x) || beside(p).clear < 2.4 || built(p)) continue;
      out.brush.push({ s, x: p[0], z: p[1], yaw, size, tint });
    }
  }
  for (const list of Object.values(out)) list.sort((a, b) => a.s - b.s);
  return out;
}

/** Linear colours. Each plant is a mix of the two. */
const HUES: Partial<Record<Kind, [T.Color, T.Color]>> = {
  spinifex: [new T.Color(0.42, 0.31, 0.12), new T.Color(0.74, 0.51, 0.22)],
  tussock: [new T.Color(0.34, 0.3, 0.17), new T.Color(0.58, 0.46, 0.27)],
  brush: [new T.Color(0.2, 0.125, 0.075), new T.Color(0.4, 0.28, 0.165)],
};

export function bush(lite: boolean) {
  const root = new T.Group();
  root.name = "Joyride bush";
  const owned = new Set<{ dispose(): void }>();
  const own = <X extends { dispose(): void }>(x: X) => (owned.add(x), x);
  const all = plantings(lite);
  for (const list of Object.values(all)) list.sort((a, b) => a.z - b.z);
  const blade = own(
    lite
      ? new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
      : new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.78 }),
  );
  const layers: {
    band: ReturnType<typeof plantBand>;
    matrices: Float32Array;
    tints: Float32Array;
    meshes: T.InstancedMesh[];
  }[] = [];
  const m = new T.Matrix4(),
    q = new T.Quaternion(),
    up = new T.Vector3(0, 1, 0);

  function layer(
    list: Plant[],
    from: number,
    to: number,
    parts: { geometry: T.BufferGeometry; material: T.Material; depth?: T.Material }[],
    colour: (p: Plant, out: T.Color) => void,
    height = 2,
    sink = 0.05,
  ) {
    if (!list.length) return;
    const matrices = new Float32Array(list.length * 16),
      tints = new Float32Array(list.length * 3);
    const c = new T.Color();
    list.forEach((p, i) => {
      q.setFromAxisAngle(up, p.yaw);
      m.compose(new T.Vector3(p.x, -sink, p.z), q, new T.Vector3().setScalar(p.size));
      m.toArray(matrices, i * 16);
      colour(p, c);
      c.toArray(tints, i * 3);
    });
    const band = plantBand(list, from, to, height, parts[0].depth ? SUN : undefined);
    const most = band.indices.length;
    const meshes = parts.map(({ geometry, material, depth }) => {
      const mesh = new T.InstancedMesh(own(geometry), material, most);
      mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(most * 3), 3);
      mesh.frustumCulled = false;
      mesh.count = 0;
      if (depth) {
        mesh.customDepthMaterial = depth;
        mesh.castShadow = mesh.receiveShadow = true;
      }
      own(mesh);
      root.add(mesh);
      return mesh;
    });
    layers.push({ band, matrices, tints, meshes });
  }

  const grass = (kind: "spinifex" | "tussock" | "brush") => (p: Plant, out: T.Color) => {
    const [dry, green] = HUES[kind]!;
    out.copy(dry).lerp(green, p.tint);
  };
  if (lite) {
    layer(all.spinifex, 0, 100, [{ geometry: widened(spinifexGeometry("far")), material: blade }], grass("spinifex"));
  } else {
    // A full tuft close by, a plain one beyond it.
    layer(all.spinifex, 0, CLOSE, [{ geometry: widened(spinifexGeometry("near")), material: blade }], grass("spinifex"), 2, 0.13);
    layer(all.spinifex, CLOSE, RANGE.spinifex, [{ geometry: widened(spinifexGeometry("far")), material: blade }], grass("spinifex"), 2, 0.13);
    layer(all.tussock, 0, RANGE.tussock, [{ geometry: widened(tussockGeometry()), material: blade }], grass("tussock"));
    layer(all.brush, 0, 34, [{ geometry: brushGeometry(17, 0.03), material: blade }], grass("brush"));
    layer(all.brush, 34, RANGE.brush, [{ geometry: brushGeometry(9, 0.06), material: blade }], grass("brush"));
  } // prettier-ignore

  const thrown = lite ? null : thrownShade();
  if (thrown) {
    own(thrown.material);
    // One draw for every low plant. The sun does not turn with them.
    const low = [...all.spinifex, ...all.shrub, ...all.brush].map((p) => ({ ...p, yaw: 0 }));
    low.sort((a, b) => a.z - b.z);
    layer(low, 0, 120, [thrown], (_, out) => out.setScalar(1), 6);
  }

  const atlas = getFoliageAtlas(),
    mean = getFoliageAtlasMean();
  const still = lite ? own(plainLeaves(atlas, mean)) : null;
  const foliage = (height: number, sway: number, flutter: number) => {
    if (still) return { material: still, depth: undefined };
    const { material, depth } = createLeafMaterials(atlas, mean, { height, sway, flutter });
    return { material: own(material), depth: own(depth) };
  };
  const saltbush = foliage(1, 0.04, 0.01);
  layer(
    all.shrub,
    0,
    lite ? 110 : RANGE.shrub,
    [{ geometry: shrubGeometry(atlasRect(ATLAS_CELLS.saltbush)), material: saltbush.material }],
    (p, out) => out.setRGB(0.19 + 0.12 * p.tint, 0.165 + 0.06 * p.tint, 0.085),
  );
  const bark = own(
    lite
      ? new T.MeshLambertMaterial({ vertexColors: true })
      : new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }),
  );
  const solid = own(new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking }));
  for (const kind of ["mulga", "desertOak", "ghostGum", "redGum", "gardenGum"] as const) {
    const tree = buildTree(kind, 7);
    const shade = (p: Plant, out: T.Color) => out.setScalar(0.82 + 0.36 * p.tint);
    const leaves = foliage(tree.height, 0.12, 0.02);
    const detail = (g: { wood: T.BufferGeometry; leaves: T.BufferGeometry }, shadows: boolean) => [
      { geometry: g.wood, material: bark, ...(shadows && { depth: solid }) },
      { geometry: g.leaves, material: leaves.material, ...(shadows && { depth: leaves.depth }) },
    ];
    // At road level a bare trunk stops at the first fork, below the
    // crown. Keep its main limbs even on the cheap leaf-card model.
    const silhouette = { wood: tree.far.wood, leaves: tree.distant.leaves };
    if (lite) {
      layer(all[kind], 0, 72, detail(tree.far, false), shade, tree.height * 1.6);
      layer(all[kind], 72, 260, detail(silhouette, false), shade, tree.height * 1.6);
    } else {
      // Mulga is thousands of twigs. Its plainer mesh has plenty.
      // A desert oak hangs in curtains that the plain mesh turns into a block.
      const near = kind === "mulga" ? 0 : kind === "desertOak" ? 140 : 58;
      // The rest are few enough to keep a proper crown until the dust has them.
      const plain = kind === "mulga" ? 150 : 290;
      if (near > 0) layer(all[kind], 0, near, detail(tree.near, true), shade, tree.height * 1.6);
      layer(all[kind], near, plain, detail(tree.far, true), shade, tree.height * 1.6);
      layer(all[kind], plain, RANGE[kind], detail(silhouette, false), shade, tree.height * 1.6);
    }
  }

  const changed = plantView();
  return {
    root,
    /** The low sun goes with the night, and dust hides what it leaves on the ground. */
    shade(night: number, mist: number) {
      if (!thrown) return;
      thrown.material.uniforms.power.value = Math.max(0, 1 - 1.3 * night);
      thrown.material.uniforms.mist.value = mist;
    },
    /** `time` drives the wind and nothing else. Pass 0 to hold it still. */
    update(eye: T.Vector3, view: T.Frustum, time: number) {
      windUniforms.uWindTime.value = time;
      if (!changed(eye, view)) return;
      for (const { band, matrices, tints, meshes } of layers) {
        const count = band.select(eye, view);
        for (const mesh of meshes) {
          mesh.count = count;
          mesh.visible = count > 0;
          if (!count) continue;
          for (const [attribute, source, width] of [
            [mesh.instanceMatrix, matrices, 16],
            [mesh.instanceColor!, tints, 3],
          ] as const) {
            const values = attribute.array;
            for (let i = 0, dst = 0; i < count; i++) {
              let src = band.indices[i] * width;
              for (let j = 0; j < width; j++) values[dst++] = source[src++];
            }
            attribute.clearUpdateRanges();
            attribute.addUpdateRange(0, count * width);
            attribute.needsUpdate = true;
          }
        }
      }
    },
    dispose() {
      for (const x of owned) x.dispose();
      root.clear();
    },
  };
}
