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

/**
 * What grows round Pine Gap: spinifex and tussock on red sand, groves of
 * mulga, a few desert oaks, ghost gums on the open ground and river red gums
 * along the dry creek. The same plants as the reconstruction grows.
 *
 * Plants are sorted along the road and only the stretch in view is drawn, so
 * one mesh of each kind serves the whole course.
 */
type Plant = { s: number; x: number; z: number; yaw: number; size: number; tint: number };
type Kind = Species | "spinifex" | "tussock" | "shrub";

const BEHIND = 40;
/** How far the car moves before the stretch is taken again. */
const STRIDE = 14;
const AHEAD: Record<Kind, number> = {
  spinifex: 165,
  tussock: 48,
  shrub: 170,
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
  g.deleteAttribute("aSide");
  return g;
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
    spinifex: [], tussock: [], shrub: [], mulga: [], desertOak: [], ghostGum: [], redGum: [], gardenGum: [],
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
  for (const list of Object.values(out)) list.sort((a, b) => a.s - b.s);
  return out;
}

/** Linear colours. Each plant is a mix of the two. */
const HUES: Partial<Record<Kind, [T.Color, T.Color]>> = {
  spinifex: [new T.Color(0.4, 0.33, 0.11), new T.Color(0.66, 0.48, 0.19)],
  tussock: [new T.Color(0.34, 0.3, 0.17), new T.Color(0.58, 0.46, 0.27)],
};

export function bush(lite: boolean) {
  const root = new T.Group();
  root.name = "Joyride bush";
  const owned = new Set<{ dispose(): void }>();
  const own = <X extends { dispose(): void }>(x: X) => (owned.add(x), x);
  const all = plantings(lite);
  const blade = own(
    lite
      ? new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
      : new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.78 }),
  );
  const layers: {
    list: Plant[];
    matrices: Float32Array;
    tints: Float32Array;
    from: number;
    to: number;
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
  ) {
    if (!list.length) return;
    const matrices = new Float32Array(list.length * 16),
      tints = new Float32Array(list.length * 3);
    const c = new T.Color();
    list.forEach((p, i) => {
      q.setFromAxisAngle(up, p.yaw);
      m.compose(new T.Vector3(p.x, -0.05, p.z), q, new T.Vector3().setScalar(p.size));
      m.toArray(matrices, i * 16);
      colour(p, c);
      c.toArray(tints, i * 3);
    });
    // The most that ever stand in view at once.
    let most = 0;
    for (let i = 0, j = 0; i < list.length; i++) {
      while (list[i].s - list[j].s > to - from + 2 * STRIDE) j++;
      most = Math.max(most, i - j + 1);
    }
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
    layers.push({ list, matrices, tints, from, to, meshes });
  }

  const grass = (kind: "spinifex" | "tussock") => (p: Plant, out: T.Color) => {
    const [dry, green] = HUES[kind]!;
    out.copy(dry).lerp(green, p.tint);
  };
  if (lite) {
    layer(all.spinifex, -14, 100, [{ geometry: widened(spinifexGeometry("far")), material: blade }], grass("spinifex"));
  } else {
    // A full tuft close by, a plain one beyond it.
    layer(all.spinifex, -14, CLOSE, [{ geometry: widened(spinifexGeometry("near")), material: blade }], grass("spinifex"));
    layer(all.spinifex, CLOSE, AHEAD.spinifex, [{ geometry: widened(spinifexGeometry("far")), material: blade }], grass("spinifex"));
    layer(all.tussock, -14, AHEAD.tussock, [{ geometry: widened(tussockGeometry()), material: blade }], grass("tussock"));
  } // prettier-ignore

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
    -BEHIND,
    lite ? 110 : AHEAD.shrub,
    [{ geometry: shrubGeometry(atlasRect(ATLAS_CELLS.saltbush)), material: saltbush.material }],
    (p, out) => out.setRGB(0.2 + 0.1 * p.tint, 0.21 + 0.03 * p.tint, 0.1),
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
      layer(all[kind], -BEHIND, 72, detail(tree.far, false), shade);
      layer(all[kind], 72, 260, detail(silhouette, false), shade);
    } else {
      // Mulga is thousands of twigs. Its plainer mesh has plenty.
      const near = kind === "mulga" ? -BEHIND : 58;
      if (near > 0) layer(all[kind], -BEHIND, near, detail(tree.near, true), shade);
      layer(all[kind], near, 150, detail(tree.far, true), shade);
      layer(all[kind], 150, AHEAD[kind], detail(silhouette, false), shade);
    }
  }

  let last = NaN;
  return {
    root,
    /** `time` drives the wind and nothing else. Pass 0 to hold it still. */
    update(s: number, time: number) {
      windUniforms.uWindTime.value = time;
      if (Math.abs(s - last) < STRIDE) return;
      last = s;
      for (const { list, matrices, tints, from, to, meshes } of layers) {
        const find = (at: number) => {
          let lo = 0,
            hi = list.length;
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (list[mid].s < at) lo = mid + 1;
            else hi = mid;
          }
          return lo;
        };
        const a = find(s + from),
          count = Math.min(find(s + to) - a, meshes[0].instanceMatrix.count);
        for (const mesh of meshes) {
          mesh.count = count;
          mesh.visible = count > 0;
          for (const [attribute, source, width] of [
            [mesh.instanceMatrix, matrices, 16],
            [mesh.instanceColor!, tints, 3],
          ] as const) {
            attribute.array.set(source.subarray(a * width, (a + count) * width));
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
