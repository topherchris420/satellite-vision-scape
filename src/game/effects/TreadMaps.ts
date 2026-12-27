import * as THREE from "three";
import { Jitter } from "./Jitter";

/** Three repeats of the chevrons per tile. UVs advance by distance, not frames. */
export const TREAD_METRES = 0.24;
/** First quarter of the atlas is smeared rubber. The rest is impressed soil. */
export const RUBBER_END = 0.25;
const SIZE = 64;

function texture(bytes: Uint8Array) {
  const map = new THREE.DataTexture(bytes, SIZE, SIZE);
  map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/**
 * A cross-section of the imprint in millimetres. Rubber blocks compact the
 * soil, leaving raised lines in the grooves and displaced lips at the edges.
 * Central differences turn this periodic height field into tangent normals.
 * The second texture packs occlusion, roughness, tint and coverage in RGBA.
 */
export function makeTreadMaps() {
  const noise = new Jitter(0xd175);
  const height = new Float32Array(SIZE * SIZE);
  const normals = new Uint8Array(SIZE * SIZE * 4);
  const surface = new Uint8Array(normals.length);
  const split = SIZE * RUBBER_END;
  const smooth = THREE.MathUtils.smoothstep;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const soil = x >= split;
      const u = soil ? (x + 0.5 - split) / (SIZE - split) : (x + 0.5) / split;
      const across = Math.abs(u * 2 - 1);
      const grit = noise.signed();
      const phase = (3 * (y + 0.5)) / SIZE + across * 0.65;
      const chevron = smooth(Math.abs(phase - Math.round(phase)), 0.05, 0.15);
      const ribs = smooth(Math.abs(across - 0.42), 0.025, 0.11);
      const block = chevron * ribs * smooth(across, 0.025, 0.09);
      const bed = 1 - smooth(across + grit * 0.02, 0.75, 0.91);
      const pressure = soil ? bed * (0.48 + 0.52 * block) : 0;
      const lip = soil ? (1 - bed) * (1 - smooth(across, 0.9, 1)) : 0;
      height[i] = -11 * pressure + 4 * lip + 0.45 * grit;
      surface[4 * i] = 255 - 108 * pressure;
      surface[4 * i + 1] = (soil ? 237 - 60 * pressure : 184) + 13 * grit;
      surface[4 * i + 2] = 234 - 85 * pressure + 17 * grit;
      surface[4 * i + 3] = (1 - smooth(across, 0.83, 1)) * (227 + 25 * grit);
    }
  }
  for (let i = 0; i < height.length; i++) {
    const x = i % SIZE;
    const left = x === 0 || x === split ? i : i - 1;
    const right = x === split - 1 || x === SIZE - 1 ? i : i + 1;
    const before = (i + height.length - SIZE) % height.length;
    const after = (i + SIZE) % height.length;
    // ~5 mm per sample across a tyre and 3.75 mm along the road.
    const nx = (height[left] - height[right]) / 10;
    const ny = (height[before] - height[after]) / 7.5;
    const scale = 127.5 / Math.hypot(nx, ny, 1);
    normals[4 * i] = 127.5 + nx * scale;
    normals[4 * i + 1] = 127.5 + ny * scale;
    normals[4 * i + 2] = 127.5 + scale;
    normals[4 * i + 3] = 255;
  }
  const packed = texture(surface);
  return { normalMap: texture(normals), roughnessMap: packed, aoMap: packed };
}
