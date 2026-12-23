/**
 * Reads the Mustang that native/Mustang/build.py models in Blender and
 * scripts/pack-mustang.mjs compresses. Plain arrays only: the game, the path tracer's
 * worker and the tests all read the same file.
 */
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

/** What moves on its own, as the model names it. One wheel stands for all four. */
export type Owner = "body" | "wheel" | "steering" | "tach" | "speedo" | "door_left" | "door_right";

/** All of one material on one moving part, in car space (the wheel: about its own hub). */
export interface ModelPart {
  owner: Owner;
  material: string;
  position: Float32Array;
  normal: Float32Array;
  /** Share of the sky each corner sees, 0..255, baked with the car on the ground. */
  shade: Uint8Array;
  index: Uint16Array | Uint32Array;
}

export type MustangModel = ModelPart[];

/** `studio` has every triangle, `game` lacks those nobody would miss, `phone` those a small screen hides. */
export type ModelFile = "phone" | "game" | "studio";
const FILES: Record<ModelFile, string> = {
  phone: "mustang-phone.glb",
  game: "mustang.glb",
  studio: "mustang-studio.glb",
};

interface Gltf {
  nodes: { name: string; mesh: number; translation: number[]; scale: number[] }[];
  meshes: { primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[];
  materials: { name: string }[];
  accessors: { bufferView: number; componentType: number; count: number }[];
  bufferViews: {
    extensions: { EXT_meshopt_compression: { byteOffset: number; byteLength: number; byteStride: number; count: number; mode: string; filter?: string } };
  }[];
} // prettier-ignore

export async function readModel(file: ArrayBuffer): Promise<MustangModel> {
  await MeshoptDecoder.ready;
  const head = new DataView(file);
  if (head.byteLength < 28 || head.getUint32(0, true) !== 0x46546c67) throw new Error("The Mustang's file is not a GLB.");
  const length = head.getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, length))) as Gltf;
  const bytes = new Uint8Array(file, 28 + length);
  const decode = (accessor: number): Uint8Array => {
    const c = doc.bufferViews[doc.accessors[accessor].bufferView].extensions.EXT_meshopt_compression;
    const out = new Uint8Array(c.count * c.byteStride);
    MeshoptDecoder.decodeGltfBuffer(out, c.count, c.byteStride, bytes.subarray(c.byteOffset, c.byteOffset + c.byteLength), c.mode, c.filter);
    return out;
  };
  return doc.nodes.flatMap((node) =>
    doc.meshes[node.mesh].primitives.map((p): ModelPart => {
      const { count } = doc.accessors[p.attributes.POSITION];
      // Every attribute is four numbers wide on disk, the last one unused.
      const whole = new Uint16Array(decode(p.attributes.POSITION).buffer);
      const turned = new Int16Array(decode(p.attributes.NORMAL).buffer);
      const seen = decode(p.attributes.COLOR_0);
      const position = new Float32Array(count * 3);
      const normal = new Float32Array(count * 3);
      const shade = new Uint8Array(count);
      for (let i = 0; i < count; i++) {
        const [x, y, z] = [turned[i * 4], turned[i * 4 + 1], turned[i * 4 + 2]];
        const l = 1 / (Math.hypot(x, y, z) || 1);
        for (let k = 0; k < 3; k++) {
          position[i * 3 + k] = whole[i * 4 + k] * node.scale[k] + node.translation[k];
          normal[i * 3 + k] = turned[i * 4 + k] * l;
        }
        shade[i] = seen[i * 4];
      }
      const list = decode(p.indices).buffer;
      return {
        owner: node.name as Owner,
        material: doc.materials[p.material].name,
        position,
        normal,
        shade,
        index: doc.accessors[p.indices].componentType === 5125 ? new Uint32Array(list) : new Uint16Array(list),
      };
    }),
  );
}

const loaded = new Map<ModelFile, Promise<MustangModel>>();

/** Fetches a model once. A failed download is forgotten, so the next car asks again. */
export function loadModel(file: ModelFile): Promise<MustangModel> {
  let model = loaded.get(file);
  if (!model) {
    const url = `${import.meta.env?.BASE_URL ?? "/"}assets/vehicles/${FILES[file]}`;
    model = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${url}: ${r.status}`);
      return r.arrayBuffer().then(readModel);
    });
    loaded.set(file, model);
    model.catch(() => loaded.delete(file));
  }
  return model;
}
