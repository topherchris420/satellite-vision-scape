import * as THREE from "three";
import {
  buildMustangGeometry,
  finish,
  toBody,
  type MustangPiece,
} from "@/game/vehicles/mustang/geometry";
import {
  finishesFor,
  glassMaterial,
  lampMaterial,
  paintMaterial,
  solidMaterial,
} from "@/game/vehicles/mustang/materials";
import { WHEEL } from "@/game/vehicles/mustang/body";
import { loadModel } from "@/game/vehicles/mustang/model";
import { MUSTANGS } from "@/game/vehicles/mustang/spec";
import {
  exposureFromEv100,
  orbitBasis,
  skyFor,
  type LightingPreset,
  type OrbitCamera,
} from "@/lib/photon/presets";
import { SUN_SOLID_ANGLE } from "@/lib/photon/sky";
import type { Paint } from "@/lib/photon/scene";

/**
 * The studio without WebGPU: the game's own Mustang and materials, rasterised by
 * WebGL, lit by the same physical sky (as an environment map) and sun. It cannot
 * trace light between surfaces, so it is the fallback, not the picture.
 */
export class RasterStudio {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.05, 5000);
  private sun = new THREE.DirectionalLight(0xffffff, 1);
  private ground: THREE.Mesh<THREE.CircleGeometry, THREE.MeshStandardMaterial>;
  private car = new THREE.Group();
  private paint: THREE.MeshPhysicalMaterial | null = null;
  private materials: THREE.Material[] = [];
  private env: THREE.Texture | null = null;
  private pmrem: THREE.PMREMGenerator;
  private circuits = { value: new THREE.Vector4() };

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -4;
    s.right = s.top = 4;
    s.near = 1;
    s.far = 40;
    this.sun.shadow.bias = -0.0004;
    this.scene.add(this.sun, this.sun.target, this.car);
    this.ground = new THREE.Mesh(
      new THREE.CircleGeometry(400, 64),
      new THREE.MeshStandardMaterial({ roughness: 0.9 }),
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
  }

  async setCar(paint: Paint): Promise<void> {
    const g = buildMustangGeometry(await loadModel("game"));
    for (const m of this.materials) m.dispose();
    this.car.clear();
    const trim = { ...MUSTANGS.white.trim, paint: paint.base };
    const finishes = finishesFor(trim);
    this.paint = paintMaterial(trim);
    this.materials = [this.paint, solidMaterial(), lampMaterial(this.circuits), glassMaterial()];
    const add = (piece: MustangPiece, at = piece.pivot) => {
      const { color, surface } = finish(piece, finishes);
      piece.geometry.setAttribute("color", color);
      piece.geometry.setAttribute("surface", surface);
      const mesh = new THREE.Mesh(piece.geometry, this.materials);
      mesh.position.set(...toBody(at));
      mesh.castShadow = mesh.receiveShadow = true;
      this.car.add(mesh);
    };
    for (const piece of [g.body, ...g.doors, g.steering, ...g.needles]) add(piece);
    for (const x of [WHEEL.frontX, WHEEL.rearX])
      g.wheels.forEach((w, i) => add(w, [x, WHEEL.radius, (i ? 1 : -1) * WHEEL.track]));
  }

  setPaint(paint: Paint): void {
    this.paint?.color.setRGB(
      paint.base[0],
      paint.base[1],
      paint.base[2],
      THREE.LinearSRGBColorSpace,
    );
  }

  setLighting(preset: LightingPreset): void {
    const sky = skyFor(preset);
    // Resample the car-space map into three.js's equirectangular layout, in the body frame.
    const w = sky.width;
    const h = sky.height;
    const data = new Float32Array(w * h * 4);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const u = (i + 0.5) / w;
        const v = (j + 0.5) / h;
        const lon = (u - 0.5) * 2 * Math.PI;
        const lat = (v - 0.5) * Math.PI;
        // three.js: direction (cos lat cos lon, sin lat, cos lat sin lon) in the body frame.
        const bx = Math.cos(lat) * Math.cos(lon);
        const by = Math.sin(lat);
        const bz = Math.cos(lat) * Math.sin(lon);
        // Body (X left, Z forward) to car space (x forward, z right): x = Z, z = -X.
        let phi = Math.atan2(-bx, bz);
        if (phi < 0) phi += 2 * Math.PI;
        const si = Math.min(w - 1, Math.floor((phi / (2 * Math.PI)) * w));
        const sj = Math.min(
          h - 1,
          Math.floor((Math.acos(Math.max(-1, Math.min(1, by))) / Math.PI) * h),
        );
        data.set(sky.texels.subarray((sj * w + si) * 4, (sj * w + si) * 4 + 4), (j * w + i) * 4);
      }
    const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.needsUpdate = true;
    this.env?.dispose();
    this.env = this.pmrem.fromEquirectangular(tex).texture;
    tex.dispose();
    this.scene.environment = this.env;
    this.scene.background = this.env;
    const [r, g, b] = sky.sun.radiance;
    const scale = SUN_SOLID_ANGLE;
    this.sun.color.setRGB(
      1,
      g / Math.max(r, 1e-9),
      b / Math.max(r, 1e-9),
      THREE.LinearSRGBColorSpace,
    );
    this.sun.intensity = preset.sun ? r * scale : 0;
    const d = toBody(sky.sun.direction);
    this.sun.position.set(d[0] * 20, d[1] * 20, d[2] * 20);
    this.ground.material.color.setRGB(...preset.ground.albedo, THREE.LinearSRGBColorSpace);
    this.ground.material.roughness = preset.ground.roughness;
    this.renderer.toneMappingExposure = exposureFromEv100(preset.ev100);
    this.circuits.value.set(
      preset.lampsLit ? 5 : 0,
      preset.lampsLit ? 1.5 : 0.02,
      0,
      preset.lampsLit ? 1.6 : 0,
    );
  }

  setCamera(c: OrbitCamera): void {
    const b = orbitBasis(c);
    this.camera.position.set(...toBody(b.position));
    this.camera.lookAt(...toBody(c.target));
    this.camera.fov = c.fov;
    this.camera.updateProjectionMatrix();
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    for (const m of this.materials) m.dispose();
    this.env?.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
  }
}
