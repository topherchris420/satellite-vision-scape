import * as THREE from "three";
import { clamp } from "../../core/math";
import { WHEEL } from "./body";

/** The patch of ground the shade covers, metres each way from the car's middle, and how finely it follows the ground. */
const HALF = { x: 1.5, z: 2.9 };
const CELLS = { x: 8, z: 14 };
const TEXELS = { x: 64, z: 128 };
/** What stands between the ground and the sky: the floor, and the body at its widest. Half width, ends, height. */
const FLOOR = { x: 0.8, z0: -2.1, z1: 2.1, y: 0.22 };
const BELT = { x: 0.9, z0: -2.28, z1: 2.3, y: 0.62 };
/** The car this far off its wheels, metres, no longer shades the ground. */
const CLEAR = 0.7;

/** Share of the sky, weighted as a flat ground receives it, that a level rectangle hides from a point under its corner. */
function corner(a: number, b: number): number {
  const [p, q] = [Math.hypot(1, a), Math.hypot(1, b)];
  return ((a / p) * Math.atan(b / p) + (b / q) * Math.atan(a / q)) / (2 * Math.PI);
}

function hidden(r: typeof FLOOR, x: number, z: number): number {
  const [x0, x1, z0, z1] = [-r.x - x, r.x - x, r.z0 - z, r.z1 - z].map((d) => d / r.y);
  return corner(x1, z1) - corner(x0, z1) - corner(x1, z0) + corner(x0, z0);
}

/** The body's share of that, without its tyres. */
export const underBody = (x: number, z: number): number => Math.max(hidden(FLOOR, x, z), hidden(BELT, x, z));

/** The tyres' share: all but black where the rubber meets the road, and gone a hand's breadth away. */
export function underTyres(x: number, z: number): number {
  let open = 1;
  for (const wz of [WHEEL.frontX, WHEEL.rearX]) {
    const beside = Math.max(0, Math.abs(Math.abs(x) - WHEEL.track) - WHEEL.width / 2);
    const along = (z - wz) / 0.19;
    open *= 1 - 0.97 * Math.exp(-beside / 0.09 - along * along);
  }
  return 1 - open;
}

/** How much of the sky the car hides from the ground at a point in its own frame: 0 in the open, 1 under a tyre. */
export const skyHidden = (x: number, z: number): number => 1 - (1 - underBody(x, z)) * (1 - underTyres(x, z));

let texture: THREE.DataTexture | null = null;
function shadeTexture(): THREE.DataTexture {
  if (texture) return texture;
  const data = new Uint8Array(TEXELS.x * TEXELS.z * 4);
  for (let j = 0; j < TEXELS.z; j++)
    for (let i = 0; i < TEXELS.x; i++) {
      const s = skyHidden(
        ((i + 0.5) / TEXELS.x) * 2 * HALF.x - HALF.x,
        ((j + 0.5) / TEXELS.z) * 2 * HALF.z - HALF.z,
      );
      // Squared: this darkens the sun's light along with the sky's, and out in the open the sun is most of it.
      data[(j * TEXELS.x + i) * 4 + 3] = Math.round(255 * 0.94 * s * s);
    }
  texture = new THREE.DataTexture(data, TEXELS.x, TEXELS.z);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * The dark under a car. The sun's shadow falls wherever the sun sends it; this is the
 * sky the car itself hides, and without it a car on the ground looks as if it hovers.
 * A sheet laid over the ground, hung on the car so it goes where the car goes.
 */
export class ContactShade {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly p = new THREE.Vector3();
  private readonly at = [NaN, NaN, NaN, NaN, NaN, NaN];

  constructor() {
    const geometry = new THREE.PlaneGeometry(2 * HALF.x, 2 * HALF.z, CELLS.x, CELLS.z);
    // Flat on the ground, facing up, with the texture's far end at the car's front.
    geometry.rotateX(-Math.PI / 2);
    const [position, uv] = [geometry.getAttribute("position"), geometry.getAttribute("uv")];
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, position.getX(i) / (2 * HALF.x) + 0.5, position.getZ(i) / (2 * HALF.z) + 0.5);
    (position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4);
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({ map: shadeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    ); // prettier-ignore
    this.mesh.name = "contact-shade";
    this.mesh.renderOrder = 1;
  }

  /** Lays the sheet on the ground under a car drawn at `root`. */
  update(root: THREE.Object3D, heightAt: (x: number, z: number) => number): void {
    const { position: o, rotation: r } = root;
    const now = [o.x, o.y, o.z, r.x, r.y, r.z];
    if (now.every((v, i) => Math.abs(v - this.at[i]) < 1e-4)) return;
    now.forEach((v, i) => (this.at[i] = v));
    root.updateMatrixWorld();
    const lift = o.y - heightAt(o.x, o.z);
    const upright = Math.cos(r.x) * Math.cos(r.z);
    this.mesh.material.opacity = clamp(1 - lift / CLEAR, 0, 1) * clamp(upright * 3 - 1.6, 0, 1);
    this.mesh.visible = this.mesh.material.opacity > 0.01;
    if (!this.mesh.visible) return;
    const position = this.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    const [s, c] = [Math.sin(r.y), Math.cos(r.y)];
    for (let j = 0, i = 0; j <= CELLS.z; j++)
      for (let k = 0; k <= CELLS.x; k++, i++) {
        const x = (k / CELLS.x) * 2 * HALF.x - HALF.x;
        const z = (j / CELLS.z) * 2 * HALF.z - HALF.z;
        const [wx, wz] = [o.x + x * c + z * s, o.z - x * s + z * c];
        root.worldToLocal(this.p.set(wx, heightAt(wx, wz) + 0.012, wz));
        position.setXYZ(i, this.p.x, this.p.y, this.p.z);
      }
    position.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
