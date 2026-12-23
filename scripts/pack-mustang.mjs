/**
 * Packs the Mustang that native/Mustang/build.py writes for the browser.
 *
 *   node scripts/pack-mustang.mjs mustang.glb
 *
 * Writes three files to public/assets/vehicles: mustang-studio.glb with every triangle, for
 * the path tracer; mustang.glb for the game, with the triangles taken out that move the
 * surface by less than a millimetre and leave its reflections where they were; and
 * mustang-phone.glb, thinned as far as a screen a hand wide can hide. Positions are 16 bit,
 * normals 12 bit octahedral, and all are compressed with meshoptimizer (EXT_meshopt_compression).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";

const OUT = new URL("../public/assets/vehicles/", import.meta.url);
/** Largest move of the surface, metres, by what is seen of the part. */
const FINE = 0.0008;
const COARSE = {
  void: 0.004, boot: 0.0025, steel: 0.0015, seal: 0.0012, reflector_red: 0.0014, reflector: 0.0012, flute: 0.0012,
  black: 0.0012, trim: 0.0012, pad: 0.0012, rubber: 0.0012, seat: 0.0011, white: 0.0003, needle: 0.0001,
}; // prettier-ignore
/**
 * What a turned normal or a changed shade costs, in metres. High, because a car is mostly
 * reflections: at 0.3 under 1% of the paint reflects more than 5 degrees off; at 0.0045, 7% did,
 * as dark spikes along every shut line, for more triangles.
 */
const NORMAL_WEIGHT = 0.3;
const SHADE_WEIGHT = 0.01;
/** For phones: how much further everything may move, and what a turned normal costs there. */
const PHONE = { reach: 3.5, normal: 0.06 };

function read(path) {
  const file = readFileSync(path);
  const length = file.readUInt32LE(12);
  const doc = JSON.parse(file.subarray(20, 20 + length).toString());
  const bin = file.subarray(28 + length);
  const array = (i) => {
    const a = doc.accessors[i];
    const v = doc.bufferViews[a.bufferView];
    const [T, size] = { 5126: [Float32Array, 4], 5125: [Uint32Array, 4], 5121: [Uint8Array, 1] }[a.componentType];
    const n = a.count * { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
    return new T(bin.buffer.slice(bin.byteOffset + v.byteOffset, bin.byteOffset + v.byteOffset + n * size));
  };
  const pieces = doc.nodes.map((node) => ({
    name: node.name,
    parts: doc.meshes[node.mesh].primitives.map((p) => ({
      material: p.material,
      position: array(p.attributes.POSITION),
      normal: array(p.attributes.NORMAL),
      shade: array(p.attributes.COLOR_0).filter((_, i) => i % 4 === 0),
      index: array(p.indices),
    })),
  }));
  return { pieces, materials: doc.materials };
}

/** The name across the back bumper is pressed 0.4 mm deep: thinned like the rest it would break up. */
const LETTERING = { lo: [-2.4, 0.46, -0.3], hi: [-2.0, 0.58, 0.3] };
/**
 * Points closer than this are one point. Panels that meet do so to a rounding error, and
 * the simplifier would thin each side of such a seam its own way and leave slits.
 */
const WELD = 0.00005;

function simplify(source, name, reach = 1, normal = NORMAL_WEIGHT) {
  const part = { ...source };
  const n = part.position.length / 3;
  part.position = part.position.map((x) => Math.round(x / WELD) * WELD);
  const lock = new Uint8Array(n);
  if (name === "paint")
    for (let i = 0; i < n; i++)
      lock[i] = [0, 1, 2].every((k) => part.position[i * 3 + k] > LETTERING.lo[k] && part.position[i * 3 + k] < LETTERING.hi[k]) ? 1 : 0;
  const attributes = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    attributes.set(part.normal.subarray(i * 3, i * 3 + 3), i * 4);
    attributes[i * 4 + 3] = part.shade[i] / 255;
  }
  const weights = [normal, normal, normal, SHADE_WEIGHT];
  const [index] = MeshoptSimplifier.simplifyWithAttributes(
    part.index, part.position, 3, attributes, 4, weights, lock, 0, (COARSE[name] ?? FINE) * reach, ["ErrorAbsolute"],
  ); // prettier-ignore
  return { ...part, index };
}

/** Orders triangles and corners for the GPU and drops the corners nothing uses. */
function reorder(part) {
  const index = new Uint32Array(part.index);
  const [remap, count] = MeshoptEncoder.reorderMesh(index, true, true);
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const shade = new Uint8Array(count);
  remap.forEach((to, from) => {
    if (to === 0xffffffff) return;
    position.set(part.position.subarray(from * 3, from * 3 + 3), to * 3);
    normal.set(part.normal.subarray(from * 3, from * 3 + 3), to * 3);
    shade[to] = part.shade[from];
  });
  return { material: part.material, position, normal, shade, index };
}

function write(name, { pieces, materials }) {
  const views = [];
  const accessors = [];
  const chunks = [];
  let packed = 0;
  let plain = 0;
  let triangles = 0;
  const view = (bytes, count, stride, mode, filter, target) => {
    const pad = -bytes.length & 3;
    chunks.push(bytes, new Uint8Array(pad));
    views.push({
      buffer: 1, byteOffset: plain, byteLength: count * stride, target,
      ...(mode === "ATTRIBUTES" ? { byteStride: stride } : {}),
      extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: packed, byteLength: bytes.length, byteStride: stride, count, mode, ...(filter ? { filter } : {}) } },
    }); // prettier-ignore
    packed += bytes.length + pad;
    plain += (count * stride + 3) & ~3;
    return views.length - 1;
  };
  const nodes = [];
  const meshes = [];
  for (const piece of pieces) {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const { position } of piece.parts)
      position.forEach((x, i) => {
        lo[i % 3] = Math.min(lo[i % 3], x);
        hi[i % 3] = Math.max(hi[i % 3], x);
      });
    const scale = Math.max(...hi.map((h, k) => h - lo[k])) / 65535;
    const primitives = piece.parts.map((part) => {
      const n = part.position.length / 3;
      triangles += part.index.length / 3;
      const p = new Uint16Array(n * 4);
      const min = [65535, 65535, 65535];
      const max = [0, 0, 0];
      for (let i = 0; i < n; i++)
        for (let k = 0; k < 3; k++) {
          const q = Math.round((part.position[i * 3 + k] - lo[k]) / scale);
          p[i * 4 + k] = q;
          min[k] = Math.min(min[k], q);
          max[k] = Math.max(max[k], q);
        }
      const wide = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) wide.set(part.normal.subarray(i * 3, i * 3 + 3), i * 4);
      const shade = new Uint8Array(n * 4).fill(255);
      for (let i = 0; i < n; i++) shade.fill(part.shade[i], i * 4, i * 4 + 3);
      const attribute = (source, stride, filter) =>
        view(MeshoptEncoder.encodeGltfBuffer(new Uint8Array(source.buffer, source.byteOffset, source.byteLength), n, stride, "ATTRIBUTES"), n, stride, "ATTRIBUTES", filter, 34962); // prettier-ignore
      const add = (a) => accessors.push(a) - 1;
      const short = n < 65536;
      const index = short ? Uint16Array.from(part.index) : part.index;
      const size = short ? 2 : 4;
      return {
        attributes: {
          POSITION: add({ bufferView: attribute(p, 8), componentType: 5123, count: n, type: "VEC3", min, max }),
          NORMAL: add({ bufferView: attribute(MeshoptEncoder.encodeFilterOct(wide, n, 8, 12), 8, "OCTAHEDRAL"), componentType: 5122, normalized: true, count: n, type: "VEC3" }),
          COLOR_0: add({ bufferView: attribute(shade, 4), componentType: 5121, normalized: true, count: n, type: "VEC4" }),
        },
        indices: add({
          bufferView: view(MeshoptEncoder.encodeGltfBuffer(new Uint8Array(index.buffer, index.byteOffset, index.byteLength), index.length, size, "TRIANGLES"), index.length, size, "TRIANGLES", undefined, 34963),
          componentType: short ? 5123 : 5125, count: index.length, type: "SCALAR",
        }),
        material: part.material,
      }; // prettier-ignore
    });
    meshes.push({ name: piece.name, primitives });
    nodes.push({ name: piece.name, mesh: meshes.length - 1, translation: lo, scale: [scale, scale, scale] });
  }
  const used = ["EXT_meshopt_compression", "KHR_mesh_quantization"];
  const doc = {
    asset: { version: "2.0", generator: "native/Mustang/build.py, scripts/pack-mustang.mjs" },
    extensionsUsed: [...used, "KHR_materials_clearcoat"], extensionsRequired: used,
    scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, materials, accessors, bufferViews: views,
    buffers: [{ byteLength: packed }, { byteLength: plain, extensions: { EXT_meshopt_compression: { fallback: true } } }],
  }; // prettier-ignore
  let json = Buffer.from(JSON.stringify(doc));
  json = Buffer.concat([json, Buffer.alloc(-json.length & 3, 32)]);
  const head = (...words) => {
    const b = Buffer.alloc(words.length * 4);
    words.forEach((w, i) => b.writeUInt32LE(w, i * 4));
    return b;
  };
  const file = Buffer.concat([
    head(0x46546c67, 2, 28 + json.length + packed, json.length, 0x4e4f534a),
    json,
    head(packed, 0x004e4942),
    ...chunks,
  ]);
  writeFileSync(new URL(name, OUT), file);
  console.log(`${name}: ${triangles} triangles, ${(file.length / 1e6).toFixed(2)} MB`);
}

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
MeshoptSimplifier.useExperimentalFeatures = true;
mkdirSync(OUT, { recursive: true });
const car = read(process.argv[2]);
const map = (f) => ({
  ...car,
  pieces: car.pieces.map((p) => ({ ...p, parts: p.parts.map((q) => reorder(f(q))) })),
});
write("mustang-studio.glb", map((q) => q)); // prettier-ignore
write("mustang.glb", map((q) => simplify(q, car.materials[q.material].name))); // prettier-ignore
write("mustang-phone.glb", map((q) => simplify(q, car.materials[q.material].name, PHONE.reach, PHONE.normal))); // prettier-ignore
