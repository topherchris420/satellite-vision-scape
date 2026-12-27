import { expect, test } from "bun:test";
import * as THREE from "three";
import { createBasinMirror, type LandscapePatch } from "../src/components/site/basinMirror";
import { installAtmosphereShaders } from "../src/components/site/sky/shaderChunks";
import { createLeafMaterials } from "../src/lib/vegetation/tree-materials";

function basin(z: number): LandscapePatch {
  return {
    trace: { id: "basin", kind: "water", color: "#123456", bounds: [0, 0, 1, 1] },
    rect: { pos: [0, z], size: [10, 8], rotY: 0.1 },
    geometry: new THREE.PlaneGeometry(10, 8).rotateX(-Math.PI / 2),
    grade: { elevation: 2 },
  };
}

test("only the nearest visible basin above which the viewer sits gets the mirror", () => {
  const court = basin(5);
  court.trace.kind = "court";
  expect(createBasinMirror([court])).toBeNull();
  const mirror = createBasinMirror([court, basin(-20), basin(0)])!;
  const eye = new THREE.PerspectiveCamera(50, 1.7, 0.1, 500);
  eye.position.set(0, 5, 10);
  eye.lookAt(0, 2, 0);
  mirror.update(eye, 0);
  expect(mirror.mesh.visible).toBe(true);
  expect(mirror.mesh.position.z).toBe(0);
  eye.position.z = -10;
  mirror.update(eye, 1);
  expect(mirror.mesh.position.z).toBe(-20);
  eye.position.z = 100;
  mirror.update(eye, 2);
  expect(mirror.mesh.visible).toBe(false);
  eye.position.set(0, 1, 10);
  eye.lookAt(0, 2, 0);
  mirror.update(eye, 3);
  expect(mirror.mesh.visible).toBe(false);
  eye.position.y = 5;
  eye.lookAt(0, 2, 20);
  mirror.update(eye, 4);
  expect(mirror.mesh.visible).toBe(false);
  mirror.dispose();
});

test("the mirror inverts height, skips probe and override passes and reuses its capture", () => {
  const mirror = createBasinMirror([basin(0)])!;
  const { mesh } = mirror;
  const scene = new THREE.Scene();
  const eye = new THREE.PerspectiveCamera(50, 1.7, 0.1, 500);
  eye.position.set(1, 5, 10);
  eye.lookAt(0, 2, 0);
  mirror.update(eye, 0);
  mesh.updateMatrixWorld();
  const reflected: THREE.Camera[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const gl = {
    xr: { enabled: false },
    shadowMap: { autoUpdate: true },
    state: { buffers: { depth: { setMask() {} } } },
    autoClear: true,
    getRenderTarget: () => target,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => {
      target = t;
    },
    render(_scene: THREE.Scene, camera: THREE.Camera) {
      expect(target).toBe(mesh.getRenderTarget());
      expect(mesh.visible).toBe(false);
      expect(this.shadowMap.autoUpdate).toBe(false);
      reflected.push(camera);
    },
  };
  const draw = (camera: THREE.Camera) =>
    mesh.onBeforeRender(
      gl as unknown as THREE.WebGLRenderer,
      scene,
      camera,
      mesh.geometry,
      mesh.material as THREE.Material,
      new THREE.Group(),
    );
  draw(eye.clone());
  scene.overrideMaterial = new THREE.MeshNormalMaterial();
  draw(eye);
  scene.overrideMaterial = null;
  expect(reflected.length).toBe(0);
  draw(eye);
  expect(reflected.length).toBe(1);
  expect(reflected[0].position.y).toBeCloseTo(2 * mesh.position.y - eye.position.y, 6);
  expect(reflected[0].position.x).toBeCloseTo(eye.position.x, 6);
  expect(reflected[0].position.z).toBeCloseTo(eye.position.z, 6);
  expect(mesh.visible).toBe(true);
  expect(gl.shadowMap.autoUpdate).toBe(true);
  expect(target).toBeNull();
  mirror.update(eye, 1 / 60);
  draw(eye);
  expect(reflected.length).toBe(1);
  eye.fov = 70;
  eye.updateProjectionMatrix();
  mirror.update(eye, 2 / 60);
  draw(eye);
  expect(reflected.length).toBe(2);
  expect(reflected[1].projectionMatrixInverse.equals(eye.projectionMatrixInverse)).toBe(true);
  mirror.dispose();
});

test("leaf scattering follows both sunlight paths and keeps the atlas depth cutout", () => {
  installAtmosphereShaders();
  const leaves = createLeafMaterials(new THREE.Texture(), new THREE.Vector3(0.3, 0.3, 0.3), {
    height: 3,
    sway: 0.1,
    flutter: 0.03,
  });
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  leaves.material.onBeforeCompile(
    shader as THREE.WebGLProgramParametersWithUniforms,
    null as never,
  );
  const fs = shader.fragmentShader;
  expect(fs).toContain("float leafThickness");
  const branches = fs.split("directLight.color *= pgCloudShadow( geometryPosition );");
  expect(branches).toHaveLength(3);
  expect(branches[0]).not.toContain("throughLeaf");
  for (const branch of branches.slice(1)) expect(branch).toContain("throughLeaf = exp2(");
  expect(leaves.depth.alphaTest).toBe(leaves.material.alphaTest);
  expect(leaves.depth.map).toBe(leaves.material.map);
});
